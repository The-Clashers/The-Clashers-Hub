// In-place stats recorder (T-M5-3, docs/concept/10 section 7.1). Calls the
// Postgres aggregation RPCs from supabase/migrations/202612080000001 over
// PostgREST with SUPABASE_SERVICE_ROLE_KEY: bump_entity_stat,
// bump_platform_stats, get_platform_stats, and run_storage_maintenance.
//
// The boundary note in 10 section 6.1 blesses exactly one kind of sharing
// here: server/ may import the pure engines (computeRushed,
// playerToUnitEntries, computeDonationBalance) so the recorded rushed %
// and donation health % are the same numbers the screens show, computed by
// the same code, never a parallel formula that drifts.
//
// Everything is best-effort: no Supabase env means a null client and the
// proxy tier skips recording entirely (local dev, CI); a slow or failed
// PostgREST call is logged and dropped, never propagated into a response.
// The tier schedules these calls through scheduleBackground, so a recording
// hiccup never adds latency to a visitor either.

import { computeRushed, playerToUnitEntries, type RushedVerdict } from '../src/engines/rushed';
import { computeDonationBalance, DEFAULT_DONATION_TARGET, type DonationMember } from '../src/lib/donation-balance';
import { supabaseConfig, type SupabaseConfig } from './env';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_TIMEOUT_MS = 2_500;

export interface PlatformCounterBump {
  playerAudits?: number;
  clanAudits?: number;
  comparisons?: number;
  cacheHits?: number;
  upstreamCalls?: number;
}

export interface StatsRecorderClient {
  /** Records one audited player: identity, TH, rushed % (Town Hall frame). */
  recordPlayerAudit(projectedBody: string): Promise<void>;
  /** Records one audited clan: identity, level, donation health %, size. */
  recordClanAudit(projectedBody: string): Promise<void>;
  /** Bumps the daily platform counters (all values default 0). */
  bumpPlatform(counters: PlatformCounterBump): Promise<void>;
  /** Reads the aggregated platform stats json, or null when unavailable. */
  readStats(): Promise<Record<string, unknown> | null>;
  /** Runs the retention engine; returns its jsonb report or null. */
  runMaintenance(): Promise<Record<string, unknown> | null>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

// ---------- payload -> engine input narrowing ----------

/** The unit shape playerToUnitEntries reads, narrowed from the projected
 * payload's arrays. maxLevel carries null through: the engine's null path
 * is the same skip-and-footnote rule the screen shows. village defaults
 * to home exactly the way the browser parser does, so builder-base units
 * stay excluded from the recorded verdict. */
interface RecordedUnit {
  name: string;
  level: number;
  maxLevel: number | null;
  village: string;
}

function toRecordedUnits(raw: unknown): RecordedUnit[] {
  if (!Array.isArray(raw)) return [];
  const units: RecordedUnit[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.name !== 'string' || entry.name === '') continue;
    const maxLevel =
      typeof entry.maxLevel === 'number' && Number.isFinite(entry.maxLevel)
        ? entry.maxLevel
        : null;
    units.push({
      name: entry.name,
      level: numberOr(entry.level, 1),
      maxLevel,
      village: typeof entry.village === 'string' ? entry.village : 'home',
    });
  }
  return units;
}

/** The hero array the engine reads is the flat shape (name, level,
 * maxLevel, village); nested equipment rides the payload's separate flat
 * heroEquipment array, the same two arguments the player screen passes,
 * so the recorded verdict is the screen's verdict. */

/** The member fields computeDonationBalance reads from the clan roster. */
function toDonationMembers(raw: unknown): DonationMember[] {
  if (!Array.isArray(raw)) return [];
  const members: DonationMember[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.tag !== 'string' || entry.tag === '') continue;
    members.push({
      tag: entry.tag,
      name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.tag,
      donations: numberOr(entry.donations, 0),
      donationsReceived: numberOr(entry.donationsReceived, 0),
    });
  }
  return members;
}

// ---------- the recorded numbers (shared engine calls, no parallel math) ----------

/**
 * The rushed % one audited player records: the Town Hall frame verdict's
 * overall percent (the player screen's default reading, the deficit
 * against the player's own hall ceiling), or null when the payload carried
 * no units with a known maximum.
 */
export function recordedRushedPct(projected: Record<string, unknown>): number | null {
  const townHallLevel = numberOr(projected.townHallLevel, 0);
  if (townHallLevel < 1) return null;
  const verdict: RushedVerdict = computeRushed(
    playerToUnitEntries(
      toRecordedUnits(projected.troops),
      toRecordedUnits(projected.spells),
      toRecordedUnits(projected.heroes),
      toRecordedUnits(projected.heroEquipment),
      { kind: 'townHall', townHallLevel },
    ),
  );
  if (verdict.overallPercent === null) return null;
  return Math.round(verdict.overallPercent * 100) / 100;
}

/**
 * The donation health % one audited clan records: the share of
 * members-with-data at or above the 1:1 target, the same number the clan
 * header's health chip reads. Null when no member has data.
 */
export function recordedDonationHealthPct(projected: Record<string, unknown>): number | null {
  const members = toDonationMembers(projected.memberList);
  if (members.length === 0) return null;
  const { summary } = computeDonationBalance(members, DEFAULT_DONATION_TARGET);
  if (summary.healthShare === null) return null;
  return Math.round(summary.healthShare * 100 * 100) / 100;
}

export interface StatsRecorderOptions {
  config?: SupabaseConfig | null;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export function createStatsRecorder(options: StatsRecorderOptions = {}): StatsRecorderClient | null {
  const config = options.config === undefined ? supabaseConfig() : options.config;
  if (!config) return null;

  const restUrl = `${config.url}/rest/v1/rpc`;
  const serviceRoleKey = config.serviceRoleKey;

  const doFetch: FetchLike = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function callRpc(name: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await doFetch(`${restUrl}/${name}`, {
          method: 'POST',
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(args),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) return null;
      if (response.status === 204) return {};
      const parsed: unknown = await response.json();
      return isRecord(parsed) ? parsed : null;
    } catch {
      // Best-effort by design (the header comment): drop and move on.
      return null;
    }
  }

  function parseProjected(body: string): Record<string, unknown> | null {
    try {
      const parsed: unknown = JSON.parse(body);
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  return {
    async recordPlayerAudit(projectedBody: string): Promise<void> {
      const projected = parseProjected(projectedBody);
      if (!projected) return;
      const tag = typeof projected.tag === 'string' ? projected.tag : '';
      if (tag === '') return;
      await callRpc('bump_entity_stat', {
        p_kind: 'player',
        p_tag: tag,
        p_name: typeof projected.name === 'string' && projected.name !== '' ? projected.name : tag,
        p_th_or_level: numberOr(projected.townHallLevel, 0),
        p_rushed_pct: recordedRushedPct(projected),
      });
    },

    async recordClanAudit(projectedBody: string): Promise<void> {
      const projected = parseProjected(projectedBody);
      if (!projected) return;
      const tag = typeof projected.tag === 'string' ? projected.tag : '';
      if (tag === '') return;
      const memberCount = Array.isArray(projected.memberList) ? projected.memberList.length : null;
      await callRpc('bump_entity_stat', {
        p_kind: 'clan',
        p_tag: tag,
        p_name: typeof projected.name === 'string' && projected.name !== '' ? projected.name : tag,
        p_th_or_level: numberOr(projected.clanLevel, 0),
        p_donation_health_pct: recordedDonationHealthPct(projected),
        p_members_count: memberCount,
      });
    },

    async bumpPlatform(counters: PlatformCounterBump): Promise<void> {
      const any =
        (counters.playerAudits ?? 0) !== 0 ||
        (counters.clanAudits ?? 0) !== 0 ||
        (counters.comparisons ?? 0) !== 0 ||
        (counters.cacheHits ?? 0) !== 0 ||
        (counters.upstreamCalls ?? 0) !== 0;
      if (!any) return;
      await callRpc('bump_platform_stats', {
        p_player_audits: counters.playerAudits ?? 0,
        p_clan_audits: counters.clanAudits ?? 0,
        p_comparisons_run: counters.comparisons ?? 0,
        p_cache_hits: counters.cacheHits ?? 0,
        p_upstream_calls: counters.upstreamCalls ?? 0,
      });
    },

    async readStats(): Promise<Record<string, unknown> | null> {
      return callRpc('get_platform_stats', {});
    },

    async runMaintenance(): Promise<Record<string, unknown> | null> {
      return callRpc('run_storage_maintenance', {});
    },
  };
}

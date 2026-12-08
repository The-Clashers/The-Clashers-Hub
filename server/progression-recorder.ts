// On-visit scalar progression recorder (T-M5-6, FR-22, SR-25; docs/concept/
// 10-database-and-isr-architecture.md section 5 table 2 row 1).
//
// When the proxy tier serves a fresh player payload, the player branch of the
// route's bookkeeping hands the projected body here. The recorder:
//   1. skips unbound tags (only bound villages record progression), via one
//      linked_coc_accounts lookup through PostgREST with the service role;
//   2. reads the tag's latest snapshot row;
//   3. skips when today already has a row (max 1/day per bound tag, the same
//      rule the (player_tag, snapshot_date) primary key enforces structurally);
//   4. skips when every metric is unchanged since the latest row ("only when
//      metrics change", SR-25 — the comparison reads SNAPSHOT_METRIC_KEYS);
//   5. otherwise upserts one ~250-byte scalar row; the database's
//      trim_progression_ring_buffer trigger keeps the 90-row ring per tag.
//
// Everything is best-effort by design, mirroring the stats recorder (SR-22):
// no Supabase env means a null client and the route skips recording entirely
// (local dev, CI); a slow or failed PostgREST call is dropped, never
// propagated into a response. The route tier schedules this through
// scheduleBackground, so recording never adds latency to a visitor.

import {
  buildSnapshotPayload,
  snapshotMetricsEqual,
} from './progression-snapshot';
import { supabaseConfig, type SupabaseConfig } from './env';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_TIMEOUT_MS = 2_500;

/** The latest-row column list: snapshot_date plus the metric keys, so the
 * fetched row compares directly against the built payload. */
const LATEST_ROW_SELECT =
  'snapshot_date,town_hall_level,rushed_pct,heroes_pct,troops_pct,spells_pct,equipment_pct,pets_siege_pct,hero_levels_sum,trophies,war_stars,donations';

export interface ProgressionRecorderClient {
  /** Records one on-visit snapshot for a bound tag when the metrics moved. */
  recordSnapshot(projectedBody: string): Promise<void>;
}

export interface ProgressionRecorderOptions {
  config?: SupabaseConfig | null;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  now?: () => Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createProgressionRecorder(
  options: ProgressionRecorderOptions = {},
): ProgressionRecorderClient | null {
  const resolvedConfig =
    options.config === undefined ? supabaseConfig() : options.config;
  if (!resolvedConfig) return null;
  const config: SupabaseConfig = resolvedConfig;

  const doFetch: FetchLike = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const now = options.now ?? (() => new Date());

  const headers = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    'Content-Type': 'application/json',
  };

  async function postgrest(path: string, init: RequestInit): Promise<Response | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await doFetch(`${config.url}/rest/v1/${path}`, {
        ...init,
        headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
        signal: controller.signal,
      });
    } catch {
      // Best-effort by design: drop and move on.
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async recordSnapshot(projectedBody: string): Promise<void> {
      let projected: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(projectedBody);
        if (!isRecord(parsed)) return;
        projected = parsed;
      } catch {
        return;
      }

      const tag = typeof projected.tag === 'string' ? projected.tag : '';
      if (tag === '') return;

      // 1. Bound tags only (FR-22 records progression for bound villages).
      const boundRes = await postgrest(
        `linked_coc_accounts?select=player_tag&player_tag=eq.${encodeURIComponent(tag)}`,
        { method: 'GET' },
      );
      if (!boundRes || !boundRes.ok) return;
      let boundRows: unknown;
      try {
        boundRows = await boundRes.json();
      } catch {
        return;
      }
      if (!Array.isArray(boundRows) || boundRows.length === 0) return;

      // 2. The latest row the "on metric change" rule compares against.
      let latest: Record<string, unknown> | null = null;
      const latestRes = await postgrest(
        `player_progression_snapshots?select=${LATEST_ROW_SELECT}&player_tag=eq.${encodeURIComponent(tag)}&order=snapshot_date.desc&limit=1`,
        { method: 'GET' },
      );
      if (latestRes && latestRes.ok) {
        try {
          const rows: unknown = await latestRes.json();
          if (Array.isArray(rows) && rows.length > 0 && isRecord(rows[0])) {
            latest = rows[0];
          }
        } catch {
          latest = null;
        }
      }

      const snapshot = buildSnapshotPayload(projected, tag, now());

      // 3. Max 1/day: today's row exists, whatever its metrics.
      const today = typeof snapshot.snapshot_date === 'string' ? snapshot.snapshot_date : '';
      if (latest) {
        const latestDate = String(latest.snapshot_date ?? '').slice(0, 10);
        if (latestDate === today) return;
      }

      // 4. Only when metrics change: an identical latest row is a skip.
      if (latest && snapshotMetricsEqual(latest, snapshot)) return;

      // 5. Upsert the day's row; the ring-buffer trigger prunes beyond 90.
      await postgrest('player_progression_snapshots?on_conflict=player_tag,snapshot_date', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(snapshot),
      }).then(() => undefined);
    },
  };
}

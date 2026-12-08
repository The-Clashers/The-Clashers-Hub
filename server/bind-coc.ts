// Authenticated 1:1 Clash of Clans account binding handler (T-M5-5, FR-21,
// SR-24, AC-13; docs/concept/10-database-and-isr-architecture.md section 6).
//
// POST /api/account/bind-coc:
//   1. Validate Supabase session JWT (Authorization: Bearer <access_token>).
//   2. Normalize playerTag and validate apiToken presence.
//   3. Call CoC POST /players/{tag}/verifytoken via RoyaleAPI proxy.
//   4. Discard apiToken immediately (never logged, cached, or persisted).
//   5. Map invalid/expired token to 422 { error: 'invalid_coc_token', tag }.
//   6. Fetch player profile, compute initial computeRushed(...) scalar summary,
//      upsert 1:1 into public.linked_coc_accounts (409 on tag conflict), seed
//      public.player_progression_snapshots, and mark entity_stats.is_verified_bound.
//
// DELETE /api/account/bind-coc:
//   1. Validate Supabase session JWT.
//   2. Delete the caller's 1:1 row from public.linked_coc_accounts.

import { computeRushed, playerToUnitEntries } from '../src/engines/rushed';
import {
  badRequest,
  internalError,
  jsonResponse,
  upstreamBusy,
  upstreamUnreachable,
} from './contract';
import { supabaseConfig, type SupabaseConfig } from './env';
import { encodeTag, normalizeTag } from './tags';
import {
  fetchUpstream,
  postUpstream,
  UpstreamBusyError,
  UpstreamUnreachableError,
  type FetchLike,
  type UpstreamResponse,
} from './upstream';

export interface BindCocDeps {
  supabase?: SupabaseConfig | null;
  fetchImpl?: FetchLike;
  postUpstreamFn?: (path: string, payload: unknown) => Promise<UpstreamResponse>;
  fetchUpstreamFn?: (path: string) => Promise<UpstreamResponse>;
  now?: () => Date;
}

export interface BoundCocAccount {
  playerTag: string;
  playerName: string;
  townHallLevel: number;
  clanTag: string | null;
  clanName: string | null;
  verifiedAt: string;
}

const DEFAULT_TIMEOUT_MS = 3_500;
const INVALID_TOKEN_DETAIL =
  'Invalid or expired Clash of Clans API token. Open Clash of Clans -> Settings -> More Settings -> API Token -> Show and copy a fresh token.';
const ALREADY_BOUND_DETAIL = 'This Clash of Clans tag is already bound to another account';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function unauthorized(detail: string): Response {
  return jsonResponse(401, { error: 'unauthorized', detail });
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

async function verifySupabaseJwt(
  cfg: SupabaseConfig,
  accessToken: string,
  doFetch: FetchLike,
): Promise<{ userId: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await doFetch(`${cfg.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (isRecord(data) && typeof data.id === 'string' && data.id.length > 0) {
      return { userId: data.id };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface RawUnit {
  name: string;
  level: number;
  maxLevel: number | null;
  village: string;
}

function toRawUnits(raw: unknown): RawUnit[] {
  if (!Array.isArray(raw)) return [];
  const units: RawUnit[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.name !== 'string' || entry.name === '') continue;
    units.push({
      name: entry.name,
      level: numberOr(entry.level, 1),
      maxLevel:
        typeof entry.maxLevel === 'number' && Number.isFinite(entry.maxLevel)
          ? entry.maxLevel
          : null,
      village: typeof entry.village === 'string' ? entry.village : 'home',
    });
  }
  return units;
}

function sumHeroLevels(rawHeroes: unknown): number {
  if (!Array.isArray(rawHeroes)) return 0;
  let total = 0;
  for (const entry of rawHeroes) {
    if (!isRecord(entry)) continue;
    if (typeof entry.village === 'string' && entry.village !== 'home') continue;
    total += numberOr(entry.level, 0);
  }
  return total;
}

function roundPct(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function categoryPct(
  verdict: ReturnType<typeof computeRushed>,
  category: 'heroes' | 'troops' | 'spells' | 'petsSiege',
): number | null {
  const found = verdict.categories.find((c) => c.category === category);
  return found ? roundPct(found.percent) : null;
}

function buildSnapshotPayload(player: Record<string, unknown>, playerTag: string, now: Date) {
  const townHallLevel = numberOr(player.townHallLevel, 0);
  const troops = toRawUnits(player.troops);
  const spells = toRawUnits(player.spells);
  const heroes = toRawUnits(player.heroes);
  const heroEquipment = toRawUnits(player.heroEquipment);

  const entries = playerToUnitEntries(troops, spells, heroes, heroEquipment, {
    kind: 'townHall',
    townHallLevel,
  });
  const verdict = computeRushed(entries);

  return {
    player_tag: playerTag,
    snapshot_date: now.toISOString().slice(0, 10),
    town_hall_level: townHallLevel,
    rushed_pct: roundPct(verdict.overallPercent) ?? 0,
    heroes_pct: categoryPct(verdict, 'heroes'),
    troops_pct: categoryPct(verdict, 'troops'),
    spells_pct: categoryPct(verdict, 'spells'),
    equipment_pct: null,
    pets_siege_pct: categoryPct(verdict, 'petsSiege'),
    hero_levels_sum: sumHeroLevels(player.heroes),
    trophies: numberOr(player.trophies, 0),
    war_stars: numberOr(player.warStars, 0),
    donations: numberOr(player.donations, 0),
  };
}

async function postgrestRequest(
  cfg: SupabaseConfig,
  path: string,
  init: RequestInit,
  doFetch: FetchLike,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    return await doFetch(`${cfg.url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function createBindCocHandler(deps: BindCocDeps = {}) {
  return async function handleBindCoc(request: Request): Promise<Response> {
    if (request.method !== 'POST' && request.method !== 'DELETE') {
      return jsonResponse(405, {
        error: 'bad_request',
        detail: 'only POST and DELETE are supported',
      });
    }

    const cfg = deps.supabase !== undefined ? deps.supabase : supabaseConfig();
    if (!cfg) {
      return jsonResponse(503, {
        error: 'upstream_unreachable',
        detail: 'Account binding requires Supabase configuration.',
      });
    }

    const accessToken = bearerToken(request);
    if (!accessToken) {
      return unauthorized('Missing Bearer session token.');
    }

    const doFetch: FetchLike = deps.fetchImpl ?? fetch;
    const authUser = await verifySupabaseJwt(cfg, accessToken, doFetch);
    if (!authUser) {
      return unauthorized('Invalid or expired session token.');
    }

    if (request.method === 'DELETE') {
      try {
        const res = await postgrestRequest(
          cfg,
          `linked_coc_accounts?user_id=eq.${encodeURIComponent(authUser.userId)}`,
          { method: 'DELETE' },
          doFetch,
        );
        if (!res.ok) return internalError();
        return jsonResponse(200, { unbound: true });
      } catch {
        return internalError();
      }
    }

    // POST: parse { playerTag, apiToken }
    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return badRequest('Request body must be valid JSON.');
    }

    if (!isRecord(parsedBody)) {
      return badRequest('Request body must be a JSON object.');
    }

    const rawTag = typeof parsedBody.playerTag === 'string' ? parsedBody.playerTag : '';
    const canonicalTag = normalizeTag(rawTag);
    if (!canonicalTag) {
      return badRequest('Enter a valid Clash of Clans player tag (e.g. #2PP).');
    }

    const apiToken = typeof parsedBody.apiToken === 'string' ? parsedBody.apiToken.trim() : '';
    if (apiToken.length === 0) {
      return badRequest('In-game API token is required.');
    }

    const doPostUpstream = deps.postUpstreamFn ?? ((p, body) => postUpstream(p, body));
    const doFetchUpstream = deps.fetchUpstreamFn ?? ((p) => fetchUpstream(p));

    // Verify ownership against CoC API and immediately discard apiToken.
    let verifyRes: UpstreamResponse;
    try {
      verifyRes = await doPostUpstream(`/players/${encodeTag(canonicalTag)}/verifytoken`, {
        token: apiToken,
      });
    } catch (err) {
      if (err instanceof UpstreamBusyError) return upstreamBusy(err.retryAfterSeconds);
      if (err instanceof UpstreamUnreachableError) return upstreamUnreachable();
      return internalError();
    }

    if (verifyRes.status === 404) {
      return jsonResponse(404, {
        error: 'not_found',
        detail: `No player exists with tag ${canonicalTag}.`,
      });
    }

    if (verifyRes.status === 400 || verifyRes.status === 403) {
      return jsonResponse(422, {
        error: 'invalid_coc_token',
        tag: canonicalTag,
        detail: INVALID_TOKEN_DETAIL,
      });
    }

    if (verifyRes.status < 200 || verifyRes.status >= 300) {
      return upstreamUnreachable();
    }

    let verifyStatus: string | null = null;
    try {
      const verifyJson: unknown = JSON.parse(verifyRes.body);
      if (isRecord(verifyJson) && typeof verifyJson.status === 'string') {
        verifyStatus = verifyJson.status;
      }
    } catch {
      verifyStatus = null;
    }

    if (verifyStatus !== 'ok') {
      return jsonResponse(422, {
        error: 'invalid_coc_token',
        tag: canonicalTag,
        detail: INVALID_TOKEN_DETAIL,
      });
    }

    // Fetch player profile to populate linked_coc_accounts & seed initial snapshot.
    let playerRes: UpstreamResponse;
    try {
      playerRes = await doFetchUpstream(`/players/${encodeTag(canonicalTag)}`);
    } catch (err) {
      if (err instanceof UpstreamBusyError) return upstreamBusy(err.retryAfterSeconds);
      if (err instanceof UpstreamUnreachableError) return upstreamUnreachable();
      return internalError();
    }

    if (playerRes.status === 404) {
      return jsonResponse(404, {
        error: 'not_found',
        detail: `No player exists with tag ${canonicalTag}.`,
      });
    }
    if (playerRes.status < 200 || playerRes.status >= 300) {
      return upstreamUnreachable();
    }

    let playerObj: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(playerRes.body);
      if (!isRecord(parsed)) return upstreamUnreachable();
      playerObj = parsed;
    } catch {
      return upstreamUnreachable();
    }

    const now = (deps.now ?? (() => new Date()))();
    const verifiedAt = now.toISOString();
    const playerName =
      typeof playerObj.name === 'string' && playerObj.name.length > 0
        ? playerObj.name
        : canonicalTag;
    const townHallLevel = numberOr(playerObj.townHallLevel, 1);
    const clan = isRecord(playerObj.clan) ? playerObj.clan : null;
    const clanTag = clan && typeof clan.tag === 'string' ? clan.tag : null;
    const clanName = clan && typeof clan.name === 'string' ? clan.name : null;

    // Upsert 1:1 binding on user_id; unique(player_tag) rejects tags bound to another user.
    try {
      const upsertRes = await postgrestRequest(
        cfg,
        'linked_coc_accounts?on_conflict=user_id',
        {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            user_id: authUser.userId,
            player_tag: canonicalTag,
            player_name: playerName,
            town_hall_level: townHallLevel,
            clan_tag: clanTag,
            clan_name: clanName,
            verified_at: verifiedAt,
          }),
        },
        doFetch,
      );

      if (upsertRes.status === 409) {
        return jsonResponse(409, { error: 'bad_request', detail: ALREADY_BOUND_DETAIL });
      }
      if (!upsertRes.ok) {
        const errText = await upsertRes.text().catch(() => '');
        if (errText.includes('23505')) {
          return jsonResponse(409, { error: 'bad_request', detail: ALREADY_BOUND_DETAIL });
        }
        return internalError();
      }

      // Seed initial scalar progression snapshot (best-effort).
      const snapshot = buildSnapshotPayload(playerObj, canonicalTag, now);
      await postgrestRequest(
        cfg,
        'player_progression_snapshots?on_conflict=player_tag,snapshot_date',
        {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(snapshot),
        },
        doFetch,
      ).catch(() => undefined);

      // Mark entity_stats.is_verified_bound = true when a stats row exists (best-effort).
      await postgrestRequest(
        cfg,
        `entity_stats?entity_key=eq.${encodeURIComponent(`player:${canonicalTag}`)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ is_verified_bound: true }),
        },
        doFetch,
      ).catch(() => undefined);
    } catch {
      return internalError();
    }

    const bound: BoundCocAccount = {
      playerTag: canonicalTag,
      playerName,
      townHallLevel,
      clanTag,
      clanName,
      verifiedAt,
    };

    return jsonResponse(200, { bound });
  };
}

// The five read routes (docs/concept/04-api-strategy section 5). Each
// handler: validate input, check the TTL cache, maybe call upstream through
// the proxy, map the outcome to the error contract, and answer with the
// data's age. Handlers are web-standard Request -> Response functions, so
// the same code runs on the function platform and in the local dev server.

import { TtlCache } from './cache';
import { projectPayload, type RouteKind } from './cache-projector';
import {
  createSupabaseCache,
  ROUTE_CACHE_POLICY,
  scheduleBackground,
  type SupabaseCacheClient,
  type WaitUntilFn,
} from './supabase-cache';
import {
  createStatsRecorder,
  type StatsRecorderClient,
} from './stats-recorder';
import {
  createProgressionRecorder,
  type ProgressionRecorderClient,
} from './progression-recorder';
import { fetchUpstream, UpstreamBusyError, UpstreamUnreachableError, type UpstreamResponse } from './upstream';
import { encodeTag, normalizeTag } from './tags';
import * as contract from './contract';

export type RouteHandler = (request: Request) => Promise<Response>;

// Route TTLs in ms, mirroring the client staleTime values so the two cache
// layers decay together (docs/concept/06-data-flow-and-caching section 2).
const TTL = {
  search: 60_000,
  clan: 180_000,
  player: 300_000,
  war: 120_000,
  warlog: 600_000,
} as const;

// 404 answers cache briefly so a nonexistent tag is not hammered by retries
// (docs/concept/06-data-flow-and-caching section 2).
const NEGATIVE_TTL_MS = 30_000;

const PRIVATE_WARLOG_BODY = JSON.stringify({ private: true });

type Outcome =
  | { kind: 'data'; body: string }
  | { kind: 'private' }
  | { kind: 'notFound' }
  | { kind: 'busy'; retryAfterSeconds: number }
  | { kind: 'unreachable' }
  | { kind: 'badRequest'; detail: string };

type Classifier = (status: number, body: string) => Outcome;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The machine-readable reason an upstream error body carries ("accessDenied",
 * "badName", …), or null. The warlog classifier keys off this field. */
function upstreamReason(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed) && typeof parsed.reason === 'string') {
      return parsed.reason;
    }
  } catch {
    // fall through to the generic detail
  }
  return null;
}

/** The human-readable sentence an upstream error body carries when it has
 * one ("clanName must have at least three characters"). The live API sends
 * both a reason and a message on validation failures; the message is what a
 * visitor can read, so it wins the bad_request detail when present. */
function upstreamMessage(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed) && typeof parsed.message === 'string') {
      return parsed.message;
    }
  } catch {
    // fall through to the generic detail
  }
  return null;
}

/** Default upstream mapping per the error contract. */
export function classifyUpstream(status: number, body: string): Outcome {
  if (status === 200) return { kind: 'data', body };
  if (status === 404) return { kind: 'notFound' };
  if (status === 400) {
    const detail = upstreamMessage(body) ?? upstreamReason(body) ?? 'upstream rejected the request';
    return { kind: 'badRequest', detail };
  }
  return { kind: 'unreachable' };
}

/** Warlog mapping: a 403 there is the private state, a state, not an error.
 * The live API answers a private log with reason accessDenied (verified
 * tag-dependent on the real endpoint); privateWarLog is accepted too in case
 * the reason string is ever made explicit. Any other 403 reason stays an
 * upstream failure. */
export function classifyWarlog(status: number, body: string): Outcome {
  if (status === 403) {
    const reason = upstreamReason(body) ?? '';
    return reason === 'accessDenied' || reason === 'privateWarLog' ? { kind: 'private' } : { kind: 'unreachable' };
  }
  return classifyUpstream(status, body);
}

/** Injects fetchedAt (epoch ms) and age (seconds since the upstream fetch) into a success body. */
export function withAge(body: string, storedAt: number, now: number = Date.now()): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed)) {
      parsed.fetchedAt = storedAt;
      parsed.age = Math.max(0, Math.floor((now - storedAt) / 1_000));
      return JSON.stringify(parsed);
    }
  } catch {
    // Not a JSON object: serve the body verbatim rather than failing.
  }
  return body;
}

// ---------- search input ----------

export interface SearchQuery {
  cacheKey: string;
  upstreamPath: string;
}

const WAR_FREQUENCIES = new Set([
  'always',
  'moreThanOncePerWeek',
  'oncePerWeek',
  'lessThanOncePerWeek',
  'never',
]);

function optionalInt(url: URL, name: string, min: number, max: number): number | undefined | string {
  const raw = url.searchParams.get(name);
  if (raw === null) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    return `${name} must be an integer between ${min} and ${max}`;
  }
  return value;
}

/**
 * Validates the search filters and builds both the canonical cache key
 * (every distinguishing input included, so two searches never alias) and the
 * upstream path. Returns a detail string when validation fails.
 */
export function parseSearchQuery(url: URL): { ok: true; query: SearchQuery } | { ok: false; detail: string } {
  const upstream = new URLSearchParams();
  const cacheParts: string[] = [];

  const name = (url.searchParams.get('name') ?? '').trim();
  if (name.length < 1) return { ok: false, detail: 'name is required' };
  // The game API rejects clan-name searches shorter than three characters
  // (a two-character name travels all the way upstream just to come back as
  // a 400 badName). The tier mirrors the floor so the rejection costs ~1 ms
  // and carries our own sentence instead of upstream's reason code.
  if (name.length < 3) return { ok: false, detail: 'name must be at least three characters' };
  if (name.length > 64) return { ok: false, detail: 'name is too long' };
  upstream.set('name', name);
  cacheParts.push(`name=${name}`);

  const minMembers = optionalInt(url, 'minMembers', 1, 50);
  if (typeof minMembers === 'string') return { ok: false, detail: minMembers };
  if (minMembers !== undefined) {
    upstream.set('minMembers', String(minMembers));
    cacheParts.push(`minMembers=${minMembers}`);
  }

  // The upper half of the clan-size pair (the screen merges the two into one
  // "Clan size" control: up to 10 / 10-30 / 30-49 / full 50).
  const maxMembers = optionalInt(url, 'maxMembers', 1, 50);
  if (typeof maxMembers === 'string') return { ok: false, detail: maxMembers };
  if (maxMembers !== undefined) {
    upstream.set('maxMembers', String(maxMembers));
    cacheParts.push(`maxMembers=${maxMembers}`);
  }

  const minClanLevel = optionalInt(url, 'minClanLevel', 1, 30);
  if (typeof minClanLevel === 'string') return { ok: false, detail: minClanLevel };
  if (minClanLevel !== undefined) {
    upstream.set('minClanLevel', String(minClanLevel));
    cacheParts.push(`minClanLevel=${minClanLevel}`);
  }

  // Minimum clan points: the "competitive clans" ladder (10k / 20k / …).
  const minClanPoints = optionalInt(url, 'minClanPoints', 1, 100_000);
  if (typeof minClanPoints === 'string') return { ok: false, detail: minClanPoints };
  if (minClanPoints !== undefined) {
    upstream.set('minClanPoints', String(minClanPoints));
    cacheParts.push(`minClanPoints=${minClanPoints}`);
  }

  const warFrequency = url.searchParams.get('warFrequency');
  if (warFrequency !== null) {
    if (!WAR_FREQUENCIES.has(warFrequency)) {
      return { ok: false, detail: 'warFrequency must be one of always, moreThanOncePerWeek, oncePerWeek, lessThanOncePerWeek, never' };
    }
    upstream.set('frequency', warFrequency);
    cacheParts.push(`frequency=${warFrequency}`);
  }

  const locationId = optionalInt(url, 'locationId', 0, 99_999_999);
  if (typeof locationId === 'string') return { ok: false, detail: locationId };
  if (locationId !== undefined) {
    upstream.set('locationId', String(locationId));
    cacheParts.push(`locationId=${locationId}`);
  }

  // Clan label (Clan Wars, International, Relaxed, …): the ids the game API
  // assigns live in the 56xxxxxx range; the bound stays loose like
  // locationId's because the exact set is upstream's to grow.
  const labelId = optionalInt(url, 'labelId', 1, 99_999_999);
  if (typeof labelId === 'string') return { ok: false, detail: labelId };
  if (labelId !== undefined) {
    upstream.set('labelId', String(labelId));
    cacheParts.push(`labelId=${labelId}`);
  }

  const limit = optionalInt(url, 'limit', 1, 100);
  if (typeof limit === 'string') return { ok: false, detail: limit };
  if (limit !== undefined) {
    upstream.set('limit', String(limit));
    cacheParts.push(`limit=${limit}`);
  }

  const after = url.searchParams.get('after');
  if (after !== null) {
    if (after.length < 1 || after.length > 256) {
      return { ok: false, detail: 'after must be a paging cursor' };
    }
    upstream.set('after', after);
    cacheParts.push(`after=${after}`);
  }

  return {
    ok: true,
    query: {
      cacheKey: `search|${cacheParts.join('|')}`,
      upstreamPath: `/clans?${upstream.toString()}`,
    },
  };
}

// ---------- shared serving engine ----------

export interface RouteDefinition {
  routeKind: RouteKind;
  cache: TtlCache;
  ttlMs: number;
  negativeTtlMs: number;
  cacheKey: string;
  upstreamPath: string;
  /** Included in not_found bodies for tag routes. */
  tag?: string;
  classify: Classifier;
  supabaseCache?: SupabaseCacheClient | null;
  /** The stats recorder; when omitted the env-configured one is used,
   * and null (no Supabase) turns all recording into no-ops. */
  statsRecorder?: StatsRecorderClient | null;
  /** The on-visit progression snapshot recorder for bound tags; when
   * omitted the env-configured one is used, and null (no Supabase) turns
   * snapshot recording into a no-op. Player routes only. */
  progressionRecorder?: ProgressionRecorderClient | null;
  waitUntil?: WaitUntilFn;
  fetchUpstreamImpl?: (path: string) => Promise<UpstreamResponse>;
  now?: () => number;
}

let cachedSupabaseClient: SupabaseCacheClient | null | undefined;
function defaultSupabaseCache(): SupabaseCacheClient | null {
  if (cachedSupabaseClient === undefined) {
    cachedSupabaseClient = createSupabaseCache();
  }
  return cachedSupabaseClient;
}

let cachedStatsRecorder: StatsRecorderClient | null | undefined;
function defaultStatsRecorder(): StatsRecorderClient | null {
  if (cachedStatsRecorder === undefined) {
    cachedStatsRecorder = createStatsRecorder();
  }
  return cachedStatsRecorder;
}

let cachedProgressionRecorder: ProgressionRecorderClient | null | undefined;
function defaultProgressionRecorder(): ProgressionRecorderClient | null {
  if (cachedProgressionRecorder === undefined) {
    cachedProgressionRecorder = createProgressionRecorder();
  }
  return cachedProgressionRecorder;
}

/**
 * The proxy-fetch bookkeeping (SR-22): one background task per served
 * response. Player and clan misses also upsert the audited entity's
 * summary row through the same shared engine math the screens use; every
 * upstream call and every cache-served hit bumps the daily platform
 * counters. All of it is best-effort and scheduled, never awaited inline.
 */
function recordProxyFetch(
  recorder: StatsRecorderClient,
  routeKind: RouteKind,
  projectedBody: string,
): Promise<void> {
  switch (routeKind) {
    case 'player':
      return recorder
        .recordPlayerAudit(projectedBody)
        .then(() => recorder.bumpPlatform({ playerAudits: 1, upstreamCalls: 1 }));
    case 'clan':
      return recorder
        .recordClanAudit(projectedBody)
        .then(() => recorder.bumpPlatform({ clanAudits: 1, upstreamCalls: 1 }));
    default:
      return recorder.bumpPlatform({ upstreamCalls: 1 });
  }
}

async function fetchAndClassify(
  definition: RouteDefinition,
): Promise<Outcome> {
  const doUpstream = definition.fetchUpstreamImpl ?? fetchUpstream;
  try {
    const response = await doUpstream(definition.upstreamPath);
    const outcome = definition.classify(response.status, response.body);
    if (outcome.kind === 'unreachable') {
      console.warn('[upstream] unreachable status', {
        route: definition.routeKind,
        status: response.status,
        reason: upstreamReason(response.body),
      });
    }
    return outcome;
  } catch (error) {
    if (error instanceof UpstreamBusyError) {
      return { kind: 'busy', retryAfterSeconds: error.retryAfterSeconds };
    }
    if (error instanceof UpstreamUnreachableError) {
      console.warn('[upstream] network/timeout error', {
        route: definition.routeKind,
        cause: error.cause instanceof Error ? error.cause.message : String(error.cause ?? ''),
      });
      return { kind: 'unreachable' };
    }
    throw error;
  }
}

export async function serve(definition: RouteDefinition): Promise<Response> {
  const nowFn = definition.now ?? Date.now;
  const nowMs = nowFn();
  const policy = ROUTE_CACHE_POLICY[definition.routeKind];
  const edgeHeader = contract.edgeCacheControl(policy.freshSeconds, policy.edgeSwrSeconds);
  // The proxy-fetch bookkeeping client (SR-22): null whenever Supabase is
  // unconfigured, in which case every recording below is a no-op.
  const statsRecorder =
    definition.statsRecorder === undefined ? defaultStatsRecorder() : definition.statsRecorder;
  // The on-visit progression recorder (SR-25): the same null-when-
  // unconfigured rule, and only the player route ever schedules it.
  const progressionRecorder =
    definition.progressionRecorder === undefined
      ? defaultProgressionRecorder()
      : definition.progressionRecorder;

  const cached = definition.cache.get(definition.cacheKey);
  if (cached) {
    if (cached.status === 200) {
      if (statsRecorder) {
        scheduleBackground(statsRecorder.bumpPlatform({ cacheHits: 1 }), definition.waitUntil);
      }
      return contract.rawJson(200, withAge(cached.body, cached.storedAt, nowMs), {
        'x-cache': 'HIT',
        'cache-control': edgeHeader,
      });
    }
    return contract.rawJson(cached.status, cached.body, { 'x-cache': 'HIT' });
  }

  const l3Client =
    definition.supabaseCache === undefined ? defaultSupabaseCache() : definition.supabaseCache;
  const l3Hit = l3Client ? await l3Client.get(definition.cacheKey, nowMs) : null;

  const storeSuccess = (rawBody: string, isPrivateWarlog: boolean): { body: string; fetchedAtMs: number } => {
    const projected = isPrivateWarlog ? PRIVATE_WARLOG_BODY : projectPayload(definition.routeKind, rawBody);
    const fetchedAtMs = nowFn();
    definition.cache.set(
      definition.cacheKey,
      { status: 200, body: projected, storedAt: fetchedAtMs },
      definition.ttlMs,
    );
    if (l3Client) {
      scheduleBackground(
        l3Client.upsert({
          cacheKey: definition.cacheKey,
          routeKind: definition.routeKind,
          status: 200,
          body: projected,
          fetchedAtMs,
        }),
        definition.waitUntil,
      );
    }
    if (statsRecorder) {
      scheduleBackground(recordProxyFetch(statsRecorder, definition.routeKind, projected), definition.waitUntil);
    }
    // The on-visit snapshot (FR-22 "on-visit for bound villages"): only fresh
    // upstream player payloads can move a bound village's metrics, so only
    // the store-success paths schedule it — never cache hits, never the
    // other routes. The recorder itself skips unbound tags, unchanged
    // metrics, and second writes on the same day.
    if (progressionRecorder && definition.routeKind === 'player') {
      scheduleBackground(progressionRecorder.recordSnapshot(projected), definition.waitUntil);
    }
    return { body: projected, fetchedAtMs };
  };

  if (l3Hit && l3Hit.state === 'fresh') {
    const remainingFreshMs = Math.max(
      1_000,
      policy.freshSeconds * 1_000 - Math.max(0, nowMs - l3Hit.fetchedAtMs),
    );
    if (l3Hit.status === 200) {
      definition.cache.set(
        definition.cacheKey,
        { status: 200, body: l3Hit.body, storedAt: l3Hit.fetchedAtMs },
        Math.min(definition.ttlMs, remainingFreshMs),
      );
      if (l3Client) {
        scheduleBackground(l3Client.touch(definition.cacheKey, nowMs), definition.waitUntil);
      }
      if (statsRecorder) {
        scheduleBackground(statsRecorder.bumpPlatform({ cacheHits: 1 }), definition.waitUntil);
      }
      return contract.rawJson(200, withAge(l3Hit.body, l3Hit.fetchedAtMs, nowMs), {
        'x-cache': 'SUPABASE-HIT',
        'cache-control': edgeHeader,
      });
    }
    definition.cache.set(
      definition.cacheKey,
      { status: l3Hit.status, body: l3Hit.body, storedAt: l3Hit.fetchedAtMs },
      definition.negativeTtlMs,
    );
    return contract.rawJson(l3Hit.status, l3Hit.body, { 'x-cache': 'SUPABASE-HIT' });
  }

  if (l3Hit && l3Hit.state === 'stale' && l3Hit.status === 200) {
    if (l3Client) {
      scheduleBackground(
        (async () => {
          const outcome = await fetchAndClassify(definition);
          if (outcome.kind === 'data') {
            storeSuccess(outcome.body, false);
          } else if (outcome.kind === 'private') {
            storeSuccess(PRIVATE_WARLOG_BODY, true);
          }
        })(),
        definition.waitUntil,
      );
    }
    // Serving the stale row is still a cache serve: the counter reads it.
    if (statsRecorder) {
      scheduleBackground(statsRecorder.bumpPlatform({ cacheHits: 1 }), definition.waitUntil);
    }
    return contract.rawJson(200, withAge(l3Hit.body, l3Hit.fetchedAtMs, nowMs), {
      'x-cache': 'SUPABASE-STALE',
      'cache-control': edgeHeader,
    });
  }

  const outcome = await fetchAndClassify(definition);

  switch (outcome.kind) {
    case 'data': {
      const { body, fetchedAtMs } = storeSuccess(outcome.body, false);
      return contract.rawJson(200, withAge(body, fetchedAtMs, fetchedAtMs), {
        'x-cache': 'MISS',
        'cache-control': edgeHeader,
      });
    }
    case 'private': {
      // storeSuccess already scheduled the proxy-fetch bookkeeping: the
      // warlog branch of recordProxyFetch counts the upstream call, and a
      // private log audits no entity.
      const { body, fetchedAtMs } = storeSuccess(PRIVATE_WARLOG_BODY, true);
      return contract.rawJson(200, withAge(body, fetchedAtMs, fetchedAtMs), {
        'x-cache': 'MISS',
        'cache-control': edgeHeader,
      });
    }
    case 'notFound': {
      const body = JSON.stringify(
        definition.tag === undefined ? { error: 'not_found' } : { error: 'not_found', tag: definition.tag },
      );
      const fetchedAtMs = nowFn();
      definition.cache.set(
        definition.cacheKey,
        { status: 404, body, storedAt: fetchedAtMs },
        definition.negativeTtlMs,
      );
      if (l3Client) {
        scheduleBackground(
          l3Client.upsert({
            cacheKey: definition.cacheKey,
            routeKind: definition.routeKind,
            status: 404,
            body,
            fetchedAtMs,
          }),
          definition.waitUntil,
        );
      }
      // The 404 still consumed an upstream call (SR-22 counts what the
      // proxy fetched, not what it found).
      if (statsRecorder) {
        scheduleBackground(statsRecorder.bumpPlatform({ upstreamCalls: 1 }), definition.waitUntil);
      }
      return contract.rawJson(404, body, { 'x-cache': 'MISS' });
    }
    case 'busy':
      if (l3Hit && l3Hit.status === 200) {
        return contract.rawJson(200, withAge(l3Hit.body, l3Hit.fetchedAtMs, nowMs), {
          'x-cache': 'STALE-IF-ERROR',
          'cache-control': 'no-store',
        });
      }
      return contract.upstreamBusy(outcome.retryAfterSeconds);
    case 'unreachable':
      if (l3Hit && l3Hit.status === 200) {
        return contract.rawJson(200, withAge(l3Hit.body, l3Hit.fetchedAtMs, nowMs), {
          'x-cache': 'STALE-IF-ERROR',
          'cache-control': 'no-store',
        });
      }
      return contract.upstreamUnreachable();
    case 'badRequest':
      return contract.badRequest(outcome.detail);
  }
}

// ---------- tag helpers ----------

export function tagFromPath(url: URL, segmentIndex: number): string {
  // The platform's generated route for a dynamic segment rewrites the
  // request to the function file and hands the segment over as a `tag`
  // query param (/api/clan/:tag becomes /api/clan/[tag]?tag=:tag in the
  // routing manifest), while local dev and the platform simulator keep it
  // in the path. The query param wins when present so the deployed dynamic
  // routes resolve; the path is the fallback for the local shapes.
  const fromQuery = url.searchParams.get('tag');
  if (fromQuery !== null) {
    try {
      return decodeURIComponent(fromQuery);
    } catch {
      return fromQuery;
    }
  }
  // Leading '/' produces an empty first segment; strip it so index 2 is the
  // tag for /api/clan/:tag and /api/player/:tag alike.
  const segments = url.pathname.replace(/^\//, '').split('/');
  const segment = segments[segmentIndex] ?? '';
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// ---------- the five routes ----------

const searchCache = new TtlCache({ maxEntries: 128 });
const clanCache = new TtlCache();
const playerCache = new TtlCache();
const warCache = new TtlCache();
const warlogCache = new TtlCache();

export const handleSearch: RouteHandler = async (request) => {
  if (request.method !== 'GET') return contract.methodNotAllowed();
  try {
    const parsed = parseSearchQuery(new URL(request.url));
    if (!parsed.ok) return contract.badRequest(parsed.detail);
    return await serve({
      routeKind: 'search',
      cache: searchCache,
      ttlMs: TTL.search,
      negativeTtlMs: NEGATIVE_TTL_MS,
      cacheKey: parsed.query.cacheKey,
      upstreamPath: parsed.query.upstreamPath,
      classify: classifyUpstream,
    });
  } catch (error) {
    console.error('[search]', error);
    return contract.internalError();
  }
};

async function serveTagRoute(
  request: Request,
  cache: TtlCache,
  ttlMs: number,
  routeName: 'clan' | 'player' | 'war' | 'warlog',
): Promise<Response> {
  const rawTag = tagFromPath(new URL(request.url), 2);
  const tag = normalizeTag(rawTag);
  if (!tag) return contract.badRequest(`invalid tag: ${rawTag || '(empty)'}`);

  const tagPath = routeName === 'player' ? `/players/${encodeTag(tag)}` : `/clans/${encodeTag(tag)}`;
  // The game API calls the live war endpoint currentwar, not war.
  const suffix = routeName === 'war' ? '/currentwar' : routeName === 'warlog' ? '/warlog' : '';

  try {
    return await serve({
      routeKind: routeName,
      cache,
      ttlMs: ttlMs,
      negativeTtlMs: NEGATIVE_TTL_MS,
      cacheKey: `${routeName}|${tag}`,
      upstreamPath: `${tagPath}${suffix}`,
      tag,
      classify: routeName === 'warlog' || routeName === 'war' ? classifyWarlog : classifyUpstream,
    });
  } catch (error) {
    console.error(`[${routeName}]`, error);
    return contract.internalError();
  }
}

export const handleClan: RouteHandler = async (request) => {
  if (request.method !== 'GET') return contract.methodNotAllowed();
  return serveTagRoute(request, clanCache, TTL.clan, 'clan');
};

export const handlePlayer: RouteHandler = async (request) => {
  if (request.method !== 'GET') return contract.methodNotAllowed();
  return serveTagRoute(request, playerCache, TTL.player, 'player');
};

export const handleWar: RouteHandler = async (request) => {
  if (request.method !== 'GET') return contract.methodNotAllowed();
  return serveTagRoute(request, warCache, TTL.war, 'war');
};

export const handleWarlog: RouteHandler = async (request) => {
  if (request.method !== 'GET') return contract.methodNotAllowed();
  return serveTagRoute(request, warlogCache, TTL.warlog, 'warlog');
};

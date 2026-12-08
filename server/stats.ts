// GET /api/stats (T-M5-3, docs/concept/10 section 7.1). Serves the
// aggregated platform statistics from the get_platform_stats Postgres RPC:
// platform totals, per-Town-Hall rushed benchmarks with a 10-wide
// histogram, the clan donation benchmark, and the top-5 trending entities.
//
// Caching mirrors the route table (10 section 2.2): an L2 in-memory copy
// holds the aggregate for 300 s so a burst of visitors costs one Postgres
// read, and the response leaves with Edge ISR headers
// (s-maxage=300, stale-while-revalidate=1800) so the edge absorbs the rest.
//
// When Supabase is unconfigured (local dev, CI) the route answers the
// designed offline shape: 200, available=false, no-store, so the screens
// fall back to their sample constants and nothing caches a lie.
//
// ?maintenance=1 is the keepalive's handle (the 3-day scheduled workflow):
// authorized by the server-side CRON_SECRET, it runs run_storage_maintenance
// (the 3-tier watermark retention engine) before serving the stats, so the
// same visit that proves the platform awake also keeps the database pruned.

import { TtlCache } from './cache';
import * as contract from './contract';
import { cronSecret } from './env';
import { createStatsRecorder, type StatsRecorderClient } from './stats-recorder';

export type RouteHandler = (request: Request) => Promise<Response>;

const STATS_TTL_MS = 300_000;
const STATS_CACHE_KEY = 'stats|live';

let cachedRecorder: StatsRecorderClient | null | undefined;
function defaultStatsRecorder(): StatsRecorderClient | null {
  if (cachedRecorder === undefined) {
    cachedRecorder = createStatsRecorder();
  }
  return cachedRecorder;
}

/** The offline body every consumer can branch on: available=false, empty
 * aggregates, no-store so neither edge nor browser caches it. */
export const OFFLINE_STATS_BODY: Readonly<Record<string, unknown>> = {
  available: false,
  platform: null,
  benchmarksByTh: [],
  clanBenchmark: null,
  trending: { clans: [], players: [] },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Injects fetchedAt/age into the stats body, the same contract every data
 * route keeps. */
export function withStatsAge(body: Record<string, unknown>, fetchedAt: number, now: number): string {
  const aged = {
    ...body,
    fetchedAt,
    age: Math.max(0, Math.floor((now - fetchedAt) / 1_000)),
  };
  return JSON.stringify(aged);
}

async function serveStats(
  recorder: StatsRecorderClient | null,
  nowMs: number,
  statsCache: TtlCache,
): Promise<Response> {
  if (recorder === null) {
    return contract.jsonResponse(200, OFFLINE_STATS_BODY);
  }

  const cached = statsCache.get(STATS_CACHE_KEY);
  if (cached && cached.status === 200) {
    const body = JSON.parse(cached.body) as Record<string, unknown>;
    return contract.rawJson(200, withStatsAge(body, cached.storedAt, nowMs), {
      'x-cache': 'HIT',
      'cache-control': contract.edgeCacheControl(300, 1_800),
    });
  }

  const stats = await recorder.readStats();
  if (stats === null) {
    // Supabase is configured but unreachable right now: the offline shape,
    // never a cached one, so the next attempt can heal.
    return contract.jsonResponse(200, OFFLINE_STATS_BODY);
  }

  const body = { available: true, ...stats };
  const bodyJson = JSON.stringify(body);
  statsCache.set(STATS_CACHE_KEY, { status: 200, body: bodyJson, storedAt: nowMs }, STATS_TTL_MS);
  return contract.rawJson(200, bodyJson, {
    'x-cache': 'MISS',
    'cache-control': contract.edgeCacheControl(300, 1_800),
  });
}

export interface StatsRouteOptions {
  /** Injectable for tests; default is the env-configured recorder. */
  recorder?: StatsRecorderClient | null;
  now?: () => number;
}

export function createStatsHandler(options: StatsRouteOptions = {}): RouteHandler {
  // One stats aggregate per handler for five minutes, the route table's own
  // L2 window (10 section 2.2); the platform builds the handler once per
  // cold start, and tests build one per case so caches never leak between
  // cases.
  const statsCache = new TtlCache({ maxEntries: 8 });
  return async (request: Request) => {
    if (request.method !== 'GET') return contract.methodNotAllowed();

    const nowFn = options.now ?? Date.now;
    const recorder = options.recorder === undefined ? defaultStatsRecorder() : options.recorder;
    const url = new URL(request.url);

    if (url.searchParams.has('maintenance')) {
      const secret = cronSecret();
      if (secret === null) {
        return contract.jsonResponse(401, {
          error: 'unauthorized',
          detail: 'maintenance trigger requires CRON_SECRET',
        });
      }
      const authorization = request.headers.get('authorization');
      if (authorization !== `Bearer ${secret}`) {
        return contract.jsonResponse(401, { error: 'unauthorized' });
      }
      // The cron visit is the retention engine's trigger (10 section 3.4);
      // its report rides along in the response body so the workflow log
      // shows what the sweep did.
      const maintenance = recorder ? await recorder.runMaintenance() : null;
      const response = await serveStats(recorder, nowFn(), statsCache);
      if (maintenance === null) return response;
      // Fold the report in without disturbing the cached aggregate body.
      const parsed = (await response.json()) as unknown;
      if (isRecord(parsed)) {
        return contract.jsonResponse(200, { ...parsed, maintenance });
      }
      return response;
    }

    return serveStats(recorder, nowFn(), statsCache);
  };
}

export const handleStats: RouteHandler = createStatsHandler();

// Typed browser client for GET /api/stats (T-M5-3, FR-23, SR-22). The
// route serves the aggregated platform statistics from the
// get_platform_stats Postgres RPC; this client parses that JSON into the
// shapes the screens read: the five platform counters, the per-Town-Hall
// rushed benchmarks (average, median, and the 10-wide histogram the peer
// percentile is computed from), the clan donation benchmark, and the
// top-5 trending entities per kind.
//
// available=false is the designed offline shape, not an error: a screen
// holding it falls back to its sample constants and says so (AC-11's
// graceful branch). Only a network-level failure throws, so TanStack
// Query's retry does not hammer an unreachable tier.

/** The five live counters the Home Platform Pulse strip reads. */
export interface PlatformCounters {
  totalPlayerAudits: number;
  totalClanAudits: number;
  totalComparisons: number;
  verifiedBoundVillages: number;
  /** Cache share of tier-served responses over the last 30 days, or null
   * before the first recorded day. */
  cacheHitRatePct: number | null;
  /** The storage watermark the retention engine reports: green / yellow / red. */
  storagePressure: 'green' | 'yellow' | 'red' | null;
}

/** One Town Hall's audited rushed benchmark: the average, the median, and
 * a 10-point histogram (bucket i counts peers at [i*10, (i+1)*10) percent
 * rushed) the player screen's peer percentile reads. */
export interface TownHallBenchmark {
  townHallLevel: number;
  sampleCount: number;
  avgRushedPct: number | null;
  medianRushedPct: number | null;
  rushedBuckets: number[];
}

/** The community donation benchmark the clan screen reads. */
export interface ClanBenchmark {
  sampleCount: number;
  avgDonationHealthPct: number | null;
}

/** One trending entity chip. */
export interface TrendingEntity {
  tag: string;
  name: string;
  viewCount: number;
}

/** Shape of a successful /api/stats response. */
export interface StatsResponse {
  /** False when the stats tier answered the offline shape (no Supabase
   * or unreachable): the screens' fallback branch. */
  available: boolean;
  platform: PlatformCounters | null;
  benchmarksByTh: TownHallBenchmark[];
  clanBenchmark: ClanBenchmark | null;
  trending: { clans: TrendingEntity[]; players: TrendingEntity[] };
  /** When the stats aggregate was fetched, epoch ms; undefined offline. */
  fetchedAt?: number;
  /** Seconds since fetchedAt; 0 offline. */
  age: number;
}

/** Thrown for any outcome the contract cannot hand back data for. */
export class StatsFetchError extends Error {
  readonly kind: 'unreachable' | 'bad_request';
  constructor(kind: 'unreachable' | 'bad_request', detail?: string) {
    super(`stats fetch failed: ${kind}${detail !== undefined ? ` (${detail})` : ''}`);
    this.name = 'StatsFetchError';
    this.kind = kind;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number | null = null): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function toTrendingEntities(raw: unknown): TrendingEntity[] {
  if (!Array.isArray(raw)) return [];
  const entities: TrendingEntity[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.tag !== 'string' || entry.tag === '') continue;
    entities.push({
      tag: entry.tag,
      name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.tag,
      viewCount: typeof entry.viewCount === 'number' ? entry.viewCount : 0,
    });
  }
  return entities;
}

function toBenchmarks(raw: unknown): TownHallBenchmark[] {
  if (!Array.isArray(raw)) return [];
  const benchmarks: TownHallBenchmark[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const townHallLevel = numberOr(entry.townHallLevel, null);
    if (townHallLevel === null || townHallLevel < 1) continue;
    benchmarks.push({
      townHallLevel,
      sampleCount: numberOr(entry.sampleCount, 0) ?? 0,
      avgRushedPct: numberOr(entry.avgRushedPct),
      medianRushedPct: numberOr(entry.medianRushedPct),
      rushedBuckets: Array.isArray(entry.rushedBuckets)
        ? entry.rushedBuckets.map((bucket) => (typeof bucket === 'number' && Number.isFinite(bucket) ? bucket : 0))
        : [],
    });
  }
  return benchmarks;
}

function toClanBenchmark(raw: unknown): ClanBenchmark | null {
  if (!isRecord(raw)) return null;
  const sampleCount = numberOr(raw.sampleCount, 0) ?? 0;
  return {
    sampleCount,
    avgDonationHealthPct: numberOr(raw.avgDonationHealthPct),
  };
}

function toPlatformCounters(raw: unknown): PlatformCounters | null {
  if (!isRecord(raw)) return null;
  const pressure = raw.storagePressure;
  return {
    totalPlayerAudits: numberOr(raw.totalPlayerAudits, 0) ?? 0,
    totalClanAudits: numberOr(raw.totalClanAudits, 0) ?? 0,
    totalComparisons: numberOr(raw.totalComparisons, 0) ?? 0,
    verifiedBoundVillages: numberOr(raw.verifiedBoundVillages, 0) ?? 0,
    cacheHitRatePct: numberOr(raw.cacheHitRatePct),
    storagePressure:
      pressure === 'green' || pressure === 'yellow' || pressure === 'red' ? pressure : null,
  };
}

function toStatsResponse(parsed: unknown, fetchedAt: number, now: number): StatsResponse {
  const record = isRecord(parsed) ? parsed : {};
  const available = record.available === true;
  const fetchedAtMs = typeof record.fetchedAt === 'number' ? record.fetchedAt : fetchedAt;
  return {
    available,
    platform: toPlatformCounters(record.platform),
    benchmarksByTh: toBenchmarks(record.benchmarksByTh),
    clanBenchmark: toClanBenchmark(record.clanBenchmark),
    trending: {
      clans: toTrendingEntities(isRecord(record.trending) ? record.trending.clans : []),
      players: toTrendingEntities(isRecord(record.trending) ? record.trending.players : []),
    },
    ...(available ? { fetchedAt: fetchedAtMs } : {}),
    age: Math.max(0, Math.floor((now - fetchedAtMs) / 1_000)),
  };
}

/**
 * Fetches the platform stats from the same-origin tier and returns the
 * parsed response. available=false rides a 200, so the offline shape is a
 * value, not an error; anything else throws {@link StatsFetchError}.
 */
export async function fetchStats(init: { fetchImpl?: typeof fetch } = {}): Promise<StatsResponse> {
  const doFetch = init.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch('/api/stats', {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
  } catch {
    throw new StatsFetchError('unreachable');
  }

  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const detail = isRecord(parsed) && typeof parsed.detail === 'string' ? parsed.detail : `status ${response.status}`;
    throw new StatsFetchError(response.status === 400 ? 'bad_request' : 'unreachable', detail);
  }

  return toStatsResponse(parsed, Date.now(), Date.now());
}

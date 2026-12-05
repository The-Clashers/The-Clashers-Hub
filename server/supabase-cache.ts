// L3 Supabase Postgres SWR cache adapter (docs/concept/10-database-and-isr-
// architecture.md section 2 & 5). Talks directly to Supabase PostgREST using
// SUPABASE_SERVICE_ROLE_KEY so no extra runtime SDK dependency is required and
// degrades cleanly to a no-op when Supabase env vars are absent.

import type { RouteKind } from './cache-projector';
import { supabaseConfig, type SupabaseConfig } from './env';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
export type WaitUntilFn = (promise: Promise<unknown>) => void;

export interface RouteCachePolicy {
  freshSeconds: number;
  edgeSwrSeconds: number;
  supabaseSwrSeconds: number;
  expiresSeconds: number;
}

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;

export const ROUTE_CACHE_POLICY: Record<RouteKind, RouteCachePolicy> = {
  search: { freshSeconds: 60, edgeSwrSeconds: 300, supabaseSwrSeconds: 900, expiresSeconds: 900 },
  war: { freshSeconds: 120, edgeSwrSeconds: 600, supabaseSwrSeconds: 1_800, expiresSeconds: 7_200 },
  clan: { freshSeconds: 180, edgeSwrSeconds: 1_800, supabaseSwrSeconds: 86_400, expiresSeconds: SEVEN_DAYS_SECONDS },
  player: { freshSeconds: 300, edgeSwrSeconds: 3_600, supabaseSwrSeconds: 86_400, expiresSeconds: SEVEN_DAYS_SECONDS },
  warlog: { freshSeconds: 600, edgeSwrSeconds: 7_200, supabaseSwrSeconds: 86_400, expiresSeconds: SEVEN_DAYS_SECONDS },
};

const NEGATIVE_TTL_SECONDS = 30;
const DEFAULT_TIMEOUT_MS = 2_500;

export type L3FreshnessState = 'fresh' | 'stale' | 'expired';

export interface L3CacheHit {
  state: L3FreshnessState;
  status: number;
  body: string;
  fetchedAtMs: number;
}

export interface L3UpsertInput {
  cacheKey: string;
  routeKind: RouteKind;
  status: number;
  body: string;
  fetchedAtMs: number;
}

export interface SupabaseCacheClient {
  get(cacheKey: string, nowMs?: number): Promise<L3CacheHit | null>;
  upsert(input: L3UpsertInput): Promise<void>;
  touch(cacheKey: string, nowMs?: number): Promise<void>;
}

interface ApiCacheRow {
  cache_key: string;
  route_kind: RouteKind;
  status: number;
  payload: unknown;
  fetched_at: string;
  fresh_until: string;
  swr_until: string;
  expires_at: string;
}

function authHeaders(config: SupabaseConfig, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function parseIsoMs(iso: unknown): number | null {
  if (typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function classifyL3Row(row: ApiCacheRow, nowMs: number): L3CacheHit | null {
  const fetchedAtMs = parseIsoMs(row.fetched_at);
  const freshUntilMs = parseIsoMs(row.fresh_until);
  const swrUntilMs = parseIsoMs(row.swr_until);
  const expiresAtMs = parseIsoMs(row.expires_at);
  if (
    fetchedAtMs === null ||
    freshUntilMs === null ||
    swrUntilMs === null ||
    expiresAtMs === null
  ) {
    return null;
  }

  if (nowMs >= expiresAtMs) return null;

  const state: L3FreshnessState =
    nowMs < freshUntilMs ? 'fresh' : nowMs < swrUntilMs ? 'stale' : 'expired';

  const body = typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload);
  return {
    state,
    status: row.status,
    body,
    fetchedAtMs,
  };
}

export interface SupabaseCacheOptions {
  config?: SupabaseConfig | null;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export function createSupabaseCache(options: SupabaseCacheOptions = {}): SupabaseCacheClient | null {
  const config = options.config === undefined ? supabaseConfig() : options.config;
  if (!config) return null;

  const doFetch: FetchLike = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const baseEndpoint = `${config.url}/rest/v1/api_cache`;

  async function timedFetch(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await doFetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async get(cacheKey: string, nowMs: number = Date.now()): Promise<L3CacheHit | null> {
      try {
        const query = `cache_key=eq.${encodeURIComponent(cacheKey)}&select=cache_key,route_kind,status,payload,fetched_at,fresh_until,swr_until,expires_at&limit=1`;
        const response = await timedFetch(`${baseEndpoint}?${query}`, {
          method: 'GET',
          headers: authHeaders(config, { Accept: 'application/json' }),
        });
        if (!response.ok) return null;
        const rows = (await response.json()) as unknown;
        if (!Array.isArray(rows) || rows.length === 0) return null;
        return classifyL3Row(rows[0] as ApiCacheRow, nowMs);
      } catch {
        // L3 read failure must never crash the request; fall back to upstream.
        return null;
      }
    },

    async upsert(input: L3UpsertInput): Promise<void> {
      try {
        const policy = ROUTE_CACHE_POLICY[input.routeKind];
        const isNegative = input.status !== 200;
        const freshSec = isNegative ? NEGATIVE_TTL_SECONDS : policy.freshSeconds;
        const swrSec = isNegative ? NEGATIVE_TTL_SECONDS : policy.supabaseSwrSeconds;
        const expSec = isNegative ? NEGATIVE_TTL_SECONDS : policy.expiresSeconds;

        let parsedPayload: unknown;
        try {
          parsedPayload = JSON.parse(input.body);
        } catch {
          parsedPayload = input.body;
        }

        const row = {
          cache_key: input.cacheKey,
          route_kind: input.routeKind,
          status: input.status,
          payload: parsedPayload,
          byte_size: Buffer.byteLength(input.body, 'utf8'),
          fetched_at: new Date(input.fetchedAtMs).toISOString(),
          fresh_until: new Date(input.fetchedAtMs + freshSec * 1_000).toISOString(),
          swr_until: new Date(input.fetchedAtMs + swrSec * 1_000).toISOString(),
          expires_at: new Date(input.fetchedAtMs + expSec * 1_000).toISOString(),
          last_accessed_at: new Date(input.fetchedAtMs).toISOString(),
        };

        await timedFetch(`${baseEndpoint}?on_conflict=cache_key`, {
          method: 'POST',
          headers: authHeaders(config, {
            Prefer: 'resolution=merge-duplicates,return=minimal',
          }),
          body: JSON.stringify(row),
        });
      } catch {
        // Background/best-effort L3 write failure must not fail the API response.
      }
    },

    async touch(cacheKey: string, nowMs: number = Date.now()): Promise<void> {
      try {
        const query = `cache_key=eq.${encodeURIComponent(cacheKey)}`;
        await timedFetch(`${baseEndpoint}?${query}`, {
          method: 'PATCH',
          headers: authHeaders(config, { Prefer: 'return=minimal' }),
          body: JSON.stringify({ last_accessed_at: new Date(nowMs).toISOString() }),
        });
      } catch {
        // Best-effort LRU touch.
      }
    },
  };
}

/**
 * Schedules background work without blocking the HTTP response.
 * Uses Vercel's runtime request context waitUntil when present, or a
 * detached promise in Node/local dev.
 */
export function scheduleBackground(promise: Promise<unknown>, waitUntilImpl?: WaitUntilFn): void {
  const safePromise = promise.catch((error) => {
    console.error('[supabase-cache] background task failed:', error);
  });
  if (waitUntilImpl) {
    waitUntilImpl(safePromise);
    return;
  }
  const globalContext = (globalThis as { [key: symbol]: { waitUntil?: WaitUntilFn } | undefined })[
    Symbol.for('@vercel/request-context')
  ];
  if (typeof globalContext?.waitUntil === 'function') {
    globalContext.waitUntil(safePromise);
    return;
  }
  void safePromise;
}

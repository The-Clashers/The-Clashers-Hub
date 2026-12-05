import { describe, expect, it, vi } from 'vitest';
import { classifyL3Row, createSupabaseCache } from './supabase-cache';

describe('classifyL3Row', () => {
  const baseMs = 1_700_000_000_000;
  const row = {
    cache_key: 'clan|#ABC',
    route_kind: 'clan' as const,
    status: 200,
    payload: { tag: '#ABC', name: 'Alpha' },
    fetched_at: new Date(baseMs).toISOString(),
    fresh_until: new Date(baseMs + 180_000).toISOString(),
    swr_until: new Date(baseMs + 86_400_000).toISOString(),
    expires_at: new Date(baseMs + 604_800_000).toISOString(),
  };

  it('classifies fresh, stale, expired (stale-if-error), and hard-expired rows', () => {
    expect(classifyL3Row(row, baseMs + 10_000)?.state).toBe('fresh');
    expect(classifyL3Row(row, baseMs + 200_000)?.state).toBe('stale');
    expect(classifyL3Row(row, baseMs + 90_000_000)?.state).toBe('expired');
    expect(classifyL3Row(row, baseMs + 604_800_000)).toBeNull();
  });
});

describe('createSupabaseCache', () => {
  it('returns null when config is missing', () => {
    expect(createSupabaseCache({ config: null })).toBeNull();
  });

  it('reads from PostgREST and returns fresh hit', async () => {
    const now = 1_700_000_010_000;
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            cache_key: 'player|#P1',
            route_kind: 'player',
            status: 200,
            payload: { tag: '#P1', name: 'Chief' },
            fetched_at: new Date(now - 5_000).toISOString(),
            fresh_until: new Date(now + 295_000).toISOString(),
            swr_until: new Date(now + 86_395_000).toISOString(),
            expires_at: new Date(now + 604_795_000).toISOString(),
          },
        ]),
        { status: 200 },
      ),
    );

    const cache = createSupabaseCache({
      config: { url: 'https://example.supabase.co', serviceRoleKey: 'service-key' },
      fetchImpl: fetchMock,
    });
    expect(cache).not.toBeNull();

    const hit = await cache!.get('player|#P1', now);
    expect(hit).toEqual({
      state: 'fresh',
      status: 200,
      body: '{"tag":"#P1","name":"Chief"}',
      fetchedAtMs: now - 5_000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('upserts projected payload with byte_size and route TTL windows', async () => {
    const calls: { url: string; body?: string }[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
      return new Response(null, { status: 201 });
    });

    const cache = createSupabaseCache({
      config: { url: 'https://example.supabase.co', serviceRoleKey: 'service-key' },
      fetchImpl: fetchMock,
    });
    const fetchedAtMs = 1_700_000_000_000;
    await cache!.upsert({
      cacheKey: 'clan|#ABC',
      routeKind: 'clan',
      status: 200,
      body: '{"tag":"#ABC"}',
      fetchedAtMs,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://example.supabase.co/rest/v1/api_cache?on_conflict=cache_key');
    const sent = JSON.parse(calls[0]!.body!);
    expect(sent.cache_key).toBe('clan|#ABC');
    expect(sent.route_kind).toBe('clan');
    expect(sent.byte_size).toBe(14);
    expect(sent.fresh_until).toBe(new Date(fetchedAtMs + 180_000).toISOString());
    expect(sent.swr_until).toBe(new Date(fetchedAtMs + 86_400_000).toISOString());
  });
});

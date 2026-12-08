import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from './cache';
import { classifyUpstream, classifyWarlog, parseSearchQuery, serve, tagFromPath, withAge } from './routes';
import type { SupabaseCacheClient } from './supabase-cache';
import type { StatsRecorderClient } from './stats-recorder';
import { UpstreamBusyError, UpstreamUnreachableError } from './upstream';

describe('tagFromPath', () => {
  it('extracts the decoded tag segment from clan and player paths', () => {
    expect(tagFromPath(new URL('http://x/api/clan/%23AB12CD'), 2)).toBe('#AB12CD');
    expect(tagFromPath(new URL('http://x/api/player/%23XY99'), 2)).toBe('#XY99');
    expect(tagFromPath(new URL('http://x/api/clan/%23AB12CD/war'), 2)).toBe('#AB12CD');
  });

  it('prefers the tag query param the platform passes on dynamic routes', () => {
    expect(tagFromPath(new URL('http://x/api/clan/[tag]?tag=%23AB12CD'), 2)).toBe('#AB12CD');
    expect(tagFromPath(new URL('http://x/api/player/[tag]?tag=XY99&limit=5'), 2)).toBe('XY99');
  });

  it('returns an empty string for a missing segment', () => {
    expect(tagFromPath(new URL('http://x/api/clan/'), 2)).toBe('');
  });

  it('survives a malformed escape sequence', () => {
    expect(tagFromPath(new URL('http://x/api/clan/%ZZ'), 2)).toBe('%ZZ');
  });
});

describe('classifyUpstream', () => {
  it('maps statuses per the error contract', () => {
    expect(classifyUpstream(200, '{}')).toEqual({ kind: 'data', body: '{}' });
    expect(classifyUpstream(404, '')).toEqual({ kind: 'notFound' });
    expect(classifyUpstream(400, '{"reason":"badName"}')).toEqual({ kind: 'badRequest', detail: 'badName' });
    expect(classifyUpstream(403, '')).toEqual({ kind: 'unreachable' });
    expect(classifyUpstream(500, '')).toEqual({ kind: 'unreachable' });
  });

  it('prefers the upstream message sentence over the reason code in a 400 detail', () => {
    expect(
      classifyUpstream(400, '{"reason":"badName","message":"clanName must have at least three characters"}'),
    ).toEqual({ kind: 'badRequest', detail: 'clanName must have at least three characters' });
  });

  it('falls back to a generic detail when the body has no reason or message', () => {
    expect(classifyUpstream(400, 'not json')).toEqual({ kind: 'badRequest', detail: 'upstream rejected the request' });
  });
});

describe('classifyWarlog', () => {
  it('treats the live accessDenied 403 as the private state', () => {
    expect(classifyWarlog(403, '{"reason":"accessDenied"}')).toEqual({ kind: 'private' });
  });

  it('accepts an explicit privateWarLog reason too', () => {
    expect(classifyWarlog(403, '{"reason":"privateWarLog"}')).toEqual({ kind: 'private' });
  });

  it('keeps any other 403 reason an upstream failure', () => {
    expect(classifyWarlog(403, '{"reason":"keyIpBlocked"}')).toEqual({ kind: 'unreachable' });
  });

  it('defers everything else to the default mapping', () => {
    expect(classifyWarlog(200, '{}')).toEqual({ kind: 'data', body: '{}' });
    expect(classifyWarlog(404, '')).toEqual({ kind: 'notFound' });
  });
});

describe('withAge', () => {
  it('injects fetchedAt and seconds since the upstream fetch', () => {
    expect(withAge('{"a":1}', 1_000, 6_500)).toBe('{"a":1,"fetchedAt":1000,"age":5}');
  });

  it('never reports a negative age for clock skew', () => {
    expect(withAge('{"a":1}', 5_000, 4_000)).toBe('{"a":1,"fetchedAt":5000,"age":0}');
  });

  it('leaves non-object bodies verbatim', () => {
    expect(withAge('[1,2]', 0, 5_000)).toBe('[1,2]');
    expect(withAge('not json', 0, 5_000)).toBe('not json');
  });
});

describe('parseSearchQuery', () => {
  it('requires a name', () => {
    expect(parseSearchQuery(new URL('http://x/api/search'))).toMatchObject({ ok: false });
    expect(parseSearchQuery(new URL('http://x/api/search?name=%20'))).toMatchObject({ ok: false });
  });

  it('rejects a name shorter than the game API three-character floor', () => {
    const short = parseSearchQuery(new URL('http://x/api/search?name=PH'));
    expect(short).toEqual({ ok: false, detail: 'name must be at least three characters' });
  });

  it('rejects out-of-range filters', () => {
    expect(parseSearchQuery(new URL('http://x/api/search?name=abc&minMembers=999'))).toMatchObject({ ok: false });
    expect(parseSearchQuery(new URL('http://x/api/search?name=abc&maxMembers=0'))).toMatchObject({ ok: false });
    expect(parseSearchQuery(new URL('http://x/api/search?name=abc&minClanPoints=999999'))).toMatchObject({ ok: false });
    expect(parseSearchQuery(new URL('http://x/api/search?name=abc&labelId=0'))).toMatchObject({ ok: false });
    expect(parseSearchQuery(new URL('http://x/api/search?name=abc&limit=0'))).toMatchObject({ ok: false });
  });

  it('rejects an unknown war frequency', () => {
    expect(parseSearchQuery(new URL('http://x/api/search?name=abc&warFrequency=sometimes'))).toMatchObject({ ok: false });
  });

  it('passes the new upstream filters through with distinct cache keys', () => {
    const result = parseSearchQuery(
      new URL('http://x/api/search?name=Clan&maxMembers=10&minClanPoints=20000&labelId=56000013'),
    );
    if (!result.ok) throw new Error('expected the query to parse');
    expect(result.query.upstreamPath).toBe('/clans?name=Clan&maxMembers=10&minClanPoints=20000&labelId=56000013');
    expect(result.query.cacheKey).toContain('maxMembers=10');
    expect(result.query.cacheKey).toContain('minClanPoints=20000');
    expect(result.query.cacheKey).toContain('labelId=56000013');
  });

  it('builds a canonical cache key and the upstream path from valid filters', () => {
    const result = parseSearchQuery(new URL('http://x/api/search?name=Clan&limit=5&after=CUR'));
    if (!result.ok) throw new Error('expected the query to parse');
    expect(result.query.cacheKey).toContain('name=Clan');
    expect(result.query.cacheKey).toContain('limit=5');
    expect(result.query.cacheKey).toContain('after=CUR');
    expect(result.query.upstreamPath).toBe('/clans?name=Clan&limit=5&after=CUR');
  });

  it('distinguishes two different searches in the cache key', () => {
    const first = parseSearchQuery(new URL('http://x/api/search?name=one'));
    const second = parseSearchQuery(new URL('http://x/api/search?name=two'));
    if (!first.ok || !second.ok) throw new Error('expected the queries to parse');
    expect(first.query.cacheKey).not.toBe(second.query.cacheKey);
  });
});

describe('serve 4-layer ISR + Supabase SWR pipeline', () => {
  it('returns fresh L3 row immediately with SUPABASE-HIT, fetchedAt, and Edge ISR Cache-Control', async () => {
    const nowMs = 1_700_000_100_000;
    const fetchedAtMs = nowMs - 45_000;
    const touchMock = vi.fn(async () => {});
    const supabaseCache: SupabaseCacheClient = {
      get: vi.fn(async () => ({
        state: 'fresh' as const,
        status: 200,
        body: '{"tag":"#ABC","name":"Alpha"}',
        fetchedAtMs,
      })),
      upsert: vi.fn(async () => {}),
      touch: touchMock,
    };
    const upstreamMock = vi.fn();
    const bgTasks: Promise<unknown>[] = [];

    const response = await serve({
      routeKind: 'clan',
      cache: new TtlCache(),
      ttlMs: 180_000,
      negativeTtlMs: 30_000,
      cacheKey: 'clan|#ABC',
      upstreamPath: '/clans/%23ABC',
      classify: classifyUpstream,
      supabaseCache,
      fetchUpstreamImpl: upstreamMock,
      waitUntil: (promise) => bgTasks.push(promise),
      now: () => nowMs,
    });

    await Promise.all(bgTasks);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-cache')).toBe('SUPABASE-HIT');
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=0, s-maxage=180, stale-while-revalidate=1800',
    );
    expect(upstreamMock).not.toHaveBeenCalled();
    expect(touchMock).toHaveBeenCalledWith('clan|#ABC', nowMs);
    const body = await response.json();
    expect(body).toEqual({ tag: '#ABC', name: 'Alpha', fetchedAt: fetchedAtMs, age: 45 });
  });

  it('returns stale L3 row immediately and runs waitUntil background revalidation', async () => {
    const nowMs = 1_700_000_500_000;
    const oldFetchedAtMs = nowMs - 400_000;
    const upsertMock = vi.fn(async () => {});
    const supabaseCache: SupabaseCacheClient = {
      get: vi.fn(async () => ({
        state: 'stale' as const,
        status: 200,
        body: '{"tag":"#P1","name":"OldName"}',
        fetchedAtMs: oldFetchedAtMs,
      })),
      upsert: upsertMock,
      touch: vi.fn(async () => {}),
    };
    const upstreamMock = vi.fn(async () => ({
      status: 200,
      body: JSON.stringify({ tag: '#P1', name: 'NewName', townHallLevel: 16, legendStatistics: { rank: 1 } }),
    }));
    const bgTasks: Promise<unknown>[] = [];

    const response = await serve({
      routeKind: 'player',
      cache: new TtlCache(),
      ttlMs: 300_000,
      negativeTtlMs: 30_000,
      cacheKey: 'player|#P1',
      upstreamPath: '/players/%23P1',
      classify: classifyUpstream,
      supabaseCache,
      fetchUpstreamImpl: upstreamMock,
      waitUntil: (promise) => bgTasks.push(promise),
      now: () => nowMs,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('x-cache')).toBe('SUPABASE-STALE');
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=0, s-maxage=300, stale-while-revalidate=3600',
    );
    const body = await response.json();
    expect(body).toEqual({ tag: '#P1', name: 'OldName', fetchedAt: oldFetchedAtMs, age: 400 });

    await Promise.all(bgTasks);
    expect(upstreamMock).toHaveBeenCalledTimes(1);
    expect(upsertMock).toHaveBeenCalledTimes(1);
    const upserted = (upsertMock.mock.calls[0] as unknown as [{ body: string }])[0];
    expect(JSON.parse(upserted.body)).toEqual({ tag: '#P1', name: 'NewName', townHallLevel: 16 });
  });

  it('serves stale-if-error from api_cache when upstream returns 429 or 502', async () => {
    const nowMs = 1_700_001_000_000;
    const oldFetchedAtMs = nowMs - 100_000_000;
    const supabaseCache: SupabaseCacheClient = {
      get: vi.fn(async () => ({
        state: 'expired' as const,
        status: 200,
        body: '{"tag":"#ABC","name":"CachedClan"}',
        fetchedAtMs: oldFetchedAtMs,
      })),
      upsert: vi.fn(async () => {}),
      touch: vi.fn(async () => {}),
    };

    for (const error of [new UpstreamBusyError(30), new UpstreamUnreachableError()]) {
      const response = await serve({
        routeKind: 'clan',
        cache: new TtlCache(),
        ttlMs: 180_000,
        negativeTtlMs: 30_000,
        cacheKey: 'clan|#ABC',
        upstreamPath: '/clans/%23ABC',
        classify: classifyUpstream,
        supabaseCache,
        fetchUpstreamImpl: async () => {
          throw error;
        },
        now: () => nowMs,
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('x-cache')).toBe('STALE-IF-ERROR');
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = (await response.json()) as { tag: string; fetchedAt: number };
      expect(body.tag).toBe('#ABC');
      expect(body.fetchedAt).toBe(oldFetchedAtMs);
    }
  });
});

describe('serve proxy-fetch stats recording (SR-22)', () => {
  interface RecorderLog {
    playerAudits: string[];
    clanAudits: string[];
    bumps: Array<Record<string, number>>;
  }

  function makeRecorder(log: RecorderLog): StatsRecorderClient {
    return {
      recordPlayerAudit: vi.fn(async (body: string) => {
        log.playerAudits.push(body);
      }),
      recordClanAudit: vi.fn(async (body: string) => {
        log.clanAudits.push(body);
      }),
      bumpPlatform: vi.fn(async (counters: Record<string, number>) => {
        log.bumps.push(counters);
      }),
      readStats: vi.fn(async () => null),
      runMaintenance: vi.fn(async () => null),
    };
  }

  it('records a player audit and bumps player+upstream counters on a cold miss', async () => {
    const log: RecorderLog = { playerAudits: [], clanAudits: [], bumps: [] };
    const bgTasks: Promise<unknown>[] = [];
    const response = await serve({
      routeKind: 'player',
      cache: new TtlCache(),
      ttlMs: 300_000,
      negativeTtlMs: 30_000,
      cacheKey: 'player|#P1',
      upstreamPath: '/players/%23P1',
      classify: classifyUpstream,
      statsRecorder: makeRecorder(log),
      fetchUpstreamImpl: async () => ({
        status: 200,
        body: JSON.stringify({
          tag: '#P1',
          name: 'Alpha',
          townHallLevel: 16,
          troops: [{ name: 'Barbarian', level: 5, maxLevel: 20, village: 'home' }],
          legendStatistics: { rank: 1 },
        }),
      }),
      waitUntil: (promise) => bgTasks.push(promise),
    });
    await Promise.all(bgTasks);

    expect(response.status).toBe(200);
    expect(log.playerAudits).toHaveLength(1);
    const recorded = JSON.parse(log.playerAudits[0]) as { tag: string; townHallLevel: number };
    expect(recorded.tag).toBe('#P1');
    expect(recorded.townHallLevel).toBe(16);
    // The projected body the recorder sees is the tier's own projection:
    // the legendStatistics noise is gone.
    expect(log.playerAudits[0]).not.toContain('legendStatistics');
    expect(log.bumps).toEqual([{ playerAudits: 1, upstreamCalls: 1 }]);
  });

  it('records a clan audit and bumps clan+upstream counters on a cold miss', async () => {
    const log: RecorderLog = { playerAudits: [], clanAudits: [], bumps: [] };
    const bgTasks: Promise<unknown>[] = [];
    await serve({
      routeKind: 'clan',
      cache: new TtlCache(),
      ttlMs: 180_000,
      negativeTtlMs: 30_000,
      cacheKey: 'clan|#C1',
      upstreamPath: '/clans/%23C1',
      classify: classifyUpstream,
      statsRecorder: makeRecorder(log),
      fetchUpstreamImpl: async () => ({
        status: 200,
        body: JSON.stringify({
          tag: '#C1',
          name: 'Umbra',
          clanLevel: 12,
          memberList: [{ tag: '#M1', name: 'Mem', donations: 2500, donationsReceived: 1000 }],
        }),
      }),
      waitUntil: (promise) => bgTasks.push(promise),
    });
    await Promise.all(bgTasks);

    expect(log.clanAudits).toHaveLength(1);
    expect(log.clanAudits[0]).toContain('"clanLevel":12');
    expect(log.bumps).toEqual([{ clanAudits: 1, upstreamCalls: 1 }]);
  });

  it('bumps only the upstream counter for the non-audit routes', async () => {
    const log: RecorderLog = { playerAudits: [], clanAudits: [], bumps: [] };
    const bgTasks: Promise<unknown>[] = [];
    await serve({
      routeKind: 'warlog',
      cache: new TtlCache(),
      ttlMs: 600_000,
      negativeTtlMs: 30_000,
      cacheKey: 'warlog|#C1',
      upstreamPath: '/clans/%23C1/warlog',
      classify: classifyWarlog,
      statsRecorder: makeRecorder(log),
      fetchUpstreamImpl: async () => ({ status: 200, body: '{"items":[]}' }),
      waitUntil: (promise) => bgTasks.push(promise),
    });
    await Promise.all(bgTasks);

    expect(log.playerAudits).toHaveLength(0);
    expect(log.clanAudits).toHaveLength(0);
    expect(log.bumps).toEqual([{ upstreamCalls: 1 }]);
  });

  it('counts a cache serve without re-recording the entity audit', async () => {
    const log: RecorderLog = { playerAudits: [], clanAudits: [], bumps: [] };
    const cache = new TtlCache();
    const cachedBody = JSON.stringify({ tag: '#P1', name: 'Alpha', townHallLevel: 16 });
    cache.set('player|#P1', { status: 200, body: cachedBody, storedAt: Date.now() }, 300_000);

    const bgTasks: Promise<unknown>[] = [];
    await serve({
      routeKind: 'player',
      cache,
      ttlMs: 300_000,
      negativeTtlMs: 30_000,
      cacheKey: 'player|#P1',
      upstreamPath: '/players/%23P1',
      classify: classifyUpstream,
      statsRecorder: makeRecorder(log),
      fetchUpstreamImpl: async () => {
        throw new Error('must not be called');
      },
      waitUntil: (promise) => bgTasks.push(promise),
    });
    await Promise.all(bgTasks);

    expect(log.playerAudits).toHaveLength(0);
    expect(log.bumps).toEqual([{ cacheHits: 1 }]);
  });

  it('counts the upstream call a 404 miss consumed', async () => {
    const log: RecorderLog = { playerAudits: [], clanAudits: [], bumps: [] };
    const bgTasks: Promise<unknown>[] = [];
    const response = await serve({
      routeKind: 'player',
      cache: new TtlCache(),
      ttlMs: 300_000,
      negativeTtlMs: 30_000,
      cacheKey: 'player|#NOPE',
      upstreamPath: '/players/%23NOPE',
      classify: classifyUpstream,
      tag: '#NOPE',
      statsRecorder: makeRecorder(log),
      fetchUpstreamImpl: async () => ({ status: 404, body: '' }),
      waitUntil: (promise) => bgTasks.push(promise),
    });
    await Promise.all(bgTasks);

    expect(response.status).toBe(404);
    expect(log.bumps).toEqual([{ upstreamCalls: 1 }]);
  });

  it('counts a private warlog serve as the upstream call it cost', async () => {
    const log: RecorderLog = { playerAudits: [], clanAudits: [], bumps: [] };
    const bgTasks: Promise<unknown>[] = [];
    await serve({
      routeKind: 'warlog',
      cache: new TtlCache(),
      ttlMs: 600_000,
      negativeTtlMs: 30_000,
      cacheKey: 'warlog|#C1',
      upstreamPath: '/clans/%23C1/warlog',
      classify: classifyWarlog,
      statsRecorder: makeRecorder(log),
      fetchUpstreamImpl: async () => ({ status: 403, body: '{"reason":"accessDenied"}' }),
      waitUntil: (promise) => bgTasks.push(promise),
    });
    await Promise.all(bgTasks);

    expect(log.clanAudits).toHaveLength(0);
    expect(log.bumps).toEqual([{ upstreamCalls: 1 }]);
  });
});

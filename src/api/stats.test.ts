import { describe, expect, it } from 'vitest';
import { fetchStats, StatsFetchError } from './stats';

// Tests for the stats client (T-M5-3). The parser is exercised through
// fetchStats with a stubbed fetch, the same approach the other browser
// clients take: the route's response shape is what the screens read, so
// the tests lock that shape. The offline body (available=false on a 200)
// is a value, not an error; only a network-level failure or a non-200
// throws.

function stubResponse(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

const livePayload = {
  available: true,
  platform: {
    totalPlayerAudits: 1248,
    totalClanAudits: 86,
    totalComparisons: 12,
    verifiedBoundVillages: 41,
    cacheHitRatePct: 78.4,
    storagePressure: 'green',
  },
  benchmarksByTh: [
    {
      townHallLevel: 16,
      sampleCount: 74,
      avgRushedPct: 41.2,
      medianRushedPct: 38.5,
      rushedBuckets: [1, 4, 9, 12, 15, 11, 9, 7, 4, 2],
    },
  ],
  clanBenchmark: { sampleCount: 86, avgDonationHealthPct: 62.3 },
  trending: {
    clans: [{ tag: '#CLAN1', name: 'Umbra Lunaria', viewCount: 40 }],
    players: [{ tag: '#PLAY1', name: 'Yeon', viewCount: 9 }],
  },
  fetchedAt: 1_790_000_000_000,
};

describe('fetchStats', () => {
  it('parses the live aggregate', async () => {
    const result = await fetchStats({ fetchImpl: async () => stubResponse(200, livePayload) });
    expect(result.available).toBe(true);
    expect(result.platform).toEqual(livePayload.platform);
    expect(result.benchmarksByTh).toEqual([
      {
        townHallLevel: 16,
        sampleCount: 74,
        avgRushedPct: 41.2,
        medianRushedPct: 38.5,
        rushedBuckets: [1, 4, 9, 12, 15, 11, 9, 7, 4, 2],
      },
    ]);
    expect(result.clanBenchmark).toEqual({ sampleCount: 86, avgDonationHealthPct: 62.3 });
    expect(result.trending.clans[0]).toEqual({ tag: '#CLAN1', name: 'Umbra Lunaria', viewCount: 40 });
    expect(result.trending.players[0]).toEqual({ tag: '#PLAY1', name: 'Yeon', viewCount: 9 });
    expect(result.fetchedAt).toBe(1_790_000_000_000);
  });

  it('parses the offline shape as a value, not an error', async () => {
    const result = await fetchStats({
      fetchImpl: async () =>
        stubResponse(200, {
          available: false,
          platform: null,
          benchmarksByTh: [],
          clanBenchmark: null,
          trending: { clans: [], players: [] },
        }),
    });
    expect(result.available).toBe(false);
    expect(result.platform).toBeNull();
    expect(result.benchmarksByTh).toEqual([]);
    expect(result.clanBenchmark).toBeNull();
    expect(result.trending).toEqual({ clans: [], players: [] });
    expect(result.fetchedAt).toBeUndefined();
    expect(result.age).toBe(0);
  });

  it('degrades malformed fields to the quiet defaults instead of throwing', async () => {
    const result = await fetchStats({
      fetchImpl: async () =>
        stubResponse(200, {
          available: true,
          platform: { totalPlayerAudits: 'lots', storagePressure: 'purple' },
          benchmarksByTh: [{ townHallLevel: 0, sampleCount: 5 }, { townHallLevel: 16, sampleCount: 74, rushedBuckets: [1, 2] }],
          trending: { clans: [{ name: 'NoTag' }, { tag: '#C1', name: 'Ok', viewCount: 3 }] },
        }),
    });
    expect(result.platform?.totalPlayerAudits).toBe(0);
    expect(result.platform?.storagePressure).toBeNull();
    expect(result.benchmarksByTh).toHaveLength(1);
    expect(result.benchmarksByTh[0].rushedBuckets).toEqual([1, 2]);
    expect(result.trending.clans).toEqual([{ tag: '#C1', name: 'Ok', viewCount: 3 }]);
  });

  it('throws unreachable when the fetch itself fails', async () => {
    await expect(
      fetchStats({ fetchImpl: async () => { throw new TypeError('network down'); } }),
    ).rejects.toMatchObject({ kind: 'unreachable' });
  });

  it('throws with the bad_request kind on a 400 and unreachable on any other status', async () => {
    await expect(
      fetchStats({ fetchImpl: async () => stubResponse(400, { error: 'bad_request', detail: 'no' }) }),
    ).rejects.toMatchObject({ kind: 'bad_request' });
    await expect(
      fetchStats({ fetchImpl: async () => stubResponse(503, { error: 'upstream_busy' }) }),
    ).rejects.toMatchObject({ kind: 'unreachable' });
  });

  it('exposes the error class for callers that branch on it', async () => {
    const error = await fetchStats({ fetchImpl: async () => stubResponse(500, {}) }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StatsFetchError);
  });
});

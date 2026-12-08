import { describe, expect, it } from 'vitest';
import {
  benchmarkForTownHall,
  communityAvgRushedPct,
  PEER_SAMPLE_FLOOR,
  thPeerPercentile,
} from './th-peer-benchmark';
import type { TownHallBenchmark } from '../api/stats';

function benchmark(
  townHallLevel: number,
  sampleCount: number,
  rushedBuckets: number[],
): TownHallBenchmark {
  return {
    townHallLevel,
    sampleCount,
    avgRushedPct: null,
    medianRushedPct: null,
    rushedBuckets,
  };
}

describe('thPeerPercentile', () => {
  it('places a player against the histogram and reads the share of worse peers', () => {
    // 10 audited TH16 profiles, 2 in the 0-10 bucket, 3 in the 10-20
    // bucket, 5 in the 90-100 bucket. A player at 12% sits 20% into their
    // own bucket: 2.4 own-bucket peers read worse plus all 5 top-bucket
    // peers = 7.4 of 10 = 74%.
    const b = benchmark(16, 10, [2, 3, 0, 0, 0, 0, 0, 0, 0, 5]);
    expect(thPeerPercentile(b, 12)).toBe(74);
  });

  it('reads 100 for a flawless profile against a struggling cohort', () => {
    const b = benchmark(16, 10, [0, 0, 0, 0, 0, 0, 0, 0, 0, 10]);
    expect(thPeerPercentile(b, 0)).toBe(100);
  });

  it('reads 0 for the worst profile in a strong cohort', () => {
    const b = benchmark(16, 10, [10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(thPeerPercentile(b, 100)).toBe(0);
  });

  it('keeps 100 inside the last bucket, not above it', () => {
    const b = benchmark(16, 5, [5, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    // Position 1 in the 90-100 bucket: no own-bucket share, nothing above.
    expect(thPeerPercentile(b, 100)).toBe(0);
  });

  it('hides below the sample floor', () => {
    const b = benchmark(16, PEER_SAMPLE_FLOOR - 1, [1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
    expect(thPeerPercentile(b, 15)).toBeNull();
  });

  it('hides when the histogram did not come back complete', () => {
    expect(thPeerPercentile(benchmark(16, 50, [1, 2, 3]), 15)).toBeNull();
    expect(thPeerPercentile(benchmark(16, 50, []), 15)).toBeNull();
  });

  it('hides for a null or out-of-range rushed percent', () => {
    const b = benchmark(16, 10, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(thPeerPercentile(b, null)).toBeNull();
    expect(thPeerPercentile(b, -1)).toBeNull();
    expect(thPeerPercentile(b, 101)).toBeNull();
  });
});

describe('communityAvgRushedPct', () => {
  it('weights each Town Hall by its sample count', () => {
    const result = communityAvgRushedPct([
      { ...benchmark(15, 10, []), avgRushedPct: 20 },
      { ...benchmark(16, 30, []), avgRushedPct: 40 },
    ]);
    expect(result).toEqual({ avgRushedPct: 35, sampleCount: 40 });
  });

  it('skips Town Halls whose average did not come back', () => {
    const result = communityAvgRushedPct([
      { ...benchmark(15, 10, []), avgRushedPct: 20 },
      { ...benchmark(16, 30, []), avgRushedPct: null },
    ]);
    expect(result).toEqual({ avgRushedPct: 20, sampleCount: 10 });
  });

  it('returns null before any audited profile', () => {
    expect(communityAvgRushedPct([])).toBeNull();
    expect(communityAvgRushedPct([{ ...benchmark(16, 5, []), avgRushedPct: null }])).toBeNull();
  });
});

describe('benchmarkForTownHall', () => {
  it('finds the exact hall and misses every other one', () => {
    const list = [benchmark(15, 6, []), benchmark(16, 74, []), benchmark(17, 9, [])];
    expect(benchmarkForTownHall(list, 16)?.sampleCount).toBe(74);
    expect(benchmarkForTownHall(list, 18)).toBeNull();
  });
});

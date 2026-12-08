// Town Hall peer benchmark math (T-M5-3, AC-11), kept pure and
// table-testable the way every engine in the house is (STD-09). The
// benchmark data comes from /api/stats' benchmarksByTh: per Town Hall a
// sample count, an average, a median, and a 10-point histogram of rushed
// percentages (bucket i counts audited peers at [i*10, (i+1)*10)).
//
// The percentile places one player's rushed % against that histogram: the
// share of audited same-TH peers whose recorded rushed % is worse
// (higher) than the player's. Peers in strictly-higher full buckets count
// whole; the player's own bucket contributes a linear share, the honest
// resolution a coarse histogram allows (an approximation the chip's
// phrasing, "better than about N% of audited TH16 profiles", owns).
//
// The recorded rushed % is the Town Hall frame verdict (the deficit
// against the player's own hall ceiling, the player screen's default
// reading), so the comparison is same-yardstick by construction.

import type { TownHallBenchmark } from '../api/stats';

/** The smallest sample a benchmark is allowed to speak on (10 section 7.1:
 * the peer chip hides below five audited profiles). */
export const PEER_SAMPLE_FLOOR = 5;

/**
 * The share of audited same-Town-Hall peers whose recorded rushed percent
 * is worse (higher) than the player's, 0 to 100, or null when the
 * benchmark is too small to speak (sample below the floor, no histogram,
 * or a rushed percent outside 0..100).
 */
export function thPeerPercentile(
  benchmark: TownHallBenchmark,
  rushedPct: number | null,
): number | null {
  if (rushedPct === null) return null;
  if (!Number.isFinite(rushedPct) || rushedPct < 0 || rushedPct > 100) return null;
  if (benchmark.sampleCount < PEER_SAMPLE_FLOOR) return null;
  const buckets = benchmark.rushedBuckets;
  if (buckets.length !== 10) return null;

  // The bucket the player's own percent lands in; 100 belongs to the last.
  const bucketIndex = Math.min(9, Math.floor(rushedPct / 10));
  const bucketLow = bucketIndex * 10;

  // Peers strictly worse: every bucket above the player's, plus the share
  // of the player's own bucket above the player's position in it.
  let worse = 0;
  for (let i = bucketIndex + 1; i < 10; i += 1) {
    worse += buckets[i];
  }
  const inBucket = buckets[bucketIndex];
  const position = Math.min(1, Math.max(0, (rushedPct - bucketLow) / 10));
  worse += inBucket * (1 - position);

  const sample = benchmark.sampleCount;
  if (sample <= 0) return null;
  return Math.round((worse / sample) * 100);
}

/**
 * The community-wide average rushed percent, weighted by each Town Hall's
 * sample count (the same average the get_platform_stats RPC would report
 * if it carried one global row), or null before any audited profile.
 */
export function communityAvgRushedPct(
  benchmarks: readonly TownHallBenchmark[],
): { avgRushedPct: number; sampleCount: number } | null {
  let weighted = 0;
  let sample = 0;
  for (const benchmark of benchmarks) {
    if (benchmark.avgRushedPct === null) continue;
    weighted += benchmark.avgRushedPct * benchmark.sampleCount;
    sample += benchmark.sampleCount;
  }
  if (sample <= 0) return null;
  return { avgRushedPct: Math.round((weighted / sample) * 10) / 10, sampleCount: sample };
}

/**
 * The benchmark row for one exact Town Hall level, or null when the stats
 * carry none for it.
 */
export function benchmarkForTownHall(
  benchmarks: readonly TownHallBenchmark[],
  townHallLevel: number,
): TownHallBenchmark | null {
  return benchmarks.find((benchmark) => benchmark.townHallLevel === townHallLevel) ?? null;
}

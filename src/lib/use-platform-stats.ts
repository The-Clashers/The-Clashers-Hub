// The one stats query every stats-reading screen shares (T-M5-3). One
// cache key means Home, the clans search, the player screen, and the clan
// screen read one fetch per window, TanStack Query's L0 holding it for the
// stats route's own 300 s fresh window (the route table's stats row, 10
// section 2.2).
//
// The failure policy is deliberately quieter than the data routes': a
// stats failure is cosmetic (the screens' sample constants carry the
// moment), so no retries, and the query settles to an error the callers
// branch on silently.

import { useQuery } from '@tanstack/react-query';
import { fetchStats, type StatsResponse } from '../api/stats';

export const PLATFORM_STATS_QUERY_KEY = ['stats'] as const;

export interface UsePlatformStatsResult {
  /** The live stats when loaded and available. */
  stats: StatsResponse | undefined;
  /** True while the first fetch is in flight. */
  isPending: boolean;
  /** True when the fetch failed or the tier answered unavailable: the
   * screens' fallback branch (AC-11). */
  isOffline: boolean;
}

export function usePlatformStats(): UsePlatformStatsResult {
  const query = useQuery({
    queryKey: PLATFORM_STATS_QUERY_KEY,
    queryFn: () => fetchStats(),
    staleTime: 300_000,
    retry: false,
  });

  return {
    stats: query.data,
    isPending: query.isPending,
    isOffline: query.isError || query.data?.available === false,
  };
}

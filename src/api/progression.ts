import { getSupabase } from '../lib/supabase';
import { asProgressionSnapshot, type ProgressionSnapshot } from '../lib/progression-delta';

// Client reader for a bound tag's scalar progression snapshots (T-M5-6,
// FR-22). Reads public.player_progression_snapshots through the browser
// Supabase client, where the "Users read snapshots for own bound tags" RLS
// policy scopes every row to the signed-in owner's own bound village, so
// the 30-day delta banner is the owner's private view of their progress
// (other visitors see the public profile, not this history).
//
// Degrades to an empty list when Supabase is unconfigured, the caller is
// signed out (RLS filters all rows), or the read fails: the banner hides,
// never throws (STD-37).

export const PROGRESSION_SNAPSHOT_FIELDS =
  'snapshot_date, town_hall_level, rushed_pct, hero_levels_sum, trophies, war_stars, donations';

export async function fetchProgressionSnapshots(
  playerTag: string,
): Promise<ProgressionSnapshot[]> {
  const client = getSupabase();
  if (!client || playerTag.trim().length === 0) return [];
  try {
    const { data, error } = await client
      .from('player_progression_snapshots')
      .select(PROGRESSION_SNAPSHOT_FIELDS)
      .eq('player_tag', playerTag)
      .order('snapshot_date', { ascending: true });
    if (error || !Array.isArray(data)) return [];
    return data
      .map(asProgressionSnapshot)
      .filter((row): row is ProgressionSnapshot => row !== null);
  } catch {
    return [];
  }
}

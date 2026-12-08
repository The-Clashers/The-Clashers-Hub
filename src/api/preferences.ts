import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { getSupabase } from '../lib/supabase';
import {
  accountPreferencesToJson,
  parseAccountPreferences,
  type AccountPreferences,
} from '../lib/account-preferences';

// Browser client for the profiles row's audit preferences and privacy
// toggle (T-M5-7, FR-24; docs/concept/10-database-and-isr-architecture.md
// section 5 table 3 row 3). Reads and writes go through the browser
// Supabase client, where the "Users manage own profile" RLS policy
// scopes every call to the signed-in user's own row, the same surface
// AuthProvider already writes the row through.
//
// The read is a query (['account-profile']) so the clan Needs Attention
// tab and /settings share one cached fetch per session; the saves are
// direct calls that invalidate the query, keeping the surfaces in sync
// without a provider.

export interface AccountProfileRecord {
  userId: string;
  displayName: string | null;
  email: string | null;
  preferences: AccountPreferences;
  showOnCommunityStats: boolean;
  createdAt: string | null;
  /** The raw preferences JSONB as stored (the export keeps the exact row). */
  rawPreferences: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asAccountProfile(userId: string, raw: unknown): AccountProfileRecord | null {
  if (!isRecord(raw)) return null;
  const displayName = typeof raw.display_name === 'string' ? raw.display_name : null;
  const createdAt =
    typeof raw.created_at === 'string' && Number.isFinite(Date.parse(raw.created_at))
      ? raw.created_at
      : null;
  const showOnCommunityStats = raw.show_on_community_stats !== false;
  return {
    userId,
    displayName,
    email: null,
    preferences: parseAccountPreferences(raw.preferences),
    showOnCommunityStats,
    createdAt,
    rawPreferences: raw.preferences ?? null,
  };
}

async function readAccountProfile(userId: string): Promise<AccountProfileRecord | null> {
  const client = getSupabase();
  if (!client) return null;
  const { data, error } = await client
    .from('profiles')
    .select('display_name, preferences, show_on_community_stats, created_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return asAccountProfile(userId, data);
}

/** The cached read of the signed-in user's profile record. Disabled until
 * the auth status resolves authenticated; resolves null when Supabase is
 * unconfigured, the row is missing, or the read fails (STD-37). */
export function useAccountProfile(userId: string | null) {
  return useQuery({
    queryKey: ['account-profile', userId],
    enabled: userId !== null,
    queryFn: () => readAccountProfile(userId!),
    staleTime: Infinity,
    retry: false,
  });
}

export interface PreferencesSaveResult {
  ok: boolean;
  error: string | null;
}

/** Persists the audit preferences into profiles.preferences JSONB and
 * refreshes the shared query so /settings and the clan tab read the new
 * row on their next look. */
export function useSaveAccountPreferences(userId: string | null) {
  const client = getSupabase();
  const queryClient = useQueryClient();

  return useCallback(
    async (preferences: AccountPreferences): Promise<PreferencesSaveResult> => {
      if (!client || !userId) {
        return { ok: false, error: 'You are signed out, so preferences cannot be saved.' };
      }
      const { error } = await client
        .from('profiles')
        .update({ preferences: accountPreferencesToJson(preferences), updated_at: new Date().toISOString() })
        .eq('user_id', userId);
      if (error) {
        return { ok: false, error: error.message };
      }
      await queryClient.invalidateQueries({ queryKey: ['account-profile', userId] });
      return { ok: true, error: null };
    },
    [client, userId, queryClient],
  );
}

/** Persists the community-stats opt-in toggle (profiles.show_on_community_stats). */
export function useSaveCommunityStatsOptIn(userId: string | null) {
  const client = getSupabase();
  const queryClient = useQueryClient();

  return useCallback(
    async (optIn: boolean): Promise<PreferencesSaveResult> => {
      if (!client || !userId) {
        return { ok: false, error: 'You are signed out, so this setting cannot be saved.' };
      }
      const { error } = await client
        .from('profiles')
        .update({ show_on_community_stats: optIn, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
      if (error) {
        return { ok: false, error: error.message };
      }
      await queryClient.invalidateQueries({ queryKey: ['account-profile', userId] });
      return { ok: true, error: null };
    },
    [client, userId, queryClient],
  );
}

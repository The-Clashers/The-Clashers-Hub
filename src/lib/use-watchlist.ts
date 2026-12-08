// The watchlist hook the screens' bookmark toggles drive (T-M5-6, FR-22,
// SR-25). Owns the sync engine's lifetime around the auth session: local
// storage first (the signed-out fallback), the Supabase port when a user is
// signed in, and a login-time syncWithCloud() that reconciles the two sides
// so a star tapped on one device survives to another.
//
// The hook is intentionally per-screen state, not app context: every screen
// reads the same localStorage fallback through the same engine, and the
// cloud sync is idempotent (the merge's updated_at precedence makes a
// repeated sync a no-op), so independent instances converge on the same
// watchlist without a provider.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSupabase } from './supabase';
import { useAuth } from '../auth';
import {
  bookmarkTargetKey,
  comparePairTargetKey,
  createSupabaseSavedEntitiesPort,
  createWatchlistSync,
  type SavedEntitiesPort,
  type SavedEntity,
  type SavedEntityKind,
  type WatchlistSaveOutcome,
} from './watchlist';

export interface UseWatchlistResult {
  /** True once the localStorage fallback has been read (the toggles can
   * render their saved state). */
  ready: boolean;
  /** True while the login-time cloud sync is in flight. */
  syncing: boolean;
  /** The current watchlist rows, newest first. */
  entities: SavedEntity[];
  isSaved: (kind: SavedEntityKind, targetKey: string) => boolean;
  /** Toggles a player/clan bookmark. Returns the save outcome so the
   * control can surface the cloud cap error. */
  toggleBookmark: (input: {
    kind: 'player_bookmark' | 'clan_bookmark';
    tag: string;
    label?: string | null;
  }) => Promise<WatchlistSaveOutcome | { saved: false; cloudError: null }>;
  /** Toggles a saved compare pair. */
  toggleComparePair: (input: {
    mode: 'players' | 'clans';
    tagA: string;
    tagB: string;
    label?: string | null;
  }) => Promise<WatchlistSaveOutcome | { saved: false; cloudError: null }>;
  removeSaved: (kind: SavedEntityKind, targetKey: string) => Promise<void>;
}

export function useWatchlist(): UseWatchlistResult {
  const { session } = useAuth();
  const client = useMemo(() => getSupabase(), []);
  const userId = session?.user?.id ?? null;

  const port: SavedEntitiesPort | null = useMemo(() => {
    if (!client || !userId) return null;
    return createSupabaseSavedEntitiesPort(client, userId);
  }, [client, userId]);

  const sync = useMemo(() => createWatchlistSync({ port }), [port]);

  const [entities, setEntities] = useState<SavedEntity[]>([]);
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const syncRef = useRef(sync);
  syncRef.current = sync;

  // Local fallback first: the toggle states render from localStorage even
  // before any cloud sync resolves.
  useEffect(() => {
    setEntities(syncRef.current.loadLocal());
    setReady(true);
  }, [sync]);

  // The login-time reconciliation (SR-25): signed in, merge the cloud rows
  // into the fallback and push the fallback's newer rows up. Idempotent, so
  // a remount or a second screen running it changes nothing.
  useEffect(() => {
    if (!port) return;
    let mounted = true;
    setSyncing(true);
    void sync
      .syncWithCloud()
      .catch(() => undefined)
      .finally(() => {
        if (!mounted) return;
        setEntities(sync.loadLocal());
        setSyncing(false);
      });
    return () => {
      mounted = false;
    };
  }, [port, sync]);

  const isSaved = useCallback(
    (kind: SavedEntityKind, targetKey: string): boolean =>
      entities.some((e) => e.kind === kind && e.targetKey === targetKey),
    [entities],
  );

  const toggleBookmark = useCallback(
    async (input: {
      kind: 'player_bookmark' | 'clan_bookmark';
      tag: string;
      label?: string | null;
    }): Promise<WatchlistSaveOutcome | { saved: false; cloudError: null }> => {
      const targetKey = bookmarkTargetKey(input.tag);
      if (input.tag.trim().length === 0) return { saved: false, cloudError: null };
      if (isSaved(input.kind, targetKey)) {
        await syncRef.current.remove(input.kind, targetKey);
        setEntities(syncRef.current.loadLocal());
        return { saved: false, cloudError: null };
      }
      const outcome = await syncRef.current.save({
        kind: input.kind,
        targetKey,
        label: input.label ?? null,
      });
      setEntities(syncRef.current.loadLocal());
      return outcome;
    },
    [isSaved],
  );

  const toggleComparePair = useCallback(
    async (input: {
      mode: 'players' | 'clans';
      tagA: string;
      tagB: string;
      label?: string | null;
    }): Promise<WatchlistSaveOutcome | { saved: false; cloudError: null }> => {
      if (input.tagA.trim().length === 0 || input.tagB.trim().length === 0) {
        return { saved: false, cloudError: null };
      }
      const targetKey = comparePairTargetKey(input.mode, input.tagA, input.tagB);
      if (isSaved('compare_pair', targetKey)) {
        await syncRef.current.remove('compare_pair', targetKey);
        setEntities(syncRef.current.loadLocal());
        return { saved: false, cloudError: null };
      }
      const outcome = await syncRef.current.save({
        kind: 'compare_pair',
        targetKey,
        label: input.label ?? null,
      });
      setEntities(syncRef.current.loadLocal());
      return outcome;
    },
    [isSaved],
  );

  const removeSaved = useCallback(async (kind: SavedEntityKind, targetKey: string) => {
    await syncRef.current.remove(kind, targetKey);
    setEntities(syncRef.current.loadLocal());
  }, []);

  return {
    ready,
    syncing,
    entities,
    isSaved,
    toggleBookmark,
    toggleComparePair,
    removeSaved,
  };
}

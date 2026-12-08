// Cloud-synced watchlist helper (T-M5-6, FR-22, SR-25; docs/concept/
// 10-database-and-isr-architecture.md section 5 table 2 row 2).
//
// One module owns the saved-entity shapes, the localStorage fallback, and
// the merge that reconciles localStorage with public.user_saved_entities:
//   - Signed out (or Supabase unconfigured): saves and removals touch the
//     localStorage fallback alone, the behavior FR-22 requires of the
//     bookmark toggles ("or localStorage when signed out").
//   - Signed in: every save/remove also upserts/deletes the cloud row
//     through the caller's Supabase client (RLS scopes rows to the user),
//     and syncWithCloud() merges the two sides by updated_at precedence so
//     a bookmark starred on one device appears on the next visit of
//     another (SR-25's "syncs localStorage and user_saved_entities cleanly
//     across login/logout").
//
// The Supabase client is injected through the narrow SavedEntitiesPort so
// this module stays pure TypeScript (STD-09): the merge, the caps (25
// bookmarks, 10 compare pairs, 10 recent searches — the same caps the
// database's enforce_max_saved_entities trigger holds), and the key
// builders are all unit-testable without the SDK. The port adapter for the
// real client is the one impure edge.

import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeTagInput } from './tag';

export type SavedEntityKind =
  | 'player_bookmark'
  | 'clan_bookmark'
  | 'compare_pair'
  | 'recent_search';

export type BookmarkKind = 'player_bookmark' | 'clan_bookmark';

/** The per-user row caps, mirroring enforce_max_saved_entities (25 bookmarks
 * counting players and clans together, 10 compare pairs, 10 recent
 * searches). */
export const MAX_BOOKMARKS = 25;
export const MAX_COMPARE_PAIRS = 10;
export const MAX_RECENT_SEARCHES = 10;

export interface SavedEntity {
  readonly kind: SavedEntityKind;
  readonly targetKey: string;
  readonly label: string | null;
  /** Epoch ms, the precedence field the merge compares. */
  readonly updatedAt: number;
}

export const WATCHLIST_STORAGE_KEY = 'tch_watchlist';

// ---------- target keys (the table's documented conventions) ----------

/**
 * A bookmark's target key is the canonical player or clan tag itself
 * (the arch doc's example: `#2JPCYP98L`).
 */
export function bookmarkTargetKey(tag: string): string {
  const normalized = normalizeTagInput(tag);
  return normalized.ok ? normalized.tag : `#${tag.trim().toUpperCase().replace(/^#+/, '')}`;
}

/**
 * A saved compare pair's target key: `players:#AAA|#BBB` / `clans:#AAA|#BBB`
 * (the arch doc's example shape), canonical tags, A before B.
 */
export function comparePairTargetKey(
  mode: 'players' | 'clans',
  tagA: string,
  tagB: string,
): string {
  return `${mode}:${bookmarkTargetKey(tagA)}|${bookmarkTargetKey(tagB)}`;
}

/**
 * A synced recent search's target key, matching the localStorage strip's
 * item id convention (`player:#TAG`).
 */
export function recentSearchTargetKey(kind: 'player' | 'clan', query: string): string {
  return `${kind}:${query.trim().toUpperCase()}`;
}

/** One side of a parsed compare-pair target key. */
export interface ParsedComparePairKey {
  mode: 'players' | 'clans';
  tagA: string;
  tagB: string;
}

/**
 * Splits a saved compare pair's target key (`players:#AAA|#BBB`) back into
 * its mode and the two canonical tags, or null for anything that is not a
 * pair key (bookmarks, recents, a malformed row). The /profile manager and
 * the export inventory both read pairs through this, so the shape has one
 * owner beside its builder.
 */
export function parseComparePairKey(targetKey: string): ParsedComparePairKey | null {
  const separator = targetKey.indexOf(':');
  if (separator < 0) return null;
  const mode = targetKey.slice(0, separator);
  if (mode !== 'players' && mode !== 'clans') return null;
  const rest = targetKey.slice(separator + 1);
  const sides = rest.split('|');
  if (sides.length !== 2) return null;
  const tagA = sides[0].trim();
  const tagB = sides[1].trim();
  if (tagA.length === 0 || tagB.length === 0) return null;
  return { mode, tagA, tagB };
}

// ---------- the localStorage fallback ----------

let customStorage: Storage | null = null;

/** Injects a custom Storage (node test environments). */
export function setWatchlistStorage(storage: Storage | null): void {
  customStorage = storage;
}

function getStorage(): Storage | null {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && (globalThis as unknown as { localStorage?: Storage }).localStorage) {
      return (globalThis as unknown as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    // Sandboxed or security-restricted environment
  }
  return null;
}

function isSavedEntity(value: unknown): value is SavedEntity {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const d = value as Record<string, unknown>;
  return (
    (d.kind === 'player_bookmark' ||
      d.kind === 'clan_bookmark' ||
      d.kind === 'compare_pair' ||
      d.kind === 'recent_search') &&
    typeof d.targetKey === 'string' &&
    d.targetKey.trim().length > 0 &&
    (d.label === null || typeof d.label === 'string') &&
    typeof d.updatedAt === 'number' &&
    Number.isFinite(d.updatedAt)
  );
}

function entityKey(entity: { kind: SavedEntityKind; targetKey: string }): string {
  return `${entity.kind}|${entity.targetKey}`;
}

function sortNewestFirst(entities: SavedEntity[]): SavedEntity[] {
  return entities.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Applies the per-kind caps to a saved-entity list, keeping the most recent
 * rows (the localStorage mirror of the database's trigger behavior).
 * Output is ordered newest first.
 */
export function capSavedEntities(entities: readonly SavedEntity[]): SavedEntity[] {
  const bookmarks = entities.filter(
    (e): e is SavedEntity => e.kind === 'player_bookmark' || e.kind === 'clan_bookmark',
  );
  const pairs = entities.filter((e): e is SavedEntity => e.kind === 'compare_pair');
  const recents = entities.filter((e): e is SavedEntity => e.kind === 'recent_search');
  const kept = [
    ...sortNewestFirst(bookmarks).slice(0, MAX_BOOKMARKS),
    ...sortNewestFirst(pairs).slice(0, MAX_COMPARE_PAIRS),
    ...sortNewestFirst(recents).slice(0, MAX_RECENT_SEARCHES),
  ];
  return sortNewestFirst(kept);
}

/** Reads the localStorage fallback, most recent first; malformed or missing
 * data reads as an empty watchlist, never a throw (STD-37). */
export function readLocalWatchlist(storage: Storage | null = null): SavedEntity[] {
  const store = storage ?? getStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortNewestFirst(parsed.filter(isSavedEntity).map((e) => e as SavedEntity));
  } catch {
    return [];
  }
}

/** Empties the localStorage fallback (the local half of Clear Cloud
 * History, T-M5-7): the cloud rows are deleted server-side, and the
 * mirrored rows on this device vanish with them. */
export function clearLocalWatchlist(storage: Storage | null = null): void {
  const store = storage ?? getStorage();
  if (!store) return;
  try {
    store.removeItem(WATCHLIST_STORAGE_KEY);
  } catch {
    // Storage disabled or sandboxed; the in-memory copy simply was not here.
  }
}

function writeLocalWatchlist(storage: Storage | null, entities: SavedEntity[]): void {
  const store = storage ?? getStorage();
  if (!store) return;
  try {
    store.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(entities));
  } catch {
    // Quota exceeded or storage disabled; fail silently
  }
}

// ---------- the pure merge ----------

export interface WatchlistMergeResult {
  /** The union by (kind, targetKey), each side's freshest row winning,
   * ordered newest first. */
  merged: SavedEntity[];
  /** Local rows the cloud lacks or lags behind: what a signed-in sync
   * pushes to user_saved_entities. */
  toPush: SavedEntity[];
  /** Cloud rows local lacks or lags behind: what the sync writes into the
   * localStorage fallback. */
  toPull: SavedEntity[];
}

/**
 * Reconciles the two sides by updated_at precedence (ties go to the cloud
 * row, the server's copy): the winner per (kind, targetKey) forms the
 * merged list, local winners missing-or-stale on the cloud side collect
 * into toPush, cloud winners missing-or-stale locally into toPull.
 */
export function mergeWatchlists(
  local: readonly SavedEntity[],
  cloud: readonly SavedEntity[],
): WatchlistMergeResult {
  const byKey = new Map<string, { local: SavedEntity | null; cloud: SavedEntity | null }>();
  for (const entity of local) {
    const entry = byKey.get(entityKey(entity)) ?? { local: null, cloud: null };
    entry.local = entity;
    byKey.set(entityKey(entity), entry);
  }
  for (const entity of cloud) {
    const entry = byKey.get(entityKey(entity)) ?? { local: null, cloud: null };
    entry.cloud = entity;
    byKey.set(entityKey(entity), entry);
  }

  const merged: SavedEntity[] = [];
  const toPush: SavedEntity[] = [];
  const toPull: SavedEntity[] = [];

  for (const { local, cloud } of byKey.values()) {
    if (local && cloud) {
      if (local.updatedAt > cloud.updatedAt) {
        merged.push(local);
        toPush.push(local);
      } else {
        // Cloud wins on tie or newer timestamp.
        merged.push(cloud);
        if (cloud.updatedAt > local.updatedAt) {
          toPull.push(cloud);
        }
      }
    } else if (local) {
      merged.push(local);
      toPush.push(local);
    } else if (cloud) {
      merged.push(cloud);
      toPull.push(cloud);
    }
  }

  return {
    merged: sortNewestFirst(merged),
    toPush: sortNewestFirst(toPush),
    toPull: sortNewestFirst(toPull),
  };
}

// ---------- the Supabase port (the one impure edge) ----------

/** The narrow surface the sync engine needs from user_saved_entities. */
export interface SavedEntitiesPort {
  /** The caller's rows, ordered oldest first (order is normalized by the
   * merge anyway; the convention just keeps results deterministic). */
  list(): Promise<SavedEntity[]>;
  /** Upserts one row on the (user_id, kind, target_key) conflict key. */
  upsert(entity: SavedEntity): Promise<{ ok: boolean; error: string | null }>;
  /** Deletes one row by kind + target key. */
  remove(kind: SavedEntityKind, targetKey: string): Promise<{ ok: boolean; error: string | null }>;
}

function asCloudRow(raw: unknown): SavedEntity | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const d = raw as Record<string, unknown>;
  const kind = d.kind;
  const targetKey = typeof d.target_key === 'string' ? d.target_key : '';
  const updatedAt =
    typeof d.updated_at === 'string' && Number.isFinite(Date.parse(d.updated_at))
      ? Date.parse(d.updated_at)
      : Number.NaN;
  if (
    (kind !== 'player_bookmark' &&
      kind !== 'clan_bookmark' &&
      kind !== 'compare_pair' &&
      kind !== 'recent_search') ||
    targetKey.trim().length === 0 ||
    Number.isNaN(updatedAt)
  ) {
    return null;
  }
  return {
    kind,
    targetKey,
    label: typeof d.label === 'string' ? d.label : null,
    updatedAt,
  };
}

/**
 * The port over the browser Supabase client. RLS scopes every call to the
 * signed-in user's rows (the "Users manage own saved entities" policy), so
 * the port never sees another user's data; user_id rides each upsert
 * because the policy's `with check` requires owning the row it inserts.
 */
export function createSupabaseSavedEntitiesPort(
  client: SupabaseClient,
  userId: string,
): SavedEntitiesPort {
  return {
    async list(): Promise<SavedEntity[]> {
      const { data, error } = await client
        .from('user_saved_entities')
        .select('kind, target_key, label, updated_at')
        .order('updated_at', { ascending: true });
      if (error || !Array.isArray(data)) return [];
      return data.map(asCloudRow).filter((row): row is SavedEntity => row !== null);
    },

    async upsert(entity: SavedEntity): Promise<{ ok: boolean; error: string | null }> {
      const { error } = await client.from('user_saved_entities').upsert(
        {
          user_id: userId,
          kind: entity.kind,
          target_key: entity.targetKey,
          label: entity.label,
          updated_at: new Date(entity.updatedAt).toISOString(),
        },
        { onConflict: 'user_id,kind,target_key' },
      );
      return { ok: !error, error: error ? error.message : null };
    },

    async remove(kind: SavedEntityKind, targetKey: string): Promise<{ ok: boolean; error: string | null }> {
      const { error } = await client
        .from('user_saved_entities')
        .delete()
        .match({ kind, target_key: targetKey });
      return { ok: !error, error: error ? error.message : null };
    },
  };
}

// ---------- the sync engine ----------

export interface WatchlistSaveInput {
  kind: SavedEntityKind;
  targetKey: string;
  label?: string | null;
}

export interface WatchlistSaveOutcome {
  /** True when the save landed in at least the localStorage fallback. */
  saved: boolean;
  /** The cloud write's failure message when the port rejected the upsert
   * (the 25-bookmark / 10-pair caps raise here); null otherwise. The local
   * save still stands in that case, so the caller can surface the message
   * without rolling the toggle back. */
  cloudError: string | null;
}

export interface WatchlistSyncOutcome {
  pulled: number;
  pushed: number;
  cloudError: string | null;
}

export interface WatchlistSyncDeps {
  /** The Supabase-backed port when signed in; null/omitted keeps every
   * write local-only (signed out, unconfigured, offline). */
  port?: SavedEntitiesPort | null;
  storage?: Storage | null;
  now?: () => number;
}

export interface WatchlistSync {
  loadLocal(): SavedEntity[];
  save(input: WatchlistSaveInput): Promise<WatchlistSaveOutcome>;
  remove(kind: SavedEntityKind, targetKey: string): Promise<void>;
  syncWithCloud(): Promise<WatchlistSyncOutcome>;
}

/**
 * The sync engine the screens' hook drives: localStorage-first writes with
 * best-effort cloud mirroring through the port, and a login-time
 * syncWithCloud() that reconciles the two sides by updated_at precedence.
 */
export function createWatchlistSync(deps: WatchlistSyncDeps = {}): WatchlistSync {
  const port = deps.port ?? null;
  const storage = deps.storage ?? null;
  const now = deps.now ?? Date.now;

  return {
    loadLocal(): SavedEntity[] {
      return readLocalWatchlist(storage);
    },

    async save(input: WatchlistSaveInput): Promise<WatchlistSaveOutcome> {
      const trimmedKey = input.targetKey.trim();
      if (trimmedKey.length === 0) return { saved: false, cloudError: null };

      const entity: SavedEntity = {
        kind: input.kind,
        targetKey: trimmedKey,
        label: input.label ?? null,
        updatedAt: now(),
      };

      // Local first: the fallback always reflects the action.
      const local = readLocalWatchlist(storage).filter(
        (e) => entityKey(e) !== entityKey(entity),
      );
      writeLocalWatchlist(storage, capSavedEntities([entity, ...local]));

      if (!port) return { saved: true, cloudError: null };
      const cloud = await port.upsert(entity);
      return { saved: true, cloudError: cloud.ok ? null : cloud.error };
    },

    async remove(kind: SavedEntityKind, targetKey: string): Promise<void> {
      const local = readLocalWatchlist(storage).filter(
        (e) => !(e.kind === kind && e.targetKey === targetKey),
      );
      writeLocalWatchlist(storage, local);
      if (port) {
        await port.remove(kind, targetKey);
      }
    },

    async syncWithCloud(): Promise<WatchlistSyncOutcome> {
      if (!port) return { pulled: 0, pushed: 0, cloudError: null };
      const local = readLocalWatchlist(storage);
      const cloud = await port.list();
      if (cloud.length === 0 && local.length === 0) {
        return { pulled: 0, pushed: 0, cloudError: null };
      }

      const { merged, toPush, toPull } = mergeWatchlists(local, cloud);
      writeLocalWatchlist(storage, capSavedEntities(merged));

      let pushed = 0;
      let cloudError: string | null = null;
      for (const entity of toPush) {
        const outcome = await port.upsert(entity);
        if (outcome.ok) {
          pushed += 1;
        } else if (cloudError === null) {
          cloudError = outcome.error;
        }
      }

      return {
        pulled: toPull.length,
        pushed,
        cloudError,
      };
    },
  };
}

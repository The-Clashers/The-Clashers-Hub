import { beforeEach, describe, expect, it } from 'vitest';
import {
  bookmarkTargetKey,
  capSavedEntities,
  clearLocalWatchlist,
  comparePairTargetKey,
  createWatchlistSync,
  MAX_BOOKMARKS,
  MAX_COMPARE_PAIRS,
  MAX_RECENT_SEARCHES,
  mergeWatchlists,
  parseComparePairKey,
  readLocalWatchlist,
  recentSearchTargetKey,
  setWatchlistStorage,
  WATCHLIST_STORAGE_KEY,
  type SavedEntitiesPort,
  type SavedEntity,
  type SavedEntityKind,
} from './watchlist';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    this.data.clear();
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

function entity(
  kind: SavedEntityKind,
  targetKey: string,
  updatedAt: number,
  label: string | null = null,
): SavedEntity {
  return { kind, targetKey, label, updatedAt };
}

describe('target key builders', () => {
  it('normalizes bookmark tags to the canonical form', () => {
    expect(bookmarkTargetKey('#2pp')).toBe('#2PP');
    expect(bookmarkTargetKey('2pp')).toBe('#2PP');
  });

  it('keeps a non-tag key upright rather than dropping it', () => {
    expect(bookmarkTargetKey('#2P P!')).toBe('#2P P!');
  });

  it('builds compare pair keys in the documented shape with A before B', () => {
    expect(comparePairTargetKey('players', '#9QQ0R0V', '#2PP')).toBe('players:#9QQ0R0V|#2PP');
    expect(comparePairTargetKey('clans', '2PP', '9qq0r0v')).toBe('clans:#2PP|#9QQ0R0V');
  });

  it('builds recent search keys matching the strip id convention', () => {
    expect(recentSearchTargetKey('player', '#9QQ0R0V')).toBe('player:#9QQ0R0V');
    expect(recentSearchTargetKey('clan', '#2PP')).toBe('clan:#2PP');
  });
});

describe('parseComparePairKey', () => {
  it('round-trips the pair key builder', () => {
    expect(parseComparePairKey(comparePairTargetKey('players', '#9QQ0R0V', '#2PP'))).toEqual({
      mode: 'players',
      tagA: '#9QQ0R0V',
      tagB: '#2PP',
    });
    expect(parseComparePairKey(comparePairTargetKey('clans', '#2PP', '#9QQ0R0V'))).toEqual({
      mode: 'clans',
      tagA: '#2PP',
      tagB: '#9QQ0R0V',
    });
  });

  it('rejects non-pair keys and malformed shapes', () => {
    expect(parseComparePairKey('#2PP')).toBeNull();
    expect(parseComparePairKey('player:#9QQ0R0V')).toBeNull();
    expect(parseComparePairKey('players:#AAA')).toBeNull();
    expect(parseComparePairKey('players:#AAA|#BBB|#CCC')).toBeNull();
    expect(parseComparePairKey('players:#AAA|')).toBeNull();
    expect(parseComparePairKey('players:|#AAA')).toBeNull();
    expect(parseComparePairKey('matches:#AAA|#BBB')).toBeNull();
  });
});

describe('clearLocalWatchlist', () => {
  beforeEach(() => {
    setWatchlistStorage(new MemoryStorage());
  });

  it('empties the localStorage fallback and reads back empty', () => {
    const store = new MemoryStorage();
    setWatchlistStorage(store);
    const sync = createWatchlistSync({ storage: store });
    void sync.save({ kind: 'player_bookmark', targetKey: '#2PP' });
    expect(readLocalWatchlist()).toHaveLength(1);
    clearLocalWatchlist();
    expect(readLocalWatchlist()).toEqual([]);
  });

  it('keeps other keys in storage untouched', () => {
    const store = new MemoryStorage();
    store.setItem('tch.theme', 'dark');
    store.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify([entity('player_bookmark', '#2PP', 1)]));
    clearLocalWatchlist(store);
    expect(store.getItem(WATCHLIST_STORAGE_KEY)).toBeNull();
    expect(store.getItem('tch.theme')).toBe('dark');
  });

  it('tolerates a missing storage without throwing', () => {
    expect(() => clearLocalWatchlist(null)).not.toThrow();
  });
});

describe('capSavedEntities', () => {
  it('caps bookmarks, pairs, and recents independently, newest kept', () => {
    const bookmarks = Array.from({ length: MAX_BOOKMARKS + 5 }, (_, i) =>
      entity(i % 2 === 0 ? 'player_bookmark' : 'clan_bookmark', `#B${i}`, i),
    );
    const pairs = Array.from({ length: MAX_COMPARE_PAIRS + 3 }, (_, i) =>
      entity('compare_pair', `players:#A${i}|#B${i}`, i),
    );
    const recents = Array.from({ length: MAX_RECENT_SEARCHES + 7 }, (_, i) =>
      entity('recent_search', `player:#R${i}`, i),
    );
    const capped = capSavedEntities([...bookmarks, ...pairs, ...recents]);

    const count = (kind: SavedEntityKind) => capped.filter((e) => e.kind === kind).length;
    expect(count('player_bookmark') + count('clan_bookmark')).toBe(MAX_BOOKMARKS);
    expect(count('compare_pair')).toBe(MAX_COMPARE_PAIRS);
    expect(count('recent_search')).toBe(MAX_RECENT_SEARCHES);

    // The newest row of each group survives (index 29 lands on a clan
    // bookmark by the even/odd split above).
    expect(capped).toContainEqual(entity('clan_bookmark', `#B${MAX_BOOKMARKS + 4}`, MAX_BOOKMARKS + 4));
    expect(capped).toContainEqual(entity('compare_pair', `players:#A${MAX_COMPARE_PAIRS + 2}|#B${MAX_COMPARE_PAIRS + 2}`, MAX_COMPARE_PAIRS + 2));
  });

  it('orders the output newest first', () => {
    const capped = capSavedEntities([
      entity('player_bookmark', '#OLD', 1),
      entity('player_bookmark', '#NEW', 100),
    ]);
    expect(capped.map((e) => e.targetKey)).toEqual(['#NEW', '#OLD']);
  });
});

describe('mergeWatchlists', () => {
  it.each([
    {
      name: 'a local-only row merges in and wants pushing',
      local: [entity('player_bookmark', '#A', 100, 'Chief A')],
      cloud: [],
      expectMerged: 1,
      expectPush: 1,
      expectPull: 0,
    },
    {
      name: 'a cloud-only row merges in and wants pulling',
      local: [],
      cloud: [entity('clan_bookmark', '#C', 100, 'Test Clan')],
      expectMerged: 1,
      expectPush: 0,
      expectPull: 1,
    },
    {
      name: 'the fresher local row wins and pushes over the stale cloud copy',
      local: [entity('player_bookmark', '#A', 200)],
      cloud: [entity('player_bookmark', '#A', 100)],
      expectMerged: 1,
      expectPush: 1,
      expectPull: 0,
    },
    {
      name: 'the fresher cloud row wins and pulls into local',
      local: [entity('player_bookmark', '#A', 100)],
      cloud: [entity('player_bookmark', '#A', 200)],
      expectMerged: 1,
      expectPush: 0,
      expectPull: 1,
    },
    {
      name: 'an exact tie keeps the cloud copy with no traffic either way',
      local: [entity('player_bookmark', '#A', 150)],
      cloud: [entity('player_bookmark', '#A', 150)],
      expectMerged: 1,
      expectPush: 0,
      expectPull: 0,
    },
    {
      name: 'rows under different keys never collide',
      local: [entity('player_bookmark', '#A', 100)],
      cloud: [entity('clan_bookmark', '#A', 100)],
      expectMerged: 2,
      expectPush: 1,
      expectPull: 1,
    },
  ])('$name', ({ local, cloud, expectMerged, expectPush, expectPull }) => {
    const result = mergeWatchlists(local, cloud);
    expect(result.merged).toHaveLength(expectMerged);
    expect(result.toPush).toHaveLength(expectPush);
    expect(result.toPull).toHaveLength(expectPull);
  });

  it('keeps the freshest row as the merged value', () => {
    const result = mergeWatchlists(
      [entity('player_bookmark', '#A', 100)],
      [entity('player_bookmark', '#A', 300, 'Fresh Name')],
    );
    expect(result.merged[0].label).toBe('Fresh Name');
  });
});

describe('createWatchlistSync', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    setWatchlistStorage(storage);
  });

  interface PortCall {
    op: 'list' | 'upsert' | 'remove';
    args: unknown[];
  }

  function fakePort(options: {
    list?: SavedEntity[];
    upsert?: (entity: SavedEntity) => Promise<{ ok: boolean; error: string | null }>;
  } = {}): { port: SavedEntitiesPort; calls: PortCall[] } {
    const calls: PortCall[] = [];
    const port: SavedEntitiesPort = {
      list: async () => {
        calls.push({ op: 'list', args: [] });
        return options.list ?? [];
      },
      upsert: async (entity: SavedEntity) => {
        calls.push({ op: 'upsert', args: [entity] });
        return options.upsert ? options.upsert(entity) : { ok: true, error: null };
      },
      remove: async (kind: SavedEntityKind, targetKey: string) => {
        calls.push({ op: 'remove', args: [kind, targetKey] });
        return { ok: true, error: null };
      },
    };
    return { port, calls };
  }

  it('saves to the localStorage fallback when signed out (no port)', async () => {
    const sync = createWatchlistSync({ storage, now: () => 1000 });
    const outcome = await sync.save({
      kind: 'player_bookmark',
      targetKey: '#2PP',
      label: 'ChiefTester',
    });
    expect(outcome).toEqual({ saved: true, cloudError: null });

    const local = readLocalWatchlist(storage);
    expect(local).toEqual([
      { kind: 'player_bookmark', targetKey: '#2PP', label: 'ChiefTester', updatedAt: 1000 },
    ]);
    expect(storage.getItem(WATCHLIST_STORAGE_KEY)).toContain('"targetKey":"#2PP"');
  });

  it('saves through the port too when one is provided', async () => {
    const { port, calls } = fakePort();
    const sync = createWatchlistSync({ port, storage, now: () => 1000 });
    await sync.save({ kind: 'clan_bookmark', targetKey: '#CLAN1', label: 'Test Clan' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      op: 'upsert',
      args: [{ kind: 'clan_bookmark', targetKey: '#CLAN1', label: 'Test Clan', updatedAt: 1000 }],
    });
  });

  it('reports the cloud cap error while the local save stands', async () => {
    const { port } = fakePort({
      upsert: async () => ({ ok: false, error: 'Maximum of 25 bookmarks per user reached' }),
    });
    const sync = createWatchlistSync({ port, storage, now: () => 1000 });
    const outcome = await sync.save({ kind: 'player_bookmark', targetKey: '#2PP' });
    expect(outcome.saved).toBe(true);
    expect(outcome.cloudError).toBe('Maximum of 25 bookmarks per user reached');
    expect(readLocalWatchlist(storage)).toHaveLength(1);
  });

  it('rejects an empty target key', async () => {
    const sync = createWatchlistSync({ storage });
    const outcome = await sync.save({ kind: 'player_bookmark', targetKey: '   ' });
    expect(outcome.saved).toBe(false);
    expect(readLocalWatchlist(storage)).toHaveLength(0);
  });

  it('replaces a same-key row instead of duplicating it', async () => {
    const sync = createWatchlistSync({ storage, now: () => 1000 });
    await sync.save({ kind: 'player_bookmark', targetKey: '#2PP', label: 'Old Name' });
    const clock = { t: 1000 };
    const sync2 = createWatchlistSync({
      storage,
      now: () => clock.t,
    });
    clock.t = 2000;
    await sync2.save({ kind: 'player_bookmark', targetKey: '#2PP', label: 'New Name' });
    const local = readLocalWatchlist(storage);
    expect(local).toHaveLength(1);
    expect(local[0]).toMatchObject({ label: 'New Name', updatedAt: 2000 });
  });

  it('removes from both sides', async () => {
    const { port, calls } = fakePort();
    const clock = { t: 1000 };
    const sync = createWatchlistSync({ port, storage, now: () => clock.t });
    await sync.save({ kind: 'player_bookmark', targetKey: '#2PP' });
    await sync.remove('player_bookmark', '#2PP');
    expect(readLocalWatchlist(storage)).toHaveLength(0);
    expect(calls).toEqual([
      { op: 'upsert', args: [entity('player_bookmark', '#2PP', 1000, null)] },
      { op: 'remove', args: ['player_bookmark', '#2PP'] },
    ]);
  });

  it('syncWithCloud merges cloud rows into local and pushes local-only rows', async () => {
    const { port, calls } = fakePort({
      list: [
        entity('clan_bookmark', '#CLOUD', 300, 'Cloud Clan'),
        entity('player_bookmark', '#SHARED', 50),
      ],
    });
    let t = 1000;
    const sync = createWatchlistSync({ port, storage, now: () => t });
    await sync.save({ kind: 'player_bookmark', targetKey: '#LOCAL', label: 'Local Chief' });
    t = 2000;
    await sync.save({ kind: 'player_bookmark', targetKey: '#SHARED', label: 'Fresher Local' });

    const outcome = await sync.syncWithCloud();
    expect(outcome).toEqual({ pulled: 1, pushed: 2, cloudError: null });

    const local = readLocalWatchlist(storage);
    expect(local).toContainEqual(entity('clan_bookmark', '#CLOUD', 300, 'Cloud Clan'));
    expect(local.find((e) => e.targetKey === '#SHARED')).toMatchObject({
      label: 'Fresher Local',
      updatedAt: 2000,
    });
    // Two saves plus the merge's two pushes.
    expect(calls.filter((c) => c.op === 'upsert')).toHaveLength(4);
  });

  it('syncWithCloud is a local no-op without a port', async () => {
    const sync = createWatchlistSync({ storage });
    await sync.save({ kind: 'player_bookmark', targetKey: '#2PP' });
    expect(await sync.syncWithCloud()).toEqual({ pulled: 0, pushed: 0, cloudError: null });
  });

  it('syncWithCloud reports the first cloud push error and continues', async () => {
    const { port, calls } = fakePort({
      list: [],
      upsert: async () => ({ ok: false, error: 'row-level security policy violation' }),
    });
    const sync = createWatchlistSync({ port, storage, now: () => 1000 });
    await sync.save({ kind: 'player_bookmark', targetKey: '#A' });
    await sync.save({ kind: 'player_bookmark', targetKey: '#B' });
    const pushesBefore = calls.filter((c) => c.op === 'upsert').length;

    const outcome = await sync.syncWithCloud();
    expect(calls.filter((c) => c.op === 'upsert')).toHaveLength(pushesBefore + 2);
    expect(outcome.pushed).toBe(0);
    expect(outcome.cloudError).toBe('row-level security policy violation');
  });

  it('reads malformed storage as an empty watchlist', () => {
    storage.setItem(WATCHLIST_STORAGE_KEY, '{not json');
    const sync = createWatchlistSync({ storage });
    expect(sync.loadLocal()).toEqual([]);
  });
});

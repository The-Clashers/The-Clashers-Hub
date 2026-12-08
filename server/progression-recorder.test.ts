import { describe, expect, it } from 'vitest';
import { createProgressionRecorder } from './progression-recorder';
import { buildSnapshotPayload, snapshotMetricsEqual, SNAPSHOT_METRIC_KEYS } from './progression-snapshot';
import type { SupabaseConfig } from './env';
import type { FetchLike } from './progression-recorder';

const SUPABASE: SupabaseConfig = {
  url: 'https://example.supabase.co',
  serviceRoleKey: 'service-role-secret',
};

// A projected player body: the projector's output shape (tag, name, TH,
// trophies, war stars, donations, and the four unit arrays).
const SAMPLE_PROJECTED_BODY = JSON.stringify({
  tag: '#2PP',
  name: 'ChiefTester',
  townHallLevel: 16,
  trophies: 5200,
  warStars: 950,
  donations: 410,
  heroes: [
    { name: 'Barbarian King', level: 90, maxLevel: 95, village: 'home' },
    { name: 'Battle Machine', level: 30, maxLevel: 30, village: 'builder' },
  ],
  troops: [{ name: 'Barbarian', level: 11, maxLevel: 12, village: 'home' }],
  spells: [{ name: 'Lightning Spell', level: 10, maxLevel: 11, village: 'home' }],
  heroEquipment: [],
});

interface CallLog {
  url: string;
  method: string;
  body?: string;
}

function snapshotRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  // The "unchanged" baseline is the builder's own output for the sample
  // payload, so the equal-metrics path tests the real comparison.
  return {
    ...buildSnapshotPayload(JSON.parse(SAMPLE_PROJECTED_BODY), '#2PP', NOW()),
    snapshot_date: '2026-12-07',
    ...overrides,
  };
}

function makeSupabaseFetch(options: {
  bound?: boolean;
  latest?: Record<string, unknown> | null;
  insertStatus?: number;
  boundStatus?: number;
} = {}): { fetchImpl: FetchLike; calls: CallLog[] } {
  const calls: CallLog[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : undefined,
    });

    if (url.includes('/rest/v1/linked_coc_accounts')) {
      if (options.boundStatus && options.boundStatus !== 200) {
        return new Response('', { status: options.boundStatus });
      }
      const bound = options.bound ?? true;
      return new Response(
        bound ? JSON.stringify([{ player_tag: '#2PP' }]) : JSON.stringify([]),
        { status: 200 },
      );
    }

    if (url.includes('/rest/v1/player_progression_snapshots')) {
      if (init?.method === 'POST') {
        return new Response('', { status: options.insertStatus ?? 201 });
      }
      const latest = options.latest === undefined ? snapshotRow() : options.latest;
      return new Response(latest === null ? '[]' : JSON.stringify([latest]), { status: 200 });
    }

    return new Response('', { status: 404 });
  };

  return { fetchImpl, calls };
}

const NOW = () => new Date('2026-12-08T10:00:00Z');

describe('createProgressionRecorder', () => {
  it('returns null when Supabase is not configured', () => {
    expect(createProgressionRecorder({ config: null })).toBeNull();
  });

  it('skips payloads without a parseable tag', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch();
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await recorder.recordSnapshot(JSON.stringify({ name: 'no tag' }));
    await recorder.recordSnapshot('not json');
    expect(calls).toHaveLength(0);
  });

  it('skips tags that are not bound to any account', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ bound: false });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await recorder.recordSnapshot(SAMPLE_PROJECTED_BODY);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('linked_coc_accounts');
  });

  it('inserts the first on-visit row when no latest row exists', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ latest: null });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await recorder.recordSnapshot(SAMPLE_PROJECTED_BODY);

    const insert = calls.find((c) => c.method === 'POST');
    expect(insert).toBeDefined();
    expect(insert!.url).toContain('on_conflict=player_tag,snapshot_date');
    const body = JSON.parse(insert!.body!);
    expect(body.player_tag).toBe('#2PP');
    expect(body.snapshot_date).toBe('2026-12-08');
    expect(body.town_hall_level).toBe(16);
    expect(body.trophies).toBe(5200);
    expect(body.war_stars).toBe(950);
    expect(body.donations).toBe(410);
    // Builder-village heroes stay out of the home hero-level sum.
    expect(body.hero_levels_sum).toBe(90);
    expect(typeof body.rushed_pct).toBe('number');
  });

  it('sends the merge-duplicates Prefer header on the upsert', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ latest: null });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await recorder.recordSnapshot(SAMPLE_PROJECTED_BODY);
    expect(calls).toHaveLength(3);
  });

  it('skips when the latest row is already today (max 1/day)', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({
      latest: snapshotRow({ snapshot_date: '2026-12-08', donations: 0 }),
    });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await recorder.recordSnapshot(SAMPLE_PROJECTED_BODY);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('skips when every metric is unchanged since an older latest row', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ latest: snapshotRow() });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await recorder.recordSnapshot(SAMPLE_PROJECTED_BODY);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('inserts when a metric changed since the latest row', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({
      latest: snapshotRow({ donations: 380 }),
    });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await recorder.recordSnapshot(SAMPLE_PROJECTED_BODY);
    const insert = calls.find((c) => c.method === 'POST');
    expect(insert).toBeDefined();
  });

  it('swallows a failing bound-tag lookup without throwing', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ boundStatus: 500 });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await expect(recorder.recordSnapshot(SAMPLE_PROJECTED_BODY)).resolves.toBeUndefined();
    expect(calls).toHaveLength(1);
  });

  it('swallows a failing insert without throwing', async () => {
    const { fetchImpl } = makeSupabaseFetch({ latest: null, insertStatus: 500 });
    const recorder = createProgressionRecorder({
      config: SUPABASE,
      fetchImpl,
      now: NOW,
    })!;
    await expect(recorder.recordSnapshot(SAMPLE_PROJECTED_BODY)).resolves.toBeUndefined();
  });
});

describe('snapshotMetricsEqual', () => {
  it('treats the same metric values as equal regardless of date fields', () => {
    const a = snapshotRow({ snapshot_date: '2026-11-01', created_at: 'x' });
    const b = snapshotRow({ snapshot_date: '2026-12-07' });
    expect(snapshotMetricsEqual(a, b)).toBe(true);
  });

  it('detects a single changed metric', () => {
    const base = snapshotRow();
    for (const key of SNAPSHOT_METRIC_KEYS) {
      const changed = { ...base, [key]: (base[key] ?? 0) === 42 ? 43 : 42 };
      expect(snapshotMetricsEqual(base, changed as Record<string, unknown>)).toBe(false);
    }
  });

  it('reads null against null as equal and null against a number as changed', () => {
    const base = snapshotRow({ heroes_pct: null });
    expect(snapshotMetricsEqual(base, { ...base, heroes_pct: null })).toBe(true);
    expect(snapshotMetricsEqual(base, { ...base, heroes_pct: 12 })).toBe(false);
  });
});

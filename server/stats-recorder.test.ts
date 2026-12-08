import { describe, expect, it } from 'vitest';
import {
  createStatsRecorder,
  recordedDonationHealthPct,
  recordedRushedPct,
  type StatsRecorderClient,
} from './stats-recorder';

// The recorded numbers are the screens' numbers: the Town Hall frame
// verdict's overall percent for a player, the donation health share for a
// clan. These tests lock that contract (the boundary note in 10 section
// 6.1) with real reference-table values, so the recorder can never drift
// from what the screens show.

function unit(name: string, level: number, maxLevel: number | null, village = 'home'): Record<string, unknown> {
  return { name, level, maxLevel, village };
}

function member(tag: string, donations: number, donationsReceived: number): Record<string, unknown> {
  return { tag, name: tag.slice(1), donations, donationsReceived, role: 'member', townHallLevel: 15 };
}

describe('recordedRushedPct', () => {
  it('reads the Town Hall frame, not the payload latest maxLevel', () => {
    // One Barbarian at level 5 on a TH16 profile. The TH16 cap table says
    // 12, so the TH-frame deficit is (12-5)/12 = 58.33; the payload's own
    // maxLevel (20, the game's latest) would read 75. The recorder must
    // keep the frame the player screen defaults to.
    const projected = {
      tag: '#P1',
      name: 'Alpha',
      townHallLevel: 16,
      troops: [unit('Barbarian', 5, 20)],
    };
    expect(recordedRushedPct(projected)).toBe(58.3);
  });

  it('excludes builder-base units, the engine rule the screen keeps', () => {
    const projected = {
      tag: '#P2',
      name: 'Bravo',
      townHallLevel: 16,
      troops: [
        unit('Barbarian', 12, 20), // at the TH16 cap: no deficit
        unit('Raged Barbarian', 1, 20, 'builderBase'), // filtered out
      ],
    };
    expect(recordedRushedPct(projected)).toBe(0);
  });

  it('returns null for a payload with no Town Hall', () => {
    expect(recordedRushedPct({ tag: '#P3', troops: [] })).toBeNull();
  });

  it('returns null when no unit has a known maximum', () => {
    const projected = {
      tag: '#P4',
      name: 'Delta',
      townHallLevel: 16,
      troops: [unit('A Unit The Tables Never Met', 3, null)],
    };
    expect(recordedRushedPct(projected)).toBeNull();
  });

  it('defaults a missing village marker to home, the parser tolerance', () => {
    const projected = {
      tag: '#P5',
      name: 'Echo',
      townHallLevel: 16,
      troops: [{ name: 'Barbarian', level: 12, maxLevel: 20 }],
    };
    expect(recordedRushedPct(projected)).toBe(0);
  });
});

describe('recordedDonationHealthPct', () => {
  it('reads the 1:1 health share the clan header shows', () => {
    // One member at 2.5:1 and one at 0.3:1: half the roster at target.
    const projected = {
      tag: '#C1',
      name: 'Umbra',
      clanLevel: 12,
      memberList: [member('#M1', 2500, 1000), member('#M2', 300, 1000)],
    };
    expect(recordedDonationHealthPct(projected)).toBe(50);
  });

  it('returns 100 when every member is at or above the target', () => {
    const projected = {
      tag: '#C2',
      name: 'Balanced',
      clanLevel: 10,
      memberList: [member('#M1', 1000, 1000), member('#M2', 3000, 1000)],
    };
    expect(recordedDonationHealthPct(projected)).toBe(100);
  });

  it('returns null when no member has donation data', () => {
    const projected = {
      tag: '#C3',
      name: 'Fresh Season',
      clanLevel: 8,
      memberList: [member('#M1', 0, 0), member('#M2', 0, 0)],
    };
    expect(recordedDonationHealthPct(projected)).toBeNull();
  });

  it('returns null for an empty roster', () => {
    expect(recordedDonationHealthPct({ tag: '#C4', memberList: [] })).toBeNull();
    expect(recordedDonationHealthPct({ tag: '#C5' })).toBeNull();
  });
});

describe('createStatsRecorder', () => {
  interface RecordedCall {
    url: string;
    body: Record<string, unknown>;
  }

  function makeRecorder(): { client: StatsRecorderClient; calls: RecordedCall[] } {
    const calls: RecordedCall[] = [];
    const client = createStatsRecorder({
      config: { url: 'https://db.example.supabase.co', serviceRoleKey: 'service-role-key' },
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
        return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
      },
    });
    if (client === null) throw new Error('recorder should exist when configured');
    return { client, calls };
  }

  it('is null when Supabase is not configured', () => {
    expect(createStatsRecorder({ config: null })).toBeNull();
  });

  it('calls bump_entity_stat with the player audit shape', async () => {
    const { client, calls } = makeRecorder();
    await client.recordPlayerAudit(
      JSON.stringify({
        tag: '#P1',
        name: 'Alpha',
        townHallLevel: 16,
        troops: [unit('Barbarian', 5, 20)],
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://db.example.supabase.co/rest/v1/rpc/bump_entity_stat');
    expect(calls[0].body).toMatchObject({
      p_kind: 'player',
      p_tag: '#P1',
      p_name: 'Alpha',
      p_th_or_level: 16,
      p_rushed_pct: 58.3,
    });
    expect(calls[0].body).not.toHaveProperty('p_donation_health_pct');
  });

  it('calls bump_entity_stat with the clan audit shape', async () => {
    const { client, calls } = makeRecorder();
    await client.recordClanAudit(
      JSON.stringify({
        tag: '#C1',
        name: 'Umbra',
        clanLevel: 12,
        memberList: [member('#M1', 2500, 1000), member('#M2', 300, 1000)],
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://db.example.supabase.co/rest/v1/rpc/bump_entity_stat');
    expect(calls[0].body).toMatchObject({
      p_kind: 'clan',
      p_tag: '#C1',
      p_name: 'Umbra',
      p_th_or_level: 12,
      p_donation_health_pct: 50,
      p_members_count: 2,
    });
  });

  it('calls bump_platform_stats with only the nonzero counters', async () => {
    const { client, calls } = makeRecorder();
    await client.bumpPlatform({ playerAudits: 1, upstreamCalls: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://db.example.supabase.co/rest/v1/rpc/bump_platform_stats');
    expect(calls[0].body).toEqual({
      p_player_audits: 1,
      p_clan_audits: 0,
      p_comparisons_run: 0,
      p_cache_hits: 0,
      p_upstream_calls: 1,
    });
  });

  it('skips the RPC entirely when every counter is zero', async () => {
    const { client, calls } = makeRecorder();
    await client.bumpPlatform({});
    expect(calls).toHaveLength(0);
  });

  it('skips recording for a body without a tag', async () => {
    const { client, calls } = makeRecorder();
    await client.recordPlayerAudit(JSON.stringify({ name: 'NoTag', townHallLevel: 16 }));
    expect(calls).toHaveLength(0);
  });

  it('swallows a failed PostgREST call instead of throwing', async () => {
    const client = createStatsRecorder({
      config: { url: 'https://db.example.supabase.co', serviceRoleKey: 'k' },
      fetchImpl: async () => {
        throw new Error('network down');
      },
    });
    if (client === null) throw new Error('recorder should exist when configured');
    await expect(client.recordPlayerAudit('{"tag":"#P1","townHallLevel":16}')).resolves.toBeUndefined();
    await expect(client.bumpPlatform({ cacheHits: 1 })).resolves.toBeUndefined();
    await expect(client.readStats()).resolves.toBeNull();
  });

  it('carries the service role key in the PostgREST headers', async () => {
    let seenAuth: Record<string, string> = {};
    const client = createStatsRecorder({
      config: { url: 'https://db.example.supabase.co', serviceRoleKey: 'service-role-key' },
      fetchImpl: async (_url, init) => {
        seenAuth = (init?.headers ?? {}) as Record<string, string>;
        return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
      },
    });
    if (client === null) throw new Error('recorder should exist when configured');
    await client.bumpPlatform({ cacheHits: 1 });
    expect(seenAuth.Authorization).toBe('Bearer service-role-key');
    expect(seenAuth.apikey).toBe('service-role-key');
  });

  it('readStats relays the RPC json object', async () => {
    const client = createStatsRecorder({
      config: { url: 'https://db.example.supabase.co', serviceRoleKey: 'k' },
      fetchImpl: async () =>
        ({ ok: true, status: 200, json: async () => ({ platform: { totalPlayerAudits: 5 } }) }) as unknown as Response,
    });
    if (client === null) throw new Error('recorder should exist when configured');
    await expect(client.readStats()).resolves.toEqual({ platform: { totalPlayerAudits: 5 } });
  });

  it('treats a non-ok PostgREST answer as unavailable, not a throw', async () => {
    const client = createStatsRecorder({
      config: { url: 'https://db.example.supabase.co', serviceRoleKey: 'k' },
      fetchImpl: async () => ({ ok: false, status: 500 } as unknown as Response),
    });
    if (client === null) throw new Error('recorder should exist when configured');
    await expect(client.readStats()).resolves.toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import {
  asProgressionSnapshot,
  computeProgressionDelta,
  formatProgressionSummary,
  formatShortDate,
  formatSignedInt,
  formatSignedPct,
  PROGRESSION_WINDOW_DAYS,
  type ProgressionSnapshot,
} from './progression-delta';

const NOW = new Date('2026-12-08T00:00:00Z');

function snap(
  snapshotDate: string,
  overrides: Partial<ProgressionSnapshot> = {},
): ProgressionSnapshot {
  return {
    snapshotDate,
    townHallLevel: 16,
    rushedPct: 40,
    heroLevelsSum: 200,
    trophies: 5200,
    warStars: 950,
    donations: 400,
    ...overrides,
  };
}

describe('asProgressionSnapshot', () => {
  it('narrows the database row shape and the camelCase view alike', () => {
    expect(
      asProgressionSnapshot({
        snapshot_date: '2026-12-08',
        town_hall_level: 17,
        rushed_pct: 38.5,
        hero_levels_sum: 210,
        trophies: 5400,
        war_stars: 970,
        donations: 450,
      }),
    ).toEqual({
      snapshotDate: '2026-12-08',
      townHallLevel: 17,
      rushedPct: 38.5,
      heroLevelsSum: 210,
      trophies: 5400,
      warStars: 970,
      donations: 450,
    });
    expect(
      asProgressionSnapshot({
        snapshotDate: '2026-12-08',
        townHallLevel: 17,
        heroLevelsSum: 210,
        trophies: 5400,
        warStars: 970,
        donations: 450,
      }),
    ).toEqual(asProgressionSnapshot({
      snapshot_date: '2026-12-08',
      town_hall_level: 17,
      hero_levels_sum: 210,
      trophies: 5400,
      war_stars: 970,
      donations: 450,
    }));
  });

  it('keeps a null rushed reading and rejects unusable rows', () => {
    expect(asProgressionSnapshot({ snapshot_date: '2026-12-08' })?.rushedPct).toBeNull();
    expect(asProgressionSnapshot({ snapshot_date: '12/08/2026' })).toBeNull();
    expect(asProgressionSnapshot(null)).toBeNull();
    expect(asProgressionSnapshot('row')).toBeNull();
  });
});

describe('computeProgressionDelta', () => {
  it('returns null below the two-snapshot gate', () => {
    expect(computeProgressionDelta([], { now: NOW })).toBeNull();
    expect(computeProgressionDelta([snap('2026-12-08')], { now: NOW })).toBeNull();
    // One valid + one unusable row still leaves a single usable snapshot.
    expect(
      computeProgressionDelta([snap('2026-12-08'), snap('bad-date')], { now: NOW }),
    ).toBeNull();
  });

  it('computes the delta over the two rows and their exact span', () => {
    const delta = computeProgressionDelta(
      [snap('2026-11-08', { rushedPct: 42.4, heroLevelsSum: 196 }), snap('2026-12-08')],
      { now: NOW },
    );
    expect(delta).toEqual({
      fromDate: '2026-11-08',
      toDate: '2026-12-08',
      spanDays: 30,
      snapshotCount: 2,
      townHallDelta: 0,
      rushedPctDelta: -2.4,
      heroLevelsDelta: 4,
      trophiesDelta: 0,
      warStarsDelta: 0,
      donationsDelta: 0,
    });
  });

  // The baseline rule, table-driven: the newest snapshot at least the
  // window old wins; a shorter history falls back to the oldest row.
  it.each([
    {
      name: 'long history picks the newest in-window-old row, not the oldest',
      rows: [
        snap('2026-08-01', { heroLevelsSum: 100 }),
        snap('2026-11-01', { heroLevelsSum: 180 }),
        snap('2026-11-15', { heroLevelsSum: 190 }),
        snap('2026-12-08', { heroLevelsSum: 200 }),
      ],
      expectedBaseline: '2026-11-01',
    },
    {
      name: 'exactly the window boundary counts as in-window-old',
      rows: [snap('2026-11-08', { heroLevelsSum: 150 }), snap('2026-12-08', { heroLevelsSum: 200 })],
      expectedBaseline: '2026-11-08',
    },
    {
      name: 'shorter history falls back to the oldest row',
      rows: [snap('2026-12-05', { heroLevelsSum: 190 }), snap('2026-12-08', { heroLevelsSum: 200 })],
      expectedBaseline: '2026-12-05',
    },
  ])('$name', ({ rows, expectedBaseline }) => {
    const delta = computeProgressionDelta(rows, { now: NOW });
    expect(delta?.fromDate).toBe(expectedBaseline);
    expect(delta?.snapshotCount).toBe(rows.length);
  });

  it('ignores input order and keeps the later entry for a repeated date', () => {
    const delta = computeProgressionDelta(
      [snap('2026-12-08', { heroLevelsSum: 200 }), snap('2026-11-08', { heroLevelsSum: 196 }), snap('2026-12-08', { heroLevelsSum: 205 })],
      { now: NOW },
    );
    expect(delta?.fromDate).toBe('2026-11-08');
    expect(delta?.heroLevelsDelta).toBe(9);
  });

  it('clamps the latest to the reference now when a row is dated ahead of it', () => {
    const delta = computeProgressionDelta(
      [snap('2026-11-08', { heroLevelsSum: 196 }), snap('2026-12-08', { heroLevelsSum: 200 }), snap('2026-12-25', { heroLevelsSum: 220 })],
      { now: NOW },
    );
    expect(delta?.toDate).toBe('2026-12-08');
    expect(delta?.heroLevelsDelta).toBe(4);
  });

  it('reads a null rushed delta when either side of the pair is null', () => {
    expect(
      computeProgressionDelta(
        [snap('2026-11-08', { rushedPct: null }), snap('2026-12-08')],
        { now: NOW },
      )?.rushedPctDelta,
    ).toBeNull();
    expect(
      computeProgressionDelta(
        [snap('2026-11-08'), snap('2026-12-08', { rushedPct: null })],
        { now: NOW },
      )?.rushedPctDelta,
    ).toBeNull();
  });

  it('rounds the rushed delta to two decimals', () => {
    const delta = computeProgressionDelta(
      [snap('2026-11-08', { rushedPct: 40.05 }), snap('2026-12-08', { rushedPct: 37.6 })],
      { now: NOW },
    );
    expect(delta?.rushedPctDelta).toBe(-2.45);
  });

  it('honors a custom window', () => {
    const delta = computeProgressionDelta(
      [snap('2026-09-01'), snap('2026-10-01'), snap('2026-11-01'), snap('2026-12-01')],
      { now: NOW, windowDays: 60 },
    );
    expect(delta?.fromDate).toBe('2026-10-01');
    expect(PROGRESSION_WINDOW_DAYS).toBe(30);
  });

  it('carries every scalar field across the pair', () => {
    const delta = computeProgressionDelta(
      [
        snap('2026-11-08', {
          townHallLevel: 15,
          heroLevelsSum: 190,
          trophies: 4900,
          warStars: 900,
          donations: 300,
        }),
        snap('2026-12-08', {
          townHallLevel: 17,
          heroLevelsSum: 200,
          trophies: 5200,
          warStars: 950,
          donations: 400,
        }),
      ],
      { now: NOW },
    );
    expect(delta).toMatchObject({
      townHallDelta: 2,
      heroLevelsDelta: 10,
      trophiesDelta: 300,
      warStarsDelta: 50,
      donationsDelta: 100,
    });
  });
});

describe('formatters', () => {
  it.each([
    [14, '+14'],
    [-3, '-3'],
    [0, '0'],
    [2.5, '+2.5'],
    [-2.45, '-2.45'],
  ])('formatSignedInt(%s) reads %s', (value, expected) => {
    expect(formatSignedInt(value)).toBe(expected);
  });

  it.each([
    [2.4, '2.4 pts'],
    [-2.4, '-2.4 pts'],
    [0, '0 pts'],
    [3, '3 pts'],
  ])('formatSignedPct(%s) reads %s', (value, expected) => {
    expect(formatSignedPct(value)).toBe(expected);
  });

  it.each([
    ['2026-11-08', 'Nov 8'],
    ['2026-12-08', 'Dec 8'],
    ['2026-01-01', 'Jan 1'],
    ['not-a-date', 'not-a-date'],
    ['2026-13-08', '2026-13-08'],
  ])('formatShortDate(%s) reads %s', (value, expected) => {
    expect(formatShortDate(value)).toBe(expected);
  });
});

describe('formatProgressionSummary', () => {
  const base = {
    fromDate: '2026-11-08',
    toDate: '2026-12-08',
    spanDays: 30,
    snapshotCount: 24,
    townHallDelta: 0,
    rushedPctDelta: -2.4,
    heroLevelsDelta: 14,
    trophiesDelta: 300,
    warStarsDelta: 50,
    donationsDelta: 100,
  };

  it.each([
    {
      name: 'the arch doc copy: improvement and hero gain over the full window',
      delta: base,
      expected: '30-Day Delta: Rushed deficit improved by 2.4 pts · Hero levels +14',
    },
    {
      name: 'a growing deficit flips the verb, and the real span names the window',
      delta: { ...base, spanDays: 5, rushedPctDelta: 3.1, heroLevelsDelta: 0 },
      expected: '5-Day Delta: Rushed deficit grew by 3.1 pts · Hero levels 0',
    },
    {
      name: 'a flat deficit reads unchanged',
      delta: { ...base, rushedPctDelta: 0, heroLevelsDelta: 0 },
      expected: '30-Day Delta: Rushed deficit unchanged · Hero levels 0',
    },
    {
      name: 'a null rushed reading skips its segment instead of guessing',
      delta: { ...base, rushedPctDelta: null, heroLevelsDelta: 14, townHallDelta: 1 },
      expected: '30-Day Delta: Hero levels +14 · Town Hall +1',
    },
    {
      name: 'a Town Hall segment rides along when the hall moved',
      delta: { ...base, townHallDelta: 1, heroLevelsDelta: 14 },
      expected: '30-Day Delta: Rushed deficit improved by 2.4 pts · Hero levels +14 · Town Hall +1',
    },
  ])('$name', ({ delta, expected }) => {
    expect(formatProgressionSummary(delta)).toBe(expected);
  });
});

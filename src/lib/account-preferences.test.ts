import { describe, expect, it } from 'vitest';
import {
  accountPreferencesToJson,
  parseAccountPreferences,
  ratioPairForTarget,
  targetFromRatioPair,
  DEFAULT_ACCOUNT_PREFERENCES,
} from './account-preferences';

describe('parseAccountPreferences', () => {
  it('returns the documented defaults for null, primitives, and arrays', () => {
    expect(parseAccountPreferences(null)).toEqual(DEFAULT_ACCOUNT_PREFERENCES);
    expect(parseAccountPreferences('light')).toEqual(DEFAULT_ACCOUNT_PREFERENCES);
    expect(parseAccountPreferences(42)).toEqual(DEFAULT_ACCOUNT_PREFERENCES);
    expect(parseAccountPreferences([])).toEqual(DEFAULT_ACCOUNT_PREFERENCES);
  });

  it('parses the schema default verbatim', () => {
    expect(
      parseAccountPreferences({ donationRatio: 1.0, defaultVillage: 'home', theme: 'system' }),
    ).toEqual({ donationRatio: 1.0, defaultVillage: 'home', theme: 'system' });
  });

  it('reads every documented field', () => {
    expect(
      parseAccountPreferences({ donationRatio: 1.5, defaultVillage: 'builderBase', theme: 'dark' }),
    ).toEqual({ donationRatio: 1.5, defaultVillage: 'builderBase', theme: 'dark' });
  });

  it('falls back field by field on malformed values', () => {
    const parsed = parseAccountPreferences({
      donationRatio: 'high',
      defaultVillage: 'moonbase',
      theme: 'neon',
    });
    expect(parsed).toEqual(DEFAULT_ACCOUNT_PREFERENCES);
  });

  it('rejects negative and absurd ratios but keeps zero and sane ones', () => {
    expect(parseAccountPreferences({ donationRatio: -1.5 }).donationRatio).toBe(1.0);
    expect(parseAccountPreferences({ donationRatio: Number.NaN }).donationRatio).toBe(1.0);
    expect(parseAccountPreferences({ donationRatio: 1000 }).donationRatio).toBe(1.0);
    expect(parseAccountPreferences({ donationRatio: 0 }).donationRatio).toBe(0);
    expect(parseAccountPreferences({ donationRatio: 0.5 }).donationRatio).toBe(0.5);
    expect(parseAccountPreferences({ donationRatio: 999 }).donationRatio).toBe(999);
  });

  it('round-trips through accountPreferencesToJson', () => {
    const source = { donationRatio: 1.5, defaultVillage: 'builderBase' as const, theme: 'dark' as const };
    expect(parseAccountPreferences(accountPreferencesToJson(source))).toEqual(source);
    const json = accountPreferencesToJson(source);
    expect(json.donationRatio).toBe(1.5);
    expect(json.defaultVillage).toBe('builderBase');
    expect(json.theme).toBe('dark');
  });
});

describe('ratioPairForTarget', () => {
  it('derives the exact pair for the common targets', () => {
    expect(ratioPairForTarget(1)).toEqual({ given: 1, received: 1 });
    expect(ratioPairForTarget(0.5)).toEqual({ given: 1, received: 2 });
    expect(ratioPairForTarget(1.5)).toEqual({ given: 3, received: 2 });
    expect(ratioPairForTarget(2)).toEqual({ given: 2, received: 1 });
    expect(ratioPairForTarget(0.25)).toEqual({ given: 1, received: 4 });
    expect(ratioPairForTarget(3)).toEqual({ given: 3, received: 1 });
    expect(ratioPairForTarget(0)).toEqual({ given: 0, received: 1 });
  });

  it('returns null for non-representable floats', () => {
    expect(ratioPairForTarget(1.4142135623730951)).toBeNull();
    expect(ratioPairForTarget(-1)).toBeNull();
    expect(ratioPairForTarget(Number.POSITIVE_INFINITY)).toBeNull();
    expect(ratioPairForTarget(Number.NaN)).toBeNull();
  });

  it('round-trips every pair the boxes can produce', () => {
    for (let given = 0; given <= 5; given += 1) {
      for (let received = 1; received <= 5; received += 1) {
        const target = targetFromRatioPair(given, received);
        expect(target).not.toBeNull();
        const pair = ratioPairForTarget(target!);
        expect(pair).not.toBeNull();
        expect(pair!.given / pair!.received).toBeCloseTo(given / received, 10);
      }
    }
  });
});

describe('targetFromRatioPair', () => {
  it('computes the quotient for valid sides', () => {
    expect(targetFromRatioPair(1, 1)).toBe(1);
    expect(targetFromRatioPair(3, 2)).toBe(1.5);
    expect(targetFromRatioPair(1, 2)).toBe(0.5);
    expect(targetFromRatioPair(999, 999)).toBe(1);
  });

  it('rejects invalid sides the same way the clan tab boxes do', () => {
    expect(targetFromRatioPair(1, 0)).toBeNull();
    expect(targetFromRatioPair(-1, 1)).toBeNull();
    expect(targetFromRatioPair(1000, 1)).toBeNull();
    expect(targetFromRatioPair(1, 1000)).toBeNull();
    expect(targetFromRatioPair(1.5, 1)).toBeNull();
  });
});

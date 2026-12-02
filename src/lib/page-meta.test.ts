import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DESCRIPTION,
  SITE_NAME,
  formatPageTitle,
  resolvePageMeta,
} from './page-meta';

describe('formatPageTitle', () => {
  it('returns the bare site name when omitted, blank, or already equal to the site name', () => {
    expect(formatPageTitle()).toBe(SITE_NAME);
    expect(formatPageTitle('')).toBe(SITE_NAME);
    expect(formatPageTitle('   ')).toBe(SITE_NAME);
    expect(formatPageTitle(SITE_NAME)).toBe(SITE_NAME);
  });

  it('appends the site name suffix for route and entity titles', () => {
    expect(formatPageTitle('Clan Search')).toBe(`Clan Search | ${SITE_NAME}`);
    expect(formatPageTitle('Alpha Clan (#2PP)')).toBe(`Alpha Clan (#2PP) | ${SITE_NAME}`);
    expect(formatPageTitle('  Player Lookup  ')).toBe(`Player Lookup | ${SITE_NAME}`);
  });
});

describe('resolvePageMeta', () => {
  it('falls back to the default description when omitted or whitespace', () => {
    expect(resolvePageMeta({})).toEqual({
      title: SITE_NAME,
      description: DEFAULT_DESCRIPTION,
    });
    expect(resolvePageMeta({ title: 'Compare', description: '   ' })).toEqual({
      title: `Compare | ${SITE_NAME}`,
      description: DEFAULT_DESCRIPTION,
    });
  });

  it('preserves trimmed route-specific titles and descriptions', () => {
    expect(
      resolvePageMeta({
        title: 'Chief (TH16)',
        description: '  Rushed score, hero levels, and progression grid for Chief (#9ABC).  ',
      }),
    ).toEqual({
      title: `Chief (TH16) | ${SITE_NAME}`,
      description: 'Rushed score, hero levels, and progression grid for Chief (#9ABC).',
    });
  });
});

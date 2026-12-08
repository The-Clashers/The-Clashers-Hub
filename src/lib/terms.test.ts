import { describe, expect, it } from 'vitest';
import {
  CURRENT_TERMS_VERSION,
  FAN_CONTENT_POLICY_URL,
  TERMS_SECTIONS,
} from './terms';

// The /terms disclosure (T-M5-8, FR-20, FR-24). The five sections are the
// five numbered disclosure points of the concept (10 section 7.2.4), and the
// tests pin both the shape and the facts each point must state, so a copy
// edit that silently drops a mandated disclosure fails here instead of
// shipping. Table-driven, pure data, no rendering (STD-09, STD-12).

const SECTION_IDS = TERMS_SECTIONS.map((section) => section.id);

function sectionById(id: string) {
  const section = TERMS_SECTIONS.find((entry) => entry.id === id);
  if (!section) {
    throw new Error(`missing terms section: ${id}`);
  }
  return section;
}

describe('terms: the five mandated disclosure sections', () => {
  it('carries the five sections of the concept, in order', () => {
    expect(SECTION_IDS).toEqual([
      'fan-content-policy',
      'stored-data',
      'verification-tokens',
      'cache-lifecycle',
      'your-rights',
    ]);
  });

  it('gives every section a unique id, a title, and real paragraphs', () => {
    expect(new Set(SECTION_IDS).size).toBe(TERMS_SECTIONS.length);
    for (const section of TERMS_SECTIONS) {
      expect(section.eyebrow.length).toBeGreaterThan(0);
      expect(section.title.length).toBeGreaterThan(0);
      expect(section.paragraphs.length).toBeGreaterThan(0);
      for (const paragraph of section.paragraphs) {
        expect(paragraph.length).toBeGreaterThan(40);
      }
    }
  });
});

describe('terms: stored data inventory', () => {
  const inventory = sectionById('stored-data');

  it('names every registered-account table the concept lists', () => {
    const labels = (inventory.factRows ?? []).map((row) => row.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'profiles',
        'linked_coc_accounts',
        'user_saved_entities',
        'player_progression_snapshots',
      ]),
    );
  });

  it('fills every inventory row with a label and a detail', () => {
    for (const row of inventory.factRows ?? []) {
      expect(row.label.length).toBeGreaterThan(0);
      expect(row.detail.length).toBeGreaterThan(20);
    }
  });

  it('states the consent record in the profiles row', () => {
    const profilesRow = (inventory.factRows ?? []).find(
      (row) => row.label === 'profiles',
    );
    expect(profilesRow?.detail).toContain('terms_accepted_at');
    expect(profilesRow?.detail).toContain('terms_version');
  });

  it('states the 1:1 binding constraint on the linked accounts row', () => {
    const linkedRow = (inventory.factRows ?? []).find(
      (row) => row.label === 'linked_coc_accounts',
    );
    expect(linkedRow?.detail).toContain('one village per account');
  });
});

describe('terms: in-game API token guarantee', () => {
  const tokenSection = sectionById('verification-tokens');
  const joined = [tokenSection.title, ...tokenSection.paragraphs].join(' ');

  it('states the token is used once and never stored', () => {
    expect(joined).toContain('never stored');
    expect(joined).toContain('never written to the database');
    expect(joined.toLowerCase()).toContain('verifytoken');
  });

  it('teaches where the in-game token lives', () => {
    expect(joined).toContain('Settings');
    expect(joined).toContain('API Token');
  });
});

describe('terms: cache lifecycle under the 500 MB budget', () => {
  const cacheSection = sectionById('cache-lifecycle');

  it('states the free-tier ceiling and the automatic eviction', () => {
    const joined = cacheSection.paragraphs.join(' ');
    expect(joined).toContain('500 MB');
    expect(joined).toContain('eviction is automatic');
  });

  it('keeps account data out of the shared cache story', () => {
    const joined = cacheSection.paragraphs.join(' ');
    expect(joined).toContain('never enter the CDN or the shared cache');
  });
});

describe('terms: deletion rights and the fan content policy', () => {
  it('points the rights section at the settings screen', () => {
    const rights = sectionById('your-rights');
    const routes = (rights.routeLinks ?? []).map((link) => link.route);
    expect(routes).toEqual(expect.arrayContaining(['/settings', '/profile']));
    expect(rights.paragraphs.join(' ')).toContain('export');
    expect(rights.paragraphs.join(' ')).toContain('delete');
  });

  it('links the official Supercell policy from the fan content section', () => {
    const fanContent = sectionById('fan-content-policy');
    expect(fanContent.externalLink?.url).toBe(FAN_CONTENT_POLICY_URL);
    expect(FAN_CONTENT_POLICY_URL).toBe('https://supercell.com/fan-content-policy');
    expect(fanContent.paragraphs.join(' ')).toContain('not endorsed by Supercell');
  });
});

describe('terms: version constant', () => {
  it('follows the YYYY-MM-vN shape and matches the profiles default', () => {
    expect(CURRENT_TERMS_VERSION).toMatch(/^\d{4}-\d{2}-v\d+$/);
    expect(CURRENT_TERMS_VERSION).toBe('2026-11-v1');
  });
});

// The compact scalar progression snapshot builder (T-M5-6, FR-22, SR-25;
// docs/concept/10-database-and-isr-architecture.md section 5 table 2).
//
// One builder serves both writers so the numbers can never drift apart:
//   - server/bind-coc.ts seeds the initial row at binding time (T-M5-5), and
//   - server/progression-recorder.ts records the on-visit rows for bound tags.
// Both feed the same public.player_progression_snapshots table: a ~250-byte
// scalar summary (rushed %, category %s, TH, trophies, war stars, hero-level
// sum, donations) — never the raw 22 KB unit arrays, the storage decision the
// arch doc's table 2 makes (a ~90x size cut).
//
// The boundary note in 10 section 6.1 blesses exactly this sharing: server/
// may import the pure engines (computeRushed, playerToUnitEntries) so the
// recorded snapshot carries the same verdict the screens render, computed by
// the same code, never a parallel formula that drifts.

import { computeRushed, playerToUnitEntries } from '../src/engines/rushed';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

interface RawUnit {
  name: string;
  level: number;
  maxLevel: number | null;
  village: string;
}

function toRawUnits(raw: unknown): RawUnit[] {
  if (!Array.isArray(raw)) return [];
  const units: RawUnit[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.name !== 'string' || entry.name === '') continue;
    units.push({
      name: entry.name,
      level: numberOr(entry.level, 1),
      maxLevel:
        typeof entry.maxLevel === 'number' && Number.isFinite(entry.maxLevel)
          ? entry.maxLevel
          : null,
      village: typeof entry.village === 'string' ? entry.village : 'home',
    });
  }
  return units;
}

function sumHeroLevels(rawHeroes: unknown): number {
  if (!Array.isArray(rawHeroes)) return 0;
  let total = 0;
  for (const entry of rawHeroes) {
    if (!isRecord(entry)) continue;
    if (typeof entry.village === 'string' && entry.village !== 'home') continue;
    total += numberOr(entry.level, 0);
  }
  return total;
}

function roundPct(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function categoryPct(
  verdict: ReturnType<typeof computeRushed>,
  category: 'heroes' | 'troops' | 'spells' | 'petsSiege',
): number | null {
  const found = verdict.categories.find((c) => c.category === category);
  return found ? roundPct(found.percent) : null;
}

/** The snapshot payload's own keys, date fields excluded: the metric set the
 * "only when metrics change" rule compares (SR-25). */
export const SNAPSHOT_METRIC_KEYS = [
  'town_hall_level',
  'rushed_pct',
  'heroes_pct',
  'troops_pct',
  'spells_pct',
  'equipment_pct',
  'pets_siege_pct',
  'hero_levels_sum',
  'trophies',
  'war_stars',
  'donations',
] as const;

/**
 * Builds the compact scalar snapshot row for a player payload. Accepts both
 * the raw upstream player object and the projected cache body (the projector
 * keeps every field this reads: the unit arrays, TH, trophies, war stars,
 * and donations), so bind-time seeding and on-visit recording produce
 * byte-identical scalars for the same village state.
 */
export function buildSnapshotPayload(
  player: Record<string, unknown>,
  playerTag: string,
  now: Date,
): Record<string, unknown> {
  const townHallLevel = numberOr(player.townHallLevel, 0);
  const troops = toRawUnits(player.troops);
  const spells = toRawUnits(player.spells);
  const heroes = toRawUnits(player.heroes);
  const heroEquipment = toRawUnits(player.heroEquipment);

  const entries = playerToUnitEntries(troops, spells, heroes, heroEquipment, {
    kind: 'townHall',
    townHallLevel,
  });
  const verdict = computeRushed(entries);

  return {
    player_tag: playerTag,
    snapshot_date: now.toISOString().slice(0, 10),
    town_hall_level: townHallLevel,
    rushed_pct: roundPct(verdict.overallPercent) ?? 0,
    heroes_pct: categoryPct(verdict, 'heroes'),
    troops_pct: categoryPct(verdict, 'troops'),
    spells_pct: categoryPct(verdict, 'spells'),
    equipment_pct: null,
    pets_siege_pct: categoryPct(verdict, 'petsSiege'),
    hero_levels_sum: sumHeroLevels(player.heroes),
    trophies: numberOr(player.trophies, 0),
    war_stars: numberOr(player.warStars, 0),
    donations: numberOr(player.donations, 0),
  };
}

function numericEq(a: unknown, b: unknown): boolean {
  const na = typeof a === 'number' && Number.isFinite(a) ? a : null;
  const nb = typeof b === 'number' && Number.isFinite(b) ? b : null;
  if (na === null || nb === null) return na === nb;
  return Math.abs(na - nb) < 1e-9;
}

/**
 * Whether two snapshot-shaped records carry the same metric values (the
 * SNAPSHOT_METRIC_KEYS set; date fields excluded). Null reads equal only to
 * null: a category appearing (null -> number) or disappearing is a metric
 * change and records. Used by the recorder to skip writes for villages whose
 * scalars did not move since the last row.
 */
export function snapshotMetricsEqual(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean {
  for (const key of SNAPSHOT_METRIC_KEYS) {
    if (!numericEq(a[key], b[key])) return false;
  }
  return true;
}

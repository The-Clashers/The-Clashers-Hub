// Pure progression-delta calculator (T-M5-6, FR-22; docs/concept/
// 10-database-and-isr-architecture.md section 5 table 2 row 1).
//
// Given a bound village's scalar snapshots (public.player_progression_snapshots,
// at most one per day, the 90-row ring), computes the 30-day progression delta
// the /player/:tag banner and the /profile trend read: the rushed-deficit
// change and the hero-level gain between the latest snapshot and the baseline.
//
// The baseline is the newest snapshot at least `windowDays` old; a history
// shorter than the window uses the oldest snapshot instead, so a village
// bound three days ago still shows an honest 3-day delta rather than nothing.
//
// Pure TypeScript (STD-09): no React, no network, no clock — the reference
// "now" is injected, the dates are the snapshot rows' own. The table-driven
// tests live beside this file (STD-08).

/** The comparison window the feature is named after. */
export const PROGRESSION_WINDOW_DAYS = 30;

/** One scalar progression snapshot row, camelCase view of the table row. */
export interface ProgressionSnapshot {
  /** YYYY-MM-DD. */
  readonly snapshotDate: string;
  readonly townHallLevel: number;
  /** The Town Hall frame's overall rushed percent; null when the verdict
   * carried no units with a known maximum. */
  readonly rushedPct: number | null;
  readonly heroLevelsSum: number;
  readonly trophies: number;
  readonly warStars: number;
  readonly donations: number;
}

export interface ProgressionDelta {
  /** The baseline snapshot's date (YYYY-MM-DD). */
  readonly fromDate: string;
  /** The latest snapshot's date (YYYY-MM-DD). */
  readonly toDate: string;
  /** The real span in days between baseline and latest. */
  readonly spanDays: number;
  /** How many snapshots informed the delta (baseline and latest included). */
  readonly snapshotCount: number;
  readonly townHallDelta: number;
  /** Latest minus baseline; negative means the deficit improved. Null when
   * either snapshot carries a null rushed reading. */
  readonly rushedPctDelta: number | null;
  readonly heroLevelsDelta: number;
  readonly trophiesDelta: number;
  readonly warStarsDelta: number;
  readonly donationsDelta: number;
}

const DAY_MS = 86_400_000;

/** Parses a strict YYYY-MM-DD date to UTC epoch ms, or null. */
function dateToMs(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Narrows one raw row (snake or camel keys tolerated) to the snapshot view,
 * or null when the row carries no usable date. */
export function asProgressionSnapshot(raw: unknown): ProgressionSnapshot | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const d = raw as Record<string, unknown>;
  const snapshotDate =
    typeof d.snapshotDate === 'string'
      ? d.snapshotDate
      : typeof d.snapshot_date === 'string'
        ? d.snapshot_date
        : '';
  if (dateToMs(snapshotDate) === null) return null;
  const rushed =
    typeof d.rushedPct === 'number'
      ? d.rushedPct
      : typeof d.rushed_pct === 'number'
        ? d.rushed_pct
        : null;
  return {
    snapshotDate,
    townHallLevel: numberOr(d.townHallLevel ?? d.town_hall_level, 0),
    rushedPct: rushed,
    heroLevelsSum: numberOr(d.heroLevelsSum ?? d.hero_levels_sum, 0),
    trophies: numberOr(d.trophies, 0),
    warStars: numberOr(d.warStars ?? d.war_stars, 0),
    donations: numberOr(d.donations, 0),
  };
}

export interface ComputeProgressionDeltaOptions {
  /** The "today" the window is measured against; defaults to the epoch. */
  now?: Date;
  windowDays?: number;
}

/**
 * Computes the windowed progression delta over a bound tag's snapshots.
 * Returns null when fewer than two valid snapshots exist (the >= 2 gate the
 * acceptance criterion sets). Input order is irrelevant: rows are sorted by
 * date, and same-date duplicates keep the later array entry.
 */
export function computeProgressionDelta(
  snapshots: readonly ProgressionSnapshot[],
  options: ComputeProgressionDeltaOptions = {},
): ProgressionDelta | null {
  const windowDays = options.windowDays ?? PROGRESSION_WINDOW_DAYS;
  const nowMs = options.now ? options.now.getTime() : Date.now();

  // Validate + dedupe by date, keeping the later array entry for a repeated
  // date (the table's PK keeps dates unique; this is defensive only).
  const byDate = new Map<string, ProgressionSnapshot>();
  for (const entry of snapshots) {
    const snapshot = entry;
    if (dateToMs(snapshot.snapshotDate) === null) continue;
    byDate.set(snapshot.snapshotDate, snapshot);
  }
  if (byDate.size < 2) return null;

  const sorted = [...byDate.values()].sort((a, b) =>
    a.snapshotDate < b.snapshotDate ? -1 : a.snapshotDate > b.snapshotDate ? 1 : 0,
  );

  // A snapshot from the future clamps the latest to the real now: the window
  // is measured from the caller's clock, never a bad row.
  const latest = [...sorted].reverse().find((s) => dateToMs(s.snapshotDate)! <= nowMs) ?? sorted[0];
  const latestMs = dateToMs(latest.snapshotDate)!;
  const earliest = sorted[0];

  // The baseline: the newest snapshot at least windowDays before the latest;
  // fall back to the oldest snapshot when the history is shorter than the
  // window (an honest shorter span beats no delta at all).
  const cutoffMs = latestMs - windowDays * DAY_MS;
  let baseline = earliest;
  for (const s of sorted) {
    const sMs = dateToMs(s.snapshotDate)!;
    if (sMs <= cutoffMs && sMs <= latestMs) baseline = s;
  }

  const spanDays = Math.max(
    0,
    Math.round((latestMs - dateToMs(baseline.snapshotDate)!) / DAY_MS),
  );

  const rushedDelta =
    baseline.rushedPct === null || latest.rushedPct === null
      ? null
      : Math.round((latest.rushedPct - baseline.rushedPct) * 100) / 100;

  return {
    fromDate: baseline.snapshotDate,
    toDate: latest.snapshotDate,
    spanDays,
    snapshotCount: sorted.length,
    townHallDelta: latest.townHallLevel - baseline.townHallLevel,
    rushedPctDelta: rushedDelta,
    heroLevelsDelta: latest.heroLevelsSum - baseline.heroLevelsSum,
    trophiesDelta: latest.trophies - baseline.trophies,
    warStarsDelta: latest.warStars - baseline.warStars,
    donationsDelta: latest.donations - baseline.donations,
  };
}

// ---------- formatting ----------

function trimDecimal(value: number): string {
  // Two decimals, trailing zeros trimmed by the number's own string form.
  return String(Math.round(value * 100) / 100);
}

/** "+14" / "-3" / "0" — the signed integer the metric segments read. */
export function formatSignedInt(value: number): string {
  if (value === 0) return '0';
  return value > 0 ? `+${trimDecimal(value)}` : `-${trimDecimal(Math.abs(value))}`;
}

/** "2.4 pts" / "-2.4 pts" / "0 pts" — the signed percentage-point value. */
export function formatSignedPct(value: number): string {
  if (value === 0) return '0 pts';
  return `${trimDecimal(value)} pts`;
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** "Nov 8" — the short date the banner's range footer reads; the year stays
 * implicit (the banner sits beside the span's own day count). Invalid input
 * passes through unchanged. */
export function formatShortDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const month = MONTHS[Number(match[2]) - 1];
  const day = Number(match[3]);
  if (month === undefined || !Number.isInteger(day)) return iso;
  return `${month} ${day}`;
}

/**
 * The banner sentence (the arch doc section 7.1's copy):
 * "30-Day Delta: Rushed deficit improved by 2.4 pts · Hero levels +14",
 * with the real span when the history is shorter than the window, the
 * direction verb split (improved for a shrinking deficit, grew for a rising
 * one, unchanged at zero), and a Town Hall segment when the hall moved.
 * A null rushed reading skips that segment rather than guessing.
 */
export function formatProgressionSummary(delta: ProgressionDelta): string {
  const segments: string[] = [];
  const rushed = delta.rushedPctDelta;
  if (rushed !== null) {
    if (rushed < 0) {
      segments.push(`Rushed deficit improved by ${formatSignedPct(Math.abs(rushed))}`);
    } else if (rushed > 0) {
      segments.push(`Rushed deficit grew by ${formatSignedPct(rushed)}`);
    } else {
      segments.push('Rushed deficit unchanged');
    }
  }
  segments.push(`Hero levels ${formatSignedInt(delta.heroLevelsDelta)}`);
  if (delta.townHallDelta > 0) {
    segments.push(`Town Hall +${delta.townHallDelta}`);
  }
  return `${delta.spanDays}-Day Delta: ${segments.join(' · ')}`;
}

// Account audit preferences (T-M5-7, FR-24; docs/concept/
// 10-database-and-isr-architecture.md section 5 table 3 row 3). The
// profiles.preferences JSONB column holds the signed-in user's persisted
// audit preferences; this module owns the shape, the defaults, and the
// tolerant parse so a malformed or hand-edited row degrades to defaults
// instead of breaking /settings (STD-37's never-throw rule for storage
// reads).
//
// The shapes mirror the column's documented default:
//   {"donationRatio": 1.0, "defaultVillage": "home", "theme": "system"}
//
// Pure TypeScript with zero React or SDK imports (STD-09), the same split
// every lib helper keeps; the Supabase read/write adapter lives in
// src/api/preferences.ts.

import { DEFAULT_DONATION_TARGET, type DonationTarget } from './donation-balance';

/** The two village views a player payload groups into (the same markers
 * src/lib/village.ts labels). */
export type VillagePreference = 'home' | 'builderBase';

/** The theme preference the schema documents. The live theme provider
 * implements light and dark; 'system' stays a tolerated stored value so a
 * row written before this screen existed still parses. */
export type ThemePreference = 'light' | 'dark' | 'system';

export interface AccountPreferences {
  /** The Donation Balance target ratio (1.0 means 1:1), the value the
   * clan Needs Attention tab seeds from when the visitor is signed in. */
  donationRatio: DonationTarget;
  /** The village the player detail opens on (a stored preference; the
   * player screen renders grouped sections today). */
  defaultVillage: VillagePreference;
  /** The theme choice, saved beside the localStorage copy the theme
   * provider keeps. */
  theme: ThemePreference;
}

export const DEFAULT_ACCOUNT_PREFERENCES: AccountPreferences = {
  donationRatio: DEFAULT_DONATION_TARGET,
  defaultVillage: 'home',
  theme: 'system',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Parses the preferences JSONB value; anything malformed, missing, or
 * out of range falls back field by field to the documented defaults. */
export function parseAccountPreferences(raw: unknown): AccountPreferences {
  if (!isRecord(raw)) return { ...DEFAULT_ACCOUNT_PREFERENCES };

  const donationRatio =
    typeof raw.donationRatio === 'number' &&
    Number.isFinite(raw.donationRatio) &&
    raw.donationRatio >= 0 &&
    raw.donationRatio <= 999
      ? raw.donationRatio
      : DEFAULT_ACCOUNT_PREFERENCES.donationRatio;

  const defaultVillage: VillagePreference =
    raw.defaultVillage === 'builderBase' ? 'builderBase' : 'home';

  const theme: ThemePreference =
    raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system';

  return { donationRatio, defaultVillage, theme };
}

/** Builds the JSONB object the profiles row stores. */
export function accountPreferencesToJson(preferences: AccountPreferences): Record<string, unknown> {
  return {
    donationRatio: preferences.donationRatio,
    defaultVillage: preferences.defaultVillage,
    theme: preferences.theme,
  };
}

// ---------- the donation ratio pair helpers ----------
//
// The /settings control and the clan tab's ratio input both speak
// "given : received" in two whole-number boxes (the same vocabulary the
// donation engine's target takes). The stored preference is the float
// quotient; these two helpers round-trip the pair exactly for every
// value our own inputs can produce, and report null when they cannot
// (a hand-edited irrational float), so the boxes never display a pair
// the engine is not running with (session 24's no-lying rule).

export interface RatioPair {
  /** The given side, 0 to 999. */
  given: number;
  /** The received side, 1 to 999 (a ratio to zero is not a ratio). */
  received: number;
}

/** The exact "given : received" pair for a target ratio, or null when the
 * float is not a quotient of two box-representable whole numbers. The
 * smallest received side wins, so 0.5 reads as "1 : 2" and 1.5 as "3 : 2".
 * Zero is a real target ("0 : 1", the never-flag-anyone floor the clan
 * tab's boxes can express); negatives are not ratios at all. */
export function ratioPairForTarget(target: number): RatioPair | null {
  if (!Number.isFinite(target) || target < 0) return null;
  for (let received = 1; received <= 999; received += 1) {
    const given = target * received;
    if (Number.isInteger(given) && given <= 999) {
      return { given, received };
    }
  }
  return null;
}

/** The target ratio a box pair produces. Returns null for the invalid
 * sides (received must be at least 1, both whole numbers under 1000),
 * the same rule the clan tab's boxes keep. */
export function targetFromRatioPair(given: number, received: number): DonationTarget | null {
  if (!Number.isInteger(given) || !Number.isInteger(received)) return null;
  if (given < 0 || given > 999 || received < 1 || received > 999) return null;
  return given / received;
}

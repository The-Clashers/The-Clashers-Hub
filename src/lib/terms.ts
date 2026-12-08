// The Terms & Data Privacy notice version this build records on sign-up
// (AC-12, SR-23). The value mirrors the default in the profiles migration
// (supabase/migrations/20261202000001_m5_schema_and_retention.sql) so a row
// created by either path agrees on the consent version.
//
// Bump this constant when the /terms notice changes (T-M5-8 owns the page);
// every new sign-up records the version active at sign-up time, and existing
// profile rows keep the version they were created under.
export const CURRENT_TERMS_VERSION = '2026-11-v1';

// The /terms disclosure content (T-M5-8, FR-20, FR-24). The five sections are
// the five numbered disclosure points of the concept (10 section 7.2.4), in
// order: the Supercell Fan Content Policy stance, the exact stored-data
// inventory for registered accounts, the in-game token never-stored guarantee,
// the public-data cache lifecycle under the 500 MB budget, and the
// self-service data rights. The copy is plain language by design: a reader
// should learn what the product keeps and what it does not without opening a
// schema diagram. Keeping the copy here instead of inline in the screen makes
// the disclosure reviewable as data: the unit tests pin the five mandated
// sections and the facts they must state (the storage inventory, the
// token guarantee, the budget ceiling), so a copy edit that silently drops a
// disclosure point fails the suite instead of shipping.

/** One row of the stored-data inventory: the table name and what it holds. */
export interface TermsFactRow {
  label: string;
  detail: string;
}

/** An offsite reference rendered as a link under the section's paragraphs. */
export interface TermsExternalLink {
  label: string;
  url: string;
  hint: string;
}

/** An in-app destination rendered as a link button under the paragraphs. */
export interface TermsRouteLink {
  label: string;
  route: string;
  hint: string;
}

/** One disclosure section of the /terms screen. */
export interface TermsSection {
  id: string;
  eyebrow: string;
  title: string;
  paragraphs: string[];
  factRows?: TermsFactRow[];
  externalLink?: TermsExternalLink;
  routeLinks?: TermsRouteLink[];
}

export const FAN_CONTENT_POLICY_URL = 'https://supercell.com/fan-content-policy';

export const TERMS_SECTIONS: readonly TermsSection[] = [
  {
    id: 'fan-content-policy',
    eyebrow: 'Supercell fan content policy',
    title: 'Unofficial fan content, stated plainly',
    paragraphs: [
      'This material is unofficial and is not endorsed by Supercell. The Clashers Hub is a fan-made analytics tool for Clash of Clans, and Clash of Clans and its logos are trademarks of Supercell Oy. Nothing here is produced, sponsored, or approved by Supercell.',
      'The game data you see comes from the official Clash of Clans developer API, reached through the RoyaleAPI community proxy, and the game art and icons ship under Supercell\'s Fan Content Policy for non-commercial fan use. The tool will always stay free to use and will never sell or paywall Supercell\'s content or data.',
    ],
    externalLink: {
      label: 'supercell.com/fan-content-policy',
      url: FAN_CONTENT_POLICY_URL,
      hint: 'Opens the Supercell Fan Content Policy in a new tab.',
    },
  },
  {
    id: 'stored-data',
    eyebrow: 'Stored data inventory',
    title: 'What an account keeps, table by table',
    paragraphs: [
      'You can use every lookup, clan page, player audit, and comparison without an account. Signed-out visits store nothing about you on our side: recent searches and your theme choice live in your own browser\'s local storage and never leave it.',
      'Creating an account stores only what a feature needs to work across your devices, listed below with the honest size of each row. Aggregate platform counters (how many audits were run) are anonymous totals, not personal data.',
    ],
    factRows: [
      {
        label: 'profiles',
        detail:
          'Your display name, audit preferences, and the consent record itself: terms_accepted_at and terms_version. About 0.6 KB per row, deleted with the account.',
      },
      {
        label: 'linked_coc_accounts',
        detail:
          'The one Clash of Clans village bound to your account: player tag, name, Town Hall level, clan tag, and when it was verified. About 0.5 KB; strictly one village per account, unbindable any time.',
      },
      {
        label: 'user_saved_entities',
        detail:
          'Your cloud-synced bookmarks (max 25), saved compare pairs (max 10), and recent searches (max 10), with optional short notes. About 0.35 KB per row.',
      },
      {
        label: 'player_progression_snapshots',
        detail:
          'One compact scalar row per day your bound village\'s numbers changed: rushed %, category %s, Town Hall level, trophies, war stars, hero levels, donations. About 250 bytes, capped at the latest 90 per village.',
      },
      {
        label: 'entity_stats',
        detail:
          'Anonymous per-clan and per-player aggregate counters (how often an entity was audited or compared). Not tied to your account and readable by anyone.',
      },
    ],
  },
  {
    id: 'verification-tokens',
    eyebrow: 'In-game API tokens',
    title: 'Your API token is used once and never stored',
    paragraphs: [
      'Binding a village asks for the in-game API token from Clash of Clans (Settings, More Settings, API Token). Your token is sent to our server, forwarded once to Supercell\'s own verifytoken endpoint to prove you own the tag, and the answer (valid or not) is the only thing we keep.',
      'The token itself is discarded immediately: never written to the database, never cached, never logged. Supercell rotates in-game tokens, and you can regenerate yours at any time. If a binding ever needs to be re-proven, a fresh token is asked for again.',
    ],
  },
  {
    id: 'cache-lifecycle',
    eyebrow: 'Cache lifecycle',
    title: 'How public game data is cached',
    paragraphs: [
      'Every clan and player page you open reads live game data shared by all visitors. Responses are stripped of the fields this tool never renders (about 75% smaller) and cached twice: at the CDN edge and in a shared Supabase cache table, each route with its own freshness window, from one minute for search to a day for player profiles. War state is swept aggressively once it stops mattering.',
      'The cache lives under a hard 500 MB free-tier budget, and eviction is automatic: rows expire with their TTL, the cache is capped at 20,000 rows (search at 2,000), and a daily maintenance routine watches the total size against green, yellow, and red watermarks at 350 MB and 425 MB, shedding cached game data first so account data is never the thing that gets trimmed. The planned worst-case footprint is 303.5 MB.',
      'Cached rows only ever hold public game data and anonymous aggregate counters. Account routes (sign-in, binding, export) are private and never enter the CDN or the shared cache.',
    ],
  },
  {
    id: 'your-rights',
    eyebrow: 'Your rights',
    title: 'Export, clear, and delete, self-service',
    paragraphs: [
      'Signed-in users manage their own data with no email and no waiting period. From settings you can export everything your account owns as a JSON file, clear your cloud history (bookmarks, compare pairs, snapshots), or delete the account outright: deletion cascades immediately through profiles, the village binding, saved entities, and progression snapshots.',
      'Your profile records the terms version and the timestamp you accepted it, and you can review this notice any time. The village binding manager lives on your profile page, where you can also unbind your Clash of Clans account at any time.',
    ],
    routeLinks: [
      {
        label: 'Open settings',
        route: '/settings',
        hint: 'Opens the preferences and data controls screen.',
      },
      {
        label: 'Open profile',
        route: '/profile',
        hint: 'Opens your profile and village binding manager.',
      },
    ],
  },
];

# Code Map (Defense & Architecture Reference)

Quick-reference map of **The Clashers Hub** for the 3-person team. Use this during demos and code walkthroughs to jump directly from a screen feature to the exact module that powers it.

---

## 1. End-to-End Request Flow

```
Browser (React Native for Web + TanStack Query)
  -> src/api/*.ts (typed client fetchers + error contract)
  -> /api/* (Vercel serverless wrappers in api/)
  -> server/routes.ts (validation, TTL cache lookup, upstream fetch)
  -> server/upstream.ts (attaches COC_API_TOKEN, calls cocproxy.royaleapi.dev)
```

- **Key Isolation Boundary:** `COC_API_TOKEN` never leaves `server/`. Verified in CI and locally via `npm run scan:secrets`.
- **Analysis Boundary:** `server/` only proxies and caches raw JSON. All scoring, rushed math, and comparison deltas run in pure TypeScript under `src/engines/` and `src/lib/`.

---

## 2. User Flows to Files

| Flow / Route | Screen | Engines & Pure Helpers | Client API | Server Route |
|---|---|---|---|---|
| **Home** (`/`) | `src/screens/HomeScreen.tsx` | `src/lib/tag.ts`, `src/lib/recent-searches.ts` | - | - |
| **Clan Search** (`/clans`) | `src/screens/SearchScreen.tsx` (+ `.styles.ts`) | `src/lib/tag.ts`, `src/lib/war-frequency.ts`, `src/lib/busy-retry.ts` | `src/api/search.ts` | `api/search.ts` -> `server/routes.ts` |
| **Clan Detail, Roster, War & Log** (`/clan/:tag`) | `src/screens/ClanScreen.tsx` (+ `.styles.ts`) | `src/lib/donation-balance.ts`, `src/lib/roster-sort.ts`, `src/lib/war-standings.ts`, `src/lib/war-scouting.ts`, `src/lib/war-efficiency.ts`, `src/lib/war-impact.ts` | `src/api/clan.ts`, `src/api/war.ts`, `src/api/warlog.ts` | `api/clan/[tag].ts`, `api/clan/[tag]/war.ts`, `api/clan/[tag]/warlog.ts` -> `server/routes.ts` |
| **Player Profile & Rushed Audit** (`/player/:tag`) | `src/screens/PlayerScreen.tsx` (+ `.styles.ts`) | `src/engines/rushed.ts`, `src/lib/town-hall-caps.ts`, `src/lib/hero-progress.ts`, `src/lib/progression-grid.ts`, `src/lib/achievement-progress.ts`, `src/lib/unit-icons.ts` | `src/api/player.ts` | `api/player/[tag].ts` -> `server/routes.ts` |
| **Player Lookup** (`/players`) | `src/screens/PlayersScreen.tsx` | `src/lib/tag.ts`, `src/lib/recent-searches.ts` | - | - |
| **Compare Hub & Side-by-Side** (`/compare`, `/compare/players`, `/compare/clans`) | `src/screens/CompareScreen.tsx`, `PlayerCompareScreen.tsx`, `ClanCompareScreen.tsx` | `src/engines/compare.ts`, `src/engines/rushed.ts`, `src/lib/reference-stats.ts` | `src/api/player.ts`, `src/api/clan.ts` | `api/player/[tag].ts`, `api/clan/[tag].ts` -> `server/routes.ts` |

---

## 3. Three-Member Defense Ownership Split

Matches the ownership model in [08 - Roadmap](concept/08-roadmap.md):

1. **Member 1: Platform, API Proxy & Caching**
   - **Files:** `api/`, `server/routes.ts`, `server/upstream.ts`, `server/cache.ts`, `server/tags.ts`, `server/vercel-adapter.ts`, `scripts/scan-bundle-secrets.mjs`, `supabase/migrations/`
   - **Explains:** Why a serverless proxy is required (hiding `COC_API_TOKEN`, avoiding browser CORS), in-memory TTL caching, error contract (`busy` / `unreachable` / `not_found`), and the M5 Supabase schema/retention plan.
2. **Member 2: Scoring Engines, Reference Data & Design System**
   - **Files:** `src/engines/rushed.ts`, `src/engines/compare.ts`, `src/lib/*`, `src/theme/tokens.ts`, `src/theme/ThemeProvider.tsx`, `src/components/*`
   - **Explains:** How the rushed engine scores heroes/troops/spells/equipment/pets against Town Hall caps (with super-troop normalization and null `maxLevel` fallbacks), donation balance flags, and how light/dark themes share one token set.
3. **Member 3: Frontend Screens, Routing & Server State**
   - **Files:** `src/App.tsx`, `src/main.tsx`, `src/screens/*`, `src/api/*`
   - **Explains:** Route-level `React.lazy` code splitting, TanStack Query `staleTime` matching server TTLs, `busy-retry` handling, responsive flexbox layouts, and the 4-state UI matrix (loading, error, empty, success).

---

## 4. Verification Commands

Run these before any demo or PR:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run scan:secrets
```

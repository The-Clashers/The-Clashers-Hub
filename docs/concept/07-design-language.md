# 07 - Design Language

The shared visual system. Its job: make 10+ screens built by 3 people look
like one product, and make dense data feel calm. Decisions here are defaults,
not suggestions, a screen that deviates files a PR that changes *this* doc
too.

## 1. Feel

Clash of Clans is a game of gold and trophies, but a data tool should be
modern, compact, glass-like inspired, and calm: a cool slate / slate-black canvas
(light and dark themes) carrying two soft glow fields, panels of frosted
glass with crisp top-edge highlights (`panelHighlight`) that float over them and blur what passes behind, one refined amber-gold accent
used sparingly for the things that matter (numbers, verdicts, focus), and an `accentInk` token for legible contrast on gold surfaces.
Dense and compact: micro-labels whisper with subtle letter-spacing, values speak, and controls adapt their height to screen density.

The glass system turns flat surfaces into lit materials: the canvas carries
an amber-gold wash upper-left and a cool slate-blue wash lower-right drawn by the ambience layer,
and every panel is translucent with shared backdrop blur (blur: 20px, saturate: 1.8), lifted on
a two-step shadow scale with an illuminated top edge (`panelHighlight`). Translucency lives on the surfaces, never the
text: ink stays full strength, so the quiet comes from the materials, not
from washed-out type.

## 2. Tokens (the only allowed values)

Source of truth: `src/theme/tokens.ts`. A screen that needs a value not
listed here files a PR that changes this file and this section together. The
sample review surface at `/tokens` (T-M0-2) lists every token on one canvas so
the pairs and the rhythm are checkable at a glance.

### 2.1 Color (per theme)

Light canvas is cool slate (`#F3F5F9`) with near-black ink (`#0F172A`); dark canvas is deep slate-black (`#0A0D13`)
with crisp bright ink (`#F8FAFC`). One refined amber-gold accent (`#E5A50A` light, `#F2C14E` dark), used sparingly.
A dedicated `accentInk` token (`#855600` light, `#F2C14E` dark) guarantees that text on soft gold (`accentSoft`)
exceeds WCAG AA (5.6:1+), resolving the 2.83:1 contrast failure of prior raw-gold text.
Panels are translucent glass over the canvas's glow fields, and carry `panelHighlight` on their top edge.

| Group | Tokens |
|---|---|
| Surface | `canvas`, `canvasVeil` (translucent chrome for nav bar and overlays), `panel`, `panelRaised`, `panelBorder`, `panelBorderStrong`, `panelHighlight` (top edge glass highlight), `hairline`, `fillQuiet` (quiet fill for rail tracks, skeleton blocks, neutral chips) |
| Text | `textPrimary`, `textSecondary`, `textMuted`, `textOnAccent`, `textInverse` |
| Accent (gold) | `accent`, `accentHover`, `accentPressed`, `accentSoft`, `accentInk` (high-contrast text ink on gold/canvas), `focusRing` |
| Semantic | `success` / `successSoft`, `warning` / `warningSoft`, `danger` / `dangerSoft`, `info` / `infoSoft` |
| Chart series | `seriesGold`, `seriesBlue`, `seriesGreen`, `seriesRed`, `seriesMuted` (the four chart types plus a muted series, 07 §5) |
| Glass glow | `glowA` (amber-gold wash), `glowB` (cool slate-blue wash): ambient canvas fields |
| Elevation | `shadowColor`: the ink each theme's two shadow steps draw with |

Contrast verification (worst-case panel blend and bare canvas, NFR-06):

- Light: `textPrimary` on canvas at 13.8:1; `textMuted` on canvas at 4.6:1; `accentInk` on `accentSoft` at 5.6:1 (exceeding 4.5:1 AA floor).
- Dark: `textPrimary` on canvas at 16.2:1; `textMuted` on canvas at 6.8:1; `accentInk` on `accentSoft` at 6.2:1.

Both clear the 4.5:1 floor with margin.

### 2.2 Spacing

4px base. Touch targets compose from these.

| Step | px | | Step | px |
|---|---|---|---|---|
| 0 | 0 | | 7 | 32 |
| 1 | 4 | | 8 | 40 |
| 2 | 8 | | 9 | 48 |
| 3 | 12 | | 10 | 64 |
| 4 | 16 | | 11 | 80 |
| 5 | 20 | | 12 | 96 |
| 6 | 24 | | | |

### 2.3 Radius

Smooth modern curve:

| Step | Value | Used for |
|---|---|---|
| 0 | 0 | hairlines, dividers |
| 1 | 6px | chips, small controls, badges |
| 2 | 10px | panels, table containers, inputs |
| 3 | 14px | hero panels, raised modal cards |
| 4 | 20px | large surfaces, dialogs |
| pill | 9999 | pills, theme toggle, link buttons |

### 2.4 Typography

Primary sans typography is Inter Variable, bundled locally via `@fontsource-variable/inter` (same-origin, zero runtime CDN fetch, zero FOUT/blocking). Numbers use `tabular-nums` so columns of metrics align without decimal noise (07 §5).

| Token | Value |
|---|---|
| `fontFamily.sans` | `"Inter Variable", Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` |
| `fontFamily.mono` | `ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, Consolas, monospace` |

Font size (px): `xs` 11, `sm` 12, `body` 14, `md` 15, `lg` 17, `xl` 20, `2xl` 24, `3xl` 30.

Font weight: `regular` 400, `medium` 500, `semibold` 600, `bold` 700.

Line height: `tight` 1.2, `normal` 1.45, `relaxed` 1.6.

Letter spacing: `tight` -0.2px (headings), `normal` 0px (body), `micro` 0.6px (uppercase micro-labels).

### 2.5 Layout & Density

Controls adopt density-aware heights: 36px on desktop and tablet (`>= 768px`) for compact tracking-tool feel, and 44px on mobile (`< 768px`) for comfortable touch targets. The 44px `touchTargetMin` remains the accessibility floor.

| Token | Value | Why |
|---|---|---|
| `density` | `'compact' \| 'comfortable'` | compact (>= 768px), comfortable (< 768px) |
| `controlHeight` | 36 / 44 | density-aware interactive control height |
| `navHeightDesktop` | 44 | thin single-row fixed navigation bar |
| `navHeightStacked` | 84 | two-row mobile navigation bar |
| `contentMaxWidth` | 1280 | the centered content column (07 §3) |
| `sidePaddingDesktop` | 24 | spacing.6 |
| `sidePaddingTablet` | 20 | spacing.5 |
| `sidePaddingMobile` | 16 | spacing.4 |
| `sidePaddingSmall` | 12 | spacing.3 |
| `touchTargetMin` | 44 | the touch-target floor (07 §6) |
| `rosterCardBreakpoint` | 768 | table swaps to cards below this (NFR-05) |
| `playerTwoColumnBreakpoint` | 1024 | player detail goes two-up at this |
| `focusRingWidth` | 2 | the gold focus ring (07 §6) |
| `focusRingOffset` | 2 | ring offset so it clears the element edge |

Breakpoints are read through `useWindowDimensions` into the `breakpointFor`
helper; no CSS media queries scattered through components (07 §3).

### 2.6 Motion

| Token | Value |
|---|---|
| `fast` | 120ms |
| `normal` | 180ms |
| `slow` | 240ms |
| `ease` | `cubic-bezier(0.4, 0, 0.2, 1)` |
| `pulse` | 1200ms |

Data tools answer questions, they don't perform (07 §1): the scale is
intentionally narrow and a screen adding its own curve is a PR that gets sent
back. `pulse` is the one ambient motion in the product: the loading
skeletons' quiet opacity loop, an affordance that data is on its way, never
a performance. It is paused entirely under `prefers-reduced-motion`, where
the skeleton's layout carries the loading signal alone.

### 2.7 Z-index

| Token | Value |
|---|---|
| `base` | 0 |
| `raised` | 1 |
| `sticky` | 10 |
| `overlay` | 100 |
| `toast` | 1000 |

### 2.8 Theme control

Light or dark; the user can override the system preference and the choice
persists in `localStorage` under `tch.theme` (the same storage surface the
spec already blesses for saved tags, CON-06). `ThemeProvider` tracks
`prefers-color-scheme` only while the user has not pinned a choice, mirrors
the choice to `Appearance.setColorScheme` for RN components that read it, and
paints the document root so the body underneath matches the canvas on
overscroll.

### 2.9 Glass and elevation

The glass system the rework shipped: how strongly a surface blurs, and the
two steps it can sit at. Both live in `src/theme/tokens.ts` beside the
colors they tint.

| Token | Value | Used for |
|---|---|---|
| `glass.blur` | 20 | the one backdrop blur radius every glass surface shares |
| `glass.saturate` | 1.8 | the saturation bump that keeps the glow fields lit through the blur |
| `shadows.resting` | opacity 0.06 / radius 10 / offset 2 | the everyday panel and the state surfaces |
| `shadows.lifted` | opacity 0.12 / radius 24 / offset 8 | raised panels, the nav bar, floating chrome |

Where the treatment applies:

- **The big surfaces blur:** the base styles' `panel`, `panelRaised`, and
  `statePanel` carry the translucent color, the shared blur (one cast
  helper, `glassSurfaceFilter`, the theme's single web-only-style cast), and
  their shadow step. The nav bar and the Dropdown's portaled listbox take
  the same filter over `canvasVeil` / `panelRaised`, because content passes
  under them.
- **Small controls do not blur:** pills, chips, inputs, and tiles paint
  with the translucent token colors but skip the filter. Backdrop blur is
  the expensive property in the system; spending it per-panel (roughly ten
  per screen) reads as glass, spending it per-control reads as lag.
- **Nested fills use `fillQuiet`:** anything that paints ON a panel (rail
  tracks, skeleton blocks, neutral chips) uses the quiet fill, because the
  old panel-tone fills would vanish into their now-translucent host.
- **The glow fields are drawn once:** `GlassAmbience` (the kit component)
  renders the two radial gradients in one fixed, pointer-transparent SVG
  behind every screen. Radial gradients are the one thing Views cannot
draw, which is why the ambience layer uses react-native-svg, the chart
  library the stack already blesses.

## 3. Layout

- Centered content column, max width 1280, side padding from the spacing scale.
- Route-level code splitting (T-M4-2): every screen loads through
  `React.lazy` with one Suspense seat between the nav bar and the footer,
  so Vite emits one chunk per route plus shared dependency chunks. The
  shell (ambience, nav bar, footer, theme, providers) stays eager and the
  fallback is one quiet loading line in the content column — a route
  chunk pending is code arrival, not data, so it gets no skeleton. A
  deep link to `/clan/:tag` ships its chunk and the shared shell, not
  the other screens' code; the landing `/` skips the RN-web
  scrollables chunk the detail screens need.
- **Global nav bar:** a thin fixed row at the top like a tracker site (the
  owner's layout): the brand, the lookup box (its icon-and-label dropdown picks
  player or clan, accompanied by a search glyph), the page links with dedicated
  SVG glyphs (Home, Players, Clans, Compare, Contributors), and
  the theme toggle. The brand is the prototype's shield logo — the
  gold-rimmed shield with its filled field and star, drawn on
  react-native-svg from theme tokens so it follows the accent — beside the
  two-line lockup (name over the "clan and player analytics, live and
  login-free" tagline; the tagline drops off the stacked tiers). The page
  links carry matching icons beside their labels (`home`, `user`, `shield`,
  `compare`, `code`). One row at
  48 px from 1024 px up; below that a two-row
  90 px stack (brand + links + toggle, then the lookup full width) so the
  lookup never squeezes. Fixed, not sticky: a sticky bar is constrained to
  its containing block, which is exactly viewport-height here. The bar is
  the compact exception the tab strip already records (07 section 6): the
  row heights are compact by the owner's call, while every pressable keeps
  the 44 px floor, keyboard focus, and the gold ring. The glass pass made
  it frosted: the canvas veil plus the shared backdrop blur over the
  scrolling page, on the resting shadow.
- **Home landing screen:** `/` stacks the hero search box (the lookup
  picker's hero variant with the recent searches strip under it), then
  the Platform Pulse strip (T-M5-3): a panel of five label-above-value
  counters (Profiles Audited, Clans Analyzed, Comparisons Run, Verified
  Villages, Cache Hit %) from the live stats query; a green live dot and
  `live` tag when the counters are real, the muted `sample data` tag
  with the sample constants otherwise (AC-11's honest fallback), and
  the quick link cards under it. The Analysis Engines showcase keeps its
  three sample cards, each gaining one live community note when the stats
  are available (the community's average rushed % and sample, the
  average clan donation health and sample, and the trending matchup
  pairing the most-audited player against the most-audited clan);
  offline the cards read exactly as they always have. A Trending Audited
  strip follows the showcase: the most-audited clans and players as
  quick-jump chips (name, audit count) that open the entity's detail
  screen; the whole section stays hidden offline.
- **Clans search screen pre-search panel:** before any search is
  submitted, `/clans` renders the live community's most-audited clans as
  quick-jump chips (T-M5-3, `TrendingStrip` in clans-only mode) above
  the standard "search for a clan" prompt, so the idle state still
  offers somewhere real to go; offline the panel disappears and the
  prompt alone carries the moment. A tapped chip records the lookup in
  recent searches and opens the clan's detail screen.
- **Compare landing screen:** `/compare` provides a head-to-head comparison
  hub with an active mode toggle (`Compare Players` or `Compare Clans`). Each
  mode offers two dedicated input boxes (Entity A and Entity B) with tag
  normalization and helper hints, both modes sharing the identical box chrome;
  the launch action is the compact `Compare` pill seated between the two
  boxes where a VS badge used to sit, level with the input line from tablet
  up and on its own centered row below it. One press runs the mode's submit
  (tags navigate to `/compare/players` or `/compare/clans`; a clan name opens
  the picker) — the card carries no second launch button. Under the inputs
  sits the saved-matchup row (T-M5-6): the `BookmarkToggle` star saves the
  pair to the watchlist once both sides hold tags, with a teaching hint that
  names the not-yet-savable state (a name still needs the picker first).
- **Player comparison view:** `/compare/players?a=TAG&b=TAG` (two bare tags
  in the query string, the shareable form; a missing or malformed side is
  the designed "two player tags are needed" empty, never an error). The
  two identity cards face off with the VS badge between them, two-up from
  tablet and stacked below (the standings' own family): league tier crest
  in the 24 px slot falling back to the classic league object, name, tag
  with the clan name, a three-cell context row (Town Hall, XP level,
  league), and the whole card is the link to the player's full profile.
  Under the face-off, the metric rows group into panels (Account, Rushed
  analysis, Heroes, War record, Key achievements): A's value | the label
  with the delta under it | B's value, the values mirroring around the
  center at every width the content column keeps. The leading value
  speaks in success ink, the trailing in danger, a tie keeps primary, an
  incomparable row stays quiet with the dash; the delta is the leader's
  unsigned margin in the leader's own green. The no-winner note rides
  under the subtitle so the absence of an overall banner reads as the
  decision it is (05 section 4).
- **Clan comparison view:** `/compare/clans?a=TAG&b=TAG` (the player
  compare's own shareable form, designed empty, error panels, and VS
  face-off family). The identity cards carry the clan badge in the 24 px
  slot, name, tag with the location, a three-cell context row (Members,
  Average TH, War log public/private), and the whole card links to the
  clan's full page. The rows group into Roster stats and War record:
  Members renders as a fact (both values primary, the unsigned gap in
  quiet ink, no side colors — roster size is not a verdict), and the War
  record panel carries the sample-size note naming each side's log window
  so the private-log dash reads as the designed state it is. A war log
  that fails to load swaps the note for its own retry panel with the
  answered side's rates kept on screen.
- **Clan picker popup:** the compare landing's clan mode opens a dialog
  over the page (portaled to the body at the overlay z-index, the
  Dropdown's own mechanics) whenever a side needs a name resolved: the
  Compare press with a name in a box opens the picker seeded with it
  (the input boxes carry no inline affordance, so both modes keep the
  same box chrome). One page of the search listing's own rows (badge,
  name, tag, level, members, location), three-character floor taught
  inline, Escape and outside-press close with focus returned to the
  opener; picking fills the side's input with the clan's #TAG, and the
  flow hands the picker to the other side when it still holds a name.
- **Clan detail card:** three stacked bands (the owner's better-layout call
  over the two-column wireframe). The identity row (badge 48, name,
  tag/level/location line), the description at full width clamped to two
  lines, a hairline divider, then a uniform stat grid: label-above-value
  cells, four per row from tablet up and two below, carrying the vitals
  (members, points, war wins, win streak), the war facts (frequency plus
  the log's public/private status), and the join requirements. Under the
  identity line sits the clan `BookmarkToggle` row (T-M5-6): the star
  right-aligned on its own quiet row so it reads as the identity band's
  trailing action without squeezing the name column. Breadcrumbs
  (`Home › Clans › <clan name>`) sit above the card with a full spacing
  step of clearance (the owner's spacing note) instead of a screen header,
  and carry the back path the removed back-to-search button used to.
- **Roster table ↔ cards:** ≥ 768px a real sortable table; below, one card per
  member with the same columns stacked and a "Sort by" dropdown plus direction
  toggle riding above the list, because FR-04's six sorts carry no width
  qualifier. Same data, same sort rules (`lib/roster-sort.ts`), two
  presentations. The roster renders in page flow in both presentations: the
  browser scrollbar owns the scrolling, no inner scroll window boxing the
  list to the viewport (a clan caps at 50 members). A leading # column
  carries the member's position in the current order (the owner's call),
  the same shape the needs-attention table opens with; the rank (tier icon
  plus the number parsed from the tier name) sits in its own narrow column
  beside the name, the way the game shows it. The name column flexes from
  a modest basis while the six label/metric columns grow a small share
  each, so wide viewports spread the slack across the row instead of
  pouring it all into the name column (the owner's width note).
- **Needs Attention tab ↔ cards:** the worst-first donation view renders its
  own table (number, rank, name, role, donated, received, ratio, attacks
  left) with the same 768 px switch to cards. The table carries the roster's
  column width rule verbatim (the owner's consistency note): the # and rank
  columns fixed at the roster's values, the name column flexing from the
  same modest basis, the metric columns growing the same small share, and
  the plain number cell the roster's # column renders, so the two tables
  read as one family. No sort controls: the row order is the engine's
  judgment. Attacks left reads the current-war endpoint and dashes when
  there is no war to count. When the live stats carry at least one audited
  clan, the community donation benchmark line (T-M5-3, info ink) sits under
  the controls row: the community's average donation health across the
  audited sample read against this clan's own health share, above or below
  the average named; hidden offline.
- **War (current) tab:** the current-war view (T-M3-1) stacks three bands
  under the tab bar. The state banner: a tone dot and headline reading the
  war's state (preparation day, battle day, war ended, or no war), with
  the team size and the war clock in the support line and the ended state
  reading the verdict; the dot is info blue on preparation, the one gold
  accent while battle day is live, and success / danger / muted on an
  ended win / loss / tie from the viewed clan's side. The standings row:
  one card per side (badge, name, the tag / level line, then the three
  numbers the game itself scores a war by: stars with the gold star glyph,
  destruction, attacks used over the total allowance), two-up from tablet
  and stacked below; the leading side wears a gold `Leading` chip during
  battle day and the winner a green `Winner` chip once ended, both resolved
  through the game's own stars-then-destruction rule in
  `lib/war-standings.ts` so the view agrees with the game's result screen.
  The rosters: `Clan` first, `Opponent` under its own quiet badge heading,
  each a per-member table (#, name, TH, attacks used over the allowance,
  stars, stars per attack, average destruction, best-attack quality),
  ordered by the impact engine (`lib/war-impact.ts`, T-M3-7): participants
  first by stars, then quality, then average destruction, zero-attack
  members after them in map order while the position column keeps the war
  map's own numbers. A quiet caption above each table names the quality
  baseline, the side's participant-average best attack, and the quality
  column reads its colors against it: at or above the baseline in success
  ink, below it in danger ink, the semantic pair the compare rows keep.
  Stars per attack is a rate, not a volume; the same 768 px switch to
  cards the attention table keeps; rows tap through to player detail,
  and a member with zero attacks shows the dash everywhere,
  never a zero destruction average (SR-19's rule, applied to the impact
  view too). During
  preparation day, the third band switches to the scouting view (T-M3-6):
  own and opponent rosters side by side by war-map position with Town
  Hall levels, a summary mismatch count, and warning-soft row
  highlighting whenever the own member's Town Hall is lower than the
  opponent's.
- **Log tab (war log):** the war log view (T-M3-2) stacks two bands under
  the tab bar. The efficiency summary: a panel titled "War efficiency"
  with the sample size labeled beside it ("Last 50 wars", the loaded
  page's real count so nobody over-reads a short window), then the
  engine's three metrics — win rate, stars per attack, average
  destruction — plus the record line ("22W · 24L · 4T", an ongoing war
  named for what it is) as the uniform label-above-value cells the clan
  card's stat grid established; a rate the loaded wars cannot answer
  renders the quiet dash, never a zero. The log itself: one row per war,
  newest first, RESULT | OPPONENT | STARS | DESTRUCTION | ATTACKS | SIZE
  | ENDED, the result chip carrying the verdict's color (win success,
  loss danger, ongoing info blue, tie the quiet non-verdict fill), the
  score cells reading both sides with the viewed clan's figure in primary
  ink and the opponent's muted, ours first the way the game's own result
  screen orders it; the same 768 px switch to cards the member tables
  keep, the score stacked as StatChips. Clan War League seasons ride the
  same page — the API reports their stars, destruction, and attacks as
  season totals with no verdict and a degenerate opponent — so the parse
  tags them by the league's one-attack-per-member signature, the chip
  reads a quiet `League`, the row shows the season's own totals without
  opponent figures or an allowance, and the summary sets them apart from
  every rate ("excluding 6 leagues" in the caption). A private log is
  the designed notice, never an error state (AC-05): titled, explained,
  pointing at the current war as the next action, the stat grid's own
  public/private cell having said so before the tab opened.
- **Player detail:** two columns from 1024 px up (identity + analysis),
  stacked below — the layout the prototype rework tried to replace and the
  owner put back, with the prototype's two actions kept on the card. The
  identity column holds the FR-06 header: the name, the tag with the clan
  name beside it, a hairline, then the stat grid (Town Hall, league with
  the tier icon in the 24 px slot falling back to the classic league
  object, XP level, clan role), two cells per row inside the column and
  four when the card runs full width, then a second hairline and the
  actions block: the compare button (primary gold pill with the compare
  glyph) beside the `BookmarkToggle` star (T-M5-6, the pair wrapping under
  the stat grid on narrow viewports). Breadcrumbs `Home › Players › <name>` sit above with the clan
  card's clearance. The manual refresh control (the ghost pill with the
  refresh glyph and the last-refresh text riding in the cached pill — the
  owner's placement call: freshness lives on the card whose data it
  describes; the clan screen keeps its footer row until its own pass)
  lives in its own controls card at the foot of the identity column, and
  that card also carries the reference frame toggle (the owner's ask,
  11-19, seated there by the same-day follow-up): the toggle's row — a
  micro label (`MAX LEVELS`) beside two segmented pills in the
  achievements filter chrome (`Max`, gold-washed when active, naming the
  game's newest caps, and `TH<n>` naming the player's own hall) — rides
  above a hairline and the refresh control, deciding which maximum every
  level pair and verdict on the screen names (`lib/reference-frame.ts`).
  The toggle is screen-level state, not a card-local control, because the
  reading it changes lives in both columns: the verdict cards'
  percentages and deficit pairs, the hero card's pairs, MAX chips, and
  total-levels ceiling, and the progression grid's tile pairs, MAX
  badges, and category maxed counts all follow it. The default is the
  player's own hall (`TH<n>`, the maxed-for-my-Town-Hall reading; the
  follow-up's call) with `Max` as the option; view-local state, not a
  URL param, and the compare screens stay on the global frame on purpose
  (two players face off against one yardstick).
  The left column holds the identity card and the two verdict cards: the
  rushed analysis card and the upgrade-next list, with the owner's
  `ProgressionDeltaBanner` (T-M5-6) between the rushed card and the
  upgrade-next list — the 30-day delta over the bound village's recorded
  snapshots, rendered only for the bound owner with two or more rows. The rushed analysis card
  (T-M2-2's card half) centers the `Gauge` dial (the overall deficit
  percentage as a gold arc on a semicircle, the number in its throat, a
  caption under it that names the active frame: "DEFICIT VS MAX" in
  the latest frame, "DEFICIT VS TH<n> CEILING" in the Town Hall frame),
  the band chip under the dial, the reading's own scale note (units
  measured, the frame's own maxed phrase, the band scale), and, when the
  live stats carry at least five audited profiles at the player's exact
  hall, the Town Hall peer benchmark line under the scale note (T-M5-3,
  info ink: "Better than N% of audited TH<n> profiles", the share of
  same-hall audited peers whose recorded Town Hall frame rushed % is
  worse; hidden offline or below the sample floor), the
  per-category `CategoryBars` (each bar colored by the band that
  category's own percentage falls into), and the skipped-units
  footnote when the engine counts any (SR-14). The upgrade-next list
  renders the engine's top deficits worst-first: rank circle, name,
  level/maximum pair, and the gap as a warning chip (all three naming the
  active frame's maximum); a maxed account gets
  the designed "nothing to catch up" reading (AC-04), never a fabricated
  todo list.
  The right column stacks the three ledger cards: heroes, the progression
  grid, and achievements last. The hero card (T-M2-4) renders the prototype's hero cards: one compact
  card per hero in measured rows of at least 240 px — the bundled unit
  icon (`UnitIcon`, 32 px slot, the typed map in `lib/icon-map.ts`
  resolving every hero the API names, placeholder.svg for content the map
  has not met), the name with a gold MAX chip when maxed, the "level X of
  Y" sub-line, the equipment the API nests on the hero entry as quiet
  rows under the name line (small 20 px icon, name + pair), and the
  `LevelRail` right-aligned in a fixed 96 px column with the pair under
  it. Rows group by village through the shared rule the achievements
  card established (`lib/village.ts`, first-appearance order), and the
  header count reads "N of M total levels · K maxed". A maxed hero mutes
  its text to the ledger treatment (the MAX chip and the icon keep their
  strength: the chip is the verdict, the picture is identity); a hero
  with a null maxLevel renders its level alone with no rail, and the card
  footnotes the count instead of inventing a maximum.
  The progression grid (T-M2-5) renders the prototype's tile wall for all
  non-hero units (heroes live on their own card above and are excluded here):
  compact tiles in measured rows of at least 76 px — the bundled icon
  centered on top, the name in two quiet lines under it, the level/max
  pair at the bottom, and a gold MAX badge breaking the tile's top-right
  corner when the unit is maxed (the maxed tile's border goes gold too).
  Village and category headers dock above their blocks, with Home Village
  ordered `Troops`, `Spells`, `Equipments`, `Pets`, `Siege` and Builder
  Base carrying `Troops`; each category header carries its "N units · M
  maxed" count line.
  The achievements card (T-M2-3) sits last in the column and pairs a
  filter pill bar (`All`, `In Progress`, `Completed` with counts) with a
  measured multi-column grid of compact achievement tiles (at least 220 px
  wide, the same `onLayout` measurement pattern `HeroGrid` uses) so ~54
  achievements scan as a compact ledger grid instead of a towering
  single-column list. Each tile places the achievement name and star trio
  (`Glyph` stars, gold for earned tiers, quiet for the open ones) on the
  top line, the `ProgressRail` (`showStars={false}`) beside the tabular
  value/target counter on the meter line, and a single-line requirement
  note on in-progress tiles. Stars are the API's count, never derived
  from the fill: the payload proves they are independent (2 stars at 25%
  of the target, 1 star past it). A completed tile (all three stars in)
  mutes to the ledger treatment — secondary name, no requirement line —
  so completed items stay two lines tall while in-progress items draw the
  eye. Tiles group by village under quiet uppercase headers (the payload
  interleaves home, builder base, and clan capital rows) and key on
  village-name-index because the live payload carries duplicate names
  (one locked "Keep Your Account Safe!" beside the completed one).
- Breakpoints come from `useWindowDimensions` into a shared `breakpoints`
  helper, no CSS media queries scattered through components; RN paradigm is
  JS-driven layout.
- Paginated search results render in page flow too (the owner's call,
  retired from virtualization): 30 clans per page land in the document's
  own scroll, and a sentinel under the last card loads the next page when
  it nears the viewport, the same scroll model the roster uses. The
  progression grid's ~100 unit tiles stay virtualized as the normal case:
  the tiles are chunked into grid lines of the measured column count, and
  the FlatList owns a bounded scroll window (60% of the viewport height,
  360 px floor, sized from `useWindowDimensions`) — the T-M4-2
  verification found the window had no bound, so the list grew to its
  content, the page scrolled instead of the list, and every tile mounted;
  the bound plus honest windowing parameters (8 grid lines to render,
  8 per batch, 5 viewport window) is what makes the virtualization real.
  Both page-flow lists rely on `scrollbar-gutter: stable` on the document
  root so the scrollbar's appearance never reflows the page (the owner's
  stable-window note).
- The two lookup panels share one shape (the owner's consistency note):
  the /players tag box and the /clans search panel both render the micro
  label above the input, the input with its action button, then one muted
  helper line under the row (the tag box teaching where the tag lives, the
  clan bar teaching the leading-# rule), so the site's two entry controls
  read as one family.

## 4. Component inventory (shared kit)

| Component | Purpose |
|---|---|
| `NavBar` | the thin fixed row every page renders: the shield brand lockup, `LookupSearch`, the page links (Home with its home glyph), the account control beside the theme toggle, plus the in-flow spacer that reserves its height; frosted glass since the rework (canvas veil + shared blur) |
| `AccountControl` | the NavBar's account control beside the theme toggle (FR-20, SR-23): a "Sign in" link to `/auth` when signed out, the display name (truncated) linking to `/profile` plus a "Sign out" button when signed in, and nothing while the session loads or Supabase is not configured |
| `ProfileScreen` | the member profile surface on `/profile` (T-M5-7, FR-24): the account overview card with the binding-status chip, the 1:1 CoC binding manager (the three-step in-game token strip and tag + token form while unbound, or the bound village card with Audit Village / Open Clan / Unbind & Change Village and its inline two-step confirm), the snapshot history table (newest first, the delta summary line above it, a designed empty note under two rows), and the watchlist tabs (Bookmarks / Compare pairs over the shared sync engine, each row with an Open or Re-run pill and a quiet Remove). Unavailable, loading, and unauthenticated prompt states all designed (06 section 3) |
| `SettingsScreen` | the account preferences and data-rights surface on `/settings` (T-M5-7, FR-24, AC-14): the audit preferences panel (the two-box given : received donation ratio whose pair derives exactly from the stored float, the Home Village / Builder Base and Light / Dark segmented tabs — the theme control drives the live provider and saves with the row), the community-stats opt-in checkbox (saving immediately, reverting on failure), and the data-rights controls (Export My Data as a JSON download, Clear Cloud History with its two-step confirm that also empties the local mirror, and the danger-styled Delete Account & Purge All Data whose two-step confirm signs the visitor out and routes home). The `/terms` backlink the disclosure's rights section points at lives in this panel |
| `VerifiedOwnerBadge` | compact shield pill on `/player/:tag` and bound village cards indicating verified 1:1 Clash of Clans account ownership (T-M5-5, FR-21) |
| `BookmarkToggle` | the star toggle on `/player/:tag`, `/clan/:tag`, and `/compare` (T-M5-6, FR-22): the filled star glyph in a quiet ghost pill while unsaved, the accent-soft gold pill once saved, a checked accessibility state, and the cloud cap error surfacing as a quiet warning line under the pill |
| `ProgressionDeltaBanner` | the owner's 30-day delta banner under the rushed analysis card on `/player/:tag` (T-M5-6, FR-22): the pure calculator's summary sentence ("30-Day Delta: Rushed deficit improved by 2.4 pts · Hero levels +14") over a muted range footer; renders only for the bound owner with two or more snapshots |
| `BoundVillageShortcut` | signed-in shortcut card on `/` ("My Bound Village" with Audit My Village and Open My Clan actions) and quick-fill pill on `/`, `/players`, and `/compare` ("Use My Bound Village" / "Use My Bound Clan") |
| `Footer` | the global site footer: brand lockup, explore navigation, account navigation (Profile, Settings, Terms & Data Privacy — the `/terms` disclosure and the `/profile` / `/settings` destinations, T-M5-8), external resources, Supercell Fan Content Policy disclaimer, and MIT license notice; pinned to the page bottom through the app shell — `#root` (index.html) is a min-height flex column and every screen's root grows inside it, so the footer lands on the viewport's bottom edge on short pages and rides below the content on long ones |
| `GlassAmbience` | the canvas's two glow fields: one fixed, pointer-transparent SVG behind every screen, the radial gradients Views cannot draw |
| `LookupSearch` + `LookupModePicker` | the one search box (nav-thin and hero-sized): the mode picker is the small icon dropdown that says player or clan; player mode is tag-only, clan mode takes a name or `#tag` |
| `Breadcrumbs` | the location line detail screens render instead of a header: `Home › Clans › <name>`, WAI-ARIA breadcrumb pattern |
| `SearchBar` + `FilterRow` | clans page query controls; the search bar takes a clan name or a `#tag` (names under three characters taught inline), and the filters sit behind one `Filters` disclosure whose toggle carries the applied count: a wrapping grid of `Dropdown`s (clan size, war frequency, location, clan label, clan type, chat language, league required) plus two number boxes (min clan level; Town Hall required, capped at the reference max), two cells per row on a phone and four from tablet up (the cell basis follows the shared breakpoint helper) |
| `Dropdown` | select-style control built on RN primitives: button trigger, portaled `listbox`, keyboard-complete (arrows, Enter, Escape, Home/End); the open list sizes its height to its options and only scrolls when it genuinely overflows |
| `TagInput` | the player tag box: /player/:tag routing, through the one tag module ([03 §2](./03-features-list.md)) |
| `RecentSearchesStrip` | compact chip strip for recent player and clan lookups persisted in localStorage (`F-13`, `FR-15`), with remove and clear controls |
| `PlatformPulse` | the Home platform counters strip (T-M5-3): five label-above-value cells from the live stats query, the `live` / `sample data` state tag, and the green live dot |
| `TrendingStrip` | the trending entities strip (T-M5-3): quick-jump chips (name, audit count) for the most-audited clans and players, clans-only mode for the `/clans` pre-search panel; chips open the entity's detail screen |
| `PillButton` | the one pill button: search, retry, and footer-link actions all render it; primary gold, secondary raised panel, ghost (transparent with the strong border, the prototype's quiet action), optional leading `Glyph` (compare, refresh), link role with the trailing arrow for footer-style links, compact (tighter padding and gap, control-height floor kept) for inline seating (the compare landing's middle button) |
| `ClanCard` | search result row: badge, level, members, location, and the family-friendly tag on the title row (a property, not a stat, so no chip) |
| `ClanSearchPopup` | the compare landing's clan picker dialog: portaled to the body over the canvas veil at the overlay z-index, the search input with the three-character floor taught inline, one page of the search listing's own pickable rows, the loading/error/empty states the state matrix keeps, Escape and outside-press close with focus returned to the opener |
| `StatChip` | label + value pair used on headers and cards |
| `RatioFlag` | donation-balance chip: shows the member's `ratio : 1` (one decimal), good/warn/dash states |
| `LeagueRank` | the rank cell the roster and attention tables share: tier icon plus the rank number parsed from the tier name, dash when unranked |
| `RosterTable` / `RosterCard` | the clan roster, table & card presentations |
| `AttentionTable` / `AttentionCard` | the Needs Attention tab's worst-first view, table & card presentations |
| `WarBanner` | the current-war view's state banner: tone dot, headline, and support line reading the war's state (preparation, battle day, ended with the verdict, or no war), the team size, and the war clock |
| `WarStandings` | both clans' standings cards: badge, name, level, stars, destruction, attacks used; the `Leading` / `Winner` verdict chip resolved through `lib/war-standings.ts` (stars, then destruction), two-up from tablet and stacked below |
| `WarMemberTable` / `WarMemberCard` | the war rosters' per-member impact view, table & card presentations: map position, name, TH, attacks used over the allowance, stars, stars per attack, average destruction, best-attack quality colored against the side's participant average (the dash for zero-attack members, never a zero average; participants ordered first by impact, idle members after in map order) |
| `WarScouting` | the preparation-day scouting view: own and opponent rosters side by side by war-map position with Town Hall levels, mismatch delta badge, and warning-soft row highlight when the own Town Hall is lower than the opponent's |
| `ResultChip` | the war log's result pill: `Win` success, `Loss` danger, `Ongoing` info blue, `Tie` and `League` the quiet non-verdict fill (the RatioFlag dash treatment, since neither is anyone's verdict) |
| `WarlogSummary` | the war log's efficiency band: "War efficiency" title with the sample size labeled ("Last N wars · excluding K leagues"), the engine's win rate / stars per attack / average destruction plus the record line as label-above-value cells, the dash for rates the loaded wars cannot answer |
| `WarlogTable` / `WarlogCard` | the war log's entry view, table & card presentations: one row per war newest first (result chip, opponent badge and name, both sides' stars and destruction ours-first, attacks over the allowance, team size, end date), league seasons showing their own totals without opponent figures, the 768 px switch the member tables keep |
| `CompareMetricRows` | both comparisons' metric panels: one row per metric (A's value, the label with the delta, B's value, mirrored around the center), the leading value in success ink and the trailing in danger, an incomparable row quiet with the dash, a fact row both-primary with the quiet gap (the clan compare's Members), the delta the leader's unsigned margin in the leader's green, grouped under panel headers (the player's five groups, the clan's Roster stats and War record), with the group's optional quiet note under its rows (the clan war record's sample-size line) |
| `Glyph` | the UI glyph set (the prototype's own paths on react-native-svg): compare, refresh, home, star, user, shield, search, and code — the marks buttons, nav links, mode pickers, and ratings draw |
| `ProgressRail` | achievement value/target bar; the star row beside the track by default, or track-only (`showStars={false}`) when the row renders its star trio in the headline the prototype's layout draws |
| `LevelRail` | the hero panel's level-versus-maximum bar: the fill without star markers, the same 6 px track and gold fill `ProgressRail` draws |
| `CategoryBars` | rushed per-category horizontal bars: label, quiet track, band-colored fill, tabular percentage |
| `Gauge` | overall rushed % dial (the flagship number): a semicircular SVG arc that fills gold with the deficit, built on react-native-svg |
| `ProgressionGrid` | player progression tile wall: measured rows of 76 px-plus tiles, each with `UnitIcon`, the two-line name, the level pair, and the gold MAX corner badge; village and category headers with their count lines; virtualized through the FlatList's bounded scroll window (60% of the viewport with a 360 px floor, 8 grid lines initially and per batch, 5 viewport window) so the ~100-tile wall mounts a subset and fills while scrolling |
| `UnitIcon` | bundled game-icon lookup behind `lib/icon-map.ts` with the placeholder fallback, fixed 32 px slot (20 px small variant on quiet rows like the hero panel's equipment); shipped on the hero panel, reused by the `ProgressionGrid` tiles |
| `RefreshControl` | manual refresh with cooldown, the ghost pill with the refresh glyph, and the cached pill carrying the last-refresh text ("Fetched just now" / "Cached, Ns ago"); renders in the player card's actions block on the player screen and the footer row on the clan screen |
| `WarResultChip` | win/loss/tie pill |
| `CompareRow` | metric row with both values + delta arrow |
| `Legend` | the ONE chart legend pattern, all charts use it, no exceptions |
| `SkeletonCard` | card-shaped loading skeleton, layout-matched to `ClanCard` |
| `SkeletonBlock` | the skeleton atom every shape composes: one hairline block on the shared pulse (`useSkeletonPulse`, the `pulse` motion token, paused under reduced motion) |
| `EmptyState` | the idle and empty states of the state matrix ([06 §3](./06-data-flow-and-caching.md)): title, body, optional next action |
| `ErrorState` | the error state of the matrix: tone dot, title, body, next action, `role=alert` |

## 5. Charts

- Built on **react-native-svg**: bar (donation balance), line (war trend),
  dual-line (compare trend), radar (P2 compare garnish). Four types, maximum.
- The `Gauge` dial is not a series chart: it is a single-value instrument
  (one number, one arc), so the Legend rule and the four-type cap do not
  apply to it. Its reading is labeled in place (the caption under the
  number), which is the legend a one-value dial owes.
- One `Legend` component for every series chart, swatch + label + optional
  footnote, laid out in a row. A chart adding its own legend is a PR that
  gets sent back.
- Numerics: tabular figures, no decimals unless the metric is inherently
  fractional (stars per attack → 1 decimal max).
- No chart junk: no gradients, no 3D, no animations on data changes: data
  tools answer questions, they don't perform. (The glow fields behind the
  glass are ambient light on the canvas, not chart decoration; they sit
  under the panels, never inside a plot.)

## 6. Accessibility

- Full keyboard path: search → results → roster rows (as links) → player
  detail, all reachable and visible via a 2px gold focus ring.
- RN accessibility props map to ARIA on web: `accessibilityRole` on every
  interactive element; the roster table uses row/cell/grid roles; charts carry
  text alternatives (the legend already lists the series, numbers too).
- Contrast ≥ 4.5:1 checked against the token pairs during M0 review; muted
  text on panels is the pair most likely to fail, so it's verified first.
- Touch targets ≥ 44px on the card presentation (phone web is a real target).
  Two recorded exceptions, both the owner's call to shave chrome height: the
  clan detail tab strip runs compact (padding-driven, ~34 px buttons); the
  nav bar's own rows run thin (48 px desktop / 90 px stacked). Both stay
  keyboard-focusable with the visible gold ring, and every pressable inside
  them keeps the 44 px floor.

## 7. Imagery

Four icon sources, one rule each.

- **API icons:** clan badges and league-tier icons come from the game API's own
  `iconUrls` (public CDN). They are rendered with RN `Image` (an `<img>` on
  web) in fixed layout slots (badge 48, league icon 24) so slow CDN loads
  never reflow the layout.
- **Unit icons:** troops, spells, heroes, pets, siege machines, and hero
  equipment are **bundled locally** from the Supercell Fankit under the
  copy-locally policy ([icons README](../../src/assets/game-icons/README.md)):
  fixed 32 px slot, resolved through the typed icon map,
  `placeholder.svg` when a unit has no bundled icon, never a hotlink to a
  third-party CDN, never a wrong icon standing in for a missing one.
- **UI glyphs:** the small stroke marks the chrome carries (compare on the
  player card's button, refresh on the refresh control, home on the Home
  link, the filled star on the achievement ratings) are the owner's
  prototype's own paths, drawn by the `Glyph` component on react-native-svg
  and colored from theme tokens — one set, one owner, no ad-hoc inline
  SVGs in components.
- **The brand mark, favicon, and Open Graph image:** the shield — gold-rimmed,
  filled field, on-accent star — is the site's logo (the nav bar's lockup draws
  it on react-native-svg from the accent tokens) and its favicon set
  (`public/favicon.svg`, `public/favicon-32x32.png`, and
  `public/apple-touch-icon.png` wired in `index.html` alongside theme-matched
  `theme-color` meta tags). The mark follows the theme's accent in the chrome;
  the favicon keeps the fixed gold on deep slate so it reads crisply on both
  light and dark browser tabs. Shareable links carry static Open Graph and
  Twitter Card meta tags pointing to `public/og-image.png` (1200x630 PNG on the
  dark canvas with the brand shield), while `src/lib/page-meta.ts` keeps
  `document.title` and meta tags synced per route and loaded entity.

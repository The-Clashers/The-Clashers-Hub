import { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTheme, createBaseStyles, breakpointFor } from '../theme';
import { createStyles } from './PlayerScreen.styles';
import Breadcrumbs from '../components/Breadcrumbs';
import CategoryBars from '../components/CategoryBars';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import Gauge from '../components/Gauge';
import Glyph from '../components/Glyph';
import LevelRail from '../components/LevelRail';
import PillButton from '../components/PillButton';
import ProgressRail from '../components/ProgressRail';
import ProgressionGrid from '../components/ProgressionGrid';
import RefreshControl from '../components/RefreshControl';
import SkeletonBlock, { useSkeletonPulse } from '../components/SkeletonBlock';
import UnitIcon from '../components/UnitIcon';
import VerifiedOwnerBadge from '../components/VerifiedOwnerBadge';
import BookmarkToggle from '../components/BookmarkToggle';
import ProgressionDeltaBanner from '../components/ProgressionDeltaBanner';
import { fetchPlayerVerifiedStatus } from '../api/account';
import { fetchProgressionSnapshots } from '../api/progression';
import { useAuth } from '../auth';
import { fetchPlayer, PlayerFetchError, type PlayerResponse } from '../api/player';
import { useWatchlist } from '../lib/use-watchlist';
import { bookmarkTargetKey } from '../lib/watchlist';
import { computeProgressionDelta } from '../lib/progression-delta';
import { busyRetryDelayMs, shouldRetryBusy } from '../lib/busy-retry';
import {
  ACHIEVEMENT_FILTER_LABELS,
  achievementProgress,
  filterAchievements,
  formatProgressPair,
  groupAchievementsByVillage,
  type AchievementFilter,
} from '../lib/achievement-progress';
import { heroProgress, formatLevelPair } from '../lib/hero-progress';
import { clanRoleLabel } from '../lib/clan-role';
import { canonicalTagFromRoute } from '../lib/tag';
import { groupByVillage } from '../lib/village';
import { recordRecentSearch } from '../lib/recent-searches';
import { playerToProgressionTiles } from '../lib/progression-grid';
import { usePageMeta } from '../lib/page-meta';
import { usePlatformStats } from '../lib/use-platform-stats';
import { benchmarkForTownHall, thPeerPercentile } from '../lib/th-peer-benchmark';
import {
  referenceFrameInput,
  resolveFrameMax,
  type ReferenceFrame,
  type ReferenceFrameInput,
} from '../lib/reference-frame';
import {
  bandFor,
  computeRushed,
  playerToUnitEntries,
  RUSHED_BAND_LABELS,
  RUSHED_CATEGORY_LABELS,
  type RushedBand,
  type RushedVerdict,
} from '../engines/rushed';

// The player detail shell (T-M2-1, FR-06, FR-14). The roster's tap-through
// and the tag boxes both land here (golden paths A and B), on the shareable
// /player/:tag URL the route map documents. The shell owns the fetch and its
// states and lays out the page the design language fixes: two columns from
// 1024 px up (identity + analysis), stacked below it — the layout the
// prototype rework tried to replace and the owner put back, with the
// prototype's two actions kept on the card.
//
// The identity card carries the FR-06 header: the name, the tag with the
// clan name beside it, then the stat cells (Town Hall, league, XP level,
// clan role). The league cell reads the ranked-ladder tier (leagueTier, the
// same field the roster's rank column reads) with its icon in the 24 px
// slot, falling back to the classic league object when the payload carries
// no tier, so the site's two league displays never disagree about which
// ladder they show. The role label comes from lib/clan-role.ts, the one
// table the roster reads, so "admin" says Elder here too. Under the stat
// grid the card's actions block holds the two buttons the owner took from
// the prototype: the gold compare pill with the compare glyph, and the
// manual refresh control (the ghost pill with the refresh glyph and the
// last-refresh text riding in the cached pill) — freshness belongs to the
// card whose data it describes, beside the compare action.
//
// The two-column desktop layout places the identity card and the two
// verdict cards (rushed analysis and upgrade next) in the left column,
// while the right column holds the three ledger cards: heroes, the
// progression grid, and achievements last. On mobile they stack in the
// same logical order.
//
// Breadcrumbs locate the page the way the clan detail's do (07 section 3):
// Home > Players > <player name>, the tag from the URL until the name is in
// hand so the trail is layout-stable through the loading state. The route
// param carries the bare tag (shareable URLs carry no #, see lib/tag.ts),
// canonicalized back through the tag module so the fetch, the cache key,
// and the on-screen tag all agree on #TAG.

// The client staleTime mirrors the tier's 300 s player TTL (04 section 5) so
// the two cache layers decay together, the same pairing every route keeps.
const PLAYER_STALE_TIME_MS = 300_000;

// Line widths chosen to read as a name and a tag line; the stat cells mirror
// the uniform grid they stand in for.
const SKELETON_NAME_WIDTH = 200;
const SKELETON_META_WIDTH = 170;

// The header stat cells the skeleton draws, matching the grid's count.
const SKELETON_STAT_CELLS = 4;

export default function PlayerScreen() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const params = useParams();
  const navigate = useNavigate();

  const tag = canonicalTagFromRoute(params.tag ?? '');

  const query = useQuery({
    queryKey: ['player', tag] as const,
    queryFn: () => fetchPlayer(tag),
    staleTime: PLAYER_STALE_TIME_MS,
    retry: (failureCount, error) => {
      // A 404 is permanent for a tag the user navigated to (the player left
      // the game or the URL is stale); retrying burns no upstream calls
      // thanks to the 30 s negative cache, but it cannot fix anything, so
      // we stop. A 400 is our URL being wrong; retrying the same request
      // cannot fix it. The busy outcome auto-retries with backoff (06
      // section 3): the tier already retried the throttle itself, so the
      // client paces itself through lib/busy-retry and the screen keeps
      // its skeleton with a "one moment" note instead of flipping to an
      // error screen. Everything else gets the single default retry.
      if (error instanceof PlayerFetchError) {
        if (error.result.kind === 'not_found' || error.result.kind === 'bad_request') {
          return false;
        }
        if (error.result.kind === 'busy') {
          return shouldRetryBusy(failureCount);
        }
      }
      return failureCount < 1;
    },
    retryDelay: (failureCount, error) => {
      if (error instanceof PlayerFetchError && error.result.kind === 'busy') {
        return busyRetryDelayMs(error.result.retryAfter, failureCount);
      }
      // Only the single default retry ever waits on this: the library's
      // own first backoff.
      return 1_000;
    },
  });

  // True while the first load is auto-retrying a busy answer: the skeleton
  // stays up and its caption switches to the "one moment" note (06
  // section 3), so a throttled demo reads as a slow fetch, not an error.
  const busyRetrying =
    query.isPending &&
    query.failureReason instanceof PlayerFetchError &&
    query.failureReason.result.kind === 'busy';

  usePageMeta(
    query.isSuccess
      ? {
          title: `${query.data.name} (TH${query.data.townHallLevel})`,
          description: `Town Hall ${query.data.townHallLevel} Clash of Clans player profile (${query.data.tag}): rushed analysis, hero levels, progression grid, and achievements.`,
        }
      : {
          title: tag ? `Player ${tag}` : 'Player',
          description:
            'Live Clash of Clans player profile, rushed analysis, hero levels, and progression grid.',
        },
  );

  // The breadcrumb's current crumb: the player name once it is in hand, the
  // tag from the URL until then (and on error), which keeps the trail
  // layout-stable through the loading state.
  const currentCrumb = query.data?.name ?? tag;

  return (
    <View style={base.appRoot}>
      <View style={base.screen}>
        <View style={[base.contentColumn, styles.column]}>
          <View style={styles.breadcrumbWrap}>
            <Breadcrumbs
              crumbs={[
                { label: 'Home', route: '/' },
                { label: 'Players', route: '/players' },
                { label: currentCrumb },
              ]}
            />
          </View>

          {query.isPending ? (
            <PlayerLoading busyRetrying={busyRetrying} />
          ) : query.isError ? (
            <View style={[base.panelRaised, styles.detailPanel]}>
              <PlayerError
                error={query.error as PlayerFetchError | Error}
                onRetry={() => void query.refetch()}
                onLookup={() => navigate('/players')}
                isRetrying={query.isFetching}
                tag={tag}
              />
            </View>
          ) : (
            <PlayerSuccess
              player={query.data}
              onRefresh={() => void query.refetch()}
              isRefreshing={query.isFetching}
            />
          )}
        </View>
      </View>
    </View>
  );
}

// ---------- success: identity card + analysis sections ----------

interface PlayerSuccessProps {
  player: PlayerResponse;
  /** Re-issues the same GET: handed to the card's refresh control. */
  onRefresh: () => void;
  /** True while that re-issued request is in flight. */
  isRefreshing: boolean;
}

function PlayerSuccess({ player, onRefresh, isRefreshing }: PlayerSuccessProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigate = useNavigate();
  const { linkedAccount } = useAuth();

  // The watchlist bookmark (T-M5-6, FR-22): a star toggle on the identity
  // card, saving through useWatchlist (localStorage when signed out,
  // user_saved_entities when signed in). The cloud cap error surfaces as a
  // quiet line under the pill; the local save stands either way.
  const watchlist = useWatchlist();
  const bookmarkKey = bookmarkTargetKey(player.tag);
  const bookmarkSaved = watchlist.ready && watchlist.isSaved('player_bookmark', bookmarkKey);
  const [bookmarkError, setBookmarkError] = useState<string | null>(null);
  const handleToggleBookmark = () => {
    setBookmarkError(null);
    void watchlist
      .toggleBookmark({ kind: 'player_bookmark', tag: player.tag, label: player.name })
      .then((outcome) => {
        if (outcome.saved && outcome.cloudError) {
          setBookmarkError(outcome.cloudError);
        }
      });
  };

  // The 30-day progression delta banner (T-M5-6, FR-22): the owner's own
  // bound village only — RLS scopes the snapshot read to the bound owner,
  // so no other visitor's view of /player/:tag carries it. Two or more
  // snapshots gate the delta inside the calculator.
  const isBoundOwner = linkedAccount?.playerTag === player.tag;
  const progressionQuery = useQuery({
    queryKey: ['progression', player.tag] as const,
    queryFn: () => fetchProgressionSnapshots(player.tag),
    staleTime: PLAYER_STALE_TIME_MS,
    retry: false,
    enabled: isBoundOwner,
  });
  const progressionDelta = useMemo(
    () => (progressionQuery.data ? computeProgressionDelta(progressionQuery.data) : null),
    [progressionQuery.data],
  );

  const verifiedQuery = useQuery({
    queryKey: ['player-verified', player.tag] as const,
    queryFn: () => fetchPlayerVerifiedStatus(player.tag),
    staleTime: PLAYER_STALE_TIME_MS,
  });
  const isVerifiedOwner =
    linkedAccount?.playerTag === player.tag || verifiedQuery.data === true;

  // The reference frame (the owner's ask, 11-19): which maximum every
  // level pair and verdict on this screen names. "townHall" (the default,
  // the owner's same-day follow-up) judges against the cap tables at the
  // player's own halls, the maxed-for-my-Town-Hall reading a player lands
  // on; "latest" (the Max pill) judges against the game's newest max
  // levels, the reading the screen carried before the frame existed.
  // View-local state, not a URL param: it is a lens on the data, not a
  // shareable fact about the player (the compare screens keep the global
  // frame on purpose: two players face off against one yardstick).
  const [frame, setFrame] = useState<ReferenceFrame>('townHall');
  const frameInput = useMemo(
    () => referenceFrameInput(frame, player.townHallLevel, player.builderHallLevel),
    [frame, player.townHallLevel, player.builderHallLevel],
  );

  useEffect(() => {
    if (player.tag) {
      recordRecentSearch({ kind: 'player', query: player.tag, label: player.name });
    }
  }, [player.tag, player.name]);

  // The two-column rule (07 section 3): identity + analysis from 1024 px up,
  // stacked below it. Read through useWindowDimensions into the breakpoints
  // helper, never CSS media queries.
  const { width } = useWindowDimensions();
  const twoColumns = breakpointFor(width) === 'desktop';

  // The rushed verdict (the flagship engine, T-M2-2): computed here once
  // from the same single response the shell fetched, then handed to the
  // analysis cards as data. Pure engine call, no second fetch (SR-14). The
  // frame rides along so the verdict names the maximum the toggle chose.
  const verdict = useMemo(
    () => computeRushed(playerToUnitEntries(
      player.troops,
      player.spells,
      player.heroes,
      player.heroEquipment,
      frame === 'townHall'
        ? { kind: 'townHall', townHallLevel: player.townHallLevel }
        : { kind: 'latest' },
    )),
    [
      player.troops,
      player.spells,
      player.heroes,
      player.heroEquipment,
      frame,
      player.townHallLevel,
    ],
  );

  // The Town Hall peer benchmark (T-M5-3, AC-11): the TH-frame verdict
  // is computed independently of the toggle because the community's
  // recorded numbers are TH-frame by construction (the recorder reads the
  // same frame), so the chip compares like against like whichever lens the
  // visitor has chosen. Hidden while offline or below the sample floor.
  const { stats: platformStats } = usePlatformStats();
  const townHallVerdict = useMemo(
    () => computeRushed(playerToUnitEntries(
      player.troops,
      player.spells,
      player.heroes,
      player.heroEquipment,
      { kind: 'townHall', townHallLevel: player.townHallLevel },
    )),
    [player.troops, player.spells, player.heroes, player.heroEquipment, player.townHallLevel],
  );
  const peerBenchmark = useMemo(() => {
    if (platformStats?.available !== true) return null;
    const benchmark = benchmarkForTownHall(platformStats.benchmarksByTh, player.townHallLevel);
    if (benchmark === null) return null;
    const percentile = thPeerPercentile(benchmark, townHallVerdict.overallPercent);
    if (percentile === null) return null;
    return { percentile, sampleCount: benchmark.sampleCount };
  }, [platformStats, player.townHallLevel, townHallVerdict]);

  // The header reads the ranked-ladder tier (the same field the roster's
  // rank column reads) and falls back to the classic league object when
  // the payload carries no tier, so the player header and the roster never
  // disagree about which ladder they show.
  const league = player.leagueTier ?? player.league;
  const leagueIconUri = league?.iconUrls?.small;

  // The FR-06 header cells. The values speak (tabular figures), the labels
  // whisper, the same rhythm the clan detail card's stat grid keeps. The
  // large crest lives next to the player name in the identity header;
  // a clanless player renders the quiet dash in the clan role cell, and
  // a player with no league at all renders Unranked as text.
  const stats: ReadonlyArray<HeaderStat> = [
    { label: 'Town Hall', value: String(player.townHallLevel) },
    { label: 'League', value: league?.name ?? 'Unranked' },
    { label: 'XP level', value: String(player.expLevel) },
    { label: 'Clan role', value: player.role ? clanRoleLabel(player.role) : '\u2014' },
  ];

  // The identity card: crest and name, 2x2 stat grid, and full-width compare CTA.
  const identityCard = (
    <View
      style={[base.panelRaised, styles.identityCard]}
      accessibilityLabel={`${player.name} player detail`}
    >
      <View style={styles.identityIdentity}>
        {leagueIconUri ? (
          <Image
            source={{ uri: leagueIconUri }}
            style={styles.headerLeagueCrest}
            accessibilityLabel={`${league?.name ?? 'League'} crest`}
          />
        ) : (
          <View style={[styles.headerLeagueCrest, styles.headerLeagueCrestEmpty]} />
        )}
        <View style={styles.identityText}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <Text style={styles.playerName} numberOfLines={1}>
              {player.name}
            </Text>
            {isVerifiedOwner ? <VerifiedOwnerBadge /> : null}
          </View>
          <View style={styles.identityMeta}>
            <Text style={styles.tagLine}>{player.tag}</Text>
            {player.clan ? (
              <>
                <Text style={styles.metaDot} aria-hidden>
                  |
                </Text>
                <Text style={styles.clanLine} numberOfLines={1}>
                  {player.clan.name}
                </Text>
              </>
            ) : null}
          </View>
        </View>
      </View>

      <View style={styles.statGrid}>
        {stats.map((stat) => (
          <View key={stat.label} style={[styles.statCell, styles.statCellHalf]}>
            <Text style={styles.statLabel}>{stat.label}</Text>
            <Text style={styles.statValue} numberOfLines={1}>
              {stat.value}
            </Text>
          </View>
        ))}
      </View>

      {/* The card's actions block (07 section 3): the gold compare pill
          beside the watchlist star toggle (T-M5-6), the pair wrapping under
          the stat grid on narrow viewports. */}
      <View style={styles.identityActions}>
        <View style={styles.identityCompareSlot}>
          <PillButton
            label="Compare this player"
            icon="compare"
            onPress={() =>
              navigate(
                `/compare?mode=players&a=${encodeURIComponent(player.tag.replace(/^#/, ''))}`,
              )
            }
            hint="Opens the compare screen with this player pre-selected."
            stretch
          />
        </View>
        <BookmarkToggle
          saved={bookmarkSaved}
          onPress={handleToggleBookmark}
          error={bookmarkError}
          label="Save to Watchlist"
          accessibilityLabel={`Save ${player.name} to watchlist`}
        />
      </View>
    </View>
  );

  const rushedCard = (
    <RushedAnalysisCard
      verdict={verdict}
      frame={frame}
      townHallLevel={player.townHallLevel}
      peerBenchmark={peerBenchmark}
    />
  );
  // The owner's progression banner seats directly under the rushed
  // analysis it summarizes over time; null for every other visitor.
  const progressionBanner = progressionDelta ? (
    <ProgressionDeltaBanner delta={progressionDelta} />
  ) : null;
  const upgradeNextCard = (
    <UpgradeNextCard verdict={verdict} frame={frame} townHallLevel={player.townHallLevel} />
  );
  // The controls card (the owner's same-day follow-up): the frame toggle
  // and the manual refresh share one panel, the reading's lens and the
  // reading's freshness in the same place, at the foot of the identity
  // column.
  const refreshCard = (
    <View style={[base.panelRaised, styles.refreshCard]}>
      <ReferenceFrameToggle
        frame={frame}
        townHallLevel={player.townHallLevel}
        onSelect={setFrame}
      />
      <View style={styles.refreshDivider} aria-hidden />
      <RefreshControl
        onRefresh={onRefresh}
        ageSeconds={player.age}
        isRefreshing={isRefreshing}
        layout="stacked"
      />
    </View>
  );
  const heroCard = (
    <HeroCard
      heroes={player.heroes}
      frameInput={frameInput}
      townHallLevel={player.townHallLevel}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    />
  );
  const progressionCard = (
    <ProgressionCard
      player={player}
      frame={frame}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    />
  );
  const achievementsCard = (
    <AchievementsCard
      achievements={player.achievements}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    />
  );

  return (
    <View style={styles.successRoot}>
      {twoColumns ? (
        <View style={styles.columns}>
          <View style={styles.identityColumn}>
            {identityCard}
            {rushedCard}
            {progressionBanner}
            {upgradeNextCard}
            {refreshCard}
          </View>
          <View style={styles.analysisColumn}>
            {heroCard}
            {progressionCard}
            {achievementsCard}
          </View>
        </View>
      ) : (
        <View style={styles.stackedColumn}>
          {identityCard}
          <View style={styles.sectionStack}>
            {rushedCard}
            {progressionBanner}
            {upgradeNextCard}
            {refreshCard}
            {heroCard}
            {progressionCard}
            {achievementsCard}
          </View>
        </View>
      )}
    </View>
  );
}

// ---------- the reference frame toggle (the owner's ask, 11-19) ----------

interface ReferenceFrameToggleProps {
  /** The active frame; drives the selected pill. */
  frame: ReferenceFrame;
  /** The player's own Town Hall, the townHall pill's label. */
  townHallLevel: number;
  /** Fires with the picked frame. */
  onSelect: (frame: ReferenceFrame) => void;
}

// The one control that decides which maximum every reading on the screen
// names. It rides in the refresh card above the refresh control itself
// (the owner's same-day follow-up: the two screen-level controls read as
// one panel), and it stays screen-level state rather than a card-local
// control because the reading it changes lives in the left column's
// verdict cards and the right column's ledgers alike; seating it inside
// any one card would read as that card's own. The chrome is the
// achievements filter pills' (quiet pill, gold-washed when selected), the
// established segmented vocabulary, with a micro label naming what the
// pills choose between: the max levels each pair is read against.
function ReferenceFrameToggle({ frame, townHallLevel, onSelect }: ReferenceFrameToggleProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  // The townHall pill names the player's own hall ("TH14"); a malformed
  // payload without a hall level falls back to the plain phrase rather
  // than a nonsensical "TH0".
  const townHallLabel = townHallLevel >= 1 ? `TH${townHallLevel}` : 'My TH';

  const options: ReadonlyArray<{
    value: ReferenceFrame;
    label: string;
    accessibilityLabel: string;
  }> = [
    {
      value: 'latest',
      label: 'Max',
      accessibilityLabel: 'Max levels, the newest Town Hall caps',
    },
    {
      value: 'townHall',
      label: townHallLabel,
      accessibilityLabel:
        townHallLevel >= 1
          ? `Town Hall ${townHallLevel} max levels, this player's own hall caps`
          : "This player's own Town Hall caps",
    },
  ];

  return (
    <View
      style={styles.frameRow}
      accessibilityRole="toolbar"
      accessibilityLabel="Maximum levels reference"
    >
      <Text style={styles.frameLabel}>Max levels</Text>
      {options.map((option) => {
        const active = frame === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.accessibilityLabel}
            onPress={() => onSelect(option.value)}
            style={({ pressed }) => [
              styles.framePill,
              active && styles.framePillActive,
              pressed && !active && styles.framePillPressed,
            ]}
          >
            <Text style={active ? styles.framePillTextActive : styles.framePillText}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One header stat cell: a label, a value, and (the league cell only) the
 * API icon that pairs with the value. */
interface HeaderStat {
  label: string;
  value: string;
  iconUri?: string;
}

// ---------- rushed analysis card (T-M2-2, FR-07, SR-14) ----------

interface RushedAnalysisCardProps {
  verdict: RushedVerdict;
  /** The frame the verdict was computed in; names the dial's caption and
   * the scale note's yardstick. */
  frame: ReferenceFrame;
  townHallLevel: number;
  /** The Town Hall peer benchmark (T-M5-3): this player's TH-frame
   * percentile among the audited profiles at the same hall, plus the
   * sample count behind it. Null while offline or below the sample floor,
   * and the chip stays hidden then (AC-11's graceful branch). */
  peerBenchmark: { percentile: number; sampleCount: number } | null;
}

// The flagship card the engine has been waiting for: the overall dial, the
// band chip, the reading's own scale note, and the per-category bars. The
// dial fills with the deficit percentage (gold, the verdict reserve); the
// bars carry each category's band color so the neglected category reads at
// a glance. The verdict itself is the engine's (src/engines/rushed.ts);
// this card only displays it (STD-09). The captions name the frame the
// verdict measured against, so the dial never claims a ceiling it did not
// read: the latest frame says so, the Town Hall frame names the hall.
function RushedAnalysisCard({ verdict, frame, townHallLevel, peerBenchmark }: RushedAnalysisCardProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const c = theme.colors;

  const percent = verdict.overallPercent;
  const band = verdict.band;

  // The bars' rows: one per measured category, colored by the band that
  // category's own percentage falls into, the same vocabulary the overall
  // chip keeps so the card reads as one judgment.
  const barRows = verdict.categories.map((category) => ({
    key: category.category,
    label: RUSHED_CATEGORY_LABELS[category.category],
    percent: category.percent,
    color: bandColor(c, bandFor(category.percent)),
  }));

  return (
    <View
      style={[base.panelRaised, styles.analysisCard]}
      accessibilityLabel={
        percent === null
          ? 'Rushed analysis, not available'
          : `Rushed analysis, ${Math.round(percent)} percent, ${RUSHED_BAND_LABELS[band as RushedBand]}`
      }
    >
      <View style={styles.cardHeader}>
        <Text style={base.title}>Rushed analysis</Text>
        <Text style={styles.cardHeaderMicro}>the flagship engine</Text>
      </View>

      <View style={styles.gaugeWrap}>
        <Gauge
          percent={percent}
          caption={frame === 'townHall' ? `DEFICIT VS TH${townHallLevel} CEILING` : 'DEFICIT VS MAX'}
          accessibilityLabel={
            percent === null
              ? 'Rushed percentage dial, not available'
              : `Rushed percentage dial, ${Math.round(percent)} percent`
          }
        />
        <View style={[band === null ? styles.chipQuiet : bandChipStyle(styles, band)]}>
          <Text style={band === null ? styles.chipQuietText : bandChipTextStyle(styles, band)}>
            {band === null ? 'not available' : RUSHED_BAND_LABELS[band]}
          </Text>
        </View>
        <Text style={styles.gaugeSub}>
          {percent === null
            ? 'The game API returned no units with a known maximum for this player.'
            : frame === 'townHall'
              ? `${verdict.unitsCounted} units measured against the TH${townHallLevel} ceiling \u00B7 ${verdict.unitsMaxed} maxed for TH${townHallLevel} \u00B7 band scale 0 / 5 / 15 / 30%`
              : `${verdict.unitsCounted} units measured against the game's max levels \u00B7 ${verdict.unitsMaxed} already maxed \u00B7 band scale 0 / 5 / 15 / 30%`}
        </Text>
        {peerBenchmark !== null ? (
          <Text style={styles.peerBenchmark}>
            Better than {peerBenchmark.percentile}% of audited TH{townHallLevel} profiles ({peerBenchmark.sampleCount} audited so far).
          </Text>
        ) : null}
      </View>

      {barRows.length > 0 ? (
        <View style={styles.catBars}>
          <CategoryBars rows={barRows} />
        </View>
      ) : null}

      {verdict.unitsSkipped > 0 ? (
        <Text style={styles.footnote}>
          {verdict.unitsSkipped === 1
            ? `1 unit was skipped (new content the reference tables have not met): ${verdict.skippedNames.join(', ')}.`
            : `${verdict.unitsSkipped} units were skipped (new content the reference tables have not met): ${verdict.skippedNames.join(', ')}.`}
        </Text>
      ) : null}
    </View>
  );
}

/** The band's fill color: the semantic tone its label carries. */
function bandColor(
  c: ReturnType<typeof useTheme>['theme']['colors'],
  band: RushedBand | null,
): string {
  if (band === null) return c.seriesMuted;
  switch (band) {
    case 'maxed':
    case 'core':
      return c.success;
    case 'light':
      return c.info;
    case 'rushed':
      return c.warning;
    case 'heavy':
      return c.danger;
  }
}

function bandChipStyle(styles: ReturnType<typeof createStyles>, band: RushedBand) {
  switch (band) {
    case 'maxed':
    case 'core':
      return styles.chipSuccess;
    case 'light':
      return styles.chipInfo;
    case 'rushed':
      return styles.chipWarning;
    case 'heavy':
      return styles.chipDanger;
  }
}

function bandChipTextStyle(styles: ReturnType<typeof createStyles>, band: RushedBand) {
  switch (band) {
    case 'maxed':
    case 'core':
      return styles.chipSuccessText;
    case 'light':
      return styles.chipInfoText;
    case 'rushed':
      return styles.chipWarningText;
    case 'heavy':
      return styles.chipDangerText;
  }
}

// ---------- upgrade next card (the engine's top deficits) ----------

interface UpgradeNextCardProps {
  verdict: RushedVerdict;
  /** The frame the verdict was computed in; the footnote names the
   * yardstick the list measured against. */
  frame: ReferenceFrame;
  townHallLevel: number;
}

// The engine's "what to upgrade next" list (UR-03's literal answer): the
// largest deficits first, each with its rank circle, its level/maximum
// pair, and the gap behind as a warning chip. A maxed account gets the
// designed empty reading (AC-04), never a fabricated todo list. The pairs
// and gaps name the active frame's maximum, the same lens the rushed dial
// above reads through.
function UpgradeNextCard({ verdict, frame, townHallLevel }: UpgradeNextCardProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);

  const deficits = verdict.topDeficits;

  return (
    <View
      style={[base.panelRaised, styles.analysisCard]}
      accessibilityLabel={`Upgrade next, ${deficits.length} deficits`}
    >
      <View style={styles.cardHeader}>
        <Text style={base.title}>Upgrade next</Text>
        <Text style={styles.cardHeaderMicro}>largest deficits first</Text>
      </View>

      {deficits.length === 0 ? (
        <Text style={styles.maxedLine}>
          Nothing to catch up. This account is maxed for its Town Hall.
        </Text>
      ) : (
        <View style={styles.deficitList}>
          {deficits.map((deficit, index) => (
            <View
              key={deficit.name}
              style={styles.deficitRow}
              accessibilityLabel={`${deficit.name}, level ${deficit.level} of ${deficit.maxLevel}, ${deficit.deficit} behind`}
            >
              <View style={styles.deficitRank} aria-hidden>
                <Text style={styles.deficitRankText}>{index + 1}</Text>
              </View>
              <Text style={styles.deficitName} numberOfLines={1}>
                {deficit.name}
              </Text>
              <Text style={styles.deficitPair}>
                <Text style={styles.deficitPairLevel}>{deficit.level}</Text>
                {` of ${deficit.maxLevel}`}
              </Text>
              <View style={styles.chipWarning}>
                <Text style={styles.chipWarningText}>{`${deficit.deficit} behind`}</Text>
              </View>
            </View>
          ))}
        </View>
      )}

      <Text style={styles.footnote}>
        {frame === 'townHall'
          ? `The rushed score weights every unit equally and measures against the cap table for this Town Hall, so a maxed-for-TH${townHallLevel} account reads 0% no matter its level.`
          : 'The rushed score weights every unit equally and measures against the max levels the game API reports (the newest Town Hall caps), the long view past this account\u2019s own hall.'}
      </Text>
    </View>
  );
}

// ---------- hero card (T-M2-4, FR-09, SR-15) ----------

interface HeroCardProps {
  /** The parsed heroes from the single player response. Undefined only
   * when the payload carries none; the card renders its quiet empty
   * notice then, the same within-success degradation the achievements
   * card keeps. */
  heroes: PlayerResponse['heroes'];
  /** The active reference frame plus the player's hall levels: every
   * maximum on the card (hero rows, equipment rows, the header's total
   * ceiling) resolves through it (lib/reference-frame.ts). */
  frameInput: ReferenceFrameInput;
  /** The player's Town Hall, the count line's "maxed for THn" phrase. */
  townHallLevel: number;
  onRefresh: () => void;
  isRefreshing: boolean;
}

// The hero panel: levels versus maximum, and equipment where the game API
// exposes it. The rows come off the player response the shell already
// fetched: no second call, no second loading state, the fetch is the
// shell's own (SR-15).
//
// The hero cards follow the owner's prototype layout: one compact card per
// hero, the bundled unit icon anchoring it (lib/icon-map.ts resolves the
// hero's picture, placeholder.svg when the game ships content the map has
// not met), the name with a gold MAX chip beside it when the hero is
// maxed, the "level X of Y" line under the name, and the level rail
// right-aligned in a fixed-width column with the pair under it — the
// long-grind reading at a glance. The cards wrap in measured rows of at
// least 240 px, the prototype's heroes grid.
//
// Cards group by village under quiet headers (the grouping rule the
// achievements card established, now shared through lib/village.ts): home
// heroes and builder-base heroes never mix, groups keep first-appearance
// order, cards keep API order. The equipment the API nests on the hero
// entry renders as quiet rows under the hero's name line with their own
// smaller icons — equipment renders under the hero it is equipped on, the
// only place the payload exposes it per hero; the flat heroEquipment
// inventory belongs to the progression grid (FR-16).
//
// A maxed hero mutes its text to the ledger treatment the completed
// achievement row takes (secondary name, muted sub-line), but the MAX chip
// stays gold and the icon stays at full strength: the chip is the verdict,
// the picture is identity, and dimming either would read as broken, not
// quiet. A hero with a null maxLevel (brand-new content the API has not
// caught up to, SR-14's shape) renders its level alone with no rail, and
// the card footnotes the count instead of inventing a maximum. In the
// Town Hall frame the maximum is the cap table's at the player's own hall
// (the builder heroes' own Builder Hall), so the MAX chip names the
// maxed-for-my-hall verdict, and the footnote's reason shifts from the
// API lagging to the cap tables not having met the hero.
//
// Cards key on village-name-index, the same stable identity the
// achievement rows key on (STD-18): the payload could carry duplicate
// names, and the name alone is not a stable identity.

// The hero grid's gap between cards.
const HERO_CARD_GAP = 8;

function HeroCard({
  heroes,
  frameInput,
  townHallLevel,
  onRefresh,
  isRefreshing,
}: HeroCardProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);

  if (!heroes || heroes.length === 0) {
    return (
      <EmptyState
        title="No heroes in this payload"
        body="The game API returned no heroes for this player. Refresh in a moment; even a brand-new account reaches its first hero within the opening quests."
        action={
          <PillButton
            label={isRefreshing ? 'Refreshing…' : 'Refresh'}
            variant="secondary"
            disabled={isRefreshing}
            onPress={onRefresh}
            hint="Re-fetches this player's profile."
          />
        }
      />
    );
  }

  // Every maximum on the card resolves through the active frame, so the
  // pairs, the MAX chips, and the header's ceiling all name the same
  // yardstick the rest of the screen reads (lib/reference-frame.ts).
  const maxFor = (unit: { name: string; village: string; maxLevel: number | null }) =>
    resolveFrameMax(unit, frameInput);

  const groups = groupByVillage(heroes);
  const maxedCount = heroes.filter((hero) =>
    heroProgress({ level: hero.level, maxLevel: maxFor(hero) }).isMaxed,
  ).length;
  const withoutMaxCount = heroes.filter((hero) => maxFor(hero) === null).length;

  // The header's count line, the prototype's reading: total levels banked
  // against the total ceiling, with the maxed count beside it. In the Town
  // Hall frame the maxed count says what it now names: maxed for the
  // player's own hall, not for the game's newest one.
  const totalLevels = heroes.reduce((sum, hero) => sum + hero.level, 0);
  const totalCeiling = heroes.reduce((sum, hero) => sum + (maxFor(hero) ?? 0), 0);

  return (
    <View
      style={[base.panelRaised, styles.heroCard]}
      accessibilityLabel={`Heroes, ${heroes.length} rows`}
    >
      <View style={styles.heroHeader}>
        <Text style={base.title}>Heroes</Text>
        <Text style={styles.heroCount}>
          {`${totalLevels} of ${totalCeiling} total levels \u00B7 ${formatProgressPair(maxedCount, heroes.length)} maxed${frameInput.frame === 'townHall' && townHallLevel >= 1 ? ` for TH${townHallLevel}` : ''}`}
        </Text>
      </View>

      {groups.map((group, groupIndex) => (
        <View key={group.village} style={styles.heroGroup}>
          {groupIndex > 0 ? <View style={styles.heroDivider} aria-hidden /> : null}
          <Text style={styles.heroGroupLabel}>{group.label}</Text>
          <HeroGrid heroes={group.rows} village={group.village} frameInput={frameInput} />
        </View>
      ))}

      {withoutMaxCount > 0 ? (
        <Text style={styles.heroFootnote}>
          {frameInput.frame === 'townHall'
            ? withoutMaxCount === 1
              ? '1 hero is shown without a maximum: the reference cap tables have not met it yet.'
              : `${withoutMaxCount} heroes are shown without a maximum: the reference cap tables have not met them yet.`
            : withoutMaxCount === 1
              ? '1 hero is shown without a maximum: the game API has not caught up to it yet.'
              : `${withoutMaxCount} heroes are shown without a maximum: the game API has not caught up to them yet.`}
        </Text>
      ) : null}
    </View>
  );
}

/** One village group's hero grid: renders two columns on desktop and tablet
 * viewports, collapsing to a single column on narrow mobile devices. */
function HeroGrid({
  heroes,
  village,
  frameInput,
}: {
  heroes: NonNullable<PlayerResponse['heroes']>;
  village: string;
  frameInput: ReferenceFrameInput;
}) {
  const [width, setWidth] = useState(0);

  // 2 columns whenever container is at least 260 px; 1 column on narrow mobile.
  // Defaults to 2 columns before layout measurement to avoid layout jump.
  const columns = width > 0 ? (width >= 260 ? 2 : 1) : 2;
  const basis = width > 0
    ? Math.floor((width - (columns - 1) * HERO_CARD_GAP) / columns)
    : null;

  return (
    <View
      style={heroGridStyle}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {heroes.map((hero, index) => (
        <HeroUnit
          key={`${village}-${hero.name}-${index}`}
          hero={hero}
          basis={basis}
          frameInput={frameInput}
        />
      ))}
    </View>
  );
}

// The hero grid's own shape is theme-free (a wrapping row with the grid's
// gap), so it is one static style sheet, not a per-theme one.
const heroGridStyle = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: HERO_CARD_GAP,
  },
}).grid;

interface HeroUnitProps {
  hero: NonNullable<PlayerResponse['heroes']>[number];
  /** The measured column width the card takes, or null before the grid
   * has measured itself. */
  basis: number | null;
  /** The active reference frame: the hero's and its equipment's maxima
   * resolve through it. */
  frameInput: ReferenceFrameInput;
}

function HeroUnit({ hero, basis, frameInput }: HeroUnitProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  // The frame decides the maximum the rail and the pair name: the API's
  // global maximum in the latest frame, the cap table's maximum at the
  // player's own hall in the Town Hall frame.
  const progress = heroProgress({
    level: hero.level,
    maxLevel: resolveFrameMax(hero, frameInput),
  });

  // The card's own label: the name with the level/maximum pair (and the
  // maxed verdict when it holds). The rail adds its fill percent; the
  // equipment rows carry their own labels.
  const rowLabel = progress.hasMax
    ? `${hero.name}, level ${hero.level} of ${progress.maxLevel}${progress.isMaxed ? ', maxed' : ''}`
    : `${hero.name}, level ${hero.level}`;

  return (
    <View
      style={[
        styles.heroUnit,
        basis !== null
          ? { width: basis, maxWidth: basis, flexBasis: basis }
          : { flexBasis: '48%', flexGrow: 1 },
      ]}
      accessibilityLabel={rowLabel}
    >
      <UnitIcon kind="hero" name={hero.name} />
      <View style={styles.heroUnitText}>
        <View style={styles.heroNameRow}>
          <Text style={progress.isMaxed ? styles.heroNameDone : styles.heroName} numberOfLines={1}>
            {hero.name}
          </Text>
          {progress.isMaxed ? (
            <View style={styles.chipGold}>
              <Text style={styles.chipGoldText}>MAX</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.heroSub} numberOfLines={1}>
          {progress.hasMax
            ? `level ${hero.level} of ${progress.maxLevel}`
            : `level ${hero.level}`}
        </Text>
        {hero.equipment ? (
          <View style={styles.heroEquipment}>
            {hero.equipment.map((item, index) => {
              // Equipment maxima resolve through the same frame the hero's
              // own maximum does, so the rows and the rail never name two
              // different yardsticks on one card.
              const itemMax = resolveFrameMax(item, frameInput);
              return (
                <View
                  key={`${item.name}-${index}`}
                  style={styles.equipmentRow}
                  accessibilityLabel={
                    itemMax !== null
                      ? `${item.name}, level ${item.level} of ${itemMax}`
                      : `${item.name}, level ${item.level}`
                  }
                >
                  <UnitIcon kind="equipment" name={item.name} size="sm" />
                  <Text style={styles.equipmentName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.equipmentPair} numberOfLines={1}>
                    {itemMax !== null
                      ? formatLevelPair(item.level, itemMax)
                      : `Lv ${item.level}`}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
      {progress.hasMax ? (
        <View style={styles.heroRailColumn}>
          <LevelRail fill={progress.fill} />
          <Text style={styles.heroRailPair}>
            {formatLevelPair(hero.level, progress.maxLevel)}
          </Text>
        </View>
      ) : (
        // The rail column keeps its width even without a maximum, so a
        // null-max hero does not reflow its siblings' text.
        <View style={styles.heroRailColumn} aria-hidden />
      )}
    </View>
  );
}

// ---------- progression card (T-M2-5, FR-16, SR-16) ----------

interface ProgressionCardProps {
  player: PlayerResponse;
  /** The active reference frame: every tile's maximum (its pair and its
   * MAX chip) resolves through it (lib/reference-frame.ts). */
  frame: ReferenceFrame;
  onRefresh: () => void;
  isRefreshing: boolean;
}

// The progression grid card. Every non-hero unit of both villages with its
// icon, current level, and a maxed chip, grouped by village and category
// (Home Village: Troops, Spells, Equipments, Pets, Siege; Builder Base:
// Troops). Heroes live on their own dedicated card above and are excluded
// here. The grid renders entirely from the same single player response the
// shell already fetched (SR-16): no second call, no second loading state,
// and no network request beyond the player fetch (AC-07). The grid is
// virtualized because a real account carries ~100 unit tiles across both
// villages (07 section 3).
//
// The frame decides what each tile's maximum names: the API's global
// maximum (latest) or the cap table's at the player's own halls
// (townHall), the maxed-for-my-Town-Hall reading the chip was designed
// for (FR-16, SR-16).
//
// The card wraps the ProgressionGrid in the same panelRaised chrome the
// hero and achievements cards use, so the three analysis surfaces read as
// one family. A payload with no units renders the quiet empty notice, the
// same within-success degradation the other cards keep.
function ProgressionCard({
  player,
  frame,
  onRefresh,
  isRefreshing,
}: ProgressionCardProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);

  const groups = useMemo(() => playerToProgressionTiles(player, frame), [player, frame]);
  const tileCount = useMemo(
    () => groups.reduce((sum, g) => sum + g.categories.reduce((s, b) => s + b.tiles.length, 0), 0),
    [groups],
  );

  if (tileCount === 0) {
    return (
      <EmptyState
        title="No units in this payload"
        body="The game API returned no troops, spells, equipment, pets, or siege machines for this player. Refresh in a moment; even a brand-new account carries its opening units."
        action={
          <PillButton
            label={isRefreshing ? 'Refreshing…' : 'Refresh'}
            variant="secondary"
            disabled={isRefreshing}
            onPress={onRefresh}
            hint="Re-fetches this player's profile."
          />
        }
      />
    );
  }

  return (
    <View
      style={[base.panelRaised, styles.progressionCard]}
      accessibilityLabel={`Progression grid, ${tileCount} units`}
    >
      <View style={styles.progressionHeader}>
        <Text style={base.title}>Progression</Text>
        <Text style={styles.progressionCount}>{tileCount} units</Text>
      </View>
      <ProgressionGrid groups={groups} />
    </View>
  );
}

// ---------- achievements card (T-M2-3, FR-08, SR-15) ----------

interface AchievementsCardProps {
  /** The parsed achievements from the single player response. Undefined
   * only when the payload carries none; the card renders its quiet empty
   * notice then, a within-success degradation the way a missing badge is
   * on the clan card. */
  achievements: PlayerResponse['achievements'];
  onRefresh: () => void;
  isRefreshing: boolean;
}

// The achievements ledger card with filter pills, progress rails, and stars.
// The rows come off the player response the shell already fetched: no second
// call, no second loading state, the fetch is the shell's own (SR-15).
//
// Because a live payload carries ~54 achievements across three villages, a
// single-column vertical list creates an overly long scroll. Instead, the
// card pairs a filter bar (All / In Progress / Completed) with a responsive
// multi-column grid of compact achievement tiles (measured through onLayout
// just like HeroGrid). Each tile places the achievement name and star trio
// on the top line, the progress rail beside the tabular value/target counter
// on the meter line, and a single-line requirement note on in-progress tiles
// only. Completed tiles (all three stars in) mute their text and omit the
// requirement line so finished items take minimal height while in-progress
// items draw the eye.
//
// Tiles group by village under quiet headers: the live payload interleaves
// home, builder base, and clan capital rows, and a flat render would mix
// them. Tiles key on village-name-index because the live payload carries
// duplicate names (STD-18).

// The achievement tile grid's gap.
const ACHIEVEMENT_CARD_GAP = 6;

const ACHIEVEMENT_FILTERS: ReadonlyArray<AchievementFilter> = [
  'all',
  'inProgress',
  'complete',
];

function AchievementsCard({
  achievements,
  onRefresh,
  isRefreshing,
}: AchievementsCardProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [filter, setFilter] = useState<AchievementFilter>('all');

  if (!achievements || achievements.length === 0) {
    return (
      <EmptyState
        title="No achievements in this payload"
        body="The game API returned no achievements for this player. Refresh in a moment; a brand-new account can genuinely hold none."
        action={
          <PillButton
            label={isRefreshing ? 'Refreshing…' : 'Refresh'}
            variant="secondary"
            disabled={isRefreshing}
            onPress={onRefresh}
            hint="Re-fetches this player's profile."
          />
        }
      />
    );
  }

  const completedCount = achievements.filter((entry) => entry.stars >= 3).length;
  const inProgressCount = achievements.length - completedCount;
  const filterCounts: Record<AchievementFilter, number> = {
    all: achievements.length,
    inProgress: inProgressCount,
    complete: completedCount,
  };

  const filtered = filterAchievements(achievements, filter);
  const groups = groupAchievementsByVillage(filtered);

  return (
    <View
      style={[base.panelRaised, styles.achievementsCard]}
      accessibilityLabel={`Achievements, ${achievements.length} rows`}
    >
      <View style={styles.achievementsHeader}>
        <Text style={base.title}>Achievements</Text>
        <Text style={styles.achievementsCount}>
          {formatProgressPair(completedCount, achievements.length)} complete
        </Text>
      </View>

      <View
        style={styles.achievementsFilters}
        accessibilityRole="toolbar"
        accessibilityLabel="Filter achievements"
      >
        {ACHIEVEMENT_FILTERS.map((mode) => {
          const active = filter === mode;
          const label = ACHIEVEMENT_FILTER_LABELS[mode];
          const count = filterCounts[mode];
          return (
            <Pressable
              key={mode}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label}, ${count} achievements`}
              onPress={() => setFilter(mode)}
              style={({ pressed }) => [
                styles.achievementFilterPill,
                active && styles.achievementFilterPillActive,
                pressed && !active && styles.achievementFilterPillPressed,
              ]}
            >
              <Text
                style={
                  active
                    ? styles.achievementFilterTextActive
                    : styles.achievementFilterText
                }
              >
                {label}
              </Text>
              <Text
                style={
                  active
                    ? styles.achievementFilterCountActive
                    : styles.achievementFilterCount
                }
              >
                {count}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {groups.length === 0 ? (
        <EmptyState
          title={
            filter === 'inProgress'
              ? 'All achievements complete'
              : 'No completed achievements yet'
          }
          body={
            filter === 'inProgress'
              ? 'Every achievement in this payload already has three stars.'
              : 'None of the achievements in this payload have reached three stars yet.'
          }
          action={
            <PillButton
              label="Show all achievements"
              variant="secondary"
              onPress={() => setFilter('all')}
              hint="Clears the achievement filter to show all rows."
            />
          }
        />
      ) : (
        groups.map((group, groupIndex) => (
          <View key={group.village} style={styles.achievementsGroup}>
            {groupIndex > 0 ? <View style={styles.achievementsDivider} aria-hidden /> : null}
            <Text style={styles.achievementsGroupLabel}>{group.label}</Text>
            <AchievementGrid achievements={group.rows} village={group.village} />
          </View>
        ))
      )}
    </View>
  );
}

/** One village group's achievement grid: renders two columns on desktop and
 * tablet viewports, collapsing to a single column on narrow mobile devices. */
function AchievementGrid({
  achievements,
  village,
}: {
  achievements: NonNullable<PlayerResponse['achievements']>;
  village: string;
}) {
  const [width, setWidth] = useState(0);

  // 2 columns whenever container is at least 260 px; 1 column on narrow mobile.
  // Defaults to 2 columns before layout measurement to avoid layout jump.
  const columns = width > 0 ? (width >= 260 ? 2 : 1) : 2;
  const basis = width > 0
    ? Math.floor((width - (columns - 1) * ACHIEVEMENT_CARD_GAP) / columns)
    : null;

  return (
    <View
      style={achievementGridStyle}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {achievements.map((achievement, index) => (
        <AchievementRow
          key={`${village}-${achievement.name}-${index}`}
          achievement={achievement}
          basis={basis}
        />
      ))}
    </View>
  );
}

const achievementGridStyle = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: ACHIEVEMENT_CARD_GAP,
  },
}).grid;

interface AchievementRowProps {
  achievement: NonNullable<PlayerResponse['achievements']>[number];
  /** The measured column width the tile takes, or null before the grid
   * has measured itself. */
  basis: number | null;
}

function AchievementRow({ achievement, basis }: AchievementRowProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const c = theme.colors;

  const progress = achievementProgress(achievement);
  const isComplete = progress.isComplete;

  // The completed tile's quiet treatment: the name demoted to secondary and
  // the requirement line dropped (its target is met, the tile is a record,
  // not a todo); the stars stay in the headline, all gold, because the
  // rating is the tile's verdict.
  const rowLabel = isComplete
    ? `${achievement.name}, complete, ${progress.stars.earned} of ${progress.stars.total} stars, ${formatProgressPair(achievement.value, achievement.target)}`
    : `${achievement.name}, ${achievement.info}, ${formatProgressPair(achievement.value, achievement.target)}, ${progress.stars.earned} of ${progress.stars.total} stars`;

  return (
    <View
      style={[
        styles.achievementRow,
        basis !== null
          ? { width: basis, maxWidth: basis, flexBasis: basis }
          : { flexBasis: '48%', flexGrow: 1 },
      ]}
      accessibilityLabel={rowLabel}
    >
      {/* Top line: the achievement name flexes on the left, the star trio
          rates it on the right. */}
      <View style={styles.achievementTop}>
        <Text style={isComplete ? styles.achievementNameDone : styles.achievementName} numberOfLines={1}>
          {achievement.name}
        </Text>
        <View style={styles.achievementStars} aria-hidden>
          {Array.from({ length: progress.stars.total }, (_, index) => (
            <Glyph
              key={index}
              name="star"
              color={index < progress.stars.earned ? c.accentInk : c.panelBorderStrong}
            />
          ))}
        </View>
      </View>
      {/* Meter line: the progress rail stretches beside the tabular
          value/target counter so both fit on a single compact row without
          crowding the achievement title. */}
      <View style={styles.achievementMeterRow}>
        <View style={styles.achievementRailWrap}>
          <ProgressRail progress={progress} showStars={false} />
        </View>
        <Text style={isComplete ? styles.achievementPairDone : styles.achievementPair}>
          {formatProgressPair(achievement.value, achievement.target)}
        </Text>
      </View>
      {!isComplete ? (
        <Text style={styles.achievementInfo} numberOfLines={1}>
          {achievement.info}
        </Text>
      ) : null}
    </View>
  );
}

// ---------- loading skeleton (06 section 3) ----------

interface PlayerLoadingProps {
  /** True while a busy answer is being auto-retried; swaps the caption to
   * the "one moment" note so a throttled upstream reads as a slow fetch. */
  busyRetrying: boolean;
}

// The skeleton mirrors the whole success layout, not just the identity
// card: without the analysis sections' shapes below, the first paint would
// hold only the header's height and the page would visibly grow and reflow
// the moment data landed (the layout-matched rule, 06 section 3). Every
// size here mirrors a real element; if the success layout changes, this
// follows in the same PR.
function PlayerLoading({ busyRetrying }: PlayerLoadingProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const pulse = useSkeletonPulse();

  const { width } = useWindowDimensions();
  const twoColumns = breakpointFor(width) === 'desktop';

  const identityCard = (
    <View
      style={[base.panelRaised, styles.identityCard]}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading player"
    >
      <View style={styles.identityIdentity}>
        <SkeletonBlock width={48} height={48} radiusStep={2} pulse={pulse} />
        <View style={styles.identityText}>
          <SkeletonBlock width={SKELETON_NAME_WIDTH} height={theme.fontSize.xl} pulse={pulse} />
          <SkeletonBlock width={SKELETON_META_WIDTH} height={theme.fontSize.sm} pulse={pulse} />
        </View>
      </View>
      <View style={styles.statGrid}>
        {Array.from({ length: SKELETON_STAT_CELLS }, (_, index) => (
          <View key={index} style={[styles.statCell, styles.statCellHalf]}>
            <SkeletonBlock width={64} height={theme.fontSize.xs} pulse={pulse} />
            <SkeletonBlock width="80%" height={theme.fontSize.sm} pulse={pulse} />
          </View>
        ))}
      </View>
      {/* Full-width compare pill CTA */}
      <SkeletonBlock width="100%" height={40} radiusStep="pill" pulse={pulse} />
      <Text style={[base.caption, styles.loadingCaption]}>
        {busyRetrying
          ? 'The game API is busy. One moment, retrying automatically…'
          : 'Fetching through the tier…'}
      </Text>
    </View>
  );

  const sectionBlock = (key: string) => (
    // Each block mirrors the panel it stands in for: the shared state
    // panel with a title line and a body line.
    <View key={key} style={base.statePanel}>
      <SkeletonBlock width="55%" height={theme.fontSize.xl} pulse={pulse} />
      <SkeletonBlock width="92%" height={theme.fontSize.body} pulse={pulse} />
    </View>
  );

  const rushedBlock = sectionBlock('sk-rushed');
  const upgradeBlock = sectionBlock('sk-upgrade');
  const refreshBlock = (
    <View style={[base.panelRaised, styles.refreshCard]}>
      {/* The skeleton mirrors the seated controls card: the frame toggle
          row (micro label + two pills), the divider, then the refresh
          button and its age pill. */}
      <View style={styles.frameRow}>
        <SkeletonBlock width={80} height={12} pulse={pulse} />
        <SkeletonBlock width={52} height={30} radiusStep="pill" pulse={pulse} />
        <SkeletonBlock width={52} height={30} radiusStep="pill" pulse={pulse} />
      </View>
      <View style={styles.refreshDivider} aria-hidden />
      <SkeletonBlock width={100} height={36} radiusStep="pill" pulse={pulse} />
      <SkeletonBlock width={120} height={22} radiusStep="pill" pulse={pulse} />
    </View>
  );
  const heroBlock = sectionBlock('sk-heroes');
  const progressionBlock = sectionBlock('sk-progression');
  const achievementsBlock = sectionBlock('sk-achievements');

  return twoColumns ? (
    <View style={styles.columns} aria-hidden>
      {/* The identity column holds the card skeleton plus the rushed and
          upgrade-next skeletons; the analysis column holds the hero,
          progression, and achievements skeletons. */}
      <View style={styles.identityColumn}>
        {identityCard}
        {rushedBlock}
        {upgradeBlock}
        {refreshBlock}
      </View>
      <View style={styles.analysisColumn}>
        {heroBlock}
        {progressionBlock}
        {achievementsBlock}
      </View>
    </View>
  ) : (
    <View style={styles.stackedColumn} aria-hidden>
      {identityCard}
      <View style={styles.sectionStack}>
        {rushedBlock}
        {upgradeBlock}
        {refreshBlock}
        {heroBlock}
        {progressionBlock}
        {achievementsBlock}
      </View>
    </View>
  );
}

// ---------- error ----------

interface PlayerErrorProps {
  error: PlayerFetchError | Error;
  onRetry: () => void;
  onLookup: () => void;
  isRetrying: boolean;
  tag: string;
}

function PlayerError({ error, onRetry, onLookup, isRetrying, tag }: PlayerErrorProps) {
  // The contract (04 section 6) gives the player route the same four real
  // states the clan route has. Each gets its own copy and a next action,
  // never a dead end (06 section 3). The retry action is shared; the
  // not_found branch surfaces "tag lookup" as its own primary action since
  // retry cannot fix a tag that no longer resolves, and its body carries
  // the tag-correction hint the state matrix asks for: what a well-formed
  // tag looks like, so a typo'd URL can be fixed by hand.
  if (error instanceof PlayerFetchError) {
    const result = error.result;
    if (result.kind === 'not_found') {
      return (
        <ErrorState
          tone="gone"
          title="No player with this tag"
          body={`The tag ${tag} did not resolve. The player left the game, or the tag has a typo: tags are 3 to 20 letters and numbers after the #. Try the tag lookup instead.`}
          action={<PillButton label="Tag lookup" role="link" arrow onPress={onLookup} />}
        />
      );
    }
    if (result.kind === 'busy') {
      return (
        <ErrorState
          tone="busy"
          title="The game API is busy"
          body={`Upstream answered 429 and automatic retries have not cleared it yet. Trying again now may work, or wait about ${result.retryAfter}s and retry.`}
          action={
            <PillButton
              label={isRetrying ? 'Retrying…' : 'Retry now'}
              onPress={onRetry}
              disabled={isRetrying}
            />
          }
        />
      );
    }
    if (result.kind === 'unreachable') {
      return (
        <ErrorState
          tone="gone"
          title="Can't reach the game API"
          body="The proxy or the game API did not answer. This is usually transient; retry in a moment."
          action={
            <PillButton
              label={isRetrying ? 'Retrying…' : 'Retry'}
              onPress={onRetry}
              disabled={isRetrying}
            />
          }
        />
      );
    }
    return (
      <ErrorState
        tone="gone"
        title="The tag is malformed"
        body={`The tier rejected the tag ${tag}: ${result.detail}. Tags start with # and use letters and numbers only.`}
      />
    );
  }
  return (
    <ErrorState
      tone="gone"
      title="Something went wrong"
      body={error.message || 'An unexpected error happened while fetching the player.'}
      action={
        <PillButton
          label={isRetrying ? 'Retrying…' : 'Retry'}
          onPress={onRetry}
          disabled={isRetrying}
        />
      }
    />
  );
}


import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTheme, createBaseStyles, type ThemeTokens } from '../theme';
import { useAuth } from '../auth';
import { usePageMeta } from '../lib/page-meta';
import PillButton from '../components/PillButton';
import Glyph from '../components/Glyph';
import VerifiedOwnerBadge from '../components/VerifiedOwnerBadge';
import SkeletonBlock, { useSkeletonPulse } from '../components/SkeletonBlock';
import { useAccountProfile } from '../api/preferences';
import {
  bindCocAccount,
  unbindCocAccount,
  AccountBindError,
  COC_TOKEN_HELPER_COPY,
} from '../api/account';
import { fetchProgressionSnapshots } from '../api/progression';
import {
  computeProgressionDelta,
  formatProgressionSummary,
  formatShortDate,
} from '../lib/progression-delta';
import { normalizeTagInput, playerRouteFor, clanRouteFor, TAG_REJECT_COPY } from '../lib/tag';
import { useWatchlist } from '../lib/use-watchlist';
import { parseComparePairKey, type SavedEntity } from '../lib/watchlist';

// The profile screen (T-M5-7, FR-24; docs/concept/
// 10-database-and-isr-architecture.md section 7.2.2). Four states designed
// (06 section 3): the unavailable notice when Supabase is not configured,
// the loading skeletons while the session and profile row resolve, the
// unauthenticated prompt card (the account surfaces are member-only; the
// public lookup routes stay open), and the success column: the account
// overview card, the 1:1 CoC binding manager, the bound village's snapshot
// history table, and the saved watchlist / compare pair tabs over the same
// sync engine the star toggles drive.
//
// The binding manager owns the two faces doc 10 draws: the tag + in-game
// token form with the three-step in-game instruction strip while unbound,
// and the bound village card with Audit Village / Open Clan / Unbind &
// Change Village while bound. The 1:1 rule the schema enforces
// (one binding per account) is why "Change" is unbind-then-rebind in one
// control, not a second binding slot.

const BINDING_INSTRUCTIONS = [
  'Open Clash of Clans and tap Settings (the gear icon).',
  'Tap More Settings, then API Token, then Show.',
  'Copy the token here; it is verified once and never stored.',
];

export default function ProfileScreen() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const navigate = useNavigate();
  const { status, session, user, displayName, linkedAccount, refreshLinkedAccount } = useAuth();
  const accessToken = session?.access_token ?? null;
  const profileQuery = useAccountProfile(status === 'authenticated' ? user?.id ?? null : null);

  usePageMeta({
    title: 'Your profile',
    description:
      'Your Clashers Hub account, bound village, progression history, and saved watchlist.',
  });

  if (status === 'unavailable') {
    return (
      <View style={base.screen}>
        <View style={base.contentColumn}>
          <View style={[base.panelRaised, styles.noticeCard]}>
            <Text style={base.title}>Accounts are not configured</Text>
            <Text style={[base.body, styles.noticeBody]}>
              This build does not have a Supabase project linked, so profiles
              are unavailable. The rest of the site works without an account.
            </Text>
            <PillButton
              label="Back to home"
              variant="secondary"
              role="link"
              onPress={() => navigate('/')}
            />
          </View>
        </View>
      </View>
    );
  }

  if (status === 'unauthenticated') {
    return (
      <View style={base.screen}>
        <View style={base.contentColumn}>
          <View style={[base.panelRaised, styles.noticeCard]}>
            <Text style={base.title}>Sign in to see your profile</Text>
            <Text style={[base.body, styles.noticeBody]}>
              Your account, bound village, progression history, and saved
              watchlist live behind a sign-in. Looking up a clan or player
              needs no account at all.
            </Text>
            <View style={styles.noticeActions}>
              <PillButton
                label="Sign in"
                icon="user"
                onPress={() => navigate('/auth')}
              />
              <PillButton
                label="Create an account"
                variant="ghost"
                role="link"
                arrow
                onPress={() => navigate('/auth')}
              />
            </View>
          </View>
        </View>
      </View>
    );
  }

  if (status === 'loading') {
    return <ProfileLoading />;
  }

  return (
    <View style={base.screen}>
      <View style={base.contentColumn}>
        <View style={styles.header}>
          <Text style={base.micro}>ACCOUNT</Text>
          <Text style={base.heading}>Your profile</Text>
          <Text style={[base.caption, styles.subtitle]}>
            Your account, your village binding, and everything you saved.
          </Text>
        </View>

        <AccountOverviewCard
          displayName={displayName ?? profileQuery.data?.displayName ?? null}
          email={user?.email ?? null}
          joinedAt={profileQuery.data?.createdAt ?? null}
          bindingChip={
            linkedAccount
              ? { text: `Bound ${linkedAccount.playerTag}`, tone: 'bound' }
              : { text: 'No village bound', tone: 'unbound' }
          }
        />

        <BindingManager
          accessToken={accessToken}
          linkedAccount={linkedAccount}
          onLinkedChange={refreshLinkedAccount}
        />

        {linkedAccount ? (
          <ProgressionHistoryCard playerTag={linkedAccount.playerTag} />
        ) : null}

        <WatchlistCard />
      </View>
    </View>
  );
}

// ---------- loading state ----------

function ProfileLoading() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const pulse = useSkeletonPulse();

  return (
    <View style={base.screen}>
      <View style={base.contentColumn}>
        <View style={styles.header}>
          <SkeletonBlock width={96} height={10} pulse={pulse} />
          <SkeletonBlock width={180} height={26} pulse={pulse} />
          <SkeletonBlock width="60%" height={12} pulse={pulse} />
        </View>
        <View style={[base.panelRaised, styles.panelGap]}>
          <SkeletonBlock width="40%" height={20} pulse={pulse} />
          <SkeletonBlock width="55%" height={12} pulse={pulse} />
          <SkeletonBlock width="30%" height={12} pulse={pulse} />
        </View>
        <View style={[base.panelRaised, styles.panelGap]}>
          <SkeletonBlock width="50%" height={14} pulse={pulse} />
          <SkeletonBlock width="70%" height={12} pulse={pulse} />
        </View>
        <View style={[base.panelRaised, styles.panelGap]}>
          <SkeletonBlock width="35%" height={14} pulse={pulse} />
          <SkeletonBlock width="90%" height={12} pulse={pulse} />
          <SkeletonBlock width="80%" height={12} pulse={pulse} />
        </View>
      </View>
    </View>
  );
}

// ---------- account overview ----------

interface BindingChip {
  text: string;
  tone: 'bound' | 'unbound';
}

interface AccountOverviewCardProps {
  displayName: string | null;
  email: string | null;
  joinedAt: string | null;
  bindingChip: BindingChip;
}

function AccountOverviewCard({ displayName, email, joinedAt, bindingChip }: AccountOverviewCardProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);

  return (
    <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Account overview">
      <View style={styles.accountRow}>
        <View style={styles.accountIdentity}>
          <Glyph name="user" size={18} color={theme.colors.textMuted} />
          <View style={styles.accountText}>
            <Text style={base.title}>{displayName ?? email ?? 'Your account'}</Text>
            {email ? (
              <Text style={styles.accountMeta} numberOfLines={1}>
                {email}
              </Text>
            ) : null}
            {joinedAt ? (
              <Text style={styles.accountMeta} numberOfLines={1}>
                Joined {formatShortDate(joinedAt.slice(0, 10))}
              </Text>
            ) : null}
          </View>
        </View>
        <View
          style={[styles.chip, bindingChip.tone === 'bound' ? styles.chipBound : styles.chipUnbound]}
        >
          <Glyph
            name="shield"
            size={13}
            color={bindingChip.tone === 'bound' ? theme.colors.accent : theme.colors.textMuted}
          />
          <Text
            style={[
              styles.chipText,
              bindingChip.tone === 'bound' ? styles.chipTextBound : styles.chipTextUnbound,
            ]}
          >
            {bindingChip.text}
          </Text>
        </View>
      </View>
    </View>
  );
}

// ---------- binding manager ----------

interface BindingManagerProps {
  accessToken: string | null;
  linkedAccount: ReturnType<typeof useAuth>['linkedAccount'];
  onLinkedChange: () => Promise<void>;
}

function BindingManager({ accessToken, linkedAccount, onLinkedChange }: BindingManagerProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const navigate = useNavigate();

  const [playerTagDraft, setPlayerTagDraft] = useState('');
  const [apiTokenDraft, setApiTokenDraft] = useState('');
  const [tagError, setTagError] = useState<string | null>(null);
  const [bindError, setBindError] = useState<string | null>(null);
  const [binding, setBinding] = useState(false);
  const [confirmingUnbind, setConfirmingUnbind] = useState(false);
  const [unbinding, setUnbinding] = useState(false);
  const [unbindError, setUnbindError] = useState<string | null>(null);

  const submitBind = useCallback(async () => {
    setBindError(null);
    if (!accessToken) {
      setBindError('Your session expired. Sign in again to bind your village.');
      return;
    }
    const normalized = normalizeTagInput(playerTagDraft);
    if (!normalized.ok) {
      setTagError(normalized.reason === 'empty' ? 'Enter your player tag first.' : TAG_REJECT_COPY[normalized.reason]);
      return;
    }
    setTagError(null);
    if (apiTokenDraft.trim().length === 0) {
      setBindError(COC_TOKEN_HELPER_COPY);
      return;
    }

    setBinding(true);
    try {
      await bindCocAccount(accessToken, normalized.tag, apiTokenDraft.trim());
      setApiTokenDraft('');
      setPlayerTagDraft('');
      await onLinkedChange();
    } catch (err) {
      setBindError(err instanceof AccountBindError ? err.message : 'Binding failed. Try again.');
    } finally {
      setBinding(false);
    }
  }, [accessToken, playerTagDraft, apiTokenDraft, onLinkedChange]);

  const submitUnbind = useCallback(async () => {
    setUnbindError(null);
    if (!accessToken) {
      setUnbindError('Your session expired. Sign in again to unbind.');
      return;
    }
    setUnbinding(true);
    try {
      await unbindCocAccount(accessToken);
      await onLinkedChange();
      setConfirmingUnbind(false);
    } catch (err) {
      setUnbindError(err instanceof AccountBindError ? err.message : 'Unbinding failed. Try again.');
    } finally {
      setUnbinding(false);
    }
  }, [accessToken, onLinkedChange]);

  if (linkedAccount) {
    const { playerTag, playerName, townHallLevel, clanTag, clanName } = linkedAccount;
    return (
      <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Clash of Clans binding">
        <View style={styles.panelHeaderRow}>
          <Text style={styles.eyebrow}>BOUND VILLAGE</Text>
          <VerifiedOwnerBadge />
        </View>

        <View style={styles.boundRow}>
          <View style={styles.boundIdentity}>
            <Text style={base.title} numberOfLines={1}>
              {playerName}
            </Text>
            <Text style={styles.accountMeta} numberOfLines={1}>
              {playerTag} · Town Hall {townHallLevel}
              {clanName ? ` · ${clanName}` : ''}
            </Text>
          </View>
          <View style={styles.boundActions}>
            <PillButton
              label="Audit Village"
              icon="user"
              onPress={() => navigate(playerRouteFor(playerTag))}
            />
            {clanTag ? (
              <PillButton
                label="Open Clan"
                icon="shield"
                variant="ghost"
                onPress={() => navigate(clanRouteFor(clanTag))}
              />
            ) : null}
          </View>
        </View>

        {confirmingUnbind ? (
          <View style={styles.confirmBox}>
            <Text style={styles.confirmText}>
              Unbind {playerTag}? You can bind this or another village again any time.
            </Text>
            <View style={styles.confirmRow}>
              <PillButton
                label="Yes, unbind"
                variant="secondary"
                disabled={unbinding}
                onPress={() => void submitUnbind()}
              />
              <PillButton
                label="Cancel"
                variant="ghost"
                disabled={unbinding}
                onPress={() => setConfirmingUnbind(false)}
              />
            </View>
          </View>
        ) : (
          <View style={styles.unbindRow}>
            <PillButton
              label="Unbind / Change Village"
              variant="ghost"
              onPress={() => setConfirmingUnbind(true)}
            />
          </View>
        )}
        {unbindError ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {unbindError}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Clash of Clans binding">
      <Text style={styles.eyebrow}>BIND YOUR VILLAGE</Text>
      <Text style={[base.caption, styles.managerNote]}>
        One village per account, verified with the in-game API token. The
        token is checked once and never stored.
      </Text>

      <View style={styles.steps}>
        {BINDING_INSTRUCTIONS.map((step, index) => (
          <View key={step} style={styles.stepRow}>
            <View style={styles.stepIndex}>
              <Text style={styles.stepIndexText}>{index + 1}</Text>
            </View>
            <Text style={styles.stepText}>{step}</Text>
          </View>
        ))}
      </View>

      <View style={styles.bindForm}>
        <View style={styles.bindField}>
          <Text style={styles.fieldLabel}>PLAYER TAG</Text>
          <TextInput
            value={playerTagDraft}
            onChangeText={(text) => {
              setPlayerTagDraft(text);
              if (tagError) setTagError(null);
            }}
            placeholder="#2PP"
            placeholderTextColor={theme.colors.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={21}
            accessibilityLabel="Player tag"
            accessibilityHint="Your in-game player tag, with or without the # prefix."
            style={styles.tagInput}
            editable={!binding}
          />
          {tagError ? (
            <Text style={styles.errorText} accessibilityRole="text">
              {tagError}
            </Text>
          ) : null}
        </View>

        <View style={styles.bindField}>
          <Text style={styles.fieldLabel}>IN-GAME API TOKEN</Text>
          <TextInput
            value={apiTokenDraft}
            onChangeText={setApiTokenDraft}
            placeholder="Paste the token from More Settings"
            placeholderTextColor={theme.colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            accessibilityLabel="In-game API token"
            accessibilityHint="The rolling token Clash of Clans shows under Settings, More Settings, API Token."
            style={styles.tagInput}
            editable={!binding}
          />
        </View>

        {bindError ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {bindError}
          </Text>
        ) : null}

        <PillButton
          label={binding ? 'Verifying…' : 'Verify & bind village'}
          icon="shield"
          disabled={binding}
          stretch
          onPress={() => void submitBind()}
        />
      </View>
    </View>
  );
}

// ---------- progression history ----------

function ProgressionHistoryCard({ playerTag }: { playerTag: string }) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const pulse = useSkeletonPulse();

  const query = useQuery({
    queryKey: ['progression', playerTag] as const,
    queryFn: () => fetchProgressionSnapshots(playerTag),
    staleTime: 300_000,
    retry: false,
  });

  const snapshots = useMemo(
    () => (query.data ? [...query.data].reverse() : []),
    [query.data],
  );
  const delta = useMemo(
    () => (query.data ? computeProgressionDelta(query.data) : null),
    [query.data],
  );

  return (
    <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Progression snapshot history">
      <Text style={styles.eyebrow}>MY PROGRESSION</Text>
      {query.isPending ? (
        <View style={styles.skeletonRows}>
          <SkeletonBlock width="100%" height={14} pulse={pulse} />
          <SkeletonBlock width="92%" height={14} pulse={pulse} />
          <SkeletonBlock width="84%" height={14} pulse={pulse} />
        </View>
      ) : query.data && query.data.length < 2 ? (
        <View>
          <Text style={[base.body, styles.emptyNote]}>
            {query.data.length === 1
              ? 'Your first snapshot is recorded. New snapshots land when your metrics change on a visit, so the history grows as you play.'
              : 'Your snapshot history starts when your village is bound. Each visit with changed metrics records one row.'}
          </Text>
        </View>
      ) : (
        <View>
          {delta ? (
            <Text style={styles.deltaLine}>{formatProgressionSummary(delta)}</Text>
          ) : null}
          <View style={styles.tableHead}>
            <Text style={styles.tableHeadCell}>DATE</Text>
            <Text style={styles.tableHeadCellRight}>TH</Text>
            <Text style={styles.tableHeadCellRight}>RUSHED</Text>
            <Text style={styles.tableHeadCellRight}>HEROES</Text>
            <Text style={styles.tableHeadCellRight}>TROPHIES</Text>
            <Text style={styles.tableHeadCellRight}>WAR STARS</Text>
            <Text style={styles.tableHeadCellRight}>DONATED</Text>
          </View>
          <View style={styles.tableBody}>
            {snapshots.map((row) => (
              <ProgressionRow key={row.snapshotDate} row={row} />
            ))}
          </View>
          <Text style={styles.tableFoot}>
            Newest first · {snapshots.length} snapshots · max 90 kept per village
          </Text>
        </View>
      )}
    </View>
  );
}

interface ProgressionRowProps {
  row: {
    snapshotDate: string;
    townHallLevel: number;
    rushedPct: number | null;
    heroLevelsSum: number;
    trophies: number;
    warStars: number;
    donations: number;
  };
}

function ProgressionRow({ row }: ProgressionRowProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  return (
    <View style={styles.tableRow}>
      <Text style={styles.tableCell}>{formatShortDate(row.snapshotDate)}</Text>
      <Text style={styles.tableCellRight}>{row.townHallLevel}</Text>
      <Text style={styles.tableCellRight}>
        {row.rushedPct === null ? '–' : `${row.rushedPct.toFixed(1)}%`}
      </Text>
      <Text style={styles.tableCellRight}>{row.heroLevelsSum}</Text>
      <Text style={styles.tableCellRight}>{row.trophies}</Text>
      <Text style={styles.tableCellRight}>{row.warStars}</Text>
      <Text style={styles.tableCellRight}>{row.donations}</Text>
    </View>
  );
}

// ---------- watchlist tabs ----------

type WatchlistTab = 'bookmarks' | 'pairs';

function WatchlistCard() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const navigate = useNavigate();
  const watchlist = useWatchlist();
  const [tab, setTab] = useState<WatchlistTab>('bookmarks');

  const bookmarks = useMemo(
    () =>
      watchlist.entities.filter(
        (e) => e.kind === 'player_bookmark' || e.kind === 'clan_bookmark',
      ),
    [watchlist.entities],
  );
  const pairs = useMemo(
    () => watchlist.entities.filter((e) => e.kind === 'compare_pair'),
    [watchlist.entities],
  );

  return (
    <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Saved watchlist">
      <Text style={styles.eyebrow}>SAVED WATCHLIST</Text>

      <View style={styles.modeRow}>
        <WatchlistTabButton
          label={`Bookmarks (${bookmarks.length})`}
          active={tab === 'bookmarks'}
          onPress={() => setTab('bookmarks')}
          styles={styles}
        />
        <WatchlistTabButton
          label={`Compare pairs (${pairs.length})`}
          active={tab === 'pairs'}
          onPress={() => setTab('pairs')}
          styles={styles}
        />
      </View>

      {watchlist.syncing ? (
        <Text style={styles.syncNote}>Syncing your saved rows across devices…</Text>
      ) : null}

      <View style={styles.watchList}>
        {tab === 'bookmarks' ? (
          bookmarks.length === 0 ? (
            <EmptyInline
              title="No bookmarks yet"
              body="Tap the star on a player or clan to save it here. Bookmarks sync across devices while signed in."
            />
          ) : (
            bookmarks.map((entity) => (
              <BookmarkRow
                key={`${entity.kind}|${entity.targetKey}`}
                entity={entity}
                onRemove={() => void watchlist.removeSaved(entity.kind, entity.targetKey)}
                onOpen={(route) => navigate(route)}
              />
            ))
          )
        ) : pairs.length === 0 ? (
          <EmptyInline
            title="No saved matchups yet"
            body="Run a compare and tap Save matchup; the pair lands here as a one-tap rematch."
          />
        ) : (
          pairs.map((entity) => (
            <PairRow
              key={`${entity.kind}|${entity.targetKey}`}
              entity={entity}
              onRemove={() => void watchlist.removeSaved(entity.kind, entity.targetKey)}
              onOpen={(route) => navigate(route)}
            />
          ))
        )}
      </View>
    </View>
  );
}

function routeForBookmark(entity: SavedEntity): string {
  return entity.kind === 'clan_bookmark' ? clanRouteFor(entity.targetKey) : playerRouteFor(entity.targetKey);
}

function savedOnLabel(updatedAtMs: number): string {
  return formatShortDate(new Date(updatedAtMs).toISOString().slice(0, 10));
}

interface BookmarkRowProps {
  entity: SavedEntity;
  onRemove: () => void;
  onOpen: (route: string) => void;
}

function BookmarkRow({ entity, onRemove, onOpen }: BookmarkRowProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const route = routeForBookmark(entity);
  const isClan = entity.kind === 'clan_bookmark';

  return (
    <View style={styles.watchRow}>
      <Glyph name={isClan ? 'shield' : 'user'} size={14} color={theme.colors.textMuted} />
      <View style={styles.watchIdentity}>
        <Text style={styles.watchLabel} numberOfLines={1}>
          {entity.label ?? entity.targetKey}
        </Text>
        <Text style={styles.watchMeta} numberOfLines={1}>
          {isClan ? 'Clan' : 'Player'} · {entity.targetKey} · saved {savedOnLabel(entity.updatedAt)}
        </Text>
      </View>
      <View style={styles.watchActions}>
        <PillButton
          label="Open"
          variant="secondary"
          compact
          role="link"
          onPress={() => onOpen(route)}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${entity.label ?? entity.targetKey} from watchlist`}
          onPress={onRemove}
          style={({ pressed }) => [styles.removeButton, pressed && styles.removePressed]}
        >
          <Text style={styles.removeText}>Remove</Text>
        </Pressable>
      </View>
    </View>
  );
}

interface PairRowProps {
  entity: SavedEntity;
  onRemove: () => void;
  onOpen: (route: string) => void;
}

function PairRow({ entity, onRemove, onOpen }: PairRowProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const parsed = parseComparePairKey(entity.targetKey);
  const route = parsed
    ? `/compare/${parsed.mode}?a=${encodeURIComponent(parsed.tagA.replace('#', ''))}&b=${encodeURIComponent(parsed.tagB.replace('#', ''))}`
    : null;

  return (
    <View style={styles.watchRow}>
      <Glyph name="compare" size={14} color={theme.colors.textMuted} />
      <View style={styles.watchIdentity}>
        <Text style={styles.watchLabel} numberOfLines={1}>
          {entity.label ?? (parsed ? `${parsed.tagA} vs ${parsed.tagB}` : entity.targetKey)}
        </Text>
        <Text style={styles.watchMeta} numberOfLines={1}>
          {parsed ? (parsed.mode === 'clans' ? 'Clan matchup' : 'Player matchup') : 'Saved matchup'} ·
          saved {savedOnLabel(entity.updatedAt)}
        </Text>
      </View>
      <View style={styles.watchActions}>
        {route ? (
          <PillButton
            label="Re-run"
            variant="secondary"
            compact
            role="link"
            onPress={() => onOpen(route)}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove saved matchup ${entity.label ?? entity.targetKey}`}
          onPress={onRemove}
          style={({ pressed }) => [styles.removeButton, pressed && styles.removePressed]}
        >
          <Text style={styles.removeText}>Remove</Text>
        </Pressable>
      </View>
    </View>
  );
}

interface EmptyInlineProps {
  title: string;
  body: string;
}

function EmptyInline({ title, body }: EmptyInlineProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  return (
    <View style={styles.emptyInline}>
      <Text style={base.title}>{title}</Text>
      <Text style={[base.body, styles.emptyNote]}>{body}</Text>
    </View>
  );
}

interface WatchlistTabButtonProps {
  label: string;
  active: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createScreenStyles>;
}

function WatchlistTabButton({ label, active, onPress, styles }: WatchlistTabButtonProps) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.modeTab,
        active && styles.modeTabActive,
        pressed && styles.modeTabPressed,
      ]}
    >
      <Text style={[styles.modeTabText, active && styles.modeTabTextActive]}>{label}</Text>
    </Pressable>
  );
}

// ---------- styles ----------

function createScreenStyles(t: ThemeTokens) {
  const c = t.colors;
  return StyleSheet.create({
    header: {
      gap: t.spacing[1],
      marginBottom: t.spacing[4],
    },
    subtitle: {
      color: c.textSecondary,
    },
    noticeCard: {
      maxWidth: 520,
      gap: t.spacing[3],
      marginVertical: t.spacing[6],
    },
    noticeBody: {
      color: c.textSecondary,
    },
    noticeActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },

    panelGap: {
      marginBottom: t.spacing[5],
      gap: t.spacing[3],
    },

    accountRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: t.spacing[3],
    },
    accountIdentity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.spacing[3],
      flex: 1,
      minWidth: 200,
    },
    accountText: {
      gap: 2,
      flexShrink: 1,
    },
    accountMeta: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: t.spacing[2],
      paddingVertical: 4,
      borderRadius: t.radius.pill,
      borderWidth: 1,
      alignSelf: 'flex-start',
    },
    chipBound: {
      borderColor: c.accent,
      backgroundColor: c.accentSoft,
    },
    chipUnbound: {
      borderColor: c.panelBorderStrong,
      backgroundColor: c.fillQuiet,
    },
    chipText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
    },
    chipTextBound: {
      color: c.accentInk,
    },
    chipTextUnbound: {
      color: c.textMuted,
    },

    eyebrow: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      letterSpacing: 0.7,
      color: c.textMuted,
    },
    panelHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },
    managerNote: {
      color: c.textSecondary,
    },

    steps: {
      gap: t.spacing[2],
      padding: t.spacing[3],
      borderRadius: t.radius[2],
      backgroundColor: c.fillQuiet,
    },
    stepRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.spacing[2],
    },
    stepIndex: {
      width: 20,
      height: 20,
      borderRadius: t.radius.pill,
      borderWidth: 1,
      borderColor: c.panelBorderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepIndexText: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textSecondary,
    },
    stepText: {
      flex: 1,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      lineHeight: 18,
      color: c.textSecondary,
    },

    bindForm: {
      gap: t.spacing[3],
    },
    bindField: {
      gap: t.spacing[1],
    },
    fieldLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      letterSpacing: t.letterSpacing.micro,
      color: c.textMuted,
    },
    tagInput: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.md,
      color: c.textPrimary,
      backgroundColor: c.fillQuiet,
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderRadius: t.radius[2],
      paddingHorizontal: t.spacing[3],
      minHeight: t.layout.controlHeight,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },

    boundRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: t.spacing[3],
    },
    boundIdentity: {
      flex: 1,
      minWidth: 200,
      gap: 4,
    },
    boundActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },
    unbindRow: {
      flexDirection: 'row',
    },
    confirmBox: {
      gap: t.spacing[2],
      padding: t.spacing[3],
      borderRadius: t.radius[2],
      backgroundColor: c.dangerSoft,
    },
    confirmText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textPrimary,
      lineHeight: 20,
    },
    confirmRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },

    errorText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.danger,
    },

    skeletonRows: {
      gap: t.spacing[2],
    },
    emptyNote: {
      color: c.textSecondary,
      lineHeight: 20,
    },
    deltaLine: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textPrimary,
      lineHeight: 20,
    },

    tableHead: {
      flexDirection: 'row',
      gap: t.spacing[2],
      paddingBottom: t.spacing[2],
      borderBottomWidth: 1,
      borderBottomColor: c.hairline,
    },
    tableHeadCell: {
      flex: 2,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      letterSpacing: t.letterSpacing.micro,
      color: c.textMuted,
    },
    tableHeadCellRight: {
      flex: 1,
      textAlign: 'right',
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      letterSpacing: t.letterSpacing.micro,
      color: c.textMuted,
    },
    tableBody: {
      gap: 0,
    },
    tableRow: {
      flexDirection: 'row',
      gap: t.spacing[2],
      paddingVertical: t.spacing[2],
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.hairline,
    },
    tableCell: {
      flex: 2,
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    tableCellRight: {
      flex: 1,
      textAlign: 'right',
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    tableFoot: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
      marginTop: t.spacing[2],
    },

    modeRow: {
      flexDirection: 'row',
      gap: t.spacing[1],
      backgroundColor: c.fillQuiet,
      borderRadius: t.radius[1],
      padding: t.spacing[1],
    },
    modeTab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: t.layout.controlHeight,
      borderRadius: t.radius[1],
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    modeTabActive: {
      backgroundColor: c.panelRaised,
      borderWidth: 1,
      borderColor: c.panelBorder,
    },
    modeTabPressed: {
      opacity: 0.7,
    },
    modeTabText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
    },
    modeTabTextActive: {
      color: c.textPrimary,
      fontWeight: t.fontWeight.semibold,
    },
    syncNote: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
    },

    watchList: {
      gap: t.spacing[2],
    },
    watchRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.spacing[2],
      paddingVertical: t.spacing[2],
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.hairline,
    },
    watchIdentity: {
      flex: 1,
      minWidth: 180,
      gap: 2,
    },
    watchLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },
    watchMeta: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
    },
    watchActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.spacing[2],
    },
    removeButton: {
      minHeight: 36,
      justifyContent: 'center',
      paddingHorizontal: t.spacing[2],
      borderRadius: t.radius[1],
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    removeText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.danger,
    },
    removePressed: {
      opacity: 0.7,
    },

    emptyInline: {
      gap: t.spacing[2],
      padding: t.spacing[3],
      borderRadius: t.radius[2],
      backgroundColor: c.fillQuiet,
    },
  });
}

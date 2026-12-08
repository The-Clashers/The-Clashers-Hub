import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigate } from 'react-router';
import { useTheme, createBaseStyles, type ThemeTokens } from '../theme';
import { useAuth } from '../auth';
import { usePageMeta } from '../lib/page-meta';
import PillButton from '../components/PillButton';
import SkeletonBlock, { useSkeletonPulse } from '../components/SkeletonBlock';
import { useAccountProfile, useSaveAccountPreferences, useSaveCommunityStatsOptIn } from '../api/preferences';
import {
  clearCloudHistory,
  deleteAccount,
  downloadAccountExport,
  exportMyData,
  AccountDataError,
} from '../api/account';
import { clearLocalWatchlist } from '../lib/watchlist';
import {
  DEFAULT_ACCOUNT_PREFERENCES,
  ratioPairForTarget,
  targetFromRatioPair,
  type AccountPreferences,
  type ThemePreference,
  type VillagePreference,
} from '../lib/account-preferences';

// The settings screen (T-M5-7, FR-24, AC-14; docs/concept/
// 10-database-and-isr-architecture.md section 7.2.3). Four states designed
// (06 section 3): the unavailable notice, the loading skeleton, the
// unauthenticated prompt, and the success column: the persisted audit
// preferences (donation target ratio, default village view, theme), the
// community-stats opt-in toggle, and the self-service data rights controls
// (Export My Data as JSON, Clear Cloud History, Delete Account & Purge All
// Data) that AC-14 gates on.
//
// The theme control is the sync the card names: it drives the live
// ThemeProvider (which keeps its own localStorage copy) and stores the
// same choice in profiles.preferences, one control writing both stores.
// The data-rights panel links /terms, the backlink T-M5-8 deferred here.

const RATIO_HINT =
  'The given : received target the clan Needs Attention tab starts from. 1 : 1 means give as much as you receive.';

export default function SettingsScreen() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const navigate = useNavigate();
  const { status, session, user, signOut } = useAuth();
  const accessToken = session?.access_token ?? null;

  usePageMeta({
    title: 'Settings',
    description:
      'Your audit preferences, privacy toggle, and self-service data controls: export, clear, or delete.',
  });

  if (status === 'unavailable') {
    return (
      <View style={base.screen}>
        <View style={base.contentColumn}>
          <View style={[base.panelRaised, styles.noticeCard]}>
            <Text style={base.title}>Accounts are not configured</Text>
            <Text style={[base.body, styles.noticeBody]}>
              This build does not have a Supabase project linked, so account
              settings are unavailable. The rest of the site works without
              an account.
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
            <Text style={base.title}>Sign in to manage your settings</Text>
            <Text style={[base.body, styles.noticeBody]}>
              Preferences, the privacy toggle, and the data controls belong to
              your account. Looking up a clan or player needs no account.
            </Text>
            <View style={styles.noticeActions}>
              <PillButton label="Sign in" icon="user" onPress={() => navigate('/auth')} />
              <PillButton
                label="Read the data privacy notice"
                variant="ghost"
                role="link"
                arrow
                onPress={() => navigate('/terms')}
              />
            </View>
          </View>
        </View>
      </View>
    );
  }

  if (status === 'loading') {
    return <SettingsLoading />;
  }

  return (
    <View style={base.screen}>
      <View style={base.contentColumn}>
        <View style={styles.header}>
          <Text style={base.micro}>ACCOUNT</Text>
          <Text style={base.heading}>Settings</Text>
          <Text style={[base.caption, styles.subtitle]}>
            Preferences, privacy, and your data, all in your hands.
          </Text>
        </View>

        <PreferencesPanel userId={user?.id ?? null} />

        <PrivacyPanel userId={user?.id ?? null} />

        <DataRightsPanel accessToken={accessToken} signOut={signOut} />
      </View>
    </View>
  );
}

// ---------- loading ----------

function SettingsLoading() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const pulse = useSkeletonPulse();

  return (
    <View style={base.screen}>
      <View style={base.contentColumn}>
        <View style={styles.header}>
          <SkeletonBlock width={96} height={10} pulse={pulse} />
          <SkeletonBlock width={140} height={26} pulse={pulse} />
          <SkeletonBlock width="60%" height={12} pulse={pulse} />
        </View>
        <View style={[base.panelRaised, styles.panelGap]}>
          <SkeletonBlock width="40%" height={16} pulse={pulse} />
          <SkeletonBlock width="70%" height={12} pulse={pulse} />
          <SkeletonBlock width="50%" height={30} pulse={pulse} />
        </View>
        <View style={[base.panelRaised, styles.panelGap]}>
          <SkeletonBlock width="35%" height={16} pulse={pulse} />
          <SkeletonBlock width="80%" height={12} pulse={pulse} />
        </View>
      </View>
    </View>
  );
}

// ---------- audit preferences ----------

function PreferencesPanel({ userId }: { userId: string | null }) {
  const { theme, name: themeName, setName } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const pulse = useSkeletonPulse();
  const profileQuery = useAccountProfile(userId);
  const savePreferences = useSaveAccountPreferences(userId);

  // Drafts start from the stored row and reset when the row first arrives
  // (a change of the stored values on another device re-seeds an untouched
  // draft; once the visitor edits anything, the draft owns the control).
  const [draft, setDraft] = useState<AccountPreferences>(DEFAULT_ACCOUNT_PREFERENCES);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [givenDraft, setGivenDraft] = useState('1');
  const [receivedDraft, setReceivedDraft] = useState('1');

  useEffect(() => {
    const row = profileQuery.data?.preferences;
    if (!row || touched) return;
    setDraft(row);
    const pair = ratioPairForTarget(row.donationRatio);
    setGivenDraft(pair ? String(pair.given) : '1');
    setReceivedDraft(pair ? String(pair.received) : '1');
  }, [profileQuery.data, touched]);

  // The theme preference rides the live provider (tch.theme localStorage)
  // immediately; the stored copy joins it on save so both stores agree.
  const onChooseTheme = useCallback(
    (next: Exclude<ThemePreference, 'system'>) => {
      setName(next);
      setDraft((current) => ({ ...current, theme: next }));
      setTouched(true);
      setSavedNote(null);
    },
    [setName],
  );

  const onChooseVillage = useCallback((next: VillagePreference) => {
    setDraft((current) => ({ ...current, defaultVillage: next }));
    setTouched(true);
    setSavedNote(null);
  }, []);

  const applyRatio = useCallback((nextGiven: string, nextReceived: string) => {
    const given = Number.parseInt(nextGiven, 10);
    const received = Number.parseInt(nextReceived, 10);
    if (Number.isInteger(given) && Number.isInteger(received)) {
      const target = targetFromRatioPair(given, received);
      if (target !== null) {
        setDraft((current) => ({ ...current, donationRatio: target }));
      }
    }
    setTouched(true);
    setSavedNote(null);
  }, []);

  const onSave = useCallback(async () => {
    setSaveError(null);
    setSavedNote(null);
    setSaving(true);
    try {
      const result = await savePreferences(draft);
      if (result.ok) {
        setSavedNote('Preferences saved.');
        setTouched(false);
      } else {
        setSaveError(result.error ?? 'Could not save your preferences.');
      }
    } finally {
      setSaving(false);
    }
  }, [savePreferences, draft]);

  return (
    <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Audit preferences">
      <Text style={styles.eyebrow}>AUDIT PREFERENCES</Text>
      <Text style={[base.caption, styles.panelNote]}>
        Saved to your account, so your defaults travel across devices.
      </Text>

      {profileQuery.isPending ? (
        <View style={styles.skeletonRows}>
          <SkeletonBlock width="45%" height={30} pulse={pulse} />
          <SkeletonBlock width="60%" height={30} pulse={pulse} />
        </View>
      ) : (
        <View style={styles.prefList}>
          <View style={styles.prefRow}>
            <View style={styles.prefCopy}>
              <Text style={styles.prefLabel}>Default donation ratio</Text>
              <Text style={styles.prefHint}>{RATIO_HINT}</Text>
            </View>
            <View style={styles.ratioRow}>
              <TextInput
                value={givenDraft}
                onChangeText={(text) => {
                  setGivenDraft(text);
                  applyRatio(text, receivedDraft);
                }}
                accessibilityLabel="Donation ratio, given side"
                accessibilityHint="How many troops the target expects a member to give."
                keyboardType="numeric"
                maxLength={3}
                style={styles.ratioInput}
              />
              <Text style={styles.ratioColon} aria-hidden>
                :
              </Text>
              <TextInput
                value={receivedDraft}
                onChangeText={(text) => {
                  setReceivedDraft(text);
                  applyRatio(givenDraft, text);
                }}
                accessibilityLabel="Donation ratio, received side"
                accessibilityHint="For every this many troops received. Must be at least one."
                keyboardType="numeric"
                maxLength={3}
                style={styles.ratioInput}
              />
            </View>
          </View>

          <View style={styles.prefRow}>
            <View style={styles.prefCopy}>
              <Text style={styles.prefLabel}>Default village view</Text>
              <Text style={styles.prefHint}>
                The village your player detail opens on.
              </Text>
            </View>
            <View style={styles.segRow}>
              <SegButton
                label="Home Village"
                active={draft.defaultVillage === 'home'}
                onPress={() => onChooseVillage('home')}
                styles={styles}
              />
              <SegButton
                label="Builder Base"
                active={draft.defaultVillage === 'builderBase'}
                onPress={() => onChooseVillage('builderBase')}
                styles={styles}
              />
            </View>
          </View>

          <View style={styles.prefRow}>
            <View style={styles.prefCopy}>
              <Text style={styles.prefLabel}>Theme</Text>
              <Text style={styles.prefHint}>
                Applies immediately and saves with your preferences.
              </Text>
            </View>
            <View style={styles.segRow}>
              <SegButton
                label="Light"
                active={themeName === 'light'}
                onPress={() => onChooseTheme('light')}
                styles={styles}
              />
              <SegButton
                label="Dark"
                active={themeName === 'dark'}
                onPress={() => onChooseTheme('dark')}
                styles={styles}
              />
            </View>
          </View>
        </View>
      )}

      {saveError ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {saveError}
        </Text>
      ) : null}
      {savedNote ? (
        <Text style={styles.savedNote} accessibilityRole="text">
          {savedNote}
        </Text>
      ) : null}
      <PillButton
        label={saving ? 'Saving…' : 'Save preferences'}
        disabled={saving || profileQuery.isPending}
        onPress={() => void onSave()}
      />
    </View>
  );
}

// ---------- privacy toggle ----------

function PrivacyPanel({ userId }: { userId: string | null }) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const pulse = useSkeletonPulse();
  const profileQuery = useAccountProfile(userId);
  const saveOptIn = useSaveCommunityStatsOptIn(userId);

  const [optIn, setOptIn] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profileQuery.data) {
      setOptIn(profileQuery.data.showOnCommunityStats);
    }
  }, [profileQuery.data]);

  const onToggle = useCallback(async () => {
    const next = !optIn;
    setOptIn(next);
    setError(null);
    setSaving(true);
    try {
      const result = await saveOptIn(next);
      if (!result.ok) {
        setOptIn(!next);
        setError(result.error ?? 'Could not save this setting.');
      }
    } finally {
      setSaving(false);
    }
  }, [optIn, saveOptIn]);

  return (
    <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Privacy">
      <Text style={styles.eyebrow}>PRIVACY</Text>
      {profileQuery.isPending ? (
        <SkeletonBlock width="70%" height={30} pulse={pulse} />
      ) : (
        <View style={styles.toggleRow}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: optIn, disabled: saving }}
            accessibilityLabel="Include my bound village in anonymous Town Hall benchmark statistics"
            onPress={() => void onToggle()}
            disabled={saving}
            style={[styles.checkbox, optIn && styles.checkboxChecked, saving && styles.checkboxDisabled]}
          >
            {optIn ? <View style={styles.checkboxMark} /> : null}
          </Pressable>
          <View style={styles.prefCopy}>
            <Text style={styles.prefLabel}>
              Include my bound village in anonymous Town Hall benchmark statistics
            </Text>
            <Text style={styles.prefHint}>
              Only the audited Town Hall and rushed percentage feed the
              anonymous per-hall averages; never your name, tag, or email.
              Turning this off keeps your snapshots private.
            </Text>
          </View>
        </View>
      )}
      {error ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

// ---------- data rights ----------

function DataRightsPanel({
  accessToken,
  signOut,
}: {
  accessToken: string | null;
  signOut: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const navigate = useNavigate();

  const [exportBusy, setExportBusy] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const [clearNote, setClearNote] = useState<string | null>(null);
  const [clearError, setClearError] = useState<string | null>(null);

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const onExport = useCallback(async () => {
    setExportError(null);
    setExportNote(null);
    if (!accessToken) {
      setExportError('Your session expired. Sign in again to export your data.');
      return;
    }
    setExportBusy(true);
    try {
      const doc = await exportMyData(accessToken);
      downloadAccountExport(doc);
      setExportNote(
        `Exported your profile, ${doc.savedEntities.length} saved rows, and ${doc.progressionSnapshots.length} snapshots.`,
      );
    } catch (err) {
      setExportError(err instanceof AccountDataError ? err.message : 'Export failed. Try again.');
    } finally {
      setExportBusy(false);
    }
  }, [accessToken]);

  const onClear = useCallback(async () => {
    setClearError(null);
    setClearNote(null);
    if (!accessToken) {
      setClearError('Your session expired. Sign in again to clear your history.');
      return;
    }
    setClearBusy(true);
    try {
      await clearCloudHistory(accessToken);
      clearLocalWatchlist();
      setClearNote('Cloud history cleared on every device, and this browser mirror too.');
      setConfirmingClear(false);
    } catch (err) {
      setClearError(err instanceof AccountDataError ? err.message : 'Clearing failed. Try again.');
    } finally {
      setClearBusy(false);
    }
  }, [accessToken]);

  const onDelete = useCallback(async () => {
    setDeleteError(null);
    if (!accessToken) {
      setDeleteError('Your session expired. Sign in again to delete your account.');
      return;
    }
    setDeleteBusy(true);
    try {
      await deleteAccount(accessToken);
      clearLocalWatchlist();
      await signOut();
      navigate('/', { replace: true });
    } catch (err) {
      setDeleteError(err instanceof AccountDataError ? err.message : 'Deletion failed. Try again.');
    } finally {
      setDeleteBusy(false);
    }
  }, [accessToken, signOut, navigate]);

  return (
    <View style={[base.panelRaised, styles.panelGap]} accessibilityLabel="Your data">
      <Text style={styles.eyebrow}>YOUR DATA</Text>
      <Text style={[base.caption, styles.panelNote]}>
        Everything here is yours: export it, clear the history, or delete the
        account and every row that rides it. See the{' '}
        <Text
          accessibilityRole="link"
          accessibilityLabel="Terms & Data Privacy notice"
          onPress={() => navigate('/terms')}
          style={styles.termsLink}
        >
          Terms &amp; Data Privacy notice
        </Text>{' '}
        for the full inventory.
      </Text>

      <View style={styles.dataRow}>
        <View style={styles.dataCopy}>
          <Text style={styles.prefLabel}>Export My Data (JSON)</Text>
          <Text style={styles.prefHint}>
            One file: your profile, bound village, saved rows, and snapshot
            history.
          </Text>
        </View>
        <PillButton
          label={exportBusy ? 'Exporting…' : 'Export My Data'}
          icon="code"
          variant="secondary"
          disabled={exportBusy}
          onPress={() => void onExport()}
        />
      </View>
      {exportNote ? (
        <Text style={styles.savedNote} accessibilityRole="text">
          {exportNote}
        </Text>
      ) : null}
      {exportError ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {exportError}
        </Text>
      ) : null}

      <View style={styles.dataRow}>
        <View style={styles.dataCopy}>
          <Text style={styles.prefLabel}>Clear Cloud History</Text>
          <Text style={styles.prefHint}>
            Removes your saved bookmarks, compare pairs, and progression
            snapshots. Your account and village binding stay.
          </Text>
        </View>
        {confirmingClear ? (
          <View style={styles.confirmRow}>
            <PillButton
              label="Yes, clear it"
              variant="secondary"
              disabled={clearBusy}
              onPress={() => void onClear()}
            />
            <PillButton
              label="Cancel"
              variant="ghost"
              disabled={clearBusy}
              onPress={() => setConfirmingClear(false)}
            />
          </View>
        ) : (
          <PillButton
            label="Clear Cloud History"
            variant="ghost"
            onPress={() => setConfirmingClear(true)}
          />
        )}
      </View>
      {clearNote ? (
        <Text style={styles.savedNote} accessibilityRole="text">
          {clearNote}
        </Text>
      ) : null}
      {clearError ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {clearError}
        </Text>
      ) : null}

      <View style={[styles.dataRow, styles.dangerRow]}>
        <View style={styles.dataCopy}>
          <Text style={[styles.prefLabel, styles.dangerLabel]}>Delete Account &amp; Purge All Data</Text>
          <Text style={styles.prefHint}>
            Permanently deletes your account, bound village, saved rows, and
            snapshots. There is no undo after this.
          </Text>
        </View>
        {confirmingDelete ? (
          <View style={styles.confirmColumn}>
            <Text style={styles.confirmDangerText}>
              This removes every row tied to your account. Are you sure?
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm deletion, purge all data permanently"
                onPress={() => void onDelete()}
                disabled={deleteBusy}
                style={({ pressed }) => [
                  styles.dangerButton,
                  pressed && styles.dangerPressed,
                  deleteBusy && styles.dangerDisabled,
                ]}
              >
                <Text style={styles.dangerButtonText}>
                  {deleteBusy ? 'Deleting…' : 'Yes, delete everything'}
                </Text>
              </Pressable>
              <PillButton
                label="Cancel"
                variant="ghost"
                disabled={deleteBusy}
                onPress={() => setConfirmingDelete(false)}
              />
            </View>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete account and purge all data"
            onPress={() => setConfirmingDelete(true)}
            style={({ pressed }) => [styles.dangerButton, pressed && styles.dangerPressed]}
          >
            <Text style={styles.dangerButtonText}>Delete Account &amp; Purge All Data</Text>
          </Pressable>
        )}
      </View>
      {deleteError ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {deleteError}
        </Text>
      ) : null}
    </View>
  );
}

// ---------- shared bits ----------

interface SegButtonProps {
  label: string;
  active: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createScreenStyles>;
}

function SegButton({ label, active, onPress, styles }: SegButtonProps) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.segTab,
        active && styles.segTabActive,
        pressed && styles.segTabPressed,
      ]}
    >
      <Text style={[styles.segTabText, active && styles.segTabTextActive]}>{label}</Text>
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
    eyebrow: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      letterSpacing: 0.7,
      color: c.textMuted,
    },
    panelNote: {
      color: c.textSecondary,
    },
    termsLink: {
      // accentInk, not accent: the raw gold token reads under the AA floor
      // on the light panel; accentInk is the legible-gold token (07 section
      // 2.1, the same call the /auth consent link makes).
      color: c.accentInk,
      textDecorationLine: 'underline',
    },

    skeletonRows: {
      gap: t.spacing[2],
    },

    prefList: {
      gap: t.spacing[4],
    },
    prefRow: {
      gap: t.spacing[2],
    },
    prefCopy: {
      flex: 1,
      minWidth: 220,
      gap: t.spacing[1],
    },
    prefLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },
    prefHint: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
      lineHeight: 16,
    },

    ratioRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.spacing[2],
    },
    ratioInput: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.md,
      color: c.textPrimary,
      backgroundColor: c.fillQuiet,
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderRadius: t.radius[2],
      paddingHorizontal: t.spacing[3],
      minWidth: 64,
      minHeight: t.layout.controlHeight,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    ratioColon: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.md,
      color: c.textSecondary,
    },

    segRow: {
      flexDirection: 'row',
      gap: t.spacing[1],
      backgroundColor: c.fillQuiet,
      borderRadius: t.radius[1],
      padding: t.spacing[1],
    },
    segTab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: t.layout.controlHeight,
      borderRadius: t.radius[1],
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    segTabActive: {
      backgroundColor: c.panelRaised,
      borderWidth: 1,
      borderColor: c.panelBorder,
    },
    segTabPressed: {
      opacity: 0.7,
    },
    segTabText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
    },
    segTabTextActive: {
      color: c.textPrimary,
      fontWeight: t.fontWeight.semibold,
    },

    checkbox: {
      width: 20,
      height: 20,
      borderRadius: t.radius[1],
      borderWidth: 1.5,
      borderColor: c.panelBorderStrong,
      marginTop: t.spacing[1],
      alignItems: 'center',
      justifyContent: 'center',
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    checkboxChecked: {
      borderColor: c.accent,
      backgroundColor: c.accent,
    },
    checkboxDisabled: {
      opacity: 0.5,
    },
    checkboxMark: {
      width: 8,
      height: 8,
      borderRadius: 1,
      backgroundColor: c.textOnAccent,
    },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.spacing[2],
    },

    dataRow: {
      gap: t.spacing[2],
      paddingBottom: t.spacing[2],
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.hairline,
    },
    dataCopy: {
      flex: 1,
      minWidth: 220,
      gap: t.spacing[1],
    },
    dangerRow: {
      borderBottomWidth: 0,
    },
    dangerLabel: {
      color: c.danger,
    },
    confirmRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },
    confirmColumn: {
      flex: 1,
      minWidth: 220,
      gap: t.spacing[2],
    },
    confirmDangerText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.danger,
      lineHeight: 20,
    },
    dangerButton: {
      alignSelf: 'flex-start',
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[4],
      paddingVertical: t.spacing[1],
      borderRadius: t.radius.pill,
      borderWidth: 1,
      borderColor: c.danger,
      backgroundColor: c.dangerSoft,
      alignItems: 'center',
      justifyContent: 'center',
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    dangerPressed: {
      opacity: 0.8,
    },
    dangerDisabled: {
      opacity: 0.5,
    },
    dangerButtonText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.danger,
    },

    errorText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.danger,
    },
    savedNote: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.success,
    },
  });
}

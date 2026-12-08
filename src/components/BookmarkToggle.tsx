import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme, type ThemeTokens } from '../theme';
import Glyph from './Glyph';

// The star/bookmark toggle (T-M5-6, FR-22, 07 section 4). One control seats
// on PlayerScreen, ClanScreen, and CompareScreen: the star glyph the kit
// already owns (filled, the rating mark), a quiet ghost pill while unsaved,
// and the accent-soft gold state once saved — the same quiet-to-saved
// chromatic move BoundVillageShortcut's pill makes.
//
// The component owns only the rendering and the a11y state (checked, the
// toggle semantics the mode tabs' selected pattern adapts); the caller owns
// the saved state and the toggle action through useWatchlist, so the
// control stays dumb and testable by inspection.

export interface BookmarkToggleProps {
  /** Whether the entity is on the watchlist right now. */
  saved: boolean;
  onPress: () => void;
  /** True while the underlying save/remove round-trip runs (the pill dims
   * and ignores presses). */
  busy?: boolean;
  /** The unsaved pill's label; defaults to "Save to Watchlist". */
  label?: string;
  /** The saved pill's label; defaults to "Saved". */
  savedLabel?: string;
  /** The cloud write's failure copy (the 25-bookmark cap), shown as a quiet
   * warning line under the pill. */
  error?: string | null;
  /** The accessibility label naming what is being starred. */
  accessibilityLabel?: string;
}

export default function BookmarkToggle({
  saved,
  onPress,
  busy = false,
  label = 'Save to Watchlist',
  savedLabel = 'Saved',
  error = null,
  accessibilityLabel,
}: BookmarkToggleProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const a11yLabel =
    accessibilityLabel ?? (saved ? `Remove ${label} from watchlist` : `${label}`);

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ checked: saved, disabled: busy }}
        accessibilityLabel={a11yLabel}
        onPress={onPress}
        disabled={busy}
        style={({ pressed }) => [
          styles.pill,
          saved ? styles.pillSaved : null,
          pressed && (saved ? styles.pillSavedPressed : styles.pillPressed),
          busy && styles.pillBusy,
        ]}
      >
        <Glyph
          name="star"
          size={13}
          color={saved ? theme.colors.accent : theme.colors.textSecondary}
        />
        <Text style={saved ? styles.labelSaved : styles.label}>{saved ? savedLabel : label}</Text>
      </Pressable>
      {error ? (
        <Text style={styles.errorLine} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function createStyles(theme: ThemeTokens) {
  return StyleSheet.create({
    wrap: {
      alignSelf: 'flex-start',
      gap: 4,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 6,
      minHeight: theme.layout.controlHeight,
      borderRadius: theme.radius.pill,
      borderWidth: 1,
      borderColor: theme.colors.panelBorderStrong,
      backgroundColor: 'transparent',
      outlineColor: theme.colors.focusRing,
      outlineOffset: theme.layout.focusRingOffset,
    },
    pillSaved: {
      borderColor: theme.colors.accent,
      backgroundColor: theme.colors.accentSoft,
    },
    pillPressed: {
      backgroundColor: theme.colors.panel,
    },
    pillSavedPressed: {
      opacity: 0.85,
    },
    pillBusy: {
      opacity: 0.5,
    },
    label: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.xs,
      fontWeight: theme.fontWeight.semibold,
      color: theme.colors.textPrimary,
      letterSpacing: 0.2,
    },
    labelSaved: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.xs,
      fontWeight: theme.fontWeight.semibold,
      color: theme.colors.accent,
      letterSpacing: 0.2,
    },
    errorLine: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.xs,
      color: theme.colors.warning,
    },
  });
}

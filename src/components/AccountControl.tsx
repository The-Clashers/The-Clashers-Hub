import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigate } from 'react-router';
import { useTheme } from '../theme';
import { useAuth } from '../auth';

// The NavBar's account control (FR-20, SR-23). Sits beside ThemeToggle in the
// links row and reads the auth session through useAuth:
// - loading / unavailable: renders nothing, so the bar stays quiet while the
//   session is resolving and stays clear when Supabase is not configured.
// - unauthenticated: a "Sign in" link to /auth.
// - authenticated: the display name (truncated) as a link to /profile plus a
//   "Sign out" button. /profile is the designed destination (03 section 2,
//   T-M5-7); the link target is correct, the screen lands in a later card.
//
// The control follows the nav link family: borderless pressables at the
// control-height floor with the gold focus ring, not a second pill chrome
// next to the theme toggle.

const NAME_MAX = 16;

function truncateName(name: string): string {
  const value = name.trim();
  if (value.length <= NAME_MAX) return value;
  return value.slice(0, NAME_MAX - 1) + '\u2026';
}

export interface AccountControlProps {
  /** Compact seating on the stacked (mobile) nav row. */
  dense?: boolean;
}

export default function AccountControl({ dense = false }: AccountControlProps) {
  const { theme } = useTheme();
  const navigate = useNavigate();
  const { status, displayName, signOut } = useAuth();
  const styles = useMemo(() => createStyles(theme, dense), [theme, dense]);

  if (status === 'loading' || status === 'unavailable') {
    return null;
  }

  if (status === 'unauthenticated') {
    return (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Sign in"
        onPress={() => navigate('/auth')}
        style={({ pressed }) => [styles.control, pressed && styles.controlPressed]}
      >
        <Text style={styles.text} numberOfLines={1}>
          Sign in
        </Text>
      </Pressable>
    );
  }

  const name = truncateName(displayName ?? 'Account');
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Profile"
        onPress={() => navigate('/profile')}
        style={({ pressed }) => [styles.control, pressed && styles.controlPressed]}
      >
        <Text style={styles.text} numberOfLines={1}>
          {name}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        onPress={() => void signOut()}
        style={({ pressed }) => [styles.control, styles.signOut, pressed && styles.controlPressed]}
      >
        <Text style={styles.text} numberOfLines={1}>
          Sign out
        </Text>
      </Pressable>
    </View>
  );
}

function createStyles(t: ReturnType<typeof useTheme>['theme'], dense: boolean) {
  const c = t.colors;
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[1],
      flexShrink: 0,
    },
    control: {
      paddingHorizontal: dense ? t.spacing[2] : t.spacing[3],
      minHeight: t.layout.controlHeight,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: t.radius[1],
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
      flexShrink: 0,
    },
    controlPressed: {
      opacity: 0.7,
    },
    signOut: {
      // quieter than the name link: the destructive-leaning secondary action.
      opacity: 0.85,
    },
    text: {
      fontFamily: t.fontFamily.sans,
      fontSize: dense ? t.fontSize.xs : t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
    },
  });
}

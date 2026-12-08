import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocation, useNavigate } from 'react-router';
import { useTheme } from '../theme';
import { useAuth } from '../auth';
import Glyph from './Glyph';

// The NavBar's account control (FR-20, SR-23). Sits beside ThemeToggle in the
// links row and reads the auth session through useAuth:
// - loading / unavailable: renders nothing, so the bar stays quiet while the
//   session is resolving and stays clear when Supabase is not configured.
// - unauthenticated: a "Sign in" pill with an SVG icon linking to /auth.
// - authenticated: the display name ("Account" fallback) pill with an account
//   SVG icon linking to /profile plus a styled "Sign out" button with an SVG
//   icon.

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
  const location = useLocation();
  const { status, displayName, signOut } = useAuth();
  const styles = useMemo(() => createStyles(theme, dense), [theme, dense]);
  const iconSize = dense ? 13 : 14;

  if (status === 'loading' || status === 'unavailable') {
    return null;
  }

  if (status === 'unauthenticated') {
    const authActive = location.pathname.startsWith('/auth');
    return (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Sign in"
        aria-current={authActive ? 'page' : undefined}
        onPress={() => navigate('/auth')}
        style={({ pressed }) => [styles.control, styles.signInBtn, pressed && styles.controlPressed]}
      >
        <View style={styles.inner}>
          <Glyph name="sign-in" size={iconSize} color={theme.colors.accentInk} />
          <Text style={styles.signInText} numberOfLines={1}>
            Sign in
          </Text>
        </View>
      </Pressable>
    );
  }

  const name = truncateName(displayName ?? 'Account');
  const profileActive = location.pathname.startsWith('/profile');
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Account profile"
        aria-current={profileActive ? 'page' : undefined}
        onPress={() => navigate('/profile')}
        style={({ pressed }) => [
          styles.control,
          styles.accountBtn,
          profileActive && styles.accountBtnActive,
          pressed && styles.controlPressed,
        ]}
      >
        <View style={styles.inner}>
          <Glyph
            name="account"
            size={iconSize}
            color={profileActive ? theme.colors.accentInk : theme.colors.textPrimary}
          />
          <Text style={styles.accountText} numberOfLines={1}>
            {name}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        onPress={() => void signOut()}
        style={({ pressed }) => [styles.control, styles.signOutBtn, pressed && styles.controlPressed]}
      >
        <View style={styles.inner}>
          <Glyph name="sign-out" size={iconSize} color={theme.colors.danger} />
          <Text style={styles.signOutText} numberOfLines={1}>
            Sign out
          </Text>
        </View>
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
      columnGap: t.spacing[2],
      flexShrink: 0,
    },
    control: {
      paddingHorizontal: dense ? t.spacing[2] : t.spacing[3],
      minHeight: dense ? 34 : 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: t.radius.pill,
      borderWidth: 1,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
      flexShrink: 0,
    },
    inner: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[1],
      minWidth: 0,
    },
    controlPressed: {
      opacity: 0.75,
    },
    signInBtn: {
      backgroundColor: c.accentSoft,
      borderColor: c.accent,
    },
    signInText: {
      fontFamily: t.fontFamily.sans,
      fontSize: dense ? t.fontSize.xs : t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.accentInk,
    },
    accountBtn: {
      backgroundColor: c.panelRaised,
      borderColor: c.panelBorderStrong,
    },
    accountBtnActive: {
      borderColor: c.accent,
    },
    accountText: {
      fontFamily: t.fontFamily.sans,
      fontSize: dense ? t.fontSize.xs : t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },
    signOutBtn: {
      backgroundColor: c.dangerSoft,
      borderColor: c.panelBorder,
    },
    signOutText: {
      fontFamily: t.fontFamily.sans,
      fontSize: dense ? t.fontSize.xs : t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.danger,
    },
  });
}

import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme, type ThemeTokens } from '../theme';
import Glyph from './Glyph';

export interface VerifiedOwnerBadgeProps {
  /** Optional accessible label override. */
  accessibilityLabel?: string;
}

/**
 * Compact shield pill indicating that a player tag has a verified 1:1 owner
 * bound via Clash of Clans' official /verifytoken handshake (T-M5-5, FR-21).
 */
export default function VerifiedOwnerBadge({
  accessibilityLabel = 'Verified Owner',
}: VerifiedOwnerBadgeProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.badge} accessibilityLabel={accessibilityLabel}>
      <Glyph name="shield" size={12} color={theme.colors.success} />
      <Text style={styles.label}>Verified Owner</Text>
    </View>
  );
}

function createStyles(theme: ThemeTokens) {
  return StyleSheet.create({
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: theme.radius.pill,
      borderWidth: 1,
      borderColor: theme.colors.success,
      backgroundColor: theme.colors.successSoft,
    },
    label: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.xs,
      fontWeight: theme.fontWeight.semibold,
      color: theme.colors.success,
      letterSpacing: 0.2,
    },
  });
}

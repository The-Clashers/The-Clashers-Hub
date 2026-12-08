import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme, createBaseStyles, type ThemeTokens } from '../theme';
import {
  formatProgressionSummary,
  formatShortDate,
  type ProgressionDelta,
} from '../lib/progression-delta';

// The 30-day progression delta banner (T-M5-6, FR-22; 10 section 7.1 row
// "/player/:tag" upgrade 3). A quiet raised panel under the rushed analysis
// card on the owner's own bound village: the summary sentence the pure
// calculator formats ("30-Day Delta: Rushed deficit improved by 2.4 pts ·
// Hero levels +14") and a muted footer naming the exact range and snapshot
// count the numbers came from.
//
// The banner renders only when the caller passes a delta (the screen's
// >= 2 snapshots gate and the owner check live there); it is pure display
// over the computed data, no fetching of its own.

export interface ProgressionDeltaBannerProps {
  delta: ProgressionDelta;
}

export default function ProgressionDeltaBanner({ delta }: ProgressionDeltaBannerProps) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);

  const range = `${formatShortDate(delta.fromDate)} to ${formatShortDate(delta.toDate)}`;
  const footer =
    delta.snapshotCount > 2 ? `${range} · ${delta.snapshotCount} snapshots` : range;

  return (
    <View style={[base.panelRaised, styles.panel]} accessibilityLabel="Progression delta">
      <Text style={styles.eyebrow}>MY PROGRESSION</Text>
      <Text style={styles.summary}>{formatProgressionSummary(delta)}</Text>
      <Text style={styles.footer}>{footer}</Text>
    </View>
  );
}

function createStyles(theme: ThemeTokens) {
  return StyleSheet.create({
    panel: {
      gap: 4,
      padding: theme.spacing[4],
    },
    eyebrow: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.xs,
      fontWeight: theme.fontWeight.semibold,
      color: theme.colors.textMuted,
      letterSpacing: 0.7,
    },
    summary: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.sm,
      fontWeight: theme.fontWeight.medium,
      color: theme.colors.textPrimary,
      lineHeight: 20,
    },
    footer: {
      fontFamily: theme.fontFamily.mono,
      fontSize: theme.fontSize.xs,
      color: theme.colors.textMuted,
    },
  });
}

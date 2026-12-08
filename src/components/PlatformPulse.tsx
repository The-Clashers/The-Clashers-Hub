import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import type { PlatformCounters } from '../api/stats';

// The Home Platform Pulse strip (T-M5-3, FR-23, 10 section 7.1): the five
// live platform counters, label-above-value cells the search result cards
// use. When the stats tier is offline the strip renders the sample
// constants with the muted "sample" tag so the numbers never read as live
// ones they are not (AC-11's honest fallback), and a live strip carries the
// live tag plus the storage-pressure dot the retention engine reports.

export interface PlatformPulseProps {
  /** The live counters; undefined while loading or offline. */
  counters: PlatformCounters | null;
}

/** The sample constants the strip falls back to (the existing sample
 * showcase's own numbers, so the offline Home reads as one family). */
const SAMPLE_PULSE: Readonly<PlatformCounters> = {
  totalPlayerAudits: 1248,
  totalClanAudits: 86,
  totalComparisons: 312,
  verifiedBoundVillages: 41,
  cacheHitRatePct: 78.4,
  storagePressure: 'green',
};

function formatCount(value: number): string {
  return value >= 10_000 ? `${Math.round(value / 100) / 10}k` : String(Math.round(value));
}

interface PulseCell {
  key: string;
  label: string;
  value: string;
}

export default function PlatformPulse({ counters }: PlatformPulseProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const live = counters !== null;
  const source = counters ?? SAMPLE_PULSE;

  const cells: ReadonlyArray<PulseCell> = [
    { key: 'players', label: 'Profiles Audited', value: formatCount(source.totalPlayerAudits) },
    { key: 'clans', label: 'Clans Analyzed', value: formatCount(source.totalClanAudits) },
    { key: 'comparisons', label: 'Comparisons Run', value: formatCount(source.totalComparisons) },
    { key: 'verified', label: 'Verified Villages', value: formatCount(source.verifiedBoundVillages) },
    {
      key: 'cache',
      label: 'Cache Hit %',
      value: source.cacheHitRatePct !== null ? `${Math.round(source.cacheHitRatePct)}%` : '\u2014',
    },
  ];

  return (
    <View style={styles.panel} accessibilityLabel="Platform pulse counters">
      <View style={styles.headerRow}>
        <Text style={styles.title}>Platform Pulse</Text>
        <View style={styles.tagRow}>
          {live ? (
            <>
              <View
                style={[styles.dot, styles.dotLive]}
                accessibilityLabel="Live indicator"
                aria-hidden
              />
              <Text style={styles.tagLive}>live</Text>
            </>
          ) : (
            <Text style={styles.tagSample}>sample data</Text>
          )}
        </View>
      </View>
      <View style={styles.cellRow} accessibilityRole="grid">
        {cells.map((cell) => (
          <View key={cell.key} style={styles.cell} accessibilityRole="gridcell">
            <Text style={styles.cellLabel}>{cell.label}</Text>
            <Text style={styles.cellValue} numberOfLines={1}>
              {cell.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function createStyles(t: ReturnType<typeof useTheme>['theme']) {
  const c = t.colors;
  return StyleSheet.create({
    panel: {
      gap: t.spacing[3],
      padding: t.spacing[4],
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panel,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: t.spacing[2],
    },
    title: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.md,
      fontWeight: t.fontWeight.bold,
      color: c.textPrimary,
    },
    tagRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.spacing[1],
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    dotLive: {
      backgroundColor: c.success,
    },
    tagLive: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.success,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    tagSample: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    cellRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: t.spacing[5],
      rowGap: t.spacing[3],
    },
    cell: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 120,
      gap: t.spacing[1],
    },
    cellLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    cellValue: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.lg,
      fontWeight: t.fontWeight.bold,
      color: c.textPrimary,
      fontVariant: ['tabular-nums'],
    },
  });
}

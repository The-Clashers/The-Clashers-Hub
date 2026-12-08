import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { clanRouteFor, playerRouteFor } from '../lib/tag';
import { linkEnterActivation } from '../lib/link-activation';
import type { TrendingEntity } from '../api/stats';

// The Trending Audited strip (T-M5-3, 10 section 7.1): quick-jump chips to
// the most-audited clans and players from /api/stats' trending lists. The
// Home renders it as its own section; the clans search renders the clans
// half as the pre-search "Popular & Recently Audited" panel. Each chip is
// a link whose label reads the whole chip, the house link contract.

export interface TrendingStripProps {
  /** The trending clans, or an empty list when offline. */
  clans: ReadonlyArray<TrendingEntity>;
  /** The trending players, or an empty list when offline. */
  players: ReadonlyArray<TrendingEntity>;
  /** Which halves to render; Home shows both, the clans search shows
   * clans only. */
  show?: 'both' | 'clans';
  /** The section title; the callers' own phrasing. */
  title: string;
  /** The muted caption under the title. */
  caption?: string;
  /** Fired with the tapped entity's tag and which list it came from so
   * the caller owns the route (both tag shapes wear a leading #). */
  onSelect: (tag: string, kind: 'player' | 'clan') => void;
}

export default function TrendingStrip({
  clans,
  players,
  show = 'both',
  title,
  caption,
  onSelect,
}: TrendingStripProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const halves: Array<{ key: string; label: string; entities: ReadonlyArray<TrendingEntity> }> = [];
  if (show === 'both' || show === 'clans') {
    halves.push({ key: 'clans', label: 'Most audited clans', entities: clans });
  }
  if (show === 'both') {
    halves.push({ key: 'players', label: 'Most audited players', entities: players });
  }

  const visible = halves.filter((half) => half.entities.length > 0);
  if (visible.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      </View>
      {visible.map((half) => (
        <View key={half.key} style={styles.half}>
          <Text style={styles.halfLabel}>{half.label}</Text>
          <View style={styles.chipRow}>
            {half.entities.map((entity) => (
              <TrendingChip
                key={`${half.key}:${entity.tag}`}
                entity={entity}
                kind={half.key === 'players' ? 'player' : 'clan'}
                onPress={() => onSelect(entity.tag, half.key === 'players' ? 'player' : 'clan')}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function TrendingChip({
  entity,
  kind,
  onPress,
}: {
  entity: TrendingEntity;
  kind: 'player' | 'clan';
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${kind === 'player' ? 'Player' : 'Clan'} ${entity.name}, ${entity.viewCount} audits`}
      accessibilityHint="Opens this entity's detail screen."
      onPress={onPress}
      onKeyDown={linkEnterActivation(onPress)}
      style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
    >
      <Text style={styles.chipName} numberOfLines={1}>
        {entity.name}
      </Text>
      <Text style={styles.chipCount} numberOfLines={1}>
        {entity.viewCount} audits
      </Text>
    </Pressable>
  );
}

/** The route one trending entity opens: the player screen for a player,
 * the clan screen for a clan. The kind comes from the list the entity
 * rode in on, not the tag shape (both wear the leading #). */
export function trendingRouteFor(tag: string, kind: 'player' | 'clan'): string {
  return kind === 'player' ? playerRouteFor(tag) : clanRouteFor(tag);
}

function createStyles(t: ReturnType<typeof useTheme>['theme']) {
  const c = t.colors;
  return StyleSheet.create({
    wrap: {
      gap: t.spacing[3],
    },
    header: {
      gap: 2,
    },
    title: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.md,
      fontWeight: t.fontWeight.bold,
      color: c.textPrimary,
    },
    caption: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      color: c.textSecondary,
    },
    half: {
      gap: t.spacing[2],
    },
    halfLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },
    chip: {
      gap: 2,
      paddingHorizontal: t.spacing[3],
      paddingVertical: t.spacing[2],
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panelRaised,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
      minWidth: 110,
      maxWidth: 260,
    },
    chipPressed: {
      backgroundColor: c.panel,
      borderColor: c.panelBorderStrong,
    },
    chipName: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },
    chipCount: {
      fontFamily: t.fontFamily.sans,
      fontSize: 11,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },
  });
}

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth';
import { clanRouteFor, playerRouteFor } from '../lib/tag';
import { useTheme, createBaseStyles, type ThemeTokens } from '../theme';
import Glyph from './Glyph';
import PillButton from './PillButton';
import VerifiedOwnerBadge from './VerifiedOwnerBadge';

export interface BoundVillageShortcutProps {
  variant: 'card' | 'pill';
  /** For 'pill' variant: 'player' uses linked playerTag; 'clan' uses linked clanTag. */
  targetKind?: 'player' | 'clan';
  /** Custom label for 'pill' variant. */
  label?: string;
  /** Optional click handler for 'pill' variant (defaults to navigating to /player/:tag or /clan/:tag). */
  onSelectTag?: (tag: string) => void;
}

/**
 * Renders the signed-in user's 1:1 bound Clash of Clans village shortcut
 * (T-M5-5, FR-21, AC-13). Returns null when signed out or unbound.
 */
export default function BoundVillageShortcut({
  variant,
  targetKind = 'player',
  label,
  onSelectTag,
}: BoundVillageShortcutProps) {
  const { linkedAccount } = useAuth();
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigate = useNavigate();

  if (!linkedAccount) return null;

  if (variant === 'pill') {
    const targetTag =
      targetKind === 'clan' ? linkedAccount.clanTag : linkedAccount.playerTag;
    if (!targetTag) return null;

    const targetName =
      targetKind === 'clan'
        ? (linkedAccount.clanName ?? targetTag)
        : linkedAccount.playerName;
    const buttonLabel =
      label ??
      (targetKind === 'clan' ? 'Use My Bound Clan' : 'Use My Bound Village');

    const handlePress = () => {
      if (onSelectTag) {
        onSelectTag(targetTag);
      } else {
        navigate(
          targetKind === 'clan'
            ? clanRouteFor(targetTag)
            : playerRouteFor(targetTag),
        );
      }
    };

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${buttonLabel}: ${targetName} (${targetTag})`}
        onPress={handlePress}
        style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
      >
        <Glyph name="shield" size={13} color={theme.colors.accent} />
        <Text style={styles.pillLabel}>{buttonLabel}</Text>
        <Text style={styles.pillMeta} numberOfLines={1}>
          {targetTag} · {targetName}
        </Text>
      </Pressable>
    );
  }

  return (
    <View
      style={[base.panelRaised, styles.card]}
      accessibilityLabel={`My Bound Village: ${linkedAccount.playerName}`}
    >
      <View style={styles.cardLeft}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardEyebrow}>MY BOUND VILLAGE</Text>
          <VerifiedOwnerBadge />
        </View>
        <Text style={styles.cardName} numberOfLines={1}>
          {linkedAccount.playerName}
        </Text>
        <Text style={styles.cardMeta} numberOfLines={1}>
          {linkedAccount.playerTag} · TH {linkedAccount.townHallLevel}
          {linkedAccount.clanName ? ` · ${linkedAccount.clanName}` : ''}
        </Text>
      </View>

      <View style={styles.cardActions}>
        <PillButton
          label="Audit My Village"
          icon="user"
          variant="primary"
          onPress={() => navigate(playerRouteFor(linkedAccount.playerTag))}
        />
        {linkedAccount.clanTag ? (
          <PillButton
            label="Open My Clan"
            icon="shield"
            variant="ghost"
            onPress={() => navigate(clanRouteFor(linkedAccount.clanTag!))}
          />
        ) : null}
      </View>
    </View>
  );
}

function createStyles(theme: ThemeTokens) {
  return StyleSheet.create({
    card: {
      padding: theme.spacing[4],
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: theme.spacing[3],
    },
    cardLeft: {
      flex: 1,
      minWidth: 220,
      gap: 4,
    },
    cardTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: theme.spacing[2],
    },
    cardEyebrow: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.xs,
      fontWeight: theme.fontWeight.semibold,
      color: theme.colors.textMuted,
      letterSpacing: 0.7,
    },
    cardName: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.lg,
      fontWeight: theme.fontWeight.bold,
      color: theme.colors.textPrimary,
    },
    cardMeta: {
      fontFamily: theme.fontFamily.mono,
      fontSize: theme.fontSize.xs,
      color: theme.colors.textMuted,
    },
    cardActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: theme.spacing[2],
    },
    pill: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: theme.radius.pill,
      borderWidth: 1,
      borderColor: theme.colors.accent,
      backgroundColor: theme.colors.accentSoft,
      maxWidth: '100%',
    },
    pillPressed: {
      opacity: 0.85,
    },
    pillLabel: {
      fontFamily: theme.fontFamily.sans,
      fontSize: theme.fontSize.xs,
      fontWeight: theme.fontWeight.semibold,
      color: theme.colors.accent,
    },
    pillMeta: {
      fontFamily: theme.fontFamily.mono,
      fontSize: theme.fontSize.xs,
      color: theme.colors.textMuted,
      flexShrink: 1,
    },
  });
}

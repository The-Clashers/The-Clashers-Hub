import { StyleSheet } from 'react-native';
import type { useTheme } from '../theme';

type AppTheme = ReturnType<typeof useTheme>['theme'];

export function createStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    column: {
      flex: 1,
    },
    // The success layout's own root: the columns or the stacked column
    // below, one gap rhythm (the frame toggle rides inside the controls
    // card, so nothing sits above the columns anymore).
    successRoot: {
      gap: t.spacing[4],
    },
    // The crumbs sit a full step above the content, the same clearance the
    // clan detail card keeps (the owner's spacing note), so the loading and
    // error states keep it too.
    breadcrumbWrap: {
      marginBottom: t.spacing[4],
    },
    // The error panel's own gap, mirroring the clan screen's detail panel.
    detailPanel: {
      gap: t.spacing[5],
    },

    // ---------- the reference frame toggle ----------
    // The row seats the micro label beside the pills so the pair reads as
    // one sentence ("Max levels: Max / TH14"), wrapping under itself on
    // narrow viewports. The pills are the achievements filter pills' chrome
    // (quiet pill, gold wash when selected), the established segmented
    // vocabulary, with the 44 px touch floor kept.
    frameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: t.spacing[2],
      rowGap: t.spacing[2],
    },
    frameLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    framePill: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      paddingVertical: t.spacing[1],
      borderRadius: t.radius.pill,
      backgroundColor: c.fillQuiet,
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    framePillActive: {
      backgroundColor: c.accentSoft,
      borderColor: c.accent,
    },
    framePillPressed: {
      backgroundColor: c.panel,
    },
    framePillText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    framePillTextActive: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.accentInk,
      fontVariant: ['tabular-nums'],
    },

    // The two-column rule (07 section 3): identity + analysis from 1024 px
    // up. The columns top-align; the identity card is a fixed shape and the
    // analysis sections carry the variable content, so neither stretches to
    // match the other's height.
    columns: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      columnGap: t.spacing[5],
    },
    // The identity card keeps about a third of the row and never grows into
    // the analysis column's room; it may shrink a little on the narrower
    // desktop viewports, where its stat grid already wraps two per row.
    identityColumn: {
      width: 320,
      flexShrink: 0,
      gap: t.spacing[4],
    },
    analysisColumn: {
      flex: 1,
      minWidth: 0,
      gap: t.spacing[4],
    },
    stackedColumn: {
      gap: t.spacing[5],
    },
    sectionStack: {
      gap: t.spacing[4],
    },

    // The identity card: crest, name, tag + clan line, 2x2 stat grid,
    // and the actions block (the compare pill beside the watchlist star).
    identityCard: {
      gap: t.spacing[5],
    },
    // The compare pill keeps the full-width commitment it had alone; the
    // star toggle seats at its side, and the row wraps when the viewport
    // cannot seat the pair (the pill's own minWidth keeps it readable).
    identityActions: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: t.spacing[2],
      rowGap: t.spacing[2],
    },
    identityCompareSlot: {
      flex: 1,
      minWidth: 220,
    },
    refreshCard: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: t.spacing[3],
      paddingVertical: t.spacing[4],
      paddingHorizontal: t.spacing[4],
    },
    // The hairline between the frame toggle and the refresh control, the
    // same divider vocabulary the hero card's village groups keep. The
    // card centers its children, so the divider stretches itself back to
    // the panel's full width.
    refreshDivider: {
      height: 1,
      backgroundColor: c.hairline,
      alignSelf: 'stretch',
    },
    identityIdentity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.spacing[3],
      flex: 1,
      minWidth: 0,
    },
    headerLeagueCrest: {
      width: 48,
      height: 48,
      resizeMode: 'contain',
      flexShrink: 0,
    },
    headerLeagueCrestEmpty: {
      backgroundColor: c.fillQuiet,
      borderRadius: t.radius[2],
    },
    identityText: {
      flex: 1,
      minWidth: 0,
      gap: t.spacing[1],
    },
    playerName: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xl,
      fontWeight: t.fontWeight.bold,
      color: c.textPrimary,
      letterSpacing: t.letterSpacing.tight,
    },
    identityMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: t.spacing[2],
      rowGap: t.spacing[1],
    },
    tagLine: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
    },
    metaDot: {
      fontSize: t.fontSize.xs,
      color: c.hairline,
    },
    clanLine: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
    },
    // The stat grid: 2x2 cells flexing to half row basis.
    statGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: t.spacing[4],
      rowGap: t.spacing[4],
    },
    statCell: {
      flexGrow: 1,
      flexShrink: 1,
      gap: t.spacing[1],
    },
    statCellHalf: {
      flexBasis: '46%',
    },
    statLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    statValue: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    loadingCaption: {
      marginTop: t.spacing[1],
    },

    // ---------- chips (the cards' vocabulary) ----------
    // The MAX chip takes the gold reserve (the badge's one glance fact);
    // the band and deficit chips tone by verdict.
    chipGold: {
      backgroundColor: c.accentSoft,
      borderRadius: t.radius[1],
      paddingHorizontal: t.spacing[2],
      paddingVertical: 2,
    },
    chipGoldText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.accentInk,
      fontVariant: ['tabular-nums'],
    },
    chipInfo: {
      backgroundColor: c.infoSoft,
      borderRadius: t.radius[1],
      paddingHorizontal: t.spacing[2],
      paddingVertical: 2,
    },
    chipInfoText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.info,
    },
    chipQuiet: {
      backgroundColor: c.fillQuiet,
      borderRadius: t.radius[1],
      paddingHorizontal: t.spacing[2],
      paddingVertical: 2,
    },
    chipQuietText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
    },
    chipSuccess: {
      backgroundColor: c.successSoft,
      borderRadius: t.radius[1],
      paddingHorizontal: t.spacing[3],
      paddingVertical: t.spacing[1],
    },
    chipSuccessText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.success,
    },
    chipWarning: {
      backgroundColor: c.warningSoft,
      borderRadius: t.radius[1],
      paddingHorizontal: t.spacing[2],
      paddingVertical: 2,
    },
    chipWarningText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.warning,
      fontVariant: ['tabular-nums'],
    },
    chipDanger: {
      backgroundColor: c.dangerSoft,
      borderRadius: t.radius[1],
      paddingHorizontal: t.spacing[3],
      paddingVertical: t.spacing[1],
    },
    chipDangerText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.danger,
    },

    // ---------- analysis cards (rushed, upgrade next) ----------
    analysisCard: {
      gap: t.spacing[4],
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: t.spacing[3],
    },
    cardHeaderMicro: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    gaugeWrap: {
      alignItems: 'center',
      gap: t.spacing[2],
    },
    gaugeSub: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      lineHeight: Math.round(t.lineHeight.normal * t.fontSize.xs),
      color: c.textMuted,
      textAlign: 'center',
      maxWidth: 300,
    },
    // The Town Hall peer benchmark chip (T-M5-3): the info ink the quiet
    // facts carry, centered under the gauge's own scale note so the two
    // readings read as one verdict block.
    peerBenchmark: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.info,
      textAlign: 'center',
      maxWidth: 320,
    },
    catBars: {
      alignSelf: 'stretch',
    },
    footnote: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      lineHeight: Math.round(t.lineHeight.normal * t.fontSize.xs),
      color: c.textMuted,
    },
    maxedLine: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textSecondary,
    },
    deficitList: {
      alignSelf: 'stretch',
    },
    deficitRow: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
      paddingVertical: t.spacing[2],
      borderBottomWidth: 1,
      borderBottomColor: c.hairline,
      minHeight: t.layout.controlHeight,
    },
    deficitRank: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: c.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    deficitRankText: {
      fontFamily: t.fontFamily.sans,
      fontSize: 10,
      fontWeight: t.fontWeight.bold,
      color: c.accentInk,
      fontVariant: ['tabular-nums'],
    },
    deficitName: {
      flex: 1,
      minWidth: 0,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textPrimary,
    },
    deficitPair: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
      flexShrink: 0,
    },
    deficitPairLevel: {
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },

    // ---------- hero card ----------
    // The card carries the panelRaised chrome the identity and
    // achievements cards use, so the analysis surfaces read as one family.
    heroCard: {
      gap: t.spacing[5],
    },
    heroHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: t.spacing[3],
    },
    // The "2 / 5 maxed" line: tabular figures, the count that matters at
    // a glance. "Maxed" whispers beside it, the same voice the
    // achievements count keeps.
    heroCount: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },
    heroGroup: {
      gap: t.spacing[3],
    },
    heroDivider: {
      height: 1,
      backgroundColor: c.hairline,
    },
    // The group header: the shell's micro-label treatment (uppercase,
    // tracked, muted), the same voice the stat cells keep.
    heroGroupLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    // One hero card (the prototype's layout): the icon anchoring the left
    // edge, the name + sub-line + equipment block filling the middle, and
    // the rail column pinned right with the pair under it.
    heroUnit: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[3],
      backgroundColor: c.fillQuiet,
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderRadius: t.radius[2],
      paddingHorizontal: t.spacing[3],
      paddingVertical: t.spacing[2],
      minWidth: 0,
    },
    heroUnitText: {
      flex: 1,
      minWidth: 0,
      gap: t.spacing[1],
    },
    heroNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
      minWidth: 0,
    },
    heroName: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },
    // The maxed card's text demotion: secondary ink, the ledger treatment
    // the completed achievement row takes. The MAX chip beside the name
    // stays gold and the icon keeps its full strength — the chip is the
    // verdict, the picture is identity.
    heroNameDone: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.regular,
      color: c.textSecondary,
    },
    // The "level X of Y" sub-line under the name.
    heroSub: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },
    // The equipment block: quiet rows under the hero's name line with
    // their own smaller icons, so equipment reads as belonging to its
    // hero without breaking the card's single-glance shape.
    heroEquipment: {
      gap: t.spacing[1],
      marginTop: t.spacing[1],
    },
    // The equipment row: the small icon slot (20 px, the quiet variant)
    // beside the name, the pair right-aligned to the card's rail edge.
    equipmentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
      minWidth: 0,
    },
    // Equipment rows keep the quiet treatment always (secondary name,
    // muted pair): they are inventory detail under their hero, and the
    // pair itself carries the maxed reading ("27 / 27").
    equipmentName: {
      flex: 1,
      minWidth: 0,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      color: c.textSecondary,
    },
    equipmentPair: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },
    // The rail column (compact 72 px): the level rail with the pair under
    // it, fitting cleanly within 2-column hero cards without crowding equipment.
    heroRailColumn: {
      width: 72,
      gap: t.spacing[1],
      flexShrink: 0,
    },
    heroRailPair: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
    },
    // The quiet footnote for heroes without an exposed maximum.
    heroFootnote: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      lineHeight: Math.round(t.lineHeight.normal * t.fontSize.xs),
      color: c.textMuted,
    },

    // ---------- progression card (T-M2-5) ----------
    progressionCard: {
      gap: t.spacing[4],
    },
    progressionHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: t.spacing[3],
    },
    progressionCount: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },

    // ---------- achievements card ----------
    // The card carries the panelRaised chrome the identity and hero cards
    // use, so the analysis surfaces read as one family.
    achievementsCard: {
      gap: t.spacing[4],
    },
    achievementsHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      columnGap: t.spacing[3],
    },
    // The "35 / 54 complete" line: tabular figures, the count that matters
    // at a glance. "Complete" whispers beside it.
    achievementsCount: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },
    // Filter pills (All / In Progress / Completed): 44 px minimum touch
    // target and focus ring per STD-17, wrapping cleanly on narrow screens.
    achievementsFilters: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },
    achievementFilterPill: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      paddingVertical: t.spacing[1],
      borderRadius: t.radius.pill,
      backgroundColor: c.fillQuiet,
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    achievementFilterPillActive: {
      backgroundColor: c.accentSoft,
      borderColor: c.accent,
    },
    achievementFilterPillPressed: {
      backgroundColor: c.panel,
    },
    achievementFilterText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textSecondary,
    },
    achievementFilterTextActive: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.accentInk,
    },
    achievementFilterCount: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },
    achievementFilterCountActive: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.accentInk,
      fontVariant: ['tabular-nums'],
    },
    achievementsGroup: {
      gap: t.spacing[2],
    },
    achievementsDivider: {
      height: 1,
      backgroundColor: c.hairline,
    },
    // The group header: the shell's micro-label treatment (uppercase,
    // tracked, muted), the same voice the stat cells keep.
    achievementsGroupLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    // One compact achievement tile inside the measured multi-column grid:
    // quiet fill, hairline border, tight internal rhythm so 54 rows read as
    // a scannable ledger grid rather than a towering single-column list.
    achievementRow: {
      backgroundColor: c.fillQuiet,
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderRadius: t.radius[2],
      paddingHorizontal: t.spacing[3],
      paddingVertical: t.spacing[2],
      gap: t.spacing[1],
      minWidth: 0,
    },
    achievementTop: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
      minWidth: 0,
    },
    achievementName: {
      flex: 1,
      minWidth: 0,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },
    // The completed tile's demotion: secondary ink, the ledger treatment.
    achievementNameDone: {
      flex: 1,
      minWidth: 0,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.regular,
      color: c.textSecondary,
    },
    // The star trio: the rating glyphs from the kit's Glyph set, gold for
    // earned tiers, the strong border tone for the open ones.
    achievementStars: {
      flexDirection: 'row',
      columnGap: 2,
      flexShrink: 0,
    },
    achievementMeterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
      minWidth: 0,
    },
    achievementRailWrap: {
      flex: 1,
      minWidth: 0,
    },
    achievementInfo: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      lineHeight: Math.round(t.lineHeight.normal * t.fontSize.xs),
      color: c.textMuted,
    },
    // The value/target pair: tabular figures beside the rail.
    achievementPair: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textSecondary,
      fontVariant: ['tabular-nums'],
      flexShrink: 0,
    },
    achievementPairDone: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.regular,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
      flexShrink: 0,
    },
  });
}

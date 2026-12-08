import { StyleSheet } from 'react-native';
import type { useTheme } from '../theme';

type AppTheme = ReturnType<typeof useTheme>['theme'];

// The card sort bar's own styles (STD-13): it builds them from the theme
// like any component, never receives a screen stylesheet as a prop. The
// roster itself needs no styles anymore: it renders in page flow (no
// scroll container to flex), and its pieces own theirs.
export function createSortBarStyles(t: AppTheme) {
  return StyleSheet.create({
    // The sort bar rides above the card list. Bottom-aligned so the
    // direction pill lines up with the dropdown's trigger, not its
    // micro label; wraps at the 360 px floor so the pill never squeezes
    // the trigger's value text.
    sortBar: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      flexWrap: 'wrap',
      columnGap: t.spacing[3],
      rowGap: t.spacing[2],
      marginBottom: t.spacing[3],
    },
    sortBarDropdown: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 180,
      minWidth: 0,
    },
  });
}

// The attention controls' own styles (STD-13). Quiet chrome: a flat row,
// not a raised panel, so the attention table keeps the visual weight.
export function createDonationBarStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    controlBar: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: t.spacing[4],
      rowGap: t.spacing[2],
      marginBottom: t.spacing[3],
    },
    // The "Donation ratio" two-number box. Label whispers on top, the
    // "__ : __" row speaks under it, the same label-value rhythm every
    // other control in the kit uses.
    ratioBox: {
      gap: t.spacing[1],
    },
    ratioLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    ratioRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.spacing[2],
    },
    ratioInput: {
      width: 56,
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[2],
      borderRadius: t.radius[1],
      borderWidth: 1,
      borderColor: c.panelBorderStrong,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panelRaised,
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.md,
      color: c.textPrimary,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    ratioColon: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.md,
      color: c.textMuted,
    },
    healthLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
      fontVariant: ['tabular-nums'],
    },
  });
}

// The war note under the controls: a quiet caption, not an error state,
// because the war fetch is supplementary to the tab (the clan fetch owns
// the state matrix).
export function attentionNoteStyle(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    note: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
      marginBottom: t.spacing[3],
    },
  }).note;
}

// The community donation benchmark line (T-M5-3): the info ink a quiet
// comparison carries, under the controls row where the clan's own health
// readout lives so the two numbers read as one comparison.
export function benchmarkNoteStyle(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    note: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.info,
      marginBottom: t.spacing[3],
    },
  }).note;
}

// The War tab's own styles (STD-13): the section rhythm and the roster
// headings, the layout fragments too screen-specific to promote (STD-16).
// The banner, standings, and tables own theirs.
export function createWarStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    // The section's rhythm: one gap step between the banner, the
    // standings, and each roster block. The roster cards carry their own
    // marginBottom, the same slack the roster tab's card list keeps.
    section: {
      gap: t.spacing[4],
    },

    // The roster heading: the side's micro label over a badge, name, and
    // tag row, quiet chrome that says whose attacks the table reads.
    rosterHeading: {
      gap: t.spacing[1],
    },
    rosterHeadingLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    rosterHeadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
    },
    // The badge slot (07 section 7): 24 px, the compact size the heading
    // row wants next to body text.
    rosterBadge: {
      width: 24,
      height: 24,
      borderRadius: t.radius[1],
      backgroundColor: c.panel,
    },
    rosterBadgePlaceholder: {
      backgroundColor: c.hairline,
    },
    rosterHeadingName: {
      flexShrink: 1,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
    },
    rosterHeadingTag: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
    },

    // The quiet note for a roster that did not come back: a caption, not
    // an error state (06 section 3).
    rosterNote: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
    },

    // The loading skeleton's shapes, each mirroring the success element
    // it stands in for (the layout-matched rule, 06 section 3): the
    // banner's dot-and-text row, the standings cards two-up or stacked,
    // and the table panel's header and rows.
    skeletonBannerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.spacing[3],
    },
    skeletonBannerText: {
      flex: 1,
      gap: t.spacing[1],
    },
    skeletonStandingsRow: {
      flexDirection: 'row',
      columnGap: t.spacing[3],
    },
    skeletonStandingsColumn: {
      gap: t.spacing[3],
    },
    skeletonStandingsCell: {
      gap: t.spacing[2],
      padding: t.spacing[3],
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panelRaised,
    },
    // The row-sharing flex, two-up only (the stacked cells keep their
    // content height).
    skeletonStandingsCellInRow: {
      flex: 1,
      flexBasis: 0,
    },
    skeletonTablePanel: {
      backgroundColor: c.panelRaised,
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      overflow: 'hidden',
    },
    skeletonTableHeaderRow: {
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      justifyContent: 'center',
      borderBottomWidth: 1,
      borderBottomColor: c.panelBorder,
    },
    skeletonTableRow: {
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      justifyContent: 'center',
      borderBottomWidth: 1,
      borderBottomColor: c.hairline,
    },
    skeletonCaption: {
      marginTop: t.spacing[1],
    },
  });
}

// The log section's own styles (STD-13): built from the theme like any
// section, mirroring the shapes the success view renders so the
// skeleton is layout-matched (06 section 3).
export function createLogStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    // The section's rhythm: one gap step between the summary band and
    // the log (or the loading caption), the war section's own beat.
    section: {
      gap: t.spacing[4],
    },

    // The loading skeleton's shapes, each mirroring the success element
    // it stands in for (the layout-matched rule, 06 section 3): the
    // summary band's title row and metric cells, then the table panel's
    // header and rows (or the card list's below 768 px).
    skeletonSummaryPanel: {
      padding: t.spacing[3],
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panelRaised,
    },
    skeletonSummaryTitleRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
    },
    skeletonSummaryRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: t.spacing[5],
      rowGap: t.spacing[2],
      marginTop: t.spacing[3],
    },
    skeletonSummaryCell: {
      gap: t.spacing[1],
    },
    skeletonTablePanel: {
      backgroundColor: c.panelRaised,
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderTopColor: c.panelHighlight,
      overflow: 'hidden',
    },
    skeletonTableHeaderRow: {
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      justifyContent: 'center',
      borderBottomWidth: 1,
      borderBottomColor: c.panelBorder,
    },
    skeletonTableRow: {
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      justifyContent: 'center',
      borderBottomWidth: 1,
      borderBottomColor: c.hairline,
    },
    skeletonCaption: {
      marginTop: t.spacing[1],
    },
  });
}

// The loading skeleton's own styles (STD-13, the RosterSection pattern).
// Each block mirrors the success element it stands in for; the mirror is
// the point (layout-matched, 06 section 3), so a change to the success
// layout is a change here in the same PR. Updated with the stacked detail
// card: identity row, description, hairline, stat grid, four tab cells.
export function createClanLoadingStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    // Mirrors the detail panel's own gap.
    detailPanel: {
      gap: t.spacing[5],
    },
    // Mirrors the success wrap's stack and gap.
    identityWrap: {
      gap: t.spacing[5],
    },
    // Mirrors the identity row: badge slot beside the name/meta column.
    identityRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.spacing[4],
    },
    identityText: {
      flex: 1,
      gap: t.spacing[1],
      minWidth: 0,
    },

    // Mirrors the hairline between the description and the stat grid, and
    // the grid itself: the same wrap, gaps, and cell bases the success
    // state renders so the skeleton holds the exact cell positions.
    statDivider: {
      height: 1,
      backgroundColor: c.hairline,
    },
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
    statCellQuarter: {
      flexBasis: '22%',
    },
    statCellHalf: {
      flexBasis: '46%',
    },
    caption: {
      marginTop: t.spacing[1],
    },

    // Mirrors the real tab bar's container and compact strip.
    tabBar: {
      flexDirection: 'row',
      gap: t.spacing[1],
      marginTop: t.spacing[4],
      padding: t.spacing[1],
      backgroundColor: c.panel,
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
    },
    tabCell: {
      flex: 1,
      paddingVertical: t.spacing[2],
      alignItems: 'center',
      justifyContent: 'center',
    },

    // The table-shaped roster skeleton: a panel like RosterTable's, with a
    // header row and body rows at the same row height the real rows keep.
    rosterPanel: {
      marginTop: t.spacing[4],
      backgroundColor: c.panelRaised,
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
      overflow: 'hidden',
    },
    rosterHeaderRow: {
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      justifyContent: 'center',
      borderBottomWidth: 1,
      borderBottomColor: c.panelBorder,
    },
    rosterRow: {
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      justifyContent: 'center',
      borderBottomWidth: 1,
      borderBottomColor: c.hairline,
    },

    // The card-shaped roster skeleton below 768 px: the same gap the real
    // card list's marginBottom rhythm keeps.
    rosterCards: {
      marginTop: t.spacing[4],
      gap: t.spacing[3],
    },
  });
}

export function createStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    column: {
      flex: 1,
    },
    // The crumbs sit a full step above the details card (the owner's
    // "too near the card" note); the wrap owns that distance so the
    // loading and error states keep it too.
    breadcrumbWrap: {
      marginBottom: t.spacing[4],
    },
    detailPanel: {
      gap: t.spacing[5],
    },

    // success: the stacked details card. The identity row (badge, name,
    // tag/level/location line), the description under it, a hairline, and
    // the uniform stat grid: 4 cells per row from tablet up, 2 below. The
    // cells flex within their row so the grid stays even at any width.
    successWrap: {
      gap: t.spacing[5],
    },
    identityRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.spacing[4],
    },
    identityText: {
      flex: 1,
      gap: t.spacing[1],
      minWidth: 0,
    },
    // The clan bookmark's own row under the identity line (T-M5-6):
    // right-aligned so the star reads as the identity band's trailing
    // action, never squeezing the name column.
    identityBookmark: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    tagLine: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
    },
    identityMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: t.spacing[2],
      rowGap: t.spacing[1],
    },
    levelChip: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    metaDot: {
      fontSize: t.fontSize.xs,
      color: c.hairline,
    },
    locationLine: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    // The badge slot (07 section 7): 40 px, the compact size the design language
    // documents for API badges.
    badge: {
      width: 40,
      height: 40,
      borderRadius: t.radius[2],
      backgroundColor: c.panel,
    },
    badgePlaceholder: {
      width: 40,
      height: 40,
      borderRadius: t.radius[2],
      backgroundColor: c.hairline,
    },
    description: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      lineHeight: Math.round(t.lineHeight.normal * t.fontSize.sm),
      color: c.textMuted,
    },

    // the uniform stat grid: one flat wrap of label-above-value cells
    statDivider: {
      height: 1,
      backgroundColor: c.hairline,
    },
    statGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: t.spacing[4],
      rowGap: t.spacing[4],
    },
    // The basis sits under a half row so the wrap lands on even columns
    // (4 up, 2 below) while flexGrow fills each line to the edges.
    statCell: {
      flexGrow: 1,
      flexShrink: 1,
      gap: t.spacing[1],
    },
    statCellQuarter: {
      flexBasis: '22%',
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

    // tab bar: a deliberately compact strip (the owner's call to shave the
    // height): padding-driven, no touch-target floor. It is the one
    // recorded exception to 07 section 6's 44 px floor, keyboard focus and
    // the visible ring still apply.
    tabBar: {
      flexDirection: 'row',
      gap: t.spacing[1],
      marginTop: t.spacing[4],
      padding: t.spacing[1],
      backgroundColor: c.panel,
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorder,
    },
    tabButton: {
      flex: 1,
      paddingVertical: t.spacing[2],
      paddingHorizontal: t.spacing[3],
      borderRadius: t.radius[1],
      alignItems: 'center',
      justifyContent: 'center',
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    tabButtonActive: {
      backgroundColor: c.panelRaised,
    },
    tabButtonPressed: {
      opacity: 0.7,
    },
    tabLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
    },
    tabLabelActive: {
      color: c.textPrimary,
      fontWeight: t.fontWeight.semibold,
    },

    // tab content: natural height. The roster renders in page flow and the
    // browser scrollbar owns the scrolling (07 section 3), so this region
    // grows as tall as the roster runs and pushes the footer down with it.
    tabContent: {
      marginTop: t.spacing[4],
    },

    // footer: the freshness row's screen rhythm only; the row itself
    // (the cached-data hint plus the refresh button) is the
    // RefreshControl's (STD-13). The back-to-search button retired with
    // the breadcrumbs, which carry the way back (the owner's call).
    footer: {
      marginTop: t.spacing[6],
      marginBottom: t.spacing[8],
    },
  });
}

import { StyleSheet } from 'react-native';
import type { useTheme } from '../theme';

type AppTheme = ReturnType<typeof useTheme>['theme'];

export function createNumberCellStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    wrap: {
      gap: t.spacing[2],
    },
    // The same micro label the Dropdown and the name box render.
    label: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    // The same input chrome the name input and the Dropdown trigger carry,
    // so the mixed grid reads as one control family.
    input: {
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[4],
      paddingVertical: t.spacing[2],
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorderStrong,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panelRaised,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.md,
      color: c.textPrimary,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
  });
}

export function createChipStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: t.spacing[2],
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[3],
      borderRadius: t.radius[1],
      borderWidth: 1,
      borderColor: c.panelBorderStrong,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panelRaised,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    chipPressed: {
      backgroundColor: c.panel,
    },
    chipLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textPrimary,
    },
    chipMark: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.bold,
      color: c.textMuted,
    },
  });
}

export function createFooterStyles(t: AppTheme) {
  const c = t.colors;
  return StyleSheet.create({
    text: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
      textAlign: 'center',
      paddingVertical: t.spacing[4],
    },
    // The skeleton pair sits in the list's own card rhythm (the last card
    // already carries the marginBottom that spaces the footer).
    loadingRow: {
      gap: t.spacing[3],
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: t.spacing[3],
      rowGap: t.spacing[2],
      paddingVertical: t.spacing[3],
    },
    errorText: {
      flex: 1,
      // Keeps the sentence readable before the retry button wraps under
      // it on a narrow screen.
      minWidth: 200,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textSecondary,
    },
  });
}

export function createStyles(t: AppTheme, filterCellBasis: number) {
  const c = t.colors;
  return StyleSheet.create({
    column: {
      flex: 1,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: t.spacing[4],
      marginBottom: t.spacing[6],
    },
    headerText: {
      flex: 1,
      gap: t.spacing[2],
    },

    // search panel: the same unit the player tag box renders (label,
    // input row, helper line), so the two lookup panels read as one family
    searchPanel: {
      gap: t.spacing[4],
    },
    nameWrap: {
      gap: t.spacing[2],
    },
    // The micro label above the input, the house pattern TagInput and
    // Dropdown both render (xs, medium, muted, uppercase, tracked).
    nameLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    nameRow: {
      flexDirection: 'row',
      gap: t.spacing[3],
      alignItems: 'stretch',
    },
    nameInput: {
      flex: 1,
      // minWidth 0 lets the input actually shrink: browsers size an empty
      // text input by its intrinsic content width and flex items refuse to
      // go below it, which pushed the Search button off the 360 px
      // compatibility floor (NFR-05) with a horizontal scrollbar.
      minWidth: 0,
      minHeight: t.layout.controlHeight,
      paddingHorizontal: t.spacing[4],
      paddingVertical: t.spacing[2],
      borderRadius: t.radius[2],
      borderWidth: 1,
      borderColor: c.panelBorderStrong,
      borderTopColor: c.panelHighlight,
      backgroundColor: c.panelRaised,
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.md,
      color: c.textPrimary,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    validationHint: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.warning,
    },
    filterGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: t.spacing[3],
      rowGap: t.spacing[3],
    },
    filterCell: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: filterCellBasis,
      minWidth: 0,
    },
    dirtyHint: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.info,
    },

    // results: natural height. The cards render in page flow (the owner's
    // call, the roster tab's scroll model), so this region grows as tall
    // as the results run and the browser scrollbar owns the scrolling.
    resultsArea: {
      marginTop: t.spacing[5],
    },
    // The pre-search popular-clans panel (T-M5-3): sits above the standard
    // prompt with the same gap the prompt's siblings keep.
    popularWrap: {
      marginBottom: t.spacing[5],
    },
    // The applied-filter chip row: one removable chip per applied filter
    // (plus Clear all), wrapping on a phone the same way the filter cells
    // do. It sits above the meta line because it describes the search
    // that produced the list.
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.spacing[2],
      marginBottom: t.spacing[3],
    },
    resultsMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      // Wraps rather than squeezes: on a narrow phone the refresh control
      // drops under the count line instead of colliding with it.
      flexWrap: 'wrap',
      gap: t.spacing[2],
      marginBottom: t.spacing[2],
    },
    // The emptied-by-client-filters view: the EmptyState, the live
    // sentinel, and the footer stack with the list's own card rhythm.
    filteredEmptyWrap: {
      gap: t.spacing[3],
    },
    emptyActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[3],
    },
    skeletonWrap: {
      gap: t.spacing[3],
    },
    skeletonNote: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textMuted,
    },
  });
}

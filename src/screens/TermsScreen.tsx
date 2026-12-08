import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigate } from 'react-router';
import { useTheme, createBaseStyles } from '../theme';
import { usePageMeta } from '../lib/page-meta';
import PillButton from '../components/PillButton';
import { linkEnterActivation } from '../lib/link-activation';
import {
  CURRENT_TERMS_VERSION,
  TERMS_SECTIONS,
  type TermsSection,
} from '../lib/terms';

// The Terms & Data Privacy disclosure (T-M5-8, FR-20, FR-24, F-25). Doc 10
// section 7.2.4 names the five points this screen must state plainly: the
// Supercell Fan Content Policy stance, the exact stored-data inventory for
// registered accounts, the never-stored in-game verification token, the
// public-data cache lifecycle under the 500 MB budget, and the self-service
// data rights. The copy lives in src/lib/terms.ts as reviewable data
// (STD-09); this screen is only the layout.
//
// The chrome is the shared glass system (07 section 2): the content column
// with the header up top, then one raised glass panel per section carrying
// the micro eyebrow, the title, body paragraphs, and the section's own
// artifacts (the inventory rows, the policy link, the route link buttons).
// A static disclosure has no data states to design (06 state matrix): the
// content either ships or the route falls through to NotFound, so the screen
// renders in one state.
//
// The surfaces that link here are the Footer's account column (every page),
// the sign-up consent checkbox on /auth (built in T-M5-4), and the data
// rights controls on /settings (T-M5-7 lands that screen and its backlink).

export default function TermsScreen() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);

  usePageMeta({
    title: 'Terms & Data Privacy',
    description:
      'What The Clashers Hub stores, what it never stores, and how to export or delete it.',
  });

  return (
    <View style={base.appRoot}>
      <View style={base.screen}>
        <View style={[base.contentColumn, styles.column]}>
          <View style={styles.header}>
            <Text style={base.micro}>Data notice</Text>
            <Text style={base.display}>Terms &amp; Data Privacy</Text>
            <Text style={base.subtitle}>
              Plain language about what this tool keeps, what it never keeps,
              and the controls that hand it back to you.
            </Text>
            <View style={styles.versionRow}>
              <View style={styles.versionChip}>
                <Text style={styles.versionChipText}>
                  v{CURRENT_TERMS_VERSION}
                </Text>
              </View>
              <Text style={styles.versionNote}>
                Recorded beside your acceptance when you sign up.
              </Text>
            </View>
          </View>

          {TERMS_SECTIONS.map((section) => (
            <TermsSectionPanel key={section.id} section={section} />
          ))}
        </View>
      </View>
    </View>
  );
}

// ---------- one disclosure section ----------

function TermsSectionPanel({ section }: { section: TermsSection }) {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const navigate = useNavigate();
  const { externalLink } = section;

  const lastFactIndex = (section.factRows?.length ?? 0) - 1;

  return (
    <View style={[base.panelRaised, styles.sectionPanel]}>
      <Text style={styles.eyebrow}>{section.eyebrow}</Text>
      <Text style={styles.sectionTitle}>{section.title}</Text>
      <View style={styles.paragraphStack}>
        {section.paragraphs.map((paragraph, index) => (
          <Text key={index} style={base.body}>
            {paragraph}
          </Text>
        ))}
      </View>

      {section.factRows ? (
        <View style={styles.factList}>
          {section.factRows.map((row, index) => (
            <View
              key={row.label}
              style={[styles.factRow, index < lastFactIndex && styles.factRowDivider]}
            >
              <Text style={styles.factLabel}>{row.label}</Text>
              <Text style={styles.factDetail}>{row.detail}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {externalLink ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Supercell Fan Content Policy, ${externalLink.label}`}
          accessibilityHint={externalLink.hint}
          onPress={() => window.open(externalLink.url, '_blank', 'noopener,noreferrer')}
          onKeyDown={linkEnterActivation(() =>
            window.open(externalLink.url, '_blank', 'noopener,noreferrer'),
          )}
          style={({ pressed }) => [
            styles.policyLink,
            pressed && styles.policyLinkPressed,
          ]}
        >
          <Text style={styles.policyLinkText}>{externalLink.label}</Text>
        </Pressable>
      ) : null}

      {section.routeLinks ? (
        <View style={styles.routeLinkRow}>
          {section.routeLinks.map((link) => (
            <PillButton
              key={link.route}
              label={link.label}
              variant="secondary"
              role="link"
              arrow
              onPress={() => navigate(link.route)}
              hint={link.hint}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

// ---------- styles ----------

function createScreenStyles(t: ReturnType<typeof useTheme>['theme']) {
  const c = t.colors;
  return StyleSheet.create({
    // The page column: one header, then the stacked section panels.
    column: {
      paddingVertical: t.spacing[6],
      gap: t.spacing[5],
    },
    header: {
      gap: t.spacing[2],
      marginBottom: t.spacing[1],
    },
    versionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: t.spacing[2],
      marginTop: t.spacing[1],
    },
    versionChip: {
      backgroundColor: c.fillQuiet,
      borderRadius: t.radius[1],
      borderWidth: 1,
      borderColor: c.hairline,
      paddingHorizontal: t.spacing[2],
      paddingVertical: 3,
    },
    versionChipText: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
      color: c.textSecondary,
    },
    versionNote: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
    },

    // Section panels: the raised glass card with the eyebrow over the title.
    sectionPanel: {
      gap: t.spacing[2],
    },
    eyebrow: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.semibold,
      color: c.accentInk,
      textTransform: 'uppercase',
      letterSpacing: t.letterSpacing.micro,
    },
    sectionTitle: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xl,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
      letterSpacing: t.letterSpacing.tight,
      lineHeight: Math.round(t.lineHeight.tight * t.fontSize.xl),
    },
    paragraphStack: {
      gap: t.spacing[2],
      marginTop: t.spacing[1],
    },

    // Inventory rows: label and detail side by side from tablet up, wrapping
    // under each other on narrow columns (STD-24: flexbox, no breakpoint JS).
    factList: {
      gap: t.spacing[1],
      marginTop: t.spacing[2],
    },
    factRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[1],
      alignItems: 'baseline',
    },
    factRowDivider: {
      paddingBottom: t.spacing[2],
      borderBottomWidth: 1,
      borderBottomColor: c.hairline,
      borderStyle: 'solid',
    },
    factLabel: {
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.semibold,
      color: c.textPrimary,
      flexBasis: 190,
      flexGrow: 1,
    },
    factDetail: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.textSecondary,
      lineHeight: Math.round(t.lineHeight.normal * t.fontSize.sm),
      flexBasis: 260,
      flexGrow: 3,
    },

    // The Fan Content Policy reference link, shown as the URL itself the
    // way the footer's legal block does.
    policyLink: {
      alignSelf: 'flex-start',
      paddingVertical: 2,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    policyLinkPressed: {
      opacity: 0.7,
    },
    policyLinkText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.accentInk,
      textDecorationLine: 'underline',
    },

    // The in-app destinations (settings, profile) as link-role pills.
    routeLinkRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
      marginTop: t.spacing[2],
    },
  });
}

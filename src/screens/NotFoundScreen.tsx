import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocation, useNavigate } from 'react-router';
import { createBaseStyles, useTheme } from '../theme';
import EmptyState from '../components/EmptyState';
import PillButton from '../components/PillButton';
import { usePageMeta } from '../lib/page-meta';

// Fallback screen for unknown paths (T-M4-3, UR-05): a mistyped shareable URL
// never lands on blank space between the nav bar and the footer. Uses the
// shared EmptyState panel with direct paths back to Home or Clan Search.

export default function NotFoundScreen() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigate = useNavigate();
  const location = useLocation();

  usePageMeta({
    title: 'Page not found',
    description: 'The requested page does not exist on The Clashers Hub.',
  });

  return (
    <View style={base.appRoot}>
      <View style={base.screen}>
        <View style={[base.contentColumn, styles.column]}>
          <EmptyState
            title="Page not found"
            body={`There is nothing at "${location.pathname}". Check the URL, or head back to search for a clan or player.`}
            action={
              <View style={styles.actions}>
                <PillButton
                  label="Go home"
                  role="link"
                  arrow
                  onPress={() => navigate('/')}
                  hint="Returns to The Clashers Hub home screen."
                />
                <PillButton
                  label="Search clans"
                  role="link"
                  variant="secondary"
                  onPress={() => navigate('/clans')}
                  hint="Opens the clan search screen."
                />
              </View>
            }
          />
        </View>
      </View>
    </View>
  );
}

function createStyles(t: ReturnType<typeof useTheme>['theme']) {
  return StyleSheet.create({
    column: {
      paddingVertical: t.spacing[6],
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },
  });
}

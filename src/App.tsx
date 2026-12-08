import { Suspense, lazy, useEffect } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { Text, View } from 'react-native';
import GlassAmbience from './components/GlassAmbience';
import NavBar from './components/NavBar';
import Footer from './components/Footer';
import { parseAuthRedirectError } from './lib/auth';
import { useTheme } from './theme';

// Route-level code splitting (T-M4-2, NFR-02): every screen loads through
// React.lazy so Vite emits one chunk per route and shared dependencies
// land in their own chunks. A visit to any single route stops paying for
// the other nine: the shareable deep links (/clan/:tag, /player/:tag, the
// compare routes) ship their chunk plus the shared shell, not the whole
// app. The shell (ambience, nav bar, footer, theme, providers in main.tsx)
// stays eager so the page's frame paints on the first bundle, and the
// fallback below stands in for a route chunk that is still arriving on a
// first uncached visit; repeat visits serve the chunk from disk.
const HomeScreen = lazy(() => import('./screens/HomeScreen'));
const SearchScreen = lazy(() => import('./screens/SearchScreen'));
const ClanScreen = lazy(() => import('./screens/ClanScreen'));
const PlayerScreen = lazy(() => import('./screens/PlayerScreen'));
const PlayersScreen = lazy(() => import('./screens/PlayersScreen'));
const ContributorsScreen = lazy(() => import('./screens/ContributorsScreen'));
const CompareScreen = lazy(() => import('./screens/CompareScreen'));
const PlayerCompareScreen = lazy(() => import('./screens/PlayerCompareScreen'));
const ClanCompareScreen = lazy(() => import('./screens/ClanCompareScreen'));
const TokenScreen = lazy(() => import('./screens/TokenScreen'));
const AuthScreen = lazy(() => import('./screens/AuthScreen'));
const TermsScreen = lazy(() => import('./screens/TermsScreen'));
const ProfileScreen = lazy(() => import('./screens/ProfileScreen'));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen'));
const NotFoundScreen = lazy(() => import('./screens/NotFoundScreen'));

// The URL map is a product feature (shareable links), documented in the
// feature list. The owner's nav revision splits the old entry route into
// real pages: `/` is the home landing (hero lookup plus quick links),
// `/clans` is the clan search (name or #tag plus the filter row and the
// paginated results), `/players` is the player tag lookup, and
// `/contributors` credits the repo. The NavBar renders above every route
// with the same lookup, the page links, and the theme toggle, so the
// per-screen headers stopped carrying the brand and the toggle.
//
// `/clan/:tag` and `/player/:tag` keep their shareable bare-tag form (the
// `#` stays hidden, re-attached in exactly one place, lib/tag.ts).
// Compare gets its landing route here plus the two compare sub-routes
// the landing navigates to (T-M3-3 and T-M3-4): two bare tags in the
// query string each, the same shareable form every entity route keeps.
// The /tokens route is a review surface for T-M0-2 and stays linked from
// the contributors page (the owner's call); the /hello M0 smoke screen
// is gone, the real
// /clan/:tag screen renders everything it used to render (the owner's
// duplicate-surface note).
//
// /auth (T-M5-4), /terms (T-M5-8), /profile, and /settings (T-M5-7)
// complete the account surface: the auth screen's sign-up consent checkbox
// links to the terms disclosure, /profile carries the binding manager,
// snapshot history, and the watchlist tabs, /settings carries the
// preferences, the privacy toggle, and the self-service data rights
// controls (the /terms backlink lands there), and the footer's account
// column links all four routes from every page. NotFound no longer holds
// the /profile and /settings seats: their screens shipped with T-M5-7.
//
// The ambience layer renders before everything else so the glow fields sit
// behind every surface in stacking order; it is fixed and pointer-transparent,
// so it costs nothing to any route that ignores it.

// The route fallback is intentionally the smallest thing that can hold the
// screen's shape: one quiet line in the content column, no skeleton cards
// (those are per-screen data states, and this state is about code arrival,
// not data). It lives here in the eager bundle so it renders the moment
// any lazy chunk is pending.
function RouteFallback() {
  const { theme } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: theme.spacing[4] }}>
      <Text
        accessibilityRole="text"
        style={{
          fontFamily: theme.fontFamily.sans,
          fontSize: theme.fontSize.sm,
          color: theme.colors.textMuted,
        }}
      >
        Loading…
      </Text>
    </View>
  );
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();

  // If Supabase redirects to Site URL (/) with an auth error in the hash or
  // query, forward to /auth so AuthScreen can surface it and offer resend/OTP.
  useEffect(() => {
    if (location.pathname !== '/auth' && parseAuthRedirectError(location.hash, location.search)) {
      navigate(`/auth${location.search}${location.hash}`, { replace: true });
    }
  }, [location.pathname, location.search, location.hash, navigate]);

  return (
    <>
      <GlassAmbience />
      <NavBar />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          <Route path="/clans" element={<SearchScreen />} />
          <Route path="/players" element={<PlayersScreen />} />
          <Route path="/contributors" element={<ContributorsScreen />} />
          <Route path="/clan/:tag" element={<ClanScreen />} />
          <Route path="/player/:tag" element={<PlayerScreen />} />
          <Route path="/compare" element={<CompareScreen />} />
          <Route path="/compare/players" element={<PlayerCompareScreen />} />
          <Route path="/compare/clans" element={<ClanCompareScreen />} />
          <Route path="/tokens" element={<TokenScreen />} />
          <Route path="/auth" element={<AuthScreen />} />
          <Route path="/terms" element={<TermsScreen />} />
          <Route path="/profile" element={<ProfileScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="*" element={<NotFoundScreen />} />
        </Routes>
      </Suspense>
      <Footer />
    </>
  );
}

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabase } from '../lib/supabase';
import {
  buildEmailRedirectUrl,
  buildProfileInsert,
  clearPendingSignup,
  DISPLAY_NAME_MIN,
  friendlyAuthMessage,
  readPendingSignup,
  stashPendingSignup,
} from '../lib/auth';
import { CURRENT_TERMS_VERSION } from '../lib/terms';
import { asLinkedCocAccount, type LinkedCocAccount } from '../api/account';

// Browser Supabase Auth session context (SR-23, FR-20). The provider owns the
// one auth client, the session state, and the sign-up / sign-in / sign-out
// actions every auth-aware surface (AuthScreen, NavBar's AccountControl,
// /profile, /settings) reads through useAuth. It mirrors ThemeProvider: a
// context with a throwing use hook, state that starts loading and resolves on
// the first getSession, and clean teardown of the onAuthStateChange
// subscription.
//
// Session persistence is the SDK's job: createSupabaseClient sets
// persistSession + autoRefreshToken, so a signed-in user survives a reload,
// and signOut clears that persisted session (the "sign-out clean-up" the task
// names). The provider adds the project-specific half the SDK does not own:
// creating the public.profiles row with terms_accepted_at and terms_version
// on sign-up (AC-12), and recovering that row on the first real sign-in when
// the project requires email confirmation.

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unavailable';

export interface AuthUser {
  id: string;
  email: string;
}

export interface SignUpResult {
  ok: boolean;
  /** When ok and the project requires email confirmation, the session is not
   *  established yet; the caller should show the "check your email" state. */
  needsConfirmation: boolean;
  error: string | null;
}

export interface SignInResult {
  ok: boolean;
  error: string | null;
}

export interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  user: AuthUser | null;
  displayName: string | null;
  linkedAccount: LinkedCocAccount | null;
  refreshLinkedAccount: () => Promise<void>;
  signUp: (input: { email: string; password: string; displayName: string }) => Promise<SignUpResult>;
  signIn: (input: { email: string; password: string }) => Promise<SignInResult>;
  resendConfirmation: (email: string) => Promise<SignInResult>;
  verifyEmailOtp: (input: { email: string; token: string }) => Promise<SignInResult>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface ProfileRow {
  display_name: string;
  terms_version: string;
}

function asProfileRow(data: unknown): ProfileRow | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.display_name === 'string') {
    return {
      display_name: d.display_name,
      terms_version: typeof d.terms_version === 'string' ? d.terms_version : '',
    };
  }
  return null;
}

function toAuthUser(user: User | null): AuthUser | null {
  if (!user) return null;
  return { id: user.id, email: user.email ?? '' };
}

function resolveEmailRedirectTo(): string | undefined {
  if (typeof window === 'undefined' || !window.location?.origin) return undefined;
  return buildEmailRedirectUrl(window.location.origin);
}

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const client = useMemo(() => getSupabase(), []);
  const [status, setStatus] = useState<AuthStatus>(client ? 'loading' : 'unavailable');
  const [session, setSession] = useState<Session | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [linkedAccount, setLinkedAccount] = useState<LinkedCocAccount | null>(null);
  // ensureProfile may fire from onAuthStateChange before the initial
  // getSession resolves; a ref keeps the latest client without re-subscribing.
  const clientRef = useRef(client);
  clientRef.current = client;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const loadLinkedAccount = useCallback(async (active: Session | null) => {
    const supabase = clientRef.current;
    if (!supabase || !active?.user) {
      setLinkedAccount(null);
      return;
    }
    const { data, error } = await supabase
      .from('linked_coc_accounts')
      .select('player_tag, player_name, town_hall_level, clan_tag, clan_name, verified_at')
      .eq('user_id', active.user.id)
      .maybeSingle();
    if (!error) {
      setLinkedAccount(asLinkedCocAccount(data));
    }
  }, []);

  const refreshLinkedAccount = useCallback(async () => {
    await loadLinkedAccount(sessionRef.current);
  }, [loadLinkedAccount]);

  const ensureProfile = useCallback(async (active: Session) => {
    const supabase = clientRef.current;
    if (!supabase || !active.user) return;
    const userId = active.user.id;
    const email = active.user.email ?? '';

    const read = await supabase
      .from('profiles')
      .select('display_name, terms_version')
      .eq('user_id', userId)
      .maybeSingle();
    const existing = asProfileRow(read.data);
    if (existing) {
      setDisplayName(existing.display_name);
      return;
    }

    // No profile yet: recover from a stashed pending sign-up (email
    // confirmation flow, or a profile write that failed mid sign-up), or fall
    // back to user_metadata.display_name when confirmed from another browser.
    const pending = readPendingSignup(email);
    const metaName =
      typeof active.user.user_metadata?.display_name === 'string'
        ? active.user.user_metadata.display_name.trim()
        : '';
    if (pending) {
      const row = buildProfileInsert({
        userId,
        displayName: pending.displayName,
        termsVersion: pending.termsVersion,
        now: new Date(pending.termsAcceptedAt),
      });
      const { error } = await supabase.from('profiles').insert(row);
      if (!error) {
        setDisplayName(pending.displayName);
        clearPendingSignup(email);
      }
    } else if (metaName.length >= DISPLAY_NAME_MIN) {
      const row = buildProfileInsert({ userId, displayName: metaName });
      const { error } = await supabase.from('profiles').insert(row);
      if (!error) {
        setDisplayName(metaName);
      }
    }
  }, []);

  useEffect(() => {
    if (!client) return;

    let mounted = true;
    let unsubscribe: (() => void) | null = null;

    client.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setStatus(data.session ? 'authenticated' : 'unauthenticated');
      if (data.session) {
        void ensureProfile(data.session);
        void loadLinkedAccount(data.session);
      }
    });

    const { data: sub } = client.auth.onAuthStateChange((_event, next) => {
      if (!mounted) return;
      setSession(next);
      if (next) {
        setStatus('authenticated');
        void ensureProfile(next);
        void loadLinkedAccount(next);
      } else {
        setStatus('unauthenticated');
        setDisplayName(null);
        setLinkedAccount(null);
      }
    });
    unsubscribe = () => sub.subscription.unsubscribe();

    return () => {
      mounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, [client, ensureProfile, loadLinkedAccount]);

  const signUp = useCallback<AuthContextValue['signUp']>(
    async ({ email, password, displayName: name }) => {
      const supabase = clientRef.current;
      if (!supabase) {
        return { ok: false, needsConfirmation: false, error: 'Login is not configured for this build.' };
      }
      const trimmedEmail = email.trim();
      const trimmedName = name.trim();
      const emailRedirectTo = resolveEmailRedirectTo();
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
          data: { display_name: trimmedName },
        },
      });
      if (error) {
        return { ok: false, needsConfirmation: false, error: friendlyAuthMessage(error.message) };
      }

      // Email confirmation on: the user is created but no session is returned.
      // Stash the consent so the profile row is created on the first sign-in.
      if (!data.session || !data.user) {
        stashPendingSignup({
          email: trimmedEmail,
          displayName: trimmedName,
          termsAcceptedAt: new Date().toISOString(),
          termsVersion: CURRENT_TERMS_VERSION,
        });
        return {
          ok: true,
          needsConfirmation: true,
          error: null,
        };
      }

      // Session established immediately: write the profile row now (AC-12).
      const row = buildProfileInsert({ userId: data.user.id, displayName: trimmedName });
      const insert = await supabase.from('profiles').insert(row);
      if (insert.error) {
        // The auth account exists but the profile write failed; ensureProfile
        // will retry from the stashed pending record on the next session.
        stashPendingSignup({
          email: trimmedEmail,
          displayName: trimmedName,
          termsAcceptedAt: row.terms_accepted_at,
          termsVersion: row.terms_version,
        });
        return {
          ok: false,
          needsConfirmation: false,
          error: friendlyAuthMessage(insert.error.message) || 'Could not save your profile.',
        };
      }
      setDisplayName(trimmedName);
      return { ok: true, needsConfirmation: false, error: null };
    },
    [],
  );

  const signIn = useCallback<AuthContextValue['signIn']>(
    async ({ email, password }) => {
      const supabase = clientRef.current;
      if (!supabase) {
        return { ok: false, error: 'Login is not configured for this build.' };
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        return { ok: false, error: friendlyAuthMessage(error.message) };
      }
      // onAuthStateChange SIGNED_IN updates session + status + displayName.
      return { ok: true, error: null };
    },
    [],
  );

  const resendConfirmation = useCallback<AuthContextValue['resendConfirmation']>(
    async (email) => {
      const supabase = clientRef.current;
      if (!supabase) {
        return { ok: false, error: 'Login is not configured for this build.' };
      }
      const emailRedirectTo = resolveEmailRedirectTo();
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        ...(emailRedirectTo ? { options: { emailRedirectTo } } : {}),
      });
      if (error) {
        return { ok: false, error: friendlyAuthMessage(error.message) };
      }
      return { ok: true, error: null };
    },
    [],
  );

  const verifyEmailOtp = useCallback<AuthContextValue['verifyEmailOtp']>(
    async ({ email, token }) => {
      const supabase = clientRef.current;
      if (!supabase) {
        return { ok: false, error: 'Login is not configured for this build.' };
      }
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: token.trim(),
        type: 'signup',
      });
      if (error) {
        return { ok: false, error: friendlyAuthMessage(error.message) };
      }
      return { ok: true, error: null };
    },
    [],
  );

  const signOut = useCallback(async () => {
    const supabase = clientRef.current;
    if (!supabase) return;
    await supabase.auth.signOut();
    // onAuthStateChange SIGNED_OUT clears session, status, and displayName.
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: toAuthUser(session?.user ?? null),
      displayName,
      linkedAccount,
      refreshLinkedAccount,
      signUp,
      signIn,
      resendConfirmation,
      verifyEmailOtp,
      signOut,
    }),
    [
      status,
      session,
      displayName,
      linkedAccount,
      refreshLinkedAccount,
      signUp,
      signIn,
      resendConfirmation,
      verifyEmailOtp,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error(
      'useAuth must be used inside <AuthProvider>. Wrap the app root in src/main.tsx.',
    );
  }
  return ctx;
}

// Re-exported so the terms version the AuthProvider records is reachable from
// one import surface; the source of truth stays in src/lib/terms.ts.
export { CURRENT_TERMS_VERSION };

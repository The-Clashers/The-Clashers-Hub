import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The browser Supabase client (SR-23). Reads the two client-safe public env
// vars (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) the Supabase project
// exposes for the anon role; the anon key is RLS-scoped, so it is safe in the
// bundle in the way the service role key never is (that one stays server-only
// and is scanned out of the bundle by scripts/scan-bundle-secrets.mjs).
//
// The server tier's SWR cache (server/supabase-cache.ts) talks to PostgREST
// with raw fetch and the service role key, deliberately without the SDK, for a
// one-call upsert. Browser Auth is the other shape: sessions, refresh, and
// onAuthStateChange are fragile to reimplement by hand, so the browser client
// uses @supabase/supabase-js, the standard the concept doc names.
//
// The client is created lazily and memoized. CI builds and tests run without
// these env vars set; the app degrades to a "login not configured" notice on
// /auth (AuthScreen) instead of throwing, and the live data surfaces are
// unaffected because they never touch the auth client.

export interface SupabaseClientConfig {
  url: string;
  anonKey: string;
}

/** The subset of import.meta.env the client reads. Structural so tests can
 *  pass a plain object without the rest of Vite's ImportMetaEnv. */
export type SupabaseEnv = {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
};

/** Reads and validates the two env values. Returns null when either is
 *  missing, so callers can branch to the "not configured" state. Pure: takes
 *  the env explicitly so it is testable without stubbing import.meta. */
export function readSupabaseEnv(env: SupabaseEnv = import.meta.env): SupabaseClientConfig | null {
  const url = (env.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

/** Builds a SupabaseClient configured for browser Auth: persistent session in
 *  localStorage, automatic token refresh, and detection of the access_token
 *  in the URL on email-confirmation / OAuth redirects. Pure wrapper around
 *  createClient so tests can mock the SDK. */
export function createSupabaseClient(config: SupabaseClientConfig): SupabaseClient {
  return createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

let cached: SupabaseClient | null | undefined;

/** The memoized singleton client, or null when Supabase is not configured.
 *  AuthProvider reads this once and treats null as "auth unavailable". */
export function getSupabase(): SupabaseClient | null {
  if (cached !== undefined) return cached;
  const config = readSupabaseEnv();
  cached = config ? createSupabaseClient(config) : null;
  return cached;
}

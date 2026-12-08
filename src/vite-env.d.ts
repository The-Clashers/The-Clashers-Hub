/// <reference types="vite/client" />

// The two client-safe Supabase values the browser Auth client reads
// (SR-23). They are public and RLS-scoped, so they may live in the bundle;
// the server-only secrets (SUPABASE_SERVICE_ROLE_KEY, POSTGRES_URL,
// CRON_SECRET, COC_API_TOKEN) are never referenced from src/ and are scanned
// out of the bundle by scripts/scan-bundle-secrets.mjs.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

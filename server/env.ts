// The two server-side-only environment variables (docs/concept/04-api-strategy
// section 7). Only the api functions and the local dev server import this
// module; nothing under src/ may ever gain access to the token.

const DEFAULT_BASE_URL = 'https://cocproxy.royaleapi.dev/v1';

export interface UpstreamConfig {
  token: string;
  baseUrl: string;
}

export function upstreamConfig(): UpstreamConfig {
  const token = (process.env.COC_API_TOKEN ?? '').trim();
  if (!token) {
    throw new Error('COC_API_TOKEN is not set (server-side environment only)');
  }
  const baseUrl = (process.env.COC_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  return { token, baseUrl };
}

export interface SupabaseConfig {
  url: string;
  serviceRoleKey: string;
}

/**
 * Server-only Supabase credentials for L3 SWR cache and admin writes.
 * Returns null when unconfigured so unit tests and no-DB local runs
 * degrade cleanly to L2 + upstream.
 */
export function supabaseConfig(): SupabaseConfig | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

/**
 * The shared secret that authorizes /api/stats?maintenance=1 (the 3-day
 * keepalive workflow's trigger for run_storage_maintenance). Null when the
 * workflow has not provisioned it, in which case the trigger stays locked.
 */
export function cronSecret(): string | null {
  const secret = (process.env.CRON_SECRET || '').trim();
  return secret === '' ? null : secret;
}

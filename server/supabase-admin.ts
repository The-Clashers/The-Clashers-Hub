// Shared service-role Supabase helpers for the authenticated account
// endpoints (T-M5-5's bind-coc and T-M5-7's export / clear-history /
// delete-account). Both handlers walk the same two steps, so the steps
// have one owner here instead of two private copies drifting apart.
//
// 1. verifySupabaseJwt: validate a caller's session JWT against the
//    project's auth endpoint using SUPABASE_SERVICE_ROLE_KEY (the key the
//    tier already holds for PostgREST writes; verifying through it keeps
//    the trust path single-rooted).
// 2. postgrestRequest: one raw fetch against rest/v1 with the service
//    role key, deliberately without the SDK, the same one-call shape
//    server/supabase-cache.ts keeps.

import type { SupabaseConfig } from './env';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The default timeout every account-tier call keeps: long enough for the
 *  auth endpoint's round trip, short enough that a hanging call answers
 *  instead of pinning the function. */
const ACCOUNT_TIMEOUT_MS = 3_500;

export interface VerifiedAccount {
  userId: string;
  email: string | null;
}

/** Validates a Supabase session JWT and returns the account it belongs to,
 *  or null for any reject/timeout/malformed shape (the caller maps null to
 *  401 unauthorized). */
export async function verifySupabaseJwt(
  cfg: SupabaseConfig,
  accessToken: string,
  doFetch: FetchLike,
): Promise<VerifiedAccount | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACCOUNT_TIMEOUT_MS);
  try {
    const res = await doFetch(`${cfg.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (isRecord(data) && typeof data.id === 'string' && data.id.length > 0) {
      return {
        userId: data.id,
        email: typeof data.email === 'string' ? data.email : null,
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** One service-role call against PostgREST (rest/v1). Callers own the
 *  method, headers (Prefer resolution, return shape), and body; this only
 *  mounts the apikey + Bearer pair and the shared timeout. */
export async function postgrestRequest(
  cfg: SupabaseConfig,
  path: string,
  init: RequestInit,
  doFetch: FetchLike,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACCOUNT_TIMEOUT_MS);
  try {
    return await doFetch(`${cfg.url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** The bearer token a request carries, or null when the header is absent
 *  or malformed. */
export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

/** A best-effort service-role call to the Supabase auth admin API (the
 *  endpoint pair the platform itself exposes for user lifecycle). Returns
 *  the response so the caller can map status; failures throw through so the
 *  caller's catch maps 500. */
export async function authAdminRequest(
  cfg: SupabaseConfig,
  path: string,
  init: RequestInit,
  doFetch: FetchLike,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACCOUNT_TIMEOUT_MS);
  try {
    return await doFetch(`${cfg.url}/auth/v1/admin/${path}`, {
      ...init,
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

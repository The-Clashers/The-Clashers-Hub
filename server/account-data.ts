// Self-service data controls (T-M5-7, FR-24, AC-14, SR-21; docs/concept/
// 10-database-and-isr-architecture.md section 7.2.3). Three authenticated
// endpoints, all private (never cached, never in api_cache):
//
// GET /api/account/export:
//   1. Validate the Supabase session JWT.
//   2. Read every user-owned row: profiles, linked_coc_accounts,
//      user_saved_entities, plus the bound tag's player_progression_snapshots
//      and its entity_stats row (the five tables /terms discloses).
//   3. Answer 200 with the full JSON inventory (AC-14's export half).
//
// POST /api/account/clear-history:
//   1. Validate the JWT.
//   2. Delete user_saved_entities rows and the bound tag's
//      player_progression_snapshots (the personal tracking history; the
//      account, profile, and binding stay).
//
// DELETE /api/account/me:
//   1. Validate the JWT.
//   2. Delete the bound tag's snapshots and reset entity_stats'
//      verified-owner mark (snapshots key by player_tag, not user_id, so
//      the auth cascade cannot reach them).
//   3. Delete the auth.users row through the admin API with the service
//      role key, so profiles, linked_coc_accounts, and user_saved_entities
//      cascade away with it (AC-14's purge half).

import {
  badRequest,
  internalError,
  jsonResponse,
} from './contract';
import { supabaseConfig, type SupabaseConfig } from './env';
import {
  authAdminRequest,
  bearerToken,
  postgrestRequest,
  verifySupabaseJwt,
  type FetchLike,
  type VerifiedAccount,
} from './supabase-admin';

export interface AccountDataDeps {
  supabase?: SupabaseConfig | null;
  fetchImpl?: FetchLike;
  now?: () => Date;
}

function unauthorized(detail: string): Response {
  return jsonResponse(401, { error: 'unauthorized', detail });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Reads one PostgREST selection as a parsed row list; failures read as an
 *  empty list so an export never fails on a table the account simply has
 *  no rows in. */
async function readRows(
  cfg: SupabaseConfig,
  path: string,
  doFetch: FetchLike,
): Promise<unknown[]> {
  try {
    const res = await postgrestRequest(cfg, path, { method: 'GET' }, doFetch);
    if (!res.ok) return [];
    const parsed: unknown = JSON.parse(await res.text());
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Reads the caller's bound player tag, or null when unbound or the read
 *  fails (the snapshot and verified-owner steps skip on null). */
async function readBoundTag(
  cfg: SupabaseConfig,
  userId: string,
  doFetch: FetchLike,
): Promise<string | null> {
  const rows = await readRows(
    cfg,
    `linked_coc_accounts?select=player_tag&user_id=eq.${encodeURIComponent(userId)}`,
    doFetch,
  );
  const first = rows.length > 0 ? rows[0] : null;
  if (isRecord(first) && typeof first.player_tag === 'string' && first.player_tag.length > 0) {
    return first.player_tag;
  }
  return null;
}

/** The shared door every account-data handler walks: method gate, Supabase
 *  configuration, and JWT verification, answering the mapped response or
 *  handing the verified account to the endpoint's own steps. */
async function guardAccountRequest(
  request: Request,
  allowedMethods: string[],
  deps: AccountDataDeps,
): Promise<{ account: VerifiedAccount; cfg: SupabaseConfig; doFetch: FetchLike } | Response> {
  if (!allowedMethods.includes(request.method)) {
    return jsonResponse(405, {
      error: 'bad_request',
      detail: `only ${allowedMethods.join(' and ')} are supported`,
    });
  }

  const cfg = deps.supabase !== undefined ? deps.supabase : supabaseConfig();
  if (!cfg) {
    return jsonResponse(503, {
      error: 'upstream_unreachable',
      detail: 'Account data controls require Supabase configuration.',
    });
  }

  const accessToken = bearerToken(request);
  if (!accessToken) {
    return unauthorized('Missing Bearer session token.');
  }

  const doFetch: FetchLike = deps.fetchImpl ?? fetch;
  const account = await verifySupabaseJwt(cfg, accessToken, doFetch);
  if (!account) {
    return unauthorized('Invalid or expired session token.');
  }

  return { account, cfg, doFetch };
}

export function createAccountExportHandler(deps: AccountDataDeps = {}) {
  return async function handleAccountExport(request: Request): Promise<Response> {
    const guarded = await guardAccountRequest(request, ['GET'], deps);
    if (guarded instanceof Response) return guarded;
    const { account, cfg, doFetch } = guarded;

    const [profileRows, bindingRows, savedRows] = await Promise.all([
      readRows(cfg, `profiles?select=*&user_id=eq.${encodeURIComponent(account.userId)}`, doFetch),
      readRows(
        cfg,
        `linked_coc_accounts?select=*&user_id=eq.${encodeURIComponent(account.userId)}`,
        doFetch,
      ),
      readRows(
        cfg,
        `user_saved_entities?select=*&user_id=eq.${encodeURIComponent(account.userId)}&order=updated_at.asc`,
        doFetch,
      ),
    ]);

    const binding = bindingRows.length > 0 ? bindingRows[0] : null;
    const boundTag = binding && isRecord(binding) && typeof binding.player_tag === 'string'
      ? binding.player_tag
      : null;

    const [snapshots, entityStats] = boundTag
      ? await Promise.all([
          readRows(
            cfg,
            `player_progression_snapshots?select=*&player_tag=eq.${encodeURIComponent(boundTag)}&order=snapshot_date.asc`,
            doFetch,
          ),
          readRows(
            cfg,
            `entity_stats?select=*&entity_key=eq.${encodeURIComponent(`player:${boundTag}`)}`,
            doFetch,
          ),
        ])
      : [[], []];

    const exportedAt = (deps.now ?? (() => new Date()))().toISOString();
    return jsonResponse(200, {
      exportedAt,
      account: { userId: account.userId, email: account.email },
      profile: profileRows.length > 0 ? profileRows[0] : null,
      linkedCocAccount: binding,
      savedEntities: savedRows,
      progressionSnapshots: snapshots,
      entityStats: entityStats.length > 0 ? entityStats[0] : null,
    });
  };
}

export function createAccountHistoryHandler(deps: AccountDataDeps = {}) {
  return async function handleAccountHistory(request: Request): Promise<Response> {
    const guarded = await guardAccountRequest(request, ['POST'], deps);
    if (guarded instanceof Response) return guarded;
    const { account, cfg, doFetch } = guarded;

    // Best-effort parse of an optional { confirm: true } body so the client
    // can make the intent explicit; an empty or absent body is fine (the
    // DELETE calls below are the authority).
    let confirmValue: unknown = true;
    const rawBody = await request.text().catch(() => '');
    if (rawBody.trim().length > 0) {
      try {
        const parsed: unknown = JSON.parse(rawBody);
        if (isRecord(parsed) && 'confirm' in parsed) {
          confirmValue = parsed.confirm;
        }
      } catch {
        return badRequest('Request body must be valid JSON.');
      }
    }
    if (confirmValue === false) {
      return badRequest('Clear Cloud History was not confirmed.');
    }

    const boundTag = await readBoundTag(cfg, account.userId, doFetch);

    try {
      const savedRes = await postgrestRequest(
        cfg,
        `user_saved_entities?user_id=eq.${encodeURIComponent(account.userId)}`,
        { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
        doFetch,
      );
      if (!savedRes.ok) return internalError();

      if (boundTag) {
        await postgrestRequest(
          cfg,
          `player_progression_snapshots?player_tag=eq.${encodeURIComponent(boundTag)}`,
          { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
          doFetch,
        ).catch(() => undefined);
      }

      return jsonResponse(200, { cleared: true });
    } catch {
      return internalError();
    }
  };
}

export function createAccountMeHandler(deps: AccountDataDeps = {}) {
  return async function handleAccountMe(request: Request): Promise<Response> {
    const guarded = await guardAccountRequest(request, ['DELETE'], deps);
    if (guarded instanceof Response) return guarded;
    const { account, cfg, doFetch } = guarded;

    // The bound tag must be read before the account is deleted: snapshots
    // key by player_tag and do not cascade from auth.users.
    const boundTag = await readBoundTag(cfg, account.userId, doFetch);

    try {
      if (boundTag) {
        await postgrestRequest(
          cfg,
          `player_progression_snapshots?player_tag=eq.${encodeURIComponent(boundTag)}`,
          { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
          doFetch,
        ).catch(() => undefined);

        await postgrestRequest(
          cfg,
          `entity_stats?entity_key=eq.${encodeURIComponent(`player:${boundTag}`)}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ is_verified_bound: false }),
          },
          doFetch,
        ).catch(() => undefined);
      }

      // Delete the auth user through the admin API: profiles,
      // linked_coc_accounts, and user_saved_entities cascade with it.
      const deleteRes = await authAdminRequest(
        cfg,
        `users/${encodeURIComponent(account.userId)}`,
        { method: 'DELETE' },
        doFetch,
      );
      if (!deleteRes.ok) {
        return internalError();
      }

      return jsonResponse(200, { deleted: true });
    } catch {
      return internalError();
    }
  };
}


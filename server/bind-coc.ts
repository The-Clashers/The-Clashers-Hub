// Authenticated 1:1 Clash of Clans account binding handler (T-M5-5, FR-21,
// SR-24, AC-13; docs/concept/10-database-and-isr-architecture.md section 6).
//
// POST /api/account/bind-coc:
//   1. Validate Supabase session JWT (Authorization: Bearer <access_token>).
//   2. Normalize playerTag and validate apiToken presence.
//   3. Call CoC POST /players/{tag}/verifytoken via RoyaleAPI proxy.
//   4. Discard apiToken immediately (never logged, cached, or persisted).
//   5. Map invalid/expired token to 422 { error: 'invalid_coc_token', tag }.
//   6. Fetch player profile, compute initial computeRushed(...) scalar summary,
//      upsert 1:1 into public.linked_coc_accounts (409 on tag conflict), seed
//      public.player_progression_snapshots, and mark entity_stats.is_verified_bound.
//
// DELETE /api/account/bind-coc:
//   1. Validate Supabase session JWT.
//   2. Delete the caller's 1:1 row from public.linked_coc_accounts.

import { buildSnapshotPayload } from './progression-snapshot';
import {
  badRequest,
  internalError,
  jsonResponse,
  upstreamBusy,
  upstreamUnreachable,
} from './contract';
import { supabaseConfig, type SupabaseConfig } from './env';
import { bearerToken, postgrestRequest, verifySupabaseJwt } from './supabase-admin';
import { encodeTag, normalizeTag } from './tags';
import {
  fetchUpstream,
  postUpstream,
  UpstreamBusyError,
  UpstreamUnreachableError,
  type FetchLike,
  type UpstreamResponse,
} from './upstream';

export interface BindCocDeps {
  supabase?: SupabaseConfig | null;
  fetchImpl?: FetchLike;
  postUpstreamFn?: (path: string, payload: unknown) => Promise<UpstreamResponse>;
  fetchUpstreamFn?: (path: string) => Promise<UpstreamResponse>;
  now?: () => Date;
}

export interface BoundCocAccount {
  playerTag: string;
  playerName: string;
  townHallLevel: number;
  clanTag: string | null;
  clanName: string | null;
  verifiedAt: string;
}

const INVALID_TOKEN_DETAIL =
  'Invalid or expired Clash of Clans API token. Open Clash of Clans -> Settings -> More Settings -> API Token -> Show and copy a fresh token.';
const ALREADY_BOUND_DETAIL = 'This Clash of Clans tag is already bound to another account';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function unauthorized(detail: string): Response {
  return jsonResponse(401, { error: 'unauthorized', detail });
}


export function createBindCocHandler(deps: BindCocDeps = {}) {
  return async function handleBindCoc(request: Request): Promise<Response> {
    if (request.method !== 'POST' && request.method !== 'DELETE') {
      return jsonResponse(405, {
        error: 'bad_request',
        detail: 'only POST and DELETE are supported',
      });
    }

    const cfg = deps.supabase !== undefined ? deps.supabase : supabaseConfig();
    if (!cfg) {
      return jsonResponse(503, {
        error: 'upstream_unreachable',
        detail: 'Account binding requires Supabase configuration.',
      });
    }

    const accessToken = bearerToken(request);
    if (!accessToken) {
      return unauthorized('Missing Bearer session token.');
    }

    const doFetch: FetchLike = deps.fetchImpl ?? fetch;
    const authUser = await verifySupabaseJwt(cfg, accessToken, doFetch);
    if (!authUser) {
      return unauthorized('Invalid or expired session token.');
    }

    if (request.method === 'DELETE') {
      try {
        // The bound tag is needed after the row is gone, to reset the
        // public verified-owner mark entity_stats carries (T-M5-7 keeps the
        // badge honest after an unbind: the read is service-role because the
        // row is about to be deleted).
        const current = await postgrestRequest(
          cfg,
          `linked_coc_accounts?select=player_tag&user_id=eq.${encodeURIComponent(authUser.userId)}`,
          { method: 'GET' },
          doFetch,
        );
        let boundTag: string | null = null;
        if (current.ok) {
          try {
            const rows: unknown = JSON.parse(await current.text());
            if (
              Array.isArray(rows) &&
              rows.length > 0 &&
              isRecord(rows[0]) &&
              typeof rows[0].player_tag === 'string'
            ) {
              boundTag = rows[0].player_tag;
            }
          } catch {
            boundTag = null;
          }
        }

        const res = await postgrestRequest(
          cfg,
          `linked_coc_accounts?user_id=eq.${encodeURIComponent(authUser.userId)}`,
          { method: 'DELETE' },
          doFetch,
        );
        if (!res.ok) return internalError();

        if (boundTag) {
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

        return jsonResponse(200, { unbound: true });
      } catch {
        return internalError();
      }
    }

    // POST: parse { playerTag, apiToken }
    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return badRequest('Request body must be valid JSON.');
    }

    if (!isRecord(parsedBody)) {
      return badRequest('Request body must be a JSON object.');
    }

    const rawTag = typeof parsedBody.playerTag === 'string' ? parsedBody.playerTag : '';
    const canonicalTag = normalizeTag(rawTag);
    if (!canonicalTag) {
      return badRequest('Enter a valid Clash of Clans player tag (e.g. #2PP).');
    }

    const apiToken = typeof parsedBody.apiToken === 'string' ? parsedBody.apiToken.trim() : '';
    if (apiToken.length === 0) {
      return badRequest('In-game API token is required.');
    }

    const doPostUpstream = deps.postUpstreamFn ?? ((p, body) => postUpstream(p, body));
    const doFetchUpstream = deps.fetchUpstreamFn ?? ((p) => fetchUpstream(p));

    // Verify ownership against CoC API and immediately discard apiToken.
    let verifyRes: UpstreamResponse;
    try {
      verifyRes = await doPostUpstream(`/players/${encodeTag(canonicalTag)}/verifytoken`, {
        token: apiToken,
      });
    } catch (err) {
      if (err instanceof UpstreamBusyError) return upstreamBusy(err.retryAfterSeconds);
      if (err instanceof UpstreamUnreachableError) return upstreamUnreachable();
      return internalError();
    }

    if (verifyRes.status === 404) {
      return jsonResponse(404, {
        error: 'not_found',
        detail: `No player exists with tag ${canonicalTag}.`,
      });
    }

    if (verifyRes.status === 400 || verifyRes.status === 403) {
      return jsonResponse(422, {
        error: 'invalid_coc_token',
        tag: canonicalTag,
        detail: INVALID_TOKEN_DETAIL,
      });
    }

    if (verifyRes.status < 200 || verifyRes.status >= 300) {
      return upstreamUnreachable();
    }

    let verifyStatus: string | null = null;
    try {
      const verifyJson: unknown = JSON.parse(verifyRes.body);
      if (isRecord(verifyJson) && typeof verifyJson.status === 'string') {
        verifyStatus = verifyJson.status;
      }
    } catch {
      verifyStatus = null;
    }

    if (verifyStatus !== 'ok') {
      return jsonResponse(422, {
        error: 'invalid_coc_token',
        tag: canonicalTag,
        detail: INVALID_TOKEN_DETAIL,
      });
    }

    // Fetch player profile to populate linked_coc_accounts & seed initial snapshot.
    let playerRes: UpstreamResponse;
    try {
      playerRes = await doFetchUpstream(`/players/${encodeTag(canonicalTag)}`);
    } catch (err) {
      if (err instanceof UpstreamBusyError) return upstreamBusy(err.retryAfterSeconds);
      if (err instanceof UpstreamUnreachableError) return upstreamUnreachable();
      return internalError();
    }

    if (playerRes.status === 404) {
      return jsonResponse(404, {
        error: 'not_found',
        detail: `No player exists with tag ${canonicalTag}.`,
      });
    }
    if (playerRes.status < 200 || playerRes.status >= 300) {
      return upstreamUnreachable();
    }

    let playerObj: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(playerRes.body);
      if (!isRecord(parsed)) return upstreamUnreachable();
      playerObj = parsed;
    } catch {
      return upstreamUnreachable();
    }

    const now = (deps.now ?? (() => new Date()))();
    const verifiedAt = now.toISOString();
    const playerName =
      typeof playerObj.name === 'string' && playerObj.name.length > 0
        ? playerObj.name
        : canonicalTag;
    const townHallLevel = numberOr(playerObj.townHallLevel, 1);
    const clan = isRecord(playerObj.clan) ? playerObj.clan : null;
    const clanTag = clan && typeof clan.tag === 'string' ? clan.tag : null;
    const clanName = clan && typeof clan.name === 'string' ? clan.name : null;

    // Upsert 1:1 binding on user_id; unique(player_tag) rejects tags bound to another user.
    try {
      const upsertRes = await postgrestRequest(
        cfg,
        'linked_coc_accounts?on_conflict=user_id',
        {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            user_id: authUser.userId,
            player_tag: canonicalTag,
            player_name: playerName,
            town_hall_level: townHallLevel,
            clan_tag: clanTag,
            clan_name: clanName,
            verified_at: verifiedAt,
          }),
        },
        doFetch,
      );

      if (upsertRes.status === 409) {
        return jsonResponse(409, { error: 'bad_request', detail: ALREADY_BOUND_DETAIL });
      }
      if (!upsertRes.ok) {
        const errText = await upsertRes.text().catch(() => '');
        if (errText.includes('23505')) {
          return jsonResponse(409, { error: 'bad_request', detail: ALREADY_BOUND_DETAIL });
        }
        return internalError();
      }

      // Seed initial scalar progression snapshot (best-effort).
      const snapshot = buildSnapshotPayload(playerObj, canonicalTag, now);
      await postgrestRequest(
        cfg,
        'player_progression_snapshots?on_conflict=player_tag,snapshot_date',
        {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(snapshot),
        },
        doFetch,
      ).catch(() => undefined);

      // Mark entity_stats.is_verified_bound = true when a stats row exists (best-effort).
      await postgrestRequest(
        cfg,
        `entity_stats?entity_key=eq.${encodeURIComponent(`player:${canonicalTag}`)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ is_verified_bound: true }),
        },
        doFetch,
      ).catch(() => undefined);
    } catch {
      return internalError();
    }

    const bound: BoundCocAccount = {
      playerTag: canonicalTag,
      playerName,
      townHallLevel,
      clanTag,
      clanName,
      verifiedAt,
    };

    return jsonResponse(200, { bound });
  };
}

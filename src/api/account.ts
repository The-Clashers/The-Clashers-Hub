import { getSupabase } from '../lib/supabase';

// Client API for 1:1 Clash of Clans account binding (T-M5-5, FR-21, SR-24, AC-13).
// Calls POST /api/account/bind-coc and DELETE /api/account/bind-coc with the
// user's Supabase session JWT, and reads public verified-owner status from
// entity_stats.

export const COC_TOKEN_HELPER_COPY =
  'Open Clash of Clans -> Settings -> More Settings -> API Token -> Show to copy a fresh token.';

export interface LinkedCocAccount {
  playerTag: string;
  playerName: string;
  townHallLevel: number;
  clanTag: string | null;
  clanName: string | null;
  verifiedAt: string;
}

export type AccountBindErrorKind =
  | 'invalid_coc_token'
  | 'already_bound'
  | 'unauthorized'
  | 'bad_request'
  | 'not_found'
  | 'busy'
  | 'unreachable';

export class AccountBindError extends Error {
  readonly kind: AccountBindErrorKind;
  readonly retryAfter?: number;

  constructor(kind: AccountBindErrorKind, message: string, retryAfter?: number) {
    super(message);
    this.kind = kind;
    this.retryAfter = retryAfter;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function asLinkedCocAccount(raw: unknown): LinkedCocAccount | null {
  if (!isRecord(raw)) return null;
  const playerTag =
    typeof raw.playerTag === 'string'
      ? raw.playerTag
      : typeof raw.player_tag === 'string'
        ? raw.player_tag
        : null;
  const playerName =
    typeof raw.playerName === 'string'
      ? raw.playerName
      : typeof raw.player_name === 'string'
        ? raw.player_name
        : null;
  const townHallLevel =
    typeof raw.townHallLevel === 'number'
      ? raw.townHallLevel
      : typeof raw.town_hall_level === 'number'
        ? raw.town_hall_level
        : null;
  const verifiedAt =
    typeof raw.verifiedAt === 'string'
      ? raw.verifiedAt
      : typeof raw.verified_at === 'string'
        ? raw.verified_at
        : '';

  if (!playerTag || !playerName || townHallLevel === null) return null;

  const clanTag =
    typeof raw.clanTag === 'string'
      ? raw.clanTag
      : typeof raw.clan_tag === 'string'
        ? raw.clan_tag
        : null;
  const clanName =
    typeof raw.clanName === 'string'
      ? raw.clanName
      : typeof raw.clan_name === 'string'
        ? raw.clan_name
        : null;

  return {
    playerTag,
    playerName,
    townHallLevel,
    clanTag,
    clanName,
    verifiedAt,
  };
}

async function parseErrorResponse(res: Response): Promise<AccountBindError> {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await res.json();
    if (isRecord(parsed)) body = parsed;
  } catch {
    // ignore invalid JSON
  }

  const detail = typeof body.detail === 'string' ? body.detail : '';
  const errorCode = typeof body.error === 'string' ? body.error : '';

  if (res.status === 422 || errorCode === 'invalid_coc_token') {
    return new AccountBindError('invalid_coc_token', detail || COC_TOKEN_HELPER_COPY);
  }
  if (res.status === 409) {
    return new AccountBindError(
      'already_bound',
      detail || 'This Clash of Clans tag is already bound to another account.',
    );
  }
  if (res.status === 401) {
    return new AccountBindError('unauthorized', detail || 'Please sign in again to continue.');
  }
  if (res.status === 404) {
    return new AccountBindError('not_found', detail || 'No Clash of Clans player found for that tag.');
  }
  if (res.status === 400) {
    return new AccountBindError('bad_request', detail || 'Check the player tag and API token.');
  }
  if (res.status === 503) {
    const retryAfter = typeof body.retryAfter === 'number' ? body.retryAfter : undefined;
    return new AccountBindError('busy', 'Clash of Clans API is busy. Try again shortly.', retryAfter);
  }
  return new AccountBindError('unreachable', detail || 'Could not reach the binding service.');
}

export async function bindCocAccount(
  accessToken: string,
  playerTag: string,
  apiToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<LinkedCocAccount> {
  let res: Response;
  try {
    res = await fetchImpl('/api/account/bind-coc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ playerTag, apiToken }),
    });
  } catch {
    throw new AccountBindError('unreachable', 'Network error while verifying Clash of Clans token.');
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data: unknown = await res.json();
  const bound = isRecord(data) ? asLinkedCocAccount(data.bound) : null;
  if (!bound) {
    throw new AccountBindError('unreachable', 'Unexpected response from binding service.');
  }
  return bound;
}

export async function unbindCocAccount(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  let res: Response;
  try {
    res = await fetchImpl('/api/account/bind-coc', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new AccountBindError('unreachable', 'Network error while unbinding Clash of Clans account.');
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
}

// ---------- self-service data controls (T-M5-7, FR-24, AC-14) ----------

/** The JSON document GET /api/account/export answers with: every row the
 * signed-in user owns, in the five-table shape /terms discloses. */
export interface AccountDataExport {
  exportedAt: string;
  account: { userId: string; email: string | null };
  profile: unknown;
  linkedCocAccount: unknown;
  savedEntities: unknown[];
  progressionSnapshots: unknown[];
  entityStats: unknown;
}

export class AccountDataError extends Error {
  readonly kind: AccountBindErrorKind;

  constructor(kind: AccountBindErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

async function parseDataControlResponse(res: Response): Promise<AccountDataError> {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await res.json();
    if (isRecord(parsed)) body = parsed;
  } catch {
    // ignore invalid JSON
  }
  const detail = typeof body.detail === 'string' ? body.detail : '';
  if (res.status === 401) {
    return new AccountDataError('unauthorized', detail || 'Please sign in again to continue.');
  }
  if (res.status === 503) {
    return new AccountDataError('busy', detail || 'The account service is busy. Try again shortly.');
  }
  return new AccountDataError('unreachable', detail || 'Could not reach the account service.');
}

async function fetchAccountDataEndpoint<T>(
  accessToken: string,
  path: string,
  init: RequestInit,
  fetchImpl: FetchLike,
  unreachableCopy: string,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      ...init,
      headers: {
        ...init.headers,
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new AccountDataError('unreachable', unreachableCopy);
  }
  if (!res.ok) {
    throw await parseDataControlResponse(res);
  }
  return (await res.json()) as T;
}

/** AC-14's export half: reads every user-owned row as one JSON document. */
export async function exportMyData(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<AccountDataExport> {
  return fetchAccountDataEndpoint<AccountDataExport>(
    accessToken,
    '/api/account/export',
    { method: 'GET' },
    fetchImpl,
    'Network error while exporting your data.',
  );
}

/** Deletes the signed-in user's saved entities and the bound tag's
 * progression snapshots (the personal tracking history). */
export async function clearCloudHistory(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  await fetchAccountDataEndpoint<{ cleared: boolean }>(
    accessToken,
    '/api/account/clear-history',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true }) },
    fetchImpl,
    'Network error while clearing your history.',
  );
}

/** AC-14's purge half: deletes the account itself; every owned row
 * cascades away server-side. */
export async function deleteAccount(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  await fetchAccountDataEndpoint<{ deleted: boolean }>(
    accessToken,
    '/api/account/me',
    { method: 'DELETE' },
    fetchImpl,
    'Network error while deleting your account.',
  );
}

/** Saves the JSON export document as a download in the browser. */
export function downloadAccountExport(
  exportDoc: AccountDataExport,
  filename: string = 'the-clashers-hub-my-data.json',
): void {
  const blob = new Blob([JSON.stringify(exportDoc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Checks whether a player tag has a verified 1:1 owner in public.entity_stats.
 * Degrades cleanly to false when Supabase is not configured or offline.
 */
export async function fetchPlayerVerifiedStatus(playerTag: string): Promise<boolean> {
  const client = getSupabase();
  if (!client || !playerTag) return false;
  try {
    const { data, error } = await client
      .from('entity_stats')
      .select('is_verified_bound')
      .eq('entity_key', `player:${playerTag}`)
      .maybeSingle();
    if (error || !isRecord(data)) return false;
    return data.is_verified_bound === true;
  } catch {
    return false;
  }
}

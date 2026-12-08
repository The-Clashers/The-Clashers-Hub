import { describe, expect, it } from 'vitest';
import {
  createAccountExportHandler,
  createAccountHistoryHandler,
  createAccountMeHandler,
} from './account-data';
import type { SupabaseConfig } from './env';
import type { FetchLike } from './upstream';

const SUPABASE: SupabaseConfig = {
  url: 'https://example.supabase.co',
  serviceRoleKey: 'service-role-secret',
};

interface CallLog {
  url: string;
  method: string;
  body?: string;
}

interface SupabaseFetchOptions {
  authOk?: boolean;
  authBody?: Record<string, unknown>;
  profileRows?: unknown[];
  bindingRows?: unknown[];
  savedRows?: unknown[];
  snapshotRows?: unknown[];
  entityRows?: unknown[];
  savedDeleteStatus?: number;
  snapshotDeleteStatus?: number;
  adminDeleteStatus?: number;
}

function makeSupabaseFetch(
  options: SupabaseFetchOptions = {},
): { fetchImpl: FetchLike; calls: CallLog[] } {
  const calls: CallLog[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      body: typeof init.body === 'string' ? init.body : undefined,
    });

    if (url.endsWith('/auth/v1/user')) {
      if (options.authOk === false) {
        return new Response(JSON.stringify({ message: 'invalid jwt' }), { status: 401 });
      }
      return new Response(
        JSON.stringify(options.authBody ?? { id: 'user-uuid-123', email: 'chief@example.com' }),
        { status: 200 },
      );
    }

    if (url.includes('/auth/v1/admin/users/')) {
      return new Response(null, { status: options.adminDeleteStatus ?? 200 });
    }

    if (url.includes('/rest/v1/profiles')) {
      return new Response(JSON.stringify(options.profileRows ?? []), { status: 200 });
    }

    if (url.includes('linked_coc_accounts')) {
      if (init.method === 'GET') {
        return new Response(JSON.stringify(options.bindingRows ?? []), { status: 200 });
      }
      return new Response(null, { status: 204 });
    }

    if (url.includes('/rest/v1/user_saved_entities')) {
      if (init.method === 'GET') {
        return new Response(JSON.stringify(options.savedRows ?? []), { status: 200 });
      }
      return new Response(null, { status: options.savedDeleteStatus ?? 204 });
    }

    if (url.includes('/rest/v1/player_progression_snapshots')) {
      if (init.method === 'GET') {
        return new Response(JSON.stringify(options.snapshotRows ?? []), { status: 200 });
      }
      return new Response(null, { status: options.snapshotDeleteStatus ?? 204 });
    }

    if (url.includes('/rest/v1/entity_stats')) {
      if (init.method === 'GET') {
        return new Response(JSON.stringify(options.entityRows ?? []), { status: 200 });
      }
      return new Response(null, { status: 204 });
    }

    return new Response('', { status: 404 });
  };

  return { fetchImpl, calls };
}

const BOUND_ROWS = [
  {
    user_id: 'user-uuid-123',
    player_tag: '#2PP',
    player_name: 'ChiefTester',
    town_hall_level: 16,
    verified_at: '2026-12-01T00:00:00Z',
  },
];

function authedRequest(path: string, method: string, body?: string): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      Authorization: 'Bearer valid-jwt',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body,
  });
}

describe('createAccountExportHandler', () => {
  it('rejects non-GET methods with 405', async () => {
    const handler = createAccountExportHandler({ supabase: SUPABASE });
    const res = await handler(authedRequest('/api/account/export', 'DELETE'));
    expect(res.status).toBe(405);
  });

  it('returns 503 when Supabase is not configured', async () => {
    const handler = createAccountExportHandler({ supabase: null });
    const res = await handler(authedRequest('/api/account/export', 'GET'));
    expect(res.status).toBe(503);
  });

  it('returns 401 without a bearer token', async () => {
    const handler = createAccountExportHandler({ supabase: SUPABASE });
    const res = await handler(new Request('http://localhost/api/account/export'));
    expect(res.status).toBe(401);
  });

  it('returns 401 when JWT verification fails', async () => {
    const { fetchImpl } = makeSupabaseFetch({ authOk: false });
    const handler = createAccountExportHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/export', 'GET'));
    expect(res.status).toBe(401);
  });

  it('exports every user-owned row plus the bound tag history', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({
      profileRows: [{ display_name: 'Kent', show_on_community_stats: true }],
      bindingRows: BOUND_ROWS,
      savedRows: [
        { kind: 'player_bookmark', target_key: '#2PP', label: 'me', updated_at: '2026-12-02T00:00:00Z' },
      ],
      snapshotRows: [
        { player_tag: '#2PP', snapshot_date: '2026-12-01', rushed_pct: 12.5, trophies: 5200 },
        { player_tag: '#2PP', snapshot_date: '2026-12-07', rushed_pct: 11.9, trophies: 5260 },
      ],
      entityRows: [{ entity_key: 'player:#2PP', is_verified_bound: true, view_count: 4 }],
    });
    const handler = createAccountExportHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/export', 'GET'));

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect((body.account as Record<string, unknown>).userId).toBe('user-uuid-123');
    expect((body.account as Record<string, unknown>).email).toBe('chief@example.com');
    expect((body.profile as Record<string, unknown>).display_name).toBe('Kent');
    expect((body.linkedCocAccount as Record<string, unknown>).player_tag).toBe('#2PP');
    expect(body.savedEntities).toHaveLength(1);
    expect(body.progressionSnapshots).toHaveLength(2);
    expect((body.entityStats as Record<string, unknown>).is_verified_bound).toBe(true);
    expect(typeof body.exportedAt).toBe('string');

    // The export reads carry the caller's filters and deterministic order.
    const profileCall = calls.find((c) => c.url.includes('/rest/v1/profiles'));
    expect(profileCall?.url).toContain('user_id=eq.user-uuid-123');
    const snapshotCall = calls.find((c) => c.url.includes('player_progression_snapshots'));
    expect(snapshotCall?.url).toContain('player_tag=eq.%232PP');
    expect(snapshotCall?.url).toContain('order=snapshot_date.asc');
    const savedCall = calls.find((c) => c.url.includes('user_saved_entities'));
    expect(savedCall?.url).toContain('order=updated_at.asc');

    // Private account route: never cached.
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('answers unbound accounts with empty snapshot and stats sections', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({
      profileRows: [{ display_name: 'Kent' }],
      bindingRows: [],
      savedRows: [],
    });
    const handler = createAccountExportHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/export', 'GET'));

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.linkedCocAccount).toBeNull();
    expect(body.savedEntities).toStrictEqual([]);
    expect(body.progressionSnapshots).toStrictEqual([]);
    expect(body.entityStats).toBeNull();
    // No snapshot reads happen for an unbound account.
    expect(calls.some((c) => c.url.includes('player_progression_snapshots'))).toBe(false);
  });

  it('degrades a failed table read to an empty section, not an error', async () => {
    const { fetchImpl } = makeSupabaseFetch({ profileRows: [] });
    // Corrupt the profile read by pointing every profiles request at 500.
    const failing: FetchLike = async (url, init) => {
      if (url.includes('/rest/v1/profiles')) {
        return new Response('', { status: 500 });
      }
      return fetchImpl(url, init);
    };
    const handler = createAccountExportHandler({ supabase: SUPABASE, fetchImpl: failing });
    const res = await handler(authedRequest('/api/account/export', 'GET'));

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.profile).toBeNull();
  });
});

describe('createAccountHistoryHandler', () => {
  it('rejects non-POST methods with 405', async () => {
    const handler = createAccountHistoryHandler({ supabase: SUPABASE });
    const res = await handler(authedRequest('/api/account/clear-history', 'GET'));
    expect(res.status).toBe(405);
  });

  it('returns 400 when the body says confirm false', async () => {
    const { fetchImpl } = makeSupabaseFetch();
    const handler = createAccountHistoryHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(
      authedRequest('/api/account/clear-history', 'POST', JSON.stringify({ confirm: false })),
    );
    expect(res.status).toBe(400);
  });

  it('returns 400 for a malformed JSON body', async () => {
    const { fetchImpl } = makeSupabaseFetch();
    const handler = createAccountHistoryHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(
      authedRequest('/api/account/clear-history', 'POST', 'not-json'),
    );
    expect(res.status).toBe(400);
  });

  it('deletes saved entities and the bound tag snapshots', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ bindingRows: BOUND_ROWS });
    const handler = createAccountHistoryHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(
      authedRequest('/api/account/clear-history', 'POST', JSON.stringify({ confirm: true })),
    );

    expect(res.status).toBe(200);
    expect(((await res.json()) as { cleared: boolean }).cleared).toBe(true);

    const savedDelete = calls.find(
      (c) => c.url.includes('user_saved_entities') && c.method === 'DELETE',
    );
    expect(savedDelete?.url).toContain('user_id=eq.user-uuid-123');
    const snapshotDelete = calls.find(
      (c) => c.url.includes('player_progression_snapshots') && c.method === 'DELETE',
    );
    expect(snapshotDelete?.url).toContain('player_tag=eq.%232PP');
  });

  it('skips the snapshot delete when the account is unbound', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ bindingRows: [] });
    const handler = createAccountHistoryHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/clear-history', 'POST'));

    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('player_progression_snapshots'))).toBe(false);
  });

  it('accepts an empty body as a confirmed clear', async () => {
    const { fetchImpl } = makeSupabaseFetch();
    const handler = createAccountHistoryHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/clear-history', 'POST'));
    expect(res.status).toBe(200);
  });

  it('answers 500 when the saved entities delete fails', async () => {
    const { fetchImpl } = makeSupabaseFetch({ savedDeleteStatus: 500 });
    const handler = createAccountHistoryHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/clear-history', 'POST'));
    expect(res.status).toBe(500);
  });
});

describe('createAccountMeHandler', () => {
  it('rejects non-DELETE methods with 405', async () => {
    const handler = createAccountMeHandler({ supabase: SUPABASE });
    const res = await handler(authedRequest('/api/account/me', 'GET'));
    expect(res.status).toBe(405);
  });

  it('purges the bound tag history, resets the verified mark, then deletes the auth user', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ bindingRows: BOUND_ROWS });
    const handler = createAccountMeHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/me', 'DELETE'));

    expect(res.status).toBe(200);
    expect(((await res.json()) as { deleted: boolean }).deleted).toBe(true);

    const snapshotDeleteIndex = calls.findIndex(
      (c) => c.url.includes('player_progression_snapshots') && c.method === 'DELETE',
    );
    const entityPatchIndex = calls.findIndex(
      (c) => c.url.includes('/rest/v1/entity_stats') && c.method === 'PATCH',
    );
    const adminDeleteIndex = calls.findIndex((c) => c.url.includes('/auth/v1/admin/users/'));

    expect(snapshotDeleteIndex).toBeGreaterThanOrEqual(0);
    expect(entityPatchIndex).toBeGreaterThan(snapshotDeleteIndex);
    expect(adminDeleteIndex).toBeGreaterThan(entityPatchIndex);
    expect(calls[adminDeleteIndex]?.url).toContain('/auth/v1/admin/users/user-uuid-123');
    expect(calls[adminDeleteIndex]?.method).toBe('DELETE');
    expect(calls[entityPatchIndex]?.body).toContain('"is_verified_bound":false');
  });

  it('deletes the auth user alone when the account is unbound', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({ bindingRows: [] });
    const handler = createAccountMeHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/me', 'DELETE'));

    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('player_progression_snapshots'))).toBe(false);
    expect(calls.some((c) => c.url.includes('/rest/v1/entity_stats'))).toBe(false);
    expect(calls.some((c) => c.url.includes('/auth/v1/admin/users/user-uuid-123'))).toBe(true);
  });

  it('answers 500 when the auth admin delete fails', async () => {
    const { fetchImpl } = makeSupabaseFetch({ adminDeleteStatus: 500 });
    const handler = createAccountMeHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(authedRequest('/api/account/me', 'DELETE'));
    expect(res.status).toBe(500);
  });

  it('still deletes the account when the bound tag read fails', async () => {
    // linked_coc_accounts GET answers 500: readRows reads it as empty.
    const base = makeSupabaseFetch({ bindingRows: BOUND_ROWS });
    const failing: FetchLike = async (url, init) => {
      if (url.includes('linked_coc_accounts') && (init.method ?? 'GET') === 'GET') {
        return new Response('', { status: 500 });
      }
      return base.fetchImpl(url, init);
    };
    const handler = createAccountMeHandler({ supabase: SUPABASE, fetchImpl: failing });
    const res = await handler(authedRequest('/api/account/me', 'DELETE'));
    expect(res.status).toBe(200);
  });
});

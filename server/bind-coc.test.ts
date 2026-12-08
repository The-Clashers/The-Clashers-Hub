import { describe, expect, it } from 'vitest';
import { createBindCocHandler } from './bind-coc';
import type { SupabaseConfig } from './env';
import type { FetchLike } from './upstream';

const SUPABASE: SupabaseConfig = {
  url: 'https://example.supabase.co',
  serviceRoleKey: 'service-role-secret',
};

const SAMPLE_PLAYER_BODY = JSON.stringify({
  tag: '#2PP',
  name: 'ChiefTester',
  townHallLevel: 16,
  trophies: 5200,
  warStars: 950,
  donations: 410,
  clan: { tag: '#CLAN1', name: 'Test Clan' },
  heroes: [{ name: 'Barbarian King', level: 90, maxLevel: 95, village: 'home' }],
  troops: [{ name: 'Barbarian', level: 11, maxLevel: 12, village: 'home' }],
  spells: [{ name: 'Lightning Spell', level: 10, maxLevel: 11, village: 'home' }],
  heroEquipment: [],
});

interface CallLog {
  url: string;
  method: string;
  body?: string;
}

function makeSupabaseFetch(options: {
  authOk?: boolean;
  upsertStatus?: number;
  upsertBody?: string;
  bindingGetRows?: unknown[];
} = {}): { fetchImpl: FetchLike; calls: CallLog[] } {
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
      return new Response(JSON.stringify({ id: 'user-uuid-123' }), { status: 200 });
    }

    if (url.includes('/rest/v1/linked_coc_accounts')) {
      if ((init.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify(options.bindingGetRows ?? []), { status: 200 });
      }
      const status = options.upsertStatus ?? 201;
      return new Response(options.upsertBody ?? '', { status });
    }

    if (url.includes('/rest/v1/player_progression_snapshots')) {
      return new Response('', { status: 201 });
    }

    if (url.includes('/rest/v1/entity_stats')) {
      return new Response('', { status: 204 });
    }

    return new Response('', { status: 404 });
  };

  return { fetchImpl, calls };
}

describe('createBindCocHandler', () => {
  it('rejects non-POST/DELETE methods with 405', async () => {
    const handler = createBindCocHandler({ supabase: SUPABASE });
    const res = await handler(new Request('http://localhost/api/account/bind-coc', { method: 'GET' }));
    expect(res.status).toBe(405);
  });

  it('returns 401 when Authorization header is missing', async () => {
    const handler = createBindCocHandler({ supabase: SUPABASE });
    const res = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'POST',
        body: JSON.stringify({ playerTag: '#2PP', apiToken: 'tok' }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it('returns 401 when Supabase JWT verification fails', async () => {
    const { fetchImpl } = makeSupabaseFetch({ authOk: false });
    const handler = createBindCocHandler({ supabase: SUPABASE, fetchImpl });
    const res = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'POST',
        headers: { Authorization: 'Bearer bad-jwt' },
        body: JSON.stringify({ playerTag: '#2PP', apiToken: 'tok' }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it('returns 400 for invalid player tag or missing apiToken', async () => {
    const { fetchImpl } = makeSupabaseFetch();
    const handler = createBindCocHandler({ supabase: SUPABASE, fetchImpl });

    const badTagRes = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({ playerTag: '!!!', apiToken: 'tok' }),
      }),
    );
    expect(badTagRes.status).toBe(400);

    const emptyTokenRes = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({ playerTag: '#2PP', apiToken: '   ' }),
      }),
    );
    expect(emptyTokenRes.status).toBe(400);
  });

  it('maps invalid or expired CoC token (400/403/non-ok) to 422 invalid_coc_token', async () => {
    const { fetchImpl } = makeSupabaseFetch();

    for (const upstream of [
      { status: 400, body: JSON.stringify({ reason: 'invalidToken' }) },
      { status: 403, body: JSON.stringify({ reason: 'accessDenied' }) },
      { status: 200, body: JSON.stringify({ tag: '#2PP', status: 'invalid' }) },
    ]) {
      const handler = createBindCocHandler({
        supabase: SUPABASE,
        fetchImpl,
        postUpstreamFn: async () => upstream,
      });
      const res = await handler(
        new Request('http://localhost/api/account/bind-coc', {
          method: 'POST',
          headers: { Authorization: 'Bearer valid-jwt' },
          body: JSON.stringify({ playerTag: '2pp', apiToken: 'expired-tok' }),
        }),
      );
      expect(res.status).toBe(422);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe('invalid_coc_token');
      expect(body.tag).toBe('#2PP');
      expect(String(body.detail)).toContain('Settings -> More Settings');
    }
  });

  it('returns 409 when player_tag is already bound to another account', async () => {
    const { fetchImpl } = makeSupabaseFetch({
      upsertStatus: 409,
      upsertBody: JSON.stringify({ code: '23505', message: 'duplicate key value' }),
    });
    const handler = createBindCocHandler({
      supabase: SUPABASE,
      fetchImpl,
      postUpstreamFn: async () => ({ status: 200, body: JSON.stringify({ status: 'ok' }) }),
      fetchUpstreamFn: async () => ({ status: 200, body: SAMPLE_PLAYER_BODY }),
    });
    const res = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({ playerTag: '#2PP', apiToken: 'good-tok' }),
      }),
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('bad_request');
    expect(String(body.detail)).toContain('already bound');
  });

  it('verifies token, upserts 1:1 binding, seeds snapshot, marks entity_stats, and discards apiToken', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch();
    const fixedNow = new Date('2026-12-08T12:00:00.000Z');
    const handler = createBindCocHandler({
      supabase: SUPABASE,
      fetchImpl,
      postUpstreamFn: async (path, payload) => {
        expect(path).toBe('/players/%232PP/verifytoken');
        expect(payload).toEqual({ token: 'secret-in-game-tok' });
        return { status: 200, body: JSON.stringify({ tag: '#2PP', token: 'secret-in-game-tok', status: 'ok' }) };
      },
      fetchUpstreamFn: async (path) => {
        expect(path).toBe('/players/%232PP');
        return { status: 200, body: SAMPLE_PLAYER_BODY };
      },
      now: () => fixedNow,
    });

    const res = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({ playerTag: '2pp', apiToken: 'secret-in-game-tok' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const json = (await res.json()) as { bound: Record<string, unknown> };
    expect(json.bound).toEqual({
      playerTag: '#2PP',
      playerName: 'ChiefTester',
      townHallLevel: 16,
      clanTag: '#CLAN1',
      clanName: 'Test Clan',
      verifiedAt: '2026-12-08T12:00:00.000Z',
    });

    // Ensure apiToken was never sent to Supabase Postgres.
    for (const call of calls) {
      expect(call.body ?? '').not.toContain('secret-in-game-tok');
    }

    const bindCall = calls.find((c) => c.url.includes('linked_coc_accounts'));
    expect(bindCall?.method).toBe('POST');
    expect(bindCall?.body).toContain('"user_id":"user-uuid-123"');
    expect(bindCall?.body).toContain('"player_tag":"#2PP"');

    const snapshotCall = calls.find((c) => c.url.includes('player_progression_snapshots'));
    expect(snapshotCall?.method).toBe('POST');
    expect(snapshotCall?.body).toContain('"snapshot_date":"2026-12-08"');

    const statsCall = calls.find((c) => c.url.includes('entity_stats'));
    expect(statsCall?.method).toBe('PATCH');
    expect(statsCall?.body).toBe('{"is_verified_bound":true}');
  });

  it('deletes the 1:1 binding on DELETE /api/account/bind-coc', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch();
    const handler = createBindCocHandler({ supabase: SUPABASE, fetchImpl });

    const res = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-jwt' },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unbound: true });

    const delCall = calls.find(
      (c) => c.url.includes('linked_coc_accounts') && c.method === 'DELETE',
    );
    expect(delCall?.url).toContain('user_id=eq.user-uuid-123');
  });

  it('resets the verified-owner mark when the unbound tag is known', async () => {
    const { fetchImpl, calls } = makeSupabaseFetch({
      bindingGetRows: [{ player_tag: '#2PP' }],
    });
    const handler = createBindCocHandler({ supabase: SUPABASE, fetchImpl });

    const res = await handler(
      new Request('http://localhost/api/account/bind-coc', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-jwt' },
      }),
    );
    expect(res.status).toBe(200);

    const getCall = calls.find(
      (c) => c.url.includes('linked_coc_accounts') && c.method === 'GET',
    );
    expect(getCall?.url).toContain('select=player_tag');

    const patchCall = calls.find(
      (c) => c.url.includes('/rest/v1/entity_stats') && c.method === 'PATCH',
    );
    expect(patchCall?.url).toContain('entity_key=eq.player%3A%232PP');
    expect(patchCall?.body).toBe('{"is_verified_bound":false}');
  });
});

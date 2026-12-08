import { describe, expect, it } from 'vitest';
import {
  AccountBindError,
  asLinkedCocAccount,
  bindCocAccount,
  COC_TOKEN_HELPER_COPY,
  unbindCocAccount,
} from './account';

describe('asLinkedCocAccount', () => {
  it('parses both camelCase API responses and snake_case DB rows', () => {
    const camel = asLinkedCocAccount({
      playerTag: '#2PP',
      playerName: 'Chief',
      townHallLevel: 16,
      clanTag: '#CLAN',
      clanName: 'Clan',
      verifiedAt: '2026-12-08T12:00:00Z',
    });
    expect(camel).toEqual({
      playerTag: '#2PP',
      playerName: 'Chief',
      townHallLevel: 16,
      clanTag: '#CLAN',
      clanName: 'Clan',
      verifiedAt: '2026-12-08T12:00:00Z',
    });

    const snake = asLinkedCocAccount({
      player_tag: '#9XY',
      player_name: 'Archer',
      town_hall_level: 15,
      clan_tag: null,
      clan_name: null,
      verified_at: '2026-12-08T12:00:00Z',
    });
    expect(snake).toEqual({
      playerTag: '#9XY',
      playerName: 'Archer',
      townHallLevel: 15,
      clanTag: null,
      clanName: null,
      verifiedAt: '2026-12-08T12:00:00Z',
    });
  });

  it('returns null for incomplete objects', () => {
    expect(asLinkedCocAccount(null)).toBeNull();
    expect(asLinkedCocAccount({ playerTag: '#2PP' })).toBeNull();
  });
});

describe('bindCocAccount', () => {
  it('returns the bound account on 200', async () => {
    const bound = await bindCocAccount('jwt-123', '#2PP', 'tok-1', async (url, init) => {
      expect(url).toBe('/api/account/bind-coc');
      expect(init?.method).toBe('POST');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer jwt-123');
      return new Response(
        JSON.stringify({
          bound: {
            playerTag: '#2PP',
            playerName: 'Chief',
            townHallLevel: 16,
            clanTag: null,
            clanName: null,
            verifiedAt: '2026-12-08T12:00:00Z',
          },
        }),
        { status: 200 },
      );
    });

    expect(bound.playerTag).toBe('#2PP');
    expect(bound.townHallLevel).toBe(16);
  });

  it('maps 422 invalid_coc_token with Settings -> More Settings helper copy', async () => {
    await expect(
      bindCocAccount('jwt-123', '#2PP', 'bad-tok', async () =>
        new Response(JSON.stringify({ error: 'invalid_coc_token', tag: '#2PP' }), { status: 422 }),
      ),
    ).rejects.toMatchObject({
      kind: 'invalid_coc_token',
      message: COC_TOKEN_HELPER_COPY,
    });
  });

  it('maps 409 already_bound', async () => {
    try {
      await bindCocAccount('jwt-123', '#2PP', 'tok', async () =>
        new Response(JSON.stringify({ error: 'bad_request', detail: 'Tag already bound' }), {
          status: 409,
        }),
      );
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(AccountBindError);
      expect((err as AccountBindError).kind).toBe('already_bound');
    }
  });
});

describe('unbindCocAccount', () => {
  it('sends DELETE with Authorization header', async () => {
    await expect(
      unbindCocAccount('jwt-123', async (url, init) => {
        expect(url).toBe('/api/account/bind-coc');
        expect(init?.method).toBe('DELETE');
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer jwt-123');
        return new Response(JSON.stringify({ unbound: true }), { status: 200 });
      }),
    ).resolves.toBeUndefined();
  });
});

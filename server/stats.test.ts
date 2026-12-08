import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStatsHandler, OFFLINE_STATS_BODY, withStatsAge } from './stats';
import type { StatsRecorderClient } from './stats-recorder';

function makeRecorder(overrides: Partial<StatsRecorderClient> = {}): StatsRecorderClient {
  return {
    recordPlayerAudit: vi.fn(async () => {}),
    recordClanAudit: vi.fn(async () => {}),
    bumpPlatform: vi.fn(async () => {}),
    readStats: vi.fn(async () => ({ platform: { totalPlayerAudits: 7 } })),
    runMaintenance: vi.fn(async () => ({ deletedApiCacheRows: 0 })),
    ...overrides,
  };
}

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe('withStatsAge', () => {
  it('injects fetchedAt and seconds since the aggregate was built', () => {
    expect(withStatsAge({ available: true }, 1_000, 6_500)).toBe('{"available":true,"fetchedAt":1000,"age":5}');
  });

  it('never reports a negative age for clock skew', () => {
    expect(withStatsAge({ available: true }, 5_000, 4_000)).toBe('{"available":true,"fetchedAt":5000,"age":0}');
  });
});

describe('createStatsHandler', () => {
  it('answers the offline shape with available=false and no-store when no recorder exists', async () => {
    const handler = createStatsHandler({ recorder: null });
    const response = await handler(new Request('https://x/api/stats'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ ...OFFLINE_STATS_BODY });
    expect(body.available).toBe(false);
  });

  it('serves the aggregate with Edge ISR headers and a MISS on the first read', async () => {
    const recorder = makeRecorder();
    const handler = createStatsHandler({ recorder });
    const response = await handler(new Request('https://x/api/stats'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=0, s-maxage=300, stale-while-revalidate=1800',
    );
    expect(response.headers.get('x-cache')).toBe('MISS');
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.available).toBe(true);
    expect(body.platform).toEqual({ totalPlayerAudits: 7 });
    expect(recorder.readStats).toHaveBeenCalledTimes(1);
  });

  it('serves the L2 copy on the second read without touching the recorder again', async () => {
    const recorder = makeRecorder();
    const handler = createStatsHandler({ recorder });
    await handler(new Request('https://x/api/stats'));
    const response = await handler(new Request('https://x/api/stats'));
    expect(response.headers.get('x-cache')).toBe('HIT');
    expect(recorder.readStats).toHaveBeenCalledTimes(1);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.available).toBe(true);
  });

  it('answers the offline shape without caching when the recorder cannot reach the database', async () => {
    const recorder = makeRecorder({ readStats: vi.fn(async () => null) });
    const handler = createStatsHandler({ recorder });
    const response = await handler(new Request('https://x/api/stats'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.available).toBe(false);
  });

  it('rejects a non-GET method', async () => {
    const handler = createStatsHandler({ recorder: null });
    const response = await handler(new Request('https://x/api/stats', { method: 'POST' }));
    expect(response.status).toBe(405);
  });

  describe('maintenance trigger', () => {
    it('locks the trigger without CRON_SECRET configured', async () => {
      delete process.env.CRON_SECRET;
      const handler = createStatsHandler({ recorder: makeRecorder() });
      const response = await handler(new Request('https://x/api/stats?maintenance=1'));
      expect(response.status).toBe(401);
    });

    it('rejects a wrong bearer token', async () => {
      process.env.CRON_SECRET = 'sekrit';
      const handler = createStatsHandler({ recorder: makeRecorder() });
      const response = await handler(
        new Request('https://x/api/stats?maintenance=1', {
          headers: { authorization: 'Bearer wrong' },
        }),
      );
      expect(response.status).toBe(401);
    });

    it('rejects a missing authorization header', async () => {
      process.env.CRON_SECRET = 'sekrit';
      const handler = createStatsHandler({ recorder: makeRecorder() });
      const response = await handler(new Request('https://x/api/stats?maintenance=1'));
      expect(response.status).toBe(401);
    });

    it('runs the retention engine and folds its report into the stats body', async () => {
      process.env.CRON_SECRET = 'sekrit';
      const recorder = makeRecorder({
        runMaintenance: vi.fn(async () => ({ deletedApiCacheRows: 3, storagePressure: 'green' })),
      });
      const handler = createStatsHandler({ recorder });
      const response = await handler(
        new Request('https://x/api/stats?maintenance=1', {
          headers: { authorization: 'Bearer sekrit' },
        }),
      );
      expect(response.status).toBe(200);
      expect(recorder.runMaintenance).toHaveBeenCalledTimes(1);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.available).toBe(true);
      expect(body.maintenance).toEqual({ deletedApiCacheRows: 3, storagePressure: 'green' });
    });

    it('serves the plain stats when the retention engine answers null', async () => {
      process.env.CRON_SECRET = 'sekrit';
      const recorder = makeRecorder({ runMaintenance: vi.fn(async () => null) });
      const handler = createStatsHandler({ recorder });
      const response = await handler(
        new Request('https://x/api/stats?maintenance=1', {
          headers: { authorization: 'Bearer sekrit' },
        }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.available).toBe(true);
      expect(body.maintenance).toBeUndefined();
    });
  });
});

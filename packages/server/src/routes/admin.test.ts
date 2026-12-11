import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';

const store = vi.hoisted(() => ({
  listAlerts: vi.fn(),
  markAlertSeen: vi.fn(),
  markAllAlertsSeen: vi.fn(),
  readOverrides: vi.fn(),
  writeOverride: vi.fn(),
  readPushDay: vi.fn(),
  recordPushFailure: vi.fn(),
  readSnoozes: vi.fn(),
  writeSnooze: vi.fn(),
  deleteSnoozes: vi.fn(),
}));
vi.mock('../lib/alerts/store.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/alerts/store.js')>()), ...store }));

const ntfy = vi.hoisted(() => ({ fetch: vi.fn() }));

import { createApp } from '../app.js';

const KEY = 'k'.repeat(40);
const TOPIC = 'cm-alerts-topicZ81kq0PlmA7cB2nW9rY';
const TOKEN = 'tk_tokenZ81kq0PlmA7cB2nW9rYxxxxx';

/** Every admin route, with a body where it takes one. */
const ROUTES: Array<{ method: string; path: string; body?: unknown }> = [
  { method: 'GET', path: '/api/admin/alerts' },
  { method: 'POST', path: '/api/admin/alerts/1/seen' },
  { method: 'PUT', path: '/api/admin/push-settings/source_stale', body: { enabled: false, priority: 2 } },
  { method: 'POST', path: '/api/admin/push-test' },
  { method: 'POST', path: '/api/admin/alerts/seen' },
  { method: 'PUT', path: '/api/admin/snoozes/ingest-traffic', body: { until: null } },
  { method: 'DELETE', path: '/api/admin/snoozes/ingest-traffic' },
];

describe('admin API', () => {
  let server: Server;
  let baseUrl: string;
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    const { app } = await createApp({ skipScheduler: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://localhost:${typeof addr === 'object' && addr ? addr.port : 0}`;
        resolve();
      });
    });
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    vi.stubEnv('ADMIN_KEY', KEY);
    vi.stubEnv('NTFY_TOPIC', TOPIC);
    vi.stubEnv('NTFY_TOKEN', TOKEN);
    store.listAlerts.mockResolvedValue([{ id: 1, kind: 'source_stale', severity: 'warning', title: 'Stale: pollen (berlin)', message: 'm', count: 1, firstOccurredAt: '', lastOccurredAt: '', seenAt: null, pushedAt: null }]);
    store.markAlertSeen.mockResolvedValue(true);
    store.markAllAlertsSeen.mockResolvedValue(4);
    store.readOverrides.mockResolvedValue([]);
    store.writeOverride.mockResolvedValue({ kind: 'source_stale', enabled: false, priority: 2, updatedAt: '' });
    store.readPushDay.mockResolvedValue({ sent: 3, lastFailure: { at: '2026-12-08T00:00:00Z', reason: 'HTTP 429' } });
    store.recordPushFailure.mockResolvedValue(undefined);
    store.readSnoozes.mockResolvedValue([{ jobName: 'ingest-traffic', until: null, createdAt: '2026-12-10T00:00:00Z' }]);
    store.writeSnooze.mockResolvedValue(undefined);
    store.deleteSnoozes.mockResolvedValue(1);
    // Only ntfy's calls are faked; the test's own requests go through
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).startsWith('https://ntfy.sh') ? ntfy.fetch(input, init) : realFetch(input, init));
    ntfy.fetch.mockResolvedValue(new Response('{}', { status: 200 }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function call(route: (typeof ROUTES)[number], key?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (key !== undefined) headers.Authorization = `Bearer ${key}`;
    return realFetch(`${baseUrl}${route.path}`, { method: route.method, headers, body: route.body ? JSON.stringify(route.body) : undefined });
  }

  it('refuses every route without the key, with a wrong key, or with another scheme', async () => {
    for (const route of ROUTES) {
      expect((await call(route)).status, `${route.method} ${route.path} without a key`).toBe(401);
      expect((await call(route, 'k'.repeat(39) + 'x')).status, `${route.method} ${route.path} wrong key`).toBe(401);
      const basic = await realFetch(`${baseUrl}${route.path}`, { method: route.method, headers: { Authorization: `Basic ${KEY}` } });
      expect(basic.status).toBe(401);
    }
    expect(store.listAlerts).not.toHaveBeenCalled();
    expect(store.markAlertSeen).not.toHaveBeenCalled();
    expect(store.markAllAlertsSeen).not.toHaveBeenCalled();
    expect(store.writeOverride).not.toHaveBeenCalled();
    expect(store.writeSnooze).not.toHaveBeenCalled();
    expect(store.deleteSnoozes).not.toHaveBeenCalled();
    expect(ntfy.fetch).not.toHaveBeenCalled();
  });

  it('answers 404 on every route when no key, or a short one, is set on the server', async () => {
    for (const key of ['', 'short-key']) {
      vi.stubEnv('ADMIN_KEY', key);
      for (const route of ROUTES) expect((await call(route, key)).status).toBe(404);
    }
    expect(ntfy.fetch).not.toHaveBeenCalled();
  });

  it('serves the alerts, the kinds and the push status with the key, never the topic or the token', async () => {
    const res = await call(ROUTES[0]!, KEY);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(text).not.toContain(TOPIC);
    expect(text).not.toContain(TOKEN);
    const body = JSON.parse(text);
    expect(body.push).toEqual({ configured: true, cap: { sent: 3, limit: 50 }, lastFailure: { at: '2026-12-08T00:00:00Z', reason: 'HTTP 429' } });
    expect(body.kinds.map((k: { kind: string }) => k.kind)).toContain('server_crash');
    expect(body.alerts).toHaveLength(1);
    expect(body.snoozes).toEqual([{ jobName: 'ingest-traffic', until: null, createdAt: '2026-12-10T00:00:00Z' }]);
  });

  it('snoozes a source until it is back or until a time within 90 days, and lifts it', async () => {
    expect((await call(ROUTES[5]!, KEY)).status).toBe(200);
    expect(store.writeSnooze).toHaveBeenLastCalledWith('ingest-traffic', null);

    const inAWeek = new Date(Date.now() + 7 * 86_400_000).toISOString();
    expect((await call({ ...ROUTES[5]!, body: { until: inAWeek } }, KEY)).status).toBe(200);
    expect(store.writeSnooze).toHaveBeenLastCalledWith('ingest-traffic', inAWeek);

    const past = new Date(Date.now() - 60_000).toISOString();
    const tooFar = new Date(Date.now() + 91 * 86_400_000).toISOString();
    for (const until of [past, tooFar, 'tomorrow', undefined]) {
      expect((await call({ ...ROUTES[5]!, body: { until } }, KEY)).status, String(until)).toBe(400);
    }
    expect((await call({ ...ROUTES[5]!, path: '/api/admin/snoozes/Bad%20Job' }, KEY)).status).toBe(400);
    expect(store.writeSnooze).toHaveBeenCalledTimes(2);

    const res = await call(ROUTES[6]!, KEY);
    expect(await res.json()).toEqual({ ok: true });
    expect(store.deleteSnoozes).toHaveBeenCalledWith(['ingest-traffic']);
  });

  it('marks every unseen alert seen at once and says how many', async () => {
    const res = await call(ROUTES[4]!, KEY);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, marked: 4 });
    expect(store.markAlertSeen).not.toHaveBeenCalled();
  });

  it('saves a valid setting and refuses an invalid one or an unknown kind', async () => {
    expect((await call(ROUTES[2]!, KEY)).status).toBe(200);
    expect(store.writeOverride).toHaveBeenCalledWith('source_stale', false, 2);
    expect((await call({ ...ROUTES[2]!, body: { enabled: true, priority: 6 } }, KEY)).status).toBe(400);
    expect((await call({ ...ROUTES[2]!, body: { enabled: 'yes', priority: 3 } }, KEY)).status).toBe(400);
    expect((await call({ method: 'PUT', path: '/api/admin/push-settings/nope', body: { enabled: true, priority: 3 } }, KEY)).status).toBe(404);
  });

  it('sends the test push, and a failure reports only its reason, logging neither topic nor token', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    let res = await call(ROUTES[3]!, KEY);
    expect(res.status).toBe(200);
    expect(ntfy.fetch).toHaveBeenCalledTimes(1);

    ntfy.fetch.mockRejectedValue(new TypeError(`fetch failed ${TOPIC} ${TOKEN}`));
    res = await call(ROUTES[3]!, KEY);
    const text = await res.text();
    expect(res.status).toBe(502);
    expect(JSON.parse(text)).toEqual({ ok: false, reason: 'request failed' });
    const logged = logs.flatMap((spy) => spy.mock.calls.flat().map(String)).join('\n');
    for (const secret of [TOPIC, TOKEN, KEY]) {
      expect(text).not.toContain(secret);
      expect(logged).not.toContain(secret);
    }
  });
});

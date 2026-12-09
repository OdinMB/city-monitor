import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cutToBytes, publishNtfy, type NtfyPush } from './ntfy.js';

const TOPIC = 'cm-alerts-Zx81kq0PlmA7cB2nW9rY';
const TOKEN = 'tk_secret0123456789abcdefghijkl';

const push: NtfyPush = { title: 'Stale: pollen (berlin)', message: 'old', severity: 'warning', priority: 4, click: 'https://citymonitor.app/admin' };

function respond(...statuses: number[]) {
  const fetchImpl = vi.fn();
  for (const status of statuses) fetchImpl.mockResolvedValueOnce(new Response('{}', { status }));
  return fetchImpl as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe('publishNtfy', () => {
  beforeEach(() => {
    vi.stubEnv('NTFY_TOPIC', TOPIC);
    vi.stubEnv('NTFY_TOKEN', TOKEN);
    vi.stubEnv('NTFY_URL', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('posts to the server root with the topic in the body, never in the URL', async () => {
    const fetchImpl = respond(200);
    expect(await publishNtfy(push, { fetchImpl })).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://ntfy.sh/');
    expect(String(url)).not.toContain(TOPIC);
    expect(JSON.parse(init.body)).toEqual({
      topic: TOPIC, title: push.title, message: 'old', priority: 4, tags: ['warning'], click: push.click,
    });
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('sends no Authorization header without a token', async () => {
    vi.stubEnv('NTFY_TOKEN', '');
    const fetchImpl = respond(200);
    await publishNtfy(push, { fetchImpl });
    expect(fetchImpl.mock.calls[0]![1].headers.Authorization).toBeUndefined();
  });

  it('does nothing without a topic', async () => {
    vi.stubEnv('NTFY_TOPIC', '');
    const fetchImpl = respond(200);
    expect(await publishNtfy(push, { fetchImpl })).toEqual({ ok: false, reason: 'not configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('retries a 5xx once', async () => {
    const fetchImpl = respond(503, 200);
    expect(await publishNtfy(push, { fetchImpl })).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('never retries a 429 or another 4xx', async () => {
    for (const status of [429, 400, 401]) {
      const fetchImpl = respond(status, 200);
      expect(await publishNtfy(push, { fetchImpl })).toEqual({ ok: false, reason: `HTTP ${status}` });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it("names ntfy's own error code, and nothing else from the refusal's body", async () => {
    const body = JSON.stringify({ code: 42901, http: 429, error: `limit reached for ${TOPIC}`, link: 'https://ntfy.sh/docs/publish/#limitations' });
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(body, { status: 429 })) as unknown as typeof fetch;
    const result = await publishNtfy(push, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: 'HTTP 429 (ntfy 42901)' });
    expect(JSON.stringify(result)).not.toContain(TOPIC);
  });

  it('ignores a body that is not ntfy JSON or carries no plain code', async () => {
    for (const body of ['<html>busy</html>', '{"code":"42901"}', '{"code":1.5}', 'null']) {
      const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(body, { status: 429 })) as unknown as typeof fetch;
      expect(await publishNtfy(push, { fetchImpl })).toEqual({ ok: false, reason: 'HTTP 429' });
    }
  });

  it('retries a timeout once, and makes one attempt with retries 0', async () => {
    const timeout = Object.assign(new Error(`timed out posting ${TOPIC}`), { name: 'TimeoutError' });
    const twice = vi.fn().mockRejectedValue(timeout) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    expect(await publishNtfy(push, { fetchImpl: twice })).toEqual({ ok: false, reason: 'timed out' });
    expect(twice).toHaveBeenCalledTimes(2);
    const once = vi.fn().mockRejectedValue(timeout) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    await publishNtfy(push, { fetchImpl: once, retries: 0 });
    expect(once).toHaveBeenCalledTimes(1);
  });

  it("reports a network failure by its code, never the error's text", async () => {
    const err = new TypeError(`fetch failed for ${TOPIC} with ${TOKEN}`, { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) });
    const fetchImpl = vi.fn().mockRejectedValue(err) as unknown as typeof fetch;
    const result = await publishNtfy(push, { fetchImpl });
    expect(result).toEqual({ ok: false, reason: 'ECONNRESET' });
    expect(JSON.stringify(result)).not.toContain(TOPIC);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it('cuts a long message below 4 KB', async () => {
    const fetchImpl = respond(200);
    await publishNtfy({ ...push, message: 'ü'.repeat(5000) }, { fetchImpl });
    const body = JSON.parse(fetchImpl.mock.calls[0]![1].body);
    expect(Buffer.byteLength(body.message, 'utf8')).toBeLessThanOrEqual(4096);
    expect(body.message.endsWith('…')).toBe(true);
  });
});

describe('cutToBytes', () => {
  it('leaves short text alone and never splits a character', () => {
    expect(cutToBytes('abc', 10)).toBe('abc');
    const cut = cutToBytes('😀😀😀😀', 10);
    expect(cut).toBe('😀…');
    expect(Buffer.byteLength(cut, 'utf8')).toBeLessThanOrEqual(10);
  });
});

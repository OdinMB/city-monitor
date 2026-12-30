import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { API_TIMEOUT_MS, fetchJson } from './fetch-json.js';

/** A fetch that never answers, and rejects the way a browser does once its signal aborts. */
function hangingFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise((_resolve, reject) => {
    const signal = init?.signal;
    const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort);
  }));
}

function signalOf(spy: ReturnType<typeof hangingFetch>): AbortSignal {
  const signal = spy.mock.calls[0]?.[1]?.signal;
  if (!signal) throw new Error('fetch was called without a signal');
  return signal;
}

describe('fetchJson', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the parsed body of a successful response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ data: 1 }), { status: 200 }));
    await expect(fetchJson('/api/berlin/weather')).resolves.toEqual({ data: 1 });
  });

  it('throws on a non-2xx status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 503, statusText: 'Service Unavailable' }));
    await expect(fetchJson('/api/berlin/weather')).rejects.toThrow('API error: 503 Service Unavailable');
  });

  it('aborts a request that has not answered within the timeout', async () => {
    const spy = hangingFetch();
    const result = expect(fetchJson('/api/berlin/weather')).rejects.toThrow(`API timeout after ${API_TIMEOUT_MS} ms`);

    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS - 1);
    expect(signalOf(spy).aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(signalOf(spy).aborted).toBe(true);
    await result;
  });

  it('aborts the request when the caller cancels it', async () => {
    const spy = hangingFetch();
    const caller = new AbortController();
    const result = expect(fetchJson('/api/berlin/weather', { signal: caller.signal })).rejects.toThrow(/aborted/);

    caller.abort();
    expect(signalOf(spy).aborted).toBe(true);
    await result;
  });

  it('does not start a request the caller has already cancelled', async () => {
    const spy = hangingFetch();
    const caller = new AbortController();
    caller.abort();
    const result = expect(fetchJson('/api/berlin/weather', { signal: caller.signal })).rejects.toThrow(/aborted/);

    expect(signalOf(spy).aborted).toBe(true);
    await result;
  });

  it('leaves no timer behind once the response has arrived', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await fetchJson('/api/berlin/weather');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sends the given headers and never uses the HTTP cache', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await fetchJson('/api/berlin/events', { headers: { 'X-Test': '1' } });
    expect(spy.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-store', headers: { 'X-Test': '1' } });
  });
});

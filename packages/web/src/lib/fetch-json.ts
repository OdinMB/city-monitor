/**
 * How long one API request may take, body included, before it is aborted.
 *
 * The server answers from its memory cache or Postgres, normally well under a
 * second; 20 s still covers the largest lazy-loaded layers (about 600 KB) on a
 * slow mobile link. Without a bound a hung request blocks its query: React
 * Query starts no new fetch for a key while one is in flight, so the tile would
 * neither refresh nor fail until the browser gives up minutes later.
 */
export const API_TIMEOUT_MS = 20_000;

export interface FetchJsonOptions {
  headers?: Record<string, string>;
  /** React Query's signal: aborts the request when the query is cancelled. */
  signal?: AbortSignal;
}

/**
 * GET a JSON body. Throws on a non-2xx status, after `API_TIMEOUT_MS`, and when
 * `signal` aborts. The timeout and the caller's signal are joined by hand
 * rather than with `AbortSignal.any`, which older Safari versions lack.
 */
export async function fetchJson<T>(url: string, { headers = {}, signal }: FetchJsonOptions = {}): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, API_TIMEOUT_MS);
  const forwardAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) forwardAbort();
  else signal?.addEventListener('abort', forwardAbort, { once: true });

  try {
    const response = await fetch(url, { cache: 'no-store', headers, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`);
    }
    return (await response.json()) as T;
  } catch (err) {
    if (timedOut) throw new Error(`API timeout after ${API_TIMEOUT_MS} ms`);
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

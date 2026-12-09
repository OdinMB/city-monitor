/**
 * One push to ntfy (.context/owner-alerts.md, "Push"). Posts JSON to the
 * server's root with the topic in the body, never in the URL, so nothing that
 * logs a URL can leak it. A failure comes back as a short reason (`HTTP 429`,
 * `HTTP 429 (ntfy 42901)`, `timed out`, a network code), never as error text
 * or a header: the request's
 * headers hold the token and its body the topic.
 *
 * Deliberately plain `fetch`, not the logger's `log.fetch`, and nothing here
 * logs: the caller logs the reason alone.
 */
import type { AlertSeverity, PushPriority } from './kinds.js';

/** Each attempt's limit. */
export const PUBLISH_TIMEOUT_MS = 5_000;
/** ntfy turns a longer message into a file attachment. */
const MAX_MESSAGE_BYTES = 4_096;
/** ntfy answers HTTP 400 above 1 KB of title. */
const MAX_TITLE_BYTES = 1_024;
const DEFAULT_NTFY_URL = 'https://ntfy.sh';

export interface NtfyPush {
  title: string;
  message: string;
  severity: AlertSeverity;
  priority: PushPriority;
  /** Absolute URL opened when the notification is tapped. */
  click?: string;
}

export type PublishResult = { ok: true } | { ok: false; reason: string };

const TAGS: Record<AlertSeverity, string> = {
  critical: 'rotating_light',
  warning: 'warning',
  info: 'information_source',
};

const ELLIPSIS = '…';

/** `text` cut to at most `maxBytes` of UTF-8, ending in an ellipsis when cut; never splits a character. */
export function cutToBytes(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
  const budget = maxBytes - Buffer.byteLength(ELLIPSIS, 'utf8');
  let used = 0;
  let out = '';
  // for…of walks code points, so a surrogate pair is one step
  for (const char of text) {
    used += Buffer.byteLength(char, 'utf8');
    if (used > budget) break;
    out += char;
  }
  return out + ELLIPSIS;
}

/** Whether ntfy is set up; read at call time, so a changed variable needs no restart of this module. */
export function ntfyConfigured(): boolean {
  return Boolean(process.env.NTFY_TOPIC?.trim());
}

class HttpStatusError extends Error {
  constructor(readonly status: number, readonly ntfyCode: number | null = null) {
    super(`HTTP ${status}`);
  }
}

/**
 * ntfy's own error code from a refusal's JSON body (`{"code":42901,…}`), which
 * tells its limits apart: 42901 requests, 42908 daily messages, 42909 failed
 * logins, 40101 unauthorized. Only the number is kept: the body's other fields
 * are free text.
 */
export function ntfyErrorCode(body: string): number | null {
  try {
    const code = (JSON.parse(body) as { code?: unknown } | null)?.code;
    return typeof code === 'number' && Number.isInteger(code) && code >= 10000 && code <= 99999 ? code : null;
  } catch {
    return null;
  }
}

/** Why an attempt failed, in words safe to log and store. */
function failureReason(err: unknown): string {
  if (err instanceof HttpStatusError) return err.ntfyCode ? `HTTP ${err.status} (ntfy ${err.ntfyCode})` : `HTTP ${err.status}`;
  const e = err as { name?: unknown; code?: unknown; cause?: { code?: unknown } } | null;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'timed out';
  const code = typeof e?.cause?.code === 'string' ? e.cause.code : typeof e?.code === 'string' ? e.code : null;
  if (code && /^[A-Z_]+$/.test(code)) return code;
  return 'request failed';
}

/** A timeout, a dropped connection or a 5xx is worth one more try; a 429 or another 4xx is not. */
function retryable(err: unknown): boolean {
  if (err instanceof HttpStatusError) return err.status >= 500;
  return true;
}

export interface PublishOptions {
  /** One retry by default; a process about to exit passes 0. */
  retries?: number;
  /** Each attempt's limit; a process about to exit passes what it has left. */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Publish one push. Never throws. With no topic set, publishes nothing. One
 * retry on a timeout, a dropped connection or a 5xx, each attempt bounded by
 * `PUBLISH_TIMEOUT_MS`; never on a 429 or another 4xx, since ntfy's rate
 * bucket refills one request every 5 s and an immediate retry only spends
 * more of it. A retried timeout can deliver twice; a duplicate push is harmless.
 */
export async function publishNtfy(push: NtfyPush, { retries = 1, timeoutMs = PUBLISH_TIMEOUT_MS, fetchImpl = fetch }: PublishOptions = {}): Promise<PublishResult> {
  const topic = process.env.NTFY_TOPIC?.trim();
  if (!topic) return { ok: false, reason: 'not configured' };
  const token = process.env.NTFY_TOKEN?.trim();
  const base = (process.env.NTFY_URL?.trim() || DEFAULT_NTFY_URL).replace(/\/+$/, '');

  const body = JSON.stringify({
    topic,
    title: cutToBytes(push.title, MAX_TITLE_BYTES),
    message: cutToBytes(push.message, MAX_MESSAGE_BYTES),
    priority: push.priority,
    tags: [TAGS[push.severity]],
    ...(push.click ? { click: push.click } : {}),
  });
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(`${base}/`, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeoutMs) });
      // Read the body so the connection is released; on a refusal it carries ntfy's code.
      const text = await res.text().catch(() => '');
      if (!res.ok) throw new HttpStatusError(res.status, ntfyErrorCode(text));
      return { ok: true };
    } catch (err) {
      lastError = err;
      if (!retryable(err)) break;
    }
  }
  return { ok: false, reason: failureReason(lastError) };
}

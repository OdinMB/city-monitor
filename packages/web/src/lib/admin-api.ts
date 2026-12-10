/**
 * The owner's admin API (server: routes/admin.ts). Every call carries the
 * admin key, which the owner types once on the admin page; it is kept in this
 * browser's localStorage only, never in a cookie, so it is never sent
 * anywhere but these calls.
 */
import { API_BASE } from './api.js';

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type PushPriority = 1 | 2 | 3 | 4 | 5;

export interface AdminAlert {
  id: number;
  kind: string;
  severity: AlertSeverity;
  title: string;
  message: string;
  count: number;
  firstOccurredAt: string;
  lastOccurredAt: string;
  seenAt: string | null;
  pushedAt: string | null;
  /** A stale-source alert's job, which can be snoozed; null for other kinds. */
  source: string | null;
}

/** A source quieted during a known outage. */
export interface AdminSnooze {
  jobName: string;
  /** Null: until the source is fresh again. */
  until: string | null;
  createdAt: string;
}

export interface AdminKindSetting {
  kind: string;
  label: string;
  description: string;
  severity: AlertSeverity;
  enabled: boolean;
  priority: PushPriority;
  isDefault: boolean;
}

export interface AdminPushStatus {
  configured: boolean;
  cap: { sent: number; limit: number };
  lastFailure: { at: string; reason: string } | null;
}

export interface AdminOverview {
  alerts: AdminAlert[];
  kinds: AdminKindSetting[];
  push: AdminPushStatus;
  snoozes: AdminSnooze[];
}

/** A refused key (401), or the admin API being off on the server (404). */
export class AdminAuthError extends Error {
  constructor(readonly status: number) {
    super(status === 404 ? 'The admin API is off on this server (no ADMIN_KEY set).' : 'The admin key was not accepted.');
    this.name = 'AdminAuthError';
  }
}

const KEY_STORAGE = 'cm_admin_key';

export function loadAdminKey(): string | null {
  try {
    return localStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

export function saveAdminKey(key: string | null): void {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Storage blocked: the key lasts as long as the page.
  }
}

async function adminFetch<T>(key: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE}/admin${path}`, {
    method: init.method ?? 'GET',
    headers,
    cache: 'no-store',
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 401 || res.status === 404) throw new AdminAuthError(res.status);
  // The test push answers 502 with its reason in the body
  if (!res.ok && res.status !== 502) throw new Error(`Admin API error: ${res.status}`);
  return res.json() as Promise<T>;
}

export const adminApi = {
  overview: (key: string) => adminFetch<AdminOverview>(key, '/alerts'),
  markSeen: (key: string, id: number) => adminFetch<{ ok: boolean }>(key, `/alerts/${id}/seen`, { method: 'POST' }),
  markAllSeen: (key: string) => adminFetch<{ ok: boolean; marked: number }>(key, '/alerts/seen', { method: 'POST' }),
  updateKind: (key: string, kind: string, enabled: boolean, priority: PushPriority) =>
    adminFetch<{ ok: boolean }>(key, `/push-settings/${encodeURIComponent(kind)}`, { method: 'PUT', body: { enabled, priority } }),
  snooze: (key: string, jobName: string, until: string | null) =>
    adminFetch<{ ok: boolean }>(key, `/snoozes/${encodeURIComponent(jobName)}`, { method: 'PUT', body: { until } }),
  unsnooze: (key: string, jobName: string) =>
    adminFetch<{ ok: boolean }>(key, `/snoozes/${encodeURIComponent(jobName)}`, { method: 'DELETE' }),
  sendTest: (key: string) => adminFetch<{ ok: true } | { ok: false; reason: string }>(key, '/push-test', { method: 'POST' }),
};

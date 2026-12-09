/**
 * Whether and how an owner alert goes out as a push (.context/owner-alerts.md,
 * "Push"): the kind's setting, the claim on the alert (the noise rule), a slot
 * under the daily cap, then the ntfy publish. Also the admin page's settings,
 * status and test push.
 *
 * Never throws. A database error falls back on the settings last read, an
 * unclaimed push and a per-process count, so an alert raised while the
 * database is down still reaches the owner. A crash's decision has a deadline
 * (`notify.ts`), past which it publishes by the settings last read.
 */
import { createLogger } from '../logger.js';
import { ALERT_KINDS, ALERT_KIND_IDS, isPushPriority, kindDefault, type AlertKind, type AlertSeverity, type PushPriority, type PushSetting } from './kinds.js';
import { publishNtfy, ntfyConfigured, type NtfyPush, type PublishOptions, type PublishResult } from './ntfy.js';
import {
  claimPush, claimPushPause, readOverrides, readPushDay, recordPushFailure, releasePush, takePushSlot, writeOverride,
  type AlertInput, type OverrideRow, type PushClaim,
} from './store.js';

const log = createLogger('owner-alerts');

/** At most this many pushes per UTC day; critical ones count but are never turned away. */
export const DAILY_PUSH_CAP = 50;
/** A repeat of an alert still unseen pushes again only this long after its last push. */
export const REPUSH_AFTER_HOURS = 24;

const DEFAULT_SITE_ORIGIN = 'https://citymonitor.app';

/** The admin page, opened when a push is tapped: on the site's first allowed origin. */
export function adminPageUrl(): string {
  const first = process.env.ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).find(Boolean);
  return `${(first || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '')}/admin`;
}

/** The UTC day of `now` as `YYYY-MM-DD`: the cap's day. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Settings: catalog defaults with the owner's overrides
// ---------------------------------------------------------------------------

/**
 * The overrides as this process last read them, for a push the database cannot
 * answer for (in time). Every read replaces the whole copy, so a kind switched
 * off never comes back on during an outage.
 */
let lastRead = new Map<string, PushSetting>();

function remember(rows: OverrideRow[]): void {
  lastRead = new Map(rows.filter((r) => isPushPriority(r.priority)).map((r) => [r.kind, { enabled: r.enabled, priority: r.priority as PushPriority }]));
}

/** How a kind pushes by the overrides last read, without asking the database. */
export function cachedSettingFor(kind: AlertKind): PushSetting {
  return lastRead.get(kind) ?? kindDefault(kind);
}

async function settingFor(kind: AlertKind): Promise<PushSetting> {
  try {
    remember(await readOverrides());
  } catch (err) {
    log.warn(`push settings unavailable (${errorName(err)}): using the settings last read`);
  }
  return cachedSettingFor(kind);
}

export interface KindSetting extends PushSetting {
  kind: AlertKind;
  label: string;
  description: string;
  severity: AlertSeverity;
  /** No override: the catalog's default. */
  isDefault: boolean;
}

/** Every catalogued kind with its override or default. Throws on a database error. */
export async function listKindSettings(): Promise<KindSetting[]> {
  const rows = await readOverrides();
  remember(rows);
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  return ALERT_KIND_IDS.map((kind) => {
    const row = byKind.get(kind);
    const setting = row && isPushPriority(row.priority) ? { enabled: row.enabled, priority: row.priority } : kindDefault(kind);
    const { label, description, severity } = ALERT_KINDS[kind];
    return { kind, label, description, severity, ...setting, isDefault: !row };
  });
}

/** Override one kind's push. Throws on a database error. */
export async function updateKindSetting(kind: AlertKind, setting: PushSetting): Promise<void> {
  const row = await writeOverride(kind, setting.enabled, setting.priority);
  lastRead.set(kind, { enabled: row.enabled, priority: setting.priority });
}

// ---------------------------------------------------------------------------
// The day's count while the database cannot keep it: per process
// ---------------------------------------------------------------------------

const memory = { day: '', sent: 0, pauseSent: false };

function memoryToday(day: string): typeof memory {
  if (memory.day !== day) Object.assign(memory, { day, sent: 0, pauseSent: false });
  return memory;
}

async function takeSlot(day: string, critical: boolean): Promise<boolean> {
  try {
    return await takePushSlot(day, critical, DAILY_PUSH_CAP);
  } catch (err) {
    log.warn(`push count unavailable (${errorName(err)}): counting in memory`);
    const today = memoryToday(day);
    if (!critical && today.sent >= DAILY_PUSH_CAP) return false;
    today.sent += 1;
    return true;
  }
}

async function claimPause(day: string): Promise<boolean> {
  try {
    return await claimPushPause(day, DAILY_PUSH_CAP);
  } catch {
    const today = memoryToday(day);
    if (today.pauseSent || today.sent < DAILY_PUSH_CAP) return false;
    today.pauseSent = true;
    return true;
  }
}

/** Test-only: forget the settings last read and the in-process count. */
export function _resetPushState(): void {
  lastRead = new Map();
  Object.assign(memory, { day: '', sent: 0, pauseSent: false });
}

// ---------------------------------------------------------------------------
// The decision
// ---------------------------------------------------------------------------

function pausedPush(): NtfyPush {
  return {
    title: 'Push paused until tomorrow (UTC)',
    message: `${DAILY_PUSH_CAP} pushes went out today, the daily limit. Alerts are still recorded on the admin page, and critical ones still push; the rest resume at midnight UTC.`,
    severity: 'warning',
    priority: 3,
    click: adminPageUrl(),
  };
}

function alertPush(input: AlertInput, priority: PushPriority): NtfyPush {
  return { title: input.title, message: input.message, severity: input.severity, priority, click: adminPageUrl() };
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { info: 0, warning: 1, critical: 2 };

/**
 * One push for several alerts: each alert's title on a line, at the loudest
 * of their priorities and the highest severity. A single alert pushes as itself.
 */
export function bundlePush(alerts: { input: AlertInput; priority: PushPriority }[]): NtfyPush {
  if (alerts.length === 1) return alertPush(alerts[0]!.input, alerts[0]!.priority);
  const priority = Math.max(...alerts.map((a) => a.priority)) as PushPriority;
  const severity = alerts.map((a) => a.input.severity).reduce((a, b) => (SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a));
  return {
    title: `City Monitor: ${alerts.length} alerts`,
    message: `${alerts.map((a) => `• ${a.input.title}`).join('\n')}\nDetails on the admin page.`,
    severity,
    priority,
    click: adminPageUrl(),
  };
}

/** Only the error's type: its text can quote a URL, a query or a key. */
function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

async function claim(alertId: number): Promise<PushClaim | 'refused' | null> {
  try {
    return (await claimPush(alertId, REPUSH_AFTER_HOURS)) ?? 'refused';
  } catch (err) {
    log.warn(`could not claim the push (${errorName(err)}): pushing unclaimed`);
    return null;
  }
}

export interface StoredAlert {
  input: AlertInput;
  /** Null when the alert could not be stored: it pushes unclaimed. */
  alertId: number | null;
}

/**
 * The push to publish for one or more alerts (one push, the alert itself or a
 * bundle of them, or the day's one pause message), or null. Each alert whose
 * kind pushes and whose claim (the noise rule) succeeds goes in; the bundle
 * takes one slot under the cap. Past the cap only a bundle holding a critical
 * alert gets a slot; the first other one turned away gives its claims back
 * and returns the pause message.
 */
async function decide(alerts: StoredAlert[], now: Date): Promise<NtfyPush | null> {
  const included: { input: AlertInput; priority: PushPriority; claim: PushClaim | null }[] = [];
  for (const { input, alertId } of alerts) {
    const setting = await settingFor(input.kind);
    if (!setting.enabled) continue;
    const pushClaim = alertId === null ? null : await claim(alertId);
    if (pushClaim === 'refused') continue;
    included.push({ input, priority: setting.priority, claim: pushClaim });
  }
  if (included.length === 0) return null;

  const day = utcDay(now);
  if (await takeSlot(day, included.some((a) => a.input.severity === 'critical'))) return bundlePush(included);
  for (const { claim: pushClaim } of included) {
    if (!pushClaim) continue;
    try {
      await releasePush(pushClaim);
    } catch (err) {
      log.warn(`could not release the push claim (${errorName(err)})`);
    }
  }
  if (await claimPause(day)) return pausedPush();
  return null;
}

/** The push when the database did not answer in time: by the settings last read, unclaimed, uncounted. */
export function pushWithoutDatabase(input: AlertInput): NtfyPush | null {
  const setting = cachedSettingFor(input.kind);
  return setting.enabled ? alertPush(input, setting.priority) : null;
}

/** Publish; a failure is logged by its short reason and kept on the day's row. The claim and slot stay taken. */
export async function publish(push: NtfyPush, kind: string, now: Date, options: PublishOptions = {}): Promise<PublishResult> {
  const result = await publishNtfy(push, options);
  if (!result.ok) {
    log.warn(`push failed (${kind}): ${result.reason}`);
    try {
      await recordPushFailure(utcDay(now), result.reason);
    } catch {
      // Best effort: the log line above has it.
    }
  }
  return result;
}

/** The decision alone, for `notify.ts` to bound by a deadline. Throws nothing it does not catch. */
export async function decidePush(input: AlertInput, alertId: number | null, now = new Date()): Promise<NtfyPush | null> {
  return decideBundlePush([{ input, alertId }], now);
}

/** The decision for alerts raised together, as one push. Throws nothing it does not catch. */
export async function decideBundlePush(alerts: StoredAlert[], now = new Date()): Promise<NtfyPush | null> {
  if (!ntfyConfigured() || alerts.length === 0) return null;
  try {
    return await decide(alerts, now);
  } catch (err) {
    log.warn(`push decision failed (${errorName(err)})`);
    return null;
  }
}

/** The admin page's test push: past settings, claim and cap; a failure is recorded like any other. */
export async function sendTestPush(now = new Date()): Promise<PublishResult> {
  if (!ntfyConfigured()) return { ok: false, reason: 'not configured' };
  return publish({
    title: 'Test notification',
    message: 'Push notifications from City Monitor reach this device.',
    severity: 'info',
    priority: 3,
    click: adminPageUrl(),
  }, 'test', now);
}

export interface PushStatus {
  /** A topic is set; the topic and token themselves are never returned. */
  configured: boolean;
  cap: { sent: number; limit: number };
  lastFailure: { at: string; reason: string } | null;
}

/** Whether push is set up, today's count against the cap, and the newest failure within a week. Throws on a database error. */
export async function pushStatus(now = new Date()): Promise<PushStatus> {
  const { sent, lastFailure } = await readPushDay(utcDay(now));
  return { configured: ntfyConfigured(), cap: { sent, limit: DAILY_PUSH_CAP }, lastFailure };
}

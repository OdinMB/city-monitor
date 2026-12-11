/**
 * The owner-alert tables (.context/owner-alerts.md): the alerts themselves
 * (`owner_alerts`), the owner's per-kind push overrides
 * (`alert_push_settings`), the pushes per UTC day (`alert_push_days`) and
 * the sources quieted during a known outage (`source_snoozes`).
 *
 * The database handle is registered once by the app (`setAlertDb`), so the
 * crash handler can reach it without the app. Every function here throws on a
 * database error, or when no database is registered; the callers in `push.ts`
 * and `notify.ts` decide what to fall back on. Timestamps come from the
 * database clock, so the 24-hour window never depends on the app's clock.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/index.js';
import type { AlertKind, AlertSeverity, PushPriority } from './kinds.js';

let alertDb: Db | null = null;

/** Register (or, with null, forget) the database the alert tables live in. */
export function setAlertDb(db: Db | null): void {
  alertDb = db;
}

export class NoAlertDbError extends Error {
  constructor() {
    super('no database for owner alerts');
    this.name = 'NoAlertDbError';
  }
}

async function query<T>(statement: SQL): Promise<T[]> {
  if (!alertDb) throw new NoAlertDbError();
  const result = await alertDb.execute(statement);
  return (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as T[];
}

/** Alerts seen and last occurring longer ago than this are pruned nightly; unseen ones are kept. */
export const ALERT_RETENTION_DAYS = 30;
/** Day rows of the push count older than this are pruned nightly. */
const PUSH_DAY_RETENTION_DAYS = 30;
/** Longest stored message; the push cuts further by bytes. */
const MAX_MESSAGE_CHARS = 1000;

export interface AlertInput {
  kind: AlertKind;
  severity: AlertSeverity;
  /** Plain text; never personal data, never raw error text (it can carry a URL with a key). */
  title: string;
  message: string;
  /** Two alerts with the same key are the same problem. */
  repeatKey: string;
}

/**
 * Store an alert, or count a repeat on the row with the same key. A repeat
 * reopens the alert (clears `seen_at`) and, when it had been seen, clears the
 * push marker too, so the repeat may push at once. Returns the row's id.
 */
export async function recordAlert(input: AlertInput): Promise<number> {
  const message = input.message.length > MAX_MESSAGE_CHARS ? `${input.message.slice(0, MAX_MESSAGE_CHARS - 1)}…` : input.message;
  // Every SET expression reads the row as it was, so "seen_at" in the CASE is the old value.
  const rows = await query<{ id: number }>(sql`
    INSERT INTO "owner_alerts" ("kind", "repeat_key", "severity", "title", "message")
    VALUES (${input.kind}, ${input.repeatKey}, ${input.severity}, ${input.title}, ${message})
    ON CONFLICT ("repeat_key") DO UPDATE SET
      "kind" = EXCLUDED."kind",
      "severity" = EXCLUDED."severity",
      "title" = EXCLUDED."title",
      "message" = EXCLUDED."message",
      "count" = "owner_alerts"."count" + 1,
      "last_occurred_at" = now(),
      "seen_at" = NULL,
      "pushed_at" = CASE WHEN "owner_alerts"."seen_at" IS NOT NULL THEN NULL ELSE "owner_alerts"."pushed_at" END
    RETURNING "id"`);
  return Number(rows[0]!.id);
}

/** A claimed push: the marker this claim wrote and the one it replaced, as the database prints them. */
export interface PushClaim {
  id: number;
  claimed: string;
  previous: string | null;
}

/**
 * Claim the alert's push under the noise rule, in one statement so two
 * processes never push the same repeat: it succeeds when the alert has never
 * pushed, or last pushed at least `repushAfterHours` ago. Null when refused.
 */
export async function claimPush(id: number, repushAfterHours: number): Promise<PushClaim | null> {
  // The self-join reads the marker as it was before this update; RETURNING alone sees only the new one.
  const rows = await query<{ claimed: string; previous: string | null }>(sql`
    UPDATE "owner_alerts" AS a SET "pushed_at" = now()
    FROM "owner_alerts" AS old
    WHERE a."id" = ${id} AND old."id" = a."id"
      AND (a."pushed_at" IS NULL OR a."pushed_at" <= now() - make_interval(hours => ${repushAfterHours}::int))
    RETURNING a."pushed_at"::text AS claimed, old."pushed_at"::text AS previous`);
  const row = rows[0];
  return row ? { id, claimed: row.claimed, previous: row.previous } : null;
}

/**
 * Give back a claim the daily cap turned away: the marker returns to what it
 * was, so the next repeat can push. Changes nothing once the marker has moved
 * on (a later claim, or a repeat after the alert was seen).
 */
export async function releasePush(claim: PushClaim): Promise<void> {
  await query(sql`
    UPDATE "owner_alerts" SET "pushed_at" = ${claim.previous}::timestamptz
    WHERE "id" = ${claim.id} AND "pushed_at" = ${claim.claimed}::timestamptz`);
}

export interface StoredAlert {
  id: number;
  kind: string;
  severity: string;
  title: string;
  message: string;
  count: number;
  firstOccurredAt: string;
  lastOccurredAt: string;
  seenAt: string | null;
  pushedAt: string | null;
  /** A stale-source alert's job ("ingest-traffic"), which the owner can snooze; null for other kinds. */
  source: string | null;
}

/** The job of a stale-source repeat key: `stale:<job>`, or `stale:<job>:<city>` before 2026-12-09. */
export function sourceOfRepeatKey(repeatKey: string): string | null {
  const [prefix, job] = repeatKey.split(':');
  return prefix === 'stale' && job ? job : null;
}

/** The newest alerts, unseen first, then by last occurrence. */
export async function listAlerts(limit = 100): Promise<StoredAlert[]> {
  const rows = await query<Record<string, unknown>>(sql`
    SELECT "id", "kind", "repeat_key", "severity", "title", "message", "count",
           "first_occurred_at", "last_occurred_at", "seen_at", "pushed_at"
    FROM "owner_alerts"
    ORDER BY ("seen_at" IS NULL) DESC, "last_occurred_at" DESC
    LIMIT ${limit}`);
  const iso = (v: unknown) => (v == null ? null : new Date(v as string | Date).toISOString());
  return rows.map((r) => ({
    id: Number(r.id),
    kind: String(r.kind),
    severity: String(r.severity),
    title: String(r.title),
    message: String(r.message),
    count: Number(r.count),
    firstOccurredAt: iso(r.first_occurred_at)!,
    lastOccurredAt: iso(r.last_occurred_at)!,
    seenAt: iso(r.seen_at),
    pushedAt: iso(r.pushed_at),
    source: sourceOfRepeatKey(String(r.repeat_key)),
  }));
}

/** Mark one alert seen; false when there is no such alert. */
export async function markAlertSeen(id: number): Promise<boolean> {
  const rows = await query<{ id: number }>(sql`
    UPDATE "owner_alerts" SET "seen_at" = COALESCE("seen_at", now()) WHERE "id" = ${id} RETURNING "id"`);
  return rows.length > 0;
}

/** Mark every unseen alert seen; returns how many it marked. */
export async function markAllAlertsSeen(): Promise<number> {
  const rows = await query<{ id: number }>(sql`
    UPDATE "owner_alerts" SET "seen_at" = now() WHERE "seen_at" IS NULL RETURNING "id"`);
  return rows.length;
}

/** Prune seen alerts past the retention, and old day rows of the push count. */
export async function pruneAlerts(today: string): Promise<{ alerts: number; days: number }> {
  const alerts = await query(sql`
    DELETE FROM "owner_alerts"
    WHERE "seen_at" IS NOT NULL AND "last_occurred_at" < now() - make_interval(days => ${ALERT_RETENTION_DAYS}::int)
    RETURNING "id"`);
  const days = await query(sql`
    DELETE FROM "alert_push_days"
    WHERE "day" < to_char(${today}::date - ${PUSH_DAY_RETENTION_DAYS}::int, 'YYYY-MM-DD')
    RETURNING "day"`);
  return { alerts: alerts.length, days: days.length };
}

// ---------------------------------------------------------------------------
// Per-kind overrides
// ---------------------------------------------------------------------------

export interface OverrideRow {
  kind: string;
  enabled: boolean;
  priority: number;
  updatedAt: string;
}

export async function readOverrides(): Promise<OverrideRow[]> {
  const rows = await query<{ kind: string; enabled: boolean; priority: number; updated_at: string | Date }>(sql`
    SELECT "kind", "enabled", "priority", "updated_at" FROM "alert_push_settings"`);
  return rows.map((r) => ({ kind: r.kind, enabled: r.enabled, priority: Number(r.priority), updatedAt: new Date(r.updated_at).toISOString() }));
}

export async function writeOverride(kind: AlertKind, enabled: boolean, priority: PushPriority): Promise<OverrideRow> {
  const rows = await query<{ kind: string; enabled: boolean; priority: number; updated_at: string | Date }>(sql`
    INSERT INTO "alert_push_settings" ("kind", "enabled", "priority", "updated_at")
    VALUES (${kind}, ${enabled}, ${priority}, now())
    ON CONFLICT ("kind") DO UPDATE SET "enabled" = EXCLUDED."enabled", "priority" = EXCLUDED."priority", "updated_at" = now()
    RETURNING "kind", "enabled", "priority", "updated_at"`);
  const r = rows[0]!;
  return { kind: r.kind, enabled: r.enabled, priority: Number(r.priority), updatedAt: new Date(r.updated_at).toISOString() };
}

// ---------------------------------------------------------------------------
// Pushes per UTC day
// ---------------------------------------------------------------------------

/**
 * Take a slot in the day's count: true when the push may go out. A critical
 * push always gets one, even past the cap, and counts toward it. One
 * conditional update under the row lock, so two processes never both take the
 * last slot.
 */
export async function takePushSlot(day: string, critical: boolean, dailyCap: number): Promise<boolean> {
  await query(sql`INSERT INTO "alert_push_days" ("day") VALUES (${day}) ON CONFLICT ("day") DO NOTHING`);
  const rows = await query(sql`
    UPDATE "alert_push_days" SET "sent" = "sent" + 1
    WHERE "day" = ${day} AND (${critical}::boolean OR "sent" < ${dailyCap}::int)
    RETURNING "sent"`);
  return rows.length > 0;
}

/** Claim the day's one "paused" message: true for the first caller once the cap is full. */
export async function claimPushPause(day: string, dailyCap: number): Promise<boolean> {
  const rows = await query(sql`
    UPDATE "alert_push_days" SET "pause_sent" = true
    WHERE "day" = ${day} AND NOT "pause_sent" AND "sent" >= ${dailyCap}::int
    RETURNING "day"`);
  return rows.length > 0;
}

/** Keep a failed publish's short reason on the day's row, for the admin page. */
export async function recordPushFailure(day: string, reason: string): Promise<void> {
  await query(sql`
    INSERT INTO "alert_push_days" ("day", "last_failure_at", "last_failure") VALUES (${day}, now(), ${reason})
    ON CONFLICT ("day") DO UPDATE SET "last_failure_at" = now(), "last_failure" = EXCLUDED."last_failure"`);
}

export interface PushDay {
  sent: number;
  lastFailure: { at: string; reason: string } | null;
}

/** The day's count and the newest failure within the last week. */
export async function readPushDay(day: string): Promise<PushDay> {
  const [today, failure] = await Promise.all([
    query<{ sent: number }>(sql`SELECT "sent" FROM "alert_push_days" WHERE "day" = ${day}`),
    query<{ last_failure_at: string | Date; last_failure: string | null }>(sql`
      SELECT "last_failure_at", "last_failure" FROM "alert_push_days"
      WHERE "last_failure_at" >= now() - interval '7 days'
      ORDER BY "last_failure_at" DESC LIMIT 1`),
  ]);
  const f = failure[0];
  return {
    sent: Number(today[0]?.sent ?? 0),
    lastFailure: f ? { at: new Date(f.last_failure_at).toISOString(), reason: f.last_failure ?? 'unknown' } : null,
  };
}

// ---------------------------------------------------------------------------
// Snoozed sources (known outages)
// ---------------------------------------------------------------------------

export interface SourceSnooze {
  jobName: string;
  /** Null: until the source is fresh again. */
  until: string | null;
  createdAt: string;
}

export async function readSnoozes(): Promise<SourceSnooze[]> {
  const rows = await query<{ job_name: string; until: string | Date | null; created_at: string | Date }>(sql`
    SELECT "job_name", "until", "created_at" FROM "source_snoozes" ORDER BY "job_name"`);
  return rows.map((r) => ({
    jobName: r.job_name,
    until: r.until == null ? null : new Date(r.until).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Snooze a job's stale alerts, or move the end of an existing snooze. */
export async function writeSnooze(jobName: string, until: string | null): Promise<void> {
  await query(sql`
    INSERT INTO "source_snoozes" ("job_name", "until") VALUES (${jobName}, ${until}::timestamptz)
    ON CONFLICT ("job_name") DO UPDATE SET "until" = EXCLUDED."until"`);
}

/** Lift snoozes; returns how many there were. */
export async function deleteSnoozes(jobNames: readonly string[]): Promise<number> {
  if (jobNames.length === 0) return 0;
  const rows = await query(sql`
    DELETE FROM "source_snoozes" WHERE "job_name" IN (${sql.join(jobNames.map((j) => sql`${j}`), sql`, `)})
    RETURNING "job_name"`);
  return rows.length;
}

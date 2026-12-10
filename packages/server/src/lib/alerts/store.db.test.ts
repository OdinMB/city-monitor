/**
 * The alert tables' SQL against a real Postgres: the noise rule's claim and
 * release, the repeat that reopens a seen alert, and the daily cap. Skipped
 * unless ALERTS_TEST_DATABASE_URL points at a disposable database with the
 * migrations applied (the local `city_monitor_dev` of dev-database.md works:
 * every test empties the four alert tables first).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import {
  claimPush, claimPushPause, deleteSnoozes, listAlerts, markAlertSeen, readSnoozes, recordAlert, releasePush, setAlertDb,
  takePushSlot, writeSnooze, type AlertInput,
} from './store.js';

const url = process.env.ALERTS_TEST_DATABASE_URL;

const input: AlertInput = { kind: 'source_stale', severity: 'warning', title: 'Stale: pollen (berlin)', message: 'old', repeatKey: 'stale:ingest-pollen:berlin' };

describe.skipIf(!url)('owner alert tables (Postgres)', () => {
  let client: ReturnType<typeof postgres>;
  let db: Db;

  beforeAll(() => {
    client = postgres(url!, { max: 2, onnotice: () => {} });
    db = drizzle(client, { schema });
    setAlertDb(db);
  });

  afterAll(async () => {
    setAlertDb(null);
    await client.end({ timeout: 5 });
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE "owner_alerts", "alert_push_days", "alert_push_settings", "source_snoozes"`);
  });

  it('keeps one snooze per source, moves its end, and lifts several at once', async () => {
    await writeSnooze('ingest-traffic', '2027-01-01T23:00:00.000Z');
    await writeSnooze('ingest-traffic', null);
    await writeSnooze('ingest-pollen', '2027-01-05T00:00:00.000Z');
    expect((await readSnoozes()).map((s) => [s.jobName, s.until])).toEqual([
      ['ingest-pollen', '2027-01-05T00:00:00.000Z'],
      ['ingest-traffic', null],
    ]);
    expect(await deleteSnoozes(['ingest-traffic', 'ingest-pollen', 'ingest-none'])).toBe(2);
    expect(await deleteSnoozes([])).toBe(0);
    expect(await readSnoozes()).toEqual([]);
  });

  it('names the source of a stale alert, also under the old per-city key', async () => {
    await recordAlert(input);
    await recordAlert({ ...input, repeatKey: 'stale:ingest-traffic' });
    await recordAlert({ ...input, kind: 'job_failed', repeatKey: 'job-failed:ingest-traffic' });
    expect((await listAlerts()).map((a) => a.source).sort()).toEqual(['ingest-pollen', 'ingest-traffic', null]);
  });

  /** Move an alert's push marker into the past, as if it had pushed `hours` ago. */
  async function pushedHoursAgo(id: number, hours: number) {
    await db.execute(sql`UPDATE "owner_alerts" SET "pushed_at" = now() - make_interval(hours => ${hours}::int) WHERE "id" = ${id}`);
  }

  it('counts a repeat on the same row', async () => {
    const id = await recordAlert(input);
    expect(await recordAlert({ ...input, message: 'older' })).toBe(id);
    const [row] = await listAlerts();
    expect(row).toMatchObject({ id, count: 2, message: 'older', seenAt: null });
  });

  it('claims a new alert once; a repeat within 24 hours is refused while it is unseen', async () => {
    const id = await recordAlert(input);
    expect(await claimPush(id, 24)).not.toBeNull();
    await recordAlert(input);
    expect(await claimPush(id, 24)).toBeNull();
  });

  it('claims an unseen repeat again once the last push is 24 hours old', async () => {
    const id = await recordAlert(input);
    await claimPush(id, 24);
    await pushedHoursAgo(id, 24);
    await recordAlert(input);
    expect(await claimPush(id, 24)).not.toBeNull();
  });

  it('a repeat after the alert was seen clears the marker, so it pushes at once', async () => {
    const id = await recordAlert(input);
    await claimPush(id, 24);
    await markAlertSeen(id);
    await recordAlert(input);
    const [row] = await listAlerts();
    expect(row!.seenAt).toBeNull();
    expect(row!.pushedAt).toBeNull();
    expect(await claimPush(id, 24)).not.toBeNull();
  });

  it('releasing a claim puts the old marker back, so the next repeat can push', async () => {
    const id = await recordAlert(input);
    await claimPush(id, 24);
    await pushedHoursAgo(id, 30);
    const before = (await listAlerts())[0]!.pushedAt;
    const claim = (await claimPush(id, 24))!;
    expect(claim.previous).not.toBeNull();
    await releasePush(claim);
    expect((await listAlerts())[0]!.pushedAt).toBe(before);
    expect(await claimPush(id, 24)).not.toBeNull();
  });

  it('a release changes nothing once the marker has moved on', async () => {
    const id = await recordAlert(input);
    const claim = (await claimPush(id, 24))!;
    await markAlertSeen(id);
    await recordAlert(input); // reopens and clears the marker
    await claimPush(id, 24); // a newer claim
    const after = (await listAlerts())[0]!.pushedAt;
    await releasePush(claim);
    expect((await listAlerts())[0]!.pushedAt).toBe(after);
  });

  it('caps the day; critical pushes pass the cap and count; the pause is claimed once, only when full', async () => {
    const day = '2026-12-08';
    expect(await takePushSlot(day, false, 2)).toBe(true);
    expect(await claimPushPause(day, 2)).toBe(false);
    expect(await takePushSlot(day, false, 2)).toBe(true);
    expect(await takePushSlot(day, false, 2)).toBe(false);
    expect(await takePushSlot(day, true, 2)).toBe(true);
    expect(await claimPushPause(day, 2)).toBe(true);
    expect(await claimPushPause(day, 2)).toBe(false);
    const rows = await db.execute<{ sent: number }>(sql`SELECT "sent" FROM "alert_push_days" WHERE "day" = ${day}`);
    expect(Number(rows[0]!.sent)).toBe(3);
  });

  it('two processes racing for the last slot: exactly one gets it', async () => {
    const day = '2026-12-09';
    await takePushSlot(day, false, 2);
    const results = await Promise.all([takePushSlot(day, false, 2), takePushSlot(day, false, 2)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('two processes racing to claim the same repeat: exactly one gets it', async () => {
    const id = await recordAlert(input);
    const results = await Promise.all([claimPush(id, 24), claimPush(id, 24)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

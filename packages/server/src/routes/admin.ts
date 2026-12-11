/**
 * The owner's admin API (.context/owner-alerts.md, "Admin page"): the alerts,
 * the per-kind push settings, push status and the test push. Every route
 * refuses a request without the admin key; with no `ADMIN_KEY` set on the
 * server (or one too short to be safe) the whole API answers 404, as if it
 * did not exist.
 *
 * Nothing here ever returns `NTFY_TOPIC`, `NTFY_TOKEN` or `ADMIN_KEY`.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { createLogger } from '../lib/logger.js';
import { isAlertKind, isPushPriority } from '../lib/alerts/kinds.js';
import { listKindSettings, pushStatus, sendTestPush, updateKindSetting } from '../lib/alerts/push.js';
import { deleteSnoozes, listAlerts, markAlertSeen, markAllAlertsSeen, readSnoozes, writeSnooze } from '../lib/alerts/store.js';

const log = createLogger('admin');

/** A shorter key is treated as unset: the admin API is off. */
export const MIN_ADMIN_KEY_LENGTH = 32;

function configuredKey(): string | null {
  const key = process.env.ADMIN_KEY?.trim();
  return key && key.length >= MIN_ADMIN_KEY_LENGTH ? key : null;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Constant-time comparison of the presented key with the configured one. */
function keyMatches(presented: string, expected: string): boolean {
  return timingSafeEqual(digest(presented), digest(expected));
}

const requireAdmin: RequestHandler = (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const expected = configuredKey();
  if (!expected) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const header = req.get('authorization') ?? '';
  const presented = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!presented || !keyMatches(presented, expected)) {
    res.status(401).json({ error: 'Admin key required' });
    return;
  }
  next();
};

/** A job name as the scheduler spells it ("ingest-traffic-counts"). */
const JOB_NAME = /^[a-z][a-z0-9-]{0,63}$/;
/** The longest snooze: a source quiet for longer should be taken out, not snoozed. */
export const MAX_SNOOZE_DAYS = 90;

/** A snooze's end: null (until the source is back) or an instant in the next 90 days. */
function parseSnoozeUntil(value: unknown, now = Date.now()): { ok: true; until: string | null } | { ok: false } {
  if (value === null) return { ok: true, until: null };
  if (typeof value !== 'string') return { ok: false };
  const t = Date.parse(value);
  if (!Number.isFinite(t) || t <= now || t > now + MAX_SNOOZE_DAYS * 86_400_000) return { ok: false };
  return { ok: true, until: new Date(t).toISOString() };
}

/** A route's database error as a 503, logged by type only. */
function unavailable(res: Parameters<RequestHandler>[1], err: unknown): void {
  log.warn(`admin request failed (${err instanceof Error ? err.name : typeof err})`);
  res.status(503).json({ error: 'Database unavailable' });
}

export function createAdminRouter(): Router {
  if (process.env.ADMIN_KEY && !configuredKey()) {
    log.warn(`ADMIN_KEY is shorter than ${MIN_ADMIN_KEY_LENGTH} characters: the admin API is off`);
  }

  const router = Router();
  router.use('/admin', requireAdmin);

  router.get('/admin/alerts', async (_req, res) => {
    try {
      const [alerts, kinds, push, snoozes] = await Promise.all([listAlerts(), listKindSettings(), pushStatus(), readSnoozes()]);
      res.json({ alerts, kinds, push, snoozes });
    } catch (err) {
      unavailable(res, err);
    }
  });

  router.post('/admin/alerts/seen', async (_req, res) => {
    try {
      res.json({ ok: true, marked: await markAllAlertsSeen() });
    } catch (err) {
      unavailable(res, err);
    }
  });

  router.post('/admin/alerts/:id/seen', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid alert id' });
      return;
    }
    try {
      const found = await markAlertSeen(id);
      res.status(found ? 200 : 404).json({ ok: found });
    } catch (err) {
      unavailable(res, err);
    }
  });

  router.put('/admin/push-settings/:kind', async (req, res) => {
    const { kind } = req.params;
    if (!isAlertKind(kind)) {
      res.status(404).json({ error: 'Unknown alert kind' });
      return;
    }
    const body = (req.body ?? {}) as { enabled?: unknown; priority?: unknown };
    if (typeof body.enabled !== 'boolean' || !isPushPriority(body.priority)) {
      res.status(400).json({ error: 'Expected { enabled: boolean, priority: 1–5 }' });
      return;
    }
    try {
      await updateKindSetting(kind, { enabled: body.enabled, priority: body.priority });
      res.json({ ok: true });
    } catch (err) {
      unavailable(res, err);
    }
  });

  router.put('/admin/snoozes/:job', async (req, res) => {
    const { job } = req.params;
    const until = parseSnoozeUntil((req.body ?? {}).until);
    if (!JOB_NAME.test(job) || !until.ok) {
      res.status(400).json({ error: `Expected a job name and { until: null | a time within ${MAX_SNOOZE_DAYS} days }` });
      return;
    }
    try {
      await writeSnooze(job, until.until);
      res.json({ ok: true });
    } catch (err) {
      unavailable(res, err);
    }
  });

  router.delete('/admin/snoozes/:job', async (req, res) => {
    const { job } = req.params;
    if (!JOB_NAME.test(job)) {
      res.status(400).json({ error: 'Invalid job name' });
      return;
    }
    try {
      res.json({ ok: (await deleteSnoozes([job])) > 0 });
    } catch (err) {
      unavailable(res, err);
    }
  });

  router.post('/admin/push-test', async (_req, res) => {
    const result = await sendTestPush();
    res.status(result.ok ? 200 : 502).json(result);
  });

  return router;
}

/**
 * The hourly source watch (.context/owner-alerts.md, "What raises an alert"):
 * flags a data source whose newest stored row is far older than its job's
 * expected age, says when one recovers, and reminds of overdue hand-kept
 * lists. Most jobs catch their own errors and only log, so a broken source
 * shows up here and nowhere else.
 *
 * It reads the same freshness specs as the startup check (app.ts), so a new
 * source is watched as soon as it has a spec.
 */
import type { Db } from '../../db/index.js';
import { newestRowAges, type FreshnessSpec } from '../../db/warm-cache.js';
import { handKeptOverdueAlert, sourceRecoveredAlert, sourceStaleAlert, type StaleCity } from './alerts.js';
import { notifyOwnerBundle } from './notify.js';
import { deleteSnoozes, readSnoozes, type AlertInput, type SourceSnooze } from './store.js';
import { createLogger } from '../logger.js';

const log = createLogger('watch-sources');

/** A source is stale once its newest row is this many times its expected age… */
export const STALE_FACTOR = 3;
/**
 * …and at least a day old. The owner wants to hear about a source that is
 * really broken, not one that missed a few runs (2 h pinged far too often), and
 * is fine hearing late. It also covers sources that pause overnight (traffic:
 * hourly 05–21 UTC and once at 01).
 */
export const STALE_MIN_SECONDS = 24 * 3600;
/** No check this soon after a start: the startup runs are still refreshing what was stale. */
export const WATCH_GRACE_SECONDS = 30 * 60;

export function staleAfterSeconds(maxAgeSeconds: number): number {
  return Math.max(STALE_FACTOR * maxAgeSeconds, STALE_MIN_SECONDS);
}

export interface HandKeptList {
  cityId: string;
  what: string;
  lastVerified: string;
  ageDays: number;
}

export interface SourceWatchOptions {
  handKept?: () => HandKeptList[];
  uptimeSeconds?: () => number;
  /** Takes every alert of one run at once, so they go out as one push. */
  notify?: (inputs: AlertInput[]) => Promise<void>;
  ages?: typeof newestRowAges;
  snoozes?: () => Promise<SourceSnooze[]>;
  liftSnoozes?: (jobNames: string[]) => Promise<unknown>;
  now?: () => number;
}

/** The snoozes in force, by job; a snooze past its date is not. */
function activeSnoozes(snoozes: SourceSnooze[], now: number): Set<string> {
  return new Set(snoozes.filter((s) => s.until === null || Date.parse(s.until) > now).map((s) => s.jobName));
}

/**
 * One alert per job (listing the cities it is stale in), and everything one
 * run finds goes to the owner as one push.
 */
export function createSourceWatch(db: Db, specs: FreshnessSpec[], options: SourceWatchOptions = {}) {
  const {
    handKept = () => [], uptimeSeconds = () => process.uptime(), notify = notifyOwnerBundle, ages = newestRowAges,
    snoozes = readSnoozes, liftSnoozes = deleteSnoozes, now = Date.now,
  } = options;
  /** Jobs this process last saw stale, for the recovered alert; lost on restart. */
  const staleNow = new Set<string>();

  return async function watchSources(): Promise<void> {
    if (uptimeSeconds() < WATCH_GRACE_SECONDS) return;

    const byJob = new Map<string, { expectedSeconds: number; stale: StaleCity[] }>();
    for (const row of await ages(db, specs)) {
      const job = byJob.get(row.jobName) ?? { expectedSeconds: row.maxAgeSeconds, stale: [] };
      byJob.set(row.jobName, job);
      if (row.ageSeconds === null || row.ageSeconds > staleAfterSeconds(row.maxAgeSeconds)) {
        job.stale.push({ cityId: row.cityId, ageSeconds: row.ageSeconds });
      }
    }

    // A snooze that cannot be read silences nothing: better a known outage pings than a new one stays quiet
    let snoozed: SourceSnooze[] = [];
    try {
      snoozed = await snoozes();
    } catch (err) {
      log.warn(`snoozes unreadable (${err instanceof Error ? err.name : typeof err})`);
    }
    const quiet = activeSnoozes(snoozed, now());
    // A snooze ends at its date or once its source is fresh everywhere, so the next outage pings again
    const ended = snoozed
      .map((s) => s.jobName)
      .filter((j) => !quiet.has(j) || (byJob.has(j) && byJob.get(j)!.stale.length === 0));

    const alerts: AlertInput[] = [];
    for (const [jobName, job] of byJob) {
      if (job.stale.length > 0) {
        staleNow.add(jobName);
        if (!quiet.has(jobName)) {
          alerts.push(sourceStaleAlert({ jobName, expectedSeconds: job.expectedSeconds, cities: job.stale }));
        }
      } else if (staleNow.delete(jobName)) {
        alerts.push(sourceRecoveredAlert(jobName));
      }
    }
    if (ended.length > 0) {
      try {
        await liftSnoozes(ended);
      } catch (err) {
        log.warn(`snoozes not lifted (${err instanceof Error ? err.name : typeof err})`);
      }
    }
    for (const list of handKept()) {
      alerts.push(handKeptOverdueAlert(list.cityId, list.what, list.lastVerified, list.ageDays));
    }
    await notify(alerts);
  };
}

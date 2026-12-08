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
import { handKeptOverdueAlert, sourceRecoveredAlert, sourceStaleAlert } from './alerts.js';
import { notifyOwner } from './notify.js';
import type { AlertInput } from './store.js';

/** A source is stale once its newest row is this many times its expected age… */
export const STALE_FACTOR = 3;
/** …and at least this old, so a five-minute source is not flagged after fifteen. */
export const STALE_MIN_SECONDS = 2 * 3600;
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
  notify?: (input: AlertInput) => Promise<void>;
  ages?: typeof newestRowAges;
}

export function createSourceWatch(db: Db, specs: FreshnessSpec[], options: SourceWatchOptions = {}) {
  const { handKept = () => [], uptimeSeconds = () => process.uptime(), notify = notifyOwner, ages = newestRowAges } = options;
  /** Sources this process last saw stale, for the recovered alert; lost on restart. */
  const staleNow = new Set<string>();

  return async function watchSources(): Promise<void> {
    if (uptimeSeconds() < WATCH_GRACE_SECONDS) return;

    for (const row of await ages(db, specs)) {
      const key = `${row.jobName}:${row.cityId ?? '*'}`;
      const expected = staleAfterSeconds(row.maxAgeSeconds);
      if (row.ageSeconds === null || row.ageSeconds > expected) {
        staleNow.add(key);
        await notify(sourceStaleAlert({ jobName: row.jobName, cityId: row.cityId, ageSeconds: row.ageSeconds, expectedSeconds: row.maxAgeSeconds }));
      } else if (staleNow.delete(key)) {
        await notify(sourceRecoveredAlert({ jobName: row.jobName, cityId: row.cityId }));
      }
    }

    for (const list of handKept()) {
      await notify(handKeptOverdueAlert(list.cityId, list.what, list.lastVerified, list.ageDays));
    }
  };
}

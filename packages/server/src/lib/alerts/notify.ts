/**
 * The one entry point for owner alerts (.context/owner-alerts.md): store the
 * alert (or count a repeat), then push it through ntfy when its kind pushes.
 * The two steps fail independently and neither throws, so an alert raised
 * while the database is down still pushes, unclaimed. Callers need not await
 * it: `void notifyOwner(...)` never delays them.
 *
 * A crash's storing and push decision share one short deadline
 * (`CRASH_DECISION_MS`): only when the database does not answer in time does
 * it publish by the settings last read, unclaimed. So a crash loop with a
 * healthy database pings once a day, not at every restart.
 */
import { createLogger } from '../logger.js';
import { decideBundlePush, decidePush, publish, pushWithoutDatabase, type StoredAlert } from './push.js';
import { recordAlert, type AlertInput } from './store.js';

const log = createLogger('owner-alerts');

/** How long a crash's storing and push decision may take together. */
export const CRASH_DECISION_MS = 500;
/** A crash's publish gets one attempt of this long, so all of it fits in the time before exit. */
export const CRASH_PUBLISH_TIMEOUT_MS = 2_000;

const TIMED_OUT = Symbol('timed out');

/** The work's result, or TIMED_OUT once `ms` pass; the work itself goes on, and a late result still lands. */
function within<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms);
    timer.unref?.();
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(null as T); },
    );
  });
}

export interface NotifyOptions {
  now?: Date;
}

export async function notifyOwner(input: AlertInput, { now = new Date() }: NotifyOptions = {}): Promise<void> {
  try {
    log.warn(`alert ${input.kind}: ${input.title}`);
    const crash = input.kind === 'server_crash';

    const work = (async () => {
      let alertId: number | null = null;
      try {
        alertId = await recordAlert(input);
      } catch (err) {
        log.warn(`could not store the alert (${err instanceof Error ? err.name : typeof err}): pushing unclaimed`);
      }
      return decidePush(input, alertId, now);
    })();

    let push;
    if (crash) {
      const decided = await within(work, CRASH_DECISION_MS);
      if (decided === TIMED_OUT) {
        log.warn('the database did not answer in time: pushing the crash by the settings last read');
        push = pushWithoutDatabase(input);
      } else {
        push = decided;
      }
    } else {
      push = await work;
    }

    if (push) {
      await publish(push, input.kind, now, crash ? { retries: 0, timeoutMs: CRASH_PUBLISH_TIMEOUT_MS } : {});
    }
  } catch {
    // Never throws: an alert must not take its caller down.
  }
}

/**
 * Several alerts raised together (one run of the source watch): each is stored
 * on its own, as with `notifyOwner`, and those that would push go out as one
 * push listing them, taking one slot under the daily cap. Not for crashes,
 * which keep their own deadline. Never throws.
 */
export async function notifyOwnerBundle(inputs: AlertInput[], { now = new Date() }: NotifyOptions = {}): Promise<void> {
  try {
    if (inputs.length === 0) return;
    const stored: StoredAlert[] = [];
    for (const input of inputs) {
      log.warn(`alert ${input.kind}: ${input.title}`);
      let alertId: number | null = null;
      try {
        alertId = await recordAlert(input);
      } catch (err) {
        log.warn(`could not store the alert (${err instanceof Error ? err.name : typeof err}): pushing unclaimed`);
      }
      stored.push({ input, alertId });
    }
    const push = await decideBundlePush(stored, now);
    if (push) await publish(push, [...new Set(inputs.map((i) => i.kind))].join(','), now);
  } catch {
    // Never throws: an alert must not take its caller down.
  }
}

/**
 * Fatal process errors: log, raise the crash alert (bounded wait), exit 1 so
 * Render restarts the instance. Exiting non-zero is Node's own behaviour for
 * these; what is added is the alert, which costs at most `FATAL_WAIT_MS`
 * before the exit.
 */
import { createLogger } from '../logger.js';
import { serverCrashAlert, type CrashCause } from './alerts.js';
import { CRASH_DECISION_MS, CRASH_PUBLISH_TIMEOUT_MS, notifyOwner } from './notify.js';

const log = createLogger('process');

/** The crash's decision deadline plus its one publish attempt, and a little slack. */
export const FATAL_WAIT_MS = CRASH_DECISION_MS + CRASH_PUBLISH_TIMEOUT_MS + 500;

let handling = false;

export interface FatalOptions {
  exit?: (code: number) => void;
}

/** A second fatal error while the first is handled exits at once. */
export async function handleFatal(cause: CrashCause, err: unknown, { exit = (code) => process.exit(code) }: FatalOptions = {}): Promise<void> {
  if (handling) {
    log.error(`second fatal error (${cause}) while handling the first — exiting now`, err);
    exit(1);
    return;
  }
  handling = true;
  log.error(cause === 'startup' ? 'startup failed — exiting' : `${cause} — exiting`, err);
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, FATAL_WAIT_MS);
    timer.unref?.();
    notifyOwner(serverCrashAlert(cause, err)).then(resolve, resolve);
  });
  exit(1);
}

/** Register the process-level handlers (once, from index.ts). */
export function installCrashHandlers(): void {
  process.on('unhandledRejection', (reason) => void handleFatal('unhandledRejection', reason));
  process.on('uncaughtException', (err) => void handleFatal('uncaughtException', err));
}

/** Test-only: reset the re-entrancy guard. */
export function _resetFatalState(): void {
  handling = false;
}

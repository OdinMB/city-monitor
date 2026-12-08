/**
 * The alerts the server raises, one builder per kind, so the wording and the
 * repeat key of each live in one place. No builder ever puts an error's
 * message in the text: several sources carry API keys in their request URLs,
 * and an error can quote its URL. Only the error's type and code go out.
 */
import type { AlertInput } from './store.js';

/** An error's type and code, e.g. `TypeError (ECONNRESET)`; never its message. */
export function errorKind(err: unknown): string {
  if (!(err instanceof Error)) return typeof err;
  const code = (err as { code?: unknown }).code;
  const safeCode = typeof code === 'string' && /^[A-Z0-9_]+$/i.test(code) ? ` (${code})` : '';
  return `${err.name}${safeCode}`;
}

export type CrashCause = 'unhandledRejection' | 'uncaughtException' | 'startup';

export function serverCrashAlert(cause: CrashCause, err: unknown): AlertInput {
  const what = cause === 'startup' ? 'Startup failed' : cause;
  return {
    kind: 'server_crash',
    severity: 'critical',
    title: 'City Monitor server crashed',
    message: `${what}: ${errorKind(err)}. The process exited and Render restarts it; the stack trace is in the server log.`,
    repeatKey: 'server-crash',
  };
}

export function jobFailedAlert(jobName: string, err: unknown): AlertInput {
  return {
    kind: 'job_failed',
    severity: 'warning',
    title: `Job ${jobName} failed`,
    message: `${errorKind(err)}. The stack trace is in the server log (tag "scheduler").`,
    repeatKey: `job-failed:${jobName}`,
  };
}

function hoursOrDays(seconds: number): string {
  const hours = seconds / 3600;
  return hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} days`;
}

export interface StaleSource {
  jobName: string;
  /** Null for a source checked across all cities. */
  cityId: string | null;
  /** Null when no row was ever stored. */
  ageSeconds: number | null;
  expectedSeconds: number;
}

function sourceName({ jobName, cityId }: { jobName: string; cityId: string | null }): string {
  const source = jobName.replace(/^ingest-/, '');
  return cityId ? `${source} (${cityId})` : source;
}

export function sourceStaleAlert(stale: StaleSource): AlertInput {
  const age = stale.ageSeconds === null ? 'No data stored yet' : `Newest data is ${hoursOrDays(stale.ageSeconds)} old`;
  return {
    kind: 'source_stale',
    severity: 'warning',
    title: `Stale: ${sourceName(stale)}`,
    message: `${age}; it normally updates within ${hoursOrDays(stale.expectedSeconds)}. Job "${stale.jobName}" is still running but storing nothing new; its log lines say why.`,
    repeatKey: `stale:${stale.jobName}:${stale.cityId ?? '*'}`,
  };
}

export function sourceRecoveredAlert(source: { jobName: string; cityId: string | null }): AlertInput {
  return {
    kind: 'source_recovered',
    severity: 'info',
    title: `Recovered: ${sourceName(source)}`,
    message: `Job "${source.jobName}" is storing fresh data again.`,
    repeatKey: `recovered:${source.jobName}:${source.cityId ?? '*'}`,
  };
}

export function aiSpendAlert(day: string, spentUsd: number, thresholdUsd: number): AlertInput {
  return {
    kind: 'ai_spend_high',
    severity: 'warning',
    title: `AI spend over $${thresholdUsd} today`,
    message: `Estimated OpenAI spend since midnight UTC is $${spentUsd.toFixed(2)} (counted by this server process since ${day} 00:00 UTC or its last restart). The per-call breakdown is on /api/health.`,
    repeatKey: `ai-spend:${day}`,
  };
}

export function handKeptOverdueAlert(cityId: string, what: string, lastVerified: string, ageDays: number): AlertInput {
  return {
    kind: 'hand_kept_overdue',
    severity: 'info',
    title: `Re-check ${what} (${cityId})`,
    message: `The hand-kept ${what} list for ${cityId} was last verified ${ageDays} days ago (${lastVerified}). Check it against its source page and update the date.`,
    repeatKey: `hand-kept:${cityId}:${what}`,
  };
}

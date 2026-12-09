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

/** A duration in words: minutes under an hour, hours under two days, else days. */
export function duration(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`;
  const hours = seconds / 3600;
  return hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} days`;
}

export interface StaleCity {
  /** Null for a source checked across all cities. */
  cityId: string | null;
  /** Null when no row was ever stored. */
  ageSeconds: number | null;
}

/** One job whose source is stale in one or more cities. */
export interface StaleSource {
  jobName: string;
  expectedSeconds: number;
  cities: StaleCity[];
}

function sourceName(jobName: string): string {
  return jobName.replace(/^ingest-/, '');
}

function cityList(cities: StaleCity[]): string {
  return cities.map((c) => c.cityId).filter((id): id is string => id !== null).join(', ');
}

/** "no data stored yet in koeln, muenchen; 28 days old in berlin": cities grouped by the same age. */
function ageGroups(cities: StaleCity[]): string {
  const groups = new Map<string, StaleCity[]>();
  for (const city of cities) {
    const age = city.ageSeconds === null ? 'no data stored yet' : `newest data ${duration(city.ageSeconds)} old`;
    groups.set(age, [...(groups.get(age) ?? []), city]);
  }
  return [...groups].map(([age, group]) => {
    const where = cityList(group);
    return where ? `${age} in ${where}` : age;
  }).join('; ');
}

/** One alert per job, listing every city it is stale in, so a job broken everywhere is one alert. */
export function sourceStaleAlert(stale: StaleSource): AlertInput {
  const where = cityList(stale.cities);
  const groups = ageGroups(stale.cities);
  return {
    kind: 'source_stale',
    severity: 'warning',
    title: `Stale: ${sourceName(stale.jobName)}${where ? ` (${where})` : ''}`,
    message: `${groups.charAt(0).toUpperCase()}${groups.slice(1)}. It normally updates within ${duration(stale.expectedSeconds)}. Job "${stale.jobName}" is still running but storing nothing new; its log lines say why.`,
    repeatKey: `stale:${stale.jobName}`,
  };
}

export function sourceRecoveredAlert(jobName: string): AlertInput {
  return {
    kind: 'source_recovered',
    severity: 'info',
    title: `Recovered: ${sourceName(jobName)}`,
    message: `Job "${jobName}" is storing fresh data again in every city.`,
    repeatKey: `recovered:${jobName}`,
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

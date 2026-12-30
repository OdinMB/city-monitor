import { warningEnd } from './official-warnings.js';

/**
 * Which official weather warnings (DWD) are still in force on the client.
 * Their level, colours and end time are the shared warning model's
 * (official-warnings.ts); this rule reads anything with a `validUntil`, so
 * both a `WeatherAlert` and its `OfficialWarning`.
 */

/**
 * How long past its end a warning still counts as in force, so a device clock
 * that runs a few minutes fast does not hide a live warning.
 */
export const WARNING_END_GRACE_MS = 5 * 60_000;

/**
 * The warnings in force at `now` (ms): those without a readable end, and those
 * whose end plus `WARNING_END_GRACE_MS` is still ahead. The data can hold a
 * warning past its end until the next ingestion drops it.
 */
export function warningsInForce<T extends { validUntil: string }>(alerts: readonly T[], now: number): T[] {
  return alerts.filter((alert) => {
    const end = warningEnd(alert.validUntil);
    return Number.isNaN(end) || now < end + WARNING_END_GRACE_MS;
  });
}

/** When the first of these warnings stops counting (its end plus the grace), or null when none has an end. */
export function nextWarningExpiry(alerts: readonly { validUntil: string }[]): number | null {
  let next: number | null = null;
  for (const alert of alerts) {
    const end = warningEnd(alert.validUntil);
    if (Number.isNaN(end)) continue;
    const expiry = end + WARNING_END_GRACE_MS;
    if (next === null || expiry < next) next = expiry;
  }
  return next;
}

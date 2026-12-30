/**
 * Clock and calendar in the city's time zone (`CityConfig.timezone`),
 * whatever zone the browser is in, and the instants of hourly forecast times.
 */

const MINUTE_MS = 60_000;

/** Hourly forecast `time` values that already say which zone they are in. */
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The instant (ms since the epoch) of an hourly forecast `time`. The server
 * writes it in UTC without an offset ("2026-07-15T12:00"), as the BrightSky
 * adapter and the synthetic data do; a time ending in "Z" or an offset is
 * read as written. NaN when `time` is not a time.
 */
export function forecastInstant(time: string): number {
  return Date.parse(HAS_OFFSET.test(time) ? time : `${time}Z`);
}

/**
 * The hourly entries from the current minute on: an entry for 12:00 still
 * counts until 12:01. Entries whose time cannot be read are left out.
 */
export function upcomingHourly<T extends { time: string }>(hourly: T[], now: Date | number): T[] {
  const minute = Math.floor(new Date(now).getTime() / MINUTE_MS) * MINUTE_MS;
  return hourly.filter((h) => forecastInstant(h.time) >= minute);
}

interface CityParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

function cityParts(at: Date | number, timeZone: string): CityParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const p: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') p[part.type] = part.value;
  }
  return p as unknown as CityParts;
}

/** The calendar date ("YYYY-MM-DD") of an instant in `timeZone`. */
export function cityDate(at: Date | number, timeZone: string): string {
  const p = cityParts(at, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The hour (0–23) of an instant on the clocks of `timeZone`. */
export function cityHour(at: Date | number, timeZone: string): number {
  return Number(cityParts(at, timeZone).hour);
}

/** The 24-hour clock time ("14:00") of an instant in `timeZone`, in Latin digits in every language. */
export function formatCityClock(at: Date | number, timeZone: string): string {
  const p = cityParts(at, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** An instant, or an ISO string that carries its offset ("2026-11-12T19:30:00+01:00"). */
export type Moment = Date | number | string;

/**
 * The 24-hour time of day ("10:00") of a moment on the clocks of `timeZone`,
 * in the UI language (`locale`) and its digits.
 */
export function formatCityTime(at: Moment, locale: string, timeZone: string): string {
  return new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
}

/**
 * The date of a moment on the calendar of `timeZone`, in the UI language,
 * with the fields asked for ({ weekday: 'long', day: 'numeric', month: 'long' }).
 */
export function formatCityDate(
  at: Moment,
  locale: string,
  timeZone: string,
  fields: Pick<Intl.DateTimeFormatOptions, 'weekday' | 'day' | 'month' | 'year'>,
): string {
  return new Date(at).toLocaleDateString(locale, { ...fields, timeZone });
}

/**
 * Whole days from today to the day of `at`, both on the calendar of
 * `timeZone`: 0 today, 1 tomorrow, -1 yesterday. A day with a clock change
 * still counts as one.
 */
export function cityDaysFromToday(at: Moment, timeZone: string, now: Date | number = Date.now()): number {
  const midnight = (moment: Date | number) => Date.parse(`${cityDate(moment, timeZone)}T00:00:00Z`);
  return Math.round((midnight(new Date(at)) - midnight(now)) / 86_400_000);
}

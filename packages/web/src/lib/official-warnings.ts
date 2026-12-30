import type { TFunction } from 'i18next';
import type { NinaWarning, WeatherAlert } from '@city-monitor/shared';
import { cityDate, formatCityClock } from './city-time.js';

/**
 * Official warnings as the dashboard shows them, whoever issued them: civil
 * protection through NINA and the weather service DWD. The banner above the
 * map holds every civil-protection warning and DWD's severe and extreme ones
 * (`bannerWarnings`); the weather tile, its header chip and popover hold all
 * of DWD's. Each maps to one shape, ranked and coloured by one level table,
 * with one wording of when it ends.
 *
 * Which warnings are in force stays with each source: the server lists only
 * NINA warnings in force, and DWD's are filtered on the client with a grace
 * after their end (`warningsInForce` in weather-warnings.ts, which reads the
 * same `validUntil` as this shape).
 */

/** Civil protection's four severities, plus `unknown` for any other. */
export type WarningLevel = 'minor' | 'moderate' | 'severe' | 'extreme' | 'unknown';

/** An official warning, from either source. */
export interface OfficialWarning {
  /** The system it came through: NINA (civil protection) or DWD (weather). */
  source: 'nina' | 'dwd';
  /** Who sent it, as the banner names it: NINA's sending system ('mowas', 'katwarn', …), or 'dwd'. */
  sender: string;
  level: WarningLevel;
  /** When it starts (ISO), where the source says; DWD's warnings carry no start. */
  start: string | null;
  /** When it ends (ISO), or '' when the source gives no end. */
  validUntil: string;
  /** As issued, in German. */
  headline: string;
  description?: string;
  /** What to do, where the source says. */
  instruction?: string;
  /** The warning is lifted (NINA's message type Cancel). */
  allClear: boolean;
  /**
   * The key a dismissal is stored under. It names one version of the warning,
   * so a dismissed warning shows again once it is updated.
   */
  dismissalKey: string;
}

const RANK: Record<WarningLevel, number> = { unknown: 0, minor: 1, moderate: 2, severe: 3, extreme: 4 };

/** Orders levels from the least serious (`unknown`) to `extreme`. */
export function warningLevelRank(level: WarningLevel): number {
  return RANK[level];
}

/** The most serious level among the warnings, or null when there are none. */
export function highestWarningLevel(warnings: readonly { level: WarningLevel }[]): WarningLevel | null {
  let highest: WarningLevel | null = null;
  for (const { level } of warnings) {
    if (highest === null || RANK[level] > RANK[highest]) highest = level;
  }
  return highest;
}

/**
 * Severe and extreme warnings open with what to do in view. Minor and moderate
 * ones, and an all-clear of any level, stay compact until expanded.
 */
export function isUrgent(warning: Pick<OfficialWarning, 'level' | 'allClear'>): boolean {
  return RANK[warning.level] >= RANK.severe && !warning.allClear;
}

const ORANGE = {
  badge: 'bg-orange-500 text-gray-950',
  row: 'bg-orange-50 border-orange-300 dark:bg-orange-950 dark:border-orange-800',
};

/**
 * How each level looks.
 *
 * - `banner` and `icon`: the civil-protection banner's colour role (alert-*
 *   in globals.css, each pair at 4.5:1 for the banner's 12px text) and sign.
 *   An unknown level looks like a minor one, with no sign.
 * - `badge` and `row`: the weather warning's colours, after DWD's: orange,
 *   red, violet. The badge is solid and the same in both themes, with its text
 *   at 4.5:1 or more; the row is a tint of the level, on which the row's gray
 *   text keeps 9:1 or more. DWD sends no minor level; a minor or unknown one
 *   looks like the lowest it sends.
 */
export const WARNING_LEVEL_STYLES: Record<WarningLevel, { banner: string; icon: string; badge: string; row: string }> = {
  extreme: {
    banner: 'alert-extreme',
    icon: '🚨',
    badge: 'bg-purple-700 text-white',
    row: 'bg-purple-50 border-purple-300 dark:bg-purple-950 dark:border-purple-800',
  },
  severe: {
    banner: 'alert-severe',
    icon: '⚠️',
    badge: 'bg-red-700 text-white',
    row: 'bg-red-50 border-red-300 dark:bg-red-950 dark:border-red-800',
  },
  moderate: { banner: 'alert-moderate', icon: '⚠️', ...ORANGE },
  minor: { banner: 'alert-minor', icon: 'ℹ️', ...ORANGE },
  unknown: { banner: 'alert-minor', icon: '', ...ORANGE },
};

const NINA_LEVELS: ReadonlySet<string> = new Set(['minor', 'moderate', 'severe', 'extreme']);

/**
 * A civil-protection warning. A dismissal holds for one version of it: once it
 * is updated, it shows again. An update (type Update) is the current text of
 * its warning, so it counts by its level like any other.
 */
export function fromNinaWarning(warning: NinaWarning): OfficialWarning {
  return {
    source: 'nina',
    sender: warning.source,
    level: NINA_LEVELS.has(warning.severity) ? warning.severity : 'unknown',
    start: warning.startDate,
    validUntil: warning.expiresAt ?? '',
    headline: warning.headline,
    description: warning.description,
    instruction: warning.instruction,
    allClear: /^cancel$/i.test(warning.type),
    dismissalKey: `${warning.id}@${warning.version}`,
  };
}

/** The level of a weather warning's `severity`; `unknown` when it is not one the server sends. */
export function weatherWarningLevel(severity: string): WarningLevel {
  return severity === 'moderate' || severity === 'severe' || severity === 'extreme' ? severity : 'unknown';
}

const DWD_KEY_PREFIX = 'dwd:';

/** FNV-1a, 32 bits, as 8 hex digits: a short stable fingerprint of a text. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * A DWD weather warning. DWD's warnings come without an id, so a dismissal is
 * keyed to everything the warning says: once its level, end, headline or text
 * changes, it shows again.
 */
export function fromWeatherAlert(alert: WeatherAlert): OfficialWarning {
  const version = JSON.stringify([alert.severity, alert.headline, alert.validUntil, alert.description]);
  return {
    source: 'dwd',
    sender: 'dwd',
    level: weatherWarningLevel(alert.severity),
    start: null,
    validUntil: alert.validUntil,
    headline: alert.headline,
    description: alert.description,
    allClear: false,
    dismissalKey: `${DWD_KEY_PREFIX}${fingerprint(version)}`,
  };
}

/** Whose warning a dismissal key names: a DWD key starts with `dwd:`, a NINA key is `<id>@<version>`. */
export function dismissalKeySource(key: string): OfficialWarning['source'] {
  return key.startsWith(DWD_KEY_PREFIX) ? 'dwd' : 'nina';
}

/**
 * The warnings the banner above the map shows: every civil-protection warning
 * and the weather warnings in force at the severe and extreme levels, the most
 * serious first. Within a level civil protection comes before the weather,
 * each in the order it was served, and an all-clear after the warnings in
 * force. NINA leaves out DWD's warnings when it ingests; should one still
 * carry a copy (sender DWD, same headline), only the weather warning shows.
 */
export function bannerWarnings(nina: readonly NinaWarning[], weatherInForce: readonly WeatherAlert[]): OfficialWarning[] {
  const weatherHeadlines = new Set(weatherInForce.map((alert) => alert.headline));
  const civil = nina
    .filter((warning) => !(warning.source === 'dwd' && weatherHeadlines.has(warning.headline)))
    .map(fromNinaWarning);
  const weather = weatherInForce.map(fromWeatherAlert).filter(isUrgent);
  // Array.prototype.sort is stable, so equal warnings keep the order above.
  return [...civil, ...weather].sort(
    (a, b) => RANK[b.level] - RANK[a.level] || Number(a.allClear) - Number(b.allClear),
  );
}

/** The instant a warning ends, or NaN when `validUntil` is empty (no end) or unreadable. */
export function warningEnd(validUntil: string): number {
  return validUntil ? Date.parse(validUntil) : NaN;
}

const DAY_MS = 86_400_000;

function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

/**
 * When a warning ends, from its `validUntil` (ISO, or '' when no end is given):
 * "Until 18:00" on the city's day, "Until tomorrow, 06:00" on the next one, and
 * the weekday and date beyond that, on the clocks of `timeZone` and with
 * `panel.weather.warning.*` words. An empty or unreadable end reads as
 * "Until further notice". Digits stay Latin in every language.
 */
export function formatWarningEnd(
  validUntil: string,
  now: Date | number,
  timeZone: string,
  lang: string,
  t: TFunction,
): string {
  const end = warningEnd(validUntil);
  if (Number.isNaN(end)) return t('panel.weather.warning.noEnd');

  const time = formatCityClock(end, timeZone);
  const endDate = cityDate(end, timeZone);
  const today = cityDate(now, timeZone);
  if (endDate === today) return t('panel.weather.warning.untilTime', { time });
  if (endDate === nextDate(today)) return t('panel.weather.warning.untilTomorrow', { time });

  const day = new Intl.DateTimeFormat(lang, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
    numberingSystem: 'latn',
  }).format(end);
  return t('panel.weather.warning.untilDay', { day, time });
}

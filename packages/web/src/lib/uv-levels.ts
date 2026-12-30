import type { DwdUvForecast } from '@city-monitor/shared';
import { cityDate } from './city-time.js';

export interface UvLevel {
  level: 'low' | 'moderate' | 'high' | 'veryHigh' | 'extreme';
  /** The level's colour for a dot. */
  color: string;
  /** Text colour role in the dot's hue for the value as text (globals.css), at 4.5:1 in both themes. */
  text: string;
}

export function getUvLevel(index: number): UvLevel {
  const floored = Math.floor(index);
  if (floored <= 2) return { level: 'low', color: '#4ade80', text: 'text-scale-green' };
  if (floored <= 5) return { level: 'moderate', color: '#facc15', text: 'text-scale-yellow' };
  if (floored <= 7) return { level: 'high', color: '#fb923c', text: 'text-scale-orange' };
  if (floored <= 10) return { level: 'veryHigh', color: '#ef4444', text: 'text-scale-red' };
  return { level: 'extreme', color: '#a855f7', text: 'text-scale-purple' };
}

const DAY_MS = 86_400_000;

/**
 * Today's UV index maximum from the DWD forecast, in the city's time zone.
 * DWD publishes once a day, so until its morning update the forecast still
 * starts at yesterday and today's value is its `tomorrow`. Returns null when
 * the forecast no longer covers today. Data without `forecastDay` is taken
 * as starting today.
 */
export function uvIndexForToday(
  forecast: DwdUvForecast | undefined,
  timeZone: string,
  now: Date = new Date(),
): number | null {
  if (!forecast) return null;
  if (!forecast.forecastDay) return forecast.today;
  const start = Date.parse(`${forecast.forecastDay}T00:00:00Z`);
  const today = Date.parse(`${cityDate(now, timeZone)}T00:00:00Z`);
  if (Number.isNaN(start)) return forecast.today;
  const offset = Math.round((today - start) / DAY_MS);
  if (offset === 0) return forecast.today;
  if (offset === 1) return forecast.tomorrow;
  if (offset === 2) return forecast.dayAfter;
  return null;
}

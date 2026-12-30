import type { CityConfig, WeatherData, WeatherAlert, DwdUvForecast, AirQuality } from '@city-monitor/shared';
import type { Cache } from '../lib/cache.js';
import type { Db } from '../db/index.js';
import { loadWeather } from '../db/reads.js';
import { saveWeather } from '../db/writes.js';
import { getActiveCities } from '../config/index.js';
import { createLogger, describeError } from '../lib/logger.js';
import { CK } from '../lib/cache-keys.js';
import { fetchBrightSkyForecast } from '../lib/brightsky.js';
import {
  DWD_WARNINGS_URL, cityWarnRegions, isDwdWarningsPayload, parseDwdWarnings, parseDwdWarningsJsonp, warningsStillInForce,
} from '../lib/dwd-warnings.js';
import type { DwdHeatTrend } from '@city-monitor/shared';
import { heatTrendDays, heatTrendUrl, parseDwdHeatTrend } from '../lib/dwd-heat-trend.js';

const log = createLogger('ingest-weather');

export type { WeatherData, AirQuality };

const WEATHER_TIMEOUT_MS = 15_000;

/** Cache TTL of the current air quality; shared with the route that refills it on a miss. */
export const AIR_QUALITY_TTL_SECONDS = 3600;

/**
 * Pause before a failed city's one retry. A single BrightSky timeout or 5xx is
 * common right after a restart, when every startup job fetches at once; without
 * a retry it failed the whole job and paged the owner (Dec 14, 2026) although
 * the next hourly run worked.
 */
const RETRY_DELAY_MS = 30_000;

/**
 * Runs in a row in which warnings.json could not be read before the job fails, which raises the
 * owner's `job_failed` alert. One unreadable run is not worth a page: the city keeps its earlier
 * warnings meanwhile, and the next hourly run usually reads the file again.
 */
const DWD_FAILED_RUNS_BEFORE_FAILING = 2;

const WEATHER_TTL_SECONDS = 3600;

export interface WeatherIngestionOptions {
  retryDelayMs?: number;
}

/** A city's warnings from this run's warnings.json, or null when the file could not be read. */
type DwdWarningsFor = ((city: CityConfig) => WeatherAlert[]) | null;

export function createWeatherIngestion(cache: Cache, db: Db | null = null, options: WeatherIngestionOptions = {}) {
  const { retryDelayMs = RETRY_DELAY_MS } = options;
  let dwdFailedRuns = 0;
  return async function ingestWeather(): Promise<void> {
    const cities: CityConfig[] = [];
    for (const city of getActiveCities()) {
      const provider = city.dataSources.weather.provider;
      if (provider !== 'brightsky') {
        log.warn(`${city.id}: no weather adapter for provider '${provider}' — see .context/weather.md to add one`);
        continue;
      }
      cities.push(city);
    }

    // One file for all of Germany, read before and apart from BrightSky, so a BrightSky
    // failure does not hold back new warnings.
    const needsDwd = cities.some((city) => city.country === 'DE');
    const warningsFor = needsDwd ? await fetchDwdWarnings() : null;
    dwdFailedRuns = needsDwd && !warningsFor ? dwdFailedRuns + 1 : 0;

    const retry: CityConfig[] = [];
    for (const city of cities) {
      try {
        await ingestCityWeather(city, cache, db, warningsFor);
      } catch (err) {
        log.warn(`${city.id} failed, retrying in ${Math.round(retryDelayMs / 1000)} s: ${err instanceof Error ? err.message : String(err)}`);
        retry.push(city);
      }
    }

    if (retry.length > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    const failures: string[] = [];
    for (const city of retry) {
      try {
        await ingestCityWeather(city, cache, db, warningsFor);
      } catch (err) {
        log.error(`${city.id} failed again`, err);
        failures.push(`${city.id}: ${err instanceof Error ? err.message : String(err)}`);
        if (warningsFor && city.country === 'DE') await putWarningsOnLastWeather(city, cache, db, warningsFor(city));
      }
    }
    if (dwdFailedRuns >= DWD_FAILED_RUNS_BEFORE_FAILING) {
      failures.push(`DWD warnings.json unreadable in ${dwdFailedRuns} runs in a row`);
    }
    if (failures.length > 0) {
      throw new Error(`weather ingestion failed — ${failures.join('; ')}`);
    }
  };
}

async function ingestCityWeather(city: CityConfig, cache: Cache, db: Db | null, warningsFor: DwdWarningsFor): Promise<void> {
  const data = await fetchBrightSkyForecast(city);

  // DWD alerts and UV — German cities only. BrightSky doesn't expose UV;
  // alerts could move to BrightSky's /alerts endpoint as a follow-up.
  if (city.country === 'DE') {
    data.alerts = warningsFor ? warningsFor(city) : await earlierWarningsInForce(city, cache, db);
    try {
      const dwdUv = await fetchDwdUv(city);
      if (dwdUv) data.dwdUv = dwdUv;
    } catch {
      log.warn(`${city.id}: DWD UV failed`);
    }
    try {
      const trend = await fetchDwdHeatTrend(city);
      if (trend) data.dwdHeatTrend = trend;
    } catch {
      log.warn(`${city.id}: DWD heat trend failed`);
    }
  }

  cache.set(CK.weather(city.id), data, WEATHER_TTL_SECONDS);

  if (db) {
    try {
      // Snapshot type 'open-meteo' is a historical opaque key — see plan
      // 2026-05-01_brightsky-migration.md. Renaming is out of scope.
      await saveWeather(db, city.id, data);
    } catch (err) {
      log.error(`${city.id} DB write failed`, err);
    }
  }

  log.info(`${city.id}: weather updated`);

  // Fetch air quality alongside weather
  try {
    await ingestCityAirQuality(city, cache);
  } catch {
    log.warn(`${city.id}: air quality failed`);
  }
}

interface AirQualityResponse {
  current: {
    european_aqi: number;
    pm10: number;
    pm2_5: number;
    nitrogen_dioxide: number;
    ozone: number;
  };
  hourly: {
    time: string[];
    european_aqi: number[];
    pm2_5: number[];
    pm10: number[];
  };
}

export async function ingestCityAirQuality(city: CityConfig, cache: Cache): Promise<void> {
  const { lat, lon } = city.dataSources.weather;

  const url = `https://air-quality-api.open-meteo.com/v1/air-quality`
    + `?latitude=${lat}&longitude=${lon}`
    + `&current=european_aqi,pm10,pm2_5,nitrogen_dioxide,ozone`
    + `&hourly=european_aqi,pm2_5,pm10`
    + `&timezone=${encodeURIComponent(city.timezone)}`
    + `&forecast_days=2`;

  const response = await log.fetch(url, {
    signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS),
    headers: { 'User-Agent': 'CityMonitor/1.0' },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Open-Meteo air-quality ${response.status} for ${city.id}: ${body.slice(0, 200)}`);
  }

  const raw: AirQualityResponse = await response.json();

  const airQuality: AirQuality = {
    current: {
      europeanAqi: raw.current.european_aqi ?? 0,
      pm25: raw.current.pm2_5 ?? 0,
      pm10: raw.current.pm10 ?? 0,
      no2: raw.current.nitrogen_dioxide ?? 0,
      o3: raw.current.ozone ?? 0,
      updatedAt: new Date().toISOString(),
    },
    hourly: (raw.hourly.time ?? []).map((time, i) => ({
      time,
      europeanAqi: raw.hourly.european_aqi?.[i] ?? 0,
      pm25: raw.hourly.pm2_5?.[i] ?? 0,
      pm10: raw.hourly.pm10?.[i] ?? 0,
    })),
  };

  cache.set(CK.airQuality(city.id), airQuality, AIR_QUALITY_TTL_SECONDS);
  log.info(`${city.id}: air quality updated (AQI: ${airQuality.current.europeanAqi})`);
}

/**
 * Reads DWD's warnings.json, one file for all of Germany, and returns each city's warnings from
 * it; null when it could not be read: a non-OK answer, a network error or timeout, or a payload
 * not in the expected shape. A file that is read and lists nothing for a city gives `[]`, which
 * clears the city's warnings.
 */
async function fetchDwdWarnings(): Promise<DwdWarningsFor> {
  let text: string;
  try {
    const response = await log.fetch(DWD_WARNINGS_URL, {
      signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS),
      headers: { 'User-Agent': 'CityMonitor/1.0' },
    });
    if (!response.ok) {
      log.warn(`DWD warnings.json answered ${response.status}`);
      return null;
    }
    text = await response.text();
  } catch (err) {
    log.warn(`DWD warnings.json could not be read: ${describeError(err)}`);
    return null;
  }

  let json: unknown = null;
  try {
    json = parseDwdWarningsJsonp(text);
  } catch {
    // not JSON: reported below like any other unexpected shape
  }
  if (!isDwdWarningsPayload(json)) {
    log.warn('DWD warnings.json is not in the expected shape — run npm run check:weather');
    return null;
  }
  return (city) => parseDwdWarnings(json, cityWarnRegions(city)) ?? [];
}

/**
 * The city's warnings from its last weather that are still in force: from the cache, else from
 * the newest stored weather. Stands in for warnings.json while it cannot be read, so an outage at
 * DWD does not clear warnings that still hold.
 */
async function earlierWarningsInForce(city: CityConfig, cache: Cache, db: Db | null): Promise<WeatherAlert[]> {
  let earlier = cache.get<WeatherData>(CK.weather(city.id))?.alerts;
  if (!earlier && db) {
    try {
      earlier = (await loadWeather(db, city.id))?.data.alerts;
    } catch (err) {
      log.error(`${city.id}: reading the stored weather for its warnings failed`, err);
    }
  }
  const kept = warningsStillInForce(earlier ?? [], new Date());
  log.warn(`${city.id}: no DWD warnings this run, keeping ${kept.length} earlier warning(s) still in force`);
  return kept;
}

/**
 * Puts this run's warnings on the city's last weather when BrightSky failed, so new warnings
 * still reach the dashboard. Cache only, under the weather's own fetchedAt: a stored row would
 * make the old forecast look fresh, to visitors and to the stale-source watch.
 */
async function putWarningsOnLastWeather(city: CityConfig, cache: Cache, db: Db | null, alerts: WeatherAlert[]): Promise<void> {
  const key = CK.weather(city.id);
  const cached = cache.getWithMeta<WeatherData>(key);
  let last: { data: WeatherData; fetchedAt: Date } | null = cached
    ? { data: cached.data, fetchedAt: new Date(cached.fetchedAt) }
    : null;
  if (!last && db) {
    try {
      last = await loadWeather(db, city.id);
    } catch (err) {
      log.error(`${city.id}: reading the stored weather to update its warnings failed`, err);
    }
  }
  if (!last) return;
  cache.set(key, { ...last.data, alerts }, WEATHER_TTL_SECONDS, last.fetchedAt);
  log.info(`${city.id}: DWD warnings updated on the last weather`);
}

const YMD = /^(\d{4}-\d{2}-\d{2})/;

function uvValue(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Picks one city's forecast out of DWD's uvi.json:
 * `{ forecast_day, last_update, content: [{ city, forecast: { today, tomorrow, dayafter_to } }] }`.
 * `forecastDay` comes from `forecast_day`, or else from the date of `last_update`.
 * Returns null when the city is missing or a value is not a non-negative number.
 */
export function parseDwdUv(json: unknown, cityName: string): DwdUvForecast | null {
  if (!json || typeof json !== 'object') return null;
  const { content, forecast_day, last_update } = json as Record<string, unknown>;
  if (!Array.isArray(content)) return null;

  const name = cityName.toLowerCase();
  const entry = (content as unknown[]).find((c) =>
    typeof c === 'object' && c !== null && String((c as { city?: unknown }).city ?? '').toLowerCase() === name,
  ) as { forecast?: unknown } | undefined;
  if (!entry || typeof entry.forecast !== 'object' || entry.forecast === null) return null;

  const forecast = entry.forecast as Record<string, unknown>;
  const today = uvValue(forecast.today);
  const tomorrow = uvValue(forecast.tomorrow);
  const dayAfter = uvValue(forecast.dayafter_to);
  if (today === null || tomorrow === null || dayAfter === null) return null;

  const day = [forecast_day, last_update]
    .map((v) => (typeof v === 'string' ? YMD.exec(v)?.[1] : undefined))
    .find((v) => v !== undefined);

  return day ? { today, tomorrow, dayAfter, forecastDay: day } : { today, tomorrow, dayAfter };
}

async function fetchDwdUv(city: CityConfig): Promise<DwdUvForecast | null> {
  const response = await log.fetch('https://opendata.dwd.de/climate_environment/health/alerts/uvi.json', {
    signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS),
    headers: { 'User-Agent': 'CityMonitor/1.0' },
  });

  if (!response.ok) return null;

  const forecast = parseDwdUv(await response.json(), city.name);
  if (!forecast) log.warn(`${city.id}: no usable UV forecast in DWD uvi.json`);
  return forecast;
}

/**
 * The city's 8-day heat outlook from today's hwtrend file, or yesterday's when
 * today's is not out yet (it appears around 01:35 German time).
 */
async function fetchDwdHeatTrend(city: CityConfig): Promise<DwdHeatTrend | null> {
  for (const day of heatTrendDays(new Date())) {
    const response = await log.fetch(heatTrendUrl(day), {
      signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS),
      headers: { 'User-Agent': 'CityMonitor/1.0' },
    });
    if (response.status === 404) continue;
    if (!response.ok) return null;
    const trend = parseDwdHeatTrend(await response.json(), cityWarnRegions(city), day);
    if (!trend) log.warn(`${city.id}: no heat trend for the city's warn region in DWD hwtrend`);
    return trend;
  }
  return null;
}

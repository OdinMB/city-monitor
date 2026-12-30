import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { CurrentWeather, DwdUvForecast } from '@city-monitor/shared';
import { useCityConfig } from '../../hooks/useCityConfig.js';
import { useWeather } from '../../hooks/useWeather.js';
import { useFreshness } from '../../hooks/useFreshness.js';
import { fetchFailure } from '../../lib/fetch-failure.js';
import { staleAfter } from '../../lib/freshness.js';
import { getWeatherInfo } from '../../lib/weather-codes.js';
import { getUvLevel } from '../../lib/uv-levels.js';
import { formatDayName } from '../../lib/format-day-name.js';
import { cityDate, cityHour, forecastInstant, formatCityClock, upcomingHourly } from '../../lib/city-time.js';
import { formatDecimal, formatDegrees, formatPercent, withUnit } from '../../lib/format-value.js';
import { StripErrorFallback } from '../ErrorFallback.js';
import { UvIndexToday } from '../UvIndexToday.js';
import { WeatherWarningList } from '../WeatherWarnings.js';
import { HeatReliefHint } from '../HeatReliefHint.js';
import { Skeleton } from '../layout/Skeleton.js';
import { TileFooter } from '../layout/TileFooter.js';

/** Step size (hours) by the city's time of day: 0-6→4h, 6-12→3h, 12-18→2h, 18-24→1h */
function stepForHour(h: number): number {
  if (h < 6) return 4;
  if (h < 12) return 3;
  if (h < 18) return 2;
  return 1;
}

const MAX_HOURLY = 7;
const HOUR_MS = 3_600_000;

/** Pick 5-7 upcoming hourly entries using adaptive step sizes to cover rest of day. */
function sampleHourly<T extends { time: string }>(hourly: T[], now: Date, timeZone: string): T[] {
  const result: T[] = [];
  let nextAllowed = -Infinity;

  for (const entry of upcomingHourly(hourly, now)) {
    if (result.length >= MAX_HOURLY) break;
    const at = forecastInstant(entry.time);
    if (at < nextAllowed) continue;
    result.push(entry);
    nextAllowed = at + stepForHour(cityHour(at, timeZone)) * HOUR_MS;
  }

  return result;
}

const DAILY_COUNT = 7;

const FRESH_MAX_AGE = staleAfter('weather');

/** Current conditions: temperature and sky side by side, the details below. */
function CurrentConditions({ current, uv }: { current: CurrentWeather; uv: DwdUvForecast | undefined }) {
  const { t } = useTranslation();
  const weatherInfo = getWeatherInfo(current.weatherCode);
  return (
    <>
      <div className="flex items-center justify-center gap-4">
        <div className="flex flex-col items-center">
          <div className="text-3xl font-bold text-gray-900 dark:text-gray-100 leading-tight">
            {formatDegrees(Math.round(current.temp))}
          </div>
          <div className="text-xs text-muted mt-1">
            {t('panel.weather.feelsLike')} {formatDegrees(Math.round(current.feelsLike))}
          </div>
        </div>
        <div className="flex flex-col items-center">
          <div className="text-3xl leading-tight">{weatherInfo.icon}</div>
          <div className="text-xs text-muted mt-1">{t(weatherInfo.labelKey)}</div>
        </div>
      </div>

      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-muted mt-2">
        <span>{t('panel.weather.humidity')} {formatPercent(current.humidity)}</span>
        <span>{t('panel.weather.wind')} {withUnit(formatDecimal(Math.round(current.windSpeed)), 'km/h')}</span>
        {current.precipitation > 0 && <span>{withUnit(formatDecimal(current.precipitation), 'mm')}</span>}
        <UvIndexToday forecast={uv} />
      </div>
    </>
  );
}

export function WeatherStrip({ expanded }: { expanded: boolean }) {
  const { id: cityId, timezone } = useCityConfig();
  const query = useWeather(cityId);
  const { data, fetchedAt, isLoading, refetch } = query;
  const { loadFailed, refreshFailed } = fetchFailure(query);
  const { t, i18n } = useTranslation();
  const { isStale, agoText } = useFreshness(fetchedAt, FRESH_MAX_AGE);

  const rawHourly = data?.hourly;
  const sampledHourly = useMemo(() => {
    if (!rawHourly || rawHourly.length === 0) return [];
    return sampleHourly(rawHourly, new Date(), timezone);
  }, [rawHourly, timezone]);

  if (isLoading) return <Skeleton lines={2} />;
  if (loadFailed) return <StripErrorFallback domain={t('panel.weather.title')} onRetry={refetch} />;

  // The API answers `current: null` when it has no stored weather
  const current: CurrentWeather | null = data?.current ?? null;
  const locale = i18n.language;
  const daily = data?.daily ?? [];
  const alerts = data?.alerts ?? [];
  const today = cityDate(new Date(), timezone);

  return (
    <>
      <div className={expanded ? '' : 'flex-1 flex flex-col justify-center'}>
        <WeatherWarningList alerts={alerts} className="mb-3 text-xs" />
        <HeatReliefHint alerts={alerts} trend={data?.dwdHeatTrend} className="mb-3 text-xs" />

        {current
          ? <CurrentConditions current={current} uv={data?.dwdUv} />
          : <p className="text-sm text-muted py-2 text-center">{t('panel.weather.empty')}</p>}
      </div>

      {/* Expanded: hourly + daily (no section labels, centered) */}
      {expanded && (
        <>
          {sampledHourly.length > 0 && (
            <div className="mt-4 flex justify-center overflow-x-auto">
              <div className="flex gap-3 shrink-0">
                {sampledHourly.map((h) => {
                  const hour = formatCityClock(forecastInstant(h.time), timezone);
                  const info = getWeatherInfo(h.weatherCode);
                  return (
                    <div key={h.time} className="shrink-0 text-center text-xs">
                      <div className="text-muted">{hour}</div>
                      <div className="text-xl my-0.5">{info.icon}</div>
                      <div className="text-gray-900 dark:text-gray-100 font-medium">{formatDegrees(Math.round(h.temp))}</div>
                      {h.uvIndex != null && h.uvIndex > 0 && (
                        <div className={`mt-0.5 ${getUvLevel(h.uvIndex).text}`}>
                          {Math.round(h.uvIndex)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {daily.length > 0 && (
            <div className="mt-3 flex justify-center overflow-x-auto">
              <div className="flex gap-3 shrink-0">
                {daily.filter((d) => d.date !== today).slice(0, DAILY_COUNT).map((d) => {
                  const dayName = formatDayName(d.date, locale);
                  const info = getWeatherInfo(d.weatherCode);
                  return (
                    <div key={d.date} className="shrink-0 text-center text-xs">
                      <div className="text-muted mb-0.5">{dayName}</div>
                      <div className="text-2xl my-0.5">{info.icon}</div>
                      <div className="text-gray-900 dark:text-gray-100 font-medium">{formatDegrees(Math.round(d.high))}</div>
                      <div className="text-muted">{formatDegrees(Math.round(d.low))}</div>
                      {d.precip > 0 && (
                        <div className="text-blue-500 mt-0.5">{withUnit(formatDecimal(d.precip), 'mm', { attached: true })}</div>
                      )}
                      {d.uvIndexMax != null && d.uvIndexMax > 0 && (
                        <div className={`mt-0.5 ${getUvLevel(d.uvIndexMax).text}`}>
                          UV {Math.round(d.uvIndexMax)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}


        </>
      )}
      {agoText && <TileFooter stale={isStale} refreshFailed={refreshFailed}>{t('stale.updated', { time: agoText })}</TileFooter>}
    </>
  );
}

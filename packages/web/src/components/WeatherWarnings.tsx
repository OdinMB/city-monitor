import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { WeatherAlert } from '@city-monitor/shared';
import { useCityConfig } from '../hooks/useCityConfig.js';
import { useWarningsInForce } from '../hooks/useWarningsInForce.js';
import { WARNING_LEVEL_STYLES, formatWarningEnd, fromWeatherAlert, type WarningLevel } from '../lib/official-warnings.js';
import { SourceText } from './SourceText.js';

function WarningIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

/** A warning sign and a word on the colour of the warning level. */
export function WarningLevelBadge({ level, children, className = '' }: { level: WarningLevel; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded font-semibold leading-tight ${WARNING_LEVEL_STYLES[level].badge} ${className}`}>
      <WarningIcon />
      {children}
    </span>
  );
}

/**
 * The city's weather warnings still in force, one row each: the level in the
 * UI language, when it ends on the city's clock, DWD's headline (German, as
 * issued) and the source. Renders nothing without any. Text size comes from
 * `className`.
 */
export function WeatherWarningList({ alerts, className = '' }: { alerts: WeatherAlert[]; className?: string }) {
  const { timezone } = useCityConfig();
  const { t, i18n } = useTranslation();
  const inForce = useWarningsInForce(alerts);

  if (inForce.length === 0) return null;
  const now = new Date();

  return (
    <ul aria-label={t('panel.weather.alerts')} className={`space-y-2 ${className}`}>
      {inForce.map(fromWeatherAlert).map((warning, i) => (
        <li key={i} className={`rounded border p-2 ${WARNING_LEVEL_STYLES[warning.level].row}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <WarningLevelBadge level={warning.level} className="px-1.5 py-0.5">
              {t(`panel.weather.warning.level.${warning.level}`)}
            </WarningLevelBadge>
            <span className="text-gray-700 dark:text-gray-300">
              {formatWarningEnd(warning.validUntil, now, timezone, i18n.language, t)}
            </span>
          </div>
          {/* The German headline keeps its own word order in a right-to-left layout */}
          <p className="mt-1 font-semibold text-gray-900 dark:text-gray-100"><SourceText lang="de">{warning.headline}</SourceText></p>
          <p className="mt-0.5 text-gray-700 dark:text-gray-300">{t('panel.weather.warning.source')}</p>
        </li>
      ))}
    </ul>
  );
}

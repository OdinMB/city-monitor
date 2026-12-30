import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { WeatherAlert } from '@city-monitor/shared';
import { useCityConfig } from '../../hooks/useCityConfig.js';
import { useIsDesktop } from '../../hooks/useMediaQuery.js';
import { useNina } from '../../hooks/useNina.js';
import { useWeather } from '../../hooks/useWeather.js';
import { useWarningsInForce } from '../../hooks/useWarningsInForce.js';
import { useWarningDismissals } from '../../hooks/useWarningDismissals.js';
import {
  WARNING_LEVEL_STYLES,
  bannerWarnings,
  formatWarningEnd,
  isUrgent,
  type OfficialWarning,
} from '../../lib/official-warnings.js';

// min-w-6 min-h-6: each button is at least a 24px tap target (WCAG 2.5.8).
const BUTTON = 'inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded hover:bg-white/20 text-xs';

const NO_ALERTS: WeatherAlert[] = [];

/**
 * The official warnings above the map: civil protection's (NINA) and the
 * weather service's (DWD) at the severe and extreme levels, in one list
 * (`bannerWarnings`). German cities only; nothing at all when there are none.
 */
export function WarningBanner() {
  const { id: cityId, country } = useCityConfig();
  // The same breakpoint as CommandLayout's phone layout.
  const isDesktop = useIsDesktop();
  const { data: served, isPlaceholderData: ninaPlaceholder } = useNina(cityId);
  const { data: weather, isPlaceholderData: weatherPlaceholder } = useWeather(cityId);
  const weatherInForce = useWarningsInForce(weather?.alerts ?? NO_ALERTS);
  // Built once per list, so the dismissals' effect runs only when a list changes.
  const warnings = useMemo(() => bannerWarnings(served ?? [], weatherInForce), [served, weatherInForce]);
  const { dismissed, dismiss } = useWarningDismissals(cityId, warnings, {
    nina: served !== undefined && !ninaPlaceholder,
    dwd: weather !== undefined && !weatherPlaceholder,
  });

  // Only show for German cities
  if (country !== 'DE') return null;

  const active = warnings.filter((w) => !dismissed.includes(w.dismissalKey));
  if (active.length === 0) return null;

  // Severe and extreme warnings open with their text in view. On a phone only
  // the first (most serious) does, so several leave room for the map on the
  // first screen; the others keep their headline and source line.
  const firstUrgent = active.findIndex(isUrgent);

  return (
    <div className="space-y-2" aria-live="polite">
      {active.map((warning, i) => (
        <WarningCard
          key={warning.dismissalKey}
          warning={warning}
          startExpanded={isUrgent(warning) && (isDesktop || i === firstUrgent)}
          onDismiss={dismiss}
        />
      ))}
    </div>
  );
}

function WarningCard({
  warning,
  startExpanded,
  onDismiss,
}: {
  warning: OfficialWarning;
  startExpanded: boolean;
  onDismiss: (warning: OfficialWarning) => void;
}) {
  const { t, i18n } = useTranslation();
  const { timezone } = useCityConfig();
  const urgent = isUrgent(warning);
  const [expanded, setExpanded] = useState(startExpanded);
  const { banner: style, icon } = WARNING_LEVEL_STYLES[warning.level];
  const weather = warning.source === 'dwd';
  // A weather warning goes by DWD's own level names, as in the weather tile.
  const severity = weather
    ? t(`panel.weather.warning.level.${warning.level}`)
    : t(`nina.severity.${warning.level}`, warning.level);
  const headline = warning.headline;
  const toggleLabel = warning.instruction
    ? t(expanded ? 'nina.hideInstruction' : 'nina.showInstruction', { headline })
    : t(expanded ? 'nina.hideDetails' : 'nina.showDetails', { headline });
  // The warning is not translated: outside German, say that it is the official text.
  const meta = [
    weather ? t('nina.dwd') : warning.sender.toUpperCase(),
    urgent ? severity : null,
    weather ? formatWarningEnd(warning.validUntil, new Date(), timezone, i18n.language, t) : null,
    i18n.language === 'de' ? null : t('nina.officialGerman'),
  ]
    .filter(Boolean)
    .join(' · ');

  const buttons = (
    <div className="flex items-center gap-1 shrink-0 ms-auto">
      {(warning.description || warning.instruction) && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className={BUTTON}
          aria-expanded={expanded}
          aria-label={toggleLabel}
        >
          {expanded ? '▲' : '▼'}
        </button>
      )}
      <button type="button" onClick={() => onDismiss(warning)} className={BUTTON} aria-label={t('nina.dismiss', { headline })}>
        ✕
      </button>
    </div>
  );

  // The warning's own text is German. Each part sits in a <bdi>, or runs in its
  // own direction where it is cut to one line, so an Arabic page keeps its word
  // order; lang="de" has a screen reader read it as German.
  return (
    <div className={`warning-card rounded-lg ${urgent ? 'px-4 py-3' : 'px-3 py-1.5'} ${style}`} role={urgent ? 'alert' : undefined}>
      {urgent ? (
        <div className="flex items-start gap-2">
          <span className="text-lg leading-tight shrink-0" aria-hidden="true">{icon}</span>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-sm leading-tight"><bdi lang="de">{headline}</bdi></div>
            <div className="text-xs mt-0.5">{meta}</div>
          </div>
          {buttons}
        </div>
      ) : (
        // One line until expanded, then the whole headline. It is only as wide
        // as its text and gives the free space to the buttons (ms-auto), so it
        // stays beside its severity; baseline alignment keeps the buttons on
        // its first line when it wraps.
        <div className="flex items-baseline gap-2">
          <span className="shrink-0" aria-hidden="true">{icon}</span>
          <span className="shrink-0 text-xs font-medium">{severity}</span>
          <span dir="auto" lang="de" className={`min-w-0 text-sm font-semibold ${expanded ? '' : 'truncate'}`}>
            {headline}
          </span>
          {buttons}
        </div>
      )}
      {expanded && (
        <div className="mt-2 space-y-2 text-sm">
          {!urgent && <div className="text-xs">{meta}</div>}
          {warning.instruction && (
            <p className="font-medium"><bdi lang="de">{warning.instruction}</bdi></p>
          )}
          {warning.description && <p><bdi lang="de">{warning.description}</bdi></p>}
        </div>
      )}
    </div>
  );
}

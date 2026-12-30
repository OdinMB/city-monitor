import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCityConfig } from '../../hooks/useCityConfig.js';
import { useWaterLevels } from '../../hooks/useWaterLevels.js';
import { useFreshness } from '../../hooks/useFreshness.js';
import { fetchFailure } from '../../lib/fetch-failure.js';
import { staleAfter } from '../../lib/freshness.js';
import { formatDecimal, withUnit } from '../../lib/format-value.js';
import { StripErrorFallback } from '../ErrorFallback.js';
import { SourceText } from '../SourceText.js';
import { Skeleton } from '../layout/Skeleton.js';
import { TileFooter } from '../layout/TileFooter.js';
import type { WaterLevelStation } from '../../lib/api.js';

/** Each gauge state's signal colour (globals.css): the level figure's text and the state badge's fill. */
const STATE_COLORS: Record<string, { text: string; fill: string }> = {
  low: { text: 'text-signal-info', fill: 'bg-signal-info' },
  normal: { text: 'text-signal-good', fill: 'bg-signal-good' },
  high: { text: 'text-signal-caution', fill: 'bg-signal-caution' },
  very_high: { text: 'text-signal-bad', fill: 'bg-signal-bad' },
};

/** A gauge without a known state (no characteristic values, as on Bunthaus and Seemannshöft): plain figure, no badge. */
const NO_STATE = { text: 'text-gray-900 dark:text-gray-100', fill: '' };

const StationRow = memo(function StationRow({ station, t }: { station: WaterLevelStation; t: (k: string) => string }) {
  const color = STATE_COLORS[station.state] ?? NO_STATE;
  const stateKey = station.state === 'very_high' ? 'veryHigh' : station.state;
  const showState = station.state in STATE_COLORS;

  return (
    <div className="flex items-center gap-2 min-w-0">
      {/* Left: river + station. The German names run in their own direction
          in Arabic, so truncate cuts them at their end. Each line is only as
          wide as its text, so it stays at the row's start; the tidal badge is
          translated, so it follows the name in the page's direction. */}
      <div className="flex-1 min-w-0">
        <div className="flex">
          <SourceText as="span" className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
            {station.waterBody}
          </SourceText>
        </div>
        <div className="flex text-[11px] text-muted">
          <SourceText as="span" className="truncate">
            {station.name}
          </SourceText>
          {station.tidal && (
            <span className="shrink-0 ms-1.5">
              <span className="px-1 py-0.5 rounded text-[9px] font-medium badge-info">
                {t('panel.waterLevels.tidal')}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Right: current level + state badge (none when the state is not known) */}
      <div className="shrink-0 flex items-center gap-1.5">
        <span className={`text-sm font-semibold tabular-nums ${color.text}`}>
          {withUnit(formatDecimal(station.currentLevel), 'cm')}
        </span>
        {showState && (
          <span className={`px-1 py-0.5 rounded text-[9px] font-medium text-white leading-tight ${color.fill}`}>
            {t(`panel.waterLevels.state.${stateKey}`)}
          </span>
        )}
      </div>
    </div>
  );
});

const FRESH_MAX_AGE = staleAfter('waterLevels');

export function WaterLevelStrip() {
  const { id: cityId } = useCityConfig();
  const query = useWaterLevels(cityId);
  const { data, fetchedAt, isLoading, refetch } = query;
  const { loadFailed, refreshFailed } = fetchFailure(query);
  const { t } = useTranslation();
  const { isStale, agoText } = useFreshness(fetchedAt, FRESH_MAX_AGE);

  if (isLoading) {
    return <Skeleton lines={3} />;
  }
  if (loadFailed) return <StripErrorFallback domain={t('panel.waterLevels.title')} onRetry={refetch} />;

  if (!data || data.stations.length === 0) {
    return <p className="text-sm text-muted py-2 text-center">{t('panel.waterLevels.empty')}</p>;
  }

  return (
    <>
      <div className="space-y-2 flex-1">
        {data.stations.map((station) => (
          <StationRow key={station.uuid} station={station} t={t} />
        ))}
      </div>
      {agoText && <TileFooter stale={isStale} refreshFailed={refreshFailed}>{t('stale.updated', { time: agoText })}</TileFooter>}
    </>
  );
}

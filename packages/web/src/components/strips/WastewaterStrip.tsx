import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCityConfig } from '../../hooks/useCityConfig.js';
import { useWastewater } from '../../hooks/useWastewater.js';
import { useRespiratoryCases } from '../../hooks/useRespiratoryCases.js';
import { useFreshness } from '../../hooks/useFreshness.js';
import { fetchFailure } from '../../lib/fetch-failure.js';
import { staleAfter } from '../../lib/freshness.js';
import { formatCompactReading, formatCount, formatDecimal, withUnit } from '../../lib/format-value.js';
import { StripErrorFallback } from '../ErrorFallback.js';
import { Skeleton } from '../layout/Skeleton.js';
import { TileFooter } from '../layout/TileFooter.js';
import type { RespiratoryCases, RespiratoryCaseSeries, WastewaterPathogen } from '../../lib/api.js';

const TREND_ARROWS: Record<WastewaterPathogen['trend'], string> = {
  rising: '\u2191',
  falling: '\u2193',
  stable: '\u2192',
  new: '\u2191',
  gone: '\u2193',
};

const LEVEL_COLORS: Record<WastewaterPathogen['level'], string> = {
  none: 'text-level-low',
  low: 'text-level-low',
  moderate: 'text-level-moderate',
  high: 'text-level-high',
};

const SPARKLINE_STROKES: Record<WastewaterPathogen['level'], string> = {
  none: '#22c55e',
  low: '#22c55e',
  moderate: '#f59e0b',
  high: '#ef4444',
};

function pathogenLabel(name: string, t: (key: string) => string): string {
  if (name === 'Influenza A') return t('panel.wastewater.fluA');
  if (name === 'Influenza B') return t('panel.wastewater.fluB');
  if (name === 'RSV') return t('panel.wastewater.rsv');
  if (name === 'SARS-CoV-2') return t('panel.wastewater.covid');
  return name;
}

function pairsOf<T>(items: T[]): T[][] {
  const pairs: T[][] = [];
  for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2));
  return pairs;
}

/** Day and short month in the UI language, e.g. "Oct 20" or "20. Okt.". */
function formatShortDate(date: Date, locale: string): string {
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** A sample date with the month named in the UI language, e.g. "Oct 20, 2026" or "20. Okt. 2026". */
function formatSampleDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

const Sparkline = memo(function Sparkline({ data, color, sampleDate, label, locale }: { data: number[]; color: string; sampleDate: string; label: string; locale: string }) {
  if (data.length < 2) return null;

  const max = Math.max(...data);
  const endDate = new Date(sampleDate);
  const startDate = new Date(endDate);
  // history[] entries are 7 days apart by contract (weekly CSV samples)
  startDate.setUTCDate(startDate.getUTCDate() - (data.length - 1) * 7);

  const w = 200;
  const h = 28;
  const step = w / (data.length - 1);

  return (
    <div>
      <svg role="img" aria-label={label} viewBox={`0 0 ${w} ${h}`} className="block w-full h-7" preserveAspectRatio="none">
        {max === 0 ? (
          <line x1={0} y1={h - 1} x2={w} y2={h - 1} stroke={color} strokeWidth={1.5} strokeOpacity={0.4} />
        ) : (
          <polyline
            points={data.map((v, i) => `${i * step},${h - (v / max) * (h - 4) - 2}`).join(' ')}
            fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"
          />
        )}
      </svg>
      <div className="flex justify-between mt-0.5">
        <span className="text-[10px] text-muted">{formatShortDate(startDate, locale)}</span>
        <span className="text-[10px] text-muted">{formatShortDate(endDate, locale)}</span>
      </div>
    </div>
  );
});

/** One colour for reported cases, apart from the viral-load level colours. */
const CASES_STROKE = '#3b82f6';

function caseLabel(name: RespiratoryCaseSeries['name'], t: (key: string) => string): string {
  return name === 'Influenza' ? t('panel.wastewater.cases.flu') : t('panel.wastewater.cases.rsv');
}

/**
 * The RKI's notified flu and RSV cases for the city's Land, below the viral
 * load: the latest Meldewoche's count and incidence, the trend against the
 * week before and 12 weeks of counts.
 */
function ReportedCases({ data, locale }: { data: RespiratoryCases; locale: string }) {
  const { t } = useTranslation();
  return (
    <section className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
      <div className="flex items-baseline justify-between mb-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('panel.wastewater.cases.title')}</h4>
        <span className="text-[10px] text-muted">{t('panel.wastewater.cases.week', { week: Number(data.week.slice(-2)) })}</span>
      </div>
      <div className="space-y-3">
        {data.pathogens.map((p) => (
          <div key={p.name}>
            <div className="flex items-baseline justify-between mb-1">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{caseLabel(p.name, t)}</span>
                <span className="text-xs tabular-nums text-muted">
                  {t('panel.wastewater.cases.incidence', { value: formatDecimal(p.incidence, 2) })}
                </span>
              </div>
              <div className="flex items-baseline gap-1">
                <span className="text-sm font-bold tabular-nums leading-none text-gray-900 dark:text-gray-100">
                  {formatCount(p.cases, locale)}
                </span>
                {(p.cases > 0 || p.trend === 'gone') && (
                  <span className="text-xs text-muted">{TREND_ARROWS[p.trend]}</span>
                )}
              </div>
            </div>
            <Sparkline data={p.history} color={CASES_STROKE} sampleDate={data.weekStart} label={t('panel.wastewater.cases.trendLabel', { pathogen: caseLabel(p.name, t) })} locale={locale} />
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] text-muted">{t('panel.wastewater.cases.source')}</p>
    </section>
  );
}

const FRESH_MAX_AGE = staleAfter('wastewater');

export function WastewaterStrip({ expanded }: { expanded: boolean }) {
  const { id: cityId, features } = useCityConfig();
  const query = useWastewater(cityId);
  const { data, fetchedAt, isLoading, refetch } = query;
  const { loadFailed, refreshFailed } = fetchFailure(query);
  // Only a city-state has them: the RKI counts by Land (.context/wastewater.md)
  const { data: cases } = useRespiratoryCases(cityId, features.includes('respiratoryCases'));
  const { t, i18n } = useTranslation();
  const { isStale, agoText } = useFreshness(fetchedAt, FRESH_MAX_AGE);
  const locale = i18n.language;

  if (isLoading) return <Skeleton lines={2} />;
  if (loadFailed) return <StripErrorFallback domain={t('panel.wastewater.title')} onRetry={refetch} />;
  if (!data) return <p className="text-sm text-muted py-2 text-center">{t('panel.wastewater.empty')}</p>;

  if (!expanded) {
    return (
      <>
        <div className="flex-1 flex flex-col justify-center">
          {/* One line when every pathogen fits; otherwise the pairs wrap into
              a 2x2 grid (2 + 1 for an odd count) rather than overflowing, since
              the tile clips overflow. min-w-fit makes the wrap depend on the
              rendered text; basis-0 with grow-per-item gives every pathogen an
              equal share of the line, so the wrapped columns line up. */}
          <div className="flex flex-wrap gap-x-2 gap-y-3 text-center">
            {pairsOf(data.pathogens).map((pair) => (
              <div
                key={pair[0]!.name}
                className={`flex flex-wrap basis-0 min-w-fit gap-x-2 gap-y-3 ${pair.length === 2 ? 'grow-2' : 'grow'}`}
              >
                {pair.map((p) => (
                  <div key={p.name} className="flex-1 min-w-fit">
                    <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {pathogenLabel(p.name, t)}
                    </div>
                    <div className="flex items-baseline justify-center gap-1">
                      <span className={`text-2xl font-extrabold ${LEVEL_COLORS[p.level]}`}>
                        {t(`panel.wastewater.level.${p.level}`)}
                      </span>
                      {(p.value > 0 || p.trend === 'gone') && (
                        <span className={`text-lg font-bold ${LEVEL_COLORS[p.level]}`}>
                          {TREND_ARROWS[p.trend]}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <TileFooter stale={isStale} refreshFailed={refreshFailed}>
          {t('panel.wastewater.sampleDate', { date: formatSampleDate(data.sampleDate, locale) })}
          {agoText && (' · ' + t('stale.updated', { time: agoText }))}
        </TileFooter>
      </>
    );
  }

  return (
    <>
      <div className="space-y-3">
        {data.pathogens.map((p) => (
          <div key={p.name}>
            <div className="flex items-baseline justify-between mb-1">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {pathogenLabel(p.name, t)}
                </span>
                <span className="text-xs tabular-nums text-muted">
                  {withUnit(formatCompactReading(p.value), 'gc/L')}
                </span>
                {p.sampleDate && (
                  <span className="text-[10px] text-muted">
                    ({formatShortDate(new Date(p.sampleDate), locale)})
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-1">
                <span className={`text-sm font-bold leading-none ${LEVEL_COLORS[p.level]}`}>
                  {t(`panel.wastewater.level.${p.level}`)}
                </span>
                {(p.value > 0 || p.trend === 'gone') && (
                  <span className={`text-xs ${LEVEL_COLORS[p.level]}`}>
                    {TREND_ARROWS[p.trend]}
                  </span>
                )}
              </div>
            </div>
            <Sparkline data={p.history} color={SPARKLINE_STROKES[p.level]} sampleDate={p.sampleDate ?? data.sampleDate} label={t('panel.wastewater.trendLabel', { pathogen: pathogenLabel(p.name, t) })} locale={locale} />
          </div>
        ))}
      </div>
      {cases && cases.pathogens.length > 0 && <ReportedCases data={cases} locale={locale} />}
      <TileFooter stale={isStale} refreshFailed={refreshFailed}>
        {t('panel.wastewater.sampleDate', { date: formatSampleDate(data.sampleDate, locale) })}
        {agoText && (' · ' + t('stale.updated', { time: agoText }))}
      </TileFooter>
    </>
  );
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCityConfig } from '../../hooks/useCityConfig.js';
import { useEvents } from '../../hooks/useEvents.js';
import { useTabKeys } from '../../hooks/useTabKeys.js';
import { useFreshness } from '../../hooks/useFreshness.js';
import { fetchFailure } from '../../lib/fetch-failure.js';
import { staleAfter } from '../../lib/freshness.js';
import { safeUrl } from '../../lib/safe-url.js';
import { forwardArrow } from '../../lib/bidi.js';
import { formatCityDate, formatCityTime } from '../../lib/city-time.js';
import { StripErrorFallback } from '../ErrorFallback.js';
import { SourceText } from '../SourceText.js';
import { Skeleton } from '../layout/Skeleton.js';
import { TileFooter } from '../layout/TileFooter.js';
import type { CityEvent } from '../../lib/api.js';

const CATEGORY_ICONS: Record<string, string> = {
  music: '🎵',
  art: '🎨',
  theater: '🎭',
  food: '🍽',
  market: '🛍',
  sport: '⚽',
  community: '🤝',
  museum: '🏛',
  other: '📅',
};

const ALL_CATEGORIES = ['all', 'music', 'art', 'theater', 'food', 'market', 'sport', 'community', 'museum', 'other'] as const;

type SourceFilter = 'all' | CityEvent['source'];

const SOURCE_FILTERS: { key: SourceFilter; labelKey: string }[] = [
  { key: 'all', labelKey: 'panel.events.all' },
  { key: 'kulturdaten', labelKey: 'panel.events.source.community' },
  { key: 'ticketmaster', labelKey: 'panel.events.source.tickets' },
  { key: 'gomus', labelKey: 'panel.events.source.museums' },
  { key: 'stadt-koeln', labelKey: 'panel.events.source.city' },
];

const MAX_VISIBLE = 25;

const FRESH_MAX_AGE = staleAfter('events');

/** Where Hamburg Tourismus asks readers of its events to suggest one or report an error */
export const HHT_SUGGEST_URL = 'https://eingabe.hamburg.events/';
export const HHT_REPORT_URL = 'mailto:veranstaltungsdatenbank@hamburg-tourismus.de';

/**
 * Event times are the city's wall-clock time. Sources send them without an
 * offset ("2030-05-11T20:00:00") or, once stored, marked UTC; both are read as
 * UTC and shown in UTC, so the browser's own time zone never shifts them.
 */
const WALL_CLOCK_ZONE = 'UTC';

function wallTime(dateStr: string): Date {
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(dateStr) ? dateStr : `${dateStr}Z`);
}

function formatEventTime(dateStr: string, lang: string): string {
  try {
    return formatCityTime(wallTime(dateStr), lang, WALL_CLOCK_ZONE);
  } catch {
    return dateStr;
  }
}

function formatEventDay(dateStr: string, lang: string): string {
  try {
    return formatCityDate(wallTime(dateStr), lang, WALL_CLOCK_ZONE, { weekday: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function EventCard({ event, lang, t }: { event: CityEvent; lang: string; t: (key: string) => string }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetail = !!(event.venue || event.description || event.price || event.url || event.bookingUrl);
  const time = formatEventTime(event.date, lang);
  const day = formatEventDay(event.date, lang);
  const showTime = time !== '00:00';
  const arrow = forwardArrow(lang);
  // HHT's text is German, and only German may be shown
  const textLang = event.source === 'hht' ? 'de' : undefined;
  const linkClass = 'inline-flex items-center min-h-6 -my-1 text-link hover:underline';

  const content = (
    <>
      {/* Collapsed row */}
      <div className="flex items-center gap-1.5">
        <span className="shrink-0">
          {CATEGORY_ICONS[event.category] ?? '📅'}
        </span>
        {/* A German or English title keeps its own direction in Arabic, so
            truncate cuts it at its end. */}
        <SourceText as="span" lang={textLang} className="font-medium text-gray-900 dark:text-gray-100 truncate">
          {event.title}
        </SourceText>
        <span className="shrink-0 text-muted ms-auto whitespace-nowrap">
          {day}{showTime ? ` · ${time}` : ''}
        </span>
        {event.free && (
          <span className="shrink-0 px-1 py-0.5 rounded text-[10px] font-medium tag-event-free">
            {t('panel.events.free')}
          </span>
        )}
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div className="mt-1.5 pt-1.5 border-t border-gray-100 dark:border-gray-700 space-y-1 text-[11px] text-muted text-start">
          {event.venue && <div><SourceText lang={textLang}>{event.venue}</SourceText></div>}
          {event.description && <SourceText as="div" lang={textLang} className="line-clamp-3">{event.description}</SourceText>}
          {event.endDate && (
            <div>{arrow} {formatEventDay(event.endDate, lang)} {formatEventTime(event.endDate, lang)}</div>
          )}
          {event.price && <div>{event.price}</div>}
          {(event.url || event.bookingUrl) && (
            <div className="flex flex-wrap gap-x-3">
              {event.url && (
                <a href={safeUrl(event.url)} target="_blank" rel="noopener noreferrer" className={linkClass} onClick={(e) => e.stopPropagation()}>
                  {t('panel.events.moreInfo')} {arrow}
                </a>
              )}
              {event.bookingUrl && (
                <a href={safeUrl(event.bookingUrl)} target="_blank" rel="noopener noreferrer" className={linkClass} onClick={(e) => e.stopPropagation()}>
                  {t('panel.events.tickets')} {arrow}
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );

  if (hasDetail) {
    return (
      <button
        type="button"
        className="w-full px-2 py-1.5 rounded border border-gray-200 dark:border-gray-700 text-xs cursor-pointer appearance-none bg-transparent text-start"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="px-2 py-1.5 rounded border border-gray-200 dark:border-gray-700 text-xs">
      {content}
    </div>
  );
}

export function EventsStrip() {
  const { id: cityId } = useCityConfig();
  const query = useEvents(cityId);
  const { data, fetchedAt, isLoading, refetch } = query;
  const { loadFailed, refreshFailed } = fetchFailure(query);
  const { t, i18n } = useTranslation();
  const { isStale, agoText } = useFreshness(fetchedAt, FRESH_MAX_AGE);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const allEvents = data ?? [];

  // Determine which sources are present
  const presentSources = new Set(allEvents.map((e) => e.source));
  const showSourceFilter = presentSources.size >= 2;

  // Available source filters (only those with events)
  const activeSourceFilters = SOURCE_FILTERS.filter(
    (sf) => sf.key === 'all' || presentSources.has(sf.key),
  );

  // Filter by source first
  const resolvedSource = sourceFilter === 'all' || presentSources.has(sourceFilter)
    ? sourceFilter
    : 'all';
  const sourceFiltered = resolvedSource === 'all'
    ? allEvents
    : allEvents.filter((e) => e.source === resolvedSource);

  // Category counts scoped to active source filter
  const categoryCounts: Record<string, number> = {};
  for (const event of sourceFiltered) {
    categoryCounts[event.category] = (categoryCounts[event.category] ?? 0) + 1;
  }

  const availableCategories = ALL_CATEGORIES.filter(
    (cat) => cat === 'all' || (categoryCounts[cat] ?? 0) > 0,
  );

  const resolvedCategory = categoryFilter === 'all' || (categoryCounts[categoryFilter] ?? 0) > 0
    ? categoryFilter
    : 'all';

  const filtered = resolvedCategory === 'all'
    ? sourceFiltered
    : sourceFiltered.filter((e) => e.category === resolvedCategory);

  const events = filtered.slice(0, MAX_VISIBLE);

  // Filter chips are min-h-6 so each tap target is at least 24px tall (WCAG 2.5.8).
  const pillActive = 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900';
  const pillInactive = 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700';
  // A chip's count is set back at 90% opacity, which keeps it at 4.5:1 on
  // every pill (4.9:1 on the dark inactive one; 50% was 2.3:1).

  // Source tab keyboard navigation
  const sourceKeys = activeSourceFilters.map((sf) => sf.key);
  const sourceActiveIdx = sourceKeys.indexOf(resolvedSource);
  const selectSourceByIdx = (i: number) => {
    setSourceFilter(sourceKeys[i] as SourceFilter);
    setCategoryFilter('all');
  };
  const { setTabRef: setSrcRef, onKeyDown: onSrcKeyDown } = useTabKeys(sourceKeys.length, sourceActiveIdx, selectSourceByIdx);

  // Category tab keyboard navigation
  const catActiveIdx = (availableCategories as readonly string[]).indexOf(resolvedCategory);
  const selectCatByIdx = (i: number) => setCategoryFilter(availableCategories[i] as string);
  const { setTabRef: setCatRef, onKeyDown: onCatKeyDown } = useTabKeys(availableCategories.length, catActiveIdx, selectCatByIdx);

  return (
    <>
      {/* Source filter. Both chip rows wrap instead of scrolling sideways, so
          no scroll container clips the chips' focus ring. */}
      {showSourceFilter && (
        <div role="tablist" className="flex flex-wrap gap-1 pb-1 mb-1">
          {activeSourceFilters.map((sf, i) => {
            const count = sf.key === 'all'
              ? allEvents.length
              : allEvents.filter((e) => e.source === sf.key).length;
            return (
              <button
                key={sf.key}
                ref={setSrcRef(i)}
                id={`events-src-tab-${sf.key}`}
                role="tab"
                aria-selected={resolvedSource === sf.key}
                aria-controls="events-panel"
                tabIndex={resolvedSource === sf.key ? 0 : -1}
                onClick={() => { setSourceFilter(sf.key); setCategoryFilter('all'); }}
                onKeyDown={onSrcKeyDown}
                className={`shrink-0 flex items-center gap-1 min-h-6 px-2 py-0.5 text-xs rounded-full transition-colors ${
                  resolvedSource === sf.key ? pillActive : pillInactive
                }`}
              >
                <span>{t(sf.labelKey)}</span>
                <span className="text-[10px] opacity-90">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Category filter */}
      {availableCategories.length > 2 && (
        <div role="tablist" className="flex flex-wrap gap-1 pb-1.5 mb-1.5">
          {availableCategories.map((cat, i) => {
            const count = cat === 'all' ? sourceFiltered.length : (categoryCounts[cat] ?? 0);
            return (
              <button
                key={cat}
                ref={setCatRef(i)}
                id={`events-cat-tab-${cat}`}
                role="tab"
                aria-selected={resolvedCategory === cat}
                aria-controls="events-panel"
                tabIndex={resolvedCategory === cat ? 0 : -1}
                onClick={() => setCategoryFilter(cat)}
                onKeyDown={onCatKeyDown}
                className={`shrink-0 flex items-center gap-1 min-h-6 px-2 py-0.5 text-xs rounded-full transition-colors ${
                  resolvedCategory === cat ? pillActive : pillInactive
                }`}
              >
                <span>{cat === 'all' ? t('panel.events.all') : t(`category.${cat}`, cat)}</span>
                <span className="text-[10px] opacity-90">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {loadFailed && <StripErrorFallback domain={t('panel.events.title')} onRetry={refetch} />}

      <div id="events-panel" role="tabpanel" aria-labelledby={`events-cat-tab-${resolvedCategory}`} className="flex-1 min-h-0 max-h-[300px] overflow-y-auto scrollbar-thin pe-2">
        {isLoading ? (
          <Skeleton lines={2} />
        ) : events.length === 0 ? (
          <p className="text-sm text-muted py-1 text-center">{t('panel.events.empty')}</p>
        ) : (
          <div className="space-y-1.5">
            {events.map((event) => (
              <EventCard key={`${event.source}-${event.id}`} event={event} lang={i18n.language} t={t} />
            ))}
          </div>
        )}
      </div>
      {/* Hamburg Tourismus asks for both links wherever its events are shown */}
      {presentSources.has('hht') && (
        <p className="flex flex-wrap gap-x-3 pt-1.5 text-[11px] text-muted">
          <span>{t('panel.events.hht.credit')}</span>
          <a href={HHT_SUGGEST_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-6 -my-1 text-link hover:underline">
            {t('panel.events.hht.suggest')}
          </a>
          <a href={HHT_REPORT_URL} className="inline-flex items-center min-h-6 -my-1 text-link hover:underline">
            {t('panel.events.hht.report')}
          </a>
        </p>
      )}
      {agoText && <TileFooter stale={isStale} refreshFailed={refreshFailed}>{t('stale.updated', { time: agoText })}</TileFooter>}
    </>
  );
}

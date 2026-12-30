import { useState, useCallback, memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCityConfig } from '../../hooks/useCityConfig.js';
import { useNewsDigest } from '../../hooks/useNewsDigest.js';
import { useTabKeys } from '../../hooks/useTabKeys.js';
import { useFreshness } from '../../hooks/useFreshness.js';
import { fetchFailure } from '../../lib/fetch-failure.js';
import { staleAfter } from '../../lib/freshness.js';
import { formatRelativeTimeI18n } from '../../lib/format-time.js';
import { formatPercent } from '../../lib/format-value.js';
import { safeUrl } from '../../lib/safe-url.js';
import { sourceFaviconUrl } from '../../lib/news-favicons.js';
import { StripErrorFallback } from '../ErrorFallback.js';
import { SourceText } from '../SourceText.js';
import { Skeleton } from '../layout/Skeleton.js';
import { TileFooter } from '../layout/TileFooter.js';
import type { NewsItem } from '../../lib/api.js';

const ALL_CATEGORIES = ['all', 'politics', 'economy', 'culture', 'local', 'transit', 'crime', 'sports'] as const;
const HIDDEN_CATEGORIES = new Set(['weather']);

const CATEGORY_ICONS: Record<string, string> = {
  all: '📰',
  politics: '🏛',
  economy: '€',
  culture: '🎭',
  local: '📍',
  transit: '🚇',
  crime: '🚨',
  sports: '⚽',
};

const CATEGORY_COLORS: Record<string, string> = {
  local: 'tag-news-local',
  transit: 'tag-news-transit',
  politics: 'tag-news-politics',
  culture: 'tag-news-culture',
  crime: 'tag-news-crime',
  weather: 'tag-news-weather',
  economy: 'tag-news-economy',
  sports: 'tag-news-sports',
};

const MAX_ITEMS = 15;

const FRESH_MAX_AGE = staleAfter('news');

export function NewsStrip() {
  const { id: cityId } = useCityConfig();
  const query = useNewsDigest(cityId);
  const { data, fetchedAt, isLoading, refetch } = query;
  const { loadFailed, refreshFailed } = fetchFailure(query);
  const { t } = useTranslation();
  const { isStale, agoText } = useFreshness(fetchedAt, FRESH_MAX_AGE);
  const [activeCategory, setActiveCategory] = useState<string>('all');

  const items = useMemo(() => data?.items ?? [], [data?.items]);

  const visibleItems = useMemo(
    () => items.filter((item) => !HIDDEN_CATEGORIES.has(item.category)),
    [items],
  );

  const hasActiveCategory = activeCategory === 'all' || visibleItems.some((item) => item.category === activeCategory);
  const resolvedCategory = hasActiveCategory ? activeCategory : 'all';

  const filteredItems = useMemo(
    () => resolvedCategory === 'all'
      ? visibleItems.slice(0, MAX_ITEMS)
      : visibleItems.filter((item) => item.category === resolvedCategory).slice(0, MAX_ITEMS),
    [visibleItems, resolvedCategory],
  );

  const availableCategories = useMemo(
    () => ALL_CATEGORIES.filter(
      (cat) => cat === 'all' || items.some((item) => item.category === cat && !HIDDEN_CATEGORIES.has(cat)),
    ),
    [items],
  );


  const activeIndex = (availableCategories as readonly string[]).indexOf(resolvedCategory);
  const selectByIndex = useCallback((i: number) => setActiveCategory(availableCategories[i] as string), [availableCategories]);
  const { setTabRef, onKeyDown } = useTabKeys(availableCategories.length, activeIndex, selectByIndex);

  if (isLoading) return <Skeleton lines={6} />;
  if (loadFailed) return <StripErrorFallback domain={t('panel.news.title')} onRetry={refetch} />;

  return (
    <>
      <div role="tablist" className="flex gap-0.5 mb-2 bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
        {availableCategories.map((cat, i) => {
          // The tab shows only an emoji; its name is the category, as in the tooltip.
          const label = cat === 'all' ? t('panel.news.all') : t(`category.${cat}`, cat);
          return (
            <button
              key={cat}
              ref={setTabRef(i)}
              id={`news-tab-${cat}`}
              role="tab"
              aria-selected={resolvedCategory === cat}
              aria-controls="news-panel"
              aria-label={label}
              tabIndex={resolvedCategory === cat ? 0 : -1}
              onClick={() => setActiveCategory(cat)}
              onKeyDown={onKeyDown}
              title={label}
              className={`flex-1 px-1.5 py-1 rounded-md text-[11px] font-medium text-center transition-colors ${
                resolvedCategory === cat
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              <span aria-hidden="true">{CATEGORY_ICONS[cat] ?? '📰'}</span>
            </button>
          );
        })}
      </div>

      <p role="note" className="mb-2 text-[11px] text-muted">{t('aiNotice.newsLegend')}</p>

      <div id="news-panel" role="tabpanel" aria-labelledby={`news-tab-${resolvedCategory}`} className="flex-1 min-h-0 max-h-[300px] overflow-y-auto scrollbar-thin pe-2">
        {filteredItems.length === 0 ? (
          <p className="text-sm text-muted py-2 text-center">{t('panel.news.empty')}</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {filteredItems.map((item) => (
              <CompactNewsItem key={item.id} item={item} />
            ))}
          </ul>
        )}
      </div>
      {agoText && <TileFooter stale={isStale} refreshFailed={refreshFailed}>{t('stale.updated', { time: agoText })}</TileFooter>}
    </>
  );
}

/**
 * The AI's importance score as "NN%". A meter, so the accessible name can be
 * exactly the approved "Importance score from AI" while the value stays
 * announced (a meter's children are presentational, hence aria-valuetext).
 */
function ImportanceScore({ percent }: { percent: number }) {
  const { t } = useTranslation();
  const label = t('aiNotice.importanceScore');
  return (
    <span
      role="meter"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${percent}%`}
      title={label}
      className="text-[10px] text-muted"
    >
      {formatPercent(percent)}
    </span>
  );
}

const CompactNewsItem = memo(function CompactNewsItem({ item }: { item: NewsItem }) {
  const { t } = useTranslation();
  const colorClass = CATEGORY_COLORS[item.category] ?? CATEGORY_COLORS.local;
  const faviconUrl = sourceFaviconUrl(item.sourceName);

  return (
    <li className="py-2 first:pt-0 last:pb-0">
      <a href={safeUrl(item.url)} target="_blank" rel="noopener noreferrer" className="block group">
        {/* The feed's German headline keeps its word order in Arabic, and
            line-clamp cuts it at its end. */}
        <SourceText as="span" className="text-sm text-gray-900 dark:text-gray-100 group-hover:text-[var(--accent)] transition-colors line-clamp-2 sm:line-clamp-1">
          {item.title}
        </SourceText>
      </a>
      <div className="flex items-center gap-2 mt-0.5 text-xs text-muted">
        {faviconUrl && (
          <img src={faviconUrl} alt="" width={14} height={14} className="inline-block" loading="lazy" />
        )}
        <SourceText>{item.sourceName}</SourceText>
        <span className={`px-1.5 py-0.5 rounded text-[10px] ${colorClass}`}>
          {t(`category.${item.category}`, item.category)}
        </span>
        {item.importance != null && item.importance > 0 && (
          <ImportanceScore percent={Math.round(item.importance * 100)} />
        )}
        {item.location && (
          <span
            className="text-blue-600 dark:text-blue-400"
            role="img"
            aria-label={t('aiNotice.locationEstimated')}
            title={t('aiNotice.locationEstimated')}
          >
            📍
          </span>
        )}
        <span className="ms-auto">{formatRelativeTimeI18n(item.publishedAt, t)}</span>
      </div>
    </li>
  );
});

import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCityConfig } from '../../hooks/useCityConfig.js';
import { useCouncilMeetings } from '../../hooks/useCouncilMeetings.js';
import { useFreshness } from '../../hooks/useFreshness.js';
import { fetchFailure } from '../../lib/fetch-failure.js';
import { staleAfter } from '../../lib/freshness.js';
import { safeUrl } from '../../lib/safe-url.js';
import { StripErrorFallback } from '../ErrorFallback.js';
import { SourceText } from '../SourceText.js';
import { Skeleton } from '../layout/Skeleton.js';
import { TileFooter } from '../layout/TileFooter.js';
import type { CouncilMeeting } from '../../lib/api.js';

const FRESH_MAX_AGE = staleAfter('councilMeetings');

// ── Helpers ──────────────────────────────────────────────────────

function dayKey(isoDate: string): string {
  const d = new Date(isoDate);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDayHeader(isoDate: string, t: (key: string) => string, locale: string): string {
  const date = new Date(isoDate);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const meetingDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  if (meetingDay.getTime() === today.getTime()) return t('panel.councilMeetings.today');
  if (meetingDay.getTime() === tomorrow.getTime()) return t('panel.councilMeetings.tomorrow');

  return date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
}

function formatTime(isoDate: string, locale: string): string {
  return new Date(isoDate).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

function groupByDay(meetings: CouncilMeeting[]): Array<{ day: string; meetings: CouncilMeeting[] }> {
  const groups: Map<string, CouncilMeeting[]> = new Map();
  for (const m of meetings) {
    const key = dayKey(m.start);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(m);
  }
  return [...groups.entries()].map(([day, items]) => ({ day, meetings: items }));
}

type MeetingFilter = string;
const PARLIAMENT_KEY = 'parliament';

// ── Meeting row ─────────────────────────────────────────────────

function MeetingRow({ meeting, t, locale, cityId }: { meeting: CouncilMeeting; t: (key: string, opts?: Record<string, unknown>) => string; locale: string; cityId: string }) {
  const isBvv = meeting.source === 'bvv';
  // A city's own names for its bodies (`parliament_koeln`), else Berlin's
  const sourceBadge = isBvv
    ? t('panel.councilMeetings.bvv', { context: cityId })
    : t('panel.councilMeetings.parliament', { context: cityId });
  const badgeColor = isBvv ? 'tag-council-bvv' : 'tag-council-parliament';

  return (
    <div className="py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${badgeColor}`}>
              {sourceBadge}
            </span>
            <span className="text-xs text-muted tabular-nums">
              {formatTime(meeting.start, locale)}
            </span>
          </div>
          {/* The German committee and room keep their own direction in Arabic,
              so a clamped or truncated line is cut at its end. */}
          <SourceText as="p" className="text-sm font-medium text-gray-800 dark:text-gray-200 mt-0.5 line-clamp-2">
            {meeting.committee}
          </SourceText>
          {meeting.district && (
            <p className="text-xs text-muted"><SourceText>{meeting.district}</SourceText></p>
          )}
          {meeting.location && (
            <SourceText as="p" className="text-xs text-muted truncate">{meeting.location}</SourceText>
          )}
        </div>
        {meeting.webUrl && (
          // A 24px target around the 16px icon (WCAG 2.5.8); -mx-1 keeps the
          // icon where it was and the row's text column at its old width.
          <a
            href={safeUrl(meeting.webUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center justify-center min-w-6 min-h-6 -mx-1 text-muted hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
            aria-label={t('panel.councilMeetings.openDetails')}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
          </a>
        )}
      </div>
      {meeting.agendaItems && meeting.agendaItems.length > 0 && (
        <p className="text-xs text-muted mt-0.5">
          {t('panel.councilMeetings.agendaItems', { count: meeting.agendaItems.length })}
        </p>
      )}
    </div>
  );
}

// ── Main strip ──────────────────────────────────────────────────

export function CouncilMeetingsStrip() {
  const { id: cityId } = useCityConfig();
  const query = useCouncilMeetings(cityId);
  const { data, fetchedAt, isLoading, refetch } = query;
  const { loadFailed, refreshFailed } = fetchFailure(query);
  const { t, i18n } = useTranslation();
  const { isStale, agoText } = useFreshness(fetchedAt, FRESH_MAX_AGE);
  const [filter, setFilter] = useState<MeetingFilter>(PARLIAMENT_KEY);

  const allMeetings = useMemo(() => data ?? [], [data]);

  const districts = useMemo(() => {
    const set = new Set<string>();
    for (const m of allMeetings) {
      if (m.district) set.add(m.district);
    }
    return [...set].sort();
  }, [allMeetings]);

  const filtered = useMemo(() => {
    if (filter === PARLIAMENT_KEY) return allMeetings.filter((m) => m.source === 'parliament');
    return allMeetings.filter((m) => m.district === filter);
  }, [allMeetings, filter]);

  if (isLoading) return <Skeleton lines={3} />;
  if (loadFailed) return <StripErrorFallback domain={t('panel.councilMeetings.title')} onRetry={refetch} />;
  if (!allMeetings.length) return <p className="text-sm text-muted py-2 text-center">{t('panel.councilMeetings.empty')}</p>;

  const dayGroups = groupByDay(filtered);

  return (
    <>
      {/* Hamburg has the Bürgerschaft only: nothing to pick between */}
      {districts.length > 0 && <select
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        aria-label={t('panel.councilMeetings.filterLabel')}
        className="w-full text-sm rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 px-2 py-1.5 mb-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
      >
        <option value={PARLIAMENT_KEY}>
          {t('panel.councilMeetings.parliament', { context: cityId })}
        </option>
        {districts.map((d) => (
          <option key={d} value={d}>{d}</option>
        ))}
      </select>}

      <div className="flex-1 min-h-0 max-h-[300px] overflow-y-auto scrollbar-thin pe-2">
        {filtered.length === 0 ? (
          <p className="text-sm text-muted py-4 text-center">{t('panel.councilMeetings.empty')}</p>
        ) : (
          dayGroups.map((group) => (
            <div key={group.day}>
              <div className="sticky top-0 z-10 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm px-1 py-1.5 border-b border-gray-200 dark:border-gray-700">
                <span className="text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
                  {formatDayHeader(group.meetings[0].start, t, i18n.language)}
                </span>
                <span className="text-[10px] text-muted ms-2">{group.meetings.length}</span>
              </div>
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {group.meetings.map((meeting) => (
                  <MeetingRow key={meeting.id} meeting={meeting} t={t} locale={i18n.language} cityId={cityId} />
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {agoText && <TileFooter stale={isStale} refreshFailed={refreshFailed}>{t('stale.updated', { time: agoText })}</TileFooter>}
    </>
  );
}

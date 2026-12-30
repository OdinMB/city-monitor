import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import i18n from 'i18next';
import type { ReactNode } from 'react';
import type { ApiResponse, TransitAlert } from '@city-monitor/shared';
import { CityProvider } from '../../hooks/CityProvider.js';
import { staleAfter } from '../../lib/freshness.js';
import { TransitStrip } from './TransitStrip.js';

const ALERT: TransitAlert = {
  id: 't1',
  line: 'U2',
  lines: ['U2'],
  type: 'planned-work',
  severity: 'high',
  message: 'Sperrung: Zugverkehr unterbrochen',
  detail: 'Aufgrund von Bauarbeiten zwischen Alexanderplatz und Ruhleben gesperrt bis 06:00. Bitte nutzen Sie den Schienenersatzverkehrsbusanschluss.',
  station: 'S+U Alexanderplatz Bhf (Berlin)',
  location: { lat: 52.5219, lon: 13.4115 },
  affectedStops: [],
};

/**
 * Berlin, the city with a transit source. `fetchedAt` defaults to now; null is
 * what the API sends when it has no transit data.
 */
function createWrapper(
  alerts: TransitAlert[],
  { fetchedAt = new Date().toISOString(), cityId = 'berlin' }: { fetchedAt?: string | null; cityId?: string } = {},
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const response: ApiResponse<TransitAlert[]> = { data: alerts, fetchedAt };
  queryClient.setQueryData(['transit', cityId], response);

  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CityProvider cityId={cityId}>{children}</CityProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function rowToggle(message: string): HTMLElement {
  const text = screen.getByText(message);
  const button = text.closest('button');
  if (!button) throw new Error(`no row button for "${message}"`);
  return button;
}

describe('TransitStrip disruption rows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  });

  afterEach(async () => {
    // Unmount first so the language reset does not re-render outside act().
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('is compact by default: one clamped line, no detail text', () => {
    render(<TransitStrip />, { wrapper: createWrapper([ALERT]) });

    const toggle = rowToggle(ALERT.message);
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.hasAttribute('aria-controls')).toBe(false);
    expect(screen.getByText(ALERT.message).className).toContain('line-clamp-1');
    expect(screen.queryByText(ALERT.detail)).toBeNull();
    expect(screen.queryByText(ALERT.station, { exact: false })).toBeNull();
  });

  it('expands a row in place to the full text and station, and collapses it again', () => {
    render(<TransitStrip />, { wrapper: createWrapper([ALERT]) });

    const toggle = rowToggle(ALERT.message);
    toggle.focus();
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const message = screen.getByText(ALERT.message);
    expect(message.className).not.toContain('line-clamp');
    expect(message.className).toContain('wrap-anywhere');

    const regionId = toggle.getAttribute('aria-controls');
    expect(regionId).toBeTruthy();
    const region = document.getElementById(regionId!);
    expect(region).not.toBeNull();
    expect(region!.textContent).toContain(ALERT.detail);
    expect(region!.textContent).toContain(`Reported at: ${ALERT.station}`);
    expect(region!.className).toContain('wrap-anywhere');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(ALERT.detail)).toBeNull();
    expect(screen.getByText(ALERT.message).className).toContain('line-clamp-1');
  });

  it('expands rows independently', () => {
    const second: TransitAlert = { ...ALERT, id: 't2', line: 'S1', lines: ['S1'], message: 'Verspätungen', detail: 'Wegen einer Signalstörung kommt es zu Verspätungen von ca. 10 Minuten.' };
    render(<TransitStrip />, { wrapper: createWrapper([ALERT, second]) });

    fireEvent.click(rowToggle(second.message));

    expect(rowToggle(second.message).getAttribute('aria-expanded')).toBe('true');
    expect(rowToggle(ALERT.message).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText(second.detail)).toBeTruthy();
    expect(screen.queryByText(ALERT.detail)).toBeNull();
  });

  it('does not repeat the remark text when it equals the summary', () => {
    const plain: TransitAlert = { ...ALERT, detail: ALERT.message };
    render(<TransitStrip />, { wrapper: createWrapper([plain]) });

    fireEvent.click(rowToggle(plain.message));

    expect(screen.getAllByText(plain.message)).toHaveLength(1);
    expect(screen.getByText(plain.station, { exact: false })).toBeTruthy();
  });

  it.each([
    // The line tags' colours, each at 4.5:1 for the badge's 12px bold text,
    // are pinned in colour-roles.test.ts.
    ['U2', 'tag-line-u'],
    ['S1', 'tag-line-s'],
    ['M10', 'tag-line-tram'],
    ['RE1', 'tag-line-other'],
    ['100', 'tag-line-other'],
  ])('gives the %s line badge its mode tag', (line, tag) => {
    render(<TransitStrip />, { wrapper: createWrapper([{ ...ALERT, line, lines: [line] }]) });
    const badge = screen.getByText(line);
    expect(badge.classList.contains(tag), `${line}: ${badge.className}`).toBe(true);
    // The tag sets both colours; a palette class next to it would fight it.
    expect(badge.className).not.toMatch(/(^|\s)(bg|text)-(white|black|[a-z]+-\d{2,3})(\s|$)/);
  });

  it.each(['de', 'en', 'tr', 'ar'])('has a translated station label (%s)', async (lang) => {
    const label = i18n.getResource(lang, 'translation', 'panel.transit.station');
    expect(typeof label).toBe('string');
    expect((label as string).length).toBeGreaterThan(0);

    await i18n.changeLanguage(lang);
    render(<TransitStrip />, { wrapper: createWrapper([ALERT]) });
    fireEvent.click(rowToggle(ALERT.message));
    expect(screen.getByText(`${label as string}:`)).toBeTruthy();
  });

  it('keeps the operator\'s German text in its own direction in Arabic', async () => {
    await i18n.changeLanguage('ar');
    render(<TransitStrip />, { wrapper: createWrapper([ALERT]) });
    // The clamped summary runs in its own direction, so it is cut at its end.
    // It is only as wide as its text and the chevron takes the free space, so
    // left-to-right text in a right-to-left row stays next to its line badges.
    const message = screen.getByText(ALERT.message);
    expect(message.getAttribute('dir')).toBe('auto');
    expect(message.classList.contains('flex-1')).toBe(false);
    expect(message.nextElementSibling!.classList.contains('ms-auto')).toBe(true);

    fireEvent.click(rowToggle(ALERT.message));
    expect(screen.getByText(ALERT.detail).tagName).toBe('BDI');
  });
});

describe('TransitStrip "+N more"', () => {
  /** Fourteen alerts of the same rank, so the server's order is the tile's. */
  const MANY: TransitAlert[] = Array.from({ length: 14 }, (_, i) => ({ ...ALERT, id: `m${i}`, message: `Meldung ${i}` }));
  const rows = (container: HTMLElement) => container.querySelectorAll('button[aria-expanded]');
  const moreButton = (n: number) => screen.getByRole('button', { name: `+${n} more` });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  });

  afterEach(() => {
    cleanup();
  });

  it('expands the tile from the collapsed list', () => {
    const onExpand = vi.fn();
    const { container } = render(<TransitStrip onExpand={onExpand} />, { wrapper: createWrapper(MANY) });

    expect(rows(container)).toHaveLength(6);
    fireEvent.click(moreButton(8));
    expect(onExpand).toHaveBeenCalledOnce();
  });

  it('shows the rest of the list in the expanded tile, moving focus to the first row it adds', () => {
    const onExpand = vi.fn();
    const { container } = render(<TransitStrip expanded onExpand={onExpand} />, { wrapper: createWrapper(MANY) });

    expect(rows(container)).toHaveLength(12);
    fireEvent.click(moreButton(2));

    expect(rows(container)).toHaveLength(14);
    expect(screen.queryByRole('button', { name: /more/ })).toBeNull();
    expect(document.activeElement).toBe(rowToggle('Meldung 12'));
    expect(onExpand).not.toHaveBeenCalled();
  });

  it('goes back to the capped list once the tile is collapsed', () => {
    const wrapper = createWrapper(MANY);
    const { container, rerender } = render(<TransitStrip expanded />, { wrapper });
    fireEvent.click(moreButton(2));

    rerender(<TransitStrip expanded={false} />);
    expect(rows(container)).toHaveLength(6);
    rerender(<TransitStrip expanded />);
    expect(rows(container)).toHaveLength(12);
  });
});

describe('TransitStrip all-clear and freshness', () => {
  const MIN = 60_000;
  const NOW = new Date('2026-10-27T06:20:00Z'); // 07:20 in Berlin (CET)
  const FRESH = '2026-10-27T06:12:00Z'; // 07:12 in Berlin, 8 min ago
  const STALE = '2026-10-27T04:12:00Z'; // 05:12 in Berlin, 2 h ago
  const minutesAgo = (m: number) => new Date(NOW.getTime() - m * MIN).toISOString();

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await i18n.changeLanguage('en');
  });

  it('says all clear, with the time of the check on the city clock, when fresh data has no disruptions', () => {
    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: FRESH }) });

    expect(screen.getByText('All clear — no disruptions')).toBeTruthy();
    expect(screen.getByText('Checked 07:12')).toBeTruthy();
    expect(screen.queryByText(/may be outdated/)).toBeNull();
  });

  it('credits hvv / Hochbahn with a link to hvv.de and "ohne Gewähr" on Hamburg, and nothing on Berlin', () => {
    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: FRESH, cityId: 'hamburg' }) });
    const credit = screen.getByRole('link', { name: 'Source: hvv / Hamburger Hochbahn AG (hvv.de)' });
    expect(credit.getAttribute('href')).toBe('https://www.hvv.de/');
    expect(screen.getByText(/All information without guarantee \(ohne Gewähr\)/)).toBeTruthy();
    cleanup();

    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: FRESH }) });
    expect(screen.queryByRole('link')).toBeNull();
    expect(document.body.textContent).not.toContain('Gewähr');
  });

  it('keeps "ohne Gewähr" and hvv.de in every language', () => {
    for (const lang of ['de', 'en', 'tr', 'ar']) {
      expect(i18n.getResource(lang, 'translation', 'panel.transit.noGuarantee'), lang).toContain('ohne Gewähr');
      expect(i18n.getResource(lang, 'translation', 'panel.transit.hvvSource'), lang).toContain('hvv.de');
      expect(i18n.getResource(lang, 'translation', 'panel.transit.hvvSource'), lang).toContain('Hamburger Hochbahn');
    }
  });

  it('draws Hamburg lines in hvv colours and Berlin lines with the generic tags', () => {
    const u3: TransitAlert = { ...ALERT, id: 'hh', line: 'U3', lines: ['U3'], station: '', location: null };
    render(<TransitStrip />, { wrapper: createWrapper([u3], { fetchedAt: FRESH, cityId: 'hamburg' }) });
    const badge = screen.getByText('U3');
    expect(badge.style.backgroundColor).toBe('rgb(255, 221, 0)');
    expect(badge.className).not.toContain('tag-line-u');
    cleanup();

    render(<TransitStrip />, { wrapper: createWrapper([{ ...u3, id: 'be' }], { fetchedAt: FRESH }) });
    expect(screen.getByText('U3').className).toContain('tag-line-u');
    expect(screen.getByText('U3').style.backgroundColor).toBe('');
  });

  it('orders by severity, then disruptions before planned work, then rail and ferries before buses', () => {
    const make = (id: string, lines: string[], type: TransitAlert['type'], severity: TransitAlert['severity']): TransitAlert =>
      ({ ...ALERT, id, lines, line: lines.join(', '), type, severity, message: `msg-${id}`, detail: '' });
    const alerts = [
      make('bus-planned', ['3'], 'planned-work', 'medium'),
      make('bus-disruption', ['5'], 'disruption', 'medium'),
      make('ferry-planned', ['62'], 'planned-work', 'medium'),
      make('rail-planned', ['U3'], 'planned-work', 'medium'),
      make('rail-disruption', ['S1'], 'disruption', 'medium'),
      make('low-rail', ['U1'], 'disruption', 'low'),
      make('high-bus', ['6'], 'cancellation', 'high'),
    ];
    render(<TransitStrip expanded />, { wrapper: createWrapper(alerts, { fetchedAt: FRESH, cityId: 'hamburg' }) });
    const order = screen.getAllByText(/^msg-/).map((el) => el.textContent);
    expect(order).toEqual([
      'msg-high-bus', 'msg-rail-disruption', 'msg-bus-disruption',
      // ferry and rail rank alike, so the server's order stands between them
      'msg-ferry-planned', 'msg-rail-planned', 'msg-bus-planned', 'msg-low-rail',
    ]);
    cleanup();

    // In Berlin a two-digit number is a bus, not a ferry
    render(<TransitStrip expanded />, { wrapper: createWrapper(alerts, { fetchedAt: FRESH }) });
    expect(screen.getAllByText(/^msg-/).map((el) => el.textContent).slice(3, 6)).toEqual([
      'msg-rail-planned', 'msg-bus-planned', 'msg-ferry-planned',
    ]);
  });

  it('says there is no transit data, not all clear, before any data has arrived', () => {
    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: null }) });

    expect(screen.getByText('No transit data available')).toBeTruthy();
    expect(screen.queryByText(/All clear/)).toBeNull();
    expect(screen.queryByText(/Checked/)).toBeNull();
  });

  it('never says all clear on stale data: an empty list shows the outdated note instead', () => {
    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: STALE }) });

    expect(screen.getByText('Data may be outdated (last checked 05:12)')).toBeTruthy();
    expect(screen.queryByText(/All clear/)).toBeNull();
    expect(screen.queryByText('No transit data available')).toBeNull();
  });

  it('shows stale disruptions with the outdated note above them', () => {
    render(<TransitStrip />, { wrapper: createWrapper([ALERT], { fetchedAt: STALE }) });

    const note = screen.getByText('Data may be outdated (last checked 05:12)');
    const row = rowToggle(ALERT.message);
    expect(note.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/All clear/)).toBeNull();
  });

  it('shows fresh disruptions without a note', () => {
    render(<TransitStrip />, { wrapper: createWrapper([ALERT], { fetchedAt: FRESH }) });

    expect(rowToggle(ALERT.message)).toBeTruthy();
    expect(screen.queryByText(/may be outdated/)).toBeNull();
    expect(screen.queryByText(/All clear/)).toBeNull();
  });

  it('turns all clear into the outdated note once the data is older than the transit threshold', () => {
    const limit = staleAfter('transit') / MIN;

    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: minutesAgo(limit) }) });
    expect(screen.getByText('All clear — no disruptions')).toBeTruthy();
    cleanup();

    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: minutesAgo(limit + 1) }) });
    expect(screen.queryByText(/All clear/)).toBeNull();
    expect(screen.getByText(/^Data may be outdated \(last checked \d\d:\d\d\)$/)).toBeTruthy();
  });

  it('dates the last check when it was not today', () => {
    const twoDaysAgo = '2026-10-25T04:12:00Z';
    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: twoDaysAgo }) });

    const when = new Date(twoDaysAgo).toLocaleString('en', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin',
    });
    expect(screen.getByText(`Data may be outdated (last checked ${when})`)).toBeTruthy();
  });

  it.each(['de', 'en', 'tr', 'ar'])('has each state translated (%s)', async (lang) => {
    for (const key of ['allClear', 'checkedAt', 'noData', 'mayBeOutdated']) {
      const value = i18n.getResource(lang, 'translation', `panel.transit.${key}`);
      expect(typeof value, `${lang}: panel.transit.${key}`).toBe('string');
      expect((value as string).length).toBeGreaterThan(0);
      if (key === 'checkedAt' || key === 'mayBeOutdated') expect(value).toContain('{{time}}');
    }

    await i18n.changeLanguage(lang);
    const time = new Date(FRESH).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin' });
    const staleTime = new Date(STALE).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin' });

    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: FRESH }) });
    expect(screen.getByText(i18n.t('panel.transit.allClear'))).toBeTruthy();
    expect(screen.getByText(i18n.t('panel.transit.checkedAt', { time }))).toBeTruthy();
    cleanup();

    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: null }) });
    expect(screen.getByText(i18n.t('panel.transit.noData'))).toBeTruthy();
    cleanup();

    render(<TransitStrip />, { wrapper: createWrapper([], { fetchedAt: STALE }) });
    expect(screen.getByText(i18n.t('panel.transit.mayBeOutdated', { time: staleTime }))).toBeTruthy();
    expect(document.body.textContent).not.toContain('panel.transit');
  });
});

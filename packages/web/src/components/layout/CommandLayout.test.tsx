import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import i18n from 'i18next';
import type { CityFeature, NinaWarning, WeatherAlert, WeatherData, WebCityConfig } from '@city-monitor/shared';
import { CityProvider } from '../../hooks/CityProvider.js';
import { CityContext } from '../../hooks/CityContext.js';
import { berlin } from '../../config/cities/berlin.js';
import { hamburg } from '../../config/cities/hamburg.js';
import { muenchen } from '../../config/cities/muenchen.js';
import { CommandLayout } from './CommandLayout.js';
import { EventsTile, LiftOutagesTile } from './DashboardTile.js';

// Only where the warnings sit matters here, not the map itself.
vi.mock('../map/CityMap.js', () => ({ CityMap: () => <div /> }));

const severe: NinaWarning = {
  id: 'mow.DE-BE-TEST-2',
  version: 1,
  startDate: '2026-10-26T09:00:00Z',
  severity: 'severe',
  type: 'Alert',
  source: 'mowas',
  headline: '[Synthetisch] Probewarnung Sturm: Aufenthalt im Freien meiden',
  instruction: 'Meiden Sie den Aufenthalt im Freien.',
};

const minor: NinaWarning = { ...severe, id: 'mow.DE-BE-TEST-1', severity: 'minor', headline: '[Synthetisch] Probewarnung' };

/** A second severe warning with a long text, as real ones often have. */
const longSevere: NinaWarning = {
  ...severe,
  id: 'mow.DE-BE-TEST-3',
  severity: 'extreme',
  headline: '[Synthetisch] Großbrand in einer Lagerhalle: starke Rauchentwicklung in mehreren Bezirken',
  instruction: 'Halten Sie Fenster und Türen geschlossen. Schalten Sie Lüftungs- und Klimaanlagen ab. '.repeat(4).trim(),
  description: 'Synthetische Warnung für die lokale Entwicklung. Es besteht keine Gefahr. '.repeat(12).trim(),
};

/** A severe DWD weather warning, which joins the civil-protection ones above the map. */
const storm: WeatherAlert = {
  headline: '[Synthetisch] Amtliche UNWETTERWARNUNG vor ORKANBÖEN',
  severity: 'severe',
  description: 'Synthetische Wetterwarnung für die lokale Entwicklung.',
  validUntil: '',
};

function createWrapper(warnings: NinaWarning[], alerts?: WeatherAlert[]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(['nina', 'berlin'], { data: warnings, fetchedAt: new Date().toISOString() });
  if (alerts) {
    const weather: WeatherData = {
      current: { temp: 12.5, feelsLike: 10.2, humidity: 65, precipitation: 0, weatherCode: 3, windSpeed: 15.3, windDirection: 240 },
      hourly: [],
      daily: [],
      alerts,
    };
    queryClient.setQueryData(['weather', 'berlin'], { data: weather, fetchedAt: new Date().toISOString() });
  }
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CityProvider cityId="berlin">{children}</CityProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** useIsDesktop() asks for (min-width: 640px); every other query stays false. */
function setViewport(width: 'phone' | 'tablet') {
  window.matchMedia = ((query: string) => ({
    matches: width === 'tablet' && query === '(min-width: 640px)',
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

// The whole layout renders every tile, which can pass 5s while the full suite
// runs in parallel.
describe('CommandLayout warnings', { timeout: 30_000 }, () => {
  const originalMatchMedia = window.matchMedia;
  let fetchSpy: { mockRestore: () => void };

  beforeEach(() => {
    localStorage.clear();
    // Every other tile stays loading; the warnings come from the cache.
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}));
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    fetchSpy.mockRestore();
  });

  it.each(['phone', 'tablet'] as const)('puts the warnings above the map on a %s, once', (width) => {
    setViewport(width);
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([severe, minor]) });

    const cards = container.querySelectorAll('.warning-card');
    expect(cards).toHaveLength(2);
    // The layer drawer's handle sits on the map.
    const onMap = screen.getByRole('button', { name: 'Toggle layers panel' });
    for (const card of cards) expect(follows(card, onMap)).toBe(true);
  });

  it.each(['phone', 'tablet'] as const)('puts a severe weather warning above the map with them on a %s, once', (width) => {
    setViewport(width);
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([severe], [storm]) });

    const cards = [...container.querySelectorAll('.warning-card')];
    expect(cards.map((card) => card.textContent?.includes(storm.headline))).toEqual([false, true]);
    const onMap = screen.getByRole('button', { name: 'Toggle layers panel' });
    for (const card of cards) expect(follows(card, onMap)).toBe(true);
  });

  it('lets long and several warnings scroll in their own area from tablet width up, leaving the map the rest', () => {
    // jsdom does no layout, so this checks the classes the hero relies on.
    setViewport('tablet');
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([longSevere, severe]) });

    const slot = container.querySelector<HTMLElement>('.hero-warnings')!;
    expect(slot.querySelectorAll('.warning-card')).toHaveLength(2);
    expect(screen.getByText(longSevere.description!)).toBeTruthy();
    const classes = slot.className.split(/\s+/);
    // A ceiling (55% of the hero with the ticker clearance), and scrolling beyond it.
    expect(classes).toEqual(expect.arrayContaining(['max-h-[calc(55%_-_3rem)]', 'overflow-y-auto', 'shrink-0']));
    // The ticker clearance is a margin, outside the scrolling area.
    expect(classes).toContain('mt-12');
    expect(classes.some((c) => /^p[ty]-/.test(c))).toBe(false);
    // The map takes what is left.
    const map = slot.nextElementSibling!;
    expect(map.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-1', 'min-h-0']));
  });

  it('moves the warnings with the map when the page scrolls', async () => {
    // useScrollParallax runs from 1024px (jsdom's window is 1024 wide).
    setViewport('tablet');
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([severe]) });
    const slot = container.querySelector<HTMLElement>('.hero-warnings')!;
    const column = slot.parentElement!;
    expect(column.contains(screen.getByRole('button', { name: 'Toggle layers panel' }))).toBe(true);

    const scrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 100 });
    try {
      window.dispatchEvent(new Event('scroll'));
      await waitFor(() => expect(column.style.transform).toBe('translateY(30px)'));
    } finally {
      if (scrollY) Object.defineProperty(window, 'scrollY', scrollY);
      else delete (window as { scrollY?: number }).scrollY;
    }
  });

  it('keeps the space above the tiles from tablet width up, warnings or not', () => {
    setViewport('tablet');
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([]) });
    expect(container.querySelector('.h-hero')!.nextElementSibling!.classList.contains('pt-4')).toBe(true);
  });

  it('drops the layer drawer panel’s ticker clearance while warnings are shown', () => {
    // jsdom applies no stylesheet: check the panel's hook and the rule on it.
    setViewport('tablet');
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([severe]) });
    const panel = container.querySelector('.layer-drawer-panel')!;
    expect(container.querySelector('.hero-warnings')!.nextElementSibling!.contains(panel)).toBe(true);

    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../globals.css'), 'utf8');
    expect(css).toMatch(/\.hero-warnings:not\(:empty\) \+ \* \.layer-drawer-panel \{\s*padding-top: 0\.75rem;\s*\}/);
  });

  it('puts the setup menu on the map’s corner from sm to lg, after the city switcher, and moves both up with warnings', () => {
    // jsdom applies no stylesheet: check the classes and the rule on them.
    setViewport('tablet');
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([severe]) });
    const corner = container.querySelector<HTMLElement>('.hero-corner')!;
    expect(corner.className.split(/\s+/)).toEqual(expect.arrayContaining(['hidden', 'sm:flex', 'lg:hidden', 'top-12', 'start-3']));
    expect(container.querySelector('.hero-warnings')!.nextElementSibling!.contains(corner)).toBe(true);
    const icon = within(corner).getByRole('button', { name: /^Customize tiles and map/ });
    expect(icon.id).toBe('setup-menu-map');
    expect(follows(within(corner).getByRole('navigation'), icon)).toBe(true);
    // Four cities: the switcher keeps the icon clear of the layer drawer's edge strip
    expect(icon.classList.contains('ms-7')).toBe(false);

    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../globals.css'), 'utf8');
    expect(css).toMatch(/\.hero-warnings:not\(:empty\) \+ \* \.hero-corner \{\s*top: 0\.75rem;\s*\}/);
  });

  it('keeps the phone warnings above the news ticker', () => {
    setViewport('phone');
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([severe]) });

    const card = container.querySelector('.warning-card')!;
    const hero = container.querySelector('.h-hero')!;
    expect(follows(card, hero)).toBe(true);
  });

  it.each(['phone', 'tablet'] as const)('adds nothing on a %s when there are no warnings', (width) => {
    setViewport(width);
    const { container } = render(<CommandLayout />, { wrapper: createWrapper([]) });

    expect(container.querySelector('.warning-card')).toBeNull();
    // The slot the warnings would fill is empty, so `empty:hidden` takes it out.
    const onMap = screen.getByRole('button', { name: 'Toggle layers panel' });
    const slots = [...container.querySelectorAll('.empty\\:hidden')].filter((el) => follows(el, onMap));
    expect(slots.length).toBeGreaterThan(0);
    for (const slot of slots) expect(slot.childNodes).toHaveLength(0);
  });
});

/** Each tile that needs a feature, by its title's translation key. */
const FEATURE_TILES: ReadonlyArray<[CityFeature, string]> = [
  ['news', 'panel.news.briefing'],
  ['news', 'panel.news.title'],
  ['transit', 'panel.transit.title'],
  ['pollen', 'panel.pollen.title'],
  ['wastewater', 'panel.wastewater.title'],
  ['electricity', 'panel.electricity.title'],
  ['soilMoisture', 'panel.soilMoisture.title'],
  ['feuerwehr', 'panel.feuerwehr.title'],
  ['bathing', 'panel.bathing.title'],
  ['events', 'panel.events.title'],
  ['appointments', 'panel.appointments.title'],
  ['laborMarket', 'panel.laborMarket.title'],
  ['population', 'panel.population.title'],
  ['crisis', 'panel.crisis.title'],
  ['budget', 'panel.budget.title'],
  ['councilMeetings', 'panel.councilMeetings.title'],
  ['political', 'sidebar.layers.political'],
  ['waterLevels', 'panel.waterLevels.title'],
  ['floodStatus', 'panel.floodStatus.title'],
];

describe('CommandLayout tiles', { timeout: 30_000 }, () => {
  let fetchSpy: { mockRestore: () => void };

  beforeEach(() => {
    localStorage.clear();
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}));
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  function tileTitles(city: WebCityConfig): string[] {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <CityContext.Provider value={city}>
            <CommandLayout />
          </CityContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent ?? '');
  }

  const cities: ReadonlyArray<[string, WebCityConfig]> = [
    ['Berlin', berlin],
    ['Hamburg', hamburg],
    ['München', muenchen],
    ['a city with no features', { ...hamburg, features: [] }],
  ];

  it.each(cities)('shows a tile for each feature %s has, and none for the others', (_name, city) => {
    const titles = tileTitles(city);
    for (const [feature, key] of FEATURE_TILES) {
      // A city's own title where it has one (`title_hamburg`)
      const shown = titles.some((title) => title.startsWith(i18n.t(key, { context: city.id })));
      expect(shown, `${feature}: ${key}`).toBe(city.features.includes(feature));
    }
    // Every city has weather and air quality.
    expect(titles).toEqual(expect.arrayContaining([i18n.t('panel.weather.title'), i18n.t('panel.airQuality.title')]));
  });
});

describe('LiftOutagesTile', () => {
  function renderTile(city: WebCityConfig, data: unknown) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    queryClient.setQueryData(['lift-outages', city.id], { data, fetchedAt: data ? new Date().toISOString() : null });
    return render(
      <QueryClientProvider client={queryClient}>
        <CityContext.Provider value={city}>
          <LiftOutagesTile />
        </CityContext.Provider>
      </QueryClientProvider>,
    );
  }
  const title = () => screen.queryByRole('heading', { level: 3, name: i18n.t('panel.liftOutages.title') });
  const dbOutage = { id: 'db-1', kind: 'lift', station: 'Berlin Hbf', unit: '', lat: null, lon: null, info: null, operator: 'db' };

  it('stays hidden in a city with DB stations only while the server has no data (no DB key)', () => {
    renderTile(berlin, null);
    expect(title()).toBeNull();
  });

  it('shows once DB stations have data', () => {
    renderTile(berlin, { outages: [dbOutage], updated: null });
    expect(title()).not.toBeNull();
    expect(screen.getByText('Berlin Hbf')).toBeTruthy();
  });

  it('keeps Köln\'s KVB tile, which says when there is no data', () => {
    renderTile({ ...hamburg, id: 'koeln', features: ['liftOutages', 'stationLifts'] }, null);
    expect(title()).not.toBeNull();
    expect(screen.getByText(i18n.t('panel.liftOutages.empty'))).toBeTruthy();
  });
});

describe('EventsTile', () => {
  function renderTile(city: WebCityConfig, data: unknown[]) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    queryClient.setQueryData(['events', city.id], { data, fetchedAt: data.length ? new Date().toISOString() : null });
    return render(
      <QueryClientProvider client={queryClient}>
        <CityContext.Provider value={city}>
          <EventsTile />
        </CityContext.Provider>
      </QueryClientProvider>,
    );
  }
  const title = () => screen.queryByRole('heading', { level: 3, name: i18n.t('panel.events.title') });
  const hhtEvent = { id: 'hht-1', title: 'Wochenmarkt am Platzhalterplatz', date: '2099-01-01T08:00:00', category: 'market', url: '', source: 'hht' };

  it("leaves Hamburg's public page as it was while HHT's events are hidden", () => {
    renderTile(hamburg, []);
    expect(title()).toBeNull();
  });

  it('shows Hamburg the tile once the API returns HHT events (a preview, or once public)', () => {
    renderTile(hamburg, [hhtEvent]);
    expect(title()).not.toBeNull();
    expect(screen.getByText('Wochenmarkt am Platzhalterplatz')).toBeTruthy();
  });

  it('keeps the tile of a city with public events, which says when there are none', () => {
    renderTile(berlin, []);
    expect(title()).not.toBeNull();
  });
});

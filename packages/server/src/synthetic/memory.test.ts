import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { HistoryPoint } from '@city-monitor/shared';
import { hamburg } from '../config/cities/hamburg.js';
import { createCache } from '../lib/cache.js';
import { CK } from '../lib/cache-keys.js';
import { generateSyntheticAirQuality, generateSyntheticCityData, generateSyntheticData, seedFromModel } from './generate.js';
import { cacheSyntheticData, MEMORY_TTL_SECONDS } from './memory.js';

const NOW = new Date('2026-06-15T10:00:00Z');
const DAY = 86_400_000;

afterEach(() => {
  vi.useRealTimers();
});

function filled(seed = 1) {
  const data = generateSyntheticData({ now: NOW, seed });
  const cache = createCache();
  cacheSyntheticData(cache, data, NOW);
  return { data, cache };
}

describe('cacheSyntheticData', () => {
  it('caches each data set under the key cache warming reads it into', () => {
    const { data, cache } = filled();

    expect(cache.get(CK.weather('berlin'))).toEqual(data.weather);
    expect(cache.get(CK.transitAlerts('berlin'))).toEqual(data.transit);
    expect(cache.get(CK.ninaWarnings('berlin'))).toEqual(data.nina);
    expect(cache.get(CK.budget('berlin'))).toEqual(data.budget);
    expect(cache.get(CK.feuerwehr('berlin'))).toEqual(data.feuerwehr);
    expect(cache.get(CK.crimeAtlas('berlin'))).toEqual(data.crimeAtlas);
    expect(cache.get(CK.political('berlin', 'bezirke'))).toEqual(data.political.bezirke);
    expect(cache.get(CK.politicalVotes('berlin'))).toEqual(data.politicalVotes);
    expect(cache.get(CK.populationGeojson('berlin'))).toEqual(data.population.geojson);
    expect(cache.get(CK.populationSummary('berlin'))).toEqual(data.population.summary);
    expect(cache.get(CK.electionResults('berlin'))).toEqual(data.electionResults.results);
    expect(cache.get(CK.electionGeojson('berlin'))).toEqual(data.electionResults.geojson);
    expect(cache.get(CK.evChargingRegister('berlin'))).toEqual(data.evCharging);
    // As the reads assemble them: the stored fields plus the row's time
    expect(cache.get(CK.waterLevels('berlin'))).toEqual({ stations: data.waterLevels.stations, fetchedAt: NOW.toISOString() });
    expect(cache.get(CK.appointments('berlin'))).toEqual({
      services: data.appointments.services, bookingUrl: data.appointments.bookingUrl, fetchedAt: NOW.toISOString(),
    });
  });

  it('caches the current air quality, which production keeps in the cache only', () => {
    const { cache } = filled(7);
    expect(cache.get(CK.airQuality('berlin'))).toEqual(generateSyntheticAirQuality({ now: NOW, seed: 7 }));
  });

  it('serves news, the briefing, events and police reports as the database reads return them', () => {
    const { data, cache } = filled(3);

    const digest = cache.get<{ items: Array<{ id: string }> }>(CK.newsDigest('berlin'));
    const relevant = new Set(data.news.filter((item) => item.assessment?.relevant_to_city === true).map((item) => item.id));
    expect(digest?.items.length).toBeGreaterThan(0);
    expect(digest?.items.every((item) => relevant.has(item.id))).toBe(true);

    const summary = cache.get<{ model: string; briefings: Record<string, string>; headlineCount: number }>(CK.newsSummary('berlin'));
    expect(seedFromModel(summary?.model)).toBe(3);
    expect(summary?.briefings).toEqual(data.summary.briefings);
    expect(summary?.headlineCount).toBe(0);

    const events = cache.get<Array<{ date: string }>>(CK.eventsUpcoming('berlin'))!;
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => new Date(event.date) >= NOW)).toBe(true);
    const eventTimes = events.map((event) => new Date(event.date).getTime());
    expect(eventTimes).toEqual([...eventTimes].sort((a, b) => a - b));

    const safety = cache.get<Array<{ publishedAt: string }>>(CK.safetyRecent('berlin'))!;
    expect(safety).toHaveLength(data.safety.length);
    const safetyTimes = safety.map((report) => new Date(report.publishedAt).getTime());
    expect(safetyTimes).toEqual([...safetyTimes].sort((a, b) => b - a));
  });

  it('fills the history ranges the web app asks for, ending with the current reading', () => {
    const { data, cache } = filled();

    const weather = cache.get<HistoryPoint[]>(CK.weatherHistory('berlin', 7))!;
    expect(weather.length).toBeGreaterThan(24);
    expect(weather.at(-1)).toEqual({ timestamp: NOW.toISOString(), value: data.weather.current.temp });
    expect(weather.every((p) => new Date(p.timestamp).getTime() >= NOW.getTime() - 7 * DAY)).toBe(true);

    const water = cache.get<HistoryPoint[]>(CK.waterLevelHistory('berlin', 7))!;
    expect(water.length).toBeGreaterThan(24);
    expect(water.at(-1)?.timestamp).toBe(NOW.toISOString());

    const labor = cache.get<HistoryPoint[]>(CK.laborMarketHistory('berlin', 365))!;
    expect(labor.length).toBeGreaterThanOrEqual(12);
    expect(labor.at(-1)).toEqual({ timestamp: NOW.toISOString(), value: data.laborMarket.unemploymentRate });
  });

  it('keeps every entry with the time it was generated until the process stops', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { cache } = filled();

    // Cache warming keeps transit for 18 minutes; with no database behind it the entry must stay
    vi.setSystemTime(new Date(NOW.getTime() + 2 * DAY));
    expect(cache.getWithMeta(CK.transitAlerts('berlin'))?.fetchedAt).toBe(NOW.toISOString());
    expect(cache.get(CK.weatherHistory('berlin', 7))).not.toBeNull();
    expect(MEMORY_TTL_SECONDS).toBeGreaterThanOrEqual(7 * 86_400);
  });

  it('caches only the data sets the city has', () => {
    const data = generateSyntheticCityData({ now: NOW, seed: 1, city: hamburg });
    const cache = createCache();
    cacheSyntheticData(cache, data, NOW);

    expect(cache.get(CK.weather('hamburg'))).toEqual(data.weather);
    expect(cache.get(CK.parking('hamburg'))).toEqual(data.parking);
    expect(cache.get(CK.feuerwehr('hamburg'))).toBeNull();
    expect(cache.get(CK.feuerwehr('berlin'))).toBeNull();
  });
});

describe('the API on the in-memory data set', () => {
  let server: Server;
  let baseUrl: string;
  let data: ReturnType<typeof generateSyntheticData>;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('ACTIVE_CITIES', 'berlin');
    const { createApp } = await import('../app.js');
    const { app, cache, db } = await createApp({ synthetic: true });
    expect(db).toBeNull();
    const now = new Date();
    data = generateSyntheticData({ now, seed: 1 });
    cacheSyntheticData(cache, data, now);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    vi.unstubAllEnvs();
  });

  it('serves the synthetic data from the bootstrap and the tile endpoints', async () => {
    const bootstrap = await (await fetch(`${baseUrl}/api/berlin/bootstrap`)).json();
    expect(bootstrap.weather.data.current.temp).toBe(data.weather.current.temp);
    expect(bootstrap.transit.data).toHaveLength(data.transit.length);

    const weather = await (await fetch(`${baseUrl}/api/berlin/weather`)).json();
    expect(weather.data).toEqual(data.weather);

    const transit = await (await fetch(`${baseUrl}/api/berlin/transit`)).json();
    expect(transit.data).toEqual(data.transit);

    const history = await (await fetch(`${baseUrl}/api/berlin/weather/history?range=7d`)).json();
    expect(history.data.length).toBeGreaterThan(24);
  });
});

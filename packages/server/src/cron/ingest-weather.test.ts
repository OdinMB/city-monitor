import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CityConfig, WeatherAlert } from '@city-monitor/shared';
import type { Db } from '../db/index.js';
import { createCache } from '../lib/cache.js';
import { createWeatherIngestion, parseDwdUv, type WeatherData } from './ingest-weather.js';
import * as configModule from '../config/index.js';

const mockLoadWeather = vi.fn();
const mockSaveWeather = vi.fn();
vi.mock('../db/reads.js', () => ({ loadWeather: (...args: unknown[]) => mockLoadWeather(...args) }));
vi.mock('../db/writes.js', () => ({ saveWeather: (...args: unknown[]) => mockSaveWeather(...args) }));

const mockCurrentResponse = {
  weather: {
    timestamp: '2026-05-01T12:00:00+00:00',
    temperature: 18.5,
    relative_humidity: 55,
    wind_speed_10: 12.3,
    wind_direction_10: 240,
    precipitation_60: 0.2,
    icon: 'partly-cloudy-day',
    condition: 'dry',
  },
  sources: [],
};

const mockForecastResponse = {
  weather: Array.from({ length: 168 }, (_, i) => ({
    timestamp: new Date(Date.UTC(2026, 4, 1, i)).toISOString(),
    temperature: 15 + (i % 12),
    precipitation: 0,
    precipitation_probability: i < 3 ? null : 20,
    icon: 'clear-day',
  })),
};

// Shape of DWD's uvi.json (opendata.dwd.de/climate_environment/health/alerts/uvi.json):
// one daily-maximum forecast per city for today, tomorrow and the day after.
const dwdUviFixture = {
  sender: 'Deutscher Wetterdienst - Medizin-Meteorologie',
  name: 'UV-Index',
  forecast_day: '2026-05-01',
  last_update: '2026-05-01T09:30',
  next_update: '2026-05-02T09:30',
  content: [
    { city: 'Kiel', forecast: { today: 4, tomorrow: 5, dayafter_to: 5 } },
    { city: 'Hamburg', forecast: { today: 4, tomorrow: 5, dayafter_to: 4 } },
    { city: 'Berlin', forecast: { today: 5, tomorrow: 6, dayafter_to: 4 } },
    { city: 'München', forecast: { today: 6, tomorrow: 6, dayafter_to: 7 } },
  ],
};

// Shape of DWD's hwtrend_YYYYMMDD.json (8-day heat status per warn region), invented values.
const dwdHeatTrendFixture = {
  HHX: { Name: 'Hansestadt Hamburg', Bundesland: '5', Trend: [0, 0, 0, 0, 0, 0, 0, 0] },
  BXX: { Name: 'Land Berlin', Bundesland: '8', Trend: [0, 1, 3, 0, 0, 0, 0, 0] },
};

// Shape of DWD's warnings.json (JSONP, warnings keyed by warncell id), invented values.
// lib/dwd-warnings.test.ts covers the level mapping and the edge cases.
const dwdWarningsJsonp = `warnWetter.loadWarnings(${JSON.stringify({
  time: Date.UTC(2026, 4, 1, 10),
  warnings: {
    '102000000': [{
      state: 'Hamburg', stateShort: 'HH', regionName: 'Hamburg', type: 2, level: 3,
      start: Date.UTC(2026, 4, 1, 10), end: Date.UTC(2026, 4, 1, 20),
      event: 'DAUERREGEN', headline: 'Amtliche WARNUNG vor DAUERREGEN', description: 'Es tritt Dauerregen auf.',
      instruction: '', altitudeStart: null, altitudeEnd: null,
    }],
    '111000000': [
      {
        state: 'Berlin', stateShort: 'BE', regionName: 'Berlin', type: 1, level: 3,
        start: Date.UTC(2026, 4, 1, 10), end: Date.UTC(2026, 4, 1, 18),
        event: 'STURMBÖEN', headline: 'Amtliche WARNUNG vor STURMBÖEN', description: 'Es treten Sturmböen um 70 km/h auf.',
        instruction: '', altitudeStart: null, altitudeEnd: null,
      },
      {
        state: 'Berlin', stateShort: 'BE', regionName: 'Berlin', type: 1, level: 2,
        start: Date.UTC(2026, 4, 1, 6), end: Date.UTC(2026, 4, 1, 10),
        event: 'WINDBÖEN', headline: 'Amtliche WARNUNG vor WINDBÖEN', description: 'Es treten Windböen um 55 km/h auf.',
        instruction: '', altitudeStart: null, altitudeEnd: null,
      },
    ],
  },
  vorabInformation: {},
  copyright: 'Copyright Deutscher Wetterdienst',
})});`;

function brightSkyMock(input: RequestInfo | URL): Response {
  const url = typeof input === 'string' ? input : input.toString();
  if (url.includes('/current_weather')) {
    return new Response(JSON.stringify(mockCurrentResponse), { status: 200 });
  }
  if (url.includes('/weather?')) {
    return new Response(JSON.stringify(mockForecastResponse), { status: 200 });
  }
  if (url.includes('warnings.json')) {
    return new Response(dwdWarningsJsonp, { status: 200 });
  }
  if (url.includes('uvi.json')) {
    return new Response(JSON.stringify(dwdUviFixture), { status: 200 });
  }
  if (url.includes('/health/forecasts/heat/hwtrend_')) {
    return new Response(JSON.stringify(dwdHeatTrendFixture), { status: 200 });
  }
  // Open-Meteo air-quality
  if (url.includes('air-quality-api.open-meteo.com')) {
    return new Response(JSON.stringify({
      current: { european_aqi: 40, pm10: 10, pm2_5: 5, nitrogen_dioxide: 8, ozone: 50 },
      hourly: { time: ['2026-05-01T00:00'], european_aqi: [40], pm2_5: [5], pm10: [10] },
    }), { status: 200 });
  }
  throw new Error(`unexpected URL: ${url}`);
}

const HOUR_MS = 3_600_000;

function alert(headline: string, validUntil: string): WeatherAlert {
  return { headline, severity: 'moderate', description: '', validUntil };
}

/** A weather from an earlier run, carrying the given warnings. */
function earlierWeather(alerts: WeatherAlert[]): WeatherData {
  return {
    current: { temp: 3, feelsLike: 1, humidity: 80, precipitation: 0, weatherCode: 3, windSpeed: 10, windDirection: 200 },
    hourly: [],
    daily: [],
    alerts,
  };
}

/** brightSkyMock, with warnings.json answered by `warnings` instead. */
function withWarnings(warnings: (url: string) => Response | Promise<Response>) {
  return async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('warnings.json')) return warnings(url);
    return brightSkyMock(input);
  };
}

describe('ingest-weather', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mockLoadWeather.mockReset().mockResolvedValue(null);
    mockSaveWeather.mockReset().mockResolvedValue(undefined);
  });

  it('fetches BrightSky and writes WeatherData to cache', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => brightSkyMock(input));

    const cache = createCache();
    const ingest = createWeatherIngestion(cache);
    await ingest();

    const data = cache.get<WeatherData>('berlin:weather');
    expect(data).toBeTruthy();
    expect(data!.current.temp).toBe(18.5);
    expect(data!.current.humidity).toBe(55);
    expect(typeof data!.current.weatherCode).toBe('number');
    expect(typeof data!.current.feelsLike).toBe('number');
    expect(data!.hourly.length).toBe(168);
    expect(data!.daily.length).toBeGreaterThanOrEqual(7);
    // First three hourlies have null precipitation_probability — must be coerced to 0.
    expect(data!.hourly[0]!.precipProb).toBe(0);
    expect(data!.dwdUv).toEqual({ today: 5, tomorrow: 6, dayAfter: 4, forecastDay: '2026-05-01' });
    expect(data!.dwdHeatTrend).toEqual({ issued: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), days: [0, 1, 3, 0, 0, 0, 0, 0] });
  });

  it("falls back to yesterday's heat-trend file before today's is out", async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('hwtrend_') && fetchSpy.mock.calls.filter(([u]) => String(u).includes('hwtrend_')).length === 1) {
        return new Response('not found', { status: 404 });
      }
      return brightSkyMock(input);
    });

    const cache = createCache();
    await createWeatherIngestion(cache)();

    const trendUrls = fetchSpy.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('hwtrend_'));
    expect(trendUrls).toHaveLength(2);
    expect(trendUrls[0]).not.toBe(trendUrls[1]);
    expect(cache.get<WeatherData>('berlin:weather')!.dwdHeatTrend?.days).toEqual([0, 1, 3, 0, 0, 0, 0, 0]);
  });

  it("puts the city's DWD warnings into the weather", async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => brightSkyMock(input));

    const cache = createCache();
    await createWeatherIngestion(cache)();

    expect(cache.get<WeatherData>('berlin:weather')!.alerts).toEqual([{
      headline: 'Amtliche WARNUNG vor STURMBÖEN',
      severity: 'moderate',
      description: 'Es treten Sturmböen um 70 km/h auf.',
      validUntil: '2026-05-01T18:00:00.000Z',
    }]);
  });

  it('still writes the weather, keeping the earlier warnings, when warnings.json is not in the expected shape', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(withWarnings(() => new Response('warnWetter.loadWarnings({});', { status: 200 })));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const inForce = alert('Amtliche WARNUNG vor GLÄTTE', new Date(Date.now() + 3 * HOUR_MS).toISOString());

    const cache = createCache();
    cache.set('berlin:weather', earlierWeather([inForce]), 3600);
    await createWeatherIngestion(cache)();

    const data = cache.get<WeatherData>('berlin:weather');
    expect(data!.current.temp).toBe(18.5);
    expect(data!.alerts).toEqual([inForce]);
    expect(warnSpy.mock.calls.some(([msg]) => typeof msg === 'string' && /warnings\.json.*expected shape/.test(msg))).toBe(true);
  });

  describe('when warnings.json cannot be read', () => {
    const failures: [string, () => Response | Promise<Response>][] = [
      ['answers non-OK', () => new Response('gone', { status: 503 })],
      ['has no warnings object', () => new Response('warnWetter.loadWarnings({});', { status: 200 })],
      ['is not JSON', () => new Response('<html>Wartungsarbeiten</html>', { status: 200 })],
      ['throws', () => { throw new TypeError('fetch failed'); }],
      ['times out', () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); }],
    ];

    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it.each(failures)('keeps the earlier warnings still in force when it %s, and drops ended ones', async (_case, warnings) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(withWarnings(warnings));
      const inForce = alert('Amtliche WARNUNG vor GLÄTTE', new Date(Date.now() + 3 * HOUR_MS).toISOString());
      const ended = alert('Amtliche WARNUNG vor FROST', new Date(Date.now() - HOUR_MS).toISOString());
      const openEnded = alert('Amtliche WARNUNG vor STURMBÖEN', '');

      const cache = createCache();
      cache.set('berlin:weather', earlierWeather([inForce, ended, openEnded]), 3600);
      await createWeatherIngestion(cache)();

      const data = cache.get<WeatherData>('berlin:weather')!;
      expect(data.current.temp).toBe(18.5);
      expect(data.alerts).toEqual([inForce, openEnded]);
    });

    it('takes the earlier warnings from the newest stored weather when the cache has none, and stores them again', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(withWarnings(() => new Response('gone', { status: 503 })));
      const inForce = alert('Amtliche WARNUNG vor GLÄTTE', new Date(Date.now() + 3 * HOUR_MS).toISOString());
      const ended = alert('Amtliche WARNUNG vor FROST', new Date(Date.now() - HOUR_MS).toISOString());
      mockLoadWeather.mockResolvedValue({ data: earlierWeather([inForce, ended]), fetchedAt: new Date(Date.now() - HOUR_MS) });

      const cache = createCache();
      const db = {} as Db;
      await createWeatherIngestion(cache, db)();

      expect(mockLoadWeather).toHaveBeenCalledWith(db, 'berlin');
      expect(cache.get<WeatherData>('berlin:weather')!.alerts).toEqual([inForce]);
      expect(mockSaveWeather).toHaveBeenCalledWith(db, 'berlin', expect.objectContaining({ alerts: [inForce] }));
    });

    it('fails the job, for the owner, only when it fails in two runs in a row', async () => {
      let dwdDown = true;
      vi.spyOn(globalThis, 'fetch').mockImplementation(withWarnings(() => (dwdDown
        ? new Response('gone', { status: 503 })
        : brightSkyMock('https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json'))));

      const ingest = createWeatherIngestion(createCache());
      await expect(ingest()).resolves.toBeUndefined();
      dwdDown = false;
      await expect(ingest()).resolves.toBeUndefined();
      dwdDown = true;
      await expect(ingest()).resolves.toBeUndefined();
      await expect(ingest()).rejects.toThrow(/DWD warnings/);
    });
  });

  it('clears the warnings when warnings.json is read and has none for the city', async () => {
    const none = `warnWetter.loadWarnings(${JSON.stringify({ time: Date.UTC(2026, 4, 1, 10), warnings: {}, vorabInformation: {} })});`;
    vi.spyOn(globalThis, 'fetch').mockImplementation(withWarnings(() => new Response(none, { status: 200 })));

    const cache = createCache();
    cache.set('berlin:weather', earlierWeather([alert('Amtliche WARNUNG vor GLÄTTE', new Date(Date.now() + 3 * HOUR_MS).toISOString())]), 3600);
    await createWeatherIngestion(cache)();

    expect(cache.get<WeatherData>('berlin:weather')!.alerts).toEqual([]);
  });

  it("puts new warnings on the city's last weather, keeping its age, when BrightSky fails", async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.brightsky.dev')) return new Response('upstream gone', { status: 503 });
      return brightSkyMock(input);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const lastRun = new Date(Date.now() - 2 * HOUR_MS);

    const cache = createCache();
    cache.set('berlin:weather', earlierWeather([]), 3600, lastRun);
    const db = {} as Db;
    await expect(createWeatherIngestion(cache, db, { retryDelayMs: 0 })()).rejects.toThrow(/503/);

    const cached = cache.getWithMeta<WeatherData>('berlin:weather')!;
    expect(cached.data.current.temp).toBe(3);
    expect(cached.data.alerts.map((a) => a.headline)).toEqual(['Amtliche WARNUNG vor STURMBÖEN']);
    expect(cached.fetchedAt).toBe(lastRun.toISOString());
    // not stored: a new row would make the old forecast look fresh
    expect(mockSaveWeather).not.toHaveBeenCalled();
  });

  it('still writes the weather when the DWD UV forecast fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('uvi.json')) return new Response('gone', { status: 503 });
      return brightSkyMock(input);
    });

    const cache = createCache();
    await createWeatherIngestion(cache)();

    const data = cache.get<WeatherData>('berlin:weather');
    expect(data!.current.temp).toBe(18.5);
    expect(data!.dwdUv).toBeUndefined();
  });

  it('throws when BrightSky returns a non-OK response', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.brightsky.dev')) {
        return new Response('upstream gone', { status: 503 });
      }
      return brightSkyMock(input);
    });

    const cache = createCache();
    const ingest = createWeatherIngestion(cache, null, { retryDelayMs: 0 });
    await expect(ingest()).rejects.toThrow(/503/);
    expect(cache.get<WeatherData>('berlin:weather')).toBeNull();
  });

  it('retries a city once and does not fail when the retry works', async () => {
    let failed = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.brightsky.dev') && !failed) {
        failed = true;
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      }
      return brightSkyMock(input);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const cache = createCache();
    await expect(createWeatherIngestion(cache, null, { retryDelayMs: 0 })()).resolves.toBeUndefined();
    expect(cache.get<WeatherData>('berlin:weather')!.current.temp).toBe(18.5);
  });

  describe('multi-city failure aggregation', () => {
    beforeEach(() => {
      vi.stubEnv('ACTIVE_CITIES', 'berlin,hamburg');
    });

    it('throws when any city fails, but successful cities still write to cache', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        // Berlin (lat=52.52) BrightSky calls fail; Hamburg (lat=53.5511) succeeds.
        if (url.includes('api.brightsky.dev') && url.includes('lat=52.52')) {
          return new Response('upstream gone', { status: 502 });
        }
        return brightSkyMock(input);
      });

      const cache = createCache();
      const ingest = createWeatherIngestion(cache, null, { retryDelayMs: 0 });
      await expect(ingest()).rejects.toThrow();

      expect(cache.get<WeatherData>('hamburg:weather')).toBeTruthy();
      expect(cache.get<WeatherData>('berlin:weather')).toBeNull();
    });

    it('reads warnings.json once per run for all cities', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => brightSkyMock(input));

      const cache = createCache();
      await createWeatherIngestion(cache)();

      expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes('warnings.json'))).toHaveLength(1);
      expect(cache.get<WeatherData>('berlin:weather')!.alerts.map((a) => a.headline)).toEqual(['Amtliche WARNUNG vor STURMBÖEN']);
      expect(cache.get<WeatherData>('hamburg:weather')!.alerts.map((a) => a.headline)).toEqual(['Amtliche WARNUNG vor DAUERREGEN']);
    });
  });

  describe('Köln', () => {
    beforeEach(() => {
      vi.stubEnv('ACTIVE_CITIES', 'koeln');
    });

    it('keeps the DWD warnings for the Stadt Köln region only', async () => {
      // warnings.json's shape (see dwdWarningsJsonp above), invented values
      const warnings = {
        time: Date.UTC(2026, 4, 1, 10),
        warnings: {
          '105315000': [{ headline: 'Amtliche WARNUNG vor STURMBÖEN', description: 'Köln', level: 3, end: Date.UTC(2026, 4, 1, 18), regionName: 'Stadt Köln' }],
          '105316000': [{ headline: 'Amtliche WARNUNG vor ORKANBÖEN', description: 'Leverkusen', level: 4, end: Date.UTC(2026, 4, 1, 18), regionName: 'Stadt Leverkusen' }],
        },
        vorabInformation: {},
      };
      const brightSkyUrls: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('api.brightsky.dev')) brightSkyUrls.push(url);
        if (url.includes('warnings.json')) {
          return new Response(`warnWetter.loadWarnings(${JSON.stringify(warnings)});`, { status: 200 });
        }
        return brightSkyMock(input);
      });

      const cache = createCache();
      await createWeatherIngestion(cache)();

      const data = cache.get<WeatherData>('koeln:weather');
      expect(data!.alerts.map((a) => a.headline)).toEqual(['Amtliche WARNUNG vor STURMBÖEN']);
      expect(brightSkyUrls.length).toBeGreaterThan(0);
      expect(brightSkyUrls.every((u) => u.includes('lat=50.9375') && u.includes('lon=6.9603'))).toBe(true);
    });

    it('writes the weather without a UV row when the DWD UV file has no Köln entry', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => brightSkyMock(input));
      vi.spyOn(console, 'warn').mockImplementation(() => {});

      const cache = createCache();
      await createWeatherIngestion(cache)();

      const data = cache.get<WeatherData>('koeln:weather');
      expect(data!.current.temp).toBe(18.5);
      expect(data!.dwdUv).toBeUndefined();
      expect(cache.get<WeatherData>('berlin:weather')).toBeNull();
    });
  });

  describe('München', () => {
    beforeEach(() => {
      vi.stubEnv('ACTIVE_CITIES', 'muenchen');
    });

    it('keeps the DWD warnings for the joint "Kreis und Stadt München" region, not a neighbouring Landkreis', async () => {
      // warnings.json's shape (see dwdWarningsJsonp above), invented values; the
      // region names are DWD's live ones (2026-11-01)
      const warnings = {
        time: Date.UTC(2026, 4, 1, 10),
        warnings: {
          '109184000': [{ headline: 'Amtliche WARNUNG vor STURMBÖEN', description: 'München', level: 3, end: Date.UTC(2026, 4, 1, 18), regionName: 'Kreis und Stadt München' }],
          '109179000': [{ headline: 'Amtliche WARNUNG vor ORKANBÖEN', description: 'Fürstenfeldbruck', level: 4, end: Date.UTC(2026, 4, 1, 18), regionName: 'Kreis Fürstenfeldbruck' }],
        },
        vorabInformation: {},
      };
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('warnings.json')) {
          return new Response(`warnWetter.loadWarnings(${JSON.stringify(warnings)});`, { status: 200 });
        }
        return brightSkyMock(input);
      });
      vi.spyOn(console, 'warn').mockImplementation(() => {});

      const cache = createCache();
      await createWeatherIngestion(cache)();

      expect(cache.get<WeatherData>('muenchen:weather')!.alerts.map((a) => a.headline)).toEqual(['Amtliche WARNUNG vor STURMBÖEN']);
    });
  });

  describe('skip-on-unsupported-provider', () => {
    it('logs a warning and continues when a city has no adapter for its provider', async () => {
      const fakeNonDe: CityConfig = {
        id: 'london',
        name: 'London',
        country: 'GB',
        coordinates: { lat: 51.5, lon: -0.12 },
        boundingBox: { north: 51.7, south: 51.3, east: 0.3, west: -0.5 },
        timezone: 'Europe/London',
        languages: ['en'],
        map: { center: [-0.12, 51.5], zoom: 11, minZoom: 9, maxZoom: 17, bounds: [[-0.5, 51.3], [0.3, 51.7]] },
        theme: { accent: '#cf142b' },
        feeds: [],
        dataSources: { weather: { provider: 'open-meteo', lat: 51.5, lon: -0.12 } },
      };

      const berlinReal = configModule.getCityConfig('berlin');
      vi.spyOn(configModule, 'getActiveCities').mockReturnValue([berlinReal!, fakeNonDe]);
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => brightSkyMock(input));
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const cache = createCache();
      const ingest = createWeatherIngestion(cache);
      await expect(ingest()).resolves.not.toThrow();

      expect(cache.get<WeatherData>('berlin:weather')).toBeTruthy();
      expect(cache.get<WeatherData>('london:weather')).toBeNull();
      const matchingWarns = warnSpy.mock.calls.filter(([msg]) => typeof msg === 'string' && /london.*provider 'open-meteo'/.test(msg));
      expect(matchingWarns).toHaveLength(1);
    });
  });
});

describe('parseDwdUv', () => {
  it('picks the city by name, case-insensitively, with the date of its first day', () => {
    expect(parseDwdUv(dwdUviFixture, 'Berlin')).toEqual({ today: 5, tomorrow: 6, dayAfter: 4, forecastDay: '2026-05-01' });
    expect(parseDwdUv(dwdUviFixture, 'hamburg')).toEqual({ today: 4, tomorrow: 5, dayAfter: 4, forecastDay: '2026-05-01' });
  });

  it('falls back to the date of last_update when forecast_day is missing', () => {
    const { forecast_day: _omit, ...rest } = dwdUviFixture;
    expect(parseDwdUv(rest, 'Berlin')?.forecastDay).toBe('2026-05-01');
  });

  it('leaves forecastDay out when the file carries no date', () => {
    expect(parseDwdUv({ content: dwdUviFixture.content }, 'Berlin')).toEqual({ today: 5, tomorrow: 6, dayAfter: 4 });
  });

  it('accepts numeric strings and zero', () => {
    const json = { forecast_day: '2026-12-21', content: [{ city: 'Berlin', forecast: { today: '0', tomorrow: 1, dayafter_to: '1' } }] };
    expect(parseDwdUv(json, 'Berlin')).toEqual({ today: 0, tomorrow: 1, dayAfter: 1, forecastDay: '2026-12-21' });
  });

  it('returns null when the city is missing', () => {
    expect(parseDwdUv(dwdUviFixture, 'Potsdam')).toBeNull();
  });

  it('returns null when a value is missing or not a number', () => {
    for (const forecast of [
      { today: 5, tomorrow: 6 },
      { today: null, tomorrow: 6, dayafter_to: 4 },
      { today: 'hoch', tomorrow: 6, dayafter_to: 4 },
      { today: -1, tomorrow: 6, dayafter_to: 4 },
    ]) {
      expect(parseDwdUv({ content: [{ city: 'Berlin', forecast }] }, 'Berlin'), JSON.stringify(forecast)).toBeNull();
    }
  });

  it('returns null for payloads without a content array', () => {
    expect(parseDwdUv(null, 'Berlin')).toBeNull();
    expect(parseDwdUv('not json', 'Berlin')).toBeNull();
    expect(parseDwdUv({ content: {} }, 'Berlin')).toBeNull();
    expect(parseDwdUv({ content: [null, 'Berlin', { city: 'Berlin' }] }, 'Berlin')).toBeNull();
  });
});

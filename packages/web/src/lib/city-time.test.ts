import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  cityDate, cityDaysFromToday, cityHour, forecastInstant, formatCityClock, formatCityDate, formatCityTime, upcomingHourly,
} from './city-time.js';

const BERLIN = 'Europe/Berlin';
const utc = (iso: string) => Date.parse(`${iso}Z`);

// The browser's own zone must not matter: run in one that is neither UTC nor Berlin.
let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'America/New_York';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

describe('test environment', () => {
  it('runs in a time zone that is neither UTC nor the city', () => {
    expect(new Date(utc('2026-07-15T12:00')).getHours()).toBe(8);
  });
});

describe('forecastInstant', () => {
  it('reads a time without an offset as UTC', () => {
    expect(forecastInstant('2026-07-15T12:00')).toBe(Date.UTC(2026, 6, 15, 12));
    expect(forecastInstant('2026-01-15T12:00')).toBe(Date.UTC(2026, 0, 15, 12));
  });

  it('reads a time with "Z" or an offset as written', () => {
    expect(forecastInstant('2026-07-15T12:00Z')).toBe(Date.UTC(2026, 6, 15, 12));
    expect(forecastInstant('2026-07-15T14:00+02:00')).toBe(Date.UTC(2026, 6, 15, 12));
    expect(forecastInstant('2026-07-15T12:00:00.000Z')).toBe(Date.UTC(2026, 6, 15, 12));
  });

  it('gives NaN for something that is not a time', () => {
    expect(forecastInstant('not-a-time')).toBeNaN();
  });
});

describe('formatCityClock', () => {
  it("shows the city's clock in summer (CEST, UTC+2)", () => {
    expect(formatCityClock(utc('2026-07-15T12:00'), BERLIN)).toBe('14:00');
  });

  it("shows the city's clock in winter (CET, UTC+1)", () => {
    expect(formatCityClock(utc('2026-01-15T12:00'), BERLIN)).toBe('13:00');
  });

  it('writes midnight as 00:00', () => {
    expect(formatCityClock(utc('2026-07-15T22:00'), BERLIN)).toBe('00:00');
    expect(formatCityClock(utc('2026-01-15T23:00'), BERLIN)).toBe('00:00');
  });

  it('shows the repeated hour when the clocks go back', () => {
    // 2026-10-25: 03:00 CEST becomes 02:00 CET
    const hours = ['2026-10-24T23:00', '2026-10-25T00:00', '2026-10-25T01:00', '2026-10-25T02:00'];
    expect(hours.map((h) => formatCityClock(utc(h), BERLIN))).toEqual(['01:00', '02:00', '02:00', '03:00']);
  });

  it('skips the missing hour when the clocks go forward', () => {
    // 2026-03-29: 02:00 CET becomes 03:00 CEST
    const hours = ['2026-03-29T00:00', '2026-03-29T01:00', '2026-03-29T02:00'];
    expect(hours.map((h) => formatCityClock(utc(h), BERLIN))).toEqual(['01:00', '03:00', '04:00']);
  });

  it('accepts a Date', () => {
    expect(formatCityClock(new Date(utc('2026-07-15T12:30')), BERLIN)).toBe('14:30');
  });
});

describe('cityHour', () => {
  it("gives the hour on the city's clock", () => {
    expect(cityHour(utc('2026-07-15T12:00'), BERLIN)).toBe(14);
    expect(cityHour(utc('2026-01-15T12:00'), BERLIN)).toBe(13);
    expect(cityHour(utc('2026-07-15T22:00'), BERLIN)).toBe(0);
  });
});

describe('cityDate', () => {
  it("gives the city's date after its midnight while UTC is still on the day before", () => {
    expect(cityDate(utc('2026-07-15T22:30'), BERLIN)).toBe('2026-07-16');
    expect(cityDate(utc('2026-01-15T23:30'), BERLIN)).toBe('2026-01-16');
  });

  it("gives the city's date before its midnight", () => {
    expect(cityDate(utc('2026-07-15T21:30'), BERLIN)).toBe('2026-07-15');
    expect(cityDate(utc('2026-01-15T22:30'), BERLIN)).toBe('2026-01-15');
  });
});

describe('formatCityTime', () => {
  it("shows the time of day on the city's clock in summer and winter", () => {
    expect(formatCityTime(utc('2026-07-15T08:00'), 'de', BERLIN)).toBe('10:00');
    expect(formatCityTime(utc('2026-01-15T09:00'), 'en', BERLIN)).toBe('10:00');
  });

  it('reads an ISO string with an offset as the instant it names', () => {
    expect(formatCityTime('2026-11-12T19:30:00+01:00', 'de', BERLIN)).toBe('19:30');
    expect(formatCityTime('2026-11-12T18:30:00Z', 'de', BERLIN)).toBe('19:30');
  });

  it('writes midnight as 00:00 in English', () => {
    expect(formatCityTime(utc('2026-07-15T22:00'), 'en', BERLIN)).toBe('00:00');
  });

  it('uses a 24-hour clock in every language', () => {
    for (const lang of ['en', 'de', 'tr']) {
      expect(formatCityTime(utc('2026-07-15T13:05'), lang, BERLIN)).toBe('15:05');
    }
  });

  it('shows UTC when asked for it', () => {
    expect(formatCityTime('2026-07-15T20:15:00.000Z', 'de', 'UTC')).toBe('20:15');
  });
});

describe('formatCityDate', () => {
  it("names the city's day, not the browser's, late in the evening", () => {
    // 22:30 UTC is 00:30 on the 16th in Berlin, but 18:30 on the 15th in New York
    expect(formatCityDate(utc('2026-07-15T22:30'), 'en', BERLIN, { weekday: 'long', day: 'numeric', month: 'long' }))
      .toBe('Thursday, July 16');
    expect(formatCityDate(utc('2026-07-15T21:30'), 'de', BERLIN, { weekday: 'long', day: 'numeric', month: 'long' }))
      .toBe('Mittwoch, 15. Juli');
  });

  it('formats only the fields asked for', () => {
    expect(formatCityDate(utc('2026-10-27T19:00'), 'en', 'UTC', { weekday: 'short', day: 'numeric' })).toBe('27 Tue');
  });
});

describe('cityDaysFromToday', () => {
  const now = utc('2026-07-15T21:30'); // 23:30 in Berlin, 17:30 in New York

  it("counts 0 for the city's today and 1 for its tomorrow", () => {
    expect(cityDaysFromToday(utc('2026-07-15T08:00'), BERLIN, now)).toBe(0);
    expect(cityDaysFromToday(utc('2026-07-15T22:30'), BERLIN, now)).toBe(1);
    expect(cityDaysFromToday(utc('2026-07-16T21:59'), BERLIN, now)).toBe(1);
    expect(cityDaysFromToday(utc('2026-07-16T22:00'), BERLIN, now)).toBe(2);
  });

  it('counts back for past days', () => {
    expect(cityDaysFromToday(utc('2026-07-14T12:00'), BERLIN, now)).toBe(-1);
  });

  it('counts whole days across a clock change', () => {
    // 2026-10-25 has 25 hours in Berlin
    expect(cityDaysFromToday(utc('2026-10-26T10:00'), BERLIN, utc('2026-10-24T10:00'))).toBe(2);
    // 2026-03-29 has 23 hours
    expect(cityDaysFromToday(utc('2026-03-30T10:00'), BERLIN, utc('2026-03-28T10:00'))).toBe(2);
  });

  it('accepts an ISO string with an offset', () => {
    expect(cityDaysFromToday('2026-07-16T00:30:00+02:00', BERLIN, now)).toBe(1);
  });
});

describe('upcomingHourly', () => {
  const hourly = ['2026-07-15T09:00', '2026-07-15T10:00', '2026-07-15T11:00'].map((time) => ({ time }));

  it('keeps the entries from the current minute on', () => {
    expect(upcomingHourly(hourly, utc('2026-07-15T09:30')).map((h) => h.time)).toEqual(['2026-07-15T10:00', '2026-07-15T11:00']);
  });

  it('keeps an entry during its first minute', () => {
    expect(upcomingHourly(hourly, utc('2026-07-15T10:00') + 45_000).map((h) => h.time)).toEqual(['2026-07-15T10:00', '2026-07-15T11:00']);
  });

  it('drops entries whose time cannot be read', () => {
    expect(upcomingHourly([{ time: 'not-a-time' }, ...hourly], utc('2026-07-15T08:00'))).toEqual(hourly);
  });
});

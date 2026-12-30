import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import i18n from 'i18next';
import type { NinaWarning, WeatherAlert } from '@city-monitor/shared';
import {
  WARNING_LEVEL_STYLES,
  bannerWarnings,
  dismissalKeySource,
  formatWarningEnd,
  fromNinaWarning,
  fromWeatherAlert,
  highestWarningLevel,
  isUrgent,
  warningLevelRank,
  weatherWarningLevel,
  type OfficialWarning,
  type WarningLevel,
} from './official-warnings.js';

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

const nina: NinaWarning = {
  id: 'mow.DE-BE-TEST-1',
  version: 3,
  startDate: '2026-10-26T08:00:00Z',
  expiresAt: '2026-10-26T18:00:00Z',
  severity: 'severe',
  type: 'Alert',
  source: 'mowas',
  headline: '[Synthetisch] Rauchentwicklung in Mitte',
  description: 'Es kommt zu starker Rauchentwicklung.',
  instruction: 'Halten Sie Fenster und Türen geschlossen.',
};

const dwd: WeatherAlert = {
  headline: 'Amtliche WARNUNG vor STURMBÖEN',
  severity: 'moderate',
  description: 'Es treten Sturmböen um 70 km/h auf.',
  validUntil: '2026-07-15T16:00:00.000Z',
};

describe('fromNinaWarning', () => {
  it('maps a civil-protection warning to the common shape', () => {
    expect(fromNinaWarning(nina)).toEqual({
      source: 'nina',
      sender: 'mowas',
      level: 'severe',
      start: '2026-10-26T08:00:00Z',
      validUntil: '2026-10-26T18:00:00Z',
      headline: nina.headline,
      description: nina.description,
      instruction: nina.instruction,
      allClear: false,
      dismissalKey: 'mow.DE-BE-TEST-1@3',
    });
  });

  it('has no end without an expiry', () => {
    expect(fromNinaWarning({ ...nina, expiresAt: undefined }).validUntil).toBe('');
  });

  it.each(['minor', 'moderate', 'severe', 'extreme'] as const)('keeps the severity %s as its level', (severity) => {
    expect(fromNinaWarning({ ...nina, severity }).level).toBe(severity);
  });

  it('reads a severity outside the four as unknown', () => {
    expect(fromNinaWarning({ ...nina, severity: 'other' as NinaWarning['severity'] }).level).toBe('unknown');
  });

  it('reads message type Cancel as an all-clear, in any case', () => {
    expect(fromNinaWarning({ ...nina, type: 'Cancel' }).allClear).toBe(true);
    expect(fromNinaWarning({ ...nina, type: 'cancel' }).allClear).toBe(true);
    expect(fromNinaWarning({ ...nina, type: 'Update' }).allClear).toBe(false);
  });
});

describe('fromWeatherAlert', () => {
  it('maps a weather warning to the common shape, with no start', () => {
    expect(fromWeatherAlert(dwd)).toEqual({
      source: 'dwd',
      sender: 'dwd',
      level: 'moderate',
      start: null,
      validUntil: dwd.validUntil,
      headline: dwd.headline,
      description: dwd.description,
      allClear: false,
      dismissalKey: expect.stringMatching(/^dwd:[0-9a-f]{8}$/),
    });
  });

  it('gives the same warning the same dismissal key', () => {
    expect(fromWeatherAlert({ ...dwd }).dismissalKey).toBe(fromWeatherAlert(dwd).dismissalKey);
  });

  it.each([
    ['its level rises', { severity: 'severe' }],
    ['its end moves', { validUntil: '2026-07-15T20:00:00.000Z' }],
    ['its headline changes', { headline: 'Amtliche UNWETTERWARNUNG vor ORKANBÖEN' }],
    ['its text changes', { description: 'Es treten Sturmböen um 85 km/h auf.' }],
  ])('gives a warning a new dismissal key when %s', (_change, patch) => {
    expect(fromWeatherAlert({ ...dwd, ...patch }).dismissalKey).not.toBe(fromWeatherAlert(dwd).dismissalKey);
  });
});

describe('dismissalKeySource', () => {
  it('tells whose warning a dismissal key belongs to', () => {
    expect(dismissalKeySource(fromWeatherAlert(dwd).dismissalKey)).toBe('dwd');
    expect(dismissalKeySource(fromNinaWarning(nina).dismissalKey)).toBe('nina');
  });
});

describe('bannerWarnings', () => {
  const dwdAt = (severity: string, headline = `Amtliche WARNUNG (${severity})`): WeatherAlert => ({ ...dwd, severity, headline });
  const ninaAt = (severity: NinaWarning['severity'], id: string, patch: Partial<NinaWarning> = {}): NinaWarning => ({
    ...nina,
    id,
    severity,
    ...patch,
  });
  const shown = (warnings: OfficialWarning[]) => warnings.map((w) => `${w.source}:${w.level}${w.allClear ? ':clear' : ''}`);

  it('adds the severe and extreme weather warnings to the civil-protection ones, not the moderate or unknown ones', () => {
    const warnings = bannerWarnings([ninaAt('minor', 'mow.1')], [dwdAt('moderate'), dwdAt('severe'), dwdAt('extreme'), dwdAt('other')]);

    expect(shown(warnings)).toEqual(['dwd:extreme', 'dwd:severe', 'nina:minor']);
  });

  it('puts the most serious first, civil protection before weather within a level, each in its served order', () => {
    const warnings = bannerWarnings(
      [ninaAt('moderate', 'mow.1'), ninaAt('severe', 'mow.2'), ninaAt('severe', 'mow.3')],
      [dwdAt('severe', 'A'), dwdAt('extreme', 'B'), dwdAt('severe', 'C')],
    );

    expect(warnings.map((w) => (w.source === 'nina' ? w.dismissalKey.split('@')[0] : w.headline))).toEqual([
      'B',
      'mow.2',
      'mow.3',
      'A',
      'C',
      'mow.1',
    ]);
  });

  it('puts an all-clear after the warnings in force of its level', () => {
    const warnings = bannerWarnings([ninaAt('severe', 'mow.1', { type: 'Cancel' }), ninaAt('severe', 'mow.2')], [dwdAt('severe')]);

    expect(shown(warnings)).toEqual(['nina:severe', 'dwd:severe', 'nina:severe:clear']);
  });

  it('shows a weather warning that civil protection also carries only once, as the weather warning', () => {
    const copy = ninaAt('severe', 'dwd.2.49.0.0.276.0.DWD.PVW.1', { source: 'dwd', headline: 'Amtliche UNWETTERWARNUNG vor ORKANBÖEN' });
    const other = ninaAt('severe', 'dwd.2.49.0.0.276.0.DWD.PVW.2', { source: 'dwd', headline: 'Amtliche UNWETTERWARNUNG vor GLATTEIS' });

    const warnings = bannerWarnings([copy, other], [dwdAt('severe', 'Amtliche UNWETTERWARNUNG vor ORKANBÖEN')]);

    expect(warnings.map((w) => `${w.source}:${w.headline}`)).toEqual([
      'nina:Amtliche UNWETTERWARNUNG vor GLATTEIS',
      'dwd:Amtliche UNWETTERWARNUNG vor ORKANBÖEN',
    ]);
  });

  it('is empty without warnings', () => {
    expect(bannerWarnings([], [])).toEqual([]);
  });
});

describe('weatherWarningLevel', () => {
  it.each([
    ['moderate', 'moderate'],
    ['severe', 'severe'],
    ['extreme', 'extreme'],
    ['minor', 'unknown'],
    ['', 'unknown'],
  ])('reads severity %j as level %s', (severity, level) => {
    expect(weatherWarningLevel(severity)).toBe(level);
  });
});

describe('warningLevelRank', () => {
  it('ranks the levels from unknown to extreme', () => {
    const levels: WarningLevel[] = ['extreme', 'unknown', 'severe', 'minor', 'moderate'];
    expect([...levels].sort((a, b) => warningLevelRank(a) - warningLevelRank(b))).toEqual([
      'unknown',
      'minor',
      'moderate',
      'severe',
      'extreme',
    ]);
  });
});

describe('highestWarningLevel', () => {
  const levels = (...severities: string[]) => severities.map((severity) => ({ level: weatherWarningLevel(severity) }));

  it('is null without warnings', () => {
    expect(highestWarningLevel([])).toBeNull();
  });

  it('names the most serious level in force', () => {
    expect(highestWarningLevel(levels('moderate', 'extreme', 'severe'))).toBe('extreme');
    expect(highestWarningLevel(levels('moderate', 'severe'))).toBe('severe');
  });

  it('ranks a warning of unknown severity below the known levels', () => {
    expect(highestWarningLevel(levels('other'))).toBe('unknown');
    expect(highestWarningLevel(levels('other', 'moderate'))).toBe('moderate');
  });

  it('ranks a civil-protection minor notice below moderate', () => {
    expect(highestWarningLevel([{ level: 'minor' }, { level: 'moderate' }])).toBe('moderate');
    expect(highestWarningLevel([{ level: 'unknown' }, { level: 'minor' }])).toBe('minor');
  });
});

describe('isUrgent', () => {
  it.each([
    ['extreme', true],
    ['severe', true],
    ['moderate', false],
    ['minor', false],
    ['unknown', false],
  ] as const)('a %s warning is urgent: %s', (level, urgent) => {
    expect(isUrgent({ level, allClear: false })).toBe(urgent);
  });

  it('never calls an all-clear urgent', () => {
    expect(isUrgent({ level: 'extreme', allClear: true })).toBe(false);
  });
});

describe('WARNING_LEVEL_STYLES', () => {
  it('gives the banner of each level its colour role, an unknown one the lowest', () => {
    expect(Object.fromEntries(Object.entries(WARNING_LEVEL_STYLES).map(([level, s]) => [level, [s.banner, s.icon]]))).toEqual({
      extreme: ['alert-extreme', '🚨'],
      severe: ['alert-severe', '⚠️'],
      moderate: ['alert-moderate', '⚠️'],
      minor: ['alert-minor', 'ℹ️'],
      unknown: ['alert-minor', ''],
    });
  });

  it('gives the badge and row of a minor or unknown level the colours of moderate', () => {
    expect(WARNING_LEVEL_STYLES.minor.badge).toBe(WARNING_LEVEL_STYLES.moderate.badge);
    expect(WARNING_LEVEL_STYLES.unknown.row).toBe(WARNING_LEVEL_STYLES.moderate.row);
  });
});

describe("formatWarningEnd on the city's clock", () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  const end = (validUntil: string, now: number, lang = 'en') =>
    formatWarningEnd(validUntil, now, BERLIN, lang, i18n.getFixedT(lang));

  it.each([
    // 16:00 UTC is 18:00 in Berlin (CEST)
    ['summer (CEST)', '2026-07-15', '18:00'],
    // 16:00 UTC is 17:00 in Berlin (CET)
    ['winter (CET)', '2026-01-15', '17:00'],
  ])('gives the end time on Berlin clocks when it ends today, in %s', (_season, day, clock) => {
    expect(end(`${day}T16:00:00.000Z`, utc(`${day}T09:30`))).toBe(`Until ${clock}`);
  });

  it("says tomorrow when the end is after Berlin's midnight, while UTC is still on the same day", () => {
    // 21:30 UTC is 23:30 in Berlin; 22:30 UTC is 00:30 on the next Berlin day
    expect(end('2026-07-15T22:30:00.000Z', utc('2026-07-15T21:30'))).toBe('Until tomorrow, 00:30');
  });

  it("says today when the end is still on Berlin's day, while UTC is already on the next one", () => {
    // 22:30 UTC on the 15th is 00:30 on the 16th in Berlin; 04:00 UTC on the 16th is 06:00 there
    expect(end('2026-07-16T04:00:00.000Z', utc('2026-07-15T22:30'))).toBe('Until 06:00');
  });

  it('names the weekday and date of a later day', () => {
    // 04:00 UTC on Friday 17 July is 06:00 in Berlin
    const text = end('2026-07-17T04:00:00.000Z', utc('2026-07-15T09:30'));
    expect(text).toMatch(/^Until Fri, .*17.*, 06:00$/);
  });

  it.each([
    ['en', 'Until 18:00', 'Until tomorrow, 06:00', 'Until further notice'],
    ['de', 'Bis 18:00 Uhr', 'Bis morgen, 06:00 Uhr', 'Bis auf Weiteres'],
    ['tr', 'Bitiş: 18:00', 'Bitiş: yarın 06:00', 'İkinci bir duyuruya kadar'],
    ['ar', 'حتى الساعة 18:00', 'حتى الساعة 06:00 غداً', 'حتى إشعار آخر'],
  ])('says it in the reader\'s language (%s)', (lang, today, tomorrow, noEnd) => {
    const now = utc('2026-07-15T09:30');
    expect(end('2026-07-15T16:00:00.000Z', now, lang)).toBe(today);
    expect(end('2026-07-16T04:00:00.000Z', now, lang)).toBe(tomorrow);
    expect(end('', now, lang)).toBe(noEnd);
  });

  it('writes the date of a later day in Latin digits in Arabic', () => {
    const text = end('2026-07-17T04:00:00.000Z', utc('2026-07-15T09:30'), 'ar');
    expect(text).toContain('17');
    expect(text).toContain('06:00');
    expect(text).not.toMatch(/[٠-٩]/);
  });

  it('reads an end it cannot parse as having no end', () => {
    expect(end('soon', utc('2026-07-15T09:30'))).toBe('Until further notice');
  });
});

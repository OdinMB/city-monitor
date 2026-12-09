import { describe, expect, it } from 'vitest';
import { duration, errorKind, jobFailedAlert, serverCrashAlert, sourceStaleAlert } from './alerts.js';

const LEAKY = new Error('GET https://api.tomtom.com/traffic?key=SECRET123 failed for anna@example.org');

describe('alert texts', () => {
  it("carry an error's type and code, never its message", () => {
    const err = Object.assign(LEAKY, { code: 'ECONNRESET' });
    expect(errorKind(err)).toBe('Error (ECONNRESET)');
    for (const alert of [jobFailedAlert('ingest-traffic', err), serverCrashAlert('uncaughtException', err)]) {
      const text = JSON.stringify(alert);
      expect(text).not.toContain('SECRET123');
      expect(text).not.toContain('tomtom');
      expect(text).not.toContain('@example.org');
    }
  });

  it('drop a code that is not a plain identifier', () => {
    expect(errorKind(Object.assign(new TypeError('x'), { code: 'key=abc def' }))).toBe('TypeError');
  });

  it('give a stale source one alert per job, listing its cities grouped by age', () => {
    const a = sourceStaleAlert({
      jobName: 'ingest-aeds',
      expectedSeconds: 86_400,
      cities: [{ cityId: 'koeln', ageSeconds: null }, { cityId: 'berlin', ageSeconds: 28 * 86_400 }, { cityId: 'muenchen', ageSeconds: null }],
    });
    expect(a.repeatKey).toBe('stale:ingest-aeds');
    expect(a.title).toBe('Stale: aeds (koeln, berlin, muenchen)');
    expect(a.message).toMatch(/^No data stored yet in koeln, muenchen; newest data 28 days old in berlin\. It normally updates within 24 h\./);
    const tableWide = sourceStaleAlert({ jobName: 'ingest-appointments', expectedSeconds: 43_200, cities: [{ cityId: null, ageSeconds: 200_000 }] });
    expect(tableWide.repeatKey).toBe('stale:ingest-appointments');
    expect(tableWide.title).toBe('Stale: appointments');
  });

  it('say minutes for a source expected within the hour, never "0 h"', () => {
    expect(duration(300)).toBe('5 min');
    expect(duration(7200)).toBe('2 h');
    expect(duration(604_800)).toBe('7 days');
  });
});

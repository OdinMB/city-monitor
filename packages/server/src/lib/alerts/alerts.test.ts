import { describe, expect, it } from 'vitest';
import { errorKind, jobFailedAlert, serverCrashAlert, sourceStaleAlert } from './alerts.js';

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

  it('give a stale source a repeat key per job and city', () => {
    const a = sourceStaleAlert({ jobName: 'ingest-pollen', cityId: 'berlin', ageSeconds: null, expectedSeconds: 86_400 });
    expect(a.repeatKey).toBe('stale:ingest-pollen:berlin');
    expect(a.title).toBe('Stale: pollen (berlin)');
    expect(a.message).toContain('No data stored yet');
    expect(sourceStaleAlert({ jobName: 'ingest-appointments', cityId: null, ageSeconds: 200_000, expectedSeconds: 43_200 }).repeatKey)
      .toBe('stale:ingest-appointments:*');
  });
});

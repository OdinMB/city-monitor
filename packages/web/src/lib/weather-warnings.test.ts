import { describe, it, expect } from 'vitest';
import { WARNING_END_GRACE_MS, nextWarningExpiry, warningsInForce } from './weather-warnings.js';

// The level, colour and end-time tests moved with that code to official-warnings.test.ts.

const utc = (iso: string) => Date.parse(`${iso}Z`);

describe('warningsInForce', () => {
  const MIN = 60_000;
  const now = utc('2026-07-15T18:00');
  const endingAt = (ms: number) => ({ validUntil: new Date(ms).toISOString() });

  it('allows a few minutes past the end, for a device clock that runs a little fast', () => {
    expect(WARNING_END_GRACE_MS).toBe(5 * MIN);
  });

  it('keeps warnings without an end, ahead of their end or within the grace after it', () => {
    const noEnd = { validUntil: '' };
    const unreadable = { validUntil: 'soon' };
    const ahead = endingAt(now + 60 * MIN);
    const justEnded = endingAt(now - 4 * MIN);
    expect(warningsInForce([noEnd, unreadable, ahead, justEnded], now)).toEqual([noEnd, unreadable, ahead, justEnded]);
  });

  it('drops warnings whose end is more than the grace in the past', () => {
    const ended = endingAt(now - 6 * MIN);
    const atGrace = endingAt(now - 5 * MIN);
    const longAgo = endingAt(now - 75 * MIN);
    const ahead = endingAt(now + MIN);
    expect(warningsInForce([ended, atGrace, longAgo, ahead], now)).toEqual([ahead]);
  });
});

describe('nextWarningExpiry', () => {
  const MIN = 60_000;
  const t0 = utc('2026-07-15T18:00');

  it('is the earliest end plus the grace', () => {
    const alerts = [
      { validUntil: '' },
      { validUntil: new Date(t0 + 60 * MIN).toISOString() },
      { validUntil: new Date(t0 + 10 * MIN).toISOString() },
    ];
    expect(nextWarningExpiry(alerts)).toBe(t0 + 10 * MIN + WARNING_END_GRACE_MS);
  });

  it('is null when no warning has an end', () => {
    expect(nextWarningExpiry([])).toBeNull();
    expect(nextWarningExpiry([{ validUntil: '' }, { validUntil: 'soon' }])).toBeNull();
  });
});

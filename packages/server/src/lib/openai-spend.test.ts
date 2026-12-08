import { beforeEach, describe, expect, it, vi } from 'vitest';

const notify = vi.hoisted(() => ({ notifyOwner: vi.fn().mockResolvedValue(undefined) }));
vi.mock('./alerts/notify.js', () => notify);

import { _resetSpend, DAILY_SPEND_ALERT_USD, trackSpend } from './openai.js';

describe('the daily AI spend alert', () => {
  beforeEach(() => {
    _resetSpend();
    notify.notifyOwner.mockClear();
  });

  it('fires once when the day passes the threshold, and again the next UTC day', () => {
    const day1 = new Date('2026-12-08T10:00:00Z');
    trackSpend(DAILY_SPEND_ALERT_USD * 0.6, day1);
    expect(notify.notifyOwner).not.toHaveBeenCalled();
    trackSpend(DAILY_SPEND_ALERT_USD * 0.6, day1);
    trackSpend(1, day1);
    expect(notify.notifyOwner).toHaveBeenCalledTimes(1);
    expect(notify.notifyOwner.mock.calls[0]![0]).toMatchObject({ kind: 'ai_spend_high', repeatKey: 'ai-spend:2026-12-08' });

    const day2 = new Date('2026-12-09T00:30:00Z');
    trackSpend(DAILY_SPEND_ALERT_USD * 0.6, day2);
    expect(notify.notifyOwner).toHaveBeenCalledTimes(1);
    trackSpend(DAILY_SPEND_ALERT_USD, day2);
    expect(notify.notifyOwner).toHaveBeenCalledTimes(2);
  });
});

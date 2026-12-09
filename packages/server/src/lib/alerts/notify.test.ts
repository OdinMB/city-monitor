import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ recordAlert: vi.fn() }));
vi.mock('./store.js', () => store);

const push = vi.hoisted(() => ({ decidePush: vi.fn(), decideBundlePush: vi.fn(), publish: vi.fn(), pushWithoutDatabase: vi.fn() }));
vi.mock('./push.js', () => push);

import { CRASH_DECISION_MS, notifyOwner, notifyOwnerBundle } from './notify.js';
import { serverCrashAlert, sourceStaleAlert } from './alerts.js';

const stale = sourceStaleAlert({ jobName: 'ingest-pollen', expectedSeconds: 86_400, cities: [{ cityId: 'berlin', ageSeconds: 400_000 }] });
const decided = { title: 't', message: 'm', severity: 'warning', priority: 4 };

describe('notifyOwner', () => {
  beforeEach(() => {
    store.recordAlert.mockResolvedValue(7);
    push.decidePush.mockResolvedValue(decided);
    push.publish.mockResolvedValue({ ok: true });
    push.pushWithoutDatabase.mockReturnValue({ ...decided, title: 'fallback' });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('stores, decides on the stored row and publishes', async () => {
    await notifyOwner(stale);
    expect(store.recordAlert).toHaveBeenCalledWith(stale);
    expect(push.decidePush).toHaveBeenCalledWith(stale, 7, expect.any(Date));
    expect(push.publish).toHaveBeenCalledWith(decided, 'source_stale', expect.any(Date), {});
  });

  it('still pushes, unclaimed, when storing fails', async () => {
    store.recordAlert.mockRejectedValue(new Error('db down'));
    await notifyOwner(stale);
    expect(push.decidePush).toHaveBeenCalledWith(stale, null, expect.any(Date));
    expect(push.publish).toHaveBeenCalled();
  });

  it('never throws', async () => {
    push.publish.mockRejectedValue(new Error('boom'));
    await expect(notifyOwner(stale)).resolves.toBeUndefined();
  });

  it('a crash whose database hangs publishes by the settings last read once the deadline passes, with one attempt', async () => {
    vi.useFakeTimers();
    store.recordAlert.mockReturnValue(new Promise(() => {}));
    const done = notifyOwner(serverCrashAlert('uncaughtException', new Error('x')));
    await vi.advanceTimersByTimeAsync(CRASH_DECISION_MS + 1);
    await done;
    expect(push.pushWithoutDatabase).toHaveBeenCalled();
    expect(push.publish).toHaveBeenCalledWith(expect.objectContaining({ title: 'fallback' }), 'server_crash', expect.any(Date), expect.objectContaining({ retries: 0 }));
  });

  it('a crash with a healthy database goes through the claim and the cap like any alert', async () => {
    await notifyOwner(serverCrashAlert('unhandledRejection', new Error('x')));
    expect(push.pushWithoutDatabase).not.toHaveBeenCalled();
    expect(push.publish).toHaveBeenCalledWith(decided, 'server_crash', expect.any(Date), expect.objectContaining({ retries: 0 }));
  });
});

describe('notifyOwnerBundle', () => {
  const other = sourceStaleAlert({ jobName: 'ingest-aeds', expectedSeconds: 86_400, cities: [{ cityId: 'koeln', ageSeconds: null }] });
  beforeEach(() => {
    store.recordAlert.mockResolvedValueOnce(7).mockRejectedValueOnce(new Error('db down'));
    push.decideBundlePush.mockResolvedValue(decided);
    push.publish.mockResolvedValue({ ok: true });
  });
  afterEach(() => vi.clearAllMocks());

  it('stores each alert, then decides and publishes them as one push', async () => {
    await notifyOwnerBundle([stale, other]);
    expect(store.recordAlert).toHaveBeenCalledTimes(2);
    expect(push.decideBundlePush).toHaveBeenCalledWith([{ input: stale, alertId: 7 }, { input: other, alertId: null }], expect.any(Date));
    expect(push.publish).toHaveBeenCalledTimes(1);
  });

  it('does nothing for an empty run, and never throws', async () => {
    await notifyOwnerBundle([]);
    expect(push.publish).not.toHaveBeenCalled();
    push.publish.mockRejectedValue(new Error('boom'));
    await expect(notifyOwnerBundle([stale])).resolves.toBeUndefined();
  });
});

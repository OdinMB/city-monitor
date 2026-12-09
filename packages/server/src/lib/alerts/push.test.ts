import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  claimPush: vi.fn(),
  releasePush: vi.fn(),
  takePushSlot: vi.fn(),
  claimPushPause: vi.fn(),
  readOverrides: vi.fn(),
  writeOverride: vi.fn(),
  recordPushFailure: vi.fn(),
  readPushDay: vi.fn(),
}));
vi.mock('./store.js', () => store);

const ntfy = vi.hoisted(() => ({ publishNtfy: vi.fn() }));
vi.mock('./ntfy.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('./ntfy.js')>()), publishNtfy: ntfy.publishNtfy }));

import { _resetPushState, DAILY_PUSH_CAP, decideBundlePush, decidePush, listKindSettings, pushWithoutDatabase, updateKindSetting } from './push.js';
import type { AlertInput } from './store.js';

const stale: AlertInput = { kind: 'source_stale', severity: 'warning', title: 'Stale: pollen (berlin)', message: 'old', repeatKey: 'stale:x' };
const crash: AlertInput = { kind: 'server_crash', severity: 'critical', title: 'City Monitor server crashed', message: 'm', repeatKey: 'server-crash' };
const claim = { id: 1, claimed: 'now', previous: null };
const dbDown = () => Promise.reject(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));

describe('the push decision', () => {
  beforeEach(() => {
    vi.stubEnv('NTFY_TOPIC', 'cm-test-topic');
    _resetPushState();
    store.readOverrides.mockResolvedValue([]);
    store.claimPush.mockResolvedValue(claim);
    store.takePushSlot.mockResolvedValue(true);
    store.claimPushPause.mockResolvedValue(false);
    store.releasePush.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('pushes a new warning at its default priority', async () => {
    const push = await decidePush(stale, 1);
    expect(push).toMatchObject({ title: stale.title, priority: 3, severity: 'warning' });
    expect(store.claimPush).toHaveBeenCalledWith(1, 24);
  });

  it('bundles alerts raised together into one push and one slot, leaving out those the noise rule refuses', async () => {
    const aeds: AlertInput = { ...stale, title: 'Stale: aeds (koeln)', repeatKey: 'stale:aeds' };
    const events: AlertInput = { ...stale, title: 'Stale: events (hamburg)', repeatKey: 'stale:events' };
    store.claimPush.mockResolvedValueOnce(claim).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...claim, id: 3 });
    const push = await decideBundlePush([{ input: stale, alertId: 1 }, { input: aeds, alertId: 2 }, { input: events, alertId: 3 }]);
    expect(store.takePushSlot).toHaveBeenCalledTimes(1);
    expect(push).toMatchObject({ title: 'City Monitor: 2 alerts', priority: 3, severity: 'warning' });
    expect(push!.message).toContain(stale.title);
    expect(push!.message).toContain(events.title);
    expect(push!.message).not.toContain(aeds.title);
  });

  it('pushes nothing for a bundle the noise rule refuses entirely', async () => {
    store.claimPush.mockResolvedValue(null);
    expect(await decideBundlePush([{ input: stale, alertId: 1 }, { input: stale, alertId: 2 }])).toBeNull();
    expect(store.takePushSlot).not.toHaveBeenCalled();
  });

  it('past the cap: gives back every claim of a bundle', async () => {
    store.takePushSlot.mockResolvedValue(false);
    await decideBundlePush([{ input: stale, alertId: 1 }, { input: stale, alertId: 2 }]);
    expect(store.releasePush).toHaveBeenCalledTimes(2);
  });

  it('pushes nothing without a topic', async () => {
    vi.stubEnv('NTFY_TOPIC', '');
    expect(await decidePush(stale, 1)).toBeNull();
    expect(store.claimPush).not.toHaveBeenCalled();
  });

  it('pushes nothing for an info kind, off by default', async () => {
    expect(await decidePush({ ...stale, kind: 'source_recovered', severity: 'info' }, 1)).toBeNull();
  });

  it('follows the owner override', async () => {
    store.readOverrides.mockResolvedValue([{ kind: 'source_stale', enabled: true, priority: 2, updatedAt: '' }]);
    expect(await decidePush(stale, 1)).toMatchObject({ priority: 2 });
    store.readOverrides.mockResolvedValue([{ kind: 'source_stale', enabled: false, priority: 2, updatedAt: '' }]);
    expect(await decidePush(stale, 1)).toBeNull();
  });

  it('pushes nothing when the noise rule refuses the claim', async () => {
    store.claimPush.mockResolvedValue(null);
    expect(await decidePush(stale, 1)).toBeNull();
    expect(store.takePushSlot).not.toHaveBeenCalled();
  });

  it('past the cap: gives the claim back and sends the pause message once', async () => {
    store.takePushSlot.mockResolvedValue(false);
    store.claimPushPause.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await decidePush(stale, 1)).toMatchObject({ title: 'Push paused until tomorrow (UTC)' });
    expect(store.releasePush).toHaveBeenCalledWith(claim);
    expect(await decidePush(stale, 1)).toBeNull();
  });

  it('a critical alert asks for a critical slot, which the cap never refuses', async () => {
    await decidePush(crash, 1);
    expect(store.takePushSlot).toHaveBeenCalledWith(expect.any(String), true, DAILY_PUSH_CAP);
  });

  it('with the database down: pushes unclaimed, by the settings last read, counting in memory', async () => {
    store.readOverrides.mockResolvedValueOnce([{ kind: 'source_stale', enabled: true, priority: 2, updatedAt: '' }]);
    await decidePush(stale, 1); // reads the override while the database answers
    store.readOverrides.mockImplementation(dbDown);
    store.takePushSlot.mockImplementation(dbDown);
    store.claimPushPause.mockImplementation(dbDown);
    expect(await decidePush(stale, null)).toMatchObject({ priority: 2 });

    for (let i = 1; i < DAILY_PUSH_CAP; i++) await decidePush(stale, null);
    expect(await decidePush(stale, null)).toMatchObject({ title: 'Push paused until tomorrow (UTC)' });
    expect(await decidePush(stale, null)).toBeNull();
    expect(await decidePush(crash, null)).toMatchObject({ title: crash.title });
  });

  it('a kind switched off stays off during an outage, also for the crash fallback', async () => {
    store.readOverrides.mockResolvedValue([{ kind: 'server_crash', enabled: false, priority: 5, updatedAt: '' }]);
    await listKindSettings();
    store.readOverrides.mockImplementation(dbDown);
    expect(await decidePush(crash, null)).toBeNull();
    expect(pushWithoutDatabase(crash)).toBeNull();
  });

  it('an override saved here is used at once by the fallback', async () => {
    store.writeOverride.mockResolvedValue({ kind: 'source_stale', enabled: true, priority: 1, updatedAt: '' });
    await updateKindSetting('source_stale', { enabled: true, priority: 1 });
    expect(pushWithoutDatabase(stale)).toMatchObject({ priority: 1 });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

const notify = vi.hoisted(() => ({ notifyOwner: vi.fn() }));
vi.mock('./notify.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('./notify.js')>()), notifyOwner: notify.notifyOwner }));

import { _resetFatalState, FATAL_WAIT_MS, handleFatal } from './crash.js';

describe('handleFatal', () => {
  afterEach(() => {
    _resetFatalState();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('raises the crash alert, then exits 1', async () => {
    notify.notifyOwner.mockResolvedValue(undefined);
    const exit = vi.fn();
    await handleFatal('uncaughtException', new Error('x'), { exit });
    expect(notify.notifyOwner).toHaveBeenCalledWith(expect.objectContaining({ kind: 'server_crash' }));
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits after at most FATAL_WAIT_MS when the alert hangs', async () => {
    vi.useFakeTimers();
    notify.notifyOwner.mockReturnValue(new Promise(() => {}));
    const exit = vi.fn();
    const done = handleFatal('startup', new Error('x'), { exit });
    await vi.advanceTimersByTimeAsync(FATAL_WAIT_MS - 1);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('a second fatal error while the first is handled exits at once', async () => {
    notify.notifyOwner.mockReturnValue(new Promise(() => {}));
    const exit = vi.fn();
    void handleFatal('uncaughtException', new Error('first'), { exit });
    await handleFatal('unhandledRejection', new Error('second'), { exit });
    expect(exit).toHaveBeenCalledTimes(1);
    expect(notify.notifyOwner).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../../db/index.js';
import type { NewestRow } from '../../db/warm-cache.js';
import { createSourceWatch, staleAfterSeconds, WATCH_GRACE_SECONDS } from './watch.js';

const HOUR = 3600;

function setup(rows: NewestRow[][], uptime = WATCH_GRACE_SECONDS + 1) {
  const notify = vi.fn().mockResolvedValue(undefined);
  const ages = vi.fn();
  for (const r of rows) ages.mockResolvedValueOnce(r);
  const watch = createSourceWatch({} as Db, [], { notify, ages, uptimeSeconds: () => uptime, handKept: () => [] });
  return { watch, notify };
}

const row = (ageSeconds: number | null, maxAgeSeconds = HOUR): NewestRow => ({ jobName: 'ingest-weather', cityId: 'berlin', ageSeconds, maxAgeSeconds });

describe('staleAfterSeconds', () => {
  it('is three times the expected age, at least two hours', () => {
    expect(staleAfterSeconds(300)).toBe(2 * HOUR);
    expect(staleAfterSeconds(86_400)).toBe(3 * 86_400);
  });
});

describe('the source watch', () => {
  it('flags a source past three times its expected age, and one with no data', async () => {
    const { watch, notify } = setup([[row(3 * HOUR - 1), row(3 * HOUR + 1), { ...row(null), cityId: 'hamburg' }]]);
    await watch();
    expect(notify.mock.calls.map(([a]) => a.repeatKey)).toEqual(['stale:ingest-weather:berlin', 'stale:ingest-weather:hamburg']);
  });

  it('says once when a stale source is fresh again', async () => {
    const { watch, notify } = setup([[row(10 * HOUR)], [row(60)], [row(60)]]);
    await watch();
    await watch();
    await watch();
    expect(notify.mock.calls.map(([a]) => a.kind)).toEqual(['source_stale', 'source_recovered']);
  });

  it('checks nothing in the first half hour after a start', async () => {
    const { watch, notify } = setup([[row(10 * HOUR)]], 60);
    await watch();
    expect(notify).not.toHaveBeenCalled();
  });
});

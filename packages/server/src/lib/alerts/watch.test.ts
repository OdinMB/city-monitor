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

const row = (ageSeconds: number | null, maxAgeSeconds = 12 * HOUR): NewestRow => ({ jobName: 'ingest-weather', cityId: 'berlin', ageSeconds, maxAgeSeconds });

describe('staleAfterSeconds', () => {
  it('is three times the expected age, at least a day', () => {
    expect(staleAfterSeconds(300)).toBe(24 * HOUR);
    expect(staleAfterSeconds(5 * HOUR)).toBe(24 * HOUR);
    expect(staleAfterSeconds(86_400)).toBe(3 * 86_400);
  });
});

const kindsPerRun = (notify: ReturnType<typeof vi.fn>) => notify.mock.calls.map(([alerts]) => (alerts as { kind: string }[]).map((a) => a.kind));

describe('the source watch', () => {
  it('flags the cities past three times the expected age, or with no data, as one alert per job', async () => {
    const { watch, notify } = setup([[
      { ...row(36 * HOUR - 1), cityId: 'koeln' },
      row(36 * HOUR + 1),
      { ...row(null), cityId: 'hamburg' },
      { ...row(null), jobName: 'ingest-aeds', cityId: 'muenchen' },
    ]]);
    await watch();
    expect(notify).toHaveBeenCalledTimes(1);
    const [alerts] = notify.mock.calls[0]!;
    expect(alerts.map((a: { repeatKey: string }) => a.repeatKey)).toEqual(['stale:ingest-weather', 'stale:ingest-aeds']);
    expect(alerts[0].title).toBe('Stale: weather (berlin, hamburg)');
    expect(alerts[0].title).not.toContain('koeln');
  });

  it('leaves a five-minute source alone for a day, and flags it after', async () => {
    const { watch, notify } = setup([[row(23 * HOUR, 300)], [row(25 * HOUR, 300)]]);
    await watch();
    await watch();
    expect(kindsPerRun(notify)).toEqual([[], ['source_stale']]);
  });

  it('hands every alert of a run over at once, so they push as one', async () => {
    const { watch, notify } = setup([[row(40 * HOUR), { ...row(40 * HOUR), jobName: 'ingest-pollen' }]]);
    await watch();
    expect(kindsPerRun(notify)).toEqual([['source_stale', 'source_stale']]);
  });

  it('says once when a stale job is fresh again in every city', async () => {
    const { watch, notify } = setup([
      [row(40 * HOUR), { ...row(40 * HOUR), cityId: 'hamburg' }],
      [row(60), { ...row(40 * HOUR), cityId: 'hamburg' }],
      [row(60), { ...row(60), cityId: 'hamburg' }],
      [row(60), { ...row(60), cityId: 'hamburg' }],
    ]);
    for (let i = 0; i < 4; i++) await watch();
    expect(kindsPerRun(notify)).toEqual([['source_stale'], ['source_stale'], ['source_recovered'], []]);
  });

  it('checks nothing in the first half hour after a start', async () => {
    const { watch, notify } = setup([[row(40 * HOUR)]], 60);
    await watch();
    expect(notify).not.toHaveBeenCalled();
  });
});

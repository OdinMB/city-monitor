import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ohsomeFeaturesRequest, parseOhsomeNodes, OHSOME_FEATURES_URL } from './ohsome.js';

/** Shaped like ohsome API v2 features.parquet (zstd, documented columns); built with pyarrow. */
function fixture(): ArrayBuffer {
  const bytes = readFileSync(new URL('../cron/fixtures/ohsome-aeds.parquet', import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

describe('ohsomeFeaturesRequest', () => {
  it('asks for the latest features in the box, west-south-east-north', () => {
    const req = ohsomeFeaturesRequest('emergency=defibrillator and type:node', { north: 52.68, south: 52.34, east: 13.76, west: 13.09 });
    expect(req.url).toBe(OHSOME_FEATURES_URL);
    expect(JSON.parse(req.body)).toEqual({
      filter: 'emergency=defibrillator and type:node',
      aoi: [13.09, 52.34, 13.76, 52.68],
      time: 'latest',
      clip: true,
    });
  });
});

describe('parseOhsomeNodes', () => {
  it('reads id, position and tags of each node', async () => {
    const nodes = await parseOhsomeNodes(fixture());
    expect(nodes).toEqual([
      { id: 1645508411, lat: 52.5122732, lon: 13.3267479, tags: { emergency: 'defibrillator', indoor: 'yes', 'defibrillator:location': 'Neben dem Info-Tresen' } },
      { id: 255239657, lat: 52.52, lon: 13.4, tags: { emergency: 'defibrillator', operator: 'Sparkasse', opening_hours: 'Mo-Fr 08:00-18:00', access: 'customers' } },
      { id: 999, lat: 52.53, lon: 13.41, tags: {} },
    ]);
  });

  it('throws on an answer that is not Parquet', async () => {
    await expect(parseOhsomeNodes(new TextEncoder().encode('<html>error</html>').buffer)).rejects.toThrow();
  });
});

/**
 * OSM features from HeiGIT's ohsome API v2 (data © OpenStreetMap contributors,
 * ODbL): one stable, keyed service with near-live OSM data, where the public
 * Overpass instances turn the server away for days at a time. The extraction
 * endpoint answers only Parquet, one row per OSM element with a `tags` map, a
 * `bbox` struct and WKB geometry; see docs.ohsome.org/ohsome-api/v2.
 */
import type { CityConfig } from '@city-monitor/shared';
import { parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

type BoundingBox = CityConfig['boundingBox'];

export const OHSOME_FEATURES_URL = 'https://api.heigit.org/ohsome-api/v2/extraction/features.parquet';

/** A node as the AED job reads it: the shape Overpass answers in. */
export interface OsmNode {
  id: number;
  lat: number;
  lon: number;
  tags: Record<string, string>;
}

/** The request for the current nodes matching an ohsome filter inside a box. */
export function ohsomeFeaturesRequest(filter: string, box: BoundingBox): { url: string; body: string } {
  return {
    url: OHSOME_FEATURES_URL,
    body: JSON.stringify({ filter, aoi: [box.west, box.south, box.east, box.north], time: 'latest', clip: true }),
  };
}

/** The `tags` column as hyparquet gives a Parquet MAP: an object, or key/value pairs. */
function toTags(value: unknown): Record<string, string> {
  const tags: Record<string, string> = {};
  if (Array.isArray(value)) {
    for (const entry of value) {
      const e = entry as { key?: unknown; value?: unknown } | [unknown, unknown];
      const [k, v] = Array.isArray(e) ? e : [e?.key, e?.value];
      if (typeof k === 'string' && typeof v === 'string') tags[k] = v;
    }
  } else if (value instanceof Map) {
    for (const [k, v] of value) if (typeof k === 'string' && typeof v === 'string') tags[k] = v;
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (typeof v === 'string') tags[k] = v;
  }
  return tags;
}

/**
 * The nodes in an ohsome features answer. A point's position is its bbox
 * (xmin = xmax, ymin = ymax), so the WKB geometry is not decoded. Rows that
 * are not nodes or have no finite position are skipped. Throws when the bytes
 * are not Parquet.
 */
export async function parseOhsomeNodes(buffer: ArrayBuffer): Promise<OsmNode[]> {
  const rows = await parquetReadObjects({
    file: buffer,
    columns: ['osm_type', 'osm_id', 'tags', 'bbox'],
    compressors,
  }) as Array<{ osm_type?: unknown; osm_id?: unknown; tags?: unknown; bbox?: { xmin?: unknown; ymin?: unknown } }>;
  const nodes: OsmNode[] = [];
  for (const row of rows) {
    if (row.osm_type !== 'node') continue;
    const id = typeof row.osm_id === 'bigint' ? Number(row.osm_id) : row.osm_id;
    const lon = row.bbox?.xmin;
    const lat = row.bbox?.ymin;
    if (typeof id !== 'number' || typeof lat !== 'number' || typeof lon !== 'number') continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    nodes.push({ id, lat, lon, tags: toTags(row.tags) });
  }
  return nodes;
}

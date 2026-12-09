import type { AedLocation, CityConfig } from '@city-monitor/shared';
import type { Cache } from '../lib/cache.js';
import type { Db } from '../db/index.js';
import { saveAeds } from '../db/writes.js';
import { getActiveCities } from '../config/index.js';
import { createLogger, describeError } from '../lib/logger.js';
import { CK } from '../lib/cache-keys.js';
import { ohsomeFeaturesRequest, parseOhsomeNodes } from '../lib/ohsome.js';

const log = createLogger('ingest-aeds');

/** The ohsome extraction may take up to 240 s by its docs; a city's AEDs took far less. */
const OHSOME_TIMEOUT_MS = 120_000;
const OHSOME_FILTER = 'emergency=defibrillator and type:node';

export type { AedLocation };

const FETCH_TIMEOUT_MS = 30_000;
const AED_TTL_SECONDS = 86400; // 24 hours

/**
 * The main Overpass instance first, then public ones run by other operators
 * on the same worldwide OSM data (the OSM wiki's list of public instances).
 * On 2026-11-04 overpass-api.de refused every connection from the server
 * within 40 ms, all day; the others keep the AEDs current when it turns the
 * server away. Checked 2026-12-09: private.coffee answered every query with
 * an HTML error page, the one at VK (maps.mail.ru) answered its status page.
 */
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

interface OverpassNode {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassNode[];
  remark?: string;
}

/** OSM admin_level of a state, where a city-state's boundary is. */
const DEFAULT_ADMIN_LEVEL = 4;

function buildOverpassQuery(cityName: string, adminLevel: number): string {
  return `[out:json][timeout:25];area["name"="${cityName}"]["admin_level"="${adminLevel}"]["boundary"="administrative"]->.s;node["emergency"="defibrillator"](area.s);out body;`;
}

/**
 * Overpass gives each address a couple of query slots and answers 429 (or a
 * 504 under load) when they are taken. With four cities queried back to back
 * at startup, the later ones were turned away and stayed empty until the next
 * daily run, so the cities are spaced out and a busy answer is retried.
 */
const PAUSE_BETWEEN_CITIES_MS = 5_000;
const RETRY_DELAYS_MS = [15_000, 45_000];
const BUSY_STATUSES = new Set([429, 502, 503, 504]);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `wait` is for tests, which skip the pauses. */
export function createAedIngestion(cache: Cache, db: Db | null = null, wait: (ms: number) => Promise<void> = sleep) {
  return async function ingestAeds(): Promise<void> {
    const cities = getActiveCities().filter((c) => c.country === 'DE');
    for (const [i, city] of cities.entries()) {
      if (i > 0) await wait(PAUSE_BETWEEN_CITIES_MS);
      try {
        await ingestCityAeds(city, cache, db, wait);
      } catch (err) {
        log.error(`${city.id} failed`, err);
      }
    }
  };
}

/**
 * An instance's answer as AEDs, or why it is unusable. A broken instance can
 * answer 200 with an HTML error page (overpass.private.coffee did so from
 * December 2026: "runtime error: open64 … osm3s_osm_base"), and a query that
 * failed part-way carries a remark beside incomplete elements.
 */
async function readAnswer(response: Response): Promise<OverpassNode[] | string> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return `answered ${response.status}`;
  }
  let data: OverpassResponse;
  try {
    data = JSON.parse(await response.text()) as OverpassResponse;
  } catch {
    return 'answered no JSON';
  }
  if (data?.remark) return `query error: ${data.remark}`;
  if (!Array.isArray(data?.elements)) return 'answered no elements';
  return data.elements;
}

/**
 * Each instance in turn until one gives a usable answer: the next one is
 * asked when an instance cannot be reached, still answers an error after its
 * retries, or answers something that is not a complete result. Null when none did.
 */
async function askOverpass(cityId: string, query: string, wait: (ms: number) => Promise<void>): Promise<OverpassNode[] | null> {
  for (const [i, url] of OVERPASS_URLS.entries()) {
    const host = new URL(url).hostname;
    const next = OVERPASS_URLS[i + 1];
    const then = next ? `, asking ${new URL(next).hostname}` : '';
    try {
      const answer = await readAnswer(await askInstance(cityId, url, query, wait));
      if (typeof answer !== 'string') return answer;
      log.warn(`${cityId}: ${host} ${answer}${then}`);
    } catch (err) {
      log.warn(`${cityId}: ${host} failed (${describeError(err)})${then}`);
    }
  }
  return null;
}

async function askInstance(cityId: string, url: string, query: string, wait: (ms: number) => Promise<void>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await log.fetch(url, {
      method: 'POST',
      body: `data=${encodeURIComponent(query)}`,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'CityMonitor/1.0 (+https://citymonitor.app)',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const delay = RETRY_DELAYS_MS[attempt];
    if (!BUSY_STATUSES.has(response.status) || delay === undefined) return response;
    log.warn(`${cityId}: Overpass busy (${response.status}), retrying in ${delay / 1000}s`);
    await wait(delay);
  }
}

/**
 * The city's AEDs from ohsome, when `OHSOME_API_KEY` is set; null when it is
 * not set or gave no usable answer, and Overpass is asked instead. ohsome
 * takes a box, not an admin area, so the AEDs just past the city limits
 * inside the city's bounding box come along.
 */
async function askOhsome(city: CityConfig): Promise<OverpassNode[] | null> {
  const key = process.env.OHSOME_API_KEY?.trim();
  if (!key) return null;
  const { url, body } = ohsomeFeaturesRequest(OHSOME_FILTER, city.boundingBox);
  try {
    const response = await log.fetch(url, {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'application/json',
        Authorization: key,
        'User-Agent': 'CityMonitor/1.0 (+https://citymonitor.app)',
      },
      signal: AbortSignal.timeout(OHSOME_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      log.warn(`${city.id}: ohsome answered ${response.status}, asking Overpass`);
      return null;
    }
    const nodes = await parseOhsomeNodes(await response.arrayBuffer());
    return nodes.map((n) => ({ type: 'node', ...n }));
  } catch (err) {
    log.warn(`${city.id}: ohsome failed (${describeError(err)}), asking Overpass`);
    return null;
  }
}

async function ingestCityAeds(
  city: CityConfig,
  cache: Cache,
  db: Db | null,
  wait: (ms: number) => Promise<void>,
): Promise<void> {
  const cityId = city.id;
  const query = buildOverpassQuery(city.name, city.dataSources.aeds?.adminLevel ?? DEFAULT_ADMIN_LEVEL);

  const elements = (await askOhsome(city)) ?? await askOverpass(cityId, query, wait);
  if (!elements) {
    // Keep the stored list: the source watch flags it once it is days old
    log.warn(`${cityId}: no Overpass instance gave a usable answer, keeping the stored AEDs`);
    return;
  }

  const aeds: AedLocation[] = [];
  for (const el of elements) {
    if (el.lat == null || el.lon == null) continue;
    const tags = el.tags ?? {};

    aeds.push({
      id: `aed-${el.id}`,
      lat: el.lat,
      lon: el.lon,
      indoor: tags.indoor === 'yes',
      description: tags['defibrillator:location'] || undefined,
      operator: tags.operator || undefined,
      openingHours: tags.opening_hours || undefined,
      access: tags.access || undefined,
    });
  }

  cache.set(CK.aedLocations(cityId), aeds, AED_TTL_SECONDS);

  if (db) {
    try {
      await saveAeds(db, cityId, aeds);
    } catch (err) {
      log.error(`${cityId} DB write failed`, err);
    }
  }

  log.info(`${cityId}: ${aeds.length} AED locations updated`);
}

/**
 * The synthetic data set held in memory only: puts one city's generated data
 * (generate.ts) into the cache under the keys and in the shapes cache warming
 * (db/warm-cache.ts) would read it into from a database the seed filled, so
 * the API serves it with no Postgres at all (dev-memory.ts).
 *
 * The routes fall back to the database when an entry expires, and there is
 * none here, so every entry is kept until the process stops: the data does
 * not age as the seeded database does.
 */

import type { HistoryPoint } from '@city-monitor/shared';
import type { Cache } from '../lib/cache.js';
import { CK } from '../lib/cache-keys.js';
import type { SnapshotType } from '../db/schema.js';
import { laborMarketHistoryPoints, waterLevelHistoryPoints, weatherHistoryPoints, type SnapshotHistoryRow } from '../db/reads.js';
import { buildDigestFromItems } from '../db/warm-cache.js';
import type { CitySyntheticData, SyntheticData, SyntheticDataSet } from './generate.js';

/** Longer than any session: there is no database to fall back to once an entry expires. */
export const MEMORY_TTL_SECONDS = 365 * 86_400;

/** As loadNewsItems, loadEvents and loadSafetyReports limit their reads. */
const NEWS_LIMIT = 200;
const EVENTS_LIMIT = 500;
const SAFETY_LIMIT = 200;

/** The ranges the web app asks the history endpoints for (packages/web/src/hooks/useHistory.ts). */
const HISTORY_DAYS = { weather: 7, waterLevels: 7, laborMarket: 365 } as const;

type Put = (key: string, value: unknown, fetchedAt?: Date) => void;

/**
 * Where each data set goes in the cache, as warm-cache.ts puts the matching
 * read there. TypeScript refuses a data set without an entry.
 */
const TO_CACHE: { [K in SyntheticDataSet]-?: (put: Put, cityId: string, value: NonNullable<SyntheticData[K]>, now: Date) => void } = {
  news: (put, cityId, items) => {
    // loadNewsItems: relevant items only, newest first
    const relevant = items
      .filter((item) => item.assessment?.relevant_to_city === true)
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
      .slice(0, NEWS_LIMIT);
    if (relevant.length === 0) return;
    const digest = buildDigestFromItems(relevant);
    put(CK.newsDigest(cityId), digest);
    for (const [category, categoryItems] of Object.entries(digest.categories)) put(CK.newsCategory(cityId, category), categoryItems);
  },
  // loadSummary's shape
  summary: (put, cityId, s) => put(CK.newsSummary(cityId), {
    briefings: s.briefings, generatedAt: s.generatedAt.toISOString(), headlineCount: 0, cached: true, model: s.model, headlineHash: s.headlineHash,
  }, s.generatedAt),
  events: (put, cityId, events, now) => {
    // loadEvents: upcoming only, soonest first
    const upcoming = events
      .filter((event) => Date.parse(event.date) >= now.getTime())
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
      .slice(0, EVENTS_LIMIT);
    if (upcoming.length > 0) put(CK.eventsUpcoming(cityId), upcoming);
  },
  safety: (put, cityId, reports) => put(
    CK.safetyRecent(cityId),
    [...reports].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, SAFETY_LIMIT),
  ),
  weather: (put, cityId, v) => put(CK.weather(cityId), v),
  airQuality: (put, cityId, v) => put(CK.airQuality(cityId), v),
  airQualityGrid: (put, cityId, v) => put(CK.airQualityGrid(cityId), v),
  transit: (put, cityId, v) => put(CK.transitAlerts(cityId), v),
  nina: (put, cityId, v) => put(CK.ninaWarnings(cityId), v),
  // loadWaterLevels and loadAppointments add the row's time to the stored fields
  waterLevels: (put, cityId, v, now) => put(CK.waterLevels(cityId), { stations: v.stations, fetchedAt: now.toISOString() }),
  appointments: (put, cityId, v, now) => put(CK.appointments(cityId), { services: v.services, bookingUrl: v.bookingUrl, fetchedAt: now.toISOString() }),
  budget: (put, cityId, v) => put(CK.budget(cityId), v),
  construction: (put, cityId, v) => put(CK.constructionSites(cityId), v),
  traffic: (put, cityId, v) => put(CK.trafficIncidents(cityId), v),
  pharmacies: (put, cityId, v) => put(CK.pharmacies(cityId), v),
  aeds: (put, cityId, v) => put(CK.aedLocations(cityId), v),
  socialAtlas: (put, cityId, v) => put(CK.socialAtlasGeojson(cityId), v),
  population: (put, cityId, v) => {
    put(CK.populationGeojson(cityId), v.geojson);
    put(CK.populationSummary(cityId), v.summary);
  },
  wastewater: (put, cityId, v) => put(CK.wastewaterSummary(cityId), v),
  respiratoryCases: (put, cityId, v) => put(CK.respiratoryCases(cityId), v),
  bathing: (put, cityId, v) => put(CK.bathingSpots(cityId), v),
  laborMarket: (put, cityId, v) => put(CK.laborMarket(cityId), v),
  feuerwehr: (put, cityId, v) => put(CK.feuerwehr(cityId), v),
  pollen: (put, cityId, v) => put(CK.pollen(cityId), v),
  noiseSensors: (put, cityId, v) => put(CK.noiseSensors(cityId), v),
  councilMeetings: (put, cityId, v) => put(CK.councilMeetings(cityId), v),
  political: (put, cityId, levels) => {
    for (const [level, districts] of Object.entries(levels)) put(CK.political(cityId, level), districts);
  },
  politicalVotes: (put, cityId, v) => put(CK.politicalVotes(cityId), v),
  floodStatus: (put, cityId, v) => put(CK.floodStatus(cityId), v),
  liftOutages: (put, cityId, v) => put(CK.liftOutages(cityId), v),
  bikeSharing: (put, cityId, v) => put(CK.bikeSharing(cityId), v),
  electricity: (put, cityId, v) => put(CK.electricity(cityId), v),
  airQualityStations: (put, cityId, v) => put(CK.airQualityStations(cityId), v),
  citizenReports: (put, cityId, v) => put(CK.citizenReports(cityId), v),
  trafficAccidents: (put, cityId, v) => put(CK.trafficAccidents(cityId), v),
  crimeAtlas: (put, cityId, v) => put(CK.crimeAtlas(cityId), v),
  trafficCounts: (put, cityId, v) => put(CK.trafficCounts(cityId), v),
  evCharging: (put, cityId, v) => put(CK.evChargingRegister(cityId), v),
  heatRelief: (put, cityId, v) => put(CK.heatRelief(cityId), v),
  hospitals: (put, cityId, v) => put(CK.hospitals(cityId), v),
  soilMoisture: (put, cityId, v) => put(CK.soilMoisture(cityId), v),
  telraamCounts: (put, cityId, v) => put(CK.telraamCounts(cityId), v),
  waterTemperature: (put, cityId, v) => put(CK.waterTemperature(cityId), v),
  parking: (put, cityId, v) => put(CK.parking(cityId), v),
  electionResults: (put, cityId, v) => {
    put(CK.electionResults(cityId), v.results);
    put(CK.electionGeojson(cityId), v.geojson);
  },
};

/**
 * Puts `data` into `cache`, every entry dated `now` (as the seed's writes
 * stamp the newest rows), plus the history the web app asks for.
 */
export function cacheSyntheticData(cache: Cache, data: CitySyntheticData, now: Date): void {
  const { cityId } = data;
  const put: Put = (key, value, fetchedAt = now) => cache.set(key, value, MEMORY_TTL_SECONDS, fetchedAt);

  for (const set of Object.keys(TO_CACHE) as SyntheticDataSet[]) {
    const value = data[set];
    if (value === undefined) continue;
    (TO_CACHE[set] as (put: Put, cityId: string, value: unknown, now: Date) => void)(put, cityId, value, now);
  }

  // The history endpoints read the older snapshots and the newest row, which the seed writes at `now`
  const history = (type: SnapshotType, current: unknown, days: number): SnapshotHistoryRow[] => {
    const since = now.getTime() - days * 86_400_000;
    return [
      ...data.history.filter((s) => s.type === type && s.fetchedAt.getTime() >= since),
      ...(current === undefined ? [] : [{ data: current, fetchedAt: now }]),
    ].sort((a, b) => a.fetchedAt.getTime() - b.fetchedAt.getTime());
  };
  const putHistory = (key: string, points: HistoryPoint[]) => { if (points.length > 0) put(key, points); };
  const { weather, waterLevels, laborMarket } = HISTORY_DAYS;
  putHistory(CK.weatherHistory(cityId, weather), weatherHistoryPoints(history('open-meteo', data.weather, weather)));
  putHistory(CK.waterLevelHistory(cityId, waterLevels), waterLevelHistoryPoints(history('pegelonline', data.waterLevels, waterLevels)));
  putHistory(CK.laborMarketHistory(cityId, laborMarket), laborMarketHistoryPoints(history('ba-labor-market', data.laborMarket, laborMarket)));
}

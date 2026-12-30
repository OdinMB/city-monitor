import { eq, and, desc, asc, gte, inArray } from 'drizzle-orm';
import type { Db } from './index.js';
import {
  snapshots,
  events,
  safetyReports,
  newsItems,
  aiSummaries,
  geocodeLookups,
} from './schema.js';
import type { SnapshotType } from './schema.js';
import type { NinaWarning, PoliticalDistrict, WaterLevelData, BuergeramtData, BudgetSummary, ConstructionSite, TrafficIncident, EmergencyPharmacy, AedLocation, WastewaterSummary, BathingSpot, LaborMarketSummary, PopulationSummary, FeuerwehrSummary, PollenForecast, NoiseSensor, CouncilMeeting, HistoryPoint, AirQualityGridPoint, TransitAlert, FloodStatus, LiftOutageData, CitizenReportData, AirQualityStation, BikeSharingData, TrafficCountData, TrafficAccidentData, ElectricityData, RespiratoryCases, SoilMoistureData } from '@city-monitor/shared';
import type { ElectionResults } from '@city-monitor/shared';
import { stillCurrent } from '../lib/roadworks-parsers.js';
import type { PoliticalVote, CrimeAtlasData } from '@city-monitor/shared';
import {
  WeatherDataSchema, WaterLevelDataSchema, BuergeramtDataSchema, BudgetSummarySchema,
  PoliticalDistrictSchema, PoliticalVoteSchema, WastewaterSummarySchema, LaborMarketSummarySchema,
  BathingSpotSchema, AedLocationSchema, EmergencyPharmacySchema,
  TrafficIncidentSchema, ConstructionSiteSchema, PopulationSummarySchema,
  FeuerwehrSummarySchema, PollenForecastSchema, NoiseSensorSchema, CouncilMeetingSchema,
  TransitAlertSchema, NinaWarningSchema, FloodStatusSchema, LiftOutageDataSchema, CitizenReportDataSchema, AirQualityStationsSchema, BikeSharingDataSchema, TrafficCountDataSchema, TrafficAccidentDataSchema, ElectricityDataSchema, RespiratoryCasesSchema, SoilMoistureDataSchema,
  ElectionResultsSchema,
} from '@city-monitor/shared/schemas.js';
import type { HeatReliefData } from '@city-monitor/shared';
import { HeatReliefDataSchema } from '@city-monitor/shared/schemas.js';
import type { TelraamCountsData } from '@city-monitor/shared';
import { TelraamCountsDataSchema } from '@city-monitor/shared/schemas.js';
import type { ParkingData, WaterTemperatureData } from '@city-monitor/shared';
import { ParkingDataSchema, WaterTemperatureDataSchema } from '@city-monitor/shared/schemas.js';
import type { HospitalData } from '@city-monitor/shared';
import { HospitalDataSchema } from '@city-monitor/shared/schemas.js';
import type { GeocodeResult } from '../lib/geocode.js';
import { EvChargingRegisterSchema } from '@city-monitor/shared/schemas.js';
import type { EvChargingRegister } from '../lib/ev-charging.js';
import type { WeatherData } from '../cron/ingest-weather.js';
import type { CityEvent } from '../cron/ingest-events.js';
import type { SafetyReport } from '../cron/ingest-safety.js';
import type { NewsSummary } from '../cron/summarize.js';
import type { PersistedNewsItem } from './writes.js';
import { createLogger } from '../lib/logger.js';
import { z } from 'zod';

const log = createLogger('reads');

/** Wrapper returned by every route-facing read function. */
export type DbResult<T> = { data: T; fetchedAt: Date } | null;

/** Validate JSONB data with a Zod schema. Returns null on failure. */
function validateJsonb<T>(schema: z.ZodType<T>, data: unknown, label: string): T | null {
  const result = schema.safeParse(data);
  if (!result.success) {
    log.warn(`${label}: JSONB validation failed — ${result.error.issues[0]?.message}`);
    return null;
  }
  return result.data;
}

// ---------------------------------------------------------------------------
// Generic snapshot helpers (internal)
// ---------------------------------------------------------------------------

interface SnapshotOpts<T> {
  schema?: z.ZodType<T>;
  maxAgeMs?: number;
}

async function loadSnapshot<T>(
  db: Db,
  cityId: string,
  type: SnapshotType,
  opts?: SnapshotOpts<T>,
): Promise<DbResult<T>> {
  const rows = await db
    .select()
    .from(snapshots)
    .where(and(eq(snapshots.cityId, cityId), eq(snapshots.type, type)))
    .orderBy(desc(snapshots.fetchedAt))
    .limit(1);

  if (rows.length === 0) return null;

  const row = rows[0];

  if (opts?.maxAgeMs && Date.now() - row.fetchedAt.getTime() > opts.maxAgeMs) return null;

  if (opts?.schema) {
    const data = validateJsonb(opts.schema, row.data, type);
    return data ? { data, fetchedAt: row.fetchedAt } : null;
  }

  return { data: row.data as T, fetchedAt: row.fetchedAt };
}

async function loadSnapshotHistory(
  db: Db,
  cityId: string,
  type: SnapshotType,
  sinceDays: number,
): Promise<SnapshotHistoryRow[]> {
  const since = new Date(Date.now() - sinceDays * 86_400_000);
  return db
    .select({ data: snapshots.data, fetchedAt: snapshots.fetchedAt })
    .from(snapshots)
    .where(and(
      eq(snapshots.cityId, cityId),
      eq(snapshots.type, type),
      gte(snapshots.fetchedAt, since),
    ))
    .orderBy(asc(snapshots.fetchedAt));
}

// ---------------------------------------------------------------------------
// Named read wrappers — signatures unchanged for callers
// ---------------------------------------------------------------------------

export async function loadWeather(db: Db, cityId: string): Promise<DbResult<WeatherData>> {
  return loadSnapshot(db, cityId, 'open-meteo', { schema: WeatherDataSchema });
}

export async function loadTransitAlerts(db: Db, cityId: string): Promise<DbResult<TransitAlert[]>> {
  return loadSnapshot(db, cityId, 'vbb-disruptions', { schema: z.array(TransitAlertSchema) });
}

export async function loadWaterLevels(db: Db, cityId: string): Promise<DbResult<WaterLevelData>> {
  const result = await loadSnapshot<{ stations: unknown }>(db, cityId, 'pegelonline');
  if (!result) return null;
  const assembled = { stations: result.data.stations, fetchedAt: result.fetchedAt.toISOString() };
  const data = validateJsonb(WaterLevelDataSchema, assembled, 'pegelonline');
  return data ? { data, fetchedAt: result.fetchedAt } : null;
}

export async function loadAppointments(db: Db, cityId: string): Promise<DbResult<BuergeramtData>> {
  const result = await loadSnapshot<{ services: unknown; bookingUrl: string }>(db, cityId, 'service-berlin');
  if (!result) return null;
  const assembled = {
    services: result.data.services,
    bookingUrl: result.data.bookingUrl,
    fetchedAt: result.fetchedAt.toISOString(),
  };
  const data = validateJsonb(BuergeramtDataSchema, assembled, 'service-berlin');
  return data ? { data, fetchedAt: result.fetchedAt } : null;
}

export async function loadBudget(db: Db, cityId: string): Promise<DbResult<BudgetSummary>> {
  return loadSnapshot(db, cityId, 'berlin-haushalt', { schema: BudgetSummarySchema });
}

/**
 * No age limit: data retention keeps each city's newest row, so a provider
 * outage keeps the last sites on the map, less those that have ended since.
 */
export async function loadConstructionSites(db: Db, cityId: string): Promise<DbResult<ConstructionSite[]>> {
  const result = await loadSnapshot(db, cityId, 'viz-roadworks', { schema: z.array(ConstructionSiteSchema) });
  return result && { data: stillCurrent(result.data, new Date()), fetchedAt: result.fetchedAt };
}

export async function loadTrafficIncidents(db: Db, cityId: string): Promise<DbResult<TrafficIncident[]>> {
  return loadSnapshot(db, cityId, 'tomtom-traffic', { schema: z.array(TrafficIncidentSchema) });
}

export async function loadPharmacies(db: Db, cityId: string): Promise<DbResult<EmergencyPharmacy[]>> {
  return loadSnapshot(db, cityId, 'aponet', { schema: z.array(EmergencyPharmacySchema) });
}

export async function loadAeds(db: Db, cityId: string): Promise<DbResult<AedLocation[]>> {
  return loadSnapshot(db, cityId, 'osm-aeds', { schema: z.array(AedLocationSchema) });
}

export async function loadSocialAtlas(db: Db, cityId: string): Promise<DbResult<unknown>> {
  return loadSnapshot(db, cityId, 'mss-social-atlas');
}

export async function loadWastewater(db: Db, cityId: string): Promise<DbResult<WastewaterSummary>> {
  return loadSnapshot(db, cityId, 'lageso-wastewater', { schema: WastewaterSummarySchema });
}

export async function loadRespiratoryCases(db: Db, cityId: string): Promise<DbResult<RespiratoryCases>> {
  return loadSnapshot(db, cityId, 'rki-ifsg-cases', { schema: RespiratoryCasesSchema });
}

export async function loadBathingSpots(db: Db, cityId: string): Promise<DbResult<BathingSpot[]>> {
  return loadSnapshot(db, cityId, 'lageso-bathing', { schema: z.array(BathingSpotSchema) });
}

export async function loadLaborMarket(db: Db, cityId: string): Promise<DbResult<LaborMarketSummary>> {
  return loadSnapshot(db, cityId, 'ba-labor-market', { schema: LaborMarketSummarySchema });
}

export async function loadPopulationGeojson(db: Db, cityId: string): Promise<DbResult<unknown>> {
  const result = await loadSnapshot<{ geojson: unknown }>(db, cityId, 'afstat-population');
  if (!result) return null;
  return { data: result.data.geojson, fetchedAt: result.fetchedAt };
}

export async function loadPopulationSummary(db: Db, cityId: string): Promise<DbResult<PopulationSummary>> {
  const result = await loadSnapshot<{ summary: unknown }>(db, cityId, 'afstat-population');
  if (!result) return null;
  const data = validateJsonb(PopulationSummarySchema, result.data.summary, 'afstat-population');
  return data ? { data, fetchedAt: result.fetchedAt } : null;
}

export async function loadFeuerwehr(db: Db, cityId: string): Promise<DbResult<FeuerwehrSummary>> {
  return loadSnapshot(db, cityId, 'bf-feuerwehr', { schema: FeuerwehrSummarySchema });
}

export async function loadPollen(db: Db, cityId: string): Promise<DbResult<PollenForecast>> {
  return loadSnapshot(db, cityId, 'dwd-pollen', { schema: PollenForecastSchema, maxAgeMs: 48 * 3600_000 });
}

/** At most 30 minutes old: an older flood class could hide a rising river (the job runs every 5). */
/** At most 2 hours old: an outage list from a stopped job would show lifts long repaired (the job runs every 15 min). */
export async function loadLiftOutages(db: Db, cityId: string): Promise<DbResult<LiftOutageData>> {
  return loadSnapshot(db, cityId, 'kvb-lift-outages', { schema: LiftOutageDataSchema, maxAgeMs: 2 * 3600_000 });
}

/** At most 6 hours old: water warms and cools slowly, and the readings themselves can be a day or two late (the job runs every 15 min). */
export async function loadWaterTemperature(db: Db, cityId: string): Promise<DbResult<WaterTemperatureData>> {
  return loadSnapshot(db, cityId, 'wasserportal-temp', { schema: WaterTemperatureDataSchema, maxAgeMs: 6 * 3600_000 });
}

/** At most 30 minutes old: free spaces change by the minute (the job runs every 5 min, stores every 15). */
export async function loadParking(db: Db, cityId: string): Promise<DbResult<ParkingData>> {
  return loadSnapshot(db, cityId, 'parking', { schema: ParkingDataSchema, maxAgeMs: 30 * 60_000 });
}

/** At most 2 hours old: older counts say nothing about bikes there now (the job runs every 5 min, stores every 30). */
export async function loadBikeSharing(db: Db, cityId: string): Promise<DbResult<BikeSharingData>> {
  return loadSnapshot(db, cityId, 'bike-sharing', { schema: BikeSharingDataSchema, maxAgeMs: 2 * 3600_000 });
}

/** At most 3 hours old: "now" on the electricity tile must not be the morning's mix (the job runs every 15 min). */
export async function loadElectricity(db: Db, cityId: string): Promise<DbResult<ElectricityData>> {
  return loadSnapshot(db, cityId, 'smard-electricity', { schema: ElectricityDataSchema, maxAgeMs: 3 * 3600_000 });
}

/** At most 7 days old: daily values the tile dates itself, but not a stopped job's (it runs twice a day). */
export async function loadSoilMoisture(db: Db, cityId: string): Promise<DbResult<SoilMoistureData>> {
  return loadSnapshot(db, cityId, 'dwd-soil-moisture', { schema: SoilMoistureDataSchema, maxAgeMs: 7 * 24 * 3600_000 });
}

/** At most 6 hours old: older readings no longer describe the air now (the job runs every 30 min). */
export async function loadAirQualityStations(db: Db, cityId: string): Promise<DbResult<AirQualityStation[]>> {
  return loadSnapshot(db, cityId, 'uba-airquality', { schema: AirQualityStationsSchema, maxAgeMs: 6 * 3600_000 });
}

/** At most 2 hours old: statuses change within hours (the job runs every 15 min). */
export async function loadCitizenReports(db: Db, cityId: string): Promise<DbResult<CitizenReportData>> {
  return loadSnapshot(db, cityId, 'open311-reports', { schema: CitizenReportDataSchema, maxAgeMs: 2 * 3600_000 });
}

/** No age limit: the accidents are a year's record, whose newest row retention keeps. */
export async function loadTrafficAccidents(db: Db, cityId: string): Promise<DbResult<TrafficAccidentData>> {
  return loadSnapshot(db, cityId, 'unfallatlas-accidents', { schema: TrafficAccidentDataSchema });
}

/** No age limit and no schema (GeoJSON, like the population layer's): a year's record, whose newest row retention keeps. */
export async function loadCrimeAtlas(db: Db, cityId: string): Promise<DbResult<CrimeAtlasData>> {
  return loadSnapshot<CrimeAtlasData>(db, cityId, 'kriminalitaetsatlas');
}

/** At most 3 hours old: the counts are hourly and a row is stored when a new hour comes in. */
export async function loadTrafficCounts(db: Db, cityId: string): Promise<DbResult<TrafficCountData>> {
  return loadSnapshot(db, cityId, 'traffic-counts', { schema: TrafficCountDataSchema, maxAgeMs: 3 * 3600_000 });
}

/**
 * At most 90 days old: the register is monthly and its CSV can lag a month or
 * two behind (2026-09-01 was still the newest on 2026-11-03), so a weekly job
 * that keeps failing leaves the last edition up for a while, but not for ever.
 */
export async function loadEvChargingRegister(db: Db, cityId: string): Promise<DbResult<EvChargingRegister>> {
  return loadSnapshot(db, cityId, 'bnetza-charging', { schema: EvChargingRegisterSchema, maxAgeMs: 90 * 86_400_000 });
}

/** No age limit: the lists are static, and last month's fountains beat none (the job runs weekly). */
export async function loadHeatRelief(db: Db, cityId: string): Promise<DbResult<HeatReliefData>> {
  return loadSnapshot(db, cityId, 'heat-relief', { schema: HeatReliefDataSchema });
}

/** At most 3 days old: the counts describe one day, and the job runs twice a day. */
export async function loadTelraamCounts(db: Db, cityId: string): Promise<DbResult<TelraamCountsData>> {
  return loadSnapshot(db, cityId, 'telraam-counts', { schema: TelraamCountsDataSchema, maxAgeMs: 3 * 86400_000 });
}

/**
 * No age limit: a final result stands until the next election. The results are
 * validated; the polygons are passed on as stored, as the population ones are.
 */
export async function loadElectionResults(db: Db, cityId: string): Promise<DbResult<{ results: ElectionResults; geojson: unknown }>> {
  const result = await loadSnapshot<{ results: unknown; geojson: unknown }>(db, cityId, 'election-results');
  if (!result) return null;
  const results = validateJsonb(ElectionResultsSchema, result.data.results, 'election-results');
  return results ? { data: { results, geojson: result.data.geojson }, fetchedAt: result.fetchedAt } : null;
}

/** No age limit: hospitals change a few times a year (the job runs weekly). */
export async function loadHospitals(db: Db, cityId: string): Promise<DbResult<HospitalData>> {
  return loadSnapshot(db, cityId, 'hospitals', { schema: HospitalDataSchema });
}

export async function loadFloodStatus(db: Db, cityId: string): Promise<DbResult<FloodStatus>> {
  return loadSnapshot(db, cityId, 'lhp-flood', { schema: FloodStatusSchema, maxAgeMs: 30 * 60_000 });
}

export async function loadNoiseSensors(db: Db, cityId: string): Promise<DbResult<NoiseSensor[]>> {
  return loadSnapshot(db, cityId, 'sc-dnms', { schema: z.array(NoiseSensorSchema), maxAgeMs: 2 * 3600_000 });
}

export async function loadCouncilMeetings(db: Db, cityId: string): Promise<DbResult<CouncilMeeting[]>> {
  return loadSnapshot(db, cityId, 'oparl-meetings', { schema: z.array(CouncilMeetingSchema), maxAgeMs: 48 * 3600_000 });
}

export async function loadNinaWarnings(db: Db, cityId: string): Promise<DbResult<NinaWarning[]>> {
  return loadSnapshot(db, cityId, 'bbk-nina', { schema: z.array(NinaWarningSchema), maxAgeMs: 3 * 3600_000 });
}

/**
 * Oldest stored air-quality grid that the route fallback and cache warming
 * serve. The retention job deletes `aqi-grid` rows past this age, since no
 * reader uses them.
 */
export const AQ_GRID_MAX_AGE_MS = 6 * 3600_000;

/**
 * The last stored grid. It holds the Sensor.Community points only: the
 * ingestion keeps WAQI stations in the cache and never stores them.
 */
export async function loadAirQualityGrid(db: Db, cityId: string): Promise<DbResult<AirQualityGridPoint[]>> {
  return loadSnapshot(db, cityId, 'aqi-grid', { schema: z.array(z.object({
    lat: z.number(),
    lon: z.number(),
    europeanAqi: z.number(),
    station: z.string(),
    url: z.string().optional(),
  })), maxAgeMs: AQ_GRID_MAX_AGE_MS });
}

export async function loadPoliticalDistricts(
  db: Db,
  cityId: string,
  level: string,
): Promise<DbResult<PoliticalDistrict[]>> {
  return loadSnapshot(db, cityId, `abgwatch-${level}` as SnapshotType, { schema: z.array(PoliticalDistrictSchema) });
}

export async function loadPoliticalVotes(db: Db, cityId: string): Promise<DbResult<PoliticalVote[]>> {
  return loadSnapshot(db, cityId, 'abgwatch-votes', { schema: z.array(PoliticalVoteSchema) });
}

export async function loadPoliticalFetchedAt(
  db: Db,
  cityId: string,
  level: string,
): Promise<Date | null> {
  const rows = await db
    .select({ fetchedAt: snapshots.fetchedAt })
    .from(snapshots)
    .where(and(
      eq(snapshots.cityId, cityId),
      eq(snapshots.type, `abgwatch-${level}`),
    ))
    .orderBy(desc(snapshots.fetchedAt))
    .limit(1);

  if (rows.length === 0) return null;
  return rows[0].fetchedAt;
}

// ---------------------------------------------------------------------------
// Non-snapshot tables (unchanged)
// ---------------------------------------------------------------------------

function eventFromRow(row: typeof events.$inferSelect): CityEvent {
  return {
    id: row.hash,
    title: row.title,
    venue: row.venue ?? undefined,
    date: row.date.toISOString(),
    endDate: row.endDate?.toISOString(),
    category: (row.category as CityEvent['category']) ?? 'other',
    url: row.url ?? '',
    description: row.description ?? undefined,
    free: row.free ?? undefined,
    source: (row.source as CityEvent['source']) ?? 'kulturdaten',
    price: row.price ?? undefined,
    bookingUrl: row.bookingUrl ?? undefined,
  };
}

export async function loadEvents(db: Db, cityId: string): Promise<DbResult<CityEvent[]>> {
  // Upcoming only: past rows linger until data retention removes them, and
  // Hamburg's ~2,200 HHT rows a day would otherwise fill the limit with them
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.cityId, cityId), gte(events.date, new Date())))
    .orderBy(events.date)
    .limit(500);

  if (rows.length === 0) return null;

  const newest = rows.reduce((max, r) => r.fetchedAt > max ? r.fetchedAt : max, rows[0]!.fetchedAt);
  // Safety net: discard data older than 48h (events cron runs every 6h)
  if (Date.now() - newest.getTime() > 48 * 60 * 60 * 1000) return null;

  return { data: rows.map(eventFromRow), fetchedAt: newest };
}

/**
 * One source's upcoming events and when it was last fetched (the newest row's
 * fetchedAt), so a source fetched less often than the job runs (HHT, daily)
 * can serve its saved rows in between.
 */
export async function loadLatestEventBatch(db: Db, cityId: string, source: CityEvent['source']): Promise<DbResult<CityEvent[]>> {
  const [latest] = await db
    .select({ fetchedAt: events.fetchedAt })
    .from(events)
    .where(and(eq(events.cityId, cityId), eq(events.source, source)))
    .orderBy(desc(events.fetchedAt))
    .limit(1);
  if (!latest) return null;

  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.cityId, cityId), eq(events.source, source), gte(events.date, new Date())))
    .orderBy(events.date);
  return { data: rows.map(eventFromRow), fetchedAt: latest.fetchedAt };
}

export interface SafetyGeoState {
  /** Reports that already have coordinates. */
  coords: Map<string, { lat: number; lon: number; label?: string }>;
  /** Reports a successful LLM pass left without coordinates — not to be re-sent. */
  attempted: Set<string>;
}

/**
 * Load the stored location state for specific safety report hashes (cron dedup).
 */
export async function loadSafetyGeoState(
  db: Db,
  cityId: string,
  hashes: string[],
): Promise<SafetyGeoState> {
  const state: SafetyGeoState = { coords: new Map(), attempted: new Set() };
  if (hashes.length === 0) return state;

  const rows = await db
    .select({
      hash: safetyReports.hash,
      lat: safetyReports.lat,
      lon: safetyReports.lon,
      locationLabel: safetyReports.locationLabel,
      geoAttempted: safetyReports.geoAttempted,
    })
    .from(safetyReports)
    .where(and(eq(safetyReports.cityId, cityId), inArray(safetyReports.hash, hashes)));

  for (const row of rows) {
    if (row.lat != null && row.lon != null) {
      state.coords.set(row.hash, { lat: row.lat, lon: row.lon, label: row.locationLabel ?? undefined });
    } else if (row.geoAttempted) {
      state.attempted.add(row.hash);
    }
  }
  return state;
}

export async function loadSafetyReports(db: Db, cityId: string): Promise<DbResult<SafetyReport[]>> {
  const rows = await db
    .select()
    .from(safetyReports)
    .where(eq(safetyReports.cityId, cityId))
    .orderBy(desc(safetyReports.publishedAt))
    .limit(200);

  if (rows.length === 0) return null;

  const newest = rows.reduce((max, r) => r.fetchedAt > max ? r.fetchedAt : max, rows[0]!.fetchedAt);
  return {
    data: rows.map((row) => ({
      id: row.hash,
      title: row.title,
      description: row.description ?? '',
      publishedAt: row.publishedAt?.toISOString() ?? '',
      url: row.url ?? '',
      district: row.district ?? undefined,
      location: row.lat != null && row.lon != null
        ? { lat: row.lat, lon: row.lon, label: row.locationLabel ?? undefined }
        : undefined,
    })),
    fetchedAt: newest,
  };
}

export async function loadNewsItems(db: Db, cityId: string): Promise<DbResult<PersistedNewsItem[]>> {
  const rows = await db
    .select()
    .from(newsItems)
    .where(and(
      eq(newsItems.cityId, cityId),
      eq(newsItems.relevantToCity, true),
    ))
    .orderBy(desc(newsItems.publishedAt))
    .limit(200);

  if (rows.length === 0) return null;

  const newest = rows.reduce((max, r) => r.fetchedAt > max ? r.fetchedAt : max, rows[0]!.fetchedAt);
  return {
    data: rows.map((row) => ({
      id: row.hash,
      title: row.title,
      url: row.url,
      publishedAt: row.publishedAt?.toISOString() ?? '',
      sourceName: row.sourceName,
      sourceUrl: row.sourceUrl,
      description: row.description ?? undefined,
      category: row.category,
      tier: row.tier,
      lang: row.lang,
      location: row.lat != null && row.lon != null
        ? { lat: row.lat, lon: row.lon, label: row.locationLabel ?? undefined }
        : undefined,
      assessment: row.relevantToCity != null
        ? { relevant_to_city: row.relevantToCity, importance: row.importance ?? undefined, category: row.category }
        : undefined,
    })),
    fetchedAt: newest,
  };
}

/**
 * Load assessed news items by hash for the cron prior-assessment map.
 * Only fetches the specific items we need (by hash), so no items are missed.
 * Unlike loadNewsItems, this does NOT filter out relevant_to_city = false.
 */
export async function loadAllNewsAssessments(db: Db, cityId: string, hashes?: string[]): Promise<PersistedNewsItem[] | null> {
  const conditions = [eq(newsItems.cityId, cityId)];
  if (hashes && hashes.length > 0) {
    conditions.push(inArray(newsItems.hash, hashes));
  }

  const rows = await db
    .select()
    .from(newsItems)
    .where(and(...conditions));

  if (rows.length === 0) return null;

  return rows.map((row) => ({
    id: row.hash,
    title: row.title,
    url: row.url,
    publishedAt: row.publishedAt?.toISOString() ?? '',
    sourceName: row.sourceName,
    sourceUrl: row.sourceUrl,
    description: row.description ?? undefined,
    category: row.category,
    tier: row.tier,
    lang: row.lang,
    location: row.lat != null && row.lon != null
      ? { lat: row.lat, lon: row.lon, label: row.locationLabel ?? undefined }
      : undefined,
    assessment: row.relevantToCity != null
      ? { relevant_to_city: row.relevantToCity, importance: row.importance ?? undefined, category: row.category }
      : undefined,
  }));
}

export async function loadSummary(db: Db, cityId: string): Promise<DbResult<NewsSummary & { headlineHash: string }>> {
  // Load most recent rows — enough to cover all language variants from the latest batch
  const rows = await db
    .select()
    .from(aiSummaries)
    .where(eq(aiSummaries.cityId, cityId))
    .orderBy(desc(aiSummaries.generatedAt))
    .limit(10);

  if (rows.length === 0) return null;

  // Group by the most recent generation timestamp
  const latestTs = rows[0].generatedAt.getTime();
  const latestRows = rows.filter((r) => r.generatedAt.getTime() === latestTs);

  const briefings: Record<string, string> = {};
  for (const row of latestRows) {
    briefings[row.lang] = row.summary;
  }

  return {
    data: {
      briefings,
      generatedAt: rows[0].generatedAt.toISOString(),
      headlineCount: 0,
      cached: true,
      model: rows[0].model,
      headlineHash: rows[0].headlineHash,
    },
    fetchedAt: rows[0].generatedAt,
  };
}

// ---------------------------------------------------------------------------
// Geocode lookups (unchanged)
// ---------------------------------------------------------------------------

export interface GeocodeLookupRow extends GeocodeResult {
  provider: string;
}

export async function loadGeocodeLookup(db: Db, query: string): Promise<GeocodeLookupRow | null> {
  const rows = await db
    .select()
    .from(geocodeLookups)
    .where(eq(geocodeLookups.query, query))
    .limit(1);

  if (rows.length === 0) return null;

  const row = rows[0];
  return {
    lat: row.lat,
    lon: row.lon,
    displayName: row.displayName,
    provider: row.provider,
  };
}

export async function loadAllGeocodeLookups(db: Db): Promise<(GeocodeLookupRow & { query: string })[]> {
  const rows = await db.select().from(geocodeLookups);
  return rows.map((row) => ({
    query: row.query,
    lat: row.lat,
    lon: row.lon,
    displayName: row.displayName,
    provider: row.provider,
  }));
}

/* ── Historical time-series queries ─────────────────────────────── */

/** Snapshot rows of one type, oldest first, as the history readers get them. */
export type SnapshotHistoryRow = { data: unknown; fetchedAt: Date };

/**
 * Load temperature history from weather snapshots.
 * Returns one point per snapshot (each cron run = ~30min resolution).
 */
export async function loadWeatherHistory(
  db: Db,
  cityId: string,
  sinceDays: number,
): Promise<HistoryPoint[]> {
  return weatherHistoryPoints(await loadSnapshotHistory(db, cityId, 'open-meteo', sinceDays));
}

/** One point per weather snapshot: its current temperature. */
export function weatherHistoryPoints(rows: SnapshotHistoryRow[]): HistoryPoint[] {
  return rows
    .map((r) => {
      const d = r.data as { current?: { temp?: number } } | null;
      const temp = d?.current?.temp;
      if (typeof temp !== 'number') return null;
      return { timestamp: r.fetchedAt.toISOString(), value: temp };
    })
    .filter((p): p is HistoryPoint => p !== null);
}

/**
 * Load water level history for all stations.
 * Returns one point per snapshot with the average level across stations.
 */
export async function loadWaterLevelHistory(
  db: Db,
  cityId: string,
  sinceDays: number,
): Promise<HistoryPoint[]> {
  return waterLevelHistoryPoints(await loadSnapshotHistory(db, cityId, 'pegelonline', sinceDays));
}

/** One point per water-level snapshot: the mean level of its stations. */
export function waterLevelHistoryPoints(rows: SnapshotHistoryRow[]): HistoryPoint[] {
  return rows
    .map((r) => {
      const d = r.data as { stations?: Array<{ currentLevel?: number }> } | null;
      const stations = d?.stations;
      if (!Array.isArray(stations) || stations.length === 0) return null;
      const levels = stations.map((s) => s.currentLevel).filter((l): l is number => typeof l === 'number');
      if (levels.length === 0) return null;
      const avg = levels.reduce((a, b) => a + b, 0) / levels.length;
      return { timestamp: r.fetchedAt.toISOString(), value: Math.round(avg) };
    })
    .filter((p): p is HistoryPoint => p !== null);
}

/**
 * Load labor market unemployment rate history.
 * Returns one point per snapshot (monthly resolution).
 */
export async function loadLaborMarketHistory(
  db: Db,
  cityId: string,
  sinceDays: number,
): Promise<HistoryPoint[]> {
  return laborMarketHistoryPoints(await loadSnapshotHistory(db, cityId, 'ba-labor-market', sinceDays));
}

/** One point per report month: the newest snapshot's unemployment rate. */
export function laborMarketHistoryPoints(rows: SnapshotHistoryRow[]): HistoryPoint[] {
  // Deduplicate by reportMonth — keep latest snapshot per month
  const byMonth = new Map<string, HistoryPoint>();
  for (const r of rows) {
    const d = r.data as { unemploymentRate?: number; reportMonth?: string } | null;
    if (!d || typeof d.unemploymentRate !== 'number') continue;
    const month = d.reportMonth ?? r.fetchedAt.toISOString().slice(0, 7);
    byMonth.set(month, { timestamp: r.fetchedAt.toISOString(), value: d.unemploymentRate });
  }
  return [...byMonth.values()];
}

export type { GeocodeResult };

/**
 * DB write functions.
 * All writes INSERT new rows (no delete) to preserve historical data.
 * A daily cleanup cron removes rows older than the retention period.
 * Hash-keyed tables (news, events, safety) use UPSERT to avoid duplicates.
 */

import { sql } from 'drizzle-orm';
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
import type { NinaWarning, PoliticalDistrict, WaterLevelData, BuergeramtData, BudgetSummary, ConstructionSite, TrafficIncident, EmergencyPharmacy, AedLocation, WastewaterSummary, BathingSpot, LaborMarketSummary, PopulationSummary, FeuerwehrSummary, PollenForecast, NoiseSensor, CouncilMeeting, TransitAlert, FloodStatus, LiftOutageData, CitizenReportData, AirQualityStation, BikeSharingData, TrafficCountData, TrafficAccidentData, ElectricityData, SoilMoistureData, RespiratoryCases } from '@city-monitor/shared';
import type { PoliticalVote, CrimeAtlasData } from '@city-monitor/shared';
import type { HeatReliefData } from '@city-monitor/shared';
import type { TelraamCountsData } from '@city-monitor/shared';
import type { ParkingData, WaterTemperatureData } from '@city-monitor/shared';
import type { ElectionResults } from '@city-monitor/shared';
import type { HospitalData } from '@city-monitor/shared';
import type { GeocodeResult } from '../lib/geocode.js';
import type { EvChargingRegister } from '../lib/ev-charging.js';
import type { WeatherData } from '../cron/ingest-weather.js';
import type { CityEvent } from '../cron/ingest-events.js';
import type { SafetyReport } from '../cron/ingest-safety.js';
import type { NewsItem } from '../cron/ingest-feeds.js';
import type { AirQualityGridPoint } from '@city-monitor/shared';

export interface NewsItemAssessment {
  relevant_to_city?: boolean;
  importance?: number;
  category?: string;
}

export type PersistedNewsItem = NewsItem & { assessment?: NewsItemAssessment };

// ---------------------------------------------------------------------------
// Generic snapshot helper
// ---------------------------------------------------------------------------

async function saveSnapshot(db: Db, cityId: string, type: SnapshotType, data: unknown): Promise<void> {
  if (data == null) return;                 // guard: skip insert for null/undefined
  await db.insert(snapshots).values({ cityId, type, data });
}

// ---------------------------------------------------------------------------
// Snapshot tables — INSERT only, no delete
// ---------------------------------------------------------------------------

export async function saveWeather(db: Db, cityId: string, data: WeatherData): Promise<void> {
  await saveSnapshot(db, cityId, 'open-meteo', {
    current: data.current,
    hourly: data.hourly,
    daily: data.daily,
    alerts: data.alerts ?? [],
    ...(data.dwdUv ? { dwdUv: data.dwdUv } : {}),
  });
}

export async function saveWaterLevels(db: Db, cityId: string, data: WaterLevelData): Promise<void> {
  await saveSnapshot(db, cityId, 'pegelonline', { stations: data.stations });
}

export async function saveAppointments(db: Db, cityId: string, data: BuergeramtData): Promise<void> {
  await saveSnapshot(db, cityId, 'service-berlin', { services: data.services, bookingUrl: data.bookingUrl });
}

export async function saveBudget(db: Db, cityId: string, data: BudgetSummary): Promise<void> {
  await saveSnapshot(db, cityId, 'berlin-haushalt', data);
}

export async function saveConstructionSites(db: Db, cityId: string, sites: ConstructionSite[]): Promise<void> {
  await saveSnapshot(db, cityId, 'viz-roadworks', sites);
}

export async function saveTrafficIncidents(db: Db, cityId: string, incidents: TrafficIncident[]): Promise<void> {
  await saveSnapshot(db, cityId, 'tomtom-traffic', incidents);
}

export async function savePharmacies(db: Db, cityId: string, pharmacies: EmergencyPharmacy[]): Promise<void> {
  await saveSnapshot(db, cityId, 'aponet', pharmacies);
}

export async function saveAeds(db: Db, cityId: string, locations: AedLocation[]): Promise<void> {
  await saveSnapshot(db, cityId, 'osm-aeds', locations);
}

export async function saveSocialAtlas(db: Db, cityId: string, geojson: unknown): Promise<void> {
  await saveSnapshot(db, cityId, 'mss-social-atlas', geojson);
}

export async function saveWastewater(db: Db, cityId: string, data: WastewaterSummary): Promise<void> {
  await saveSnapshot(db, cityId, 'lageso-wastewater', data);
}

export async function saveRespiratoryCases(db: Db, cityId: string, data: RespiratoryCases): Promise<void> {
  await saveSnapshot(db, cityId, 'rki-ifsg-cases', data);
}

export async function saveBathingSpots(db: Db, cityId: string, spots: BathingSpot[]): Promise<void> {
  await saveSnapshot(db, cityId, 'lageso-bathing', spots);
}

export async function saveLaborMarket(db: Db, cityId: string, data: LaborMarketSummary): Promise<void> {
  await saveSnapshot(db, cityId, 'ba-labor-market', data);
}

export async function savePopulation(db: Db, cityId: string, geojson: unknown, summary: PopulationSummary): Promise<void> {
  await saveSnapshot(db, cityId, 'afstat-population', { geojson, summary });
}

export async function saveFeuerwehr(db: Db, cityId: string, data: FeuerwehrSummary): Promise<void> {
  await saveSnapshot(db, cityId, 'bf-feuerwehr', data);
}

export async function savePollen(db: Db, cityId: string, data: PollenForecast): Promise<void> {
  await saveSnapshot(db, cityId, 'dwd-pollen', data);
}

export async function saveLiftOutages(db: Db, cityId: string, data: LiftOutageData): Promise<void> {
  await saveSnapshot(db, cityId, 'kvb-lift-outages', data);
}

export async function saveWaterTemperature(db: Db, cityId: string, data: WaterTemperatureData): Promise<void> {
  await saveSnapshot(db, cityId, 'wasserportal-temp', data);
}

export async function saveParking(db: Db, cityId: string, data: ParkingData): Promise<void> {
  await saveSnapshot(db, cityId, 'parking', data);
}

export async function saveBikeSharing(db: Db, cityId: string, data: BikeSharingData): Promise<void> {
  await saveSnapshot(db, cityId, 'bike-sharing', data);
}

export async function saveElectricity(db: Db, cityId: string, data: ElectricityData): Promise<void> {
  await saveSnapshot(db, cityId, 'smard-electricity', data);
}

export async function saveSoilMoisture(db: Db, cityId: string, data: SoilMoistureData): Promise<void> {
  await saveSnapshot(db, cityId, 'dwd-soil-moisture', data);
}

export async function saveAirQualityStations(db: Db, cityId: string, data: AirQualityStation[]): Promise<void> {
  await saveSnapshot(db, cityId, 'uba-airquality', data);
}

export async function saveCitizenReports(db: Db, cityId: string, data: CitizenReportData): Promise<void> {
  await saveSnapshot(db, cityId, 'open311-reports', data);
}

export async function saveTrafficAccidents(db: Db, cityId: string, data: TrafficAccidentData): Promise<void> {
  await saveSnapshot(db, cityId, 'unfallatlas-accidents', data);
}

export async function saveCrimeAtlas(db: Db, cityId: string, data: CrimeAtlasData): Promise<void> {
  await saveSnapshot(db, cityId, 'kriminalitaetsatlas', data);
}

export async function saveTrafficCounts(db: Db, cityId: string, data: TrafficCountData): Promise<void> {
  await saveSnapshot(db, cityId, 'traffic-counts', data);
}

export async function saveEvChargingRegister(db: Db, cityId: string, data: EvChargingRegister): Promise<void> {
  await saveSnapshot(db, cityId, 'bnetza-charging', data);
}

export async function saveHeatRelief(db: Db, cityId: string, data: HeatReliefData): Promise<void> {
  await saveSnapshot(db, cityId, 'heat-relief', data);
}

export async function saveTelraamCounts(db: Db, cityId: string, data: TelraamCountsData): Promise<void> {
  await saveSnapshot(db, cityId, 'telraam-counts', data);
}

export async function saveElectionResults(db: Db, cityId: string, data: { results: ElectionResults; geojson: unknown }): Promise<void> {
  await saveSnapshot(db, cityId, 'election-results', data);
}

export async function saveHospitals(db: Db, cityId: string, data: HospitalData): Promise<void> {
  await saveSnapshot(db, cityId, 'hospitals', data);
}

export async function saveFloodStatus(db: Db, cityId: string, data: FloodStatus): Promise<void> {
  await saveSnapshot(db, cityId, 'lhp-flood', data);
}

export async function saveNoiseSensors(db: Db, cityId: string, data: NoiseSensor[]): Promise<void> {
  await saveSnapshot(db, cityId, 'sc-dnms', data);
}

export async function saveCouncilMeetings(db: Db, cityId: string, meetings: CouncilMeeting[]): Promise<void> {
  await saveSnapshot(db, cityId, 'oparl-meetings', meetings);
}

// ---------------------------------------------------------------------------
// Multi-row/UPSERT tables → now stored as JSONB snapshot arrays
// ---------------------------------------------------------------------------

/** An empty list is stored too: it says the last run that counted as a check found no disruptions (see ingest-transit.ts). */
export async function saveTransitAlerts(db: Db, cityId: string, alerts: TransitAlert[]): Promise<void> {
  await saveSnapshot(db, cityId, 'vbb-disruptions', alerts);
}

/** An empty list is stored too: it says the last successful run found no warnings (see ingest-nina.ts). */
export async function saveNinaWarnings(db: Db, cityId: string, warnings: NinaWarning[]): Promise<void> {
  await saveSnapshot(db, cityId, 'bbk-nina', warnings);
}

export async function saveAirQualityGrid(db: Db, cityId: string, points: AirQualityGridPoint[]): Promise<void> {
  if (points.length === 0) return;
  await saveSnapshot(db, cityId, 'aqi-grid', points);
}

export async function savePoliticalDistricts(
  db: Db,
  cityId: string,
  level: string,
  districts: PoliticalDistrict[],
): Promise<void> {
  await saveSnapshot(db, cityId, `abgwatch-${level}` as SnapshotType, districts);
}

export async function savePoliticalVotes(db: Db, cityId: string, votes: PoliticalVote[]): Promise<void> {
  await saveSnapshot(db, cityId, 'abgwatch-votes', votes);
}

// ---------------------------------------------------------------------------
// AI Summaries (kept as-is)
// ---------------------------------------------------------------------------

export async function saveSummary(
  db: Db,
  cityId: string,
  lang: string,
  summary: { briefing: string; headlineCount: number; headlineHash: string },
  model: string,
  tokens: { input: number; output: number },
  generatedAt?: Date,
): Promise<void> {
  await db.insert(aiSummaries).values({
    cityId,
    lang,
    headlineHash: summary.headlineHash,
    summary: summary.briefing,
    model,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    ...(generatedAt ? { generatedAt } : {}),
  });
}

// ---------------------------------------------------------------------------
// Hash-keyed tables — UPSERT (ON CONFLICT DO UPDATE)
// ---------------------------------------------------------------------------

export async function saveNewsItems(db: Db, cityId: string, items: PersistedNewsItem[]): Promise<void> {
  if (items.length === 0) return;
  await db.insert(newsItems).values(
    items.map((item) => ({
      cityId,
      hash: item.id,
      title: item.title,
      url: item.url,
      publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
      sourceName: item.sourceName,
      sourceUrl: item.sourceUrl,
      description: item.description ?? null,
      category: item.category,
      tier: item.tier,
      lang: item.lang,
      relevantToCity: item.assessment?.relevant_to_city ?? null,
      importance: item.assessment?.importance ?? null,
      lat: item.location?.lat ?? null,
      lon: item.location?.lon ?? null,
      locationLabel: item.location?.label ?? null,
    })),
  ).onConflictDoUpdate({
    target: [newsItems.cityId, newsItems.hash],
    set: {
      // Follows the feed, and clears the text of a row from a feed whose text
      // is no longer stored (`storeText: false`) the next time it is seen
      description: sql`excluded.description`,
      category: sql`excluded.category`,
      relevantToCity: sql`excluded.relevant_to_city`,
      importance: sql`excluded.importance`,
      lat: sql`excluded.lat`,
      lon: sql`excluded.lon`,
      locationLabel: sql`excluded.location_label`,
      fetchedAt: sql`now()`,
    },
  });
}

/** Rows per INSERT: HHT alone brings about 2,200 events, and each row is 14 parameters. */
const EVENTS_PER_INSERT = 500;

export async function saveEvents(db: Db, cityId: string, _source: string, items: CityEvent[]): Promise<void> {
  if (items.length === 0) return;
  // Deduplicate by event id to avoid ON CONFLICT hitting the same row twice
  const unique = [...new Map(items.map((e) => [e.id, e])).values()];
  for (let i = 0; i < unique.length; i += EVENTS_PER_INSERT) {
    await db.insert(events).values(
      unique.slice(i, i + EVENTS_PER_INSERT).map((e) => ({
        cityId,
        title: e.title,
        venue: e.venue ?? null,
        date: new Date(e.date),
        endDate: e.endDate ? new Date(e.endDate) : null,
        category: e.category,
        url: e.url,
        description: e.description ?? null,
        free: e.free ?? null,
        hash: e.id,
        source: e.source,
        price: e.price ?? null,
        bookingUrl: e.bookingUrl ?? null,
      })),
    ).onConflictDoUpdate({
      target: [events.cityId, events.hash],
      // Everything a source may correct between fetches
      set: {
        title: sql`excluded.title`,
        venue: sql`excluded.venue`,
        date: sql`excluded.date`,
        endDate: sql`excluded.end_date`,
        category: sql`excluded.category`,
        url: sql`excluded.url`,
        description: sql`excluded.description`,
        free: sql`excluded.free`,
        price: sql`excluded.price`,
        bookingUrl: sql`excluded.booking_url`,
        fetchedAt: sql`now()`,
      },
    });
  }
}

/**
 * @param geoAttempted hashes whose LLM location pass is done without a result.
 *   The marker is persisted here only — it stays out of `SafetyReport`, so it
 *   never reaches the cache or the API.
 */
export async function saveSafetyReports(
  db: Db,
  cityId: string,
  reports: SafetyReport[],
  geoAttempted: ReadonlySet<string> = new Set(),
): Promise<void> {
  if (reports.length === 0) return;
  await db.insert(safetyReports).values(
    reports.map((r) => ({
      cityId,
      title: r.title,
      description: r.description || null,
      publishedAt: r.publishedAt ? new Date(r.publishedAt) : null,
      url: r.url,
      district: r.district ?? null,
      lat: r.location?.lat ?? null,
      lon: r.location?.lon ?? null,
      locationLabel: r.location?.label ?? null,
      geoAttempted: geoAttempted.has(r.id),
      hash: r.id,
    })),
  ).onConflictDoUpdate({
    target: [safetyReports.cityId, safetyReports.hash],
    set: {
      description: sql`excluded.description`,
      district: sql`excluded.district`,
      lat: sql`excluded.lat`,
      lon: sql`excluded.lon`,
      locationLabel: sql`excluded.location_label`,
      geoAttempted: sql`excluded.geo_attempted`,
      fetchedAt: sql`now()`,
    },
  });
}

// ---------------------------------------------------------------------------
// Geocode lookups (kept as-is)
// ---------------------------------------------------------------------------

export async function saveGeocodeLookup(
  db: Db,
  query: string,
  result: GeocodeResult,
  provider: string,
): Promise<void> {
  await db
    .insert(geocodeLookups)
    .values({
      query,
      lat: result.lat,
      lon: result.lon,
      displayName: result.displayName,
      provider,
    })
    .onConflictDoNothing({ target: geocodeLookups.query });
}

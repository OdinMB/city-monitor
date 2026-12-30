import { resolveApiBase } from './api-base.js';
import { fetchJson } from './fetch-json.js';
import { previewHeaders } from './preview-token.js';

/** Every API request starts here: '/api', or VITE_API_BASE in a production build (lib/api-base.ts). */
export const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE);

// Re-export all shared types for backward compatibility
export type {
  WeatherData, ApiResponse, HistoryPoint, NewsItem, NewsDigest,
  CityEvent, SafetyReport, AirQualityGridPoint, ConstructionSite,
  WaterLevelData, WaterLevelStation, AedLocation, BathingSpot,
  BudgetSummary, BudgetAreaSummary, BudgetCategoryAmount,
  BuergeramtData, BuergeramtService, SocialAtlasFeatureProps,
  LaborMarketSummary, WastewaterSummary, WastewaterPathogen,
  RespiratoryCases, RespiratoryCaseSeries,
  PopulationFeatureProps, PopulationSummary, FeuerwehrSummary,
  FeuerwehrMonthData, PollenForecast, PollenType, PollenIntensity,
  PollenTypeForecast, NoiseSensor, CouncilMeeting, NinaWarning,
  TrafficIncident, EmergencyPharmacy, Representative, PoliticalDistrict,
  TransitAlert, AirQuality, BootstrapData, NewsSummaryData,
  FloodStatus, FloodGauge, FloodAlert, FloodClass, LiftOutage, LiftOutageData,
  BikeStation, BikeSharingData,
  ElectricityData, ElectricityMix, GenerationKind, GridPoint, GridSignal, ControlArea,
  SoilMoistureData, SoilMoistureDay, SoilMoistureStation, TreeWateringPeriod, TreeWateringSummary,
  AirQualityStation, UbaAirIndex,
  CitizenReport, CitizenReportData, CitizenReportGroup, CitizenReportStatus,
  TrafficAccident, TrafficAccidentData, AccidentSeverity,
  CrimeAtlasData, CrimeAreaProps, CrimeIndicator,
  TrafficCountMode, TrafficCountSite, TrafficCountData,
  EvChargingData, EvChargingStation, EvLivePoint, EvPlug, EvPointStatus,
  ElectionResults, ElectionAreaResult, ElectionShare, ElectionFeatureProps, ElectionKind, ElectionAreaLevel,
} from '@city-monitor/shared';
export type { TelraamCountsData, TelraamSegmentCount, TelraamDayCounts } from '@city-monitor/shared';
import type { TelraamCountsData } from '@city-monitor/shared';
export type { WaterTemperatureStation, WaterTemperatureData, ParkingFacility, ParkingData } from '@city-monitor/shared';
import type { ParkingData, WaterTemperatureData } from '@city-monitor/shared';

// Import types used locally in api object definitions
import type {
  WeatherData, ApiResponse, HistoryPoint, NewsDigest,
  CityEvent, SafetyReport, AirQualityGridPoint, ConstructionSite,
  WaterLevelData, AedLocation, BathingSpot, BudgetSummary,
  BuergeramtData, LaborMarketSummary, WastewaterSummary, RespiratoryCases,
  PopulationSummary, FeuerwehrSummary, PollenForecast, NoiseSensor,
  CouncilMeeting, NinaWarning, TrafficIncident, EmergencyPharmacy,
  PoliticalDistrict, TransitAlert, AirQuality, BootstrapData,
  NewsSummaryData, FloodStatus, LiftOutageData, CitizenReportData, AirQualityStation, BikeSharingData, TrafficAccidentData, TrafficCountData, ElectricityData, SoilMoistureData,
  ElectionResults,
} from '@city-monitor/shared';
import type { EvChargingData } from '@city-monitor/shared';
import type { CrimeAtlasData } from '@city-monitor/shared';
export type { PoliticalVote, VoteChoice, VoteCounts } from '@city-monitor/shared';
import type { PoliticalVote } from '@city-monitor/shared';
export type { HeatReliefData, HeatReliefPlace, HeatReliefKind, DwdHeatTrend } from '@city-monitor/shared';
import type { HeatReliefData } from '@city-monitor/shared';
export type { Hospital, HospitalData, HospitalTier } from '@city-monitor/shared';
import type { HospitalData } from '@city-monitor/shared';

/** The levels `GET /api/:city/political/:level` serves (packages/server/src/routes/political.ts). */
export type PoliticalLevel = 'bundestag' | 'state' | 'bezirke' | 'mayor' | 'state-bezirke';

// Every getter takes React Query's `signal` last, so a cancelled query aborts its request
export const api = {
  // The two requests that return events carry the HHT preview token, if the tab has one
  getBootstrap: (city: string, signal?: AbortSignal) => fetchJson<BootstrapData>(`${API_BASE}/${city}/bootstrap`, { headers: previewHeaders(), signal }),
  getNewsDigest: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<NewsDigest>>(`${API_BASE}/${city}/news/digest`, { signal }),
  getNewsSummary: (city: string, lang?: string, signal?: AbortSignal) => fetchJson<ApiResponse<NewsSummaryData>>(`${API_BASE}/${city}/news/summary${lang ? `?lang=${lang}` : ''}`, { signal }),
  getWeather: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<WeatherData>>(`${API_BASE}/${city}/weather`, { signal }),
  getTransit: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<TransitAlert[]>>(`${API_BASE}/${city}/transit`, { signal }),
  getEvents: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<CityEvent[]>>(`${API_BASE}/${city}/events`, { headers: previewHeaders(), signal }),
  getSafety: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<SafetyReport[]>>(`${API_BASE}/${city}/safety`, { signal }),
  getNina: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<NinaWarning[]>>(`${API_BASE}/${city}/nina`, { signal }),
  getAirQuality: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<AirQuality | null>>(`${API_BASE}/${city}/air-quality`, { signal }),
  getAirQualityGrid: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<AirQualityGridPoint[]>>(`${API_BASE}/${city}/air-quality/grid`, { signal }),
  getAirQualityStations: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<AirQualityStation[] | null>>(`${API_BASE}/${city}/air-quality/stations`, { signal }),
  getPharmacies: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<EmergencyPharmacy[]>>(`${API_BASE}/${city}/pharmacies`, { signal }),
  getTraffic: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<TrafficIncident[]>>(`${API_BASE}/${city}/traffic`, { signal }),
  getConstruction: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<ConstructionSite[]>>(`${API_BASE}/${city}/construction`, { signal }),
  getAeds: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<AedLocation[]>>(`${API_BASE}/${city}/aeds`, { signal }),
  getBathing: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<BathingSpot[]>>(`${API_BASE}/${city}/bathing`, { signal }),
  getWaterLevels: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<WaterLevelData>>(`${API_BASE}/${city}/water-levels`, { signal }),
  getFloodStatus: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<FloodStatus | null>>(`${API_BASE}/${city}/flood-status`, { signal }),
  getParking: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<ParkingData | null>>(`${API_BASE}/${city}/parking`, { signal }),
  getWaterTemperature: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<WaterTemperatureData | null>>(`${API_BASE}/${city}/water-temperature`, { signal }),
  getLiftOutages: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<LiftOutageData | null>>(`${API_BASE}/${city}/lift-outages`, { signal }),
  getBikeSharing: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<BikeSharingData | null>>(`${API_BASE}/${city}/bike-sharing`, { signal }),
  getElectricity: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<ElectricityData | null>>(`${API_BASE}/${city}/electricity`, { signal }),
  getSoilMoisture: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<SoilMoistureData | null>>(`${API_BASE}/${city}/soil-moisture`, { signal }),
  getCitizenReports: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<CitizenReportData | null>>(`${API_BASE}/${city}/citizen-reports`, { signal }),
  getTrafficAccidents: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<TrafficAccidentData | null>>(`${API_BASE}/${city}/traffic-accidents`, { signal }),
  getCrimeAtlas: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<CrimeAtlasData | null>>(`${API_BASE}/${city}/crime-atlas`, { signal }),
  getTrafficCounts: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<TrafficCountData | null>>(`${API_BASE}/${city}/traffic-counts`, { signal }),
  getEvCharging: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<EvChargingData | null>>(`${API_BASE}/${city}/ev-charging`, { signal }),
  getHeatRelief: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<HeatReliefData | null>>(`${API_BASE}/${city}/heat-relief`, { signal }),
  getTelraamCounts: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<TelraamCountsData | null>>(`${API_BASE}/${city}/telraam-counts`, { signal }),
  getElectionResults: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<ElectionResults | null>>(`${API_BASE}/${city}/election-results`, { signal }),
  getElectionGeojson: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<GeoJSON.FeatureCollection | null>>(`${API_BASE}/${city}/election-results/geojson`, { signal }),
  getHospitals: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<HospitalData | null>>(`${API_BASE}/${city}/hospitals`, { signal }),
  getPolitical: (city: string, level: PoliticalLevel, signal?: AbortSignal) => fetchJson<ApiResponse<PoliticalDistrict[]>>(`${API_BASE}/${city}/political/${level}`, { signal }),
  getPoliticalVotes: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<PoliticalVote[]>>(`${API_BASE}/${city}/political-votes`, { signal }),
  getBudget: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<BudgetSummary | null>>(`${API_BASE}/${city}/budget`, { signal }),
  getAppointments: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<BuergeramtData>>(`${API_BASE}/${city}/appointments`, { signal }),
  getSocialAtlas: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<GeoJSON.FeatureCollection | null>>(`${API_BASE}/${city}/social-atlas`, { signal }),
  getLaborMarket: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<LaborMarketSummary | null>>(`${API_BASE}/${city}/labor-market`, { signal }),
  getWastewater: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<WastewaterSummary | null>>(`${API_BASE}/${city}/wastewater`, { signal }),
  getRespiratoryCases: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<RespiratoryCases | null>>(`${API_BASE}/${city}/respiratory-cases`, { signal }),
  getPopulation: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<GeoJSON.FeatureCollection | null>>(`${API_BASE}/${city}/population`, { signal }),
  getPopulationSummary: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<PopulationSummary | null>>(`${API_BASE}/${city}/population/summary`, { signal }),
  getFeuerwehr: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<FeuerwehrSummary | null>>(`${API_BASE}/${city}/feuerwehr`, { signal }),
  getPollen: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<PollenForecast | null>>(`${API_BASE}/${city}/pollen`, { signal }),
  getNoiseSensors: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<NoiseSensor[] | null>>(`${API_BASE}/${city}/noise-sensors`, { signal }),
  getCouncilMeetings: (city: string, signal?: AbortSignal) => fetchJson<ApiResponse<CouncilMeeting[] | null>>(`${API_BASE}/${city}/council-meetings`, { signal }),
  // History endpoints — lazy-loaded for expanded tile views
  getWeatherHistory: (city: string, range = '7d', signal?: AbortSignal) => fetchJson<{ data: HistoryPoint[] }>(`${API_BASE}/${city}/weather/history?range=${range}`, { signal }),
  getWaterLevelHistory: (city: string, range = '7d', signal?: AbortSignal) => fetchJson<{ data: HistoryPoint[] }>(`${API_BASE}/${city}/water-levels/history?range=${range}`, { signal }),
  getLaborMarketHistory: (city: string, range = '365d', signal?: AbortSignal) => fetchJson<{ data: HistoryPoint[] }>(`${API_BASE}/${city}/labor-market/history?range=${range}`, { signal }),
};

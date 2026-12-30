# Data Layer: Database & Cache

## Architecture

Postgres is the source of truth. An in-memory Map is the hot read layer in front of it. API reads hit the cache first; on miss, query Postgres; on miss, return empty defaults. Cron jobs write to both cache and DB.

## In-Memory Cache (`packages/server/src/lib/cache.ts`)

Factory: `createCache()` returns a `Cache` object. Adapted from worldmonitor's Redis cache — replaced Redis with a plain `Map<string, CacheEntry>`.

### API

| Method | Description |
|---|---|
| `get<T>(key)` | Synchronous. Returns null if expired or missing. |
| `set(key, data, ttlSeconds, fetchedAt?)` | Stores with absolute expiry timestamp. `fetchedAt` (default now) is the data's real fetch time, which `getWithMeta` reports; DB fallbacks and cache warming pass the row's `fetchedAt`. |
| `delete(key)` | Removes entry. |
| `fetch<T>(key, ttl, fetcher, negTtl?)` | Async lazy-load with in-flight coalescing. Concurrent calls for the same key share a single promise. A fetcher result of `null` is negative-cached for `negTtl` seconds (default 120s) to avoid thundering herd; a fetcher that throws is not cached. A result that is the very value already stored under the key (the fetcher wrote it, or another writer did meanwhile) keeps that entry as is, with its own `fetchedAt` and expiry, so a refill never makes older data look fresher. Used by the feed fetches and by the air-quality routes' refill on a miss (see Patterns). |
| `getWithMeta<T>(key)` | `{ data, fetchedAt }` (ISO string) or null. Used by the route handlers, whose responses carry `fetchedAt`. A negative-cache entry reads as null here, as in `get`, `getBatch` and `getBatchWithMeta`, so a route or the bootstrap slot shows it as empty; only `fetch` treats it as a hit. |
| `getBatch(keys)` | Returns `Record<key, value>` for all non-null entries. |
| `getBatchWithMeta(keys)` | `getWithMeta` for several keys. Used by the bootstrap endpoint. |
| `size()` | Entry count (for health endpoint). |
| `clear()` | Empties store and in-flight map. Used in tests. |

### Cache Keys & TTLs

| Key pattern | TTL | Writer |
|---|---|---|
| `{cityId}:weather` | 3600s (1 hr) | ingest-weather |
| `{cityId}:air-quality` | 3600s (1 hr) | ingest-weather (current AQI from Open-Meteo) |
| `{cityId}:transit:alerts` | 1200s (20 min) | ingest-transit |
| `{cityId}:transit:geofox-stations` | 86400s (24h), 3600s after a failure | ingest-transit (Hamburg: Geofox station list as an id/name index for map markers, via `cache.fetch`; never stored, [transit.md](transit.md#hamburg)) |
| `{cityId}:events:upcoming` | 21600s (6h) | ingest-events |
| `{cityId}:safety:recent` | 900s (15 min) | ingest-safety |
| `{cityId}:news:digest` | 900s (15 min) | ingest-feeds |
| `{cityId}:news:{category}` | 900s (15 min) | ingest-feeds |
| `{cityId}:news:summary` | 86400s (24h) | summarize |
| `{cityId}:air-quality:grid` | 2160s (36 min, cron interval + 20%; `AQ_GRID_TTL_SECONDS`, also used by the route's DB fallback and cache warming) | ingest-aq-grid |
| `{cityId}:air-quality:sc-cache` | 7200s (2h) | ingest-aq-grid (last reading per Sensor.Community station, pruned after 2h) |
| `{cityId}:construction:sites` | 1800s (30 min) | ingest-construction |
| `{cityId}:water-levels` | 900s (15 min) | ingest-water-levels |
| `{cityId}:flood-status` | 600s (10 min) | ingest-flood-status |
| `{cityId}:lift-outages` | 1200s (20 min) | ingest-lift-outages (Köln) |
| `{cityId}:water-temperature` | 1800s (30 min) | ingest-water-temperature (Berlin; not in bootstrap) |
| `{cityId}:bike-sharing` | 600s (10 min) | ingest-bike-sharing (not in bootstrap) |
| `{cityId}:parking` | 600s (10 min) | ingest-parking (not in bootstrap) |
| `{cityId}:electricity` | 1800s (30 min) | ingest-electricity |
| `{cityId}:soil-moisture` | 172800s (48h) | ingest-soil-moisture |
| `{cityId}:citizen-reports` | 1800s (30 min) | ingest-citizen-reports (Köln, München); not in bootstrap |
| `{cityId}:traffic-accidents` | 3214080s (37.2 days) | ingest-traffic-accidents (not in bootstrap) |
| `{cityId}:crime-atlas` | 3214080s (37.2 days) | ingest-crime-atlas (Berlin; not in bootstrap) |
| `{cityId}:traffic-counts` | 1800s (30 min) | ingest-traffic-counts (not in bootstrap) |
| `{cityId}:ev-charging:register` | 1209600s (14 days) | ingest-ev-charging (not in bootstrap; with EVSE ids in a live-status city, dropped by the route) |
| `{cityId}:ev-charging:status` | 900s (15 min) | ingest-ev-charging-status (Hamburg; cache only, never stored) |
| `{cityId}:heat-relief` | 691200s (8 days) | ingest-heat-relief (not in bootstrap) |
| `{cityId}:telraam-counts` | 129600s (36h) | ingest-telraam-counts (Berlin; not in bootstrap) |
| `{cityId}:election-results`, `{cityId}:election-geojson` | 3214080s (37.2 days) | ingest-election-results (not in bootstrap) |
| `{cityId}:hospitals` | 691200s (8 days) | ingest-hospitals (not in bootstrap) |
| `{cityId}:political:{level}` | 604800s (7 days) | ingest-political |
| `{cityId}:political-votes` | 604800s (7 days) | ingest-political (roll-call votes; not in bootstrap) |
| `{cityId}:budget` | 35 days | ingest-budget (monthly; the newest row is kept however old) |
| `{cityId}:traffic:incidents` | up to 5 h, never past the incidents' max age | ingest-traffic (older incidents are served as none) |
| `{cityId}:pharmacies:emergency` | 21600s (6h) | ingest-pharmacies |
| `{cityId}:aed:locations` | 86400s (24h) | ingest-aeds |
| `{cityId}:social-atlas:geojson` | 604800s (7 days) | ingest-social-atlas |
| `{cityId}:wastewater:summary` | 604800s (7 days) | ingest-wastewater |
| `{cityId}:respiratory-cases` | 604800s (7 days) | ingest-respiratory-cases (Berlin, Hamburg) |
| `{cityId}:bathing:spots` | 86400s (24h) | ingest-bathing (Berlin, Hamburg) |
| `{cityId}:labor-market` | 86400s (24h) | ingest-labor-market |
| `{cityId}:appointments` | 43200s (12h) | ingest-appointments |
| `{cityId}:nina:warnings` | 600s (10 min) | ingest-nina |
| `{cityId}:population:geojson` | 3214080s (37.2 days) | ingest-population |
| `{cityId}:population:summary` | 3214080s (37.2 days) | ingest-population |
| `{cityId}:feuerwehr` | 86400s (24h) | ingest-feuerwehr (Berlin-only) |
| `{cityId}:pollen` | 86400s (24h) | ingest-pollen |
| `{cityId}:noise-sensors` | 1200s (20 min) | ingest-noise-sensors |
| `{cityId}:council-meetings` | 25920s (7.2h) | ingest-council-meetings |
| `{cityId}:weather:history:{N}d` | 1800s (30 min) | history endpoint (lazy) |
| `{cityId}:water-levels:history:{N}d` | 900s (15 min) | history endpoint (lazy) |
| `{cityId}:labor-market:history:{N}d` | 86400s (24h) | history endpoint (lazy) |
| `feed:{hash of feed URL}` | 1200s (20 min) | ingest-feeds (the feed's parsed `NewsItem[]`, via `cache.fetch`) |

Keys are built with the `CK.*` helpers in `lib/cache-keys.ts`. Cache warming and DB fallbacks in the routes may set a different TTL than the cron job (see Cache Warming).

A TTL must outlast the longest gap between the runs that refresh the key, or the key goes empty before the next run. Population (monthly, so up to 31 days) is cached for that gap × 1.2 (`POPULATION_TTL_SECONDS`, shared by ingestion, the routes' DB fallback and cache warming). Retention keeps the newest `afstat-population` row (see Data Retention), so with a database the routes' fallback can also refill an expired entry; without one the cache is the only copy.

## Database (`packages/server/src/db/`)

### Setup (`index.ts`)

ORM: Drizzle (schema-as-code, no code generation). Driver: `postgres` (postgres.js, via `drizzle-orm/postgres-js`; pool of 10). Connection from `DATABASE_URL` env var. `createDb()` returns `{ db, client }`, or `null` if it is not set — server runs in cache-only mode.

### Schema (`schema.ts`)

6 tables total. Two write patterns:
- **Unified `snapshots` table**: INSERT-only rows keyed by `type` (concrete data source name). Read latest via `ORDER BY fetchedAt DESC LIMIT 1` filtered by `(cityId, type)`. All former snapshot tables, multi-row batch tables (transit, air quality), UPSERT tables (NINA, political), are now stored as JSONB snapshots.
- **Hash-keyed tables** (news, events, safety): UPSERT on unique keys, avoiding duplicates while preserving history.

Historical data accumulates and is cleaned by the data-retention cron.

| Table | Key Columns | Index |
|---|---|---|
| `snapshots` | cityId, type, data (JSONB), fetchedAt (timestamptz) | `snapshots_city_type_fetched_idx(cityId, type, fetchedAt)` |
| `events` | cityId, title, venue, date, endDate, category, url, description, free, hash, source, price | `events_city_date_idx(cityId, date)`, `events_city_source_idx(cityId, source, date)`, unique `events_city_hash_idx(cityId, hash)` |
| `safetyReports` | cityId, title, description, publishedAt, url, district, lat/lon, locationLabel, geoAttempted, hash | `safety_city_published_idx(cityId, publishedAt)`, unique `safety_city_hash_idx(cityId, hash)` |
| `newsItems` | cityId, hash, title, url, publishedAt, description, category, tier, relevantToCity, importance, lat/lon. Description is never stored for a `storeText: false` feed (rbb24): cached, not stored ([news.md](news.md#feed-configuration)) | `news_city_idx(cityId)`, `news_city_published_idx(cityId, publishedAt)`, unique `news_city_hash_idx(cityId, hash)` |
| `geocodeLookups` | query, lat, lon, displayName, provider | `geocode_query_idx(query)` (unique) |
| `aiSummaries` | cityId, lang, headlineHash, summary, model, inputTokens, outputTokens | `summaries_city_generated_idx(cityId, generatedAt)` |

The `snapshots.type` column uses concrete data source names (not categories), so different cities can have different sources for the same data category:

| Type | Source |
|---|---|
| `open-meteo` | Weather from BrightSky + DWD (historical key name, see `weather.md`) |
| `pegelonline` | PEGELONLINE/WSV water levels |
| `service-berlin` | service.berlin.de appointments (via Firecrawl) |
| `berlin-haushalt` | Berlin Doppelhaushalt budget CSV |
| `viz-roadworks` | Roadworks of every city (VIZ Berlin, Hamburg, Köln, München; the name is historical) |
| `tomtom-traffic` | TomTom traffic incidents |
| `aponet` | aponet.de emergency pharmacies |
| `osm-aeds` | OpenStreetMap AED locations (ohsome API with `OHSOME_API_KEY`, else Overpass) |
| `mss-social-atlas` | Social atlas of every provider (MSS WFS, Hamburg Sozialmonitoring, Köln Datenkatalog) |
| `lageso-wastewater` | Lageso wastewater viral monitoring |
| `rki-ifsg-cases` | RKI lab-confirmed influenza and RSV cases by Land, for the wastewater tile ([wastewater.md](wastewater.md#reported-cases-rki-ifsg)) |
| `lageso-bathing` | Bathing water quality of every city (LAGeSo Berlin, Geodienste Hamburg; the name is historical) |
| `kvb-lift-outages` | KVB lifts and escalators out of service ([lift-outages.md](lift-outages.md)) |
| `wasserportal-temp` | Water temperature at the Wasserportal Berlin's stations ([water-levels.md](water-levels.md#water-temperature-wasserportal-berlin)) |
| `bike-sharing` | Bike-sharing stations of every provider, at most one row per city every 30 min ([bike-sharing.md](bike-sharing.md)) |
| `parking` | Car parks with live free spaces, at most one row per city every 15 min ([parking.md](parking.md)) |
| `smard-electricity` | Control-area generation mix (SMARD) and Germany's grid signal and CO₂ (Energy-Charts) ([electricity.md](electricity.md)) |
| `dwd-soil-moisture` | DWD soil moisture at the city's stations, 90-day mean, and Gieß den Kiez waterings for Berlin ([soil-moisture.md](soil-moisture.md)) |
| `open311-reports` | Open311 citizen reports, Köln and München ([citizen-reports.md](citizen-reports.md)); written at most hourly |
| `unfallatlas-accidents` | Last year's injury accidents from the Unfallatlas ([traffic-accidents.md](traffic-accidents.md)) |
| `kriminalitaetsatlas` | Recorded crime per Bezirksregion from the Kriminalitätsatlas Berlin, GeoJSON with outlines, read without a schema ([crime-atlas.md](crime-atlas.md)) |
| `traffic-counts` | Traffic counting sites (Hamburg's car and bicycle counters), a row when a new hour comes in ([traffic-counts.md](traffic-counts.md)) |
| `bnetza-charging` | EV charging stations of the BNetzA Ladesäulenregister, one row per city a week ([ev-charging.md](ev-charging.md)) |
| `heat-relief` | Cool places, drinking fountains and public toilets, all of a city's lists in one row ([heat-relief.md](heat-relief.md)) |
| `telraam-counts` | Yesterday's Telraam street counts, Berlin ([telraam-counts.md](telraam-counts.md)) |
| `election-results` | The latest election's results per area and the areas' choropleth GeoJSON ([election-results.md](election-results.md)) |
| `hospitals` | Hospitals with emergency tier, all of a city's sources merged in one row ([hospitals.md](hospitals.md)) |
| `ba-labor-market` | Bundesagentur für Arbeit unemployment |
| `afstat-population` | Population of every provider (Amt für Statistik EWR, Hamburg Stadtteile, Köln Datenkatalog) |
| `bf-feuerwehr` | Berliner Feuerwehr operations CSV |
| `dwd-pollen` | DWD pollen forecast |
| `sc-dnms` | Sensor.Community noise sensors |
| `oparl-meetings` | OParl/PARDOK council meetings |
| `lhp-flood` | LHP flood class of state gauges and flood warnings ([water-levels.md](water-levels.md#flood-status-lhp)) |
| `vbb-disruptions` | VBB/HAFAS transit disruptions |
| `aqi-grid` | Sensor.Community air quality points; the WAQI stations of the same grid are cached, never stored ([weather.md](weather.md#waqi-terms-shown-live-not-archived-credited)) |
| `uba-airquality` | Official state-network air quality stations from the UBA Air Data API ([air-quality-stations.md](air-quality-stations.md)) |
| `bbk-nina` | BBK NINA civil protection warnings |
| `abgwatch-*` | Political districts (5 sub-types): `bundestag`, `state`, `state-bezirke` from abgeordnetenwatch; `bezirke` and `mayor` from the hand-kept tables in `ingest-political.ts`. Plus `abgwatch-votes`: the latest roll-call votes (`PoliticalVote[]`, `savePoliticalVotes`/`loadPoliticalVotes`) |

All tables have `id` (serial PK), and all but `geocodeLookups` have `cityId` (text). Snapshots have `fetchedAt` (timestamptz, default now).

### Reads (`reads.ts`)

All route-facing read functions return `DbResult<T>` (`{ data: T; fetchedAt: Date } | null`). This wrapper ensures routes always have the real `fetchedAt` timestamp from the DB — never `new Date()`. Each function loads the most recent data for a city. Internal `loadSnapshot<T>(db, cityId, type, opts?)` queries the unified `snapshots` table filtered by `(cityId, type)` and `ORDER BY fetchedAt DESC LIMIT 1`. Optional `maxAgeMs` enables staleness guards (30 min–48h depending on domain: flood status 30 min, lift outages, bike sharing, citizen reports and noise sensors 2h, NINA, electricity and traffic counts 3h, AQ grid 6h, pollen and council meetings 48h, soil moisture 7 days, the EV charging register 90 days; `loadEvents` applies its own 48h guard) to prevent serving extremely stale data when a cron job has stopped entirely. Named wrappers preserve their original signatures — zero caller changes.
- `loadWeather`, `loadTransitAlerts`, `loadEvents`, `loadSafetyReports`, `loadNewsItems`, `loadSummary`, `loadNinaWarnings`, `loadAirQualityGrid`, `loadWaterLevels`, `loadPoliticalDistricts`, `loadPoliticalVotes`, `loadPoliticalFetchedAt`, `loadAppointments`
- `loadBudget`, `loadConstructionSites`, `loadTrafficIncidents`, `loadPharmacies`, `loadAeds`, `loadSocialAtlas`, `loadWastewater`, `loadBathingSpots`, `loadLaborMarket`, `loadPopulationGeojson`, `loadPopulationSummary`, `loadFeuerwehr`, `loadPollen`, `loadNoiseSensors`, `loadCouncilMeetings`, `loadFloodStatus`, `loadLiftOutages`, `loadBikeSharing`, `loadTrafficAccidents`, `loadElectricity`, `loadSoilMoisture`, `loadAirQualityStations`, `loadCitizenReports`, `loadHospitals`
- Cron-side reads (not route-facing, no `DbResult`): `loadSafetyGeoState` (safety cron), `loadAllNewsAssessments` (feed cron), `loadGeocodeLookup` / `loadAllGeocodeLookups` (geocoder and cache warming)
- **Historical queries** (used by `/history` endpoints, not cron): `loadWeatherHistory`, `loadWaterLevelHistory`, `loadLaborMarketHistory` — each takes `(db, cityId, sinceDays)` and returns `HistoryPoint[]`. Air quality has none: the stored grid is kept 6 hours and holds no WAQI stations.

### Writes (`writes.ts`)

Two write patterns (no transactions, no deletes — retention cron handles cleanup):
- **Unified snapshots** (22 data sources): Internal `saveSnapshot(db, cityId, type, data)` inserts one JSONB row per ingestion. Named wrappers preserve original signatures. Transit, air quality, NINA, and political data now store arrays/objects as JSONB instead of multi-row batches. `saveAirQualityGrid` skips an empty list; `saveNinaWarnings` and `saveTransitAlerts` store it, so a run that found nothing replaces the last list ([events-safety.md](events-safety.md#ended-warnings-and-found-nothing-vs-failed), [transit.md](transit.md#found-nothing-vs-too-few-stations)).
- **Hash-keyed tables** (news, events, safety): UPSERT via `onConflictDoUpdate` on (cityId, hash). Refreshes assessment fields, description and fetchedAt on conflict. News items from a `storeText: false` feed reach `saveNewsItems` without their description (`ingest-feeds.ts`), so the refresh also clears one stored before the flag was set.
- **AI summaries**: Plain INSERT.

The synthetic dev seed (`synthetic/seed.ts`, see [dev-database.md](dev-database.md)) writes through these same functions into a local database only.

### Cache Warming (`warm-cache.ts`)

Runs on server start if DB is connected. First loads every geocode lookup into the geocoder's in-process map, then all data types for all active cities from Postgres into cache. Frequently refreshed domains get their cron interval plus 20% as TTL (weather 4320s, transit and water levels 1080s, news and safety 720s, NINA and traffic 360s, AQ grid and construction 2160s, events and pharmacies 25920s, appointments 51840s, lift outages 1200s); the rest get the cron job's own TTL. Berlin-only domains (Feuerwehr, noise sensors) are guarded with `cityId === 'berlin'`; social atlas, population, bathing, lift outages, bike sharing, traffic accidents, the crime atlas, traffic counts, citizen reports (TTL 1800s), the EV charging register, heat relief, hospitals, wastewater, respiratory cases, labour market and council meetings are loaded for every city (the live charging status is not stored). The warmed AQ grid, like the air-quality route's DB fallback, has Sensor.Community points only; the WAQI stations come back with the `ingest-aq-grid` run that every start triggers. News items are loaded, filtered via `applyDropLogic`, and written to both digest and per-category cache keys. Errors are logged but don't block startup — each domain is independent.
### Freshness Checks (`warm-cache.ts`)

`findStaleJobs(db, specs)` determines which cron jobs need a startup run. Each `FreshnessSpec` names a job, its table (with an optional row filter, the snapshot `type`), a max age and the active cities the job serves (`cityIds`). One query per spec reads the newest timestamp of each of those cities (`MAX(...) … GROUP BY city_id`). The job is stale when any of them has no row, or only rows older than `maxAgeSeconds`, so a city newly added to `ACTIVE_CITIES` gets its data at startup instead of at each job's next scheduled run (hours to a month later). A job that serves none of the active cities is never stale and sends no query. Max ages are set to roughly the cron interval (e.g. 600s for a `*/10` job, 86400s for a daily job). The stale set is used in `app.ts` to conditionally set `runOnStart` on each job — when every served city is fresh, the job skips its startup API calls entirely. The startup log names the cities that lack data, e.g. `will refresh: ingest-weather (hamburg)`.

`app.ts` derives `cityIds` from each spec's `serves` predicate, which mirrors the city filter in the job's handler: a `dataSources` entry, `country === 'DE'`, a feed list, `hasParliamentConfig` (political), or Berlin for the Berlin-only jobs. A predicate that accepts a city its handler skips would rerun the job on every start, so change both together. `ingest-appointments` alone has no `serves` and keeps the table-wide check: the newest row of any city decides, as it did before the per-city check. Its Firecrawl calls are paid, so adding a city with an appointments entry must not add startup runs. `ingest-aq-grid` has no spec and always runs on start, because its stored grid holds no WAQI stations. Without a DB, all domains are marked stale to preserve cache-only behavior.

### Data Retention (`cron/data-retention.ts`)

Nightly cron (3am) prunes old data in two phases. Phase 1: time-based deletion for all snapshot types + non-snapshot tables. Phase 2: row-count cap (100 rows per cityId/type) for non-history snapshot types, using `ROW_NUMBER() OVER (PARTITION BY city_id ORDER BY fetched_at DESC)` raw SQL; it keeps rows 1–100, so it never removes the newest. Each cleanup task is independent — one failure doesn't block others. Config is split into `HISTORY_RETENTION` (3 time-only entries) and `CAPPED_RETENTION` (41 entries: time + row cap).

**Keep-latest is opt-in (`keepLatest: true` on a config entry).** By default Phase 1 deletes snapshot rows by age alone, the newest included. A `keepLatest` type never loses its newest row per (cityId, type) by age: Phase 1 skips the row with the latest `fetchedAt`, and of rows tied on it the highest `id`, so exactly one stays (`id NOT IN` a `SELECT DISTINCT ON (city_id) id … ORDER BY city_id, fetched_at DESC, id DESC` subquery of the same type). Only types whose job runs no more often than their retention period get it, since those lose their only row after one failed run (or, if monthly, every month): `mss-social-atlas`, `heat-relief`, `hospitals` and `abgwatch-*` (weekly, 7-day retention) and `afstat-population`, `unfallatlas-accidents`, `election-results` and `kriminalitaetsatlas` (monthly). They so keep a row for cache warming and the routes' DB fallback after a restart, and population's change figure has a previous snapshot to compare with. Their reads have no `maxAgeMs` guard, so after a long outage the kept row is served old, with its real `fetchedAt`. Frequently fetched types stay age-only, so a stopped job leaves them empty rather than stale; `aqi-grid` must stay age-only ([weather.md](weather.md#waqi-terms-shown-live-not-archived-credited)).

| Category | Snapshot types / tables | Retention |
|---|---|---|
| History | open-meteo | 7 days |
| History | pegelonline | 30 days (history endpoint) |
| History | ba-labor-market | 730 days / ~24 months (history endpoints) |
| Non-history (short-lived) | aqi-grid | 6 hours, the age limit of `loadAirQualityGrid` (`AQ_GRID_MAX_AGE_MS`), newest row included (never `keepLatest`) + 100 row cap. Kept no longer than a read can use it, so no air-quality archive builds up ([weather.md](weather.md#waqi-terms-shown-live-not-archived-credited)) |
| Non-history (high/med freq) | vbb-disruptions, tomtom-traffic, viz-roadworks, bbk-nina, aponet, service-berlin, lageso-wastewater, rki-ifsg-cases, lageso-bathing, dwd-pollen, sc-dnms, oparl-meetings, lhp-flood, kvb-lift-outages, wasserportal-temp, bike-sharing, parking, smard-electricity, uba-airquality, traffic-counts | 2 days + 100 row cap |
| Non-history (large, hourly) | open311-reports | 1 day + 100 row cap |
| Non-history (infrequent, daily jobs) | berlin-haushalt, osm-aeds, bf-feuerwehr, dwd-soil-moisture, telraam-counts | 7 days + 100 row cap |
| Non-history (infrequent, weekly/monthly jobs) | mss-social-atlas, afstat-population, unfallatlas-accidents, kriminalitaetsatlas, bnetza-charging, heat-relief, hospitals, election-results, abgwatch-* | 7 days, newest row per city kept (`keepLatest`) + 100 row cap |
| Non-snapshot | news, events, safety | 3 days |
| Summaries | AI summaries; also any whose city has no news items left | 7 days |

## Patterns

- **Cache-first reads:** Route handlers check cache, then DB (with try/catch + logging), then return empty defaults.
- **Upstream on a miss, air quality only:** `/:city/air-quality` (Open-Meteo) and `/:city/air-quality/grid` (WAQI + Sensor.Community, after the DB fallback) run their ingestion from the request when the cache is empty. They go through `cache.fetch` on the data key (`refillFromUpstream` in `routes/air-quality.ts`): concurrent misses share one run, and a run that leaves the key empty is negative-cached for 30s (`REFILL_NEGATIVE_TTL_SECONDS`, shorter than the default because a visitor keeps an empty answer until the tile's next 30-minute poll), so while a provider is down visitors get the empty body at once instead of each calling it and waiting for its timeouts (15s for Open-Meteo and WAQI, 10s per Sensor.Community candidate). The fetcher reads the key back rather than caching null on an error, so data the cron job or a concurrent DB fallback stored meanwhile is kept, with its own `fetchedAt`. Every other data route stops at the DB; the weather-tiles route forwards each tile request to RainViewer without a server-side cache.
- **Dual writes:** Cron jobs write to cache immediately, then attempt DB write (errors caught, logged, non-fatal). Intentional, see [CONTRIBUTING.md](../CONTRIBUTING.md#design-choices-that-look-like-bugs).
- **Append-only writes:** DB writes INSERT new rows without deleting old ones. Historical data is cleaned by the nightly retention cron. Hash-keyed tables (news, events, safety) use UPSERT to avoid duplicates; NINA warnings are a JSONB snapshot like the other snapshot types.
- **Optional DB:** Everything works without `DATABASE_URL` — cache-only mode with no persistence across restarts.
- **City isolation:** All cache keys and DB queries are prefixed/filtered by `cityId`. No cross-city data leaks.
- **Berlin-only domains:** Feuerwehr ingestion hardcodes `'berlin'` as cityId (bathing, wastewater, labour market and population are config-driven since 2026-11-02; their snapshot types `lageso-bathing`, `lageso-wastewater`, `ba-labor-market` and `afstat-population` kept their names, as `mss-social-atlas` did). The job returns before fetching when Berlin is not active, and gets no freshness check or startup run then ([server.md](server.md#jobs-defined-in-appts)). Noise sensors are Berlin-only through config (only `berlin.ts` has `dataSources.noiseSensors`). Warm-cache guards all of these with `cityId === 'berlin'`. Council meetings are configured for all four cities ([council-meetings.md](council-meetings.md)) and warm for each.

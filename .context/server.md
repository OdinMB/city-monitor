# Server Architecture

## App Factory (`packages/server/src/app.ts`)

`createApp(options?)` builds the Express app. Accepts `{ skipScheduler?: boolean }` for tests and `{ synthetic?: boolean }` for the synthetic dev mode ([dev-database.md](dev-database.md)), which also skips the freshness check, the weather-tiles router and `preCacheBezirke`. `preCacheBezirke` caches the hardcoded Berlin district mayors and logs the re-verify reminder only when Berlin is active.

### Startup Sequence

1. Create Express app with `trust proxy` set to the hop count `TRUST_PROXY_HOPS` (2, measured per path: see [deployment.md](deployment.md#client-address-and-trust-proxy)), compression, helmet, CORS (`ALLOWED_ORIGINS`, by default the production site's origins `citymonitor.app`, `www.citymonitor.app` and `city-monitor-web.onrender.com`, plus `localhost:5173` outside production; the browser calls the API cross-origin), rate limiting in production (100 requests/min per IP; 10/min for bootstrap, and 10/min shared by social-atlas, population, aeds and budget) and JSON middleware. No route reads a request body, so the JSON parser runs with `inflate: false` and `limit: '10kb'`: a compressed body gets 415 without being decompressed, an oversized one 413
2. Create in-memory cache (always)
3. Create DB connection if `DATABASE_URL` set (returns `null` otherwise)
4. Warm cache from Postgres if DB connected — reads run **in parallel** across cities and within each city via `Promise.allSettled`
5. Run freshness check (`findStaleJobs`) — queries the newest `fetched_at` of each domain's table for every active city the job serves. A job is fresh when each of those cities has data newer than its cron interval; a job with any city stale or missing is flagged for startup ingestion ([data-layer.md](data-layer.md#freshness-checks-warm-cachets)). When Berlin is not active, the Berlin-only jobs (`BERLIN_ONLY_JOBS`, see below) are left out of the check
6. Create ingestion functions — each receives cache and optionally db
7. Create scheduler with cron jobs. Only stale domains get `runOnStart: true`; fresh domains skip startup API calls. The exception is `ingest-aq-grid`, which has no freshness spec and always runs on start: its stored grid holds no WAQI stations (see weather.md). Without a DB, all domains are marked stale (preserves cache-only behavior). Startup runs execute in parallel, at most `STARTUP_CONCURRENCY` (4) at a time, jobs marked `heavy` one at a time, respecting `dependsOn` ordering (e.g. `summarize-news` waits for `ingest-feeds`). See [Memory at startup](#memory-at-startup)
8. Mount routers under `/api` with per-route Cache-Control headers
9. Return `{ app, cache, db, scheduler }`

Entry point (`index.ts`) calls `createApp()` and listens on `PORT` (default 3001). `dev-synthetic.ts` is the dev-only entry for `npm run dev:synthetic`, and `dev-memory.ts` for `npm run dev:memory` (the same data held in memory, no database; [dev-database.md](dev-database.md)); production never loads either.

### Cache-Control Headers

Applied via middleware per route tier:

| Route | max-age | Rationale |
|---|---|---|
| `/api/:city/bootstrap` | 60s (1 min) | Aggregates every domain |
| `/api/:city/news/*` | 300s (5 min) | Feeds update every 10 min |
| `/api/:city/weather` | 300s (5 min) | Weather updates hourly |
| `/api/:city/transit` | 120s (2 min) | Transit updates every 15 min |
| `/api/:city/events` | 1800s (30 min) | Events update every 6h |
| `/api/:city/safety` | 300s (5 min) | Safety updates every 10 min |
| `/api/:city/nina` | 120s (2 min) | NINA alerts update every 5 min |
| `/api/:city/air-quality` | 600s (10 min) | Air quality updates every 30 min |
| `/api/:city/pharmacies` | 3600s (1h) | Pharmacies update every 6h |
| `/api/:city/traffic` | 120s (2 min) | Traffic updates every 5 min |
| `/api/:city/construction` | 900s (15 min) | Construction updates every 30 min |
| `/api/:city/water-levels` | 300s (5 min) | Water levels update every 15 min |
| `/api/:city/flood-status` | 120s (2 min) | LHP flood status updates every 5 min (its terms: refresh at least every 10) |
| `/api/:city/lift-outages` | 300s (5 min) | KVB and DB lift and escalator outages update every 15 min |
| `/api/:city/bike-sharing` | 120s (2 min) | Bike-sharing stations update every 5 min; not in bootstrap (Berlin ~150 KB), heavy-payload rate limit |
| `/api/:city/parking` | 120s (2 min) | Car-park counts update every 5 min; not in bootstrap (fetched while the layer is on) |
| `/api/:city/electricity` | 300s (5 min) | SMARD and Energy-Charts quarter-hours, ingested every 15 min |
| `/api/:city/soil-moisture` | 3600s (1h) | DWD daily soil moisture (and Gieß den Kiez), ingested twice a day |
| `/api/:city/citizen-reports` | 300s (5 min) | Open311 citizen reports update every 15 min; not in bootstrap |
| `/api/:city/traffic-accidents` | 43200s (12h) | Unfallatlas accidents change once a year (monthly job); not in bootstrap (Berlin ~470 KB), heavy-payload rate limit |
| `/api/:city/crime-atlas` | 43200s (12h) | Kriminalitätsatlas changes once a year (monthly job); not in bootstrap (Berlin ~200 KB), heavy-payload rate limit |
| `/api/:city/traffic-counts` | 300s (5 min) | Hourly counts; not in bootstrap (Hamburg ~50 KB), heavy-payload rate limit |
| `/api/:city/ev-charging` | 120s (2 min) | Charging register (monthly) with Hamburg's live status (every 5 min) merged on; not in bootstrap (Berlin ~600 KB), heavy-payload rate limit |
| `/api/:city/heat-relief` | 43200s (12 hours) | Static lists, refreshed weekly; not in bootstrap (Berlin ~165 KB), heavy-payload rate limit |
| `/api/:city/telraam-counts` | 3600s (1h) | Yesterday's Telraam street counts (twice-daily job); not in bootstrap (~20 KB, for a sub-layer that is off by default) |
| `/api/:city/aeds` | 43200s (12h) | AEDs update daily |
| `/api/:city/hospitals` | 43200s (12h) | Hospitals with emergency tier, weekly job; not in bootstrap ([hospitals.md](hospitals.md)) |
| `/api/:city/social-atlas` | 43200s (12h) | Social atlas updates weekly |
| `/api/:city/budget` | 3600s (1h) | Budget updates daily |
| `/api/:city/appointments` | 3600s (1h) | Appointments update every 12h |
| `/api/:city/bathing` | 43200s (12h) | Bathing quality updates daily |
| `/api/:city/wastewater` | 43200s (12h) | Wastewater updates daily |
| `/api/:city/respiratory-cases` | 43200s (12h) | RKI IfSG files change weekly, checked daily |
| `/api/:city/labor-market` | 3600s (1h) | Labor market updates daily |
| `/api/:city/political/:level` | 3600s (1h) | Political data updates weekly |
| `/api/:city/political-votes` | 3600s (1h) | Latest roll-call votes and the city's members' votes; weekly |
| `/api/:city/population`, `/population/summary` | 43200s (12h) | Population updates monthly |
| `/api/:city/feuerwehr` | 43200s (12h) | Feuerwehr updates daily |
| `/api/:city/pollen` | 43200s (12h) | Pollen updates every 6h |
| `/api/:city/noise-sensors` | 300s (5 min) | Noise sensors update every 10 min |
| `/api/:city/council-meetings` | 3600s (1h) | Council meetings update every 6h |
| `/api/weather-tiles/:z/:x/:y.png` | 300s (5 min) | RainViewer radar tiles (not mounted in synthetic mode) |
| `/api/:city/weather/history` | 300s (5 min) | Inherits the weather router's value; up to 7d |
| `/api/:city/water-levels/history` | 300s (5 min) | Inherits the water-levels router's value; up to 30d |
| `/api/:city/labor-market/history` | 3600s (1h) | Inherits the labor-market router's value; up to 730d |

`/api/health` sets no Cache-Control.

## Scheduler (`packages/server/src/lib/scheduler.ts`)

Wrapper around `node-cron` with job metadata tracking. Supports `dependsOn?: string[]` for startup ordering — jobs with unmet dependencies wait; all others run in parallel, up to `STARTUP_CONCURRENCY` startup runs at once (option `startupConcurrency`). `heavy: true` puts a job behind one FIFO lock shared by every heavy job, for its startup, cron and manual (`triggerJob`) runs alike; at startup a heavy job takes the lock before a concurrency slot, so heavy jobs waiting their turn never block light ones.

### Memory at startup

The starter instance has 512 MB and V8 sizes the heap to about 256 MB from it. In 2026-11, after ~17 sources were added, a fresh instance found nearly every job stale, ran all of them at once and died 8 seconds in ("Ineffective mark-compacts near heap limit"); Render kept the old instance, so every deploy failed. Measured with `--max-old-space-size=256`, live sources, each job alone (heap growth over a 34 MB baseline):

| Job | Before | After |
|-----|--------|-------|
| `ingest-election-results` (Berlin's 2.5 MB XLSX) | +202 MB | +38 MB |
| `ingest-crime-atlas` | +70 MB | +22 MB |
| `ingest-population` | +59 MB | +38 MB |
| `ingest-hospitals` | +62 MB | (unchanged) |
| `ingest-social-atlas` | +46 MB | (unchanged) |
| `ingest-soil-moisture` (Gieß den Kiez CSV) | +31 MB | +33 MB |
| `ingest-telraam-counts`, `ingest-ev-charging`, `ingest-wastewater`, `ingest-traffic-accidents` | +15 to +27 MB | (unchanged) |
| every other job | +0 to +20 MB | (unchanged) |
| **cold start: all 43 ingestion jobs through the scheduler, no DB** | heap out of memory after 7.5 s | 135 MB peak heap (+101), done in 142 s |

What keeps it down:

- **XLSX is read as a stream** (`readSheets` in `lib/xlsx.ts`, ExcelJS's `WorkbookReader`): only the wanted sheets' rows are kept. Loading the whole workbook built a cell object for every cell of every sheet. The stream reader skips merged ranges, so `readSheets` reads them from the sheet XML and copies the top-left value across, as a loaded workbook did; it reads the sheet list, styles and shared strings first (`primeReader`), then hands each sheet's XML to the reader straight from the in-memory archive (`lib/zip.ts`), in archive order. It does not iterate the reader itself: ExcelJS's unzip stream now and then ended after the first sheet under load, losing the later sheets without an error, and it spills sheets to temp files when a file stores those parts after the sheets. An unwanted sheet is named but never inflated. Never `new ExcelJS.Workbook().xlsx.load` in a job.
- **Large text files are read line by line** (`responseLines`/`streamLines` in `lib/stream-lines.ts`, or a streaming CSV reader), keeping only the rows of the configured cities: never `await res.text()` on a file of several MB.
- **Heavy jobs run one at a time** (`heavy: true` in app.ts): social atlas, hospitals, EV charging register, soil moisture, wastewater, population, traffic accidents, Telraam, election results, crime atlas. Mark a new job heavy when it downloads more than a few MB or parses a spreadsheet, and measure it alone with `--max-old-space-size=256` before adding it.
- **At most 4 startup runs at once**, so a cold start's 40-odd responses and parse results are never alive together.

### Jobs (defined in app.ts)

`app.test.ts` pins the number of jobs.

| Job | Schedule | Description |
|---|---|---|
| `ingest-feeds` | `*/10 * * * *` | Fetch RSS feeds, classify, cache digest |
| `summarize-news` | `5 */6 * * *` | AI summary of top headlines |
| `ingest-weather` | `0 * * * *` | BrightSky forecast + DWD alerts and UV; Open-Meteo air quality |
| `ingest-transit` | `*/15 * * * *` | VBB departure disruptions (Berlin); Geofox GTI announcements (Hamburg, only with `GEOFOX_USER` and `GEOFOX_PASSWORD`) |
| `ingest-events` | `0 */6 * * *` | kulturdaten.berlin, Ticketmaster and gomus events (Berlin); Hamburg Tourismus' export (Hamburg, downloaded at most once in 20 h; heavy); Stadt Köln open-data events |
| `ingest-safety` | `*/10 * * * *` | Police RSS |
| `ingest-nina` | `*/5 * * * *` | NINA civil protection warnings |
| `ingest-aq-grid` | `*/30 * * * *` | WAQI stations + Sensor.Community (PM→EAQI) grid; caches both, stores only the Sensor.Community points (WAQI terms, see weather.md) |
| `ingest-pharmacies` | `0 */6 * * *` | aponet.de emergency pharmacies (a failed search-page fetch is retried once after 30 s) |
| `ingest-traffic` | `0 1,5-21 * * *` | TomTom traffic incidents, hourly 05–21 UTC plus 01 UTC: TomTom's free tier is 2,500 Traffic Incidents requests a month (was every 5 min until 2026-12-09, which used the month up within days); cache TTL and freshness max age 5 h (`TRAFFIC_SCHEDULE` and its notes in `ingest-traffic.ts`) |
| `ingest-construction` | `*/30 * * * *` | Roadworks by provider: VIZ Berlin, Hamburg OGC API, Köln WFS, München WFS ([roadworks.md](roadworks.md)) |
| `ingest-water-levels` | `*/15 * * * *` | PEGELONLINE river gauge stations |
| `ingest-water-temperature` | `4,19,34,49 * * * *` | Water temperature per station, for cities with `dataSources.waterTemperature` (Berlin's Wasserportal, one CSV request per station, ten today; [water-levels.md](water-levels.md#water-temperature-wasserportal-berlin)) |
| `ingest-uba-air-quality` | `10,40 * * * *` | Official state-network air quality stations (UBA Air Data API v4), for cities with `dataSources.airQuality.ubaStations`. Two requests per run for all cities ([air-quality-stations.md](air-quality-stations.md)) |
| `ingest-flood-status` | `*/5 * * * *` | LHP flood class of state gauges and flood warnings, for cities with `dataSources.floodStatus` (München's Isar; [water-levels.md](water-levels.md#flood-status-lhp)). Two requests per state per run |
| `ingest-appointments` | `0 6,18 * * *` | Firecrawl-scraped Bürgeramt appointment availability. One scrape per service per run (~600 a month for Berlin's 10); twice a day to keep Firecrawl usage down, the morning run after offices release new slots |
| `ingest-aeds` | `0 0 * * *` | OpenStreetMap AED locations (daily) |
| `ingest-hospitals` | `45 5 * * 1` | Hospitals by source, for cities with `dataSources.hospitals`: Hamburg's hospital WFS, and the Bundes-Klinik-Atlas export (all four) unless `KLINIK_ATLAS=false`; stored unmerged, merged by the route (Atlas wins within 250 m in Hamburg) (weekly; [hospitals.md](hospitals.md)) |
| `ingest-social-atlas` | `0 5 * * 0` | Social atlas GeoJSON by provider, for cities with `dataSources.socialAtlas`: MSS WFS (Berlin), Sozialmonitoring XLSX (Hamburg), Datenkatalog CSV (Köln), Indikatorenatlas CSVs via CKAN (München, 25 Stadtbezirke) (weekly; [social-atlas.md](social-atlas.md)) |
| `ingest-budget` | `0 6 * * *` | Berlin Haushalt budget data (daily) |
| `ingest-bathing` | `0 6 * * *` | Bathing water quality by provider, for cities with `dataSources.bathing`: LAGeSo CSV (Berlin), Geodienste WFS (Hamburg) ([water-levels.md](water-levels.md#bathing-water-quality)) |
| `ingest-lift-outages` | `*/15 * * * *` | Lifts and escalators out of service: KVB's two lists for cities with `dataSources.liftOutages` (Köln), and DB stations from FaSta for cities with `dataSources.stationLifts` (all four), only with `DB_API_CLIENT_ID` and `DB_API_KEY` ([lift-outages.md](lift-outages.md)) |
| `ingest-bike-sharing` | `*/5 * * * *` | Bike-sharing stations by provider, for cities with `dataSources.bikeSharing`: nextbike GBFS (Berlin, Köln, München), StadtRAD SensorThings (Hamburg) ([bike-sharing.md](bike-sharing.md)). Caches every run, stores a row at most every 30 min per city |
| `ingest-parking` | `1-59/5 * * * *` | Car parks with live free spaces, for cities with `dataSources.parking` (Hamburg's Parkleitsystem WFS). Caches every run, derives a trend from its own readings in memory, stores a row at most every 15 min per city ([parking.md](parking.md)) |
| `ingest-electricity` | `2,17,32,47 * * * *` | Generation mix of each city's control area (SMARD) and Germany's grid signal and CO₂ (Energy-Charts), for cities with `dataSources.electricity` ([electricity.md](electricity.md)). Two Energy-Charts requests per run, 12 SMARD requests per control area |
| `ingest-citizen-reports` | `7,22,37,52 * * * *` | Open311 citizen reports of the last 14 days, for cities with `dataSources.citizenReports` (Köln, München; [citizen-reports.md](citizen-reports.md)). Pages of 200, 500 ms apart; Postgres at most hourly |
| `ingest-traffic-accidents` | `0 5 2 * *` | Injury accidents from the Unfallatlas, for cities with `dataSources.trafficAccidents`: the newest year's national CSV, one download per run, filtered by municipality key ([traffic-accidents.md](traffic-accidents.md)) (monthly) |
| `ingest-crime-atlas` | `0 5 3 * *` | Recorded crime per Bezirksregion from the Kriminalitätsatlas XLSX, for cities with `dataSources.crimeAtlas` (Berlin): the newest year, on the bundled outlines ([crime-atlas.md](crime-atlas.md)) (monthly) |
| `ingest-traffic-counts` | `*/15 * * * *` | Hourly car and bicycle counts per counting site against the usual count, for cities with `dataSources.trafficCounts` (Hamburg's SensorThings counters; [traffic-counts.md](traffic-counts.md)). Two requests per mode per run, the site names once a day; stores a row when a new hour comes in |
| `ingest-ev-charging` | `30 4 * * 3` | BNetzA Ladesäulenregister for cities with `dataSources.evCharging`: one 55 MB CSV, looked up on the landing page and streamed, filtered by Kreis (weekly; the register is monthly) ([ev-charging.md](ev-charging.md)) |
| `ingest-ev-charging-status` | `*/5 * * * *` | Live charge-point status for cities with `dataSources.evCharging.liveStatus` (Hamburg's SensorThings API). Cache only, so no freshness spec; runs on every start ([ev-charging.md](ev-charging.md)) |
| `ingest-heat-relief` | `30 5 * * 1` | Cool places, drinking fountains and public toilets, one list per entry in `dataSources.heatRelief` (all four cities; [heat-relief.md](heat-relief.md)). Weekly; a failed list keeps its previous places |
| `ingest-soil-moisture` | `30 10,16 * * *` | DWD daily soil moisture per station (one gzip file each), for cities with `dataSources.soilMoisture`, plus the Gieß den Kiez watering CSV (~8 MB) where `treeWatering` is set (Berlin; [soil-moisture.md](soil-moisture.md)) |
| `ingest-telraam-counts` | `25 4,11 * * *` | Yesterday's street counts of citizen Telraam sensors, for cities with `dataSources.telraamCounts` (Berlin zählt Mobilität): the segment GeoJSON and the one or two monthly CSVs covering the day and the four weeks before ([telraam-counts.md](telraam-counts.md)) (twice daily) |
| `ingest-election-results` | `30 5 3 * *` | The latest election's results per area, for cities with `dataSources.electionResults`: Abgeordnetenhaus XLSX (Berlin), Bürgerschaft Stadtteil XLSX (Hamburg), Stadtrat ZIP (München); one download per city per run, joined to the bundled outlines ([election-results.md](election-results.md)) (monthly) |
| `ingest-wastewater` | `0 6 * * *` | Wastewater viral loads: RKI AMELAG for every city with `dataSources.wastewater` (one download), plus LAGeSo for Berlin (daily) |
| `ingest-respiratory-cases` | `15 6 * * *` | RKI lab-confirmed influenza and RSV cases (IfSG) for cities with `dataSources.respiratoryCases` (Berlin, Hamburg): two nationwide TSVs, one download each ([wastewater.md](wastewater.md#reported-cases-rki-ifsg)) (daily; the files change weekly) |
| `ingest-labor-market` | `0 7 * * *` | BA unemployment statistics, the Land or Kreis table in `dataSources.laborMarket` (daily) |
| `ingest-political` | `0 4 * * 1` | abgeordnetenwatch.de representatives and the latest roll-call votes (weekly; skips the API only when the stored data is under 6 days old, so every weekly run refreshes) |
| `ingest-population` | `0 6 1 * *` | Population per small area by provider, for cities with `dataSources.population`: EWR XLSX (Berlin), Stadtteil OGC API (Hamburg), Datenkatalog CSV (Köln), Indikatorenatlas CSVs via CKAN (München) (monthly; [population.md](population.md)) |
| `ingest-feuerwehr` | `0 8 * * *` | Berliner Feuerwehr operations (daily, Berlin-only) |
| `ingest-pollen` | `0 */6 * * *` | DWD pollen forecast |
| `ingest-noise-sensors` | `*/10 * * * *` | Sensor.Community DNMS noise sensors |
| `ingest-council-meetings` | `0 */6 * * *` | BVV OParl + Abgeordnetenhaus PARDOK (Berlin), Bürgerschaft website calendar (Hamburg), SessionNet OParl 1.1 (Köln), RIS RSS (München) |
| `data-retention` | `0 3 * * *` | Prune old data (nightly), seen owner alerts included |
| `watch-sources` | `50 * * * *` | Owner alert for each source whose newest row is past 3× its freshness spec's max age (at least 2 h), and for overdue hand-kept lists; never on start ([owner-alerts.md](owner-alerts.md)) |

Ingestion jobs use conditional `runOnStart` based on DB freshness checks — only stale/missing domains trigger startup API calls. `ingest-aq-grid` and `ingest-ev-charging-status` always run on start, and `data-retention` never does. `summarize-news` has `dependsOn: ['ingest-feeds']`, `ingest-population` has `dependsOn: ['ingest-social-atlas']`.

**Which cities a job serves.** Most jobs loop over `getActiveCities()` and skip a city without the matching `dataSources` entry (budget, appointments, social atlas, population, labour market, wastewater, bathing, water temperature, lift outages, bike sharing, parking, traffic accidents, crime atlas, traffic counts, Telraam counts, electricity, election results, citizen reports, soil moisture, EV charging, heat relief, hospitals, council meetings, noise sensors, roadworks, transit, events…), so they fetch nothing for a city that lacks the source. Each job's `FRESHNESS_SPECS` entry in `app.ts` repeats that filter as its `serves` predicate, so the startup check looks only at the cities the job writes rows for; change the two together. `ingest-appointments` (paid Firecrawl calls) is the one job without it, and keeps the table-wide check ([data-layer.md](data-layer.md#freshness-checks-warm-cachets)). One job has no config entry because its source covers Berlin only, with a hardcoded URL and rows written under `'berlin'`: `ingest-feuerwehr` (wastewater, labour market, bathing and population moved to config on 2026-11-02). Its handler returns before any request when `getCityConfig('berlin')` is undefined, and `app.ts` lists it in `BERLIN_ONLY_JOBS` so that, without Berlin, it is left out of the freshness check and gets no startup run. It stays scheduled (the health endpoint lists every job) and its ticks do nothing. With Berlin active, alone or with other cities, it makes the same requests and writes as before. A new Berlin-only source without a config entry follows the same two steps ([new-data-sources.md](new-data-sources.md)).

**Political data** (`ingest-political.ts`, served at `/api/:city/political/:level`). abgeordnetenwatch.de API v2 (CC0 1.0) for the current Bundestag and state legislature, one city at a time, for each city in `PARLIAMENT_CONFIG`. Levels: `bundestag` and `state` (members grouped by constituency), `state-bezirke` (state members by Bezirk, Berlin only, `STATE_CONSTITUENCY_BEZIRKE`), and two hand-kept levels with a source page and `lastVerified` date each (the server warns 180 days after it): `bezirke` (`BEZIRKSBUERGERMEISTER`, Berlin and Köln) and `mayor` (`OBERBUERGERMEISTER`, Köln and München). Whose mandates count:
- A city-state (Berlin, Hamburg; no `constituencies`): every member of the state parliament, and the Bundestag members whose constituency or Landesliste label names the city.
- A city inside a state (Köln, München): `constituencies: { bundestag, state }` names the constituencies within the city, as abgeordnetenwatch labels them without number and period. Members count when their candidacy was in one of them, whether they won it or came in through a list, so a list member who stood elsewhere in the state is left out. Köln: Bundestag Köln I–III and Leverkusen – Köln IV (shared with Leverkusen), Landtag NRW Köln I–VII. München: Bundestag München-Nord/-Ost/-Süd/-West/Mitte (not München-Land, the Landkreis), Bayerischer Landtag the nine Stimmkreise 101–109; Bavaria gives list seats per Wahlkreis (Oberbayern), but every list candidate also stands in a Stimmkreis, which places them. München's CDU/CSU Bundestag members show as CSU (`unionParty`). A configured name no mandate stood in is logged; a level where no mandate matches keeps its previous data rather than going empty.
- The period is looked up on each run (`fetchCurrentPeriod`: the newest period of type `legislature`, as `election` periods hold no mandates), so a new legislature is picked up without a code change. Berlin's is "Berlin 2026 - 2031" (id 176) since 2026-10-29; its 78 Wahlkreise keep the "`<Bezirk> <n>`" names `state-bezirke` relies on (checked 2026-11-01), now with four-digit numbers from Marzahn-Hellersdorf on ("1001 - Marzahn-Hellersdorf 1 (Berlin 2026 - 2031)").
- **Roll-call votes** (`/api/:city/political-votes`, cache `{cityId}:political-votes`, snapshot `abgwatch-votes`, `lib/political-votes.ts`): the same run, after the members, asks for each parliament's `POLLS_PER_PARLIAMENT` (3) newest polls (`/polls?field_legislature=<period>&sort_by=field_poll_date&sort_direction=desc`) and each poll's votes (`/votes?poll=<id>&range_end=1000`, ~600 KB for the Bundestag's 630). Only the tallies are kept: the whole parliament's yes/no/abstain/absent, the city's members' (matched by mandate id against the members above) and each member's vote, ~5–7 KB per city, Hamburg ~24 KB (all 121 Bürgerschaft members). Polls and votes are fetched once per period and run (`PollFetches`), so the four cities share one set of Bundestag requests: about 16 requests a week in all. A poll whose votes fail or come back incomplete is left out; a failed poll list keeps the previous votes. The skip check reads both `abgwatch-bundestag` and `abgwatch-votes`, so the first run after this feature fetches although the members are fresh. Berlin's Abgeordnetenhaus 2026–2031 has no polls yet (checked 2026-11-03), so Berlin shows Bundestag votes only until it does. A member with no vote on record (joined later) is left out, not counted absent.

The map's political layer colours Bezirk outlines, so each view needs members that map onto Bezirke: Köln's has the Bezirksbürgermeister alone (its constituencies are not Stadtbezirke), and München, with no Bezirk-level office holders, has the tile only ([frontend.md](frontend.md)).

### API

- `getJobs(): JobInfo[]` — name, schedule, lastRun, lastFailure, running, nextRun (for health endpoint). A scheduled tick is skipped while the previous run of the same job is still `running`
- `stop(): void` — stops all cron tasks (for graceful shutdown)
- `triggerJob(name): Promise<boolean>` — runs one job now; returns `false` for an unknown or already-running job (used by the dev-only trigger endpoint)
- Option `onFailure(jobName, err)` — called after any run throws; `app.ts` raises the `job_failed` owner alert from it ([owner-alerts.md](owner-alerts.md))

## Logging (`packages/server/src/lib/logger.ts`)

Factory: `createLogger(tag)` returns `{ info, warn, error, fetch }`.

- **Format:** `2026-03-02T14:30:05Z [tag] message` (no milliseconds)
- `info` → `console.log`, `warn` → `console.warn` with `WARN:` prefix, `error` → `console.error` with `ERROR:` prefix and, given an error, ` — {reason}`; the error object (with its stack) follows on the next line unless it is a timeout, an abort or a bare `fetch failed`, whose stacks say nothing
- `fetch(url, init?)` — wraps `globalThis.fetch`, logs `FETCH {url} -> {status} ({ms}ms)`. Non-ok responses logged at warn level, network errors at error level as `→ ERROR ({ms}ms): {reason}` (re-thrown). URLs truncated at 80 chars.
- `describeError(err)` — the one-line reason both use: walks `cause` and spells out an AggregateError's members, so a failed connect reads `fetch failed: connect ETIMEDOUT 1.2.3.4:443, connect ENETUNREACH …` instead of `[errors]: [ [Error], [Error] ]`; a timeout reads `timed out`.

**Connection attempts:** `index.ts` raises Node's per-address connect attempt (happy eyeballs) from 250 ms to 2.5 s, because a burst of jobs could hold the event loop long enough for a working connect to be dropped in favour of an unreachable next address.

Every server source file uses the logger — no raw `console.*` calls outside `logger.ts` itself.

## Health Endpoint (`packages/server/src/routes/health.ts`)

`GET /api/health` returns:
```json
{
  "status": "ok",
  "uptime": 12345.67,
  "activeCities": ["berlin", "hamburg"],
  "cache": { "entries": 42 },
  "scheduler": { "jobs": [{ "name": "...", "lastRun": "...", "lastFailure": null, "running": false }] },
  "ai": { "gpt-6-luna:berlin": { "model": "gpt-6-luna", "input": 5000, "output": 250, "calls": 5, "estimatedCostUsd": 0.0049 } }
}
```

`ai` comes from `getUsageStats()` in `lib/openai.ts`, keyed `{model}:{city}`. Outside production the router also exposes `POST /api/health/trigger/:jobName`, which calls `scheduler.triggerJob()`.

## Bootstrap Endpoint

`GET /api/:city/bootstrap` (in `routes/bootstrap.ts`) returns these data slots in one response for fast initial page load: news, weather, transit, events, safety, nina, airQuality, airQualityStations, pharmacies, aeds, traffic, construction, waterLevels, floodStatus, liftOutages, electricity, soilMoisture, budget, appointments, laborMarket, wastewater, respiratoryCases, populationSummary, feuerwehr, pollen, noiseSensors, councilMeetings. It is cache-only (`cache.getBatchWithMeta(CK.bootstrapKeys(cityId))`, no DB fallback), so a cold slot is `null`.

## City Configuration (`packages/server/src/config/`)

- `index.ts` — `getActiveCities()` reads `ACTIVE_CITIES` env var (comma-separated IDs, default "berlin"; the Render blueprint sets `berlin,hamburg,koeln,muenchen`), returns matching `CityConfig[]`. `getCityConfig(id)` for single lookup.
- `lib/city-features.ts` — `cityFeatures(city)` lists the features the server ingests for a city, from the same conditions the jobs check; the web configs' `features` must match (`.context/frontend.md`, "City Context").
- News and police map pins: a geocoded place outside the city's `boundingBox` gets no coordinates (`insideCity` in `lib/openai.ts`), since the classifier's location examples are Berlin's and the geocoder searches all of Germany.
- `cities/berlin.ts` — Berlin config with 6 RSS feeds, weather (BrightSky), transit (VBB via `v6.vbb.transport.rest`, 12 stations), events (kulturdaten.berlin, Ticketmaster, gomus), police (berlin.de press-release RSS of Polizei Berlin), roadworks (VIZ Berlin).
- `cities/hamburg.ts` — Hamburg config with 3 RSS feeds (NDR, MOPO, Feuerwehr Hamburg on presseportal.de; licence verdicts in `news.md`), weather (BrightSky), police (Polizei Hamburg's presseportal.de RSS), events from Hamburg Tourismus (`hht`, FTPS, behind a preview gate; [events-safety.md](events-safety.md#hamburg-tourismus)), roadworks (the Bauweiser OGC API, [roadworks.md](roadworks.md)), council meetings from the Bürgerschaft's website calendar (`councilMeetings.hamburgBuergerschaft`, [council-meetings.md](council-meetings.md); no Bezirksversammlung source). Transit from HVV's Geofox GTI (`transit.provider: 'geofox'`, [transit.md](transit.md#hamburg)), fetched only when `GEOFOX_USER` and `GEOFOX_PASSWORD` are set; without them the job and the startup freshness check skip Hamburg (`ingestsTransit`), while the `transit` feature follows the config alone (`hasTransitSource`).
- `cities/koeln.ts` — Köln config with the Germany-wide sources: weather (BrightSky, DWD warnings by the warn region `Stadt Köln`), NINA (ARS `053150000000`), defibrillators from the OSM boundary at admin level 6, DWD pollen (region 40/41) and the PEGELONLINE Rhein gauge Köln; roadworks (the city's WFS, 10 layers, permit periods); plus 4 feeds (WDR Rheinland, Kölner Stadt-Anzeiger, EXPRESS, Stadt Köln; licence verdicts in `news.md`) and police (Polizei Köln's presseportal.de RSS, which also covers Leverkusen), both since 2026-11-01, so Köln makes LLM calls (classification, briefing in de/en, police places); the city's own events (`stadt-koeln` open data, [events-safety.md](events-safety.md#events)) and council meetings from its SessionNet OParl 1.1 body (`councilMeetings.oparlBody`, [council-meetings.md](council-meetings.md)). No transit. Active in the web build; served when `ACTIVE_CITIES` names `koeln`.
- `cities/muenchen.ts` — München config with 2 feeds since 2026-11-01 (BR24 Oberbayern, an RSS 1.0/RDF feed, and Feuerwehr München on presseportal.de), so it makes LLM calls for classification and the de/en briefing; no police feed (`events-safety.md`). Roadworks from the Geoportal WFS, filtered server-side; council meetings from the RIS RSS feeds (`councilMeetings.muenchenRis`, [council-meetings.md](council-meetings.md)); no transit or events (no open events feed exists). Otherwise the Germany-wide sources, like Köln: weather (BrightSky, DWD UV matched by the name `München`, DWD warnings by the warn region `Kreis und Stadt München`, which DWD uses for city and Landkreis together), NINA (ARS `091620000000`), defibrillators from the OSM boundary at admin level 6, DWD pollen (region 120/121). No river level: the Isar through München is a Bavarian water, not on PEGELONLINE; the flood class of the Isar gauges München and Puppling comes from the LHP instead (`floodStatus`, [water-levels.md](water-levels.md#flood-status-lhp)). Active in the web build; served when `ACTIVE_CITIES` names `muenchen`.

Adding a city = adding a config file + registering in `ALL_CITIES` + setting `ACTIVE_CITIES` env var, plus the web side (its own config file, `ALL_CITIES` and the hardcoded `ACTIVE_CITY_IDS` in `packages/web/src/config/index.ts`). The full steps, including the code keyed to a city ID, are in the `add-city` skill (`.claude/skills/add-city/SKILL.md`) and the README's "Adding a City".

## Environment Variables

The one list, with what each variable gates, is in [`deployment.md`](deployment.md#environment-variables). Keep it there when adding a `process.env` read.

**Reasoning effort values** depend on the model family. `gpt-5`, `gpt-5-mini`, `gpt-5-nano` (dated or not): `minimal | low | medium | high`. `gpt-5.<n>-*` and `gpt-6-*`: `none | low | medium | high | xhigh | max` (GPT-6 rejects `minimal`). A value outside the model's set is logged and treated as unset. Unset falls back to the site's default effort (summaries `high`, news `medium`, police `none`) when the model supports it; otherwise no effort is sent and the API default applies. So a rollback such as `OPENAI_GEO_MODEL=gpt-5-nano` sends exactly the pre-GPT-6 request. `OPENAI_FILTER_MODEL=gpt-5-nano` rolls back both sites, but news then sends `reasoning_effort: medium` explicitly, because gpt-5-nano supports it; that is the family's API default, so behaviour matches the old request. A briefing rollback needs both variables: `OPENAI_MODEL=gpt-5-mini` alone sends `gpt-5-mini@high` (gpt-5-mini supports `high`), so add `OPENAI_SUMMARY_EFFORT=medium` to get the old request's effort. `OPENAI_FILTER_MODEL=gpt-5.6-luna` alone gives news `gpt-5.6-luna@medium` and police `gpt-5.6-luna@none`. Effort reaches the API through `modelKwargs.reasoning_effort` — LangChain's own `reasoning` option is silently dropped for `gpt-6-*` IDs by @langchain/openai 1.2.x. Max tokens, temperature and top_p are never set.

## Utility Libraries

| File | Purpose |
|---|---|
| `lib/hash.ts` | `hashString`: SHA-256 truncated to 12 hex characters. Used for dedup and cache keys everywhere. |
| `lib/cache-keys.ts` | `CK`, the one source of cache key strings, including `CK.bootstrapKeys(cityId)`. |
| `lib/validate-city.ts` | `validateCity` middleware on `/api/:city`: a malformed id gets 400, an unknown or inactive city 404. |
| `lib/brightsky.ts` | BrightSky forecast fetch, icon → WMO code mapping, apparent temperature, daily roll-up. |
| `lib/rate-gate.ts` | Serializes concurrent calls with minimum gap. Factory: `createRateGate(minGapMs)`. |
| `lib/rss-parser.ts` | RSS 2.0 + Atom parser using `fast-xml-parser`. Returns `FeedItem[]`. |
| `lib/openai.ts` | The LLM call sites (`summarizeHeadlines`, `filterAndGeolocateNews`, `geolocateReports`) and per-model, per-city token usage (`getUsageStats`). |
| `lib/geocode.ts` | Nominatim-first geocoding (1 QPS, free). Falls back to LocationIQ when rate-limited and `LOCATIONIQ_TOKEN` is set. |
| `lib/parse-history.ts` | `parseHistoryDays(raw, maxDays)` parses the `?range=Nd` query param of the history endpoints; a value above `maxDays` or malformed returns `null`, and the route then uses its default. |
| `lib/llm-client.ts` | Per-call-site model + reasoning effort (`resolveSiteTarget`; `defaultSiteTarget` gives the code default without env), `getModel`, the single structured-output call path `invokeStructured`, and `MODEL_PRICING`. |
| `lib/llm-prompts.ts` | The three LLM prompts and Zod schemas behind request builders (`buildBriefingRequest`, `buildFilterRequest`, `buildGeoRequest`), shared by production and the model-eval harness. |

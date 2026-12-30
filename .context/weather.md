# Weather System

## Data Flow

1. **Ingestion** (`packages/server/src/cron/ingest-weather.ts`) — Runs hourly. Routes per `city.dataSources.weather.provider`. For `'brightsky'` cities (today: Berlin, Hamburg, Köln, München), calls the adapter at `packages/server/src/lib/brightsky.ts`, which assembles `WeatherData` from BrightSky's `/current_weather` + `/weather` (7-day range) endpoints. For German cities, the job first reads DWD's severe-weather warnings.json once per run, before and apart from BrightSky, then fetches each city's BrightSky forecast and its DWD UV index. Air quality is fetched alongside from Open-Meteo's separate `air-quality-api.open-meteo.com` host (not affected by the per-IP forecast quota). Writes to cache key `{cityId}:weather` (TTL 3600s) and persists to Postgres if DB connected.

   A city whose BrightSky fetch fails is retried once, 30 s after the other cities are done; only a second failure fails the job (and raises the owner's `job_failed` alert). On 2026-12-14 a single failure in the startup run, right after a restart, paged the owner although every later hourly run worked; the server log for that run was not available, so the exact upstream error is not known. A city whose BrightSky fetch fails twice still gets the run's DWD warnings, on its cached last weather: that copy keeps its old `fetchedAt`, is not stored, and lives 3600 s in the cache.

   If warnings.json can't be read in 2 runs in a row (`DWD_FAILED_RUNS_BEFORE_FAILING`), the job fails and raises the existing `job_failed` alert.

   If a city's `provider` has no adapter, the cron logs a warning and skips that city — DE cities continue to update normally. See "Adding a non-German city" below.

2. **API** (`packages/server/src/routes/weather.ts`) — `GET /api/:city/weather` returns cached data, falls back to Postgres, then to an empty structure.

3. **Frontend** — the dashboard tile `packages/web/src/components/strips/WeatherStrip.tsx` and the top-bar popover `packages/web/src/components/layout/WeatherPopover.tsx`. Both use `useWeather()` (refetch 15 min) and render current conditions via WMO weather code → emoji and translated name (`packages/web/src/lib/weather-codes.ts`, names under `panel.weather.code.*`). Both show today's DWD UV index in the conditions row through `components/UvIndexToday.tsx` (see "DWD UV index" below), and list the city's DWD warnings above the current conditions through `components/WeatherWarnings.tsx`; the top bar's weather chip shows the most serious level in force, and severe and extreme warnings also show in the banner above the map (see "DWD warnings on screen" below). Without current conditions (the route's empty structure has `current: null`) both still show the warnings and whatever hourly and daily forecast there is, with `panel.weather.empty` ("No current weather data") where the conditions would be; the top bar hides its chip then. The air-quality tile likewise shows `panel.airQuality.empty` when the route answers `data: null`.

## Data Sources

### BrightSky (German cities)

- **Endpoints**: `https://api.brightsky.dev/current_weather`, `/weather`, `/alerts`
- **Auth**: None
- **Rate limit**: No documented per-IP enforcement (public instance handles 2M+ req/day). Replaced Open-Meteo specifically because Render's shared egress IP exhausts Open-Meteo's 10k/day per-IP quota.
- **Source data**: DWD station observations + MOSMIX forecast model — same primary source DWD itself uses.
- **Adapter responsibilities** (in `lib/brightsky.ts`):
  - `iconToWmoCode(icon)` — maps BrightSky's icon enum (`clear-day`, `partly-cloudy-day`, `cloudy`, `fog`, `wind`, `rain`, `snow`, `sleet`, `hail`, `thunderstorm`, plus night variants) to a representative WMO code present in `weather-codes.ts`. Throws on unknown icons to surface upstream enum changes loudly.
  - `apparentTemp(temp, humidity, windKmh)` — Steadman formula. BrightSky doesn't provide apparent temperature; we compute it from `temperature` + `relative_humidity` + `wind_speed_10`.
  - `rollUpDaily(hourly, lat, lon, timezone)` — BrightSky has no daily-aggregate endpoint. Buckets hourlies by **local date** (per `city.timezone`, not UTC), computes `high`/`low`/`precip`, picks the icon at the entry closest to 12:00 local. Sunrise/sunset come from `suncalc` (MIT, no API call); emitted as UTC ISO strings.

### DWD severe weather alerts (German cities)

- **Endpoint**: `https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json` (no auth), the feed behind DWD's WarnWetter app; one file for all of Germany.
- **Format**: JSONP, `warnWetter.loadWarnings({ time, warnings, vorabInformation, copyright });`. `warnings` maps each warncell id to a list of entries `{ state, stateShort, regionName, type, level, start, end, event, headline, description, instruction, altitudeStart, altitudeEnd }`; `start`/`end` are epoch milliseconds and `end` is null for an open-ended warning. `vorabInformation` holds pre-announcements in the same shape. Never verified against a live payload from the dev VM (dwd.de is blocked there); the shape and level scale come from other open-source readers of this feed.
- **Levels**: DWD's warning tiers plus one: 1 pre-announcement, 2 Wetterwarnung (yellow), 3 markantes Wetter (orange), 4 Unwetter (red), 5 extremes Unwetter (violet); heat warnings use 10 (starke) and 11 (extreme Wärmebelastung).
- **Parsing**: `lib/dwd-warnings.ts`. `fetchDwdWarnings` in `ingest-weather.ts` fetches the file once per run and checks its shape with `isDwdWarningsPayload`; `parseDwdWarnings(json, cityWarnRegions(city))` keeps entries from the city's warn regions. A city with `dataSources.weather.dwdWarnRegion` gets that region alone, matched by its exact name (case-insensitive): Köln `Stadt Köln`, because a city inside a state can share its name with the Landkreis around it and a substring match would take in the Landkreis's warnings too. München is `Kreis und Stadt München`: DWD warns for city and Landkreis together there (and in other Bavarian cities such as Augsburg and Regensburg), so the city can't be told apart. Check region names against DWD's live `dwd:Warngebiete_Kreise` layer (maps.dwd.de GeoServer), not `cap_warncellids_csv.csv`, which dates from January 2023 and still lists a "Stadt München" (109162000) that warnings never use. A city without it (Berlin, Hamburg) gets every region whose `regionName` contains the city name (case-insensitive; so `city.name` must be the German spelling DWD uses, and the UV lookup below depends on it too). The parser maps levels to `severity`: 3 → `moderate`, 4 → `severe`, 5 → `extreme`, 10 → `moderate`, 11 → `severe`. Levels 1 and 2, unknown levels and `vorabInformation` are left out. Alerts of levels 10 and 11 carry `kind: 'heat'` (absent on the others and on data stored before 2026-11), which the heat-relief hint reads ([heat-relief.md](heat-relief.md)). A warning covering several of the city's warncells (same level, headline, start and end) is kept once. `validUntil` is `end` as ISO, or `''` when open-ended. A non-OK answer, a network error or timeout, or a payload without a `warnings` object keeps each city's earlier warnings that are still in force (`warningsStillInForce`; from the cache, else the newest stored weather), and these are stored again with the new forecast. A file that is read and lists nothing for the city clears them.
- **Diagnostics**: `npm run check:weather` fails when the payload lacks the `warnings` object or an entry lacks a numeric `level` or a string `headline`/`regionName` (`assertDwdWarningsShape`), and prints how many entries fall in the city's regions and how many are shown. Since warnings.json lists only regions with a warning in force, it cannot confirm a `dwdWarnRegion` name; DWD's warn-cell list can (`.claude/skills/add-city/source-lookups.md`).
- **Display**: see [DWD warnings on screen](#dwd-warnings-on-screen) below. NINA skips DWD-sourced warnings because they arrive here.
- Could be replaced with BrightSky's cleaner JSON `/alerts` endpoint as a follow-up.

### DWD UV index (German cities)

- **Endpoint**: `https://opendata.dwd.de/climate_environment/health/alerts/uvi.json` (no auth). One file for many German cities, updated once a day in the morning.
- **Format**: `{ forecast_day: "YYYY-MM-DD", last_update, next_update, content: [{ city: "Berlin", forecast: { today, tomorrow, dayafter_to } }] }`. Each value is the expected daily maximum UV index (whole numbers). The test fixture in `ingest-weather.test.ts` follows this shape; `npm run check:weather` prints the live `forecast_day` and values.
- **Parsing**: `parseDwdUv(json, city.name)` in `ingest-weather.ts` matches the city by name (case-insensitive) and returns `{ today, tomorrow, dayAfter, forecastDay }`, or null when the city is missing or a value is not a non-negative number. `forecastDay` comes from `forecast_day`, falling back to the date of `last_update`, and is left out when neither has one.
- **Storage**: `data.dwdUv` in the cache and in the weather snapshot (`saveWeather`). `WeatherDataSchema` keeps it on DB reads; a malformed `dwdUv` is dropped without failing the weather read. Snapshots written before 2026-10 have no `dwdUv`.
- **Display**: `uvIndexForToday()` (`packages/web/src/lib/uv-levels.ts`) picks today's value in the city's time zone: `today` on `forecastDay`, `tomorrow` the day after (before DWD's next morning update), `dayAfter` the day after that, and nothing later. `UvIndexToday` renders it as "UV max 4 ● Moderate": the label `panel.weather.uvMax` (it says "max" because the row's humidity and wind are current readings), value, WHO colour dot (`getUvLevel`) and the translated level (`panel.weather.uvLevel.*`), with `panel.weather.uvTodayHint` as tooltip. Hidden for cities without DWD data.
- Per-hour and per-day UV from the old Open-Meteo path are no longer populated post-migration.

### DWD heat trend (German cities)

- **Endpoint**: `https://opendata.dwd.de/climate_environment/health/forecasts/heat/hwtrend_YYYYMMDD.json` (no auth, CC BY 4.0). One file per day for every warn region; DWD keeps only the last few. `fetchDwdHeatTrend` in `ingest-weather.ts` asks for today's file (German date) and falls back to yesterday's on a 404.
- **Format and parsing**: `parseDwdHeatTrend(json, isCityRegion, issued)` in `lib/dwd-heat-trend.ts` takes the city's warn region with the same matcher as the warnings (`cityWarnRegions`) and returns `{ issued, days }`: one code per day for 8 days from `issued` (0 none, 1 strong-heat warning, 2 extreme-heat warning, 3 heat trend active). The first matching region counts ("Land Berlin", "Hansestadt Hamburg", "Stadt Köln", "Kreis und Stadt München"); a `Trend` that is not whole numbers 0–3 gives none.
- **Storage**: `data.dwdHeatTrend` in the cache and the weather snapshot; `WeatherDataSchema` drops a malformed one without failing the read. A failed fetch leaves it out.
- **Display**: only through the heat-relief hint in the weather tile (`heatSignal`, [heat-relief.md](heat-relief.md#dwd-heat-signal)).

### DWD warnings on screen

- **Rows** (`WeatherWarningList` in `packages/web/src/components/WeatherWarnings.tsx`, in the tile and the popover): each warning's level as a coloured badge with its name (`panel.weather.warning.level.*`; in German DWD's terms Markante Wetterwarnung, Unwetterwarnung, Extremes Unwetter), when it ends, DWD's `headline` as issued (German, in a `<SourceText lang="de">` so it keeps its word order in Arabic and a screen reader reads it as German) and the source line `panel.weather.warning.source` (Deutscher Wetterdienst). `description` is not rendered, and `WeatherAlert` has no start time to show.
- **Levels** come from `severity` (`weatherWarningLevel` in `lib/official-warnings.ts`, colours in its `WARNING_LEVEL_STYLES`): `moderate` orange, `severe` red, `extreme` violet, after DWD's colours. Any other value shows as a plain "Wetterwarnung" in orange. Badge text is at least 4.5:1 and the row text on the level's tint at least 9:1, in both themes.
- **End** (`formatWarningEnd`): on the city's clock whatever the browser's zone, "Bis 18:00 Uhr" on the city's day, "Bis morgen, 06:00 Uhr" on the next, the weekday and date beyond that (Latin digits in every language), "Bis auf Weiteres" when `validUntil` is empty or unreadable.
- **In force** (`warningsInForce`, `hooks/useWarningsInForce.ts`): the hourly ingestion keeps a warning in the data for up to an hour past its end, so the rows, the top-bar badge and the banner leave out a warning 5 minutes after its end (`WARNING_END_GRACE_MS`, room for a device clock that runs a little fast) and check again when the next one runs out, while the page stays open. A warning without a readable end counts as in force.
- **Top bar**: the weather chip adds a badge for the most serious level among the warnings in force (`highestWarningLevel`, `lib/official-warnings.ts`) with a short word (`panel.weather.warning.short.*`: Warnung, Unwetter, Extrem), and its accessible name ends with the level's full name, e.g. "Wetter: 13°, Unwetterwarnung".
- **Banner above the map** (`WarningBanner`, [frontend.md](frontend.md)): the severe and extreme warnings in force also join the civil-protection warnings there, so they are on the first screen at every width; moderate ones stay in the tile, popover and chip. In the banner they take its colours (`alert-severe`, `alert-extreme`, the same as a civil-protection warning of that level) rather than DWD's, open with the `description` in view (on a phone only the banner's first urgent warning does; the rest start collapsed to headline, source, level and end), carry `role="alert"`, and name the source (`nina.dwd`), the level and the end under the headline. They can be dismissed there (not in the tile); `WeatherAlert` has no id, so the dismissal is keyed to a fingerprint of the level, headline, end and text, and the warning shows again once any of them changes.
- The source line names DWD for every warning because `alerts` is filled from DWD only; a provider that adds warnings from elsewhere has to carry its source.

### Air quality (all cities)

- **Endpoint**: `https://air-quality-api.open-meteo.com/v1/air-quality`
- This is a separate Open-Meteo host with its own quota; still working today. Migrating off Open-Meteo for AQ is a future decision if the same shared-IP issue manifests here.
- **Route on a cache miss**: `GET /api/:city/air-quality` calls Open-Meteo itself when `{cityId}:air-quality` is empty (TTL `AIR_QUALITY_TTL_SECONDS`, 3600s, no longer than the hourly weather run's interval, so it can lapse briefly while a run is under way; while BrightSky fails the run never reaches air quality, which then only this route refills). The call goes through `cache.fetch`: all concurrent requests share it, and a failure is negative-cached for 30s, during which the route answers `{ data: null, fetchedAt: null }` without calling upstream ([data-layer.md](data-layer.md#patterns)).
- **Upstream data and attribution**: Open-Meteo serves the CAMS European air quality forecast (Copernicus Atmosphere Monitoring Service, ENSEMBLE data) and computes the European AQI from it. Open-Meteo asks users to credit both itself and the CAMS data provider, and the Copernicus licence asks for the notice "Contains modified Copernicus Atmosphere Monitoring Service information [year]" plus a statement that neither the European Commission nor ECMWF is responsible for its use. Both credits are on the Sources page (`packages/web/src/pages/SourcesPage.tsx`); keep them there while this endpoint is in use.

### Official stations (UBA)

Every city also has its state network's official stations from the Umweltbundesamt's Air Data API (dl-de/by-2-0), stored and archivable unlike WAQI. They are badges on the same air-quality map layer and feed the tile's pollutant values. WAQI is their fallback: while a city's UBA readings are fresh (newest under 4 h old) the server sends no WAQI points and the grid job does not ask WAQI; only when they are stale or missing do the WAQI points and the tile's WAQI list appear, and the UBA stations are then not served. See [air-quality-stations.md](air-quality-stations.md).

### AQI scales on screen

Two index scales are on screen, plus UBA's five-class index at the official stations (`getUbaLevel`, `panel.airQuality.ubaLevel.*`; map badges, popups and the tile's official station list). `packages/web/src/lib/aqi.ts` holds both band sets; never colour or name a value with the other scale's bands.

| Display | Values from | Scale |
|---|---|---|
| Header AQI chip and popover, air-quality tile headline and scale bar | Open-Meteo `european_aqi` (weather job above) | European AQI, `getAqiLevel`: good ≤20, fair ≤40, moderate ≤60, poor ≤80, very poor ≤100, extremely poor above |
| Map badges and popups of Sensor.Community points | PM2.5/PM10 converted on the server (`pmToEuropeanAqi` in `ingest-air-quality-grid.ts`) | European AQI, labelled "AQI" |
| Map badges and popups of WAQI points; the tile's station list | WAQI `map/bounds` (`ingest-air-quality-grid.ts`), cached unconverted | US EPA AQI, `getUsAqiLevel`: good 0–50, moderate 51–100, unhealthy for sensitive groups 101–150, unhealthy 151–200, very unhealthy 201–300, hazardous 301+, in the standard AirNow colours; labelled "US AQI" |

The grid keeps both kinds in the field `europeanAqi`. The web tells a WAQI point by its aqicn.org link (`isWaqiStation`, `gridPointScale`). The US band names are `panel.airQuality.usLevel.*`, separate from the European `panel.airQuality.level.*`. The tile's station list (WAQI only) has a "US AQI" heading and credits the World Air Quality Index Project and originating agencies under the list (`panel.airQuality.stationCredit`).

### WAQI terms: shown live, not archived, credited

WAQI's API terms (https://aqicn.org/api/tos) say its data may not be redistributed as cached or archived data, and make attribution to the World Air Quality Index Project and the originating agencies mandatory. The air-quality grid follows them:

- **No archive.** `ingest-air-quality-grid.ts` puts the merged grid (WAQI + Sensor.Community) in the in-memory cache only. The `aqi-grid` snapshot stores the Sensor.Community points alone, and nothing when there are none. The retention job deletes `aqi-grid` rows older than 6 hours (`AQ_GRID_MAX_AGE_MS` in `db/reads.ts`, the age limit of `loadAirQualityGrid`), the newest one included (it must never be marked `keepLatest`), so stored rows serve only the route's DB fallback and cache warming. There is no AQI history endpoint; do not build one, or any other archive, from WAQI values.
- **Restarts.** `ingest-aq-grid` has no freshness spec and runs on every start (`runOnStart: true` in `app.ts`; one WAQI call per active city plus the Sensor.Community calls), because a fresh stored row lacks the WAQI stations. Until that run finishes, the grid warmed from Postgres has Sensor.Community points only. Synthetic mode creates no scheduler, so it makes no such run.
- **Cache miss while running.** The grid is cached for 36 minutes (`AQ_GRID_TTL_SECONDS`, the 30-minute interval + 20%, shared with the route's DB fallback and cache warming), so a slow run does not let the entry expire. If runs fail until it does, the route's DB fallback serves Sensor.Community points only until a run succeeds. With nothing stored either, the route runs the ingestion itself through `cache.fetch`: one run for all concurrent requests, and a run that yields no points is negative-cached for 30s (the DB fallback is still tried on each request meanwhile).
- **Credit.** While the map's air-quality layer shows WAQI stations, its source carries an attribution such as "© World Air Quality Index Project, European Environment Agency, BLUME" (`waqiMapAttribution` in `packages/web/src/lib/aqi.ts`), which the map's attribution control lists. The tile credits WAQI and the originating agencies under its station list, and the Sources page entry names the agencies per city. The agencies per city are in `WAQI_AGENCIES` (same file): the European Environment Agency plus BLUME (Berlin), HaLm alone (Hamburg), the EEA plus LUQS of LANUK NRW (Köln; aqicn still prints its old name LANUV) or the EEA plus LÜB of the Bayerisches Landesamt für Umwelt (München). A city without an entry gets a generic credit, so a new city needs one. Checked on 2026-11-01 against the aqicn.org pages of the stations in each bounding box (`api.waqi.info/mapq/bounds`; most, not all, pages read): none credits the Umweltbundesamt, which earlier entries named. The bounding boxes reach into neighbouring states, so a station there may come from another state network. Check the stations' aqicn.org pages when adding a city or changing a bounding box.

## Key Types

`WeatherData` (in `@city-monitor/shared`) — the contract:

```typescript
interface WeatherData {
  current: CurrentWeather;   // temp, feelsLike (Steadman), humidity, precipitation, weatherCode, windSpeed, windDirection
  hourly: HourlyForecast[];  // time (UTC "YYYY-MM-DDTHH:MM", no offset), temp, precipProb (null→0), weatherCode
  daily: DailyForecast[];    // date (local), high, low, weatherCode, precip, sunrise, sunset (UTC ISO)
  alerts: WeatherAlert[];    // populated by DWD direct call for German cities
  dwdUv?: DwdUvForecast;     // today, tomorrow, dayAfter, forecastDay? (German cities only)
}
```

`hourly[].time` has been UTC since the BrightSky switch (Open-Meteo sent local time); the synthetic data writes it the same way. The tile and the popover read it with `forecastInstant()` and show hours, "now", the hourly sampling and "today" on the city's clock (`city.timezone`) through `packages/web/src/lib/city-time.ts`, whatever the browser's zone. A time ending in `Z` or an offset is read as written. Keep the offset-less shape: stored snapshots and other deployments rely on it.

Optional fields `current.uvIndex`, `current.uvIndexClearSky`, `hourly[].uvIndex`, `daily[].uvIndexMax`, `daily[].uvIndexClearSkyMax` are no longer populated post-migration (BrightSky doesn't expose UV). The conditions row reads `dwdUv` instead; the hourly and daily UV cells in the tile and popover still read the old fields and stay empty.

## DB Schema

Snapshot type `'open-meteo'` in `snapshots.type` is a **historical opaque key** retained to avoid a Drizzle migration touching 6 reference sites (`schema.ts` enum + `reads.ts` × 2 + `writes.ts` + the `FRESHNESS_SPECS` entry in `app.ts` + `data-retention.ts`). The data inside is now BrightSky-sourced. Renaming is a follow-up.

## Diagnostics

When weather appears stale in production, run `npm run check:weather` (from `packages/server/`) to probe all upstreams (BrightSky × 3, Open-Meteo air-quality, DWD warnings, DWD UV) end-to-end. Exits 0 if all return 200 + the expected shape, 1 if any fail. Add `-- --city hamburg` (or `koeln`, `muenchen`) for another configured city.

## Adding a non-German city

Today only `'brightsky'` is implemented in the adapter dispatcher. To add e.g. London:

1. Add the city config (`packages/server/src/config/cities/london.ts`) with `dataSources.weather.provider: 'weatherapi'` (or another global provider you add to the literal union in `shared/types.ts`).
2. Implement an adapter `packages/server/src/lib/weatherapi.ts` exporting `fetchWeatherApiForecast(city: CityConfig): Promise<WeatherData>`. Mirror the BrightSky adapter shape: HTTP fetches, transforms to the same `WeatherData` contract, computes `feelsLike` if the upstream doesn't provide it, throws on non-OK.
3. Add a branch in `ingest-weather.ts:createWeatherIngestion` for the new provider value.

**Recommended provider for global coverage**: [WeatherAPI.com](https://www.weatherapi.com/pricing.aspx) — free 100k calls/month, **per-account API key** (not per-IP, so Render's shared egress is not an issue), includes current + forecast + AQ + alerts. The API key goes in `process.env.WEATHERAPI_KEY`. The check script (`check-weather-sources.ts`) should grow corresponding probes for any new provider.

Until an adapter is added, the cron logs `no weather adapter for provider 'X' — see .context/weather.md to add one` once per cron run for that city and continues with other cities. DE cities are unaffected.

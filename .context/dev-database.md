# Dev Database with Synthetic Data

A local Postgres filled with made-up data for one city, Berlin unless `--city` names another, for every dashboard tile and map layer that city has, and an API mode that serves it with no cron jobs, no API keys, no `.env` and no outbound requests. Use it to work on the frontend or the API without production access. Memory mode serves the same data set with no Postgres and no Docker at all.

## Commands

```bash
# No Docker: the data set generated at startup and held in memory
npm run dev:memory                       # API on port 3001; `-- --city hamburg`, `-- --seed 7`; PORT=3101 for API-only work (the web proxy asks 3001)
npm run dev --workspace=packages/web     # second terminal: web app on port 5173

# With the docker Postgres

docker compose up -d db                  # Postgres 17 on localhost:5434 (db city_monitor_dev, user cmdev)
npm run db:seed                          # migrate, wipe, seed; `npm run db:seed -- --seed 7` for another data set
npm run dev:synthetic                    # API on port 3001 in synthetic mode
npm run dev --workspace=packages/web     # second terminal: web app on port 5173

npm run db:seed -- --city hamburg        # another city in config/index.ts instead of Berlin
npm run dev:synthetic -- --city hamburg  # serve that city: pass the city the seed wrote
```

Both root scripts build `shared` first, because the server imports its compiled Zod schemas. Port 3001 must be free, so stop a regular `npm run dev` first.

- **`db:seed` wipes without asking.** It empties every app table in the docker `db` on each run. Keep nothing there you want to keep.
- **A volume set up with `db:push` makes the migrator fail.** Such a database has tables but no migrations journal, and the seed stops with "relation already exists". Run `docker compose down -v` to delete the volume and its data, then `docker compose up -d db` and seed again.

## Pieces (`packages/server/src/`)

- `synthetic/generate.ts` — `generateSyntheticCityData({ now, seed, city })`, and `generateSyntheticData({ now, seed })` for Berlin with every data set present.
  - The same seed and `now` give the same data (mulberry32), and every timestamp is relative to `now`. Berlin's data does not depend on how other cities are generated.
  - A city gets the data sets its ingestion would write, and no others: `COVERED` holds the condition for each, mirroring the cron jobs (a `dataSources` entry, transit stations to ask, a weather provider ingest-weather has an adapter for, the country, a pharmacy postcode, or Berlin only), and `syntheticCoverage(city)` lists them. Hamburg's events are HHT's (`source: 'hht'`, some with a booking link), which the API serves like any events (the preview gate is open; `HHT_EVENTS=false` hides them), in synthetic mode too. Hamburg has no transit, appointments, budget, social atlas, population, fire brigade, noise sensors or district politics; its council meetings are the Bürgerschaft's, and its bathing spots sit at the generator's anchors with no district or water body. Every city gets wastewater and labour market (and 23 months of labour-market history); an AMELAG city's wastewater has all four pathogens on one sample date and `plantCount` = its number of plants. Berlin and Hamburg also get made-up RKI flu and RSV case counts for the Meldewoche before last (`rki-ifsg-cases`). Köln's synthetic events all come from its one source (`stadt-koeln`), every city gets lift outages at two DB stations (`stationLifts`), and Köln KVB's as well; every city gets hospitals (`generateHospitals`, up to eight at the generator's anchors across the tiers, as production holds with the Klinik-Atlas on, its default); Köln and München get 60 citizen reports each over the last 14 days (`open311-reports`, links to example.com); Köln and München get council meetings, with their districts taken from the generator's anchors since their configs list none.
  - Places come from rough Bezirk centres inside the city's bounding box, for a city whose Bezirk outlines the web app has (all four; `generate.test.ts` checks each centre lies in its own outline, for every file in `packages/web/src/data/districts/`). Any other city gets places spread around its centre, named after the city, and no district fields.
  - Text is German and marked `[Synthetisch]`, people are `Testperson NNN` and links go to example.com. There is no real news or police text.
  - Shapes come from `shared/types.ts`. Budget, appointments, wastewater and council meetings reuse the ingestion helpers.
  - The briefing's model is `synthetic-seed-<seed>`, so the database records which seed it holds.
- `synthetic/seed.ts`
  - `openLocalDatabase(url)` runs the guard and connects. `wipeDatabase` and `seedDatabase` take only a handle it returned, and throw for anything else. The handle is frozen, so its `db` cannot be swapped for another connection after the guard ran.
  - `wipeDatabase` truncates every table in the Drizzle schema, but not Drizzle's migrations journal.
  - `seedDatabase` writes through the `save*` functions in `db/writes.ts`, each data set the city's data holds.
  - For the history endpoints it also writes a week of hourly weather and water-level snapshots and 23 months of labour-market snapshots. The air-quality grid gets the current snapshot only, as in production.
- `scripts/seed-synthetic.ts` — `db:seed`: `--city` (default `berlin`) and `--seed`, the guard, then the `drizzle-orm` migrator (the same journal table `npm run db:migrate` uses), then wipe and seed. It refuses a city `config/index.ts` does not register.
- `dev-synthetic.ts` — `dev:synthetic`:
  - runs the guard and sets `DATABASE_URL` and `ACTIVE_CITIES=<--city, default berlin>` in code, refusing a city the config does not register;
  - blocks outbound `fetch`;
  - calls `createApp({ synthetic: true })`;
  - caches the current air quality. Production keeps air quality in the cache only, so the seed has no table to write it to. The entry reads the seed from the briefing's model, and the values depend on the seed alone, so they match the seeded data set.

- `synthetic/memory.ts` — `cacheSyntheticData(cache, data, now)` puts one city's generated data into the cache under the keys and in the shapes `warmCache` reads it into from a seeded database: news as the digest (relevant items only), events upcoming only, police reports newest first, water levels and appointments with the row's time, and the history ranges the web app asks for (weather and water levels 7 days, labour market 365), built with the same point functions as `loadWeatherHistory` and its siblings. `TO_CACHE` has an entry per data set, so TypeScript refuses a new one without it. Every entry is dated `now` and kept for a year, since no database stands behind it.
- `dev-memory.ts` — `dev:memory`: `--city` (default `berlin`) and `--seed` (default 1); deletes `DATABASE_URL` and sets `ACTIVE_CITIES` in code, blocks outbound `fetch`, calls `createApp({ synthetic: true })` (which then runs with no database), refuses to go on if a database was opened anyway, then generates the data set and caches it. `PORT` picks the port (default 3001).

## Memory mode

`npm run dev:memory` needs Node only. It serves the data set `db:seed` would write for the same city and seed, with the same synthetic-mode switches below, but nothing is stored: a restart generates it again, dated the new start.

- **It does not age.** The entries outlive the [Ageing](#ageing) limits, because those are reads of the database, which memory mode has none of.
- **History only in the web app's ranges.** A history endpoint asked for another `range` finds no cache entry and returns an empty list.
- **Use the docker database** for work on the reads, writes, migrations, retention or cache warming: memory mode skips all of them.

## Guard (`synthetic/local-guard.ts`)

The seed, the wipe and synthetic mode read `SYNTHETIC_DATABASE_URL`, falling back to the docker-compose URL. They never read `DATABASE_URL`. `assertLocalDatabaseUrl` refuses a URL in any of these cases, and says which:

- its host is not localhost or 127.0.0.1. IPv6 `::1` is refused too, because postgres.js cannot connect to a bracketed host;
- it lists several hosts (postgres.js multi-host syntax, percent-encoded commas included);
- it has no host or no database name, since postgres.js would then fall back to `PGHOST` or `PGDATABASE`;
- it has a query parameter other than `sslmode`, `connect_timeout` or `application_name`, in any case. postgres.js sends query parameters as startup parameters, where `database` or `user` override the URL's, and libpq tools honour `host` and `hostaddr`;
- its database is not `city_monitor_dev`. A local port can be an SSH tunnel or port forward to a remote server, so another local database needs `SYNTHETIC_ALLOW_DATABASE_NAME=<name>`.

The error names the host or the database but never the password.

## Synthetic mode

`createApp({ synthetic: true })` turns off:

- the scheduler, so no cron job runs, nothing runs on startup, and `triggerJob` is a no-op;
- the freshness check;
- the weather-tiles router, which fetches RainViewer as soon as it is created;
- `preCacheBezirke`, whose real mayors would replace the placeholder names.

`blockExternalFetch()` rejects every `fetch` to another host. A route's live fallback (current air quality, the AQ grid) therefore fails quietly and calls no API.

Nothing in synthetic mode reads `.env`. The scripts pass no `--env-file`, and the entry sets `DATABASE_URL` itself, so neither `.env` nor the shell can point it at another database. Production starts from `index.ts` with `createApp()` and does not change.

## Ageing

The data is dated when you seed it. Once the cache-warm TTLs expire, the routes fall back to the database, and some reads there refuse old rows:

| Data | Refused after |
|---|---|
| Flood status (München) | 30 min |
| Lift outages (Köln), noise sensors | 2h |
| NINA warnings, electricity | 3h |
| AQ grid | 6h |
| Pollen, council meetings, events | 48h |
| Soil moisture | 7 days |

After that those tiles go empty. Run `npm run db:seed` again and restart `dev:synthetic`.

## Not covered

- **Rain radar:** the RainViewer router is not mounted, so the map's rain layer gets 404 for each tile it asks `/api/weather-tiles/…` for.
- **Browser-side layers:** the web app still loads the CARTO base map tiles and the gdi.berlin.de, geodienste.hamburg.de, www.wms.nrw.de and geoportal.stadt-koeln.de WMS overlays (noise, rent, street trees) from the internet.
- **Another city in the web dev server:** `npm run dev --workspace=packages/web` shows only the cities `ACTIVE_CITY_IDS` in `packages/web/src/config/index.ts` lists (Berlin). The guarded browser run below makes its seeded city the active one in its own build.
- **Local times:** the generator works out local dates and hours (today's date, the weather's daily rhythm, event and meeting times) in Europe/Berlin, whatever the city's time zone. Every configured city uses that zone.

## Guarded browser run

`node harness/see.mjs --out <folder>` does all of the above in one command without docker or port 3001: its own Postgres in the output folder, this seed and synthetic mode on ports it picks on 127.0.0.1, a Vite build served with an `/api` proxy, and headless Chromium screenshots with every off-machine request blocked. It builds nothing in the checkout (`shared` loads from source). `--city hamburg` seeds, serves and builds for that city instead of Berlin. `--scenario quiet|outage|storm|no-data` then reshapes the seeded data in that run's own database (no disruptions or warnings; stale and missing data; warnings at every level; no data at all), leaving out the types the city has no data for, and `npm run db:seed` is unchanged. Parameters, guard and output: [harness/README.md](../harness/README.md). A change to `seed-synthetic.ts`, `dev-synthetic.ts` or `local-guard.ts` reaches it directly, so check it still runs.

## Adding a data source

Add the new source to `generate.ts` and `seed.ts` (item 26 in [new-data-sources.md](new-data-sources.md)), with its condition in `COVERED`: which cities its ingestion runs for, and its cache key in `memory.ts`'s `TO_CACHE`. TypeScript refuses a data set missing from either.

- `seed.test.ts` fails until every `SNAPSHOT_TYPES` entry is seeded, and checks which ones Hamburg gets.
- `generate.test.ts` validates the data against the shared Zod schemas and checks the bounds and freshness, for Berlin, Hamburg and a city with no Bezirke, and checks Köln and München hold what production would hold for them.

<h1 align="center">City Monitor</h1>

<p align="center">
  Real-time city dashboard, currently covering Berlin, Hamburg, Köln and München.<br>
  Inspired by <a href="https://worldmonitor.io">World Monitor</a>.
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/OdinMB/city-monitor/main/packages/web/public/screenshot.png" alt="City Monitor Berlin dashboard" width="800" />
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/OdinMB/city-monitor/main/packages/web/public/screenshot_traffic.png" alt="City Monitor Berlin traffic map" width="395" />
  <img src="https://raw.githubusercontent.com/OdinMB/city-monitor/main/packages/web/public/screenshot_water.png" alt="City Monitor Berlin water map" width="395" />
</p>

<p align="center">
  <a href="https://citymonitor.app"><img src="https://img.shields.io/badge/live-citymonitor.app-blue" alt="Website" /></a>
  <a href="https://github.com/OdinMB/city-monitor/actions/workflows/ci.yml"><img src="https://github.com/OdinMB/city-monitor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-green" alt="License" /></a>
</p>

---

## What it does

City Monitor aggregates public data feeds into a single dashboard per city: weather, transit disruptions, news, events, police reports, air quality, water levels, pharmacies, traffic, construction, and more. Data is ingested on a schedule via cron jobs, stored in PostgreSQL, and served as pre-built JSON to a React SPA.

## Stack

| Layer | Tech |
|-------|------|
| Frontend | React 19, TypeScript, Vite 6, Tailwind v4, Zustand, React Query, MapLibre GL |
| Backend | Node.js, Express, node-cron, Drizzle ORM |
| Database | PostgreSQL with in-memory cache |
| AI | OpenAI: GPT-6 Luna for news classification, police-report locations and the daily briefing |
| Deployment | Render.com |

## Getting Started

```bash
npm install
npm run dev          # Starts web (port 5173) + API (port 3001) via Turborepo
```

No variable is required to start. Without `DATABASE_URL` the server runs cache-only: data lives in memory, every job re-fetches on each start, and nothing survives a restart. To persist data, set `DATABASE_URL` to a PostgreSQL connection string in `packages/server/.env` and run `npm run db:migrate` from `packages/server/`. Without `OPENAI_API_KEY` the news tile stays empty. See [`.context/deployment.md`](.context/deployment.md#environment-variables) for the full list of environment variables and what each one gates.

### With synthetic data

You don't need API keys, a `.env` file or access to a real database to run a local copy with data in every tile and map layer. With Node only, the API generates made-up Berlin data at startup and holds it in memory:

```bash
npm run dev:memory                      # API on port 3001: no database, no cron jobs, no outbound requests
npm run dev --workspace=packages/web    # in a second terminal: web on port 5173
```

To work on the database side as well, Docker runs a local Postgres and the app serves the same made-up data from it:

```bash
docker compose up -d db                 # local Postgres on port 5434
npm run db:seed                         # migrate it and fill it with synthetic data
npm run dev:synthetic                   # API on port 3001: no cron jobs, no outbound requests
npm run dev --workspace=packages/web    # in a second terminal: web on port 5173
```

`db:seed` wipes the docker database without asking, and it refuses any database other than `city_monitor_dev` on localhost. The data is dated when you seed it, so seed again when tiles go empty. If the seed fails with "relation already exists", the volume was set up with `db:push`: run `docker compose down -v` to delete it, then start over. See [`.context/dev-database.md`](.context/dev-database.md).

## Project Structure

```
packages/
  web/          React SPA (Vite)
  server/       Express API + cron jobs
shared/         Shared TypeScript types
.context/       Architecture docs and guides
.plans/         Milestone plans
```

## Adding a City

The goal is a pure data-config layer: drop in a config file, get a dashboard. In practice that's not fully realistic — some data sources have city-specific APIs, formats, or quirks that need custom processing logic. The approach is: use as much config as possible, and add your own ingestion/parsing logic where needed.

There are three ways to use this:

- **Single-city fork** — swap Berlin's config for your own city and run your own dashboard.
- **Contribute a city** — add your city's config to this repo so it appears on [citymonitor.app](https://citymonitor.app).
- **Run your own multi-city site** — fork the repo, configure multiple cities, and deploy your own instance.

> **License note:** City Monitor is [AGPL-3.0](LICENSE). If you run a modified version as a network service, you must make your source code available to users under the same license. See [Section 13](https://www.gnu.org/licenses/agpl-3.0.html#section13) for details.

### Running your own copy

To run your own copy under your own name, edit one file: [`packages/web/src/site-identity.ts`](packages/web/src/site-identity.ts). It holds every value that belongs to whoever runs the site: the site's name and URL, the source-code link the footer needs for Section 13, the operator's name, address and email for the imprint and the privacy page, the donate link (`null`: no donate link anywhere) and whether Simple Analytics is loaded (`null`: no script, no badge and no mention on the privacy pages). Everything else in the web app reads them from there.

A few files do not import it. `npm test` checks them against it and names any line that no longer matches: `packages/web/index.html` (title, share image, the analytics script), `packages/web/public/manifest.json`, `packages/web/public/robots.txt` and `packages/web/vite.config.ts` (the site URL for canonical links and the sitemap). It also fails when another web file repeats the operator's domain, email, address, donate link or analytics host. Three things stay yours to do: the share images in `packages/web/public/og-*.png` show the name and domain as pictures (edit `packages/web/scripts/generate-og-images.ts`, then run `npm run generate:og` in `packages/web`), the imprint photo is `packages/web/public/imprint-photo.jpg`, and the privacy page describes the services this deployment uses (hosting, server logs), so read it through before you go live. The API's allowed origins and the CSP are deployment settings: see [Deploy on Render.com](.context/deploy-on-render.md).

### Steps

The [`add-city` skill](.claude/skills/add-city/SKILL.md) holds the same work in order for Claude Code, and reads as plain Markdown too. It adds how to look up each Germany-wide source for a city, a list of the code keyed by city ID, and the licence check for city-specific sources.

1. **Define the shared type** — the `CityConfig` interface lives in `shared/types.ts`. You shouldn't need to change it unless your city needs a new data source type.

2. **Create a server config** — add `packages/server/src/config/cities/<city>.ts` exporting a `CityConfig`. Use `koeln.ts` as a template for a city inside a state with the Germany-wide sources (weather, DWD warnings, UV and pollen, NINA, river gauges), emptying its Köln-only `feeds` and `police`, or `berlin.ts` for one with its own feeds and sources. This is where you declare RSS feeds, transit stations, weather coordinates, police feeds, water level gauges, and every other data source the cron jobs will ingest.

3. **Register the server config** — import your city in `packages/server/src/config/index.ts` and add it to the `ALL_CITIES` map.

4. **Create a web config** — add `packages/web/src/config/cities/<city>.ts`. The frontend config is minimal (coordinates, map bounds, `features`) since the SPA reads pre-built data from the API; its name, place, time zone and languages must match the server config, and `features` must list what the server ingests for the city plus any noise map the browser loads (`packages/web/src/config/index.test.ts` checks both). A city shows the tiles, map layers and source credits of its features and nothing else, so nothing on its dashboard stays empty. The map opens on `map.bounds` and cannot pan past them.

5. **Register the web config** — import your city in `packages/web/src/config/index.ts`, add it to `ALL_CITIES`, and add the city ID to the `ACTIVE_CITY_IDS` set when it should go live. Until then `/<city>` redirects to the home page. Once two or more cities are active, the home page (`/`) shows a tile for each to choose from and the top bar gets a city switcher; with one, `/` goes straight to its dashboard. On a running deployment, set `ACTIVE_CITIES` (step 6) first.

6. **Activate on the server** — set the `ACTIVE_CITIES` environment variable to include your city (comma-separated, e.g. `berlin,hamburg,muenchen`). This controls which cities the cron jobs ingest data for and which city IDs the API accepts.

7. **Add translations** — the city's name on screen is the config's `name`, in every language, so it needs no translation. Add any city-specific UI strings to all four locale files in `packages/web/src/i18n/` (`en.json`, `de.json`, `tr.json`, `ar.json`). Use the German name (`Köln`, not `Cologne`): the DWD warnings and UV forecast are matched by it.

8. **Add to Sources page** — create a sources array for your city in `packages/web/src/pages/SourcesPage.tsx` listing all data sources with attribution links.

9. **Check the code keyed to Berlin** — some sources exist for Berlin alone, in code rather than in the city config. A new city gets none of them until you add its own branch and data, and a fork that drops Berlin loses them. `git grep -nw berlin -- 'packages/*/src/*' 'packages/web/vite*' ':!*.test.*'` lists every place. The ones you will hit:
   - **Berlin's own sources** — the bathing, population and Feuerwehr jobs fetch Berlin's data under the fixed ID `berlin`, and only while `berlin` is in `ACTIVE_CITIES` (`BERLIN_ONLY_JOBS` in `app.ts`, `BERLIN_OWN_SOURCES` in `lib/city-features.ts`); `db/warm-cache.ts` restores those (plus noise sensors and council meetings) only for Berlin. The rent map is Berlin's too; the crisis-service directory is kept per city in the web app (`components/strips/crisis-services.ts`). Their tiles and layers show only for a city whose web config lists the feature.
   - **Map layers** — district outlines (drawn on the map and coloured by the political layer) and the noise WMS layers with their credits are keyed by city ID in `components/map/constants.ts`.
   - **Server lookups** — the pharmacy search postcode (`CITY_PLZ` in `ingest-pharmacies.ts`: no entry, no pharmacies), the parliaments (`PARLIAMENT_CONFIG` in `ingest-political.ts`: no entry, no political data) and the hard-coded district mayors and Oberbürgermeister (`BEZIRKSBUERGERMEISTER`, `OBERBUERGERMEISTER`, same file). The Bürgeramt scraper and booking link only know service.berlin.de (`ingest-appointments.ts`, `routes/appointments.ts`, `AppointmentsStrip.tsx`). Three lookups assume a city-state unless the config says otherwise: the Overpass query for defibrillators looks for an `admin_level=4` area named like the city unless `dataSources.aeds.adminLevel` names another (6 for a kreisfreie Stadt, as Köln and München set it); DWD warnings count every warn region whose name contains the city's unless `dataSources.weather.dwdWarnRegion` names the city's own ("Stadt Köln"; for München DWD's joint "Kreis und Stadt München"); and the state parliament's members all count as the city's (`ingest-political.ts`) unless its `PARLIAMENT_CONFIG` entry names the city's `constituencies`, as Köln's and München's do. The WAQI credit names each city's monitoring agencies (`WAQI_AGENCIES` in `packages/web/src/lib/aqi.ts`); WAQI's terms require it.
   - **Build, links and styling** — each active city's pages and sitemap entries, under the site URL from `packages/web/src/site-identity.ts`, and the home page's description, which names the active cities, come from `CITY_META` in `packages/web/src/lib/seo-pages.ts`, with share images in `public/og-<city>.png` (`scripts/generate-og-images.ts`). The web build fails for an active city without either. The dashboard accent colour comes from a `[data-city='<city>']` block, and its dark twin, in `globals.css`.

10. *(Optional)* **Add a city skyline** — draw it in its own file in `packages/web/src/components/skylines/` (the rules are in `Skyline.tsx`: landmarks in the middle, readable both at true proportions and stretched, shapes that touch overlap) and add it to `SKYLINES` in `CitySkyline.tsx`. It is the silhouette between the hero map and the dashboard tiles, and on the city's tile on the home page. If omitted, a generic skyline is used. You can also delete the skyline entirely if you prefer a clean edge.

### How it works under the hood

- **Server:** `getActiveCities()` reads `ACTIVE_CITIES` and returns configs from `ALL_CITIES`. Cron jobs iterate over active cities, except the Berlin-only ones in step 9. The `validateCity` middleware rejects requests for unknown or inactive city IDs.
- **Frontend:** The router matches `/:cityId` and looks it up via `getCityConfig()`. If the city isn't in `ACTIVE_CITY_IDS`, the user is redirected to the home page, which lists the active cities to choose from (`CityPickerPage.tsx`) or, with only one active, redirects to it (`getDefaultCityId()`). The city's `features` decide which tiles (`CommandLayout.tsx`), map layers (`lib/map-layers.ts`) and credits (`SourcesPage.tsx`) it shows. The interface comes in all four languages in every city; a city writes its briefing only in its `languages`, and the briefing tile says so when it shows another.
- **Database:** All cities share the same `snapshots` table — rows are keyed by `(city_id, type)`. No schema changes needed.
- **Cache:** Each city gets its own namespaced cache keys (e.g. `berlin:weather`, `munich:weather`). Cache warming runs for all active cities on startup.

## Deployment

See [**Deploy on Render.com**](.context/deploy-on-render.md) for a step-by-step guide covering automated blueprint setup, manual service creation, environment variables, custom domains, and troubleshooting.

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting a pull request.

## Support

If you find this project useful, consider [supporting it on Ko-fi](https://ko-fi.com/OdinMB).

## License

[AGPL-3.0-or-later](LICENSE) — Copyright (C) 2026 Odin Mühlenbein and contributors

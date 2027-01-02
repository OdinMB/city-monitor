# Deployment & CI/CD

## Hosting: Render.com

### The blueprint

`render.yaml` describes the two services. **It is not connected yet** (2027-01-02): both were made by hand, so nothing in the file reaches the live site until the owner connects it, and the live site sends no `Content-Security-Policy`. On 2027-01-02 the file was brought in line with Render's own export of the two services, so that connecting it takes them over by name and changes only these:

- the site starts sending the `Content-Security-Policy` header. Checked beforehand in a browser, with the header added to the live pages of all four cities: nothing was refused. The overlay servers of Hamburg and NRW did not answer from where it was checked, so look at Hamburg's and Köln's noise maps once it is live;
- `Cache-Control` is set on `/assets/*` alone. The rule on `/*` (`max-age=300`) matched the same files, and which of the two an asset got varied by file and by address. Render keeps header rules a blueprint leaves out, so the `/*` rule is also deleted by hand, on the static site's Headers page. Pages then get Render's default, `max-age=0, s-maxage=300` (seen on another Render static site, 2027-01-02).

The database (`DATABASE_URL`) is outside the blueprint: no `databases:` and no `fromDatabase`, because a mismatch could create a second, empty one.

`packages/web/src/blueprint.test.ts` holds the file to the variables the code reads, in both directions: a new server variable goes into `render.yaml`, or into the test's `NOT_IN_BLUEPRINT` with the reason. `packages/web/src/content-security-policy.test.ts` holds the policy to the addresses the web app uses: an outside address in the web source must be allowed by the policy or be listed there as a link.

Once it is connected, a push that changes `render.yaml` changes the services, and a dashboard change to a setting the file names is overwritten.

### Services

| Service | Type | Plan | Region |
|---|---|---|---|
| PostgreSQL, outside the blueprint | PostgreSQL | see the dashboard | Frankfurt |
| `city-monitor-api` | Web (Node) | Starter ($7/mo) | Frankfurt |
| `city-monitor-web` | Static Site | Free | — |

### API Server

- **Build:** `npm ci && npm run build --workspace=shared && npm run build --workspace=packages/server`
- **Start:** `npm run db:migrate --workspace=packages/server && node packages/server/dist/index.js`
- **Health check:** `GET /api/health`
- **Auto-deploy:** On push to `main`
- Migrations run automatically on each deploy (in start command). `db:migrate` is `src/scripts/migrate.ts` (drizzle-orm's migrator, same `drizzle.__drizzle_migrations` journal as drizzle-kit), not `drizzle-kit migrate`: drizzle-kit's spinner swallowed the error, so the failed deploy of 2026-11-10 logged only "applying migrations..." and exit 1. The script logs `migrate: applied N migrations` or `migrate: failed …` with the Postgres code, detail and statement. An unreachable database (10 s connect timeout per attempt) is retried 5 times over about 30 s before it gives up; a failing migration is not retried. Each statement waits at most 30 s for a table lock (`lock_timeout`), so an `ALTER TABLE` queued behind the running instance fails with `55P03` instead of stalling every query on that table; Render then restarts the start command
- **Heap size: no `--max-old-space-size` on purpose.** On the 512 MB starter plan V8 sizes the heap to about 256 MB, and the process's RSS runs about 110–220 MB above its heap (measured 2026-11 under tsx: 379 MB RSS at a 135 MB heap peak during a full cold start). A 384 MB heap could push RSS past 512 MB, and Render would then kill the container without V8's heap report. The cold-start fix (heavy jobs one at a time, streamed XLSX and CSV parsing, at most 4 startup runs: [server.md](server.md#memory-at-startup)) keeps the heap peak near half the limit; re-measure there before adding a heavy source rather than raising the limit

### Client address and `trust proxy`

Requests reach the API through Render's proxies, so the socket address is a proxy's. Express's `trust proxy` is a hop count, `TRUST_PROXY_HOPS` in `packages/server/src/app.ts`: `req.ip`, which the rate limits count by, is the `X-Forwarded-For` entry that many places from the right. Too low puts every visitor in one proxy's rate-limit bucket; too high lets a caller pick their own address with a forged header, and only a forged header shows it.

It is **2**. Measured on 2026-10-26 with a forged `X-Forwarded-For` (a temporary check page, since removed):

| Path into the API | Hops |
|---|---|
| `https://api.citymonitor.app` (the API's custom domain) | 2 |
| `https://city-monitor-api.onrender.com` | 2 |
| The static site's `/api/*` rewrite, on `citymonitor.app` and `city-monitor-web.onrender.com` (arrives with host `api.citymonitor.app`) | 3 |

One count cannot fit both lengths, so real traffic takes one path: the web app calls `https://api.citymonitor.app/api` directly (`VITE_API_BASE`, below), and the count is set for that path. A request that still comes through the rewrite is read one hop too low and lands in a proxy's shared bucket, which is harmless. Measure again after changing domains, putting another proxy or CDN in front, or moving the frontend back behind a rewrite.

### Static Frontend

- **Build:** `npm ci && npm run build --workspace=packages/web`
- **Publish path:** `packages/web/dist`
- **API base:** `VITE_API_BASE=https://api.citymonitor.app/api`, a fixed build-time value in `render.yaml`. The browser calls the API on its own address, cross-origin: plain `GET`s with no custom headers, so no CORS preflight, and the API answers with `Access-Control-Allow-Origin` for the site's origins (`ALLOWED_ORIGINS`, below). The build also adds a `<link rel="preconnect">` to that origin (`vite.config.ts`). Unset, the base is the same-origin `/api` (local dev through the Vite proxy, CI builds).
- **SPA fallback:** `/* → /index.html` rewrite
- **API proxy:** `/api/* → https://api.citymonitor.app/api/*` rewrite. It now serves only browser tabs opened before `VITE_API_BASE` was set, whose old bundle still calls `/api`; their requests are rate-limited in a shared bucket (see above). It can be removed a while after that deploy (from 2026-10-26), once such tabs are gone. Point any outside monitor that uses `citymonitor.app/api/...` at `api.citymonitor.app` first.
- **Cache headers:** `/assets/*` immutable (1 year), everything else Render's default, once the blueprint is connected (see above). Never set one header on two overlapping paths
- **CSP header:** Restrictive Content-Security-Policy on all paths, sent once the blueprint is connected (see above). Allows `'self'` + `'unsafe-inline'` for scripts/styles (needed for theme-detection inline script and Tailwind/MapLibre), the site's own API (`api.citymonitor.app` in `connect-src`, and in `img-src` for the rain-radar tiles), CARTO tile domains, WMS overlay domains (gdi.berlin.de, geodienste.hamburg.de, www.wms.nrw.de, geoportal.stadt-koeln.de; in `img-src` and `connect-src`, where the street-tree popup's GetFeatureInfo also goes), Pirsch's API for the visitor statistics (`api.pirsch.io`, in `connect-src` only: no script is loaded from it), and `blob:` in `worker-src` (MapLibre v5 built its worker from a blob; v6 loads a same-origin `/assets/maplibre-gl-worker-*.js`, which `'self'` covers). Blocks frames, objects, and external fonts. Every third-party host it allows must also be named in the privacy page's third-party table (`SERVICES` in `packages/web/src/pages/PrivacyPage.tsx`); `PrivacyPage.test.tsx` fails otherwise, and checks the third-party hosts in `index.html` the same way. `citymonitor.app` and its subdomains are first party and exempt.

### Why the builds install devDependencies and call the pinned compiler

Where `NODE_ENV=production` is set for the build, `npm ci` omits devDependencies. Render sets it at runtime only, and `render.yaml` does not set it, so today's plain `npm ci` installs them; adding the variable to the service would change that. TypeScript, `@types/node`, Vite and drizzle-kit are all devDependencies. Without them the server build fails with `TS2688: Cannot find type definition file for 'node'`, and a bare `tsc` or `vite` falls through to whatever global binary the build machine has on its PATH. That is how chosenpath's deploy broke on 2026-09-24: Render's global `tsc` had become TypeScript 7 (fixed in chosenpath commit `100c457`). Three things keep that from happening here:

- `render.yaml` leaves `NODE_ENV` out.
- Should somebody set it anyway, every workspace `build` script (`shared`, `packages/server`, `packages/web`) also starts with `scripts/ensure-dev-deps.mjs`. If any direct devDependency of the root or a workspace is missing, it runs `npm install --include=dev --no-save` at the repo root, which installs the lockfile's versions and leaves the lockfile alone. If none is missing (every local, CI and Render build today), it runs nothing. That no-op is also what lets turbo build `server` and `web` in parallel without two npm installs racing.
- The build scripts call `node …/node_modules/typescript/bin/tsc` and `…/vite/bin/vite.js`, never a bare `tsc` or `vite`, and print the compiler version first. A good Render log shows `Version 5.9.3`, plus `vite v6.4.5 building for production...` for the static site.

The start command's `db:migrate` runs under tsx, so the API also needs its devDependencies at runtime. The build leaves them installed. Upgrade TypeScript or Vite through the lockfile, not the platform's PATH.

## CI Pipeline

GitHub Actions workflow in `.github/workflows/ci.yml`. Runs on push/PR to `main`:

1. `npm ci`
2. `npm run typecheck`
3. `npm run lint`
4. `npm test`
5. `npm run build` (after typecheck passes)

The workflow declares `permissions: contents: read`. This repo is public and CI runs on fork pull requests, so these jobs already execute PR-authored code (its test files, and install scripts from its own lockfile). That is contained, not prevented — read-only token, no secrets referenced, no deployment artifact (Render builds separately from `main`). Switching to `pull_request_target` or adding secrets here is a security change.

## Dependency Advisories

The two deprecated `@esbuild-kit` packages under `drizzle-kit` are a dead chain: drizzle-kit's current release still declares them, only an unreleased 1.0 preview drops them, and that tool generates every migration. `esbuild-kit` appears in drizzle-kit's `package.json` only — no source file loads it. The `@esbuild-kit/core-utils` override lifts the old esbuild beneath them past its advisory. Revisit when drizzle-kit 1.0 ships stable.

**Never run `npm audit fix --force` here.** It "fixes" those rows by downgrading drizzle-kit several major versions and exceljs by about five years, to patch code that never executes.

The root `package.json` carries `"overrides": { "uuid": "^11.1.1" }` because `node-cron` pinned `uuid` to exactly `8.3.2` and `exceljs` trails it, so no range bump reaches the patched version. 11.1.1 is the highest 11.x and the advisory's fix floor; 14.x drops the CommonJS entry point exceljs needs. Note that adding an override alone does not re-resolve an existing lockfile entry — `npm update uuid` is what actually moves it.

It also carries `"@typescript-eslint/typescript-estree": { "minimatch": "^11.0.1" }` for GHSA-g3hv-75wg-m249 (pattern-amplification DoS, fixed in 11.0.1). Every typescript-estree release up to 8.72.2 still declares `^10.2.2`, so Dependabot cannot resolve a fix and reports `security_update_not_possible`. The advisory was unreachable here anyway: typescript-estree calls only `minimatch(path, pattern, { dot: true })`, on `allowDefaultProject` patterns from our own ESLint config (which sets none), at the default optimization level, while the bug needs an attacker-supplied pattern at level 2. Version 11 dropped `makeRe()`, `AST` and other APIs, but not the `minimatch()` function typescript-estree uses. Remove the override once typescript-estree declares `^11.0.1` or later. The other minimatch copies (3.x under ESLint, 5.x under exceljs's archiver) are below the advisory's range.

### Node version and the CA trust store

Node trusts only the root list compiled into its binary, so a CA removal reaches the API only through a Node upgrade, never through `npm update`. `.nvmrc` pins an exact version (currently `22.23.4`, the first 22.x without the compromised "emSign ECC Root CA - G3" root, Oct 2026). Render's native runtime and CI (`node-version-file: .nvmrc`) both read it, so one edit moves both. `engines` carries the per-line floors (`^22.23.4 || ^24.22.1 || >=26.12.1`); npm only warns on a mismatch, so `.nvmrc` is what enforces it. The repo has no Python, no Dockerfile, no vendored CA bundle and no custom `ca:` / `NODE_EXTRA_CA_CERTS`. Check a runtime with:

```bash
node -e "const {X509Certificate}=require('crypto');console.log(require('tls').rootCertificates.filter(p=>new X509Certificate(p).subject.includes('emSign ECC Root CA - G3')).length)"   # must print 0
```

Link targets from ingested feeds pass through `safeUrl()` (`packages/web/src/lib/safe-url.ts`) before reaching an `href`, because the deployed CSP allows inline script and would not block a `javascript:` URL. Apply it to any new feed-supplied link. Map popups are raw HTML strings, so their text is escaped as well (`frontend.md` → Map).

## Environment Variables

The full list: every variable the code reads (`process.env` in `packages/server`). Locally the server's npm scripts load `packages/server/.env` if it exists.

The web app reads one, at build time only: `VITE_API_BASE`, the API's base URL (`packages/web/src/lib/api-base.ts`). `render.yaml` sets it on the static site to `https://api.citymonitor.app/api`. Unset or blank, the app calls the same-origin `/api`. A change takes a rebuild of the static site, and the API's origin also has to be in the CSP's `connect-src` and `img-src` in `render.yaml`, and the site's origin in the API's `ALLOWED_ORIGINS`.

| Variable | Required | Without it |
|---|---|---|
| `DATABASE_URL` | In production (set in the Render dashboard; the database is not in the blueprint) | The server runs cache-only: nothing persists and every job re-fetches on each start. The start command's `db:migrate` and the other `db:*` scripts fail. |
| `NODE_ENV` | In production: `production`, which Render sets at runtime on its own | Any other value adds `http://localhost:5173` to CORS, turns off rate limiting and exposes `POST /api/health/trigger/:jobName`. |
| `PORT` | No | Listens on `3001`. |
| `ACTIVE_CITIES` | No | Defaults to `berlin` in code; the blueprint sets `berlin,hamburg,koeln,muenchen`. Comma-separated city IDs the jobs ingest and the API serves. Must include every ID in the web's `ACTIVE_CITY_IDS`, so set it on the live API service before the static site deploys a newly activated city. |
| `ALLOWED_ORIGINS` | No, for citymonitor.app | CORS allows the production site's own origins: `https://citymonitor.app`, `https://www.citymonitor.app` and `https://city-monitor-web.onrender.com` (`DEFAULT_ALLOWED_ORIGINS` in `app.ts`), plus `http://localhost:5173` outside production. The browser calls the API cross-origin (`VITE_API_BASE`), so a value set here replaces that list and must hold every origin the site is served on, comma-separated; a missing one gets no data. A fork on its own domains sets it. |
| `OPENAI_API_KEY` | No, but news needs it | New news items get no AI assessment and are dropped, so the news tile and news map markers stay empty (with a database, items classified earlier keep showing until they leave the feeds). No daily briefing, and police reports get no AI map location. |
| `OPENAI_MODEL`, `OPENAI_SUMMARY_EFFORT`, `OPENAI_FILTER_MODEL`, `OPENAI_FILTER_EFFORT`, `OPENAI_GEO_MODEL`, `OPENAI_GEO_EFFORT` | No | Code defaults in `lib/llm-client.ts` apply: `gpt-6-luna` at effort `high` (briefing), `medium` (news), `none` (police locations). `OPENAI_GEO_MODEL` falls back to `OPENAI_FILTER_MODEL`. See below and `server.md`. |
| `TOMTOM_API_KEY` | No | Traffic job skipped: no traffic incidents. A free key allows 2,500 incident requests a month; the job's schedule (18 runs a day per city, four cities) is sized to it, so a fifth city needs a slower schedule or a paid plan. |
| `OHSOME_API_KEY` | No, but AEDs are steadier with it | The AED job asks only the public Overpass instances, which turned the server away for days at a time in 2026-11 and 2026-12. With it, the job asks HeiGIT's ohsome API v2 first (free account at account.heigit.org, sent as the raw `Authorization` header; Parquet answer read with `hyparquet`) and falls back to Overpass when ohsome fails. ohsome takes the city's bounding box, so AEDs just past the city limits come along. Set in the Render dashboard (2026-12-09). |
| `WAQI_API_TOKEN` | No | Air-quality grid job skipped: no WAQI stations on the map or in the air-quality tile (they show only as the fallback while a city's UBA readings are stale or missing anyway). The grid endpoint still fetches the city's configured Sensor.Community sensors when its cache is empty, and the tile's city-wide index (Open-Meteo, fetched by the weather job) still shows. |
| `TICKETMASTER_CONSUMER_KEY` | No | Events skip Ticketmaster; Berlin's other sources (kulturdaten.berlin, gomus) still load. |
| `FIRECRAWL_API_KEY` | No | Appointments job skipped: the Bürgeramt tile stays empty. |
| `GEOFOX_USER`, `GEOFOX_PASSWORD` | No, but Hamburg transit needs both | The transit job skips Hamburg (logged once per process), so its transit tile says "No transit data available"; Berlin's VBB transit is unaffected. The application ID and the signing password Hochbahn (HBT) issued for the Geofox GTI ([transit.md](transit.md#hamburg)). They are issued per operator under terms that forbid passing them on: they live only in the Render dashboard and the owner's local `.env`, never in the repository, and an AGPL fork requests its own from Hochbahn (hvv.de, "Datenabruf"). `render.yaml` declares both with `sync: false`. |
| `DB_API_CLIENT_ID`, `DB_API_KEY` | No, but DB station lifts need both | The lift-outage job skips DB stations (FaSta), logged once per process: Berlin, Hamburg and München show no lift tile, Köln shows KVB's units only. The client id and API key of a DB API Marketplace application subscribed to FaSta's free plan ([lift-outages.md](lift-outages.md#switching-db-stations-on)). Not registered yet. `render.yaml` declares both with `sync: false`. |
| `HHT_FTP_USER`, `HHT_FTP_PASSWORD` | No, but Hamburg events need both | The events job skips Hamburg Tourismus (logged once per process), so Hamburg has no events and no events tile; the other cities' events are unaffected. The FTPS login Hamburg Tourismus issued to City Monitor under its contract for the Veranstaltungsdatenbank export ([events-safety.md](events-safety.md#hamburg-tourismus)); it lives only in the Render dashboard and the owner's local `.env`, and a fork needs its own contract and login. `render.yaml` declares both with `sync: false`. |
| `HHT_FTP_HOST`, `HHT_FTP_FILE` | No; optional | Override the host (`ftp.infomaxnet.de`) and the file (`hamburg25.xml.zip`, a ZIP) of Hamburg's config URL, should HHT move the export. Not set, so not in `render.yaml`. |
| `HHT_EVENTS` | No; optional; set to false to hide Hamburg Tourismus' events | Unset (or any value but `false`): HHT's events are served as the preview gate allows. With `false` (a [source opt-out](#source-opt-outs)) the API stops serving them to everyone, preview token or not; the public Hamburg page then shows no events tile and no HHT credit. For a quick takedown HHT may ask for (contract 2.9). Not set, so not in `render.yaml`. |
| `HHT_EVENTS_PREVIEW_TOKEN` | No; unused since HHT approved (2026-11-05) | Matters only while `HHT_PREVIEW_ONLY` in `lib/hht-gate.ts` is true (it is false since HHT's approval); then HHT's events reach only requests with this token. Use letters and digits only: a `+` in a link turns into a space. The token a review link carries (`https://citymonitor.app/hamburg?preview=<token>`): the web app sends it as `X-Preview-Token`, and a matching request gets HHT's events in a `private, no-store` response. Unset or shorter than 16 characters: no preview is possible. A secret: share the link only with reviewers, and change it to revoke it. Not set, so not in `render.yaml`. |
| `KLINIK_ATLAS` | No; optional; set to false to hide the Klinik-Atlas hospitals, the same day the G-BA objects to their use | Unset (or any value but `false`): the Bundes-Klinik-Atlas hospitals show in all four cities. With `false` (a [source opt-out](#source-opt-outs)) the hospital job skips the export (logged once per process) and the API stops serving Atlas records at once: Berlin, Köln and München lose the hospitals sub-layer, Hamburg shows its own hospital WFS only ([hospitals.md](hospitals.md#the-klinik-atlas-opt-out)). Not set, so not in `render.yaml`. |
| `LOCATIONIQ_TOKEN` | No | Geocoding waits for Nominatim's 1 request/second instead of falling back to LocationIQ. |
| `NTFY_TOPIC` | No, but owner pushes need it | Alerts are still stored and shown on the admin page, but nothing is pushed to the owner's phone or desktop ([owner-alerts.md](owner-alerts.md)). On ntfy.sh's free plan anyone who knows a topic can read it, so it must be long and random: a project prefix plus about 20 random letters and digits. A secret: it lives only in the Render dashboard, is sent in the request body (never a URL) and is never returned by any API. `render.yaml` declares it with `sync: false`. |
| `NTFY_TOKEN` | No | Pushes go out without `Authorization` (fine for an unreserved topic). The ntfy account's access token (`tk_…`); it grants the whole account, so treat it as a secret. `render.yaml` declares it with `sync: false`. |
| `NTFY_URL` | No | Pushes go to `https://ntfy.sh`. Set it only for a self-hosted ntfy server. |
| `ADMIN_KEY` | No, but the admin page needs it | The admin API (`/api/admin/*`) answers 404 and `/admin` cannot sign in. At least 32 random characters; a shorter value counts as unset (logged once at start). The owner types it once on `/admin`, which keeps it in that browser's localStorage. Change it to sign every device out. `render.yaml` declares it with `sync: false`. |
| `SYNTHETIC_DATABASE_URL` | Dev only, never set in production | `db:seed` and `dev:synthetic` use the docker-compose `db`. It must be on localhost or 127.0.0.1 ([dev-database.md](dev-database.md)). |
| `SYNTHETIC_ALLOW_DATABASE_NAME` | Dev only | `db:seed` wipes only a local database named `city_monitor_dev`. |

Two more are set on the live service and named in `render.yaml`, though no code reads them: `OPENWEATHERMAP_API_KEY` and `TICKETMASTER_CONSUMER_SECRET`. To drop one, delete it in the dashboard and take it out of `render.yaml` and of `SET_BUT_UNREAD` in `blueprint.test.ts`.

### Source opt-outs

**No variable ever has to be set to `true`.** The owner's rule: a variable may switch something off (`<NAME>=false`), but nothing is switched on by one; what the code ships is on, and a gate that must start closed (like HHT's preview) is a constant in the code. Do not add opt-in switches.

A data source in the code is on. The one exception is an opt-out the owner can set on the API service without a deploy: `isSourceEnabled('<NAME>')` (`packages/server/src/lib/source-switch.ts`) is false only when the variable `<NAME>` is `false` (any case, spaces trimmed); unset, empty or any other value leaves the source on. It exists for a source whose reuse is still being cleared with its owner, so it can be hidden quickly if they object. Today `KLINIK_ATLAS` and `HHT_EVENTS` use it (`HHT_EVENTS` only at serve time; ingestion keeps running). A new opt-out gets a row in the table above, an entry in `NOT_IN_BLUEPRINT` in `packages/web/src/blueprint.test.ts` (it is not in `render.yaml`, which would create it empty; the owner adds it in the dashboard to switch the source off), and a line in `deploy-on-render.md`; the job skips the source and whatever serves stored data drops the source's records, so switching it off takes effect on restart. Hamburg Tourismus' events had a preview gate until HHT approved the integration (2026-11-05), a condition of its contract; that gate is the code constant `HHT_PREVIEW_ONLY` (now false), not a variable ([events-safety.md](events-safety.md#the-preview-gate)). A credential variable (`GEOFOX_*`, `DB_API_*`, `HHT_FTP_*`) is a key, not a switch.

**LLM model and effort variables** (`OPENAI_MODEL`, `OPENAI_FILTER_MODEL`, `OPENAI_GEO_MODEL` and their `*_EFFORT` vars; see `server.md`) are left unset in production, so the code defaults in `lib/llm-client.ts` apply. A value set in the Render dashboard, on the service or in a linked Environment Group, overrides the default silently and survives every deploy. `render.yaml` cannot show it, so check the dashboard after any model change. Secret files cannot override it: `node packages/server/dist/index.js` loads no env file (only the npm scripts pass `--env-file-if-exists=.env`). `/api/health` → `ai` names the model that actually ran (keys are `model:city`).

## Domain Setup

1. Add custom domain in Render → Static Site → Settings → Custom Domain
2. Render auto-provisions TLS via Let's Encrypt
3. For subdomains: add `*.domain.com` as wildcard
4. The API has its own: `api.citymonitor.app` on the `city-monitor-api` web service, which the web app calls (`VITE_API_BASE`). A new site domain also goes into `ALLOWED_ORIGINS` (or `DEFAULT_ALLOWED_ORIGINS`); a new API domain into `VITE_API_BASE` and the CSP, and the hop count is measured again on it (above).

## Monitoring

- **Health endpoint:** `GET /api/health` — uptime, active cities, cache entry count, per-job scheduler state (last run, last failure, running) and AI token/cost tracking. It does not report database status (`packages/server/src/routes/health.ts`)
- **Owner alerts:** a crash, a data source gone stale, a job that threw, high AI spend: stored, shown on `/admin`, and pushed to the owner's phone and desktop through ntfy.sh ([owner-alerts.md](owner-alerts.md))
- **Render Dashboard:** CPU, memory, request count, Postgres metrics

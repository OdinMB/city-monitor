# Hospitals (Emergencies map layer)

A `hospitals` sub-layer of the emergencies map layer, next to pharmacies and defibrillators: hospital sites coloured and sized by their emergency-care tier, with a popup giving name, address, tier, special units (children, stroke unit, chest-pain unit, major trauma), beds, the hospital's website, directions and the source. Built 2026-11-03.

| Source | Cities | Licence | State |
|---|---|---|---|
| Bundes-Klinik-Atlas open-data export (G-BA) | all four (`places: ['Berlin']`, `['Hamburg']`, `['Köln']`, `['München']`) | **No licence.** Published under § 135d (1) SGB V; the G-BA allows any use the UrhG permits and left the judgement to us. Used as facts only, under the conditions in [the reuse decision](#reuse-decision-2026-12-11) | Live, **on by default**; `KLINIK_ATLAS=false` hides it |
| Hamburg hospital WFS (`HH_WFS_Krankenhaeuser`, Behörde für Gesundheit und Verbraucherschutz) | Hamburg | dl-de/by-2.0 (GetCapabilities `Fees`) | Live |

With `KLINIK_ATLAS=false` only Hamburg shows the sub-layer (its WFS records alone); in Berlin, Köln and München it is hidden because the API serves no hospitals for them.

## Config

`dataSources.hospitals` is a list of sources (`HospitalSource` in `shared/types.ts`):

- `{ provider: 'klinik-atlas', places: string[] }` — sites whose `Ort` equals one of `places` exactly. All four server configs list it.
- `{ provider: 'hamburg-wfs', url }` — GeoJSON GetFeature on `de.hh.up:gesundheit_krankenhaeuser` with `srsName=EPSG:4326` (`hamburg.ts`).

The `hospitals` CityFeature follows the config (`lib/city-features.ts`), like every other feature, so the parity test holds; whether a source is active is `activeHospitalSources(city, env)` in `cron/ingest-hospitals.ts`, which drops `klinik-atlas` when `isSourceEnabled('KLINIK_ATLAS', env)` is false (`lib/source-switch.ts`: only the value `false`, any case, turns it off). The job, the startup freshness check (`app.ts`) and the route all use it. The web side hides what has no data: `withoutEmptyHospitals` (`lib/map-layers.ts`) drops the sub-layer when `GET /api/:city/hospitals` has none, used by `useCityLayers` (CityMap) and `EmergencySubLayers` (sidebar). Every city also has pharmacies or defibrillators, so the emergencies layer itself never disappears with it.

## Klinik-Atlas export

- `https://bundes-klinik-atlas.de/open-data/` links the current ZIP, `…/Bundes-Klinik-Atlas_Datenexport_YYYYMMDD.zip` (2026-10-27: 541 KB). `findKlinikAtlasExport` takes the newest date it links; the date is shown in the popup ("Bundes-Klinik-Atlas · 2026-10-27").
- The ZIP holds `*_TVERZ_Export.xml` and macOS `__MACOSX` entries, which are skipped. It is streamed with `lib/zip.ts`, downloaded once per run for all cities.
- Each `<Standort>` has `<StandortKontaktDaten STOID Name Strasse PLZ Ort URL Laengengrad Breitengrad>`, `<StandortStrukturDaten AnzahlBetten>` and `<StandortNotfallversorgung Stufe Schwerverletztenversorgung Kinder Spezialversorgung StrokeUnit ChestPainUnit StufeNichtVereinbart>`. Only those three are read.
- Tier (`klinikAtlasTier`): `Stufe` 3 comprehensive, 2 extended, 1 basic (the G-BA's Notfallstufen); otherwise `specialised` when `Spezialversorgung` is set or `Kinder` > 0, else `none`. `Stufe` 9 is undocumented (14 sites nationwide) and counts as no tier.
- Some `URL` fields hold e-mail addresses (`http://name@host`); `website()` drops any URL with userinfo.
- Counted on the 2026-10-27 export: Berlin 57 sites (17 none, 15 basic, 11 extended, 10 comprehensive, 4 specialised), Hamburg 32, Köln 18, München 42.
- No real Atlas records are committed as fixtures while its terms are unconfirmed: `lib/hospitals.test.ts` uses made-up XML of the same shape.

## Hamburg WFS

37 hospitals. `not_und_unfallversorgung` has three values: "Teilnahme …" → `emergency`, "eingeschränkte Teilnahme …" → `limited`, "keine Teilnahme …" → `none`. No G-BA tier, no units. Fixture: `lib/hospital-fixtures/hamburg-wfs.json` (three real features, trimmed). Credit: "Source: Freie und Hansestadt Hamburg, Behörde für Gesundheit und Verbraucherschutz, dl-de/by-2-0." (Sources page, linked to the Transparenzportal dataset `krankenhaeuser-hamburg`).

## Merge (both on in Hamburg)

The job stores every source's records unmerged; the route merges at request time what `servedHospitals(data, city)` (`cron/ingest-hospitals.ts`) keeps, the records of the sources active now. So `KLINIK_ATLAS=false` takes effect on restart without waiting for the weekly run, and Hamburg gets back the WFS records the Atlas had replaced; and a failed source keeps all its previous records. `mergeHospitals` keeps every Klinik-Atlas site (it has the tier) and adds a WFS hospital only when no Atlas site lies within `SAME_SITE_METRES` (250 m). On the 2026-10-27 data: 32 Atlas + 37 WFS → 39, so 30 WFS records matched an Atlas site and 7 were added. Sorted by tier (`TIER_ORDER`), then name; the map draws higher tiers on top.

## Job, storage, route

- `ingest-hospitals`, Mondays 05:45 (`'45 5 * * 1'`), for cities with an active source. A source that fails keeps its hospitals from the cached previous set; when none succeeds nothing is written. Logs once per process when `KLINIK_ATLAS=false`.
- Cache `CK.hospitals` for 8 days, not in bootstrap; snapshot type `hospitals` (7-day retention, latest row kept); warmed on start; freshness max age 7 days, only for cities with an active source.
- `GET /api/:city/hospitals` (cache, then DB, then `null`; data through `servedHospitals`), `Cache-Control` 12 h. Lazy-fetched by `useHospitals` while the city has the feature.

## Frontend

- Markers: symbol layer `hospital-marker-icon` in `components/map/layers/emergencies.ts`, the same pin as pharmacies and AEDs: lucide `Hospital` in the tier's colour (`HOSPITAL_TIER_COLORS` in `lib/hospitals.ts`), one image per tier (`hospital-icon-<tier>`, registered in `lib/map-icons.ts`), higher tiers drawn on top through `symbol-sort-key`. Popup builder `hospitalPopupHtml` (tested in `emergencies.test.ts`); an Atlas site's source line links to `bundes-klinik-atlas.de` in a new window (the G-BA's linking rules).
- Sidebar: `EMERGENCY_SUB_META.hospitals` (lucide `Hospital`), and `HospitalLegend` under it with only the tiers the city's hospitals have.
- i18n: `sidebar.emergencies.hospitals`, `sidebar.hospitalLegend`, `mapPopup.hospital.*` in all four bundles.

## Sources page credits

- "Krankenhäuser Hamburg (Geodienste)": Hamburg only, dl-de/by-2-0.
- "Bundes-Klinik-Atlas (G-BA)": `requires: 'hospitals'`, all four cities, linked to the open-data page. Its text names the source ("Source: Gemeinsamer Bundesausschuss (G-BA), Bundes-Klinik-Atlas"), says the G-BA publishes the data under § 135d (1) SGB V and that we show only facts; it claims no licence. The page cannot see the server's opt-out, so the credit shows by config even with `KLINIK_ATLAS=false` (the same as Geofox and DB FaSta).

## The Klinik-Atlas opt-out

- On by default. `KLINIK_ATLAS=false` on the Render API service (declared in `render.yaml` with `sync: false` and no value) hides it: the job skips the export and the route drops stored Atlas records, effective on the restart that a dashboard change causes. The pattern is described once in [deployment.md](deployment.md#source-opt-outs).
- After switching it on, trigger or wait for `ingest-hospitals` (Monday 05:45; every start runs a job whose data is stale) and check its log line per city ("N hospitals, M in emergency care (klinik-atlas)").
- The switch stays even though the owner now uses the Atlas: set it to `false` the same day the G-BA or IQTIG objects.

## Reuse decision (2026-12-11)

The export carries no licence. The owner asked the G-BA twice (2026-11-03, and 2026-11-11 with the exact use described below). Both answers quote the Atlas imprint: content is protected and copying needs consent, citing and linking are welcome. The second adds that § 135d (1) SGB V requires the data to be public and free of charge, that any use the UrhG permits is allowed, and that judging it is ours; it neither consents nor objects to the use described. The emails are kept in the `-pm` repository (`references/engineering/klinik-atlas-reuse-terms.md`).

The owner decided to use the export on that basis (single facts are not works under § 2 UrhG; the database right protects collecting and checking, not creating the tiers; the data are published by statute as open data), accepting a small risk of a request to stop. The conditions, which a change here must keep:

- Facts only: name, address, coordinates, beds, website, emergency tier and units. No texts, quality-report content, images or logos from the Atlas.
- Source line with export date in every popup, linked to the Atlas in a new window, and the Sources-page credit. No licence is claimed.
- Per-city map data only: no national dump or bulk download, and no real Atlas records committed to this repository (fixtures stay made up).
- No rankings or ratings derived from the data.

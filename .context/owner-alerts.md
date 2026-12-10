# Owner alerts

Problems the owner should hear about (a crash, a data source gone stale, a job that threw, high AI spend) are stored as alerts, shown on the admin page `/admin`, and pushed to the owner's phone and desktop through hosted ntfy.sh. Code: `packages/server/src/lib/alerts/`, `routes/admin.ts`, `packages/web/src/pages/AdminPage.tsx`. Not for visitors: pushes to dashboard users are a separate, unbuilt idea (the PM repo's alerts spec).

## Rules and guarantees

- **One entry point.** Every alert goes through `notifyOwner()` (`lib/alerts/notify.ts`), built by one function per kind in `lib/alerts/alerts.ts`. It stores the alert (or counts a repeat), then pushes it when its kind pushes. It never throws and callers need not await it.
- **No personal data, no error text.** A push leaves our systems: ntfy.sh keeps it 12 hours, its logs keep topic names and IPs, and the Play Store app delivers through Google's Firebase, with no end-to-end encryption. Alert text names a job, a source, a city and an error's type and code only. Never an error's message: several sources put API keys in their request URLs, and an error can quote its URL. `alerts.test.ts` checks a leaky error.
- **Secrets.** `NTFY_TOPIC`, `NTFY_TOKEN` and `ADMIN_KEY` live only in the Render dashboard, are read at call time, are never stored in the database, never returned by an API and never logged. The topic goes in the request body, never a URL. A failed publish is logged and stored only as `HTTP <status>` (with ntfy's numeric error code when its body has one, e.g. `HTTP 429 (ntfy 42901)`), `timed out` or a network code.
- **ntfy.sh limits by address, not by account, below a paid tier.** Its limiter keys a request to `user:<id>` only for an account with a tier; a free account, token or not, shares the budget of the sending IP. Render's outbound IPs are shared with other customers, so a push can get a 429 (42901 requests, 42908 daily messages) the owner never caused. The Supporter tier keys by account.
- **Database down.** Storing and pushing fail independently: an alert raised while Postgres is down still pushes, unclaimed, by the settings this process last read, counted in memory.

## What raises an alert

| Kind | Raised when | Severity | Default push | Repeat key (same problem) |
|---|---|---|---|---|
| `server_crash` | `unhandledRejection`, `uncaughtException`, or `createApp()` threw (`lib/alerts/crash.ts`, from `index.ts`) | critical | on, 5 | `server-crash` |
| `source_stale` | Hourly (`watch-sources`, minute 50): a source's newest stored row is older than 3× its job's `maxAgeSeconds` and at least 24 h (2 h pinged the owner far too often; he is fine hearing late), or the city has no row. One alert per job, listing its stale cities. Not for a snoozed job (see "Known outages") | warning | on, 3 | `stale:<job>` |
| `job_failed` | A scheduled, startup or manual run threw (the scheduler's `onFailure`). Rare: most jobs catch their own errors and only log | warning | on, 3 | `job-failed:<job>` |
| `ai_spend_high` | Today's (UTC) estimated OpenAI spend in this process passes `DAILY_SPEND_ALERT_USD` ($2; normal is under $0.10 a day). Resets on restart | warning | on, 3 | `ai-spend:<day>` |
| `source_recovered` | A job the watch saw stale is fresh again in every city (in memory: lost on restart) | info | off, 2 | `recovered:<job>` |
| `hand_kept_overdue` | A hand-kept list (Bezirksbürgermeister, Oberbürgermeister) of an active city is past its 180-day re-check (checked with the watch) | info | off, 2 | `hand-kept:<city>:<list>` |

The watch reads the same freshness specs as the startup check (`FRESHNESS_SPECS` in `app.ts`), so a new source is watched as soon as it has one. It skips its first half hour after a start, while the startup runs refresh what was stale, and leaves out a job switched off by a missing key (`KEY_GATED_JOBS` in `app.ts`: TomTom traffic, Firecrawl appointments), which stores nothing by design. Each run hands everything it found to `notifyOwnerBundle()`, which stores each alert on its own and pushes those the noise rule lets through as one push ("City Monitor: N alerts", a line per alert), taking one slot under the cap. Defaults follow severity (critical on at 5, warning on at 3, info off at 2: on Android 3 already plays the default sound, 4 adds a long vibration and a pop-over, 2 is silent); the owner changes them on `/admin`. A new kind: add it to `ALERT_KINDS` (`kinds.ts`) and a builder in `alerts.ts`, and call the builder; `kinds.test.ts` fails for a kind with no builder or a builder with no caller.

## Known outages (snoozed sources)

A source that is down for a known reason the owner cannot fix (an upstream outage, a spent API allowance) would otherwise push once a day, and again within the hour of each "Mark seen". The owner can quiet it from its stale alert on `/admin`: until a date (at most 90 days ahead) or until it is back. One row per job in `source_snoozes`. While a snooze holds, the watch raises no stale alert for that job (in any city) but still counts it stale, so its recovered alert works. The watch deletes a snooze once its date has passed or the job is fresh in every city, so the next outage of that source alerts as usual; snoozing a fresh job therefore lasts one watch run. If the snoozes cannot be read, the watch alerts as if there were none. Migration `0009_source_snoozes` added the table with the two outages of 2026-12-10 snoozed: TomTom traffic until 2 January 2027 (its free 2,500 incident requests a month were spent early in December at the old five-minute schedule) and Hamburg's traffic counts until they are back (every counter on iot.hamburg.de silent since 2026-12-05).

## Push

- **Channel.** `POST` JSON to `NTFY_URL` (default `https://ntfy.sh`) with `topic`, `title` (≤ 1 KB), `message` (≤ 4,096 bytes, cut with "…" without splitting a character), `priority`, a `tags` emoji by severity and `click`, the admin page on the first `ALLOWED_ORIGINS` origin (default `https://citymonitor.app/admin`). `Authorization: Bearer` only when `NTFY_TOKEN` is set. Without `NTFY_TOPIC` nothing is pushed.
- **Bounded.** 5 s per attempt, one retry on a timeout, dropped connection or 5xx; never on a 429 or other 4xx (ntfy's bucket refills one request every 5 s).
- **Noise rule.** A marker on the alert row (`pushed_at`), claimed in one conditional UPDATE: a new alert pushes; a repeat pushes only if the alert was marked seen before it came back (the repeat clears the marker) or the last push is at least 24 h old (database clock). An alert recorded once pushes once.
- **Daily cap.** At most 50 pushes per UTC day (`alert_push_days`, so it survives the restarts a crash loop causes). Critical alerts count but are never turned away. The first other alert past the cap sends one "Push paused until tomorrow (UTC)" instead; later ones are skipped. A claim the cap turned away is given back, so the alert is not held silent for 24 h. A failed publish gives nothing back: the claim and slot stay taken, the failure shows on `/admin`, and the next eligible repeat tries again. There is no public form, so no kind can be raised by visitors and none needs its own smaller cap.
- **Crash.** Storing and deciding share a 500 ms deadline; only if the database does not answer in time does the crash publish by the settings last read, unclaimed. Then one publish attempt of at most 2 s; the process exits after at most 3 s (`FATAL_WAIT_MS`). So a crash loop with a healthy database pings once a day. If the database is down at every start, each restart pushes: the ceiling is then ntfy's own 250 messages a day.
- **Settings fallback.** Every settings read replaces this process's whole copy of the overrides, so a kind switched off stays off during an outage.
- **Burst.** If many sources go stale at once (a broken database write path), the watch's run sends them as one push. Alerts raised one by one elsewhere (failed jobs) stop at the cap, and the pause message says so.
- **Before 2026-12-09** stale alerts were one per job and city (`stale:<job>:<city>`): the first watch run pushed 13 times. Those rows stay on `/admin` until marked seen.

## Admin page

`/admin` (web `AdminPage.tsx`, not linked, `noindex`) asks once for the admin key and keeps it in localStorage (`cm_admin_key`, listed on the privacy page). It has two tabs, kept in the URL (`?tab=settings`): **Alerts** (the default; the quiet sources with "Alert again", then the alerts, unseen first, with "Mark seen", "Quiet this source…" on a stale alert, the unseen count on the tab) and **Settings** (whether ntfy is configured, today's count, the last failure within a week, a "Send test" button that skips settings, claim and cap, and each kind's push switch and loudness).

The API (`routes/admin.ts`, mounted before `validateCity`): `GET /api/admin/alerts`, `POST /api/admin/alerts/:id/seen`, `POST /api/admin/alerts/seen` (marks every unseen alert; the Alerts tab's "Mark all as seen"), `PUT /api/admin/push-settings/:kind` (`{ enabled, priority }`), `PUT /api/admin/snoozes/:job` (`{ until }`: null or a time within 90 days), `DELETE /api/admin/snoozes/:job`, `POST /api/admin/push-test`. The alerts route also returns the snoozes, and each alert's `source` (the job of a stale alert). Every route needs `Authorization: Bearer <ADMIN_KEY>`, compared in constant time; without one it answers 401. With `ADMIN_KEY` unset or shorter than 32 characters every route answers 404. `Cache-Control: no-store`; in production 30 requests a minute per client. A database error answers 503.

## Tables

Migration `0008_owner_alerts`. `owner_alerts` (one row per repeat key: kind, severity, title, message, count, first/last occurrence, `seen_at`, `pushed_at`), `alert_push_settings` (per-kind overrides; no row means the default, so a new kind needs no migration; priority CHECK 1–5), `alert_push_days` (`day` as `YYYY-MM-DD`, `sent`, `pause_sent`, last failure). The nightly `data-retention` job deletes seen alerts last occurring over 30 days ago (unseen ones stay) and push days over 30 days old. Migration `0009_source_snoozes`: `source_snoozes` (job name, `until` or null, created). The synthetic seed wipes all four.

`lib/alerts/store.db.test.ts` checks the claim, release, reopen and cap SQL against a real Postgres; it is skipped unless `ALERTS_TEST_DATABASE_URL` names a disposable, migrated database (the local `city_monitor_dev` works; it empties the three tables). Run that file on its own: `ALERTS_TEST_DATABASE_URL=… npx vitest run src/lib/alerts/store.db.test.ts` from `packages/server`.

## Setting it up

The owner's steps, after the deploy:

1. Choose ntfy.sh's free account (the default) or Supporter (reserved topics).
2. Make the topic: `citymonitor-` plus about 20 random letters and digits. On Supporter, reserve it.
3. In ntfy.sh/app: Account → Access tokens → create a token.
4. Phone: install the ntfy app; Settings → Manage users → log in to `https://ntfy.sh`; subscribe to the topic; on Android allow unrestricted battery use or turn on instant delivery for it.
5. Desktop: open ntfy.sh/app in Chrome or Edge, log in, subscribe, allow notifications, install it as an app. It notifies only while the browser runs.
6. On the Render API service set `NTFY_TOPIC`, `NTFY_TOKEN` and `ADMIN_KEY` (32+ random characters).
7. Open `citymonitor.app/admin`, enter the key, press "Send test", then choose which kinds ping and how loudly.

## Decision record (2026-12-08)

- **Context.** City Monitor had no owner alerts: failures reached only Render's logs, and the health endpoint's `lastFailure` sees only jobs that throw. The owner asked for pushes to phone and desktop through ntfy, approved the alert list and defaults above, and chose one secret admin key over settings in code, since the site has no login.
- **Decision.** Hosted ntfy.sh on the free account with an unguessable topic; a code catalog of kinds with per-kind overrides on an admin page behind `ADMIN_KEY`; a per-alert noise rule and a daily cap counted in Postgres; a stale-source watch over the existing freshness specs rather than alerts inside 40 jobs. Modelled on actually-relevant's ADR-0089.
- **Consequences.** Critical and warning alerts reach the owner within seconds, also while the database is down. Alert text leaves our systems, which is acceptable only while it carries no personal data and no error text. A crash now delays the exit by up to 3 s. The site gains its first authenticated surface, one key with no user accounts. Switching channel later is cheap: only `lib/alerts/ntfy.ts` speaks ntfy.
- **Alternatives.** Settings in code (every change a deploy, no test push, no mark-seen); the paid plan with reserved topics (the free plan with a random topic protects as well in practice); cap and marker in memory (lost on the restarts a crash loop causes); a `job_failed` alert alone (misses the silent failures, which are most of them); an alert per job's own catch blocks (40 call sites, and the watch sees the outcome either way).

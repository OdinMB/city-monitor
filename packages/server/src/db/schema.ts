/**
 * Drizzle ORM schema definitions.
 * Tables are added incrementally by each milestone.
 */

import { sql } from 'drizzle-orm';
import { pgTable, serial, text, timestamp, jsonb, integer, boolean, real, index, uniqueIndex, check } from 'drizzle-orm/pg-core';

// ---------------------------------------------------------------------------
// Unified snapshots table — replaces 21 individual snapshot/batch tables
// Type values identify the concrete data source (not the category).
// ---------------------------------------------------------------------------

export const SNAPSHOT_TYPES = [
  'open-meteo', 'pegelonline', 'service-berlin', 'berlin-haushalt',
  'viz-roadworks', 'tomtom-traffic', 'aponet', 'osm-aeds',
  'mss-social-atlas', 'lageso-wastewater', 'lageso-bathing',
  'ba-labor-market', 'afstat-population', 'bf-feuerwehr',
  'dwd-pollen', 'sc-dnms', 'oparl-meetings', 'lhp-flood', 'kvb-lift-outages', 'open311-reports', 'bike-sharing', 'unfallatlas-accidents', 'traffic-counts', 'smard-electricity', 'rki-ifsg-cases', 'dwd-soil-moisture', 'bnetza-charging', 'heat-relief', 'telraam-counts', 'election-results', 'kriminalitaetsatlas', 'hospitals',
  'vbb-disruptions', 'aqi-grid', 'uba-airquality', 'bbk-nina',
  'wasserportal-temp', 'parking',
  'abgwatch-bezirke', 'abgwatch-mayor', 'abgwatch-bundestag', 'abgwatch-state', 'abgwatch-state-bezirke', 'abgwatch-votes',
] as const;
export type SnapshotType = typeof SNAPSHOT_TYPES[number];

export const snapshots = pgTable('snapshots', {
  id: serial('id').primaryKey(),
  cityId: text('city_id').notNull(),
  type: text('type').notNull(),
  data: jsonb('data').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('snapshots_city_type_fetched_idx').on(table.cityId, table.type, table.fetchedAt),
]);

// ---------------------------------------------------------------------------
// Hash-keyed accumulation tables (kept as-is)
// ---------------------------------------------------------------------------

// Milestone 10 — Events
export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  cityId: text('city_id').notNull(),
  title: text('title').notNull(),
  venue: text('venue'),
  date: timestamp('date').notNull(),
  endDate: timestamp('end_date'),
  category: text('category'),
  url: text('url'),
  description: text('description'),
  free: boolean('free'),
  hash: text('hash').notNull(),
  source: text('source').notNull().default('kulturdaten'),
  price: text('price'),
  /** A ticket link apart from `url` (HHT) */
  bookingUrl: text('booking_url'),
  fetchedAt: timestamp('fetched_at').defaultNow().notNull(),
}, (table) => [
  index('events_city_date_idx').on(table.cityId, table.date),
  index('events_city_source_idx').on(table.cityId, table.source, table.date),
  uniqueIndex('events_city_hash_idx').on(table.cityId, table.hash),
]);

// Milestone 10 — Safety Reports
export const safetyReports = pgTable('safety_reports', {
  id: serial('id').primaryKey(),
  cityId: text('city_id').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  publishedAt: timestamp('published_at'),
  url: text('url'),
  district: text('district'),
  lat: real('lat'),
  lon: real('lon'),
  locationLabel: text('location_label'),
  /** A successful LLM location pass left this report without coordinates — never re-send it. */
  geoAttempted: boolean('geo_attempted').notNull().default(false),
  hash: text('hash').notNull(),
  fetchedAt: timestamp('fetched_at').defaultNow().notNull(),
}, (table) => [
  index('safety_city_published_idx').on(table.cityId, table.publishedAt),
  uniqueIndex('safety_city_hash_idx').on(table.cityId, table.hash),
]);

// News items with LLM assessments
export const newsItems = pgTable('news_items', {
  id: serial('id').primaryKey(),
  cityId: text('city_id').notNull(),
  hash: text('hash').notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  publishedAt: timestamp('published_at'),
  sourceName: text('source_name').notNull(),
  sourceUrl: text('source_url').notNull(),
  description: text('description'),
  category: text('category').notNull(),
  tier: integer('tier').notNull(),
  lang: text('lang').notNull(),
  relevantToCity: boolean('relevant_to_city'),
  importance: real('importance'),
  lat: real('lat'),
  lon: real('lon'),
  locationLabel: text('location_label'),
  fetchedAt: timestamp('fetched_at').defaultNow().notNull(),
}, (table) => [
  index('news_city_idx').on(table.cityId),
  index('news_city_published_idx').on(table.cityId, table.publishedAt),
  uniqueIndex('news_city_hash_idx').on(table.cityId, table.hash),
]);

// Geocode lookup table — persistent cache for geocoding results
export const geocodeLookups = pgTable('geocode_lookups', {
  id: serial('id').primaryKey(),
  query: text('query').notNull(),
  lat: real('lat').notNull(),
  lon: real('lon').notNull(),
  displayName: text('display_name').notNull(),
  provider: text('provider').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('geocode_query_idx').on(table.query),
]);

// Milestone 07 — AI Summaries
export const aiSummaries = pgTable('ai_summaries', {
  id: serial('id').primaryKey(),
  cityId: text('city_id').notNull(),
  lang: text('lang').notNull().default('de'),
  headlineHash: text('headline_hash').notNull(),
  summary: text('summary').notNull(),
  model: text('model').notNull(),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  generatedAt: timestamp('generated_at').defaultNow().notNull(),
}, (table) => [
  index('summaries_city_generated_idx').on(table.cityId, table.generatedAt),
]);

// ---------------------------------------------------------------------------
// Owner alerts (.context/owner-alerts.md): one row per problem, its repeats
// counted on it, pushed to the owner through ntfy by kind.
// ---------------------------------------------------------------------------

export const ownerAlerts = pgTable('owner_alerts', {
  id: serial('id').primaryKey(),
  kind: text('kind').notNull(),
  /** Two alerts with the same key are the same problem: a repeat updates the row. */
  repeatKey: text('repeat_key').notNull(),
  severity: text('severity').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  count: integer('count').notNull().default(1),
  firstOccurredAt: timestamp('first_occurred_at', { withTimezone: true }).defaultNow().notNull(),
  lastOccurredAt: timestamp('last_occurred_at', { withTimezone: true }).defaultNow().notNull(),
  seenAt: timestamp('seen_at', { withTimezone: true }),
  /** When the alert last went out as a push: the noise rule's marker. */
  pushedAt: timestamp('pushed_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('owner_alerts_repeat_key_idx').on(table.repeatKey),
  index('owner_alerts_last_occurred_idx').on(table.lastOccurredAt),
]);

/** The owner's per-kind overrides of the catalog's push defaults; no row means the default. */
export const alertPushSettings = pgTable('alert_push_settings', {
  kind: text('kind').primaryKey(),
  enabled: boolean('enabled').notNull(),
  /** ntfy's priority, 1 (min) to 5 (urgent). */
  priority: integer('priority').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check('alert_push_settings_priority_check', sql`${table.priority} BETWEEN 1 AND 5`),
]);

/** One row per UTC day: pushes sent against the daily cap, the pause message, the day's last failure. */
export const alertPushDays = pgTable('alert_push_days', {
  day: text('day').primaryKey(),
  sent: integer('sent').notNull().default(0),
  pauseSent: boolean('pause_sent').notNull().default(false),
  lastFailureAt: timestamp('last_failure_at', { withTimezone: true }),
  lastFailure: text('last_failure'),
});

/**
 * Sources the owner has quieted during a known outage: the source watch raises
 * no stale alert for the job until `until` (null: until it is fresh again), and
 * drops the row once the date passes or the job is fresh in every city.
 */
export const sourceSnoozes = pgTable('source_snoozes', {
  jobName: text('job_name').primaryKey(),
  until: timestamp('until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * News summarization cron job.
 */

import type { CityConfig } from '@city-monitor/shared';
import type { Cache } from '../lib/cache.js';
import type { Db } from '../db/index.js';
import { saveSummary } from '../db/writes.js';
import { summarizeHeadlines, isConfigured } from '../lib/openai.js';
import { hashString } from '../lib/hash.js';
import { getActiveCities } from '../config/index.js';
import { createLogger } from '../lib/logger.js';
import { CK } from '../lib/cache-keys.js';
import type { NewsDigest } from './ingest-feeds.js';

const log = createLogger('summarize');

export interface NewsSummary {
  briefings: Record<string, string>;
  generatedAt: string;
  headlineCount: number;
  cached: boolean;
  /** Model that wrote the briefings; served as the API's `generator` marker. */
  model: string;
}

const SUMMARY_TTL = 86400; // 24 hours
const TOP_HEADLINES = 25;
const HASH_HEADLINE_COUNT = 10;

/**
 * A briefing is rewritten once it is this old even when its headlines have not
 * changed. Its prompt is dated, so a day-old text reads as yesterday's, and a
 * city with few important stories (München) can keep the same headlines for a
 * day: without this the briefing stopped being stored and the source watch
 * flagged it stale after 24 h. The job runs every 6 h, so 12 h keeps the stored
 * briefing under 18 h old at a cost of at most two extra LLM calls a day per city.
 */
export const BRIEFING_REFRESH_SECONDS = 12 * 3600;

/**
 * Whether an item's importance puts it in the briefing. The classifier's rubric
 * calls 0.5–0.6 "significant", and GPT-6 Luna gives such stories exactly 0.5,
 * so the cut-off includes 0.5. Unscored items stay out.
 */
export function meetsBriefingCutoff(importance: number | undefined): boolean {
  return (importance ?? 0) >= 0.5;
}

/** Briefing input: digest items that meet the briefing cut-off, in digest order, up to 25. */
export function selectBriefingItems<T extends { importance?: number }>(digestItems: readonly T[]): T[] {
  return digestItems
    .filter((item) => meetsBriefingCutoff(item.importance))
    .slice(0, TOP_HEADLINES);
}

export function createSummarization(cache: Cache, db: Db | null = null) {
  return async function summarizeNews(): Promise<void> {
    if (!isConfigured()) {
      log.info('skipped — OPENAI_API_KEY not set');
      return;
    }

    const cities = getActiveCities();
    for (const city of cities) {
      try {
        await summarizeCityNews(city, cache, db);
      } catch (err) {
        log.error(`${city.id} failed`, err);
      }
    }
  };
}

async function summarizeCityNews(city: CityConfig, cache: Cache, db: Db | null): Promise<void> {
  const { id: cityId, name: cityName, languages: langs } = city;
  const digest = cache.get<NewsDigest>(CK.newsDigest(cityId));
  if (!digest || digest.items.length === 0) {
    log.info(`${cityId}: no news digest, briefing skipped`);
    return;
  }

  const topItems = selectBriefingItems(digest.items);
  if (topItems.length === 0) {
    log.info(`${cityId}: no item meets the briefing cut-off, briefing skipped`);
    return;
  }

  // Build cache key from sorted top headlines to detect changes
  const keyHeadlines = topItems
    .slice(0, HASH_HEADLINE_COUNT)
    .map((item) => item.title)
    .sort()
    .join('|');
  const headlineHash = hashString(keyHeadlines);

  // Keep the briefing while its headlines are unchanged, but not past the refresh age
  const existing = cache.get<NewsSummary & { headlineHash: string }>(CK.newsSummary(cityId));
  if (existing && existing.headlineHash === headlineHash) {
    const ageSeconds = (Date.now() - Date.parse(existing.generatedAt)) / 1000;
    if (ageSeconds < BRIEFING_REFRESH_SECONDS) {
      log.info(`${cityId}: headlines unchanged, briefing from ${Math.round(ageSeconds / 3600)} h ago kept`);
      return;
    }
    log.info(`${cityId}: headlines unchanged for ${Math.round(ageSeconds / 3600)} h, rewriting the briefing for today`);
  }

  const effectiveLangs = langs.length > 0 ? langs : ['en'];
  const items = topItems.map((item) => ({ title: item.title, description: item.description }));
  const result = await summarizeHeadlines(cityName, items, effectiveLangs, { now: new Date(), timeZone: city.timezone });
  if (!result) {
    log.warn(`${cityId}: no briefing from the model, nothing stored (see the openai log lines above)`);
    return;
  }

  const summary: NewsSummary & { headlineHash: string } = {
    briefings: result.briefings,
    generatedAt: new Date().toISOString(),
    headlineCount: items.length,
    cached: result.cached,
    model: result.model,
    headlineHash,
  };

  cache.set(CK.newsSummary(cityId), summary, SUMMARY_TTL);

  if (db) {
    try {
      const generatedAt = new Date();
      for (const [lang, text] of Object.entries(result.briefings)) {
        await saveSummary(db, cityId, lang, { briefing: text, headlineCount: items.length, headlineHash }, result.model, { input: result.inputTokens, output: result.outputTokens }, generatedAt);
      }
    } catch (err) {
      log.error(`${cityId} DB write failed`, err);
    }
  }

  log.info(`${cityId}: summary generated (${items.length} headlines, ${effectiveLangs.length} langs)`);
}

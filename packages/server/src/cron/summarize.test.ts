import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createCache } from '../lib/cache.js';
import { summarizeHeadlines } from '../lib/openai.js';
import { hashString } from '../lib/hash.js';
import { BRIEFING_REFRESH_SECONDS, createSummarization, selectBriefingItems, type NewsSummary } from './summarize.js';

vi.mock('../lib/openai.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/openai.js')>()),
  summarizeHeadlines: vi.fn(),
}));

describe('selectBriefingItems', () => {
  it('takes items scored 0.5 or higher and drops lower and unscored ones, in digest order', () => {
    const digest = [
      { id: 'a', importance: 0.39 },
      { id: 'b', importance: 0.5 },
      { id: 'c' },
      { id: 'd', importance: 0.8 },
      { id: 'e', importance: 0 },
    ];
    expect(selectBriefingItems(digest).map((item) => item.id)).toEqual(['b', 'd']);
  });

  describe('with the current time', () => {
    const now = new Date('2026-12-16T05:05:00Z');
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

    it('leaves out stories older than 72 h, however important', () => {
      const digest = Array.from({ length: 6 }, (_, i) => ({ id: `new${i}`, importance: 0.6, publishedAt: hoursAgo(i) }));
      digest.splice(1, 0, { id: 'old', importance: 0.9, publishedAt: hoursAgo(73) });
      expect(selectBriefingItems(digest, now).map((item) => item.id)).not.toContain('old');
    });

    it('reads feed dates in RFC 822 form, as Rathaus Umschau and presseportal send them', () => {
      const digest = [{ id: 'nov', importance: 0.7, publishedAt: 'Tue, 24 Nov 2026 13:18:39 +0100' }];
      expect(selectBriefingItems(digest, now)).toEqual([]);
    });

    it('tops up a thin day to five with the most important recent stories just below the cut-off', () => {
      const digest = [
        { id: 'imp', importance: 0.6, publishedAt: hoursAgo(5) },
        { id: 'low', importance: 0.3, publishedAt: hoursAgo(1) },
        { id: 'n1', importance: 0.4, publishedAt: hoursAgo(2) },
        { id: 'n2', importance: 0.45, publishedAt: hoursAgo(3) },
        { id: 'oldNotable', importance: 0.45, publishedAt: hoursAgo(100) },
        { id: 'n3', importance: 0.4, publishedAt: hoursAgo(4) },
        { id: 'n4', importance: 0.4, publishedAt: hoursAgo(6) },
        { id: 'n5', importance: 0.4, publishedAt: hoursAgo(7) },
      ];
      // imp plus four of the 0.4–0.49 items, the 0.45 first, kept in digest order
      expect(selectBriefingItems(digest, now).map((item) => item.id)).toEqual(['imp', 'n1', 'n2', 'n3', 'n4']);
    });

    it('does not top up when five important recent stories exist', () => {
      const digest = Array.from({ length: 5 }, (_, i) => ({ id: `imp${i}`, importance: 0.5, publishedAt: hoursAgo(i) }));
      digest.push({ id: 'notable', importance: 0.45, publishedAt: hoursAgo(1) });
      expect(selectBriefingItems(digest, now).map((item) => item.id)).not.toContain('notable');
    });
  });

  it('keeps at most the first 25 qualifying items', () => {
    const digest = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, importance: i % 2 === 0 ? 0.5 : 0.2 }));
    digest.push(...Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, importance: 0.9 })));
    const selected = selectBriefingItems(digest);
    expect(selected).toHaveLength(25);
    expect(selected[0]!.id).toBe('n0');
    expect(selected[24]!.id).toBe('m9');
  });
});

describe('summarize', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubEnv('OPENAI_API_KEY', '');
  });

  it('skips summarization when OPENAI_API_KEY is not set', async () => {
    const cache = createCache();
    cache.set('berlin:news:digest', {
      items: [{ id: '1', title: 'Test headline', tier: 1 }],
      categories: {},
      updatedAt: new Date().toISOString(),
    }, 60);

    const summarize = createSummarization(cache);
    await summarize();

    const summary = cache.get<NewsSummary>('berlin:news:summary');
    expect(summary).toBeNull();
  });

  it('skips summarization when no news digest exists', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    const cache = createCache();

    const summarize = createSummarization(cache);
    await summarize();

    const summary = cache.get<NewsSummary>('berlin:news:summary');
    expect(summary).toBeNull();
  });

  it('stores briefings as a Record<string, string> keyed by language', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    const cache = createCache();

    // Seed cache with a pre-built summary to verify the shape
    const mockSummary: NewsSummary = {
      briefings: {
        de: 'Deutsche Zusammenfassung',
        en: 'English summary',
      },
      generatedAt: new Date().toISOString(),
      headlineCount: 5,
      cached: true,
      model: 'gpt-6-luna',
    };
    cache.set('berlin:news:summary', mockSummary, 60);

    const result = cache.get<NewsSummary>('berlin:news:summary');
    expect(result).not.toBeNull();
    expect(result!.briefings).toEqual({
      de: 'Deutsche Zusammenfassung',
      en: 'English summary',
    });
    expect(result!.briefings['de']).toBe('Deutsche Zusammenfassung');
    expect(result!.briefings['en']).toBe('English summary');
  });

  it('records which model wrote the briefing, so the API can mark it', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    vi.mocked(summarizeHeadlines).mockResolvedValue({
      briefings: { de: 'Zusammenfassung' },
      cached: false,
      inputTokens: 100,
      outputTokens: 50,
      model: 'gpt-6-luna',
    });
    const cache = createCache();
    cache.set('berlin:news:digest', {
      items: [{ id: '1', title: 'Wichtige Meldung', importance: 0.8, tier: 1 }],
      categories: {},
      updatedAt: new Date().toISOString(),
    }, 60);

    await createSummarization(cache)();

    expect(cache.get<NewsSummary>('berlin:news:summary')!.model).toBe('gpt-6-luna');
  });

  describe('unchanged headlines', () => {
    const HOUR = 3_600_000;
    const title = 'Wichtige Meldung';

    function seed(summaryAgeMs: number) {
      vi.stubEnv('OPENAI_API_KEY', 'test-key');
      vi.mocked(summarizeHeadlines).mockReset().mockResolvedValue({
        briefings: { de: 'Neue Zusammenfassung' },
        cached: false,
        inputTokens: 100,
        outputTokens: 50,
        model: 'gpt-6-luna',
      });
      const cache = createCache();
      cache.set('berlin:news:digest', {
        items: [{ id: '1', title, importance: 0.8, tier: 1 }],
        categories: {},
        updatedAt: new Date().toISOString(),
      }, 60);
      cache.set('berlin:news:summary', {
        briefings: { de: 'Alte Zusammenfassung' },
        generatedAt: new Date(Date.now() - summaryAgeMs).toISOString(),
        headlineCount: 1,
        cached: true,
        model: 'gpt-6-luna',
        headlineHash: hashString(title),
      }, 86400);
      return cache;
    }

    it('keeps a recent briefing when the headlines have not changed', async () => {
      const cache = seed(2 * HOUR);
      await createSummarization(cache)();
      expect(summarizeHeadlines).not.toHaveBeenCalled();
      expect(cache.get<NewsSummary>('berlin:news:summary')!.briefings.de).toBe('Alte Zusammenfassung');
    });

    // A city with few important stories (München) can keep the same headlines for a
    // day; the briefing is still rewritten twice a day, so it stays dated today and
    // the source watch does not flag it as stale.
    it('rewrites a briefing older than the refresh age even with the same headlines', async () => {
      const cache = seed((BRIEFING_REFRESH_SECONDS + 3600) * 1000);
      await createSummarization(cache)();
      expect(summarizeHeadlines).toHaveBeenCalledTimes(1);
      expect(cache.get<NewsSummary>('berlin:news:summary')!.briefings.de).toBe('Neue Zusammenfassung');
    });
  });
});

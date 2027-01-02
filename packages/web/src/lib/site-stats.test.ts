import { describe, it, expect } from 'vitest';
import { createSiteStats, type SiteStatsConfig } from './site-stats.js';
import { PIRSCH } from './pirsch.js';
import { reportedPath, setupDetail } from './visitor-stats.js';

/** The requests the site's statistics send, against a stand-in window: no request leaves the test. */

interface Visit {
  referrer?: string;
  dnt?: string | null;
  webdriver?: boolean;
  blocked?: boolean;
}

function visit(href: string, { referrer = '', dnt = null, webdriver = false, blocked = false }: Visit = {}) {
  const sent: { url: URL; init: RequestInit }[] = [];
  const listeners: Record<string, () => void> = {};
  const win = {
    location: new URL(href),
    document: { referrer, title: 'A title' },
    navigator: { doNotTrack: dnt, webdriver },
    history: {
      pushState(_state: unknown, _unused: string, url: string) {
        win.location = new URL(url, win.location.href);
      },
    },
    addEventListener(name: string, listener: () => void) {
      listeners[name] = listener;
    },
    fetch(url: string, init: RequestInit) {
      sent.push({ url: new URL(url), init });
      return blocked ? Promise.reject(new Error('blocked')) : Promise.resolve({});
    },
  };
  const config: SiteStatsConfig = { code: 'public-code', hostname: 'city.example', reportedPath };
  const stats = createSiteStats(config, win as unknown as Window & typeof globalThis);
  const addresses = () => sent.map(({ url }) => url.searchParams.get('url'));
  return { win, sent, listeners, stats, addresses };
}

describe('site statistics', () => {
  it('reports a page to Pirsch without its title, the screen size or cookies', () => {
    const { stats, sent, addresses } = visit('https://city.example/berlin');
    stats.start();
    expect(addresses()).toEqual(['https://city.example/berlin']);
    expect(sent[0].url.host).toBe(PIRSCH.host);
    for (const name of ['t', 'w', 'h']) expect(sent[0].url.searchParams.get(name)).toBe('');
    expect(sent[0].init.credentials).toBe('omit');
  });

  it("drops a shared link's setup, a partner's preview token and the fragment, and keeps campaign parameters", () => {
    const { stats, addresses } = visit('https://city.example/berlin?setup=c.Secret&map=abc&preview=abc&utm_source=news#here');
    stats.start();
    expect(addresses()).toEqual(['https://city.example/berlin?utm_source=news']);
  });

  it('sends the referring page without its query, and none of our own', () => {
    const other = visit('https://city.example/berlin', { referrer: 'https://other.example/post?user=7#x' });
    other.stats.start();
    expect(other.sent[0].url.searchParams.get('ref')).toBe('https://other.example/post');

    const own = visit('https://city.example/berlin', { referrer: 'https://city.example/berlin?setup=c.Secret' });
    own.stats.start();
    expect(own.sent[0].url.searchParams.get('ref')).toBe('');
  });

  it.each([
    ['Do Not Track', 'https://city.example/berlin', { dnt: '1' }],
    ['another host', 'http://localhost:5173/berlin', {}],
    ['an automated browser', 'https://city.example/berlin', { webdriver: true }],
  ])('sends nothing with %s', (_why, href, options) => {
    const { stats, win, sent } = visit(href, options);
    stats.start();
    stats.event('View shared');
    win.history.pushState(null, '', '/hamburg');
    expect(sent).toEqual([]);
  });

  it('counts in-app navigation once per page, back included, and never the admin page', () => {
    const { stats, win, listeners, addresses } = visit('https://city.example/berlin');
    stats.start();
    for (const to of ['/berlin?tab=2', '/berlin/sources', '/admin']) win.history.pushState(null, '', to);
    stats.event('View shared');
    win.location = new URL('https://city.example/berlin');
    listeners.popstate();
    expect(addresses()).toEqual(['/berlin', '/berlin/sources', '/berlin'].map((path) => `https://city.example${path}`));
  });

  it('sends an action with its details as text', () => {
    const { stats, sent } = visit('https://city.example/hamburg');
    stats.event('Donate click', { place: 'footer' });
    expect(sent[0].url.href).toBe(`https://${PIRSCH.host}/event`);
    expect(JSON.parse(String(sent[0].init.body))).toMatchObject({
      identification_code: 'public-code',
      event_name: 'Donate click',
      event_meta: { place: 'footer' },
      url: 'https://city.example/hamburg',
      title: '',
    });
  });

  it('a blocked request never reaches the page', async () => {
    const { stats } = visit('https://city.example/berlin', { blocked: true });
    stats.start();
    await new Promise((resolve) => setImmediate(resolve));
  });
});

describe('reportedPath', () => {
  it.each([
    ['/', '/'],
    ['/berlin', '/berlin'],
    ['/berlin/', '/berlin'],
    ['/koeln/sources', '/koeln/sources'],
    ['/berlin/anything/else', '/berlin'],
    ['/Imprint/', '/imprint'],
    ['/no-ads-no-tracking', '/no-ads-no-tracking'],
    ['/someone@example.org', '/'],
    ['/privacy/extra', '/'],
    ['/admin', null],
    ['/Admin/', null],
  ])('%s counts as %s', (path, reported) => {
    expect(reportedPath(path)).toBe(reported);
  });
});

describe('setupDetail', () => {
  it("names a ready-made setup, but neither Health nor a visitor's own", () => {
    expect(setupDetail('commute')).toBe('commute');
    expect(setupDetail('health')).toBe('not named');
    expect(setupDetail(null)).toBe('own');
  });
});

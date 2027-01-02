import { getCityConfig } from '../config/index.js';
import { siteIdentity } from '../site-identity.js';
import { createSiteStats } from './site-stats.js';
import type { PresetId } from './tile-setups.js';

/**
 * What this site counts with Pirsch: its pages (`reportedPath`) and the
 * actions in `CountedActions`. site-stats.ts does the sending. The privacy
 * page names the kinds of action and the exceptions: change them together.
 */

/** Each counted action, as the statistics name it, with its details: fixed values only, nothing a visitor typed. */
export interface CountedActions {
  /** Does anyone use the donate links, and which one? */
  'Donate click': { place: 'footer' | 'support strip' | 'no-tracking page' };
  /** Which ready-made setups earn their upkeep? */
  'Setup chosen': { setup: SetupDetail };
  /** Is building a setup of one's own used at all? */
  'Setup created': Record<string, never>;
  /** Do visitors pass views on, and does anyone open them? */
  'View shared': { via: 'share sheet' | 'clipboard' };
  'Shared view opened': Record<string, never>;
}

export type SetupDetail = Exclude<PresetId, 'health'> | 'not named' | 'own';

/**
 * A setup as the statistics name it. The visitor's own setups are not told
 * apart, and Health is not named: that choice can say something about a
 * person's health.
 */
export function setupDetail(preset: PresetId | null): SetupDetail {
  if (preset === null) return 'own';
  return preset === 'health' ? 'not named' : preset;
}

const STATIC_PAGES = new Set(['/imprint', '/privacy', '/no-ads-no-tracking']);

/**
 * The page a path shows (App.tsx), so an address someone mistyped or made up
 * is never sent: the app sends it on to the city or the start page, and that
 * is what counts. The operator's admin page is not counted.
 */
export function reportedPath(path: string): string | null {
  const [first = '', ...rest] = path.split('/').filter(Boolean);
  if (first.toLowerCase() === 'admin') return null;
  if (getCityConfig(first)) return rest.length === 1 && rest[0] === 'sources' ? `/${first}/sources` : `/${first}`;
  const page = `/${first.toLowerCase()}`;
  return rest.length === 0 && STATIC_PAGES.has(page) ? page : '/';
}

const { analytics, url } = siteIdentity;
const stats = analytics?.code
  ? createSiteStats({ code: analytics.code, hostname: new URL(url).hostname, reportedPath })
  : null;

/** Counts this page and every later one. Call once, at startup. */
export function startVisitorStats(): void {
  stats?.start();
}

export function countAction<Name extends keyof CountedActions>(
  name: Name,
  ...[details]: CountedActions[Name] extends Record<string, never> ? [] : [CountedActions[Name]]
): void {
  stats?.event(name, details);
}

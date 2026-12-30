/**
 * Simple Analytics, the analytics service the site can load
 * (`siteIdentity.analytics`). index.html loads `scriptSrc` (site-identity.test.ts
 * checks it does so exactly when analytics is on); the browser then reports to
 * `hosts`, which the privacy page names.
 */
export const SIMPLE_ANALYTICS = {
  name: 'Simple Analytics',
  url: 'https://www.simpleanalytics.com/',
  scriptSrc: 'https://scripts.simpleanalyticscdn.com/latest.js',
  hosts: ['scripts.simpleanalyticscdn.com', 'queue.simpleanalyticscdn.com'],
} as const;

/**
 * The badge link Simple Analytics' free plan asks for on pages people visit,
 * checked about monthly; a missing badge locks the dashboard. They detect it by
 * this exact URL (utm_source is the site's domain, utm_content=badge), so keep
 * its form as it is.
 */
export function simpleAnalyticsBadgeUrl(siteUrl: string): string {
  return `https://www.simpleanalytics.com/?utm_source=${new URL(siteUrl).hostname}&utm_content=badge`;
}

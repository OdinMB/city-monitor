/**
 * Pirsch, the service that counts visits (`siteIdentity.analytics`). The
 * browser sends to `host` and loads nothing from it; the privacy page names it
 * and render.yaml's Content-Security-Policy allows it.
 */
export const PIRSCH = {
  name: 'Pirsch',
  url: 'https://pirsch.io/',
  host: 'api.pirsch.io',
} as const;

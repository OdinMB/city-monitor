/**
 * Who runs this site and what it is called: every value that differs between
 * one deployment of the dashboard and another. Another copy edits this file.
 * `site-identity.test.ts` fails when another web file repeats one of these
 * values, and checks the files that do not import it (index.html,
 * public/manifest.json, public/robots.txt, vite.config.ts) against it.
 */

export interface SiteIdentity {
  /** The site's name: page titles, the header, share titles and the pre-rendered pages. */
  name: string;
  /** The web app manifest's short name (public/manifest.json). */
  shortName: string;
  /** The site's canonical origin, without a trailing slash: canonical links, og:url, the sitemap. */
  url: string;
  /** The public repository of the source this site runs (AGPL-3.0 §13): footer and imprint. */
  sourceUrl: string;
  /** The licence file in that repository, linked from the imprint. */
  licenseUrl: string;
  /** Donation page, linked from the footer, the support strip and the no-tracking page. null: no donate link. */
  supportUrl: string | null;
  /**
   * Visits and a few actions are counted with Pirsch (lib/visitor-stats.ts),
   * and the privacy and no-tracking pages say so. `code` is the site's
   * identification code there; it is public and only allows sending. Empty:
   * nothing is sent. null: nothing is sent, and the pages don't mention it.
   */
  analytics: { code: string } | null;
  /** The person or body responsible for the site: the imprint and the privacy page's contact. */
  operator: {
    name: string;
    /** One line under the name in the imprint. */
    role: string;
    /** Square photo for the imprint, a path under public/ (the CSP allows only same-origin images). null: none. */
    photo: string | null;
    links: readonly { label: string; url: string }[];
    /**
     * Postal address, one string per line, and the email address, each
     * written backwards character by character, so the bundle never holds
     * them as plain text for scrapers. The imprint turns them around.
     */
    addressReversed: readonly string[];
    email: { userReversed: string; domainReversed: string };
  };
}

export const siteIdentity: SiteIdentity = {
  name: 'City Monitor',
  shortName: 'CityMonitor',
  url: 'https://citymonitor.app',
  sourceUrl: 'https://github.com/OdinMB/city-monitor',
  licenseUrl: 'https://github.com/OdinMB/city-monitor/blob/main/LICENSE',
  supportUrl: 'https://ko-fi.com/OdinMB',
  analytics: { code: 'nuYtrkqN5PmNyOoud1JcMffm985VSGG8' },
  operator: {
    name: 'Odin Mühlenbein',
    role: 'AI Tinkerer',
    photo: '/imprint-photo.jpg',
    links: [
      { label: 'Website', url: 'https://odins.website' },
      { label: 'LinkedIn', url: 'https://www.linkedin.com/in/odinmuehlenbein/' },
    ],
    addressReversed: [
      'niebnelh\u00FCM nidO',
      '05 eellanennoS',
      'nilreB 54021',
    ],
    email: { userReversed: 'tcatnoc', domainReversed: 'ppa.rotinomytic' },
  },
};

/** Reverse a string (Unicode-safe). */
const reversed = (s: string) => [...s].reverse().join('');

/** The operator's postal address, one string per line. */
export function operatorAddress(identity: SiteIdentity): string[] {
  return identity.operator.addressReversed.map(reversed);
}

/** The operator's email address. */
export function operatorEmail(identity: SiteIdentity): string {
  const { userReversed, domainReversed } = identity.operator.email;
  return `${reversed(userReversed)}@${reversed(domainReversed)}`;
}

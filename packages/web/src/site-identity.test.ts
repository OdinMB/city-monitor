// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteIdentity, operatorAddress, operatorEmail } from './site-identity.js';
import { SIMPLE_ANALYTICS } from './lib/simple-analytics.js';

/**
 * site-identity.ts is the one place that names the site and its operator.
 * The static files the build copies as they are cannot import it, and
 * vite.config.ts keeps its literal site URL, so they are checked against it
 * here; every other web file must not repeat its values.
 */

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = join(SRC_DIR, '..');
const read = (rel: string) => readFileSync(join(WEB_DIR, rel), 'utf8');

describe('files that do not import it match site-identity.ts', () => {
  const html = read('index.html');

  it('index.html names the site and its share image', () => {
    const { name, url } = siteIdentity;
    expect(html).toContain(`<title>${name}</title>`);
    expect(html).toContain(`<meta property="og:title" content="${name}" />`);
    expect(html).toContain(`<meta property="og:image" content="${url}/og-default.png" />`);
    expect(html).toContain(`<meta name="twitter:image" content="${url}/og-default.png" />`);
    expect(html).toContain(`<h1>${name}</h1>`);
  });

  it('index.html loads the analytics script exactly when analytics is on', () => {
    const tag = `<script async src="${SIMPLE_ANALYTICS.scriptSrc}"></script>`;
    if (siteIdentity.analytics === 'simple-analytics') {
      expect(html, 'index.html must load the Simple Analytics script').toContain(tag);
    } else {
      expect(html, 'analytics is off: remove the analytics script from index.html').not.toContain(SIMPLE_ANALYTICS.scriptSrc);
    }
  });

  it('public/manifest.json carries the site name', () => {
    const manifest = JSON.parse(read('public/manifest.json')) as { name: string; short_name: string };
    expect(manifest.name).toBe(siteIdentity.name);
    expect(manifest.short_name).toBe(siteIdentity.shortName);
  });

  it('public/robots.txt points at the sitemap on the site URL', () => {
    expect(read('public/robots.txt')).toContain(`Sitemap: ${siteIdentity.url}/sitemap.xml`);
  });

  it('vite.config.ts builds the canonical links and sitemap on the site URL', () => {
    expect(read('vite.config.ts')).toContain(`'${siteIdentity.url}',`);
  });
});

/** Web files that may hold the values: the identity itself, provider facts, and tests. */
const ALLOWED = new Set(['src/site-identity.ts', 'src/lib/simple-analytics.ts', 'src/test-setup.ts']);

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(path);
    return /\.(tsx?|json|css|html|svg)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const withoutScheme = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/**
 * Every value of site-identity.ts that ties a copy to this deployment's
 * operator if repeated elsewhere. The site's name is left out: the source
 * credits say what the software does under its own name.
 */
function identityValues(): string[] {
  const { url, sourceUrl, licenseUrl, supportUrl, operator } = siteIdentity;
  const values = [
    new URL(url).hostname,
    withoutScheme(sourceUrl),
    withoutScheme(licenseUrl),
    operator.name,
    operatorEmail(siteIdentity),
    operator.email.userReversed,
    operator.email.domainReversed,
    ...operator.addressReversed,
    ...operatorAddress(siteIdentity),
    ...operator.links.map((link) => withoutScheme(link.url)),
    ...(operator.photo ? [operator.photo] : []),
    ...(supportUrl ? [withoutScheme(supportUrl)] : []),
    ...SIMPLE_ANALYTICS.hosts,
  ];
  return values.filter((value) => value.length > 0);
}

describe('no web file repeats an identity value', () => {
  it('keeps the site and operator values in site-identity.ts alone', () => {
    const files = [...filesUnder(SRC_DIR), join(WEB_DIR, 'vite-plugin-seo.ts')];
    const values = identityValues();
    const found: string[] = [];
    for (const file of files) {
      const rel = relative(WEB_DIR, file).split('\\').join('/');
      if (ALLOWED.has(rel)) continue;
      const text = readFileSync(file, 'utf8');
      for (const value of values) if (text.includes(value)) found.push(`${rel}: "${value}"`);
    }
    expect(found, 'read these from site-identity.ts instead').toEqual([]);
  });
});

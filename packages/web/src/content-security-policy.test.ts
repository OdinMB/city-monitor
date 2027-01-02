import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DARK_STYLE, LIGHT_STYLE, getNoiseWmsUrl, getRentMapWmsUrl, getStreetTreeInfoRequest, getStreetTreesWmsUrl, getTrafficFlowWmsUrl,
} from './components/map/constants.js';
import { getAllCities } from './config/index.js';
import { PIRSCH } from './lib/pirsch.js';
import { blueprintService, contentSecurityPolicy, policyAllows } from './test-fixtures/render-blueprint.js';
import { sourceFiles } from './test-fixtures/source-files.js';

/**
 * The Content-Security-Policy in render.yaml against the addresses the web app
 * uses. The browser refuses a host the policy leaves out, and that shows only
 * when somebody uses the feature, so every outside address in the source has to
 * be allowed or be known as a link, which the policy does not restrict.
 *
 * What a third party's answer points at is not in the source: the base map's
 * style names its tile, font and icon hosts (BASE_MAP_HOSTS, checked 2027-01-02).
 */

const WEB_SRC = dirname(fileURLToPath(import.meta.url));

/** Hosts CARTO's styles and its tiles.json send the browser to. */
const BASE_MAP_HOSTS = ['tiles', 'tiles-a', 'tiles-b', 'tiles-c', 'tiles-d'].map((h) => `https://${h}.basemaps.cartocdn.com/`);

/** Files whose every address is a link for the visitor to follow. They may load nothing themselves. */
const LINK_FILES = [
  'components/strips/crisis-services.ts',
  'pages/PrivacyPage.tsx',
  'pages/SourcesPage.tsx',
  'site-identity.ts',
];

/** Elsewhere: hosts a file only links to. Adding one here says that the browser never loads from it. */
const LINKS: Record<string, string[]> = {
  'components/map/layers/emergencies.ts': ['www.openstreetmap.org', 'bundes-klinik-atlas.de'],
  'components/map/layers/heat-relief.ts': ['www.openstreetmap.org'],
  'components/map/layers/telraam-counts.ts': ['telraam.net'],
  'components/strips/ElectricityStrip.tsx': ['www.smard.de', 'www.energy-charts.info', 'creativecommons.org'],
  'components/strips/EventsStrip.tsx': ['eingabe.hamburg.events'],
  'components/strips/FloodStatusStrip.tsx': ['www.hochwasserzentralen.de'],
  'components/strips/SoilMoistureStrip.tsx': ['opendata.dwd.de', 'creativecommons.org', 'www.giessdenkiez.de'],
  'components/strips/TransitStrip.tsx': ['www.hvv.de'],
  'lib/pirsch.ts': ['pirsch.io'],
};

/** The source without comments; an address inside one is not used. */
function withoutComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '').replace(/(^|[^:'"`\w])\/\/.*$/gm, '$1');
}

/** Hosts of the addresses in a file that are not the target of an `href`. */
function outsideHosts(src: string): string[] {
  const code = withoutComments(src).replace(/href="https?:[^"]*"/g, '').replaceAll('http://www.w3.org/2000/svg', '');
  return [...new Set([...code.matchAll(/https?:\/\/([a-z0-9][a-z0-9.-]*\.[a-z]+)/gi)].map((m) => m[1].toLowerCase()))];
}

const allowed = (host: string) => policyAllows('connect-src', `https://${host}/`) || policyAllows('img-src', `https://${host}/`);

describe('Content-Security-Policy', () => {
  const files = sourceFiles(WEB_SRC).map((path) => ({
    rel: relative(WEB_SRC, path).split(sep).join('/'),
    src: readFileSync(path, 'utf8'),
  }));

  it('allows every outside address in the source that is not a link', () => {
    const unexplained = files
      .filter(({ rel }) => !LINK_FILES.includes(rel))
      .flatMap(({ rel, src }) => outsideHosts(src).filter((h) => !allowed(h) && !LINKS[rel]?.includes(h)).map((h) => `${rel}: ${h}`));
    expect(unexplained).toEqual([]);
  });

  it('allows what the HTML shell loads', () => {
    const shell = withoutComments(readFileSync(join(WEB_SRC, '..', 'index.html'), 'utf8')).replace(/<meta [^>]*>/g, '');
    const hosts = [...shell.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]);
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.filter((h) => !policyAllows('connect-src', `https://${h}/`))).toEqual([]);
  });

  it('keeps no link that is gone, and no link file that loads something', () => {
    const src = Object.fromEntries(files.map((f) => [f.rel, f.src]));
    for (const [rel, hosts] of Object.entries(LINKS)) {
      expect(outsideHosts(src[rel] ?? ''), rel).toEqual(expect.arrayContaining(hosts));
    }
    for (const rel of LINK_FILES) expect(src[rel], rel).not.toMatch(/\bfetch\(|\bsrc=["{]\s*["'`]?https?:|new Image\(|sendBeacon/);
  });

  it('allows the API for data and for the rain-radar tiles', () => {
    const base = blueprintService('city-monitor-web').envVars.find((v) => v.key === 'VITE_API_BASE')!.value;
    expect(policyAllows('connect-src', base)).toBe(true);
    expect(policyAllows('img-src', base)).toBe(true);
  });

  it('allows the base map and every map overlay of every city, as request and as image', () => {
    const overlays = getAllCities().flatMap(({ id }) => [
      ...['total', 'road', 'rail', 'air'].map((layer) => getNoiseWmsUrl(id, layer)),
      getRentMapWmsUrl(id),
      getStreetTreesWmsUrl(id),
      getStreetTreeInfoRequest(id, 0, 0, 1)?.url,
      getTrafficFlowWmsUrl(id),
    ]).filter((url): url is string => !!url);
    expect(overlays.length).toBeGreaterThan(5);
    for (const url of [DARK_STYLE, LIGHT_STYLE, ...BASE_MAP_HOSTS, ...overlays]) {
      expect(policyAllows('connect-src', url), url).toBe(true);
      expect(policyAllows('img-src', url), url).toBe(true);
    }
  });

  it('allows the visitor statistics', () => {
    expect(policyAllows('connect-src', `https://${PIRSCH.host}/hit`)).toBe(true);
  });

  it('allows the inline scripts and styles and the map worker the app runs on', () => {
    const policy = contentSecurityPolicy();
    expect(policy['script-src']).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy['style-src']).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy['worker-src']).toContain("'self'");
    expect(policy['img-src']).toEqual(expect.arrayContaining(["'self'", 'data:', 'blob:']));
  });

  it('refuses a host nobody listed', () => {
    expect(allowed('example.org')).toBe(false);
    expect(allowed('cartocdn.com')).toBe(false);
    expect(policyAllows('connect-src', 'http://api.pirsch.io/')).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blueprint, blueprintService, blueprintText, parseBlueprint } from './test-fixtures/render-blueprint.js';
import { sourceFiles } from './test-fixtures/source-files.js';

/**
 * render.yaml against the code it deploys: the variables each service reads,
 * and the properties the deployment rests on (.context/deployment.md, "The
 * blueprint"). The addresses the browser loads from are checked in
 * content-security-policy.test.ts.
 */

const WEB_SRC = dirname(fileURLToPath(import.meta.url));
const SERVER_SRC = join(WEB_SRC, '..', '..', 'server', 'src');

const api = blueprintService('city-monitor-api');
const web = blueprintService('city-monitor-web');
const names = (service: typeof api) => service.envVars.map((v) => v.key);

/** What the server reads that render.yaml leaves out, and why. A new variable goes there or here. */
const NOT_IN_BLUEPRINT: Record<string, string> = {
  NODE_ENV: 'Render sets it to production at runtime',
  ALLOWED_ORIGINS: 'unset: the code default holds the site\'s own origins',
  HHT_FTP_HOST: 'unset: the city config names the host',
  HHT_FTP_FILE: 'unset: the city config names the file',
  HHT_EVENTS: 'an opt-out, set in the dashboard only to hide the source',
  HHT_EVENTS_PREVIEW_TOKEN: 'unset: no source is in preview',
  KLINIK_ATLAS: 'an opt-out, set in the dashboard only to hide the source',
  LOCATIONIQ_TOKEN: 'unset: geocoding runs on Nominatim alone',
  NTFY_URL: 'unset: the code default is ntfy.sh',
  OPENAI_MODEL: 'unset: the code default applies',
  OPENAI_SUMMARY_EFFORT: 'unset: the code default applies',
  OPENAI_FILTER_MODEL: 'unset: the code default applies',
  OPENAI_FILTER_EFFORT: 'unset: the code default applies',
  OPENAI_GEO_MODEL: 'unset: the code default applies',
  OPENAI_GEO_EFFORT: 'unset: the code default applies',
  SYNTHETIC_DATABASE_URL: 'development only, never on a host',
  SYNTHETIC_ALLOW_DATABASE_NAME: 'development only, never on a host',
};

/** Set on the running service although no code reads them; the blueprint repeats what runs. */
const SET_BUT_UNREAD = ['OPENWEATHERMAP_API_KEY', 'TICKETMASTER_CONSUMER_SECRET'];

/**
 * Files that look a variable up by a name held in a constant. The scan below
 * finds those constants' values; app.ts only repeats names the jobs read.
 */
const READS_BY_CONSTANT = ['app.ts', 'lib/llm-client.ts', 'lib/source-switch.ts', 'synthetic/local-guard.ts'];

function variablesTheServerReads(): string[] {
  const seen = new Set<string>();
  for (const file of sourceFiles(SERVER_SRC)) {
    const src = readFileSync(file, 'utf8');
    const rel = relative(SERVER_SRC, file).split(sep).join('/');
    for (const m of src.matchAll(/\benv\.([A-Z][A-Z0-9_]*)\b/g)) seen.add(m[1]);
    for (const m of src.matchAll(/\b[A-Z_]+_(?:SWITCH|ENV) = '([A-Z0-9_]+)'/g)) seen.add(m[1]);
    for (const m of src.matchAll(/\b(?:modelEnv: \[([^\]]+)\]|effortEnv: ('\w+'))/g)) {
      for (const name of (m[1] ?? m[2]).matchAll(/'(\w+)'/g)) seen.add(name[1]);
    }
    if (/\benv\[|\}\s*=\s*process\.env/.test(src) && !READS_BY_CONSTANT.includes(rel)) {
      throw new Error(`${rel}: reads a variable in a way this scan cannot follow`);
    }
  }
  return [...seen].sort();
}

describe('render.yaml: reading it', () => {
  it('refuses a shape it does not know', () => {
    expect(() => parseBlueprint('databases:\n  - name: x')).toThrow();
    expect(() => parseBlueprint('services:\n  - type: web\n    envVars:\n      - key: A\n        generateValue: true')).toThrow();
    expect(() => parseBlueprint('services:\n  - type: web\n    disk: big')).toThrow();
  });
});

describe('render.yaml: both services', () => {
  it('are the two running services, matched by name', () => {
    expect(blueprint.map((s) => s.fields.name)).toEqual(['city-monitor-api', 'city-monitor-web']);
  });

  it.each(blueprint.map((s) => [s.fields.name, s] as const))('%s: every variable has one value or sync: false, once', (_, service) => {
    for (const v of service.envVars) {
      expect(Object.keys(v), v.key).toHaveLength(2);
      if ('sync' in v) expect(v.sync, v.key).toBe('false');
      else expect(v.value, v.key).toBeTruthy();
    }
    expect(new Set(names(service)).size).toBe(names(service).length);
  });

  it('hold no database and no address with a password', () => {
    const code = blueprintText.replace(/^\s*#.*$/gm, '');
    expect(code).not.toMatch(/databases:|fromDatabase|generateValue/);
    expect(code).not.toMatch(/:\/\/[^\s/:]+:[^\s/@]+@/);
  });

  it('run the exact Node version .nvmrc names', () => {
    expect(readFileSync(join(WEB_SRC, '..', '..', '..', '.nvmrc'), 'utf8').trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('render.yaml: the API service', () => {
  it('names every variable the server reads, or leaves it out with a reason', () => {
    const read = variablesTheServerReads();
    expect(read).toContain('DATABASE_URL');
    expect(read.filter((n) => !names(api).includes(n) && !(n in NOT_IN_BLUEPRINT))).toEqual([]);
  });

  it('names nothing the server does not read, and nothing that is left out', () => {
    const read = variablesTheServerReads();
    expect(names(api).filter((n) => !read.includes(n)).sort()).toEqual(SET_BUT_UNREAD);
    expect(names(api).filter((n) => n in NOT_IN_BLUEPRINT || n.startsWith('VITE_'))).toEqual([]);
    expect(Object.keys(NOT_IN_BLUEPRINT).filter((n) => !read.includes(n))).toEqual([]);
  });

  it('keeps every secret in the dashboard', () => {
    const secret = api.envVars.filter((v) => /PASSWORD|SECRET|KEY|TOKEN|USER|TOPIC|CLIENT_ID|EMAIL|DATABASE_URL/.test(v.key));
    for (const v of secret) expect(v.sync, v.key).toBe('false');
  });

  it('stays in Frankfurt, on main, behind its health check', () => {
    expect(api.fields).toMatchObject({
      type: 'web', runtime: 'node', region: 'frankfurt', branch: 'main', healthCheckPath: '/api/health',
    });
    expect(api.fields.buildCommand).toBeTruthy();
    expect(api.fields.startCommand).toBeTruthy();
  });
});

describe('render.yaml: the static site', () => {
  it('is a static site with a publish path and no server fields', () => {
    expect(web.fields).toMatchObject({ type: 'web', runtime: 'static', branch: 'main' });
    expect(web.fields.staticPublishPath).toBeTruthy();
    for (const field of ['region', 'startCommand', 'healthCheckPath']) expect(web.fields).not.toHaveProperty(field);
  });

  it('names every build variable the web app reads, each with a public value', () => {
    const files = [...sourceFiles(WEB_SRC), join(WEB_SRC, '..', 'vite.config.ts')];
    const read = new Set(files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\.(VITE_[A-Z0-9_]+)/g)].map((m) => m[1])));
    expect(names(web).sort()).toEqual([...read].sort());
    for (const v of web.envVars) expect(v.value, v.key).toBeTruthy();
  });

  it('sets no header twice on overlapping paths, where Render applies either value', () => {
    const prefix = (path: string) => path.replace(/\*.*$/, '');
    web.headers.forEach((a, i) => web.headers.slice(i + 1).forEach((b) => {
      if (a.name.toLowerCase() !== b.name.toLowerCase()) return;
      const [pa, pb] = [prefix(a.path), prefix(b.path)];
      expect(pa.startsWith(pb) || pb.startsWith(pa), `${a.name} on ${a.path} and ${b.path}`).toBe(false);
    }));
  });

  it('answers unknown paths with the app, after every other route', () => {
    expect(web.routes[web.routes.length - 1]).toEqual({ type: 'rewrite', source: '/*', destination: '/index.html' });
    for (const r of web.routes.slice(0, -1)) expect(r.destination).toMatch(/^https:\/\//);
  });
});

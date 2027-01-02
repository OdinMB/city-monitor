/**
 * Reads render.yaml for the tests that hold it to the code: blueprint.test.ts
 * and the privacy page's. It understands the shape that file has and nothing
 * more: a list of services, each with plain fields and the lists below. Any
 * other line throws, so a shape the tests cannot check fails instead of being
 * skipped.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Entry = Record<string, string>;

export interface Service {
  /** The plain `key: value` fields. */
  fields: Entry;
  domains: string[];
  envVars: Entry[];
  headers: Entry[];
  routes: Entry[];
}

type ListName = Exclude<keyof Service, 'fields'>;

const FIELDS = new Set([
  'type', 'name', 'runtime', 'plan', 'region', 'branch', 'autoDeployTrigger',
  'buildCommand', 'startCommand', 'healthCheckPath', 'staticPublishPath',
]);
const ENTRY_KEYS: Record<string, readonly string[]> = {
  envVars: ['key', 'value', 'sync'],
  headers: ['path', 'name', 'value'],
  routes: ['type', 'source', 'destination'],
};

export const blueprintText = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'render.yaml'),
  'utf8',
);

/** A scalar as YAML reads it: without surrounding double quotes. */
function scalar(raw: string): string {
  const quoted = raw.match(/^"([^"\\]*)"$/);
  if (quoted) return quoted[1];
  if (/^["'[{&*!|>%@`]/.test(raw) || / #|: /.test(raw)) throw new Error(`render.yaml: cannot read the value ${raw}`);
  return raw;
}

function put(target: Entry, key: string, raw: string): void {
  if (key in target) throw new Error(`render.yaml: ${key} is set twice`);
  target[key] = scalar(raw);
}

export function parseBlueprint(text: string): Service[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
  if (lines.shift() !== 'services:') throw new Error('render.yaml: expected nothing but `services:` at the top level');

  const services: Service[] = [];
  let list: ListName | null = null;
  for (const line of lines) {
    const fail = () => new Error(`render.yaml: cannot read the line ${line}`);
    const service = services[services.length - 1];
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^ {2}- (\w+): (.+)$/))) {
      if (!FIELDS.has(m[1])) throw fail();
      services.push({ fields: {}, domains: [], envVars: [], headers: [], routes: [] });
      put(services[services.length - 1].fields, m[1], m[2]);
      list = null;
    } else if (!service) {
      throw fail();
    } else if ((m = line.match(/^ {4}(\w+):(?: (.+))?$/))) {
      list = null;
      if (m[2] !== undefined && FIELDS.has(m[1])) {
        put(service.fields, m[1], m[2]);
      } else if (m[2] === undefined && (m[1] === 'domains' || m[1] in ENTRY_KEYS)) {
        const name = m[1] as ListName;
        if (service[name].length > 0) throw new Error(`render.yaml: ${name} is listed twice`);
        list = name;
      } else {
        throw fail();
      }
    } else if (list === 'domains' && (m = line.match(/^ {6}- (\S+)$/))) {
      service.domains.push(scalar(m[1]));
    } else if (list && list !== 'domains' && (m = line.match(/^ {6}(- | {2})(\w+): (.+)$/))) {
      if (!ENTRY_KEYS[list].includes(m[2])) throw fail();
      const entries = service[list];
      if (m[1] === '- ') entries.push({});
      if (entries.length === 0) throw fail();
      put(entries[entries.length - 1], m[2], m[3]);
    } else {
      throw fail();
    }
  }
  return services;
}

export const blueprint = parseBlueprint(blueprintText);

export function blueprintService(name: string): Service {
  const found = blueprint.filter((s) => s.fields.name === name);
  if (found.length !== 1) throw new Error(`render.yaml: ${found.length} services are named ${name}`);
  return found[0];
}

/** The Content-Security-Policy the blueprint sets on every path of the site, by directive. */
export function contentSecurityPolicy(): Record<string, string[]> {
  const rules = blueprintService('city-monitor-web').headers.filter((h) => h.name.toLowerCase() === 'content-security-policy');
  if (rules.length !== 1 || rules[0].path !== '/*') throw new Error('render.yaml: expected one Content-Security-Policy, on /*');
  return Object.fromEntries(
    rules[0].value.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const [name, ...sources] = d.split(/\s+/);
      return [name, sources];
    }),
  );
}

/** Whether a directive lets the browser load `url` from another host, as the browser matches host sources. */
export function policyAllows(directive: string, url: string): boolean {
  const policy = contentSecurityPolicy();
  const { protocol, host } = new URL(url);
  return (policy[directive] ?? policy['default-src'] ?? []).some((source) => {
    const m = source.match(/^(https:)\/\/(\*\.)?([a-z0-9.-]+)$/);
    if (!m || m[1] !== protocol) return false;
    return m[2] ? host.endsWith(`.${m[3]}`) : host === m[3];
  });
}

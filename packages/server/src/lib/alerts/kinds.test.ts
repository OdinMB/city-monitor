/**
 * Every catalogued kind is still raised somewhere: a kind whose last caller
 * went would sit on the admin page as a switch that does nothing.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALERT_KIND_IDS, ALERT_KINDS, kindDefault } from './kinds.js';

const SRC = join(import.meta.dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'fixtures' || name.endsWith('-fixtures') ? [] : sourceFiles(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({ path: relative(SRC, path), text: readFileSync(path, 'utf8') }));
const builders = files.find((f) => f.path === join('lib', 'alerts', 'alerts.ts'))!;

describe('the alert kind catalog', () => {
  it('has a builder for every kind, and every builder is called outside the builders', () => {
    // Each exported function's text runs to the next one
    const functions = builders.text.split(/(?=^export function )/m).map((chunk) => ({ name: /^export function (\w+)/.exec(chunk)?.[1], chunk }));
    for (const kind of ALERT_KIND_IDS) {
      const builder = functions.find((f) => f.name && f.chunk.includes(`kind: '${kind}'`))?.name;
      expect(builder, `no builder raises '${kind}'`).toBeDefined();
      const callers = files.filter((f) => f.path !== builders.path && new RegExp(`\\b${builder}\\(`).test(f.text));
      expect(callers.map((f) => f.path), `${builder} ('${kind}') has no caller left`).not.toEqual([]);
    }
  });

  it('defaults critical on at 5, warning on at 3, info off at 2', () => {
    for (const kind of ALERT_KIND_IDS) {
      const expected = { critical: { enabled: true, priority: 5 }, warning: { enabled: true, priority: 3 }, info: { enabled: false, priority: 2 } }[ALERT_KINDS[kind].severity];
      expect(kindDefault(kind)).toEqual(expected);
    }
  });
});

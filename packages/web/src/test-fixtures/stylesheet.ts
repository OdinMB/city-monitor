import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';

/**
 * globals.css compiled with Tailwind, for tests that check what a class paints.
 * jsdom applies no stylesheet, so these follow a class's declaration through
 * its var() chain to the value it ends at, in the light theme or under `.dark`.
 */

export const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

/** The CSS globals.css compiles to with the given class names in use. */
export async function buildCss(candidates: string[]): Promise<string> {
  const css = readFileSync(join(SRC_DIR, 'globals.css'), 'utf8');
  const compiler = await compile(css, {
    base: SRC_DIR,
    loadStylesheet: async (id, base) => {
      const path = require.resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id, { paths: [base] });
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
    },
  });
  return compiler.build(candidates);
}

export interface Rule {
  selector: string;
  decls: Map<string, string>;
  parent?: Rule;
}

/** Every rule in the CSS, nested ones included, with its declarations in order. */
export function parseRules(css: string): Rule[] {
  const rules: Rule[] = [];
  const open: Rule[] = [];
  let buf = '';
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      const rule: Rule = { selector: buf.trim(), decls: new Map<string, string>(), parent: open[open.length - 1] };
      rules.push(rule);
      open.push(rule);
      buf = '';
    } else if (ch === ';' || ch === '}') {
      const decl = buf.trim();
      const colon = decl.indexOf(':');
      if (open.length > 0 && colon > 0) open[open.length - 1].decls.set(decl.slice(0, colon).trim(), decl.slice(colon + 1).trim());
      buf = '';
      if (ch === '}') open.pop();
    } else {
      buf += ch;
    }
  }
  return rules;
}

/**
 * The custom properties set on <html>: the theme's and the root rules', plus
 * `.dark`'s in dark mode, plus a city's (`[data-city='berlin']` and its dark
 * rule) when `city` is given. A block nested in one of them (the @supports
 * branch Tailwind writes after a color-mix() fallback) applies as part of it,
 * since every browser the app supports takes that branch.
 */
export function rootVars(rules: Rule[], dark: boolean, city?: string): Map<string, string> {
  const own = (selector: string) =>
    selector === ':root, :host' || selector === ':root' || (dark && selector === '.dark')
    || (city !== undefined && (selector === `[data-city='${city}']` || (dark && selector.startsWith(`.dark[data-city='${city}']`))));
  const vars = new Map<string, string>();
  for (const rule of rules) {
    let target: Rule | undefined = rule;
    while (target?.selector.startsWith('@supports') && target.parent) target = target.parent;
    if (!own(target!.selector)) continue;
    for (const [name, value] of rule.decls) if (name.startsWith('--')) vars.set(name, value);
  }
  return vars;
}

/** Substitutes every var() until a plain value is left; an unset variable fails the test. */
export function resolve(value: string, vars: Map<string, string>): string {
  let out = value;
  for (let depth = 0; out.includes('var('); depth++) {
    expect(depth, `var() chain too deep in ${value}`).toBeLessThan(10);
    out = out.replace(/var\((--[\w-]+)\)/g, (_m, name: string) => {
      const next = vars.get(name);
      expect(next, `${name} is not set`).toBeDefined();
      return next!;
    });
  }
  return out.replace(/\s+/g, ' ');
}

function isInside(rule: Rule, ancestors: Rule[]): boolean {
  for (let r: Rule | undefined = rule; r; r = r.parent) if (ancestors.includes(r)) return true;
  return false;
}

/**
 * The value `cls` paints `property` with, in the light or dark theme. The last
 * declaration wins, so for an alpha tint it is the color-mix() a browser
 * applies, not the fallback Tailwind writes before it.
 */
export function paint(rules: Rule[], cls: string, property: string, dark: boolean): string {
  const selector = '.' + cls.replace(/[/:]/g, '\\$&');
  const own = rules.filter((r) => r.selector === selector);
  expect(own.length, `${cls} was not generated`).toBeGreaterThan(0);
  let value: string | undefined;
  for (const rule of rules) if (isInside(rule, own) && rule.decls.has(property)) value = rule.decls.get(property);
  expect(value, `${cls} sets no ${property}`).toBeDefined();
  return resolve(value!, rootVars(rules, dark));
}

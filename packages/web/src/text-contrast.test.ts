import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SRC_DIR, buildCss, paint, parseRules, resolve, rootVars, type Rule } from './test-fixtures/stylesheet.js';
import { AA_TEXT, contrast, flatten, parsePaint, type Paint } from './test-fixtures/contrast.js';
import { getAqiLevel } from './lib/aqi.js';
import { getUvLevel } from './lib/uv-levels.js';

/**
 * Coloured text stays legible: every text role, badge, tag and banner, and the
 * text colour each level of a level scale returns, reaches 4.5:1 (WCAG 1.4.3)
 * in the light and the dark theme, on the page and on a tile, in every city's
 * tint. Colours come from globals.css compiled with Tailwind.
 */

// Text roles (text-<role>): coloured text straight on a tile or the page.
const TEXT_ROLES = [
  'link', 'positive', 'negative', 'warning', 'muted', 'success', 'caution', 'danger', 'info',
  'level-low', 'level-moderate', 'level-high',
  'scale-green', 'scale-yellow', 'scale-orange', 'scale-red', 'scale-purple', 'scale-maroon',
];
// Theme colours that are not text roles: surfaces, borders and fills (a dot's
// colour, at 3:1 for graphics, not text).
const NOT_TEXT = /^(surface-\d|border|border-subtle|signal-.+|severity-.+)$/;

// badge-, tag- and alert- utilities: text on their own background.
const PAIRS = [
  'badge-neutral', 'badge-good', 'badge-good-strong', 'badge-fair', 'badge-moderate', 'badge-moderate-strong',
  'badge-severe', 'badge-caution', 'badge-info',
  'tag-news-local', 'tag-news-transit', 'tag-news-politics', 'tag-news-culture', 'tag-news-crime',
  'tag-news-weather', 'tag-news-economy', 'tag-news-sports', 'tag-event-free', 'tag-council-bvv',
  'tag-council-parliament', 'tag-line-u', 'tag-line-s', 'tag-line-tram', 'tag-line-other',
  'alert-extreme', 'alert-severe', 'alert-moderate', 'alert-minor',
];

// A state badge's text on a signal fill (WaterLevelStrip, BathingStrip): one
// value in both themes.
const SIGNAL_BADGE_TEXT = 'text-gray-900';
const SIGNAL_BADGE_FILLS = ['signal-good', 'signal-caution', 'signal-bad', 'signal-info'];

// One value in each band of every level scale whose level is shown as text.
const UV_INDICES = [1, 4, 6, 9, 11];
const EU_AQI_VALUES = [10, 30, 50, 70, 90, 120];

const CITIES = [undefined, 'berlin', 'hamburg', 'koeln', 'muenchen'];
const THEMES = [false, true];

const CSS = readFileSync(join(SRC_DIR, 'globals.css'), 'utf8');
const themeName = (dark: boolean) => (dark ? 'dark' : 'light');

/** The page and tile backgrounds in a theme, for the default look and each city. */
function surfaces(rules: Rule[], dark: boolean): Array<{ name: string; paint: Paint }> {
  return CITIES.flatMap((city) => ['--surface-0', '--surface-1'].map((v) => ({
    name: `${themeName(dark)} ${city ?? 'default'} ${v.slice(2)}`,
    paint: parsePaint(resolve(`var(${v})`, rootVars(rules, dark, city))),
  })));
}

/** The light and the dark class in a list like `bg-green-100 dark:bg-green-900/30`. */
function themeClass(classes: string, dark: boolean): string {
  const list = classes.split(/\s+/);
  const found = dark ? list.find((c) => c.startsWith('dark:')) : list.find((c) => !c.includes(':'));
  expect(found, `${classes} has no ${themeName(dark)} class`).toBeDefined();
  return found!;
}

describe('text contrast', () => {
  let rules: Rule[];

  beforeAll(async () => {
    rules = parseRules(await buildCss([
      ...TEXT_ROLES.map((r) => `text-${r}`),
      ...PAIRS,
      ...EU_AQI_VALUES.flatMap((v) => getAqiLevel(v).bg.split(/\s+/)),
      SIGNAL_BADGE_TEXT,
      ...SIGNAL_BADGE_FILLS.map((f) => `bg-${f}`),
    ]));
  });

  it('every theme colour is either a text role checked here or a surface, border or fill', () => {
    const tokens = [...CSS.matchAll(/^\s*--color-([\w-]+):/gm)].map((m) => m[1]!);
    expect(tokens.filter((t) => !NOT_TEXT.test(t)).sort()).toEqual([...TEXT_ROLES].sort());
  });

  it.each(TEXT_ROLES)('text-%s reaches 4.5:1 on every surface in both themes', (role) => {
    for (const dark of THEMES) {
      const text = parsePaint(paint(rules, `text-${role}`, 'color', dark));
      for (const s of surfaces(rules, dark)) {
        expect(contrast(text, s.paint), `text-${role} on ${s.name}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it.each(PAIRS)('%s text reaches 4.5:1 on its background in both themes', (cls) => {
    for (const dark of THEMES) {
      const bg = parsePaint(paint(rules, cls, 'background-color', dark));
      const text = parsePaint(paint(rules, cls, 'color', dark));
      for (const s of surfaces(rules, dark)) {
        expect(contrast(text, flatten([s.paint, bg])), `${cls} over ${s.name}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it.each(SIGNAL_BADGE_FILLS)('a state badge on bg-%s reaches 4.5:1 in both themes', (fill) => {
    for (const dark of THEMES) {
      const text = parsePaint(paint(rules, SIGNAL_BADGE_TEXT, 'color', dark));
      const bg = parsePaint(paint(rules, `bg-${fill}`, 'background-color', dark));
      expect(contrast(text, bg), `${SIGNAL_BADGE_TEXT} on bg-${fill}`).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it.each(UV_INDICES)('the UV level of index %i names a text role', (index) => {
    expect(getUvLevel(index).text).toMatch(new RegExp(`^text-(${TEXT_ROLES.join('|')})$`));
  });

  it.each(EU_AQI_VALUES)('the European AQI band of %i names a text role legible on its own tint', (aqi) => {
    const level = getAqiLevel(aqi);
    expect(level.text).toMatch(new RegExp(`^text-(${TEXT_ROLES.join('|')})$`));
    for (const dark of THEMES) {
      const text = parsePaint(paint(rules, level.text, 'color', dark));
      const tint = parsePaint(paint(rules, themeClass(level.bg, dark), 'background-color', dark));
      for (const s of surfaces(rules, dark)) {
        expect(contrast(text, flatten([s.paint, tint])), `${level.label} on its tint over ${s.name}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });
});

import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SRC_DIR, buildCss, paint, parseRules, type Rule } from './test-fixtures/stylesheet.js';

/**
 * Colour roles (globals.css): a tile says `text-link`, `bg-signal-good` or
 * `badge-good`, and each role's light and dark colour is set once. jsdom
 * applies no stylesheet, so this compiles globals.css with Tailwind, follows
 * each role's var() chain to the value it ends at, in the light theme and under
 * `.dark`, and compares it with the palette colour it is meant to be.
 * text-contrast.test.ts checks that each text colour is legible.
 */

// A colour as tiles wrote it before the role: a palette colour as in a class
// name ('green-600'; 'green-900/30' for Tailwind's alpha tint), or the literal
// a tile set inline ('#22c55e').
type Colour = string;

// Text and fill roles and the colour each stands for: [light, dark].
// text-<role> paints it as text and bg-<role> as a background. Changing a
// role's colour is a change here and in globals.css, nowhere else.
const ROLES: Record<string, [Colour, Colour]> = {
  link: ['blue-600', 'blue-400'],
  positive: ['green-700', 'green-400'],
  negative: ['red-600', 'red-400'],
  warning: ['amber-700', 'amber-400'],
  muted: ['gray-500', 'gray-400'],
  success: ['green-700', 'green-400'],
  caution: ['amber-700', 'amber-400'],
  danger: ['red-600', 'red-400'],
  info: ['blue-700', 'blue-400'],
  'level-low': ['green-700', 'green-400'],
  'level-moderate': ['amber-700', 'amber-400'],
  'level-high': ['red-600', 'red-400'],
  'scale-green': ['green-800', 'green-400'],
  'scale-yellow': ['yellow-700', 'yellow-400'],
  'scale-orange': ['orange-700', 'orange-400'],
  'scale-red': ['red-700', 'red-400'],
  'scale-purple': ['purple-600', 'purple-400'],
  'scale-maroon': ['red-800', 'red-300'],
  'signal-good': ['#22c55e', '#22c55e'],
  'signal-caution': ['#f59e0b', '#f59e0b'],
  'signal-bad': ['#ef4444', '#ef4444'],
  'signal-info': ['#60a5fa', '#60a5fa'],
  'signal-unknown': ['#9ca3af', '#9ca3af'],
  'severity-high': ['red-500', 'red-500'],
  'severity-medium': ['amber-500', 'amber-500'],
  'severity-low': ['gray-400', 'gray-400'],
};

// Badge and tag roles (badge-<role>, tag-<role>) and the colours they stand
// for: [background, text] in light and in dark.
const PAIRS: Record<string, { light: [Colour, Colour]; dark: [Colour, Colour] }> = {
  'badge-neutral': { light: ['gray-100', 'gray-600'], dark: ['gray-800', 'gray-400'] },
  'badge-good': { light: ['green-50', 'green-700'], dark: ['green-900/30', 'green-400'] },
  'badge-good-strong': { light: ['green-100', 'green-800'], dark: ['green-900/40', 'green-400'] },
  'badge-fair': { light: ['yellow-50', 'yellow-700'], dark: ['yellow-900/30', 'yellow-400'] },
  'badge-moderate': { light: ['orange-50', 'orange-700'], dark: ['orange-900/30', 'orange-400'] },
  'badge-moderate-strong': { light: ['orange-100', 'orange-700'], dark: ['orange-900/40', 'orange-400'] },
  'badge-severe': { light: ['red-100', 'red-700'], dark: ['red-900/40', 'red-400'] },
  'badge-caution': { light: ['amber-50', 'amber-700'], dark: ['amber-900/30', 'amber-400'] },
  'badge-info': { light: ['blue-50', 'blue-600'], dark: ['blue-900/30', 'blue-400'] },
  'tag-news-local': { light: ['gray-100', 'gray-700'], dark: ['gray-800', 'gray-300'] },
  'tag-news-transit': { light: ['blue-100', 'blue-700'], dark: ['blue-900', 'blue-300'] },
  'tag-news-politics': { light: ['purple-100', 'purple-700'], dark: ['purple-900', 'purple-300'] },
  'tag-news-culture': { light: ['amber-100', 'amber-700'], dark: ['amber-900', 'amber-300'] },
  'tag-news-crime': { light: ['red-100', 'red-700'], dark: ['red-900', 'red-300'] },
  'tag-news-weather': { light: ['cyan-100', 'cyan-700'], dark: ['cyan-900', 'cyan-300'] },
  'tag-news-economy': { light: ['green-100', 'green-800'], dark: ['green-900', 'green-300'] },
  'tag-news-sports': { light: ['orange-100', 'orange-700'], dark: ['orange-900', 'orange-300'] },
  'tag-event-free': { light: ['green-100', 'green-800'], dark: ['green-900', 'green-300'] },
  'tag-council-bvv': { light: ['blue-50', 'blue-600'], dark: ['blue-900/30', 'blue-400'] },
  'tag-council-parliament': { light: ['purple-50', 'purple-600'], dark: ['purple-900/30', 'purple-400'] },
  // Line badges have no dark variant. White or gray-900 12px bold text at
  // 4.5:1 (WCAG 1.4.3): U 5.3:1, S 4.9:1 (green-600 was 3.2:1), tram 4.8:1,
  // other 6.1:1 (white was 2.9:1).
  'tag-line-u': { light: ['blue-600', 'white'], dark: ['blue-600', 'white'] },
  'tag-line-s': { light: ['green-700', 'white'], dark: ['green-700', 'white'] },
  'tag-line-tram': { light: ['red-600', 'white'], dark: ['red-600', 'white'] },
  'tag-line-other': { light: ['yellow-600', 'gray-900'], dark: ['yellow-600', 'gray-900'] },
  // Warning banners: the text stays the same in dark; each pair at 4.5:1.
  'alert-extreme': { light: ['red-700', 'white'], dark: ['red-800', 'white'] },
  'alert-severe': { light: ['red-600', 'white'], dark: ['red-700', 'white'] },
  'alert-moderate': { light: ['amber-500', 'amber-950'], dark: ['amber-600', 'amber-950'] },
  'alert-minor': { light: ['yellow-400', 'yellow-900'], dark: ['yellow-500', 'yellow-900'] },
};

const PROPERTY = { text: 'color', bg: 'background-color' } as const;

/** What a palette class (or an inline literal) painted before the role: `text-green-600`, `bg-green-900/30`. */
function before(rules: Rule[], kind: keyof typeof PROPERTY, colour: Colour, dark: boolean): string {
  return colour.startsWith('#') ? colour : paint(rules, `${kind}-${colour}`, PROPERTY[kind], dark);
}

const COLOUR_VALUE = /^(oklch\(|#[0-9a-f]{3,8}$|color-mix\(in oklab, oklch\()/;

describe('colour roles', () => {
  let roleRules: Rule[];
  let paletteRules: Rule[];

  beforeAll(async () => {
    roleRules = parseRules(await buildCss([
      ...Object.keys(ROLES).flatMap((role) => [`text-${role}`, `bg-${role}`]),
      ...Object.keys(PAIRS),
    ]));
    const colours = [
      ...Object.values(ROLES).flatMap((pair) => pair.map((c) => ['text', c] as const)),
      ...Object.values(ROLES).flatMap((pair) => pair.map((c) => ['bg', c] as const)),
      ...Object.values(PAIRS).flatMap(({ light, dark }) => [light, dark].flatMap(([bg, text]) => [['bg', bg], ['text', text]] as const)),
    ];
    paletteRules = parseRules(await buildCss(colours.filter(([, c]) => !c.startsWith('#')).map(([kind, c]) => `${kind}-${c}`)));
  });

  it.each(Object.entries(ROLES))('text-%s and its bg- keep their colours in light and dark', (role, [light, dark]) => {
    for (const kind of ['text', 'bg'] as const) {
      const lightColour = paint(roleRules, `${kind}-${role}`, PROPERTY[kind], false);
      const darkColour = paint(roleRules, `${kind}-${role}`, PROPERTY[kind], true);
      expect(lightColour).toBe(before(paletteRules, kind, light, false));
      expect(darkColour).toBe(before(paletteRules, kind, dark, true));
      expect(lightColour).toMatch(COLOUR_VALUE);
      expect(darkColour).toMatch(COLOUR_VALUE);
    }
  });

  it.each(Object.entries(PAIRS))('%s keeps its background and text colours in light and dark', (role, colours) => {
    for (const dark of [false, true]) {
      const [bg, text] = dark ? colours.dark : colours.light;
      const roleBg = paint(roleRules, role, 'background-color', dark);
      const roleText = paint(roleRules, role, 'color', dark);
      expect(roleBg).toBe(before(paletteRules, 'bg', bg, dark));
      expect(roleText).toBe(before(paletteRules, 'text', text, dark));
      expect(roleBg).toMatch(COLOUR_VALUE);
      expect(roleText).toMatch(COLOUR_VALUE);
    }
  });
});

/** Every non-test .ts/.tsx file under src. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('links use the link role', () => {
  it('no class list with hover:underline picks a palette text colour', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC_DIR)) {
      const src = readFileSync(file, 'utf8');
      for (const [classes] of src.matchAll(/["'`][^"'`\n]*\bhover:underline\b[^"'`\n]*["'`]/g)) {
        if (/(^|[\s"'`:])text-[a-z]+-\d{2,3}\b/.test(classes)) offenders.push(`${file.slice(SRC_DIR.length + 1)}: ${classes}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('muted text uses the muted role', () => {
  it('no class list spells out the muted pair text-gray-500 dark:text-gray-400', () => {
    const offenders = sourceFiles(SRC_DIR)
      .filter((file) => /\btext-gray-500 dark:text-gray-400\b/.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(SRC_DIR.length + 1));
    expect(offenders).toEqual([]);
  });
});

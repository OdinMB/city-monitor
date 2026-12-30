/**
 * WCAG 2 contrast for the colour values the compiled stylesheet ends at:
 * `oklch(L% C H)` (Tailwind's palette), `#rgb`/`#rrggbb` literals, and the
 * `color-mix(in oklab, <colour> N%, transparent)` Tailwind writes for an alpha
 * tint such as `bg-green-900/30`. Test-only; the app computes no contrast.
 */

/** Gamma-encoded sRGB channels in 0..1, and the alpha the colour is painted with. */
export interface Paint {
  rgb: [number, number, number];
  alpha: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

/** OKLCH to gamma-encoded sRGB, clipped to the sRGB gamut as a browser on an sRGB screen shows it. */
function oklchToRgb(l: number, c: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_;
  const g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_;
  const bl = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_;
  return [encode(clamp01(r)), encode(clamp01(g)), encode(clamp01(bl))];
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((ch) => ch + ch).join('') : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
}

/** A resolved colour value from the stylesheet (or a hex literal). Throws on anything else. */
export function parsePaint(value: string): Paint {
  const v = value.trim();
  const mix = /^color-mix\(in oklab, (.+) (\d+(?:\.\d+)?)%, transparent\)$/.exec(v);
  if (mix) {
    const inner = parsePaint(mix[1]!);
    return { rgb: inner.rgb, alpha: inner.alpha * (Number(mix[2]) / 100) };
  }
  const oklch = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/.exec(v);
  if (oklch) return { rgb: oklchToRgb(Number(oklch[1]) / 100, Number(oklch[2]), Number(oklch[3])), alpha: 1 };
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return { rgb: hexToRgb(v), alpha: 1 };
  throw new Error(`not a colour this helper reads: ${value}`);
}

/** `top` painted over an opaque `bottom` (alpha blending in gamma-encoded sRGB, as browsers do). */
export function over(top: Paint, bottom: Paint): Paint {
  return {
    rgb: top.rgb.map((t, i) => t * top.alpha + bottom.rgb[i]! * (1 - top.alpha)) as [number, number, number],
    alpha: 1,
  };
}

/** Lays a stack of colours from the bottom (opaque) up, e.g. [surface, tint, text]. */
export function flatten(stack: Paint[]): Paint {
  return stack.slice(1).reduce((below, top) => over(top, below), stack[0]!);
}

function luminance({ rgb }: Paint): number {
  const [r, g, b] = rgb.map(decode) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two opaque colours. */
export function contrast(a: Paint, b: Paint): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG 1.4.3 minimum for normal-size text. */
export const AA_TEXT = 4.5;

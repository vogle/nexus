// Colors for the ui pack's design-check: parse a CSS color and compute the WCAG 2.x contrast ratio.
//
// Supported forms: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla() and oklch(), with comma or space
// separators and an optional `/ alpha`. Named colors, color-mix(), var() and currentColor are not parsed (the caller
// reports them as "does not parse"). Needs only Node.

export type Rgb = { r: number; g: number; b: number; a: number };

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

function channel(text: string): number | null {
  const match = /^(-?\d*\.?\d+)(%?)$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  return clamp(match[2] === '%' ? (value / 100) * 255 : value, 0, 255);
}

function fraction(text: string): number | null {
  const match = /^(-?\d*\.?\d+)(%?)$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  return clamp(match[2] === '%' ? value / 100 : value, 0, 1);
}

function parseHex(body: string): Rgb | null {
  if (!/^[0-9a-fA-F]+$/.test(body) || ![3, 4, 6, 8].includes(body.length)) return null;
  const full = body.length <= 4 ? [...body].map((c) => c + c).join('') : body;
  const pair = (at: number): number => Number.parseInt(full.slice(at, at + 2), 16);
  return { r: pair(0), g: pair(2), b: pair(4), a: full.length === 8 ? pair(6) / 255 : 1 };
}

/** A saturation or lightness: `50%`, or a bare `50` (CSS Color 4 reads it as a percentage); 0 to 1. */
function percentage(text: string): number | null {
  const match = /^(-?\d*\.?\d+)(%?)$/.exec(text);
  return match ? clamp(Number(match[1]) / 100, 0, 1) : null;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const k = (n: number): number => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function gamma(linear: number): number {
  const value = clamp(linear, 0, 1);
  return (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055) * 255;
}

function oklchToRgb(l: number, c: number, hue: number): [number, number, number] {
  const h = (hue * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gamma(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    gamma(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    gamma(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ];
}

function angle(text: string): number | null {
  const match = /^(-?\d*\.?\d+)(deg|turn|rad)?$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  if (match[2] === 'turn') return value * 360;
  if (match[2] === 'rad') return (value * 180) / Math.PI;
  return value;
}

/** Parses a CSS color to 0-255 channels and an alpha of 0-1, or null when the form is not supported. */
export function parseColor(input: string): Rgb | null {
  const text = input.trim();
  if (text.startsWith('#')) return parseHex(text.slice(1));
  const call = /^(rgba?|hsla?|oklch)\(\s*([^()]*?)\s*\)$/i.exec(text);
  if (!call) return null;
  const fn = call[1]!.toLowerCase();
  const parts = call[2]!.split(/\s*[,/]\s*|\s+/).filter((part) => part !== '');
  if (parts.length !== 3 && parts.length !== 4) return null;
  const alphaText = parts[3];
  const alpha = alphaText === undefined ? 1 : fraction(alphaText);
  if (alpha === null) return null;
  if (fn === 'rgb' || fn === 'rgba') {
    const [r, g, b] = [channel(parts[0]!), channel(parts[1]!), channel(parts[2]!)];
    return r === null || g === null || b === null ? null : { r, g, b, a: alpha };
  }
  if (fn === 'hsl' || fn === 'hsla') {
    const h = angle(parts[0]!);
    const s = percentage(parts[1]!);
    const l = percentage(parts[2]!);
    if (h === null || s === null || l === null) return null;
    const [r, g, b] = hslToRgb(h, s, l);
    return { r, g, b, a: alpha };
  }
  const lightness = fraction(parts[0]!);
  const chroma = /^-?\d*\.?\d+$/.test(parts[1]!) ? Number(parts[1]) : null;
  const hue = angle(parts[2]!);
  if (lightness === null || chroma === null || hue === null || chroma < 0) return null;
  const [r, g, b] = oklchToRgb(lightness, chroma, hue);
  return { r, g, b, a: alpha };
}

/** WCAG relative luminance of an opaque color. */
export function luminance(color: Rgb): number {
  const lin = (value: number): number => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(color.r) + 0.7152 * lin(color.g) + 0.0722 * lin(color.b);
}

/** WCAG contrast ratio of two opaque colors, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

/** The ratio rounded down to two decimals, so 4.499 never reads as 4.50. */
export function ratioText(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2);
}

export const MIN_TEXT_CONTRAST = 4.5;

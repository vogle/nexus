// Turns a design the user exported from another tool into the tokens and the copy of a sketch, for sketch-import.mts.
//
// Two kinds of input: a DESIGN.md (its YAML front matter holds the tokens) and an HTML page (its CSS holds colors,
// typefaces and radii, its markup the headline, a line of text and a button). Both give the same thing: a set of
// tokens and three lines of copy, and from those this file writes a plain one-column sketch with the tokens in the
// `:root` block. Nothing of the imported markup is carried over: the page is read for values, never copied, so a
// script, an address or a handler in it has nowhere to go; the layout is the part that does not come across, and the
// refine loop shapes it. A value is used only when it is a color, a length or a plain typeface name. Needs only Node.

import { contrastRatio, parseColor, type Rgb } from './design-color.mts';
import { parseYaml, splitFrontMatter, YamlError, type YMap, type YNode } from './design-doc.mts';
import { cssOf, decodeEntities, scanTags, type Tag } from './design-markup.mts';

export class ImportError extends Error {}

export type Copy = { headline: string; sub: string; button: string };
type Family = { name: string; weights: number[] };
export type Tokens = {
  name: string;
  colors: Map<string, string>;
  display: Family | null;
  text: Family | null;
  radii: Map<string, string>;
  spaces: Map<string, string>;
  copy: Copy;
  notes: string[];
};

export type RenderOptions = { fontHosts: readonly string[]; lang: string; brief: Partial<Copy> };

const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace',
  'ui-rounded', 'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset', 'revert', 'arial', 'helvetica', 'times new roman', 'times', 'georgia',
  'courier new', 'courier', 'verdana', 'tahoma', 'trebuchet ms', '-apple-system', 'blinkmacsystemfont', 'segoe ui', 'roboto']);
const SERIF_HINT = /serif(?!.*sans)|georgia|times|garamond|fraunces|newsreader|playfair|lora|merriweather|spectral|cormorant|baskerville|didot|bodoni/i;
const MAX_COLORS = 8;

// ---------------------------------------------------------------------------------------------------------------
// values: only what is plainly a color, a length or a typeface name gets through

const clean = (text: string, max: number): string =>
  decodeEntities(text).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

function safeColor(value: string | null): string | null {
  if (value === null) return null;
  const text = value.trim();
  return /^[#A-Za-z0-9(),.%\s/-]{3,60}$/.test(text) && parseColor(text) !== null ? text : null;
}

function safeLength(value: string | null): string | null {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d{1,3}(?:\.\d{1,3})?(?:px|rem|em)$/.test(text)) return text;
  return /^\d{1,3}$/.test(text) ? `${text}px` : null;
}

function safeFamily(value: string | null): string | null {
  if (value === null) return null;
  const text = value.trim().replace(/^(["'])([\s\S]*)\1$/, '$2').trim();
  return /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/.test(text) ? text : null;
}

function slug(name: string): string | null {
  const text = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return /^[a-z0-9][a-z0-9-]{0,30}$/.test(text) ? text : null;
}

const colorKey = (value: string): string => {
  const rgb = parseColor(value);
  return rgb === null ? value : [rgb.r, rgb.g, rgb.b, rgb.a].map((n) => Math.round(n * 100)).join(',');
};

const px = (length: string): number => (length.endsWith('px') ? parseFloat(length) : parseFloat(length) * 16);

// ---------------------------------------------------------------------------------------------------------------
// a DESIGN.md

const scalarOf = (node: YNode | undefined): string | null => (node !== undefined && typeof node.value === 'string' ? node.value : null);
const mapOf = (node: YNode | undefined): YMap | null => (node !== undefined && node.value instanceof Map ? node.value : null);

export function readDesignMd(text: string): Tokens {
  const lines = text.split(/\r?\n/);
  const split = splitFrontMatter(lines);
  if (split === null) throw new ImportError('the DESIGN.md has no YAML front matter (a --- block with the tokens at the top)');
  let tree: YMap;
  try {
    tree = parseYaml(split.front, 2);
  } catch (error) {
    if (!(error instanceof YamlError)) throw error;
    throw new ImportError(`the front matter of the DESIGN.md cannot be read (line ${error.line}: ${error.message})`);
  }
  const tokens = empty(clean(scalarOf(tree.get('name')) ?? '', 60) || 'Imported design');
  for (const [key, node] of mapOf(tree.get('colors')) ?? []) {
    const name = slug(key);
    const color = safeColor(scalarOf(node));
    if (name === null || color === null) tokens.notes.push(`skipped colors.${clean(key, 30)}: not a plain color`);
    else tokens.colors.set(name, color);
  }
  const families: Array<{ key: string; family: Family }> = [];
  for (const [key, node] of mapOf(tree.get('typography')) ?? []) {
    const group = mapOf(node);
    const name = safeFamily(scalarOf(group?.get('fontFamily')));
    if (group === null || name === null) {
      tokens.notes.push(`skipped typography.${clean(key, 30)}: no plain typeface name`);
      continue;
    }
    const weight = Number(scalarOf(group.get('fontWeight')));
    families.push({ key: key.toLowerCase(), family: { name, weights: weight >= 100 && weight <= 900 ? [weight] : [] } });
  }
  const pick = (test: (key: string) => boolean): Family | null => families.find((entry) => test(entry.key))?.family ?? null;
  tokens.display = pick((key) => /^(?:display|headline|h1|title)/.test(key)) ?? families[0]?.family ?? null;
  tokens.text = pick((key) => /^(?:body|text|paragraph)/.test(key)) ?? families.find((entry) => entry.family.name !== tokens.display?.name)?.family ?? tokens.display;
  for (const [group, target] of [['rounded', tokens.radii], ['spacing', tokens.spaces]] as const) {
    for (const [key, node] of mapOf(tree.get(group)) ?? []) {
      const name = slug(key);
      const length = safeLength(scalarOf(node));
      if (name === null || length === null) tokens.notes.push(`skipped ${group}.${clean(key, 30)}: not a plain length`);
      else target.set(name, length);
    }
  }
  return tokens;
}

// ---------------------------------------------------------------------------------------------------------------
// an HTML page

function textOf(source: string, from: number, closeName: string, tags: readonly Tag[], max: number): string {
  const close = tags.find((tag) => tag.closing && tag.name.toLowerCase() === closeName && tag.start >= from);
  const slice = source.slice(from, Math.min(close === undefined ? from + 600 : close.start, from + 2000));
  return clean(slice.replace(/<[^>]*>/g, ' '), max);
}

const ROLE_ALIASES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['paper', ['paper', 'background', 'surface', 'bg']], ['ink', ['ink', 'foreground', 'on-surface', 'on-background', 'text', 'fg']],
  ['primary', ['primary', 'brand']], ['accent', ['accent', 'secondary', 'tertiary']], ['on-primary', ['on-primary']],
];

export function readHtml(source: string): Tokens {
  const tags = scanTags(source, true);
  const blocks = cssOf(source, '.html', tags);
  const title = /<title[^>]*>([^<]{1,300})/i.exec(source);
  const tokens = empty(title === null ? 'Imported design' : clean(title[1]!.split('|')[0]!, 60) || 'Imported design');

  // colors: the custom properties of the root first, under the names of their roles, then what the rules use
  const named = new Map<string, string>();
  for (const block of blocks) {
    if (!/^(?::root|html|body)$/i.test(block.selector)) continue;
    for (const decl of block.decls) {
      const color = decl.prop.startsWith('--') ? safeColor(decl.value) : null;
      const name = color === null ? null : slug(decl.prop.slice(2).replace(/^color-/, ''));
      if (name !== null && color !== null && !named.has(name)) named.set(name, color);
    }
  }
  for (const [role, aliases] of ROLE_ALIASES) {
    const alias = aliases.find((candidate) => named.has(candidate));
    if (alias !== undefined) tokens.colors.set(role, named.get(alias)!);
  }
  const taken = new Set([...tokens.colors.values()].map(colorKey));
  const counts = new Map<string, { value: string; count: number }>();
  for (const block of blocks) {
    const isPage = /^(?:html|body)$/i.test(block.selector);
    for (const decl of block.decls) {
      if (!/^(?:color|background|background-color|border-color|border|fill|stroke|outline-color)$/.test(decl.prop)) continue;
      for (const literal of decl.value.match(/#[0-9a-fA-F]{3,8}\b|(?:rgb|hsl)a?\([^()]{3,40}\)/g) ?? []) {
        const color = safeColor(literal);
        if (color === null) continue;
        if (isPage && decl.prop.startsWith('background') && !tokens.colors.has('paper')) tokens.colors.set('paper', color);
        else if (isPage && decl.prop === 'color' && !tokens.colors.has('ink')) tokens.colors.set('ink', color);
        else {
          const seen = counts.get(colorKey(color));
          if (seen === undefined) counts.set(colorKey(color), { value: color, count: 1 });
          else seen.count += 1;
        }
      }
    }
  }
  const used = new Set([...tokens.colors.values()].map(colorKey));
  const ranked = [...counts.entries()].filter(([key]) => !used.has(key) && !taken.has(key)).sort((a, b) => b[1].count - a[1].count).map(([, entry]) => entry.value);
  for (const role of ['primary', 'accent']) {
    if (!tokens.colors.has(role) && ranked.length > 0) tokens.colors.set(role, ranked.shift()!);
  }
  for (const [name, color] of named) {
    if (tokens.colors.size >= MAX_COLORS) break;
    if (![...tokens.colors.values()].some((value) => colorKey(value) === colorKey(color)) && !tokens.colors.has(name)) tokens.colors.set(name, color);
  }

  // typefaces: the first name of each font-family list that is not a system or generic family
  const faces = new Map<string, { count: number; heading: boolean; body: boolean; weights: Set<number> }>();
  for (const block of blocks) {
    const weight = block.decls.find((decl) => decl.prop === 'font-weight')?.value.trim();
    for (const decl of block.decls) {
      if (decl.prop !== 'font-family') continue;
      const first = /^\s*(?:"([^"]{1,60})"|'([^']{1,60})'|([A-Za-z0-9][A-Za-z0-9 ._-]{0,59}?))\s*(?:,|$)/.exec(decl.value);
      const name = safeFamily(first === null ? null : (first[1] ?? first[2] ?? first[3] ?? null));
      if (name === null || GENERIC_FAMILIES.has(name.toLowerCase())) continue;
      const face = faces.get(name) ?? { count: 0, heading: false, body: false, weights: new Set<number>() };
      face.count += 1;
      face.heading ||= /(?:^|[\s,>])h[1-3]\b|\.display|\.headline|\.title/i.test(block.selector);
      face.body ||= /^(?:html|body|p|:root)$|(?:^|[\s,])(?:body|p)(?:$|[\s,.:])/i.test(block.selector);
      const number = weight === 'bold' ? 700 : Number(weight);
      if (number >= 100 && number <= 900) face.weights.add(number);
      faces.set(name, face);
    }
  }
  const order = [...faces.entries()].sort((a, b) => b[1].count - a[1].count);
  const toFamily = (entry: [string, { weights: Set<number> }] | undefined): Family | null => (entry === undefined ? null : { name: entry[0], weights: [...entry[1].weights].sort((a, b) => a - b) });
  const displayEntry = order.find(([, face]) => face.heading) ?? order[0];
  const textEntry = order.find(([, face]) => face.body && face !== displayEntry?.[1]) ?? order.find(([, face]) => face !== displayEntry?.[1]) ?? displayEntry;
  tokens.display = toFamily(displayEntry);
  tokens.text = toFamily(textEntry);

  // radii: the two most used lengths, the smaller one first
  const radii = new Map<string, number>();
  for (const block of blocks) {
    for (const decl of block.decls) {
      const length = decl.prop === 'border-radius' ? safeLength(decl.value) : null;
      if (length !== null && px(length) > 0) radii.set(length, (radii.get(length) ?? 0) + 1);
    }
  }
  const top = [...radii.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([length]) => length).sort((a, b) => px(a) - px(b));
  top.forEach((length, index) => tokens.radii.set(index === 0 ? 'sm' : 'md', length));

  // copy: the first h1, the first paragraph after it, the first button or button-like link
  const h1 = tags.find((tag) => !tag.closing && tag.name.toLowerCase() === 'h1');
  const paragraph = tags.find((tag) => !tag.closing && tag.name.toLowerCase() === 'p' && (h1 === undefined || tag.start > h1.start));
  const button = tags.find((tag) => !tag.closing && (tag.name.toLowerCase() === 'button' ||
    (tag.name.toLowerCase() === 'a' && tag.attrs.some((attr) => attr.name.toLowerCase() === 'class' && /(?:^|["'\s-])(?:btn|button|cta)(?:$|["'\s-])/i.test(attr.value)))));
  tokens.copy = {
    headline: h1 === undefined ? '' : textOf(source, h1.end, 'h1', tags, 120),
    sub: paragraph === undefined ? '' : textOf(source, paragraph.end, 'p', tags, 200),
    button: button === undefined ? '' : textOf(source, button.end, button.name.toLowerCase(), tags, 40),
  };
  return tokens;
}

function empty(name: string): Tokens {
  return { name, colors: new Map(), display: null, text: null, radii: new Map(), spaces: new Map(), copy: { headline: '', sub: '', button: '' }, notes: [] };
}

// ---------------------------------------------------------------------------------------------------------------
// the sketch

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const WHITE = '#FFFFFF';
const NEAR_BLACK = '#111111';

const fallbackOf = (name: string): string => (SERIF_HINT.test(name) ? 'Georgia, serif' : 'system-ui, sans-serif');

function contrastOf(a: string, b: string): number {
  const first: Rgb | null = parseColor(a);
  const second: Rgb | null = parseColor(b);
  return first === null || second === null ? 0 : contrastRatio(first, second);
}

/** The tokens with the roles the sketch needs filled in: paper, ink, a primary color, the color on it, the typefaces. */
function complete(tokens: Tokens, file: string): Tokens {
  const colors = new Map(tokens.colors);
  const notes = [...tokens.notes];
  if (colors.size === 0) throw new ImportError(`no color found in ${file}: a sketch needs at least the primary color`);
  if (!colors.has('primary')) {
    const first = [...colors.entries()].find(([name]) => !name.startsWith('on-'));
    if (first === undefined) throw new ImportError(`no color found in ${file} that can be the primary color`);
    colors.set('primary', first[1]);
    notes.push(`no color is named primary: ${first[0]} was taken as the primary color`);
  }
  if (!colors.has('paper')) {
    colors.set('paper', WHITE);
    notes.push(`no page background color found: paper is ${WHITE}`);
  }
  if (!colors.has('ink')) {
    colors.set('ink', NEAR_BLACK);
    notes.push(`no text color found: ink is ${NEAR_BLACK}`);
  }
  const primary = colors.get('primary')!;
  if (!colors.has('on-primary')) {
    const onPrimary = contrastOf(WHITE, primary) >= contrastOf(NEAR_BLACK, primary) ? WHITE : NEAR_BLACK;
    colors.set('on-primary', onPrimary);
    notes.push(`no color for text on the primary color: on-primary is ${onPrimary}`);
  }
  if (contrastOf(colors.get('ink')!, colors.get('paper')!) < 4.5) notes.push('the text color on the page background is below 4.5:1: design-check doc will say so once the tokens are in DESIGN.md');
  if (contrastOf(colors.get('on-primary')!, primary) < 4.5) notes.push('the color on the primary color is below 4.5:1');
  const display = tokens.display ?? tokens.text;
  const text = tokens.text ?? tokens.display;
  if (display === null || text === null) notes.push('no typeface found: the sketch names system fonts');
  const radii = new Map(tokens.radii);
  if (!radii.has('sm')) {
    radii.set('sm', '2px');
    notes.push('no radius found: radius-sm is 2px');
  }
  const spaces = new Map(tokens.spaces);
  if (!spaces.has('md')) spaces.set('md', '16px');
  return { ...tokens, colors, display, text, radii, spaces, notes };
}

function fontLink(display: Family | null, text: Family | null, hosts: readonly string[]): string {
  if (!hosts.includes('fonts.googleapis.com')) return '';
  const wanted = new Map<string, Set<number>>();
  for (const family of [display, text]) {
    if (family === null) continue;
    const weights = wanted.get(family.name) ?? new Set<number>();
    for (const weight of family.weights) weights.add(weight);
    wanted.set(family.name, weights);
  }
  if (wanted.size === 0) return '';
  const query = [...wanted].map(([name, weights]) => `family=${name.replace(/ /g, '+')}${weights.size > 0 ? `:wght@${[...weights].sort((a, b) => a - b).join(';')}` : ''}`).join('&');
  return `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${query}&display=swap">\n`;
}

/** The sketch, as text, and the notes about what had to be filled in. `file` names the input in a message. */
export function renderSketch(read: Tokens, file: string, options: RenderOptions): { html: string; notes: string[] } {
  const tokens = complete(read, file);
  const order = ['paper', 'ink', 'primary', 'on-primary'];
  const names = [...order.filter((name) => tokens.colors.has(name)), ...[...tokens.colors.keys()].filter((name) => !order.includes(name))];
  const colorLines = names.map((name) => `--color-${name}: ${tokens.colors.get(name)};`);
  const fonts = [
    `--font-display: ${tokens.display === null ? 'system-ui, sans-serif' : `"${tokens.display.name}", ${fallbackOf(tokens.display.name)}`};`,
    `--font-text: ${tokens.text === null ? 'system-ui, sans-serif' : `"${tokens.text.name}", ${fallbackOf(tokens.text.name)}`};`,
  ];
  const lengths = [...[...tokens.radii].map(([name, value]) => `--radius-${name}: ${value};`), ...[...tokens.spaces].map(([name, value]) => `--space-${name}: ${value};`)];
  const copy: Copy = {
    headline: options.brief.headline || tokens.copy.headline || tokens.name,
    sub: options.brief.sub || tokens.copy.sub,
    button: options.brief.button || tokens.copy.button,
  };
  const look = `${tokens.display?.name ?? 'system font'} + ${tokens.text?.name ?? 'system font'}, ${tokens.colors.get('primary')} primary, imported tokens in one centered column`;
  const accent = tokens.colors.has('accent') ? ' border-top: 4px solid var(--color-accent);' : '';
  const html = `<!doctype html>
<html lang="${escapeHtml(options.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(tokens.name)}, sketch d (imported)</title>
${fontLink(tokens.display, tokens.text, options.fontHosts)}<style>
  /* look: ${look} */
  :root {
    ${colorLines.join('\n    ')}
    ${fonts.join(' ')}
    ${lengths.join(' ')}
  }
  body { margin: 0; background: var(--color-paper); color: var(--color-ink); font-family: var(--font-text); line-height: 1.6; }
  h1 { font-family: var(--font-display); font-size: 3.25rem; line-height: 1.1; margin: 0 0 1rem; }
  main { max-width: 62ch; margin: 4rem auto; padding: 0 var(--space-md);${accent} }
  a.button { display: inline-block; padding: 12px 20px; background: var(--color-primary); color: var(--color-on-primary); border-radius: var(--radius-sm); text-decoration: none; }
</style>
</head>
<body>
<main id="top">
  <section>
    <h1>${escapeHtml(copy.headline)}</h1>
${copy.sub === '' ? '' : `    <p>${escapeHtml(copy.sub)}</p>\n`}${copy.button === '' ? '' : `    <a class="button" href="#top">${escapeHtml(copy.button)}</a>\n`}  </section>
</main>
</body>
</html>
`;
  return { html, notes: tokens.notes };
}

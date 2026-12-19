// The token rules of the ui pack's design-check `sketch` mode.
//
//   token-block  a sketch declares its tokens in one `:root` block at the start of its first <style> element, with the
//                names DESIGN.md uses: a primary color (`--color-primary`) and the two typefaces (`--font-display`,
//                `--font-text`); `--color-<name>`, `--radius-<name>` and `--space-<n>` are the other names.
//   raw-token    outside that block, a color, a typeface or a radius written as a literal value instead of a variable.
//
// Both are gaps on top of the strict reading in design-check.mts: nothing here replaces or relaxes it. The reader is one
// pass over each style text, so the work grows with its length. Needs only Node.

import { type Gap } from './design-doc.mts';
import { Lines, blankSpans } from './design-markup.mts';

/** The body of one <style> element, as offsets into the text. */
export type StyleRange = { start: number; end: number };
/** The value of one `style="..."` attribute, entities decoded, and the line of its tag. */
export type InlineStyle = { value: string; line: number };

/** An attribute that holds a color the way CSS does: SVG presentation attributes and the old HTML ones. */
export type ColorAttr = { name: string; value: string; line: number };
export const COLOR_ATTRS: ReadonlySet<string> = new Set(['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color', 'bgcolor']);

export const REQUIRED_TOKENS: readonly string[] = ['--color-primary', '--font-display', '--font-text'];

// CSS named colors; `transparent` and `currentcolor` are not here, since they are allowed.
const NAMED_COLORS = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue ' +
  'chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
  'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink ' +
  'deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey ' +
  'honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow ' +
  'lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime ' +
  'limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen ' +
  'mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
  'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue ' +
  'saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
  'tomato turquoise violet wheat white whitesmoke yellow yellowgreen ' +
  // the system colors: they follow the user's theme, so they are not the design's own tokens
  'canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext highlight highlighttext selecteditem selecteditemtext ' +
  'mark marktext graytext accentcolor accentcolortext activeborder activecaption appworkspace background buttonhighlight buttonshadow captiontext inactiveborder ' +
  'inactivecaption inactivecaptiontext infobackground infotext menu menutext scrollbar threeddarkshadow threedface threedhighlight threedlightshadow threedshadow ' +
  'window windowframe windowtext').split(' '));

const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])/i;
const COLOR_FUNCTION = /(?:^|[^a-z0-9_-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|device-cmyk)\s*\(/i;
const BORDER_SIDES = /^border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?$/;
const COLOR_PROPS = new Set(['background', 'background-image', 'outline', 'fill', 'stroke', 'box-shadow', 'text-shadow', 'text-decoration',
  'text-emphasis', 'column-rule', 'filter', 'backdrop-filter', 'border-image', 'mask']);
const RADIUS_PROP = /^border(?:-(?:top|bottom)-(?:left|right)|-(?:start|end)-(?:start|end))?-radius$/;
const WIDE_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
// What a `font` shorthand may hold besides a family: style, weight, stretch and size keywords, system fonts.
const FONT_WORDS = new Set(['normal', 'italic', 'oblique', 'bold', 'bolder', 'lighter', 'small-caps', 'xx-small', 'x-small', 'small', 'medium', 'large',
  'x-large', 'xx-large', 'xxx-large', 'larger', 'smaller', 'ultra-condensed', 'extra-condensed', 'condensed', 'semi-condensed', 'semi-expanded', 'expanded',
  'extra-expanded', 'ultra-expanded', 'caption', 'icon', 'menu', 'message-box', 'small-caption', 'status-bar']);

const isColorProp = (prop: string): boolean => prop === 'color' || prop.endsWith('-color') || COLOR_PROPS.has(prop) || BORDER_SIDES.test(prop);

function unescapeCss(text: string): string {
  if (!text.includes('\\')) return text;
  return text.replace(/\\([0-9a-f]{1,6})\s?|\\([\s\S])/gi, (_whole, hex: string | undefined, other: string | undefined) => {
    if (hex === undefined) return other ?? '';
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/** A value as the checks read it: escapes resolved, `!important` and the url() and string contents gone. */
function plainValue(value: string): string {
  return unescapeCss(value)
    .replace(/!\s*important\s*$/i, '')
    .replace(/"[^"\n]*"|'[^'\n]*'/g, ' ')
    .replace(/\burl\([^)]*\)?/gi, ' ')
    .trim();
}

/** A var() call with no fallback: the only form that stands for a token. */
const BARE_VAR = /\bvar\(\s*--[A-Za-z0-9_-]+\s*\)/gi;

/** The reason a declaration outside the :root block is a raw token, or null. */
function rawReason(prop: string, rawValue: string): string | null {
  const value = plainValue(rawValue);
  if (value === '') return null;
  const whole = unescapeCss(rawValue).replace(/\s+/g, ' ').trim();
  const shown = whole.length > 40 ? `${whole.slice(0, 40)}...` : whole;
  if (prop.startsWith('--')) {
    // a custom property outside the block is a second place for tokens, and a way round the rules below
    if (WIDE_KEYWORDS.has(value.toLowerCase()) || /^var\(\s*--[A-Za-z0-9_-]+\s*\)$/i.test(value) || /^0(?:\.0+)?(?:[a-z%]+)?$/i.test(value) || /^(?:transparent|currentcolor)$/i.test(value)) return null;
    return `${prop} holds the literal ${shown} outside the :root block: declare tokens in that block and use var()`;
  }
  if (prop === 'font-family') {
    if (WIDE_KEYWORDS.has(value.toLowerCase()) || /^var\(\s*--[A-Za-z0-9_-]+\s*\)$/i.test(value)) return null;
    return `font-family is the literal ${shown}: use var(--font-display) or var(--font-text)`;
  }
  if (prop === 'font') {
    const rest = value.replace(BARE_VAR, ' ').replace(/[\d.]+[a-z%]*/gi, ' ').replace(/\//g, ' ').trim();
    const words = rest === '' ? [] : rest.split(/\s+/).filter((word) => !FONT_WORDS.has(word.toLowerCase()) && !WIDE_KEYWORDS.has(word.toLowerCase()));
    if (words.length === 0) return null;
    return `font names the literal typeface ${shown}: take the family from var(--font-display) or var(--font-text)`;
  }
  if (RADIUS_PROP.test(prop)) {
    if (/\bcalc\(/i.test(value) && /\bvar\(\s*--/i.test(value)) return null;
    const rest = value.replace(BARE_VAR, ' ').replace(/\//g, ' ').trim();
    const words = rest === '' ? [] : rest.split(/\s+/).filter((word) => !WIDE_KEYWORDS.has(word.toLowerCase()) && !/^0(?:\.0+)?(?:[a-z%]+)?$/i.test(word));
    if (words.length === 0) return null;
    return `${prop} is the literal ${shown}: use a --radius-<name> variable`;
  }
  if (HEX.test(value) || COLOR_FUNCTION.test(value)) return `${prop} holds the literal color ${shown}: use a --color-<name> variable`;
  if (isColorProp(prop)) {
    for (const word of value.replace(/--[A-Za-z0-9_-]+/g, ' ').toLowerCase().match(/[a-z]+/g) ?? []) {
      if (NAMED_COLORS.has(word)) return `${prop} holds the named color ${word}: use a --color-<name> variable`;
    }
  }
  return null;
}

const ATTR_KEYWORDS = new Set(['none', 'inherit', 'initial', 'unset', 'transparent', 'currentcolor', 'context-fill', 'context-stroke']);

/** The reason a color attribute is a raw token, or null: a keyword, a url(#id) reference and a variable are fine. */
function rawAttrReason(name: string, rawValue: string): string | null {
  const value = rawValue.trim();
  if (value === '' || ATTR_KEYWORDS.has(value.toLowerCase()) || /^url\(\s*["']?#/i.test(value) || /^var\(\s*--[A-Za-z0-9_-]+\s*\)$/i.test(value)) return null;
  const shown = value.length > 40 ? `${value.slice(0, 40)}...` : value;
  if (HEX.test(value) || COLOR_FUNCTION.test(value) || (value.toLowerCase().match(/[a-z]+/g) ?? []).some((word) => NAMED_COLORS.has(word))) {
    return `the ${name} attribute is the literal color ${shown}: use currentColor or a style that reads a --color-<name> variable`;
  }
  return null;
}

type Decl = { prop: string; value: string; at: number };

/**
 * The declarations of a CSS text with its comments blanked: each `prop: value` ended by `;`, `}` or the end, outside
 * parentheses and strings. The preludes of rules (what stands before a `{`) are not declarations, and a declaration
 * inside `@font-face` is skipped, since that is where a typeface gets its name. One pass.
 */
function declarations(css: string): Decl[] {
  const out: Decl[] = [];
  const blocks: boolean[] = [];
  let depth = 0;
  let quote = '';
  let from = 0;
  const take = (to: number): void => {
    const text = css.slice(from, to);
    const colon = text.indexOf(':');
    if (colon === -1) return;
    const prop = text.slice(0, colon).trim().toLowerCase();
    if (prop === '' || /\s/.test(prop) || prop.startsWith('@') || blocks.at(-1) === true) return;
    out.push({ prop, value: text.slice(colon + 1), at: from + (text.length - text.trimStart().length) });
  };
  for (let at = 0; at < css.length; at += 1) {
    const ch = css[at]!;
    if (quote !== '') {
      if (ch === '\\') at += 1;
      else if (ch === quote || ch === '\n') quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '\\') at += 1;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ';') {
      take(at);
      from = at + 1;
    } else if (depth === 0 && ch === '{') {
      blocks.push(/^\s*@font-face\b/i.test(css.slice(from, at)));
      from = at + 1;
    } else if (depth === 0 && ch === '}') {
      take(at);
      blocks.pop();
      from = at + 1;
    }
  }
  take(css.length);
  return out;
}

/** The end of the `{ ... }` block that opens at `open`: the matching `}`, with strings and parentheses skipped; -1 when it never closes. */
function blockEnd(css: string, open: number): number {
  let depth = 0;
  let quote = '';
  for (let at = open + 1; at < css.length; at += 1) {
    const ch = css[at]!;
    if (quote !== '') {
      if (ch === '\\') at += 1;
      else if (ch === quote || ch === '\n') quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '\\') at += 1;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === '}') return at;
  }
  return -1;
}

/**
 * The two token rules over the <style> elements and the inline style attributes of a sketch. `text` is the whole
 * sketch; `lines` numbers its offsets.
 */
export function checkTokens(text: string, styles: readonly StyleRange[], inline: readonly InlineStyle[], attributes: readonly ColorAttr[], file: string, lines: Lines): Gap[] {
  const gaps: Gap[] = [];
  const add = (line: number, kind: string, message: string): void => {
    gaps.push({ file, line, kind, message });
  };
  const first = styles[0];
  let rootGap = 'the sketch has no <style> element: its tokens go in a :root block at the start of the first one';
  let firstLine = 1;
  if (first !== undefined) {
    firstLine = lines.of(first.start);
    rootGap = 'the first <style> element does not start with a :root block (comments and space may come before it): declare the tokens there';
  }
  for (const [index, range] of styles.entries()) {
    let css = blankSpans(text.slice(range.start, range.end), '/*', '*/');
    if (index === 0) {
      const head = /^\s*:root\s*\{/.exec(css.slice(0, 2000));
      if (head !== null) {
        const open = head[0].length - 1;
        const close = blockEnd(css, open);
        const body = css.slice(open + 1, close === -1 ? css.length : close);
        const names = new Set(declarations(body).map((decl) => decl.prop));
        const missing = REQUIRED_TOKENS.filter((name) => !names.has(name));
        if (missing.length > 0) add(firstLine, 'token-block', `the :root block does not declare ${missing.join(', ')}: a sketch names its primary color and its two typefaces there`);
        rootGap = '';
        // the block's own values are the tokens: blank them so the scan below does not read them
        css = `${css.slice(0, open + 1)}${body.replace(/[^\n]/g, ' ')}${close === -1 ? '' : css.slice(close)}`;
      }
    }
    for (const decl of declarations(css)) {
      const reason = rawReason(decl.prop, decl.value);
      if (reason !== null) add(lines.of(range.start + decl.at), 'raw-token', reason);
    }
  }
  if (rootGap !== '') add(firstLine, 'token-block', rootGap);
  for (const { value, line } of inline) {
    for (const decl of declarations(blankSpans(value, '/*', '*/'))) {
      const reason = rawReason(decl.prop, decl.value);
      if (reason !== null) add(line, 'raw-token', reason);
    }
  }
  for (const { name, value, line } of attributes) {
    const reason = rawAttrReason(name, value);
    if (reason !== null) add(line, 'raw-token', reason);
  }
  return gaps;
}

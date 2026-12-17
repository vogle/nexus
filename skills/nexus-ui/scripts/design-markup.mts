// A small markup and CSS reader for the ui pack's design-check `lint` mode: the opening and closing tags of HTML, JSX,
// Vue, Svelte and Astro text with their class strings, a tree of the elements, the text between tags, and the
// declaration blocks of CSS. It is a scanner, not a parser: it is meant to read the class strings and declarations
// the lint rules look at, and to survive anything else. Needs only Node.

export type Attr = { name: string; value: string };
export type Tag = { name: string; closing: boolean; selfClosing: boolean; attrs: Attr[]; start: number; end: number };
export type Node = { name: string; classes: string; start: number; children: Node[] };
export type TextRun = { text: string; start: number };

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const MAX_TAG = 20000;
const MAX_DEPTH = 256;

/** Line numbers for offsets of one text. */
export class Lines {
  private starts: number[] = [0];
  constructor(text: string) {
    for (let at = 0; at < text.length; at += 1) if (text[at] === '\n') this.starts.push(at + 1);
  }
  of(offset: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid]! <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  }
}

/** Blanks every `open ... close` span; an unterminated one runs to the end. One pass, so the work is linear. */
export function blankSpans(text: string, open: string, close: string): string {
  const parts: string[] = [];
  let at = 0;
  for (;;) {
    const start = text.indexOf(open, at);
    if (start === -1) break;
    const end = text.indexOf(close, start + open.length);
    const stop = end === -1 ? text.length : end + close.length;
    parts.push(text.slice(at, start), text.slice(start, stop).replace(/[^\n]/g, ' '));
    at = stop;
  }
  parts.push(text.slice(at));
  return parts.join('');
}

/** Replaces comments with spaces of the same length (newlines kept), so offsets and line numbers stay the same. */
export function maskComments(text: string): string {
  return blankSpans(blankSpans(text, '<!--', '-->'), '/*', '*/').replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length));
}

function skipBraces(text: string, from: number, limit: number): number {
  let depth = 0;
  let at = from;
  while (at < limit) {
    const ch = text[at]!;
    if (ch === '"' || ch === "'" || ch === '`') {
      const close = text.indexOf(ch, at + 1);
      if (close === -1 || close >= limit) return -1;
      at = close + 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return at + 1;
    }
    at += 1;
  }
  return -1;
}

type Budget = { left: number; failedAt: number };

function readTagInner(text: string, start: number, budget: Budget): Tag | null {
  const limit = Math.min(text.length, start + MAX_TAG);
  const head = /^<(\/?)([A-Za-z][A-Za-z0-9_.:-]*)/.exec(text.slice(start, start + 200));
  if (!head) { budget.failedAt = start + 1; return null; }
  const closing = head[1] === '/';
  const name = head[2]!;
  let at = start + head[0].length;
  const attrs: Attr[] = [];
  while (at < limit) {
    const ch = text[at]!;
    if (/\s/.test(ch)) {
      at += 1;
    } else if (ch === '>') {
      budget.left -= at - start;
      return { name, closing, selfClosing: false, attrs, start, end: at + 1 };
    } else if (ch === '/' && text[at + 1] === '>') {
      budget.left -= at - start;
      return { name, closing, selfClosing: true, attrs, start, end: at + 2 };
    } else if (ch === '/') {
      at += 1; // a slash between attributes separates them, as a space does
    } else if (ch === '{') {
      const next = skipBraces(text, at, limit);
      if (next === -1) { budget.failedAt = limit; return null; }
      at = next;
    } else {
      const word = /^[^\s=/>{]+/.exec(text.slice(at, at + 200));
      if (!word) { budget.failedAt = at; return null; }
      at += word[0].length;
      let value = '';
      if (text[at] === '=') {
        at += 1;
        while (at < limit && /\s/.test(text[at]!)) at += 1;
        const open = text[at];
        if (open === '"' || open === "'" || open === '`') {
          const close = text.indexOf(open, at + 1);
          if (close === -1 || close >= limit) { budget.failedAt = limit; return null; }
          value = text.slice(at, close + 1);
          at = close + 1;
        } else if (open === '{') {
          const next = skipBraces(text, at, limit);
          if (next === -1) { budget.failedAt = limit; return null; }
          value = text.slice(at, next);
          at = next;
        } else {
          const bare = /^[^\s>]+/.exec(text.slice(at, at + 500));
          value = bare ? bare[0] : '';
          at += value.length;
        }
      }
      attrs.push({ name: word[0], value });
    }
  }
  budget.failedAt = limit;
  return null;
}

const SPACE = /[\t\n\f\r ]/;

/**
 * Reads the tag at `start` the way an HTML tokenizer does: after the name, attributes are separated by whitespace and
 * `/`; a name runs up to whitespace, `/`, `>` or `=`; a value is in `"` or `'` quotes, or bare up to whitespace or
 * `>`. Braces and backticks mean nothing here (`{x` is a name, a backtick is a letter), and a `>` inside quotes is
 * part of the value. A quote that never closes, or no `>`, means no tag.
 */
function readTagHtml(text: string, start: number, budget: Budget): Tag | null {
  const head = /^<(\/?)([A-Za-z][^\s/>]*)/.exec(text.slice(start, start + 200));
  if (!head) {
    budget.failedAt = start + 1;
    return null;
  }
  const name = head[2]!;
  let at = start + head[0].length;
  const attrs: Attr[] = [];
  for (;;) {
    while (at < text.length && (SPACE.test(text[at]!) || (text[at] === '/' && text[at + 1] !== '>'))) at += 1;
    if (at >= text.length) {
      budget.failedAt = text.length;
      return null;
    }
    if (text[at] === '>') {
      budget.left -= at - start;
      return { name, closing: head[1] === '/', selfClosing: false, attrs, start, end: at + 1 };
    }
    if (text[at] === '/') {
      budget.left -= at - start;
      return { name, closing: head[1] === '/', selfClosing: true, attrs, start, end: at + 2 };
    }
    const nameFrom = at;
    at += 1; // a first `=` is part of the name, as in the specification
    while (at < text.length && !SPACE.test(text[at]!) && text[at] !== '/' && text[at] !== '>' && text[at] !== '=') at += 1;
    const attrName = text.slice(nameFrom, at);
    let probe = at;
    while (probe < text.length && SPACE.test(text[probe]!)) probe += 1;
    let value = '';
    if (text[probe] === '=') {
      at = probe + 1;
      while (at < text.length && SPACE.test(text[at]!)) at += 1;
      const open = text[at];
      if (open === '"' || open === "'") {
        const close = text.indexOf(open, at + 1);
        if (close === -1) {
          budget.failedAt = text.length;
          return null;
        }
        value = text.slice(at, close + 1);
        at = close + 1;
      } else {
        const from = at;
        while (at < text.length && !SPACE.test(text[at]!) && text[at] !== '>') at += 1;
        value = text.slice(from, at);
      }
    }
    attrs.push({ name: attrName, value });
  }
}

/**
 * Whether any tag of the text carries an inline event handler (an attribute named `on...`), reading each tag the HTML
 * way (quoted values are skipped, so a `>` or the word `onerror` inside quotes is not a tag end or a handler). One
 * pass over the text with no work budget: it is the check that still works when the tag reader gave up.
 */
export function hasInlineHandler(text: string): boolean {
  const n = text.length;
  let at = text.indexOf('<');
  while (at !== -1) {
    if (!/[A-Za-z]/.test(text[at + 1] ?? '')) {
      at = text.indexOf('<', at + 1);
      continue;
    }
    let i = at + 1;
    while (i < n && !SPACE.test(text[i]!) && text[i] !== '/' && text[i] !== '>') i += 1;
    for (;;) {
      while (i < n && (SPACE.test(text[i]!) || text[i] === '/')) i += 1;
      if (i >= n) return false;
      if (text[i] === '>') break;
      const from = i;
      i += 1;
      while (i < n && !SPACE.test(text[i]!) && text[i] !== '/' && text[i] !== '>' && text[i] !== '=') i += 1;
      if (/^on[a-z]+$/i.test(text.slice(from, i))) return true;
      let probe = i;
      while (probe < n && SPACE.test(text[probe]!)) probe += 1;
      if (text[probe] !== '=') continue;
      i = probe + 1;
      while (i < n && SPACE.test(text[i]!)) i += 1;
      const open = text[i];
      if (open === '"' || open === "'") {
        const close = text.indexOf(open, i + 1);
        if (close === -1) return false;
        i = close + 1;
      } else {
        while (i < n && !SPACE.test(text[i]!) && text[i] !== '>') i += 1;
      }
    }
    at = text.indexOf('<', i + 1);
  }
  return false;
}

/** Reads the tag at `start`. A tag that cannot be read is charged the characters it really made the reader look at. */
function readTag(text: string, start: number, budget: Budget, strict: boolean): Tag | null {
  const tag = strict ? readTagHtml(text, start, budget) : readTagInner(text, start, budget);
  if (tag === null) budget.left -= Math.max(1, Math.min(budget.failedAt, text.length) - start);
  return tag;
}

export type ScanResult = { tags: Tag[]; complete: boolean };

/**
 * Every opening, closing and self-closing tag, in order. `<script>` and `<style>` contents are skipped.
 * `strict` reads the way an HTML tokenizer does: a `<` followed by a letter, `/`, `!` or `?` always starts a tag, even
 * right after a letter or a dollar sign. Without it a `<` right after an identifier character is taken for the type
 * argument of source code (`Array<string>`), which lint needs and a sketch must not allow.
 * `complete` is false when the reading work ran out of its budget and the rest of the text was left unread.
 */
export function scanTagsChecked(text: string, strict = false): ScanResult {
  const tags: Tag[] = [];
  // A tag that never ends is read up to MAX_TAG characters before it is given up; text made of such tags would
  // make that quadratic, so the reading work is capped in proportion to the length and the rest is left unread.
  const budget: Budget = { left: text.length * 2 + 20000, failedAt: 0 };
  const start = budget.left;
  const lower = text.toLowerCase();
  const neverClosed = new Set<string>();
  let at = text.indexOf('<');
  while (at !== -1 && budget.left > 0) {
    const prev = at > 0 ? text[at - 1]! : ' ';
    const next = text[at + 1] ?? '';
    const starts = strict ? /[A-Za-z/]/.test(next) : (next === '/' || !/[A-Za-z0-9_$]/.test(prev)) && /[A-Za-z/]/.test(next);
    if (!starts) {
      at = text.indexOf('<', at + 1);
      continue;
    }
    const tag = readTag(text, at, budget, strict);
    if (tag === null) {
      at = text.indexOf('<', at + 1);
      continue;
    }
    tags.push(tag);
    at = tag.end;
    const name = tag.name.toLowerCase();
    if (!tag.closing && !tag.selfClosing && (name === 'script' || name === 'style')) {
      // Once a search for `</name` has failed it fails for every later tag too, so it is not repeated.
      const close = neverClosed.has(name) ? -1 : lower.indexOf(`</${name}`, at);
      if (close === -1) neverClosed.add(name);
      else at = close;
    }
    at = text.indexOf('<', at);
  }
  scanWork.steps += start - budget.left;
  return { tags, complete: at === -1 || budget.left > 0 };
}

export function scanTags(text: string, strict = false): Tag[] {
  return scanTagsChecked(text, strict).tags;
}

/** The string literals inside an attribute value, joined by spaces: a class string and every `cn("a", "b")` part. */
export function stringsOf(value: string): string {
  const parts: string[] = [];
  for (const match of value.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g)) parts.push(match[1] ?? match[2] ?? match[3] ?? '');
  return parts.join(' ');
}

export function classesOf(tag: Tag): string {
  const attr = tag.attrs.find((entry) => entry.name === 'class' || entry.name === 'className' || entry.name === 'class:list');
  return attr === undefined ? '' : stringsOf(attr.value).replace(/\s+/g, ' ').trim();
}

/** The elements as a tree; unmatched closing tags are ignored and unclosed elements end with their parent. */
export function buildTree(tags: Tag[]): Node {
  const root: Node = { name: '#root', classes: '', start: 0, children: [] };
  const stack: Node[] = [root];
  for (const tag of tags) {
    const lower = tag.name.toLowerCase();
    if (tag.closing) {
      for (let depth = stack.length - 1; depth > 0; depth -= 1) {
        if (stack[depth]!.name.toLowerCase() === lower) {
          stack.length = depth;
          break;
        }
      }
      continue;
    }
    const node: Node = { name: tag.name, classes: classesOf(tag), start: tag.start, children: [] };
    stack[stack.length - 1]!.children.push(node);
    // Deeper than any real page: a deeper element stays a leaf, so the rules' recursion cannot overflow the stack.
    if (!tag.selfClosing && !VOID.has(lower) && stack.length < MAX_DEPTH) stack.push(node);
  }
  return root;
}

/** The trimmed text between tags (without braces), with its offset. */
export function textRuns(text: string, tags: Tag[]): TextRun[] {
  const runs: TextRun[] = [];
  let at = 0;
  const take = (from: number, to: number): void => {
    const raw = text.slice(from, to);
    const trimmed = raw.trim();
    if (trimmed !== '' && !/[{}<>]/.test(trimmed)) runs.push({ text: trimmed, start: from + raw.indexOf(trimmed) });
  };
  for (const tag of tags) {
    if (tag.start > at) take(at, tag.start);
    at = Math.max(at, tag.end);
  }
  if (at < text.length) take(at, text.length);
  return runs;
}

// ---------------------------------------------------------------------------------------------------------------
// CSS

/** Counts the characters cssBlocks looked at, so a test can show the work grows with the length of the text. */
export const cssWork = { steps: 0 };

/** The characters scanTags spent on reading tags, for the same kind of test. */
export const scanWork = { steps: 0 };

export type Decl = { prop: string; value: string; line: number };
export type Block = { selector: string; decls: Decl[]; line: number };

function splitDecls(body: string): Array<[string, number]> {
  const parts: Array<[string, number]> = [];
  let depth = 0;
  let quote = '';
  let from = 0;
  for (let at = 0; at <= body.length; at += 1) {
    const ch = at === body.length ? ';' : body[at]!;
    if (quote !== '') {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ';' && depth === 0) {
      parts.push([body.slice(from, at), from]);
      from = at + 1;
    }
  }
  return parts;
}

/** The innermost `selector { declarations }` blocks of a CSS text; `baseLine` is the line number of its first line. */
export function cssBlocks(css: string, baseLine: number): Block[] {
  const masked = blankSpans(css, '/*', '*/');
  const lines = new Lines(masked);
  const blocks: Block[] = [];
  // One pass: a `{` opens a candidate block whose selector starts after the last brace; the next `}` closes it
  // when no other brace came between (the innermost blocks, as nested rules are read from the inside out).
  let boundary = 0;
  let open = -1;
  let selFrom = 0;
  for (let at = 0; at < masked.length; at += 1) {
    cssWork.steps += 1;
    const ch = masked[at];
    if (ch === '{') {
      selFrom = boundary;
      open = at;
      boundary = at + 1;
    } else if (ch === '}') {
      if (open !== -1) {
        const selector = masked.slice(selFrom, open);
        const body = masked.slice(open + 1, at);
        const decls: Decl[] = [];
        for (const [part, offset] of splitDecls(body)) {
          const colon = part.indexOf(':');
          if (colon === -1) continue;
          const prop = part.slice(0, colon).trim().toLowerCase();
          const value = part.slice(colon + 1).trim();
          if (prop === '' || /\s/.test(prop)) continue;
          const lead = part.length - part.trimStart().length;
          decls.push({ prop, value, line: baseLine + lines.of(open + 1 + offset + lead) - 1 });
        }
        blocks.push({ selector: selector.trim(), decls, line: baseLine + lines.of(selFrom + selector.length - selector.trimStart().length) - 1 });
        open = -1;
      }
      boundary = at + 1;
    }
  }
  return blocks;
}

/** The CSS of a source file: the whole text of a stylesheet, otherwise the `<style>` bodies and inline style values. */
export function cssOf(text: string, ext: string, tags: Tag[]): Block[] {
  if (ext === '.css' || ext === '.scss') return cssBlocks(text.replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length)), 1);
  const lines = new Lines(text);
  const blocks: Block[] = [];
  const lower = text.toLowerCase();
  for (let from = lower.indexOf('<style'); from !== -1; ) {
    const gt = text.indexOf('>', from);
    if (gt === -1) break;
    const end = lower.indexOf('</style', gt);
    const stop = end === -1 ? text.length : end;
    blocks.push(...cssBlocks(text.slice(gt + 1, stop), lines.of(gt + 1)));
    from = end === -1 ? -1 : lower.indexOf('<style', end);
  }
  for (const tag of tags) {
    const style = tag.attrs.find((attr) => attr.name === 'style');
    if (style === undefined || tag.closing) continue;
    const value = /^["']([\s\S]*)["']$/.exec(style.value);
    if (value) blocks.push(...cssBlocks(`x{${value[1]}}`, lines.of(tag.start)));
  }
  return blocks;
}

// ---------------------------------------------------------------------------------------------------------------
// Entities

const NAMED_ENTITIES: Record<string, string> = {
  tab: '\t', newline: '\n', colon: ':', lpar: '(', rpar: ')', sol: '/', bsol: '\\', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  nbsp: ' ', period: '.', comma: ',', num: '#', excl: '!', commat: '@', semi: ';', equals: '=', quest: '?', percnt: '%', lowbar: '_', hyphen: '-',
};

/** Decodes the character references of an attribute value: numeric ones of any length with or without the semicolon, a short list of named ones. */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+);?|#(\d+);?|([a-z][a-z0-9]{1,9});)/gi, (whole, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
    if (name !== undefined) return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex !== undefined ? Number.parseInt(hex, 16) : Number(dec);
    // Any number of digits is one number; zero, a surrogate and anything past U+10FFFF read as the replacement character.
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
  });
}

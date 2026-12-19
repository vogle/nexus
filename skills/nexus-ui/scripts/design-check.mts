#!/usr/bin/env node
// Nexus ui check: checks a DESIGN.md, an HTML sketch and UI source files.
//
//   design-check.mts doc    <DESIGN.md> [--require-approved] [--json]
//   design-check.mts sketch <sketch.html> [--font-hosts <host,host>] [--json]
//   design-check.mts lint   <file|folder>... [--design <DESIGN.md>] [--json]
//
// doc     the front matter tokens parse, the colors, typefaces, spacing and motion are complete, every declared
//         text and background pair has a WCAG contrast of at least 4.5:1, the sections are there, each ban has a
//         reason, and each exception names a known reflex rule with a reason. --require-approved also needs
//         `approved: <YYYY-MM-DD>, by user` in the front matter (build asks for it).
// sketch  one self-contained HTML file: no script (tag, inline handler or javascript: URL), no request to a host
//         other than the font hosts (default: fonts.googleapis.com and fonts.gstatic.com; `--font-hosts none` or an
//         empty value allows no web font at all), and no file next to it. It also needs the tokens in one `:root` block at the
//         start of the first <style> element (`token-block`) and no literal color, typeface or radius outside it (`raw-token`).
// lint    the rules of references/lint-rules.md over .html .css .scss .jsx .tsx .vue .svelte .astro files (a folder
//         is walked, skipping node_modules, build output and .git). A floor finding always blocks; a reflex finding
//         blocks unless the --design file lists an exception for its rule id with a reason; a finish finding never
//         blocks.
//
// Output: each gap or finding as `<file>:<line>: <kind>: <message>`, then `note:` lines, then one summary line.
// With --json the output is one object. Exit code: 0 nothing blocks, 1 something blocks, 2 bad input (the reason
// goes to stderr and nothing to stdout). Needs only Node: it reads files, makes no network call and writes nothing.

import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkDoc, exceptedRules, readExceptions, type Gap } from './design-doc.mts';
import { EXTENSIONS, lintFiles, type Finding, type SourceFile } from './design-lint.mts';
import { Lines, blankSpans, decodeEntities, hasInlineHandler, scanTagsChecked } from './design-markup.mts';
import { tierOf } from './design-rules.mts';
import { COLOR_ATTRS, type ColorAttr, type InlineStyle, type StyleRange, checkTokens } from './design-tokens.mts';

/** Counts the loop passes of the sketch's CSS and URL reading, so a test can show the work grows with the length. */
export const sketchWork = { steps: 0, cssCalls: 0 };

export type RunResult = { code: number; stdout: string; stderr: string };

class UsageError extends Error {}

const MAX_DOC = 2 * 1024 * 1024;
const MAX_SOURCE = 1024 * 1024;
const MAX_FILES = 2000;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.astro', '.turbo', '.vercel', 'coverage', '.nexus']);
export const DEFAULT_FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function readBounded(path: string, limit: number): string {
  let size: number;
  try {
    const info = lstatSync(path);
    if (!info.isFile()) throw new UsageError(`${path} is not a file`);
    size = info.size;
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(`cannot read ${path}`);
  }
  if (size > limit) throw new UsageError(`${path} is over ${limit / 1024 / 1024} MiB`);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
  } catch {
    throw new UsageError(`${path} is not UTF-8 text`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// sketch

const FORBIDDEN_ELEMENTS = new Set(['iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'portal']);
// Attributes whose value is a URL the page loads or that a click or submit would follow.
const URL_ATTRS = new Set(['src', 'srcset', 'imagesrcset', 'poster', 'background', 'href', 'xlink:href', 'data', 'manifest', 'longdesc', 'icon', 'cite', 'ping']);
// Where an inline image or font (a data: URL of a safe type) is fine: it loads nothing.
const DATA_OK = /^data:(?:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|svg\+xml)|font\/[a-z0-9.+-]+|application\/(?:font-woff2?|x-font-[a-z]+|vnd\.ms-fontobject))[;,]/;

/** What a browser would make of an attribute value as a URL: references decoded, spaces and control characters gone. */
function cleanUrl(raw: string): string {
  const unquoted = /^(["'])([\s\S]*)\1$/.exec(raw.trim());
  return decodeEntities(unquoted ? unquoted[2]! : raw).replace(/[\u0000- \u007f-\u009f]/g, '').replace(/\\/g, '/');
}

// Resolves CSS escapes (a backslash and hex digits, or a backslash and one character) and removes comments, so
// an escaped or commented-up `url(` reads as `url(`.
function plainCss(css: string): string {
  return blankSpans(css, '/*', '*/').replace(/\\([0-9a-f]{1,6})\s?|\\([\s\S])/gi, (_whole, hex: string | undefined, other: string | undefined) => {
    if (hex === undefined) return other ?? '';
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

export function checkSketch(text: string, file: string, fontHosts: readonly string[]): { gaps: Gap[]; notes: string[] } {
  const gaps: Gap[] = [];
  const seenHosts = new Set<string>();
  const add = (line: number, kind: string, message: string): void => {
    gaps.push({ file, line, kind, message });
  };
  // The text is read as it is, comments included: a browser's idea of where a comment ends is not one this
  // reader can copy, so markup in a comment is read as markup (and an address in a comment is an address).
  const masked = text;
  const lines = new Lines(text);
  if (!/<!doctype html|<html[\s>]/i.test(masked)) add(1, 'not-html', 'the file is not an HTML document (no <!doctype html> or <html>)');

  /** One URL from an attribute or from CSS. `navigation` is a link the reader may click, which loads nothing now. */
  const checkUrl = (raw: string, line: number, what: string, options: { navigation?: boolean; allowData?: boolean } = {}): void => {
    const value = cleanUrl(raw);
    if (value === '' || value.startsWith('#')) return;
    if (/^(?:javascript|vbscript|livescript):/i.test(value)) {
      add(line, 'script', `${what} is a script URL: a sketch carries no script`);
    } else if (/^data:/i.test(value)) {
      if (!(options.allowData === true && DATA_OK.test(value.toLowerCase()))) add(line, 'data-url', `${what} is a data: URL that is not an inline image or font`);
    } else if (/^about:blank$/i.test(value)) {
      // nothing to load
    } else if (options.navigation === true && /^(?:mailto|tel|sms):/i.test(value)) {
      // a link to a mail or phone app
    } else if (options.navigation === true) {
      // a link to a page or a site: nothing is requested until it is clicked
    } else if (/^(?:https?:)?\/\//i.test(value)) {
      let host: string;
      try {
        host = new URL(value.startsWith('//') ? `https:${value}` : value).hostname.toLowerCase();
      } catch {
        add(line, 'request-host', `${what} requests an address that cannot be read (${value.slice(0, 40)})`);
        return;
      }
      if (!fontHosts.includes(host)) {
        seenHosts.add(host);
        add(line, 'request-host', `${what} requests ${host}, which is not a font host`);
      }
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
      add(line, 'request-host', `${what} requests a ${value.slice(0, value.indexOf(':') + 1)} address, which is not a font host`);
    } else {
      add(line, 'not-self-contained', `${what} points at a file next to the sketch (${value.slice(0, 60)}); inline it`);
    }
  };

  /** The URLs and the script hooks of a piece of CSS. */
  const checkCss = (css: string, line: number): void => {
    sketchWork.cssCalls += 1;
    const plain = plainCss(css);
    if (/expression\s*\(|-moz-binding|behavior\s*:/i.test(plain)) add(line, 'script', 'CSS that runs script (expression(), behavior or -moz-binding)');
    const lower = plain.toLowerCase();
    for (let at = lower.indexOf('url('); at !== -1; ) {
      sketchWork.steps += 1;
      const end = plain.indexOf(')', at + 4);
      if (end === -1) {
        // never closed: the value runs to the end of the text, as it does for a browser at the end of the file
        checkUrl(plain.slice(at + 4), line, 'a CSS url()', { allowData: true });
        break;
      }
      checkUrl(plain.slice(at + 4, end), line, 'a CSS url()', { allowData: true });
      at = lower.indexOf('url(', end);
    }
    for (let at = lower.indexOf('image-set('); at !== -1; ) {
      let depth = 0;
      let end = at + 9;
      for (; end < plain.length; end += 1) {
        sketchWork.steps += 1;
        if (plain[end] === '(') depth += 1;
        else if (plain[end] === ')' && (depth -= 1) === 0) break;
      }
      for (const m of plain.slice(at + 10, end).matchAll(/(["'])([^"']*)\1/g)) checkUrl(m[2]!, line, 'a CSS image-set()', { allowData: true });
      at = lower.indexOf('image-set(', end);
    }
    for (let at = lower.indexOf('@import'); at !== -1; at = lower.indexOf('@import', at + 7)) {
      sketchWork.steps += 1;
      const m = /^\s*(["'])([^"']*)\1/.exec(plain.slice(at + 7, at + 600));
      if (m) checkUrl(m[2]!, line, 'an @import');
      else if (!/^\s*url\(/i.test(plain.slice(at + 7, at + 20))) checkUrl(plain.slice(at + 7, at + 600).split(/[;\s]/).find((part) => part !== '') ?? '', line, 'an @import');
    }
  };

  // Read as an HTML tokenizer reads: a `<` before a letter is a tag wherever it stands. When the reading budget runs
  // out the sketch is refused, since an unread rest is a rest nobody checked.
  const scanned = scanTagsChecked(masked, true);
  const tags = scanned.tags;
  if (!scanned.complete) add(1, 'not-readable', 'the file is too tangled to read completely (unfinished tags in great number): a sketch is plain, finished markup');
  const lowerText = masked.toLowerCase();
  let svgDepth = 0;
  // A <style> that is never closed runs to the end of the text, so it is read once, and a <style> inside the
  // part already read is not read again (otherwise a text of unclosed <style>s is read quadratically).
  let styleReadTo = 0;
  const styleRanges: StyleRange[] = [];
  const inlineStyles: InlineStyle[] = [];
  const colorAttrs: ColorAttr[] = [];
  for (const tag of tags) {
    const lowerName = tag.name.toLowerCase();
    if (lowerName === 'svg' && !tag.selfClosing) svgDepth = Math.max(0, svgDepth + (tag.closing ? -1 : 1));
    if (tag.closing) continue;
    const line = lines.of(tag.start);
    const name = lowerName;
    if (name === 'math') add(line, 'foreign-content', 'a <math> element: a sketch has no MathML');
    if (name === 'style' && svgDepth > 0) add(line, 'foreign-content', 'a <style> inside an <svg>: its content is read as markup; style the sketch in the page head');
    if (name === 'animate' || name === 'set' || name === 'animatetransform' || name === 'animatemotion') {
      const target = tag.attrs.find((attr) => attr.name.toLowerCase() === 'attributename');
      if (target !== undefined && /^(?:xlink:)?href$|^src$/.test(cleanUrl(target.value).toLowerCase())) {
        add(line, 'svg-animation', `<${name}> animates ${cleanUrl(target.value)}: a sketch changes no address at run time`);
      }
    }
    const attrs = tag.attrs.map((attr) => ({ name: attr.name.toLowerCase(), value: attr.value }));
    if (name === 'script') add(line, 'script', 'a <script> tag: a sketch carries no script');
    else if (FORBIDDEN_ELEMENTS.has(name)) add(line, 'forbidden-element', `a <${name}> element: a sketch embeds and redirects nothing`);
    if (name === 'meta') {
      const equiv = attrs.find((attr) => attr.name === 'http-equiv');
      if (equiv !== undefined && cleanUrl(equiv.value).toLowerCase() === 'refresh') add(line, 'redirect', 'a <meta http-equiv="refresh">: a sketch redirects nowhere');
    }
    if (name === 'style' && tag.end > styleReadTo) {
      const end = lowerText.indexOf('</style', tag.end);
      styleReadTo = end === -1 ? masked.length : end;
      styleRanges.push({ start: tag.end, end: styleReadTo });
      checkCss(masked.slice(tag.end, styleReadTo), lines.of(tag.end));
    }
    for (const attr of attrs) {
      if (/^on[a-z]+$/.test(attr.name)) add(line, 'script', `an inline ${attr.name} handler: a sketch carries no script`);
      if (COLOR_ATTRS.has(attr.name)) colorAttrs.push({ name: attr.name, value: decodeEntities(attr.value.replace(/^["']|["']$/g, '')), line });
      if (attr.name === 'srcdoc') add(line, 'forbidden-attribute', 'a srcdoc attribute: a sketch embeds no document');
      if (attr.name === 'action' || attr.name === 'formaction') add(line, 'form-action', `a ${attr.name} attribute: a sketch submits nowhere`);
      if (attr.name === 'style') {
        const css = decodeEntities(attr.value.replace(/^["']|["']$/g, ''));
        inlineStyles.push({ value: css, line });
        checkCss(css, line);
      }
      if (/^(?:javascript|vbscript|livescript):/i.test(cleanUrl(attr.value))) {
        add(line, 'script', `${attr.name} holds a script URL: a sketch carries no script`);
        continue;
      }
      if (!URL_ATTRS.has(attr.name)) continue;
      const navigation = (name === 'a' || name === 'area') && (attr.name === 'href' || attr.name === 'ping');
      const allowData = name === 'img' || name === 'source';
      if (attr.name === 'srcset' || attr.name === 'imagesrcset') {
        for (const token of decodeEntities(attr.value.replace(/^["']|["']$/g, '')).split(/\s+/)) {
          const candidate = token.replace(/^,+|,+$/g, '');
          if (candidate !== '' && !/^[\d.]+[wxh]$/i.test(candidate)) checkUrl(candidate, line, `<${name} ${attr.name}>`, { allowData });
        }
      } else {
        checkUrl(attr.value, line, `<${name} ${attr.name}>`, { navigation, allowData });
      }
    }
  }
  scanWholeText(text, add, fontHosts, seenHosts, new Set(gaps.map((gap) => gap.kind)));
  gaps.push(...checkTokens(masked, styleRanges, inlineStyles, colorAttrs, file, lines));
  gaps.sort((a, b) => a.line - b.line);
  return { gaps, notes: [] };
}

// The namespace names of SVG, XLink, MathML and XHTML are addresses that nothing loads.
const NAMESPACES = /^https?:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink|1998\/Math\/MathML|1999\/xhtml)(?![A-Za-z0-9])/i;

function unescapeCss(text: string): string {
  return text.replace(/\\([0-9a-f]{1,6})\s?|\\([\s\S])/gi, (_whole, hex: string | undefined, other: string | undefined) => {
    if (hex === undefined) return other ?? '';
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/**
 * The last reading, over the whole text and on purpose blunt: with entities decoded again and again and CSS escapes
 * resolved, anywhere an address shaped like `scheme://host`, `//host` or `\\host` shows up (an attribute, a comment,
 * the copy) its host must be a font host, and `javascript:` is a gap wherever it is. A sketch that mentions a real
 * external address in its copy is a false alarm by design: sketches use no real external address.
 */
function scanWholeText(
  text: string, add: (line: number, kind: string, message: string) => void, fontHosts: readonly string[], seenHosts: ReadonlySet<string>, hadKinds: ReadonlySet<string>,
): void {
  let decoded = text;
  for (let pass = 0; pass < 8; pass += 1) {
    sketchWork.steps += 1;
    const next = decodeEntities(decoded);
    if (next === decoded) break;
    decoded = next;
  }
  const unescaped = unescapeCss(decoded);
  const stripped = unescaped.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '');
  const reported = new Set<string>(seenHosts);
  const hosts = (variant: string, exactLines: boolean): void => {
    const lines = new Lines(variant);
    const slashes = /[\/\\]{2}/g;
    for (let m = slashes.exec(variant); m !== null; m = slashes.exec(variant)) {
      sketchWork.steps += 1;
      const at = m.index;
      const before = at > 0 ? variant[at - 1]! : '';
      if (/[A-Za-z0-9+.-]/.test(before)) continue;
      const token = /^[^\s/\\?#"'<>()[\];,]+/.exec(variant.slice(at + 2, at + 300));
      if (token === null) continue;
      const host = token[0].slice(token[0].lastIndexOf('@') + 1).replace(/:\d*$/, '').replace(/\.$/, '').toLowerCase();
      const withScheme = before === ':';
      if (!/^[a-z0-9.-]+$/.test(host) || (!withScheme && !host.includes('.') && host !== 'localhost')) continue;
      if (withScheme) {
        const scheme = /(https?):$/i.exec(variant.slice(Math.max(0, at - 6), at));
        if (scheme !== null && NAMESPACES.test(variant.slice(at - scheme[0].length, at + 40))) continue;
      }
      if (fontHosts.includes(host) || reported.has(host)) continue;
      reported.add(host);
      add(exactLines ? lines.of(at) : 1, 'request-host', `the text holds an address on ${host}, which is not a font host (a sketch uses no real external address)`);
    }
  };
  hosts(decoded, true);
  hosts(unescaped, true);
  hosts(stripped, false);
  const script = /(?:javascript|vbscript|livescript):/i;
  const found = script.exec(decoded) ?? script.exec(unescaped);
  // Banned markup and handlers anywhere in the decoded text, however the tags were or were not read above.
  const lowered = [decoded.toLowerCase(), stripped.toLowerCase()];
  if (!hadKinds.has('script')) {
    const tag = lowered.some((variant) => /<script(?![a-z0-9-])/.test(variant));
    const handler = lowered.some((variant) => hasInlineHandler(variant));
    if (tag || handler) add(1, 'script', tag ? 'the text holds a <script: a sketch carries no script' : 'the text holds an inline event handler: a sketch carries no script');
  }
  if (!hadKinds.has('forbidden-element') && lowered.some((variant) => /<(?:iframe|frameset|frame|object|embed|base|portal|applet)(?![a-z0-9-])|<meta[^<>]*http-equiv\s*=\s*["']?\s*refresh/.test(variant))) {
    add(1, 'forbidden-element', 'the text holds an <iframe>, <frame>, <object>, <embed>, <base>, <portal>, <applet> or <meta http-equiv="refresh">: a sketch embeds and redirects nothing');
  }
  if (hadKinds.has('script')) return;
  if (found !== null) add(new Lines(decoded).of(found.index), 'script', `the text holds ${found[0]}: a sketch carries no script`);
  else if (script.test(stripped)) add(1, 'script', 'the text holds a script URL: a sketch carries no script');
}

// ---------------------------------------------------------------------------------------------------------------
// lint

function collect(path: string, out: string[], explicit: boolean): void {
  let info;
  try {
    info = lstatSync(path);
  } catch {
    throw new UsageError(`cannot read ${path}`);
  }
  if (info.isSymbolicLink()) return;
  if (info.isDirectory()) {
    let names: string[];
    try {
      names = readdirSync(path).sort();
    } catch {
      throw new UsageError(`cannot read the folder ${path}`);
    }
    for (const name of names) {
      if (SKIP_DIRS.has(name) || name.startsWith('.') && name !== '.') continue;
      collect(join(path, name), out, false);
    }
    return;
  }
  const dot = path.lastIndexOf('.');
  const ext = dot === -1 ? '' : path.slice(dot).toLowerCase();
  if (!(EXTENSIONS as readonly string[]).includes(ext)) {
    if (explicit) throw new UsageError(`${path}: not a ui source file (${EXTENSIONS.join(' ')})`);
    return;
  }
  out.push(path);
  if (out.length > MAX_FILES) throw new UsageError(`more than ${MAX_FILES} files to check; pass a smaller folder`);
}

// ---------------------------------------------------------------------------------------------------------------

type Options = { mode: 'doc' | 'sketch' | 'lint'; paths: string[]; json: boolean; requireApproved: boolean; fontHosts: string[]; design: string | null };

function parseArgs(argv: string[]): Options {
  const usage = 'usage: design-check.mts <doc|sketch|lint> <path>... [--require-approved] [--font-hosts <hosts>] [--design <DESIGN.md>] [--json]';
  const [mode, ...rest] = argv;
  if (mode !== 'doc' && mode !== 'sketch' && mode !== 'lint') throw new UsageError(usage);
  const options: Options = { mode, paths: [], json: false, requireApproved: false, fontHosts: [...DEFAULT_FONT_HOSTS], design: null };
  for (let at = 0; at < rest.length; at += 1) {
    const arg = rest[at]!;
    if (arg === '--json') options.json = true;
    else if (arg === '--require-approved') {
      if (mode !== 'doc') throw new UsageError('--require-approved belongs to doc mode');
      options.requireApproved = true;
    } else if (arg === '--font-hosts') {
      if (mode !== 'sketch') throw new UsageError('--font-hosts belongs to sketch mode');
      const value = rest[(at += 1)];
      if (value === undefined) throw new UsageError('--font-hosts needs a comma list of host names, or none');
      const none = value.trim() === '' || value.trim().toLowerCase() === 'none';
      const hosts = none ? [] : value.split(',').map((host) => host.trim().toLowerCase()).filter((host) => host !== '');
      if (!none && (hosts.length === 0 || hosts.some((host) => !/^[a-z0-9.-]+$/.test(host)))) throw new UsageError('--font-hosts needs a comma list of host names, or none');
      options.fontHosts = hosts;
    } else if (arg === '--design') {
      if (mode !== 'lint') throw new UsageError('--design belongs to lint mode');
      const value = rest[(at += 1)];
      if (value === undefined) throw new UsageError('--design needs a file');
      options.design = value;
    } else if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`);
    else options.paths.push(arg);
  }
  if (options.paths.length === 0) throw new UsageError(usage);
  if (mode !== 'lint' && options.paths.length !== 1) throw new UsageError(`${mode} mode takes one file`);
  return options;
}

function gapLines(gaps: Gap[]): string {
  return gaps.map((g) => `${g.file}:${g.line}: ${g.kind}: ${g.message}\n`).join('');
}

/** Runs the command line and returns the exit code with the text for stdout and stderr; it prints and writes nothing. */
export function run(argv: string[]): RunResult {
  try {
    const opts = parseArgs(argv);
    if (opts.mode === 'doc') {
      const file = opts.paths[0]!;
      const report = checkDoc(readBounded(file, MAX_DOC), file, { requireApproved: opts.requireApproved });
      const summary = `design-check doc: ${plural(report.colors, 'color')}, ${plural(report.typefaces, 'typeface')}, ${plural(report.gaps.length, 'gap')}`;
      const stdout = opts.json
        ? `${JSON.stringify({ mode: 'doc', gaps: report.gaps, notes: report.notes })}\n`
        : `${gapLines(report.gaps)}${report.notes.map((n) => `note: ${n}\n`).join('')}${summary}\n`;
      return { code: report.gaps.length > 0 ? 1 : 0, stdout, stderr: '' };
    }
    if (opts.mode === 'sketch') {
      const file = opts.paths[0]!;
      if (!/\.html?$/i.test(file)) throw new UsageError(`${file}: a sketch is one .html file`);
      const { gaps, notes } = checkSketch(readBounded(file, MAX_DOC), file, opts.fontHosts);
      const stdout = opts.json
        ? `${JSON.stringify({ mode: 'sketch', gaps, notes })}\n`
        : `${gapLines(gaps)}${notes.map((n) => `note: ${n}\n`).join('')}design-check sketch: ${plural(gaps.length, 'gap')}\n`;
      return { code: gaps.length > 0 ? 1 : 0, stdout, stderr: '' };
    }
    return runLint(opts);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    return { code: 2, stdout: '', stderr: `design-check: ${error.message}\n` };
  }
}

function runLint(opts: Options): RunResult {
  const paths: string[] = [];
  for (const path of opts.paths) collect(path, paths, true);
  if (paths.length === 0) throw new UsageError('no ui source files found (.html .css .scss .jsx .tsx .vue .svelte .astro)');
  const notes: string[] = [];
  const files: SourceFile[] = [];
  for (const path of paths) {
    try {
      files.push({ path: relative(process.cwd(), path) || path, text: readBounded(path, MAX_SOURCE) });
    } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      notes.push(`skipped ${path}: ${error.message.replace(`${path} `, '')}`);
    }
  }
  let excepted = new Set<string>();
  if (opts.design !== null) {
    const design = readBounded(opts.design, MAX_DOC);
    excepted = exceptedRules(design);
    for (const entry of readExceptions(design)) {
      if (tierOf(entry.id) === 'reflex' && !excepted.has(entry.id)) notes.push(`${opts.design}:${entry.line}: the exception for ${entry.id} has no reason, so it does not apply`);
    }
  }
  const { findings, unread } = lintFiles(files);
  for (const path of unread) notes.push(`${path}: not read to the end (unfinished tags used up the reading budget), so findings after that point are missing`);
  const counts = { floor: 0, reflex: 0, finish: 0 };
  let blocking = 0;
  let exceptedCount = 0;
  const shown: Array<Finding & { excepted: boolean }> = findings.map((f) => {
    counts[f.tier] += 1;
    const isExcepted = f.tier === 'reflex' && excepted.has(f.rule);
    if (isExcepted) exceptedCount += 1;
    else if (f.tier !== 'finish') blocking += 1;
    return { ...f, excepted: isExcepted };
  });
  const summary = `design-check lint: ${plural(files.length, 'file')}, ${counts.floor} floor, ${counts.reflex} reflex (${exceptedCount} excepted), ${counts.finish} finish, ${plural(blocking, 'blocking finding')}`;
  const stdout = opts.json
    ? `${JSON.stringify({ mode: 'lint', files: files.length, findings: shown, notes, blocking })}\n`
    : `${shown.map((f) => `${f.file}:${f.line}: ${f.rule} [${f.tier}${f.excepted ? ', excepted' : ''}]: ${f.message}\n`).join('')}` +
      `${notes.map((n) => `note: ${n}\n`).join('')}${summary}\n`;
  return { code: blocking > 0 ? 1 : 0, stdout, stderr: '' };
}

// The command line runs only when this file is the entry point; a test imports the functions above.
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const result = run(process.argv.slice(2));
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.code;
}

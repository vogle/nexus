#!/usr/bin/env node
// Nexus prose check: finds the machine-checkable writing patterns of one language in text.
//
//   prose-check.mts --lang <ko|ja|en> [--json] [file...]
//
// With no file the text is read from stdin and labelled "-". Each match is printed as
// `<path>:<line> <id> <class> <matched text>`; with --json the output is one JSON object
// {lang, findings: [{path, line, id, class, text}], failed}. Exit code: 1 when a `hard` pattern
// matches or a `count` pattern matches more than its threshold in one file (`judgment` never
// changes it), 0 otherwise, 2 for a bad call or a bad patterns file (the reason goes to stderr
// and nothing is written to stdout).
//
// Not checked (REQ-5): fenced code blocks (the fence may be indented by any amount, as in a list item),
// inline code, URLs, file paths and text in quotation marks ("...", curly double and single quotes, corner
// brackets, and for ko and ja also ASCII '...'); a match touching such text is dropped. A quoted span ends at
// the end of its line, so a stray mark cannot hide the rest of a paragraph.
//
// The patterns are read from ../references/writing/patterns.json, relative to this script's own
// folder, so a test can copy the script and a test patterns.json into a temporary folder.
// Needs only Node (22.18 or newer, which runs .mts files without a build): it reads the files it is given and
// patterns.json, makes no network call and writes nothing. The checking functions are exported for the tests.

import { readFileSync, readSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import process from 'node:process';

export const LANGS = ['ko', 'ja', 'en'] as const;
export const CLASSES = ['hard', 'count', 'judgment'] as const;

export type Lang = (typeof LANGS)[number];
export type PatternClass = (typeof CLASSES)[number];

export interface Pattern {
  id: string;
  class: PatternClass;
  threshold: number | undefined;
  regex: RegExp;
}

export interface Input {
  path: string;
  text: string;
}

export interface Finding {
  path: string;
  line: number;
  id: string;
  class: PatternClass;
  text: string;
}

export interface Options {
  lang: Lang;
  json: boolean;
  files: string[];
}

type Json = Record<string, unknown>;
type Range = [number, number];

const PATTERNS_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../references/writing/patterns.json');

// What is not checked (REQ-5): inline code, URLs, quoted text and file paths. Fenced code is found by line.
const BEFORE_QUOTES = [
  /(`+)[^\n]*?\1/g,
  /https?:\/\/[\w\-.~:/?#@!$&'()*+,;=%[\]]*[\w\-~/#@$&*+=%]/g,
];
const AFTER_QUOTES = [
  /(?<![\w.@+~/-])[\w.@+~-]*(?:\/[\w.@+~-]*)+/g,
  /(?<![\w.@+~/-])[\w@+-]+(?:\.[\w@+-]+)*\.[a-z][a-z0-9]{0,7}(?!\w)/g,
];
const QUOTES: Array<[string, string]> = [['"', '"'], ['\u201c', '\u201d'], ['\u2018', '\u2019'], ['\u300c', '\u300d'], ['\u300e', '\u300f']];
// An ASCII single quote is also an apostrophe in English (don't, the team's), so only ko and ja treat it as a quote.
const ASCII_SINGLE: [string, string] = ["'", "'"];
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

export class UsageError extends Error {}

function isLang(value: string | null): value is Lang {
  return (LANGS as readonly (string | null)[]).includes(value);
}

export function parseArgs(argv: string[]): Options {
  let lang: string | null = null;
  let json = false;
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--json') json = true;
    else if (arg === '--lang') lang = argv[++i] ?? null;
    else if (arg === '-' || !arg.startsWith('-')) files.push(arg);
    else throw new UsageError(`unknown argument: ${arg}`);
  }
  if (!isLang(lang)) throw new UsageError(`--lang must be one of ${LANGS.join(', ')}`);
  return { lang, json, files };
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function need(ok: boolean, message: string): asserts ok {
  if (!ok) throw new UsageError(message);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function codeOf(err: unknown): string | undefined {
  return isObject(err) && typeof err.code === 'string' ? err.code : undefined;
}

export function compile(entry: unknown, where: string): Pattern {
  need(isObject(entry), `${where}: a pattern must be an object`);
  for (const key of ['id', 'class', 'regex', 'example']) {
    need(typeof entry[key] === 'string' && entry[key] !== '', `${where}: "${key}" must be a non-empty string`);
  }
  const id = entry.id as string;
  const cls = entry.class as string;
  const at = `${where} (${id})`;
  need((CLASSES as readonly string[]).includes(cls), `${at}: unknown class "${cls}"`);
  need(entry.flags === undefined || typeof entry.flags === 'string', `${at}: "flags" must be a string`);
  const isCount = cls === 'count';
  const threshold = entry.threshold;
  need(isCount === (threshold !== undefined), `${at}: only count patterns take a "threshold", and they need one`);
  need(!isCount || (Number.isInteger(threshold) && (threshold as number) >= 1), `${at}: "threshold" must be an integer of 1 or more`);
  let regex: RegExp;
  try {
    regex = new RegExp(entry.regex as string, `gu${(entry.flags as string | undefined) ?? ''}`);
  } catch (err) {
    throw new UsageError(`${at}: bad regex: ${messageOf(err)}`);
  }
  need(new RegExp(regex).test(entry.example as string), `${at}: "example" does not match the regex`);
  return { id, class: cls as PatternClass, threshold: threshold as number | undefined, regex };
}

// The patterns of one language from the parsed content of a patterns file; every language is checked, so a
// malformed entry anywhere is refused whichever language was asked for.
export function parsePatterns(data: unknown, lang: Lang): Pattern[] {
  need(isObject(data), 'patterns.json must be an object');
  const unknown = Object.keys(data).filter((key) => !isLang(key));
  need(unknown.length === 0, `patterns.json: unknown language key ${unknown[0]}`);
  const ids = new Set<string>();
  const byLang = {} as Record<Lang, Pattern[]>;
  for (const key of LANGS) {
    const list = data[key];
    need(Array.isArray(list), `patterns.json: "${key}" must be a list`);
    byLang[key] = list.map((entry: unknown, n: number) => {
      const pattern = compile(entry, `patterns.json ${key}[${n}]`);
      need(!ids.has(pattern.id), `patterns.json: duplicate id ${pattern.id}`);
      ids.add(pattern.id);
      return pattern;
    });
  }
  return byLang[lang];
}

export function loadPatterns(lang: Lang, file: string = PATTERNS_FILE): Pattern[] {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new UsageError(`cannot read ${file}: ${messageOf(err)}`);
  }
  return parsePatterns(data, lang);
}

// Standard input is read in chunks: readFileSync(0) fails with EAGAIN when a pipe holds more than its buffer
// and the writer is slower than the reader, and an uncaught error would exit 1, which reads as a failed check.
function readStdin(): string {
  const chunks: Buffer[] = [];
  const buffer = Buffer.alloc(1 << 16);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    let size: number;
    try {
      size = readSync(0, buffer, 0, buffer.length, null);
    } catch (err) {
      if (codeOf(err) === 'EAGAIN') {
        Atomics.wait(pause, 0, 0, 5);
        continue;
      }
      if (codeOf(err) === 'EOF') break;
      throw err;
    }
    if (size === 0) break;
    chunks.push(Buffer.from(buffer.subarray(0, size)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function readInputs(files: string[]): Input[] {
  if (files.length === 0) return [{ path: '-', text: readStdin() }];
  return files.map((path) => {
    try {
      return { path, text: path === '-' ? readStdin() : readFileSync(path, 'utf8') };
    } catch (err) {
      throw new UsageError(`cannot read ${path}: ${codeOf(err) ?? messageOf(err)}`);
    }
  });
}

function lineOf(starts: number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((starts[mid] as number) <= index) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

// Start and end offsets of the fenced code blocks, fence lines included; an unclosed fence runs to the end.
export function fencedRanges(text: string): Range[] {
  const ranges: Range[] = [];
  let open: { char: string; length: number; start: number } | null = null;
  let offset = 0;
  for (const line of text.split('\n')) {
    const fence = FENCE.exec(line.replace(/\r$/, ''));
    const marks = fence?.[1] ?? '';
    const rest = fence?.[2] ?? '';
    if (open === null && fence && !(marks[0] === '`' && rest.includes('`'))) {
      open = { char: marks[0] as string, length: marks.length, start: offset };
    } else if (open && fence && marks[0] === open.char && marks.length >= open.length && rest.trim() === '') {
      ranges.push([open.start, offset + line.length]);
      open = null;
    }
    offset += line.length + 1;
  }
  if (open) ranges.push([open.start, text.length]);
  return ranges;
}

// Start and end offsets of the quoted spans of one text. A span ends on its own line, so an unclosed mark
// hides nothing past its line. Each line is scanned once per kind of quote, and once a mark has no closing
// mark after it on the line, no later mark of that kind can have one either, so the scan is linear.
export function quotedRanges(text: string, lang: Lang): Range[] {
  const kinds = lang === 'en' ? QUOTES : [...QUOTES, ASCII_SINGLE];
  const ranges: Range[] = [];
  let lineStart = 0;
  while (lineStart <= text.length) {
    const newline = text.indexOf('\n', lineStart);
    const lineEnd = newline === -1 ? text.length : newline;
    const line = text.slice(lineStart, lineEnd);
    for (const [open, close] of kinds) {
      let from = 0;
      for (;;) {
        const start = line.indexOf(open, from);
        if (start === -1) break;
        const end = line.indexOf(close, start + 1);
        if (end === -1) break;
        ranges.push([lineStart + start, lineStart + end + 1]);
        from = end + 1;
      }
    }
    lineStart = lineEnd + 1;
  }
  return ranges;
}

// The text with every skipped part blanked out (same length, newlines kept, so lines stay right), and
// a flag per character saying it was skipped. A match that touches a skipped character is dropped.
export function mask(text: string, lang: Lang): { masked: string; skipped: Uint8Array } {
  const units = text.split('');
  const skipped = new Uint8Array(units.length);
  const hide = (start: number, end: number): void => {
    for (let i = start; i < end; i++) {
      if (units[i] !== '\n') units[i] = ' ';
      skipped[i] = 1;
    }
  };
  for (const [start, end] of fencedRanges(text)) hide(start, end);
  const hideAll = (regexes: RegExp[]): void => {
    for (const regex of regexes) for (const match of units.join('').matchAll(regex)) hide(match.index, match.index + match[0].length);
  };
  hideAll(BEFORE_QUOTES);
  for (const [start, end] of quotedRanges(units.join(''), lang)) hide(start, end);
  hideAll(AFTER_QUOTES);
  return { masked: units.join(''), skipped };
}

export function scan({ path, text }: Input, patterns: Pattern[], lang: Lang): Finding[] {
  const { masked, skipped } = mask(text, lang);
  const starts = lineStarts(text);
  const found: Array<Finding & { index: number }> = [];
  for (const pattern of patterns) {
    for (const match of masked.matchAll(pattern.regex)) {
      if (match[0] === '' || skipped.subarray(match.index, match.index + match[0].length).some(Boolean)) continue;
      const line = lineOf(starts, match.index);
      found.push({ index: match.index, path, line, id: pattern.id, class: pattern.class, text: match[0].replace(/\s+/g, ' ') });
    }
  }
  return found.sort((a, b) => a.index - b.index).map(({ index, ...finding }) => finding);
}

// A file fails on any hard match, or on a count pattern matching more than its threshold in that file.
export function fails(findings: Finding[], patterns: Pattern[]): boolean {
  const limits = new Map(patterns.filter((p) => p.class === 'count').map((p) => [p.id, p.threshold]));
  const counts = new Map<string, number>();
  for (const f of findings) counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
  return findings.some((f) => f.class === 'hard') || [...counts].some(([id, n]) => n > (limits.get(id) ?? Infinity));
}

// The findings of every input and whether the run failed (any file failing fails the run).
export function check(inputs: Input[], patterns: Pattern[], lang: Lang): { findings: Finding[]; failed: boolean } {
  const perFile = inputs.map((input) => scan(input, patterns, lang));
  return { findings: perFile.flat(), failed: perFile.some((list) => fails(list, patterns)) };
}

// What the CLI writes to stdout for a finished check.
export function render(lang: Lang, json: boolean, findings: Finding[], failed: boolean): string {
  if (json) return `${JSON.stringify({ lang, findings, failed })}\n`;
  return findings.map((f) => `${f.path}:${f.line} ${f.id} ${f.class} ${f.text}\n`).join('');
}

function main(argv: string[]): number {
  try {
    const opts = parseArgs(argv);
    const patterns = loadPatterns(opts.lang);
    const { findings, failed } = check(readInputs(opts.files), patterns, opts.lang);
    process.stdout.write(render(opts.lang, opts.json, findings, failed));
    return failed ? 1 : 0;
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    process.stderr.write(`prose-check: ${err.message}\n`);
    return 2;
  }
}

// True when this file is the program being run (import.meta.main needs Node 24.2; this form works on 22.18).
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) process.exitCode = main(process.argv.slice(2));

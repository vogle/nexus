#!/usr/bin/env node
// Nexus prose check: finds the machine-checkable writing patterns of one language in text.
//
//   prose-check.mjs --lang <ko|ja|en> [--json] [file...]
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
// Needs only Node: it reads the files it is given and patterns.json, makes no network call and
// writes nothing.

import { readFileSync, readSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const LANGS = ['ko', 'ja', 'en'];
const CLASSES = ['hard', 'count', 'judgment'];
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
const QUOTES = [['"', '"'], ['\u201c', '\u201d'], ['\u2018', '\u2019'], ['\u300c', '\u300d'], ['\u300e', '\u300f']];
// An ASCII single quote is also an apostrophe in English (don't, the team's), so only ko and ja treat it as a quote.
const ASCII_SINGLE = ["'", "'"];
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

class UsageError extends Error {}

function parseArgs(argv) {
  const opts = { lang: null, json: false, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--lang') opts.lang = argv[++i] ?? null;
    else if (arg === '-' || !arg.startsWith('-')) opts.files.push(arg);
    else throw new UsageError(`unknown argument: ${arg}`);
  }
  if (!LANGS.includes(opts.lang)) throw new UsageError(`--lang must be one of ${LANGS.join(', ')}`);
  return opts;
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function need(ok, message) {
  if (!ok) throw new UsageError(message);
}

function compile(entry, where) {
  need(isObject(entry), `${where}: a pattern must be an object`);
  for (const key of ['id', 'class', 'regex', 'example']) {
    need(typeof entry[key] === 'string' && entry[key] !== '', `${where}: "${key}" must be a non-empty string`);
  }
  const at = `${where} (${entry.id})`;
  need(CLASSES.includes(entry.class), `${at}: unknown class "${entry.class}"`);
  need(entry.flags === undefined || typeof entry.flags === 'string', `${at}: "flags" must be a string`);
  const isCount = entry.class === 'count';
  need(isCount === (entry.threshold !== undefined), `${at}: only count patterns take a "threshold", and they need one`);
  need(!isCount || (Number.isInteger(entry.threshold) && entry.threshold >= 1), `${at}: "threshold" must be an integer of 1 or more`);
  let regex;
  try {
    regex = new RegExp(entry.regex, `gu${entry.flags ?? ''}`);
  } catch (err) {
    throw new UsageError(`${at}: bad regex: ${err.message}`);
  }
  need(new RegExp(regex).test(entry.example), `${at}: "example" does not match the regex`);
  return { id: entry.id, class: entry.class, threshold: entry.threshold, regex };
}

function loadPatterns(lang) {
  let data;
  try {
    data = JSON.parse(readFileSync(PATTERNS_FILE, 'utf8'));
  } catch (err) {
    throw new UsageError(`cannot read ${PATTERNS_FILE}: ${err.message}`);
  }
  need(isObject(data), 'patterns.json must be an object');
  const unknown = Object.keys(data).filter((key) => !LANGS.includes(key));
  need(unknown.length === 0, `patterns.json: unknown language key ${unknown[0]}`);
  const ids = new Set();
  const byLang = {};
  for (const key of LANGS) {
    need(Array.isArray(data[key]), `patterns.json: "${key}" must be a list`);
    byLang[key] = data[key].map((entry, n) => {
      const pattern = compile(entry, `patterns.json ${key}[${n}]`);
      need(!ids.has(pattern.id), `patterns.json: duplicate id ${pattern.id}`);
      ids.add(pattern.id);
      return pattern;
    });
  }
  return byLang[lang];
}

// Standard input is read in chunks: readFileSync(0) fails with EAGAIN when a pipe holds more than its buffer
// and the writer is slower than the reader, and an uncaught error would exit 1, which reads as a failed check.
function readStdin() {
  const chunks = [];
  const buffer = Buffer.alloc(1 << 16);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    let size;
    try {
      size = readSync(0, buffer, 0, buffer.length, null);
    } catch (err) {
      if (err.code === 'EAGAIN') {
        Atomics.wait(pause, 0, 0, 5);
        continue;
      }
      if (err.code === 'EOF') break;
      throw err;
    }
    if (size === 0) break;
    chunks.push(Buffer.from(buffer.subarray(0, size)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function readInputs(files) {
  if (files.length === 0) return [{ path: '-', text: readStdin() }];
  return files.map((path) => {
    try {
      return { path, text: path === '-' ? readStdin() : readFileSync(path, 'utf8') };
    } catch (err) {
      throw new UsageError(`cannot read ${path}: ${err.code ?? err.message}`);
    }
  });
}

function lineOf(starts, index) {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (starts[mid] <= index) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

// Start and end offsets of the fenced code blocks, fence lines included; an unclosed fence runs to the end.
function fencedRanges(text) {
  const ranges = [];
  let open = null;
  let offset = 0;
  for (const line of text.split('\n')) {
    const fence = FENCE.exec(line.replace(/\r$/, ''));
    if (open === null && fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      open = { char: fence[1][0], length: fence[1].length, start: offset };
    } else if (open && fence && fence[1][0] === open.char && fence[1].length >= open.length && fence[2].trim() === '') {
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
function quotedRanges(text, lang) {
  const kinds = lang === 'en' ? QUOTES : [...QUOTES, ASCII_SINGLE];
  const ranges = [];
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
function mask(text, lang) {
  const units = text.split('');
  const skipped = new Uint8Array(units.length);
  const hide = (start, end) => {
    for (let i = start; i < end; i++) {
      if (units[i] !== '\n') units[i] = ' ';
      skipped[i] = 1;
    }
  };
  for (const [start, end] of fencedRanges(text)) hide(start, end);
  const hideAll = (regexes) => {
    for (const regex of regexes) for (const match of units.join('').matchAll(regex)) hide(match.index, match.index + match[0].length);
  };
  hideAll(BEFORE_QUOTES);
  for (const [start, end] of quotedRanges(units.join(''), lang)) hide(start, end);
  hideAll(AFTER_QUOTES);
  return { masked: units.join(''), skipped };
}

function scan({ path, text }, patterns, lang) {
  const { masked, skipped } = mask(text, lang);
  const starts = lineStarts(text);
  const found = [];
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
function fails(findings, patterns) {
  const limits = new Map(patterns.filter((p) => p.class === 'count').map((p) => [p.id, p.threshold]));
  const counts = new Map();
  for (const f of findings) counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
  return findings.some((f) => f.class === 'hard') || [...counts].some(([id, n]) => n > (limits.get(id) ?? Infinity));
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    const patterns = loadPatterns(opts.lang);
    const perFile = readInputs(opts.files).map((input) => scan(input, patterns, opts.lang));
    const findings = perFile.flat();
    const failed = perFile.some((list) => fails(list, patterns));
    if (opts.json) process.stdout.write(`${JSON.stringify({ lang: opts.lang, findings, failed })}\n`);
    else for (const f of findings) process.stdout.write(`${f.path}:${f.line} ${f.id} ${f.class} ${f.text}\n`);
    return failed ? 1 : 0;
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    process.stderr.write(`prose-check: ${err.message}\n`);
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));

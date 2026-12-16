#!/usr/bin/env node
// Nexus idea check: checks an idea brief and its evidence table.
//
//   brief-check.mts <folder> [--stale-months N] [--today YYYY-MM-DD] [--json]
//
// The folder `<ideas_dir>/<id>` holds brief.md (review writes the draft, research completes it) and evidence.md
// (the evidence table; research adds rows). The check reads both, makes no network call and writes nothing.
//
// Output: each gap as `<file>:<line>: <kind>: <message>`, then `note:` lines, then one summary line such as
// `brief-check: 2 premises, 3 questions (1 answered, 1 data gap, 1 for the user, 0 open), 8 evidence rows, 0 gaps`.
// With --json the output is one object {status, premises, questions: {total, answered, data_gap, for_the_user,
// open}, evidence_rows, gaps: [{file, line, kind, message}], notes}.
// Exit code: 0 when there is no gap, 1 when there is a gap, 2 for bad input (the reason goes to stderr and nothing
// is written to stdout). Needs only Node. A file over 5 MiB is bad input.
// Options: `--stale-months N` (1 to 1200, default 18) and `--today YYYY-MM-DD` (default: the current date) set the
// age at which a fact row is stale; `--json` prints the object above.
//
// brief.md
//   Front matter (a `---` block on the first line): `id` (a slug, `[a-z0-9][a-z0-9-]{0,63}`), `status` (`reviewed`
//   after review, `researched` after research), `premises` (`confirmed <YYYY-MM-DD>, by user`, empty or absent until
//   the user confirms the premises) and `approved` (`<YYYY-MM-DD>, by user`, empty or absent until the user approves
//   the brief). A value that is set must be exactly that form (lower case key, single spaces, nothing else).
//   Sections: these level-2 headings, written exactly so, each once and in this order:
//     Bottom line, Problem, Target user and wedge, Status quo, Premises, Evidence for,
//     Counter-evidence, Judgements, Open questions, Riskiest assumption and test, For the design.
//   Each needs some text. A heading that looks like one of them but is written otherwise (another case, a colon, a
//   typo, another level) is a `bad-heading` gap; it still opens that section when the section has no heading of its
//   own. A level-2 heading that is none of them is an `extra-section` gap.
//   Bottom line: the first line reads `Kill`, `Continue` or `Pivot`, ` — `, a date, `. Test: <text>`; while the
//   status is `reviewed` it may read `Not decided — <date>. Needs: <text>` instead.
//   Premises: bullets `- P-<n> (user): <text>` or `- P-<n> (proposal: <reason>): <text>` (no `)` in the reason).
//   Open questions: bullets `- Q-<n>: <question> — <status>` where the status is `answered [E-<n>] [E-<n>]`,
//   `DATA GAP: <why>; closest proxy: <text>` (it may cite evidence), `for the user: <what to ask or do>` or `open`
//   (only while the status is `reviewed`). The cited rows of `answered` are rows for that question.
//   Citations: `[E-<n>]` in any section. An id that is not in evidence.md is `unknown-evidence`. In status
//   `researched` every bullet of Evidence for, Counter-evidence and Judgements cites at least one row.
//   Notes (not gaps): a fact row no `[E-<n>]` cites, a contested row that Counter-evidence does not cite,
//   unconfirmed premises while the status is `reviewed`, a researched brief that is not approved, and a likelihood
//   word in Judgements other than the seven probability terms (almost no chance, very unlikely, unlikely, roughly
//   even chance, likely, very likely, almost certain), such as probably, maybe, might or could well.
//
// evidence.md
//   One table, with these columns in this order (names matched without regard to case or spacing, the separator
//   line after the header): id, claim, kind, source, tier, date, confidence, question. Rows start and end with `|`,
//   a `|` inside a cell is written `\|`. A second table, a row after the table has ended, or a line that starts
//   with `|` and does not end with `|` (outside fenced code, in either file) is bad input. The table may hold only
//   the header while the status is `reviewed`.
//   id: `E-<n>`, unique.  kind: fact, estimate, assumption or opinion.  source: an http(s) URL, `user`, `not found`,
//   or `Estimate: <arithmetic>`.  tier: 1 (primary), 2 (curated secondary) or 3 (community) for a URL, empty for the
//   other sources.  date: the date of the data, YYYY, YYYY-MM or YYYY-MM-DD, not after today.  confidence:
//   established, likely, emerging, contested or speculative.  question: `Q-<n>` or `P-<n>` of the brief.
//   A fact needs a URL or `user`; `not found` is allowed for an assumption and for a row of a question marked DATA
//   GAP. An estimate needs `Estimate:` and arithmetic: a number, an operator (×, *, /, +, = anywhere; x between
//   digits or blanks; - between blanks) and a later number; words may stand between them. A date (2026-03) or a
//   year range (2024-2026) is one number, not arithmetic.
//   A tier 3 row may be emerging, contested or speculative only. Only a fact can be `established`: it needs a URL
//   of tier 1 or 2 and, among the fact rows of its question, tier 1 or 2 URLs on at least two sites (the host,
//   lower case, without a trailing dot or a leading `www.`). Rows that corroborate each other state the same claim
//   and answer the same question; the check counts sites, the reviewer agent compares the claims. A fact older
//   than the stale months is stale unless it is contested or speculative.
//
// Gaps (exit 1). The kinds, as they appear in the output:
//   `front-matter`            a front matter value that is missing or in another form (id, status, premises,
//                             approved).
//   `premises-unconfirmed`    status researched and `premises` empty or absent.
//   `bad-heading`             a heading that looks like a section heading but is not written exactly.
//   `missing-section`         a section that is not there.
//   `section-order`           a section that comes after one that follows it.
//   `duplicate-section`       a section given twice (the second one is shown).
//   `extra-section`           a level-2 heading that is not a section.
//   `empty-section`           a section with no text.
//   `bad-bottom-line`         a bottom line in another form, or `Not decided` in a researched brief.
//   `no-premises`             the Premises section holds no premise.
//   `bad-premise`             a bullet in Premises that is not in the form.
//   `bad-question`            a bullet in Open questions that is not in the form, or an evidence row whose question
//                             cell is not `Q-<n>` or `P-<n>`.
//   `duplicate-id`            an id (P, Q or E) used twice (the second one is shown).
//   `unknown-question`        a Q or P id (in an evidence row, or in `Needs:`) that the brief does not have.
//   `unknown-evidence`        a `[E-<n>]` that evidence.md does not have.
//   `bad-citation`            a bracket that looks like a citation but is not `[E-<n>]`.
//   `uncited-claim`           status researched: a bullet of Evidence for, Counter-evidence or Judgements with no
//                             citation.
//   `open-question`           a question with status `open` in a researched brief.
//   `answer-mismatch`         an `answered` question that cites a row made for another question.
//   `bad-evidence-id`         an evidence id that is not `E-<n>`.
//   `empty-claim`             an evidence row with no claim.
//   `bad-kind`                a kind that is not fact, estimate, assumption or opinion.
//   `bad-source`              a source in another form, or `not found` where it is not allowed.
//   `fact-no-source`          a fact with no URL and not `user`.
//   `estimate-no-arithmetic`  an `Estimate:` source with no arithmetic.
//   `bad-tier`                a URL with no tier 1 to 3, a tier on another source, or a tier that is not 1 to 3.
//   `bad-date`                a date that is not YYYY, YYYY-MM or YYYY-MM-DD, or that is after today.
//   `bad-confidence`          a confidence that is not one of the five.
//   `tier-confidence`         a tier 3 row that is established or likely.
//   `established-support`     an established row that is not a fact, has no tier 1 or 2 URL, or lacks two such sites for its question.
//   `stale`                   a fact older than the stale months that is not contested or speculative.

import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type Gap = { file: string; line: number; kind: string; message: string };
export type QuestionKind = 'open' | 'answered' | 'data_gap' | 'for_the_user';
export type Counts = { total: number; answered: number; data_gap: number; for_the_user: number; open: number };
export type Report = {
  status: string | null; premises: number; questions: Counts; evidence_rows: number; gaps: Gap[]; notes: string[];
};
export type RunResult = { code: number; stdout: string; stderr: string };
type Add = (line: number, kind: string, message: string) => void;
type Options = { folder: string; json: boolean; staleMonths: number; today: number };
type Row = { line: number; cells: Record<string, string> };
type Table = { headerLine: number; rows: Row[] };
type FrontValue = { value: string; line: number };
type Front = { values: Map<string, FrontValue>; end: number };
type BodyLine = { text: string; n: number };
type Heading = { level: number; line: number; text: string; section?: string | undefined; duplicate?: boolean };
type Section = { line: number; body: BodyLine[] };
type Bullet = { line: number; text: string };
type Stage = 'reviewed' | 'researched';
type FrontInfo = { stage: Stage | null; statusLine: number; premises: 'empty' | 'ok' | 'bad'; approved: 'empty' | 'ok' | 'bad' };
type Question = { line: number; kind: QuestionKind; ids: string[] };
type Source = { type: 'user' | 'not found' | 'estimate' | 'url' | 'bad'; body?: string; host?: string };
type EvidenceRow = { line: number; cells: Record<string, string>; id: string | null; source: Source };
type Period = { start: number; end: number };
type BriefInfo = {
  info: FrontInfo; premises: Map<string, number>; questions: Map<string, Question>; counterCited: Set<string>; start: number;
};

const MAX_BYTES = 5 * 1024 * 1024;
const FILES = { brief: 'brief.md', evidence: 'evidence.md' } as const;
const SECTIONS = [
  'Bottom line', 'Problem', 'Target user and wedge', 'Status quo', 'Premises', 'Evidence for', 'Counter-evidence',
  'Judgements', 'Open questions', 'Riskiest assumption and test', 'For the design',
];
const CITING_SECTIONS = ['Evidence for', 'Counter-evidence', 'Judgements'];
const COLUMNS = ['id', 'claim', 'kind', 'source', 'tier', 'date', 'confidence', 'question'];
const KINDS: readonly string[] = ['fact', 'estimate', 'assumption', 'opinion'];
const CONFIDENCES: readonly string[] = ['established', 'likely', 'emerging', 'contested', 'speculative'];
const STATUSES: readonly string[] = ['reviewed', 'researched'];
const DEFAULT_STALE_MONTHS = 18;
const MAX_STALE_MONTHS = 1200;
const MIN_YEAR = 1900;
const TERMS = 'almost no chance, very unlikely, unlikely, roughly even chance, likely, very likely, almost certain';

const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATA_DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const PREMISES_LINE = /^premises: confirmed (\d{4}-\d{2}-\d{2}), by user$/;
const APPROVED_LINE = /^approved: (\d{4}-\d{2}-\d{2}), by user$/;
const VERDICT = /^(?:Kill|Continue|Pivot) — (\d{4}-\d{2}-\d{2})\. Test: (\S.*)$/;
const UNDECIDED = /^Not decided — (\d{4}-\d{2}-\d{2})\. Needs: (\S.*)$/;
const BULLET = /^[-*][ \t]+(\S.*)$/;
const PREMISE = /^(P-[1-9]\d{0,8}) \((?:user|proposal: [^()]+)\): (\S.*)$/;
const QUESTION = /^(Q-[1-9]\d{0,8}): (\S.*)$/;
const STATUS_START = /(?:answered \[|DATA GAP:|for the user:|open$)/y;
const ANSWERED = /^answered((?: \[E-[1-9]\d{0,8}\])+)$/;
const EVIDENCE_ID = /^E-[1-9]\d{0,8}$/;
const QUESTION_REF = /^[QP]-[1-9]\d{0,8}$/;
const CITATION = /\[(E-[1-9]\d{0,8})\]/g;
const CITATION_LIKE = /\[([Ee][- ]?\d[^[\]]{0,40})\]/g;
const QUESTION_MENTION = /\bQ-[1-9]\d{0,8}\b/g;
// An operator of an estimate: × * / + = anywhere, x between digits or blanks, and - between blanks.
const OPERATOR = /×|\*|\/|\+|=|(?<![^\d\s])x(?![^\d\s])|(?<=\s)-(?=\s)/g;
// A date (2026-03, 2026/03/15) or a year range (2024-2026) is one number, not arithmetic.
const DATE_LIKE = /\b\d{4}[-/]\d{1,2}(?:[-/]\d{1,2})?\b|\b\d{4}-\d{4}\b/g;
const HEDGES = new RegExp('\\b(?:probably|probable|maybe|might|perhaps|possibly|could well|most likely|highly likely|'
  + 'highly unlikely|quite likely|quite unlikely|fairly likely|fairly unlikely|somewhat likely|somewhat unlikely|'
  + 'odds are|bound to|sure to)\\b', 'gi');

class UsageError extends Error {}

function errorCode(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code ?? (err instanceof Error ? err.message : String(err));
}

function shorten(text: string, length = 60): string {
  return text.length > length ? `${text.slice(0, length)}...` : text;
}

function plural(count: number, word: string, many = `${word}s`): string {
  return `${count} ${count === 1 ? word : many}`;
}

function parseArgs(argv: string[]): Options {
  let folder: string | null = null;
  let json = false;
  let staleMonths = DEFAULT_STALE_MONTHS;
  let today: number | null = null;
  const usage = 'usage: brief-check.mts <folder> [--stale-months N] [--today YYYY-MM-DD] [--json]';
  const seen = new Set<string>();
  const once = (name: string): void => {
    if (seen.has(name)) throw new UsageError(`give ${name} once`);
    seen.add(name);
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      once(arg);
      json = true;
    } else if (arg === '--stale-months') {
      once(arg);
      const value = argv[++i];
      if (value === undefined || !/^[1-9]\d{0,3}$/.test(value) || Number(value) > MAX_STALE_MONTHS) {
        throw new UsageError(`--stale-months needs a whole number from 1 to ${MAX_STALE_MONTHS}`);
      }
      staleMonths = Number(value);
    } else if (arg === '--today') {
      once(arg);
      const value = argv[++i];
      const day = value === undefined ? null : parseDay(value);
      if (day === null) throw new UsageError('--today needs a date such as 2026-12-15');
      today = day;
    } else if (arg.startsWith('-')) {
      throw new UsageError(`unknown argument: ${arg}`);
    } else if (folder === null) {
      folder = arg;
    } else {
      throw new UsageError('give one folder');
    }
  }
  if (folder === null) throw new UsageError(usage);
  if (today === null) {
    const now = new Date();
    today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return { folder, json, staleMonths, today };
}

function readLines(folder: string, name: string): string[] {
  const path = join(folder, name);
  try {
    const info = statSync(path);
    if (!info.isFile()) throw new UsageError(`cannot read ${path}: not a file`);
    if (info.size > MAX_BYTES) throw new UsageError(`${path} is too large (over 5 MiB)`);
    return readFileSync(path, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
  } catch (err) {
    if (err instanceof UsageError) throw err;
    throw new UsageError(`cannot read ${path}: ${errorCode(err)}`);
  }
}

// One flag per line: true for the lines of a fenced code block, fence lines included; an unclosed fence runs on.
function fencedLines(lines: string[]): boolean[] {
  let open: { char: string; length: number } | null = null;
  return lines.map((line) => {
    const fence = FENCE.exec(line);
    if (open === null) {
      if (fence && !(fence[1]![0] === '`' && fence[2]!.includes('`'))) {
        open = { char: fence[1]![0]!, length: fence[1]!.length };
        return true;
      }
      return false;
    }
    if (fence && fence[1]![0] === open.char && fence[1]!.length >= open.length && fence[2]!.trim() === '') open = null;
    return true;
  });
}

function isRow(line: string): boolean {
  const text = line.trim();
  return text.length >= 2 && text.startsWith('|') && text.endsWith('|') && !text.endsWith('\\|');
}

function splitCells(line: string): string[] {
  const body = line.trim().slice(1, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\' && body[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (body[i] === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += body[i];
    }
  }
  return [...cells, cell.trim()];
}

function isSeparator(line: string): boolean {
  return isRow(line) && splitCells(line).every((cell) => /^:?-+:?$/.test(cell));
}

// A line that starts with `|` and is not a whole row would end a table and drop the row without a word.
function refuseOpenRows(lines: string[], fenced: boolean[], file: string): void {
  const open = lines.findIndex((line, n) => !fenced[n] && line.trim().startsWith('|') && !isRow(line));
  if (open !== -1) {
    throw new UsageError(`${file}:${open + 1}: a line that starts with | must also end with | (a | inside a cell is written \\|)`);
  }
}

// The one table outside fenced code: {headerLine, rows: [{line, cells: {<column>: text}}]}.
function readTable(lines: string[], fenced: boolean[], file: string, columns: readonly string[]): Table {
  refuseOpenRows(lines, fenced, file);
  const start = lines.findIndex((line, n) => !fenced[n] && isRow(line));
  if (start === -1) throw new UsageError(`${file}: no table found`);
  const header = splitCells(lines[start]!).map((cell) => cell.toLowerCase().replace(/\s+/g, ' ').trim());
  if (header.join('|') !== columns.join('|')) {
    throw new UsageError(`${file}:${start + 1}: the header must be exactly | ${columns.join(' | ')} |`);
  }
  if (!lines[start + 1] || !isSeparator(lines[start + 1])) {
    throw new UsageError(`${file}:${start + 2}: the header must be followed by a separator line such as | --- | --- |`);
  }
  const rows: Row[] = [];
  let n = start + 2;
  for (; n < lines.length && isRow(lines[n]!); n++) {
    const values = splitCells(lines[n]!);
    if (values.length !== columns.length) {
      throw new UsageError(`${file}:${n + 1}: expected ${columns.length} cells, found ${values.length}`);
    }
    rows.push({ line: n + 1, cells: Object.fromEntries(columns.map((column, i) => [column, values[i]!])) });
  }
  const stray = lines.findIndex((line, i) => i >= n && !fenced[i] && isRow(line));
  if (stray !== -1) {
    throw new UsageError(`${file}:${stray + 1}: a table row after the first table has ended; `
      + 'the file must hold one table, with no blank line between its rows');
  }
  return { headerLine: start + 1, rows };
}

// The front matter block on the first line: {values: Map<key, {value, line}>, end: index of the closing line}.
function readFrontMatter(lines: string[], file: string): Front {
  if (lines[0]!.trim() !== '---') throw new UsageError(`${file}:1: the file must start with a front matter block (a --- line)`);
  const values = new Map<string, FrontValue>();
  for (let i = 1; i < lines.length; i++) {
    const text = lines[i]!.trim();
    if (text === '---') return { values, end: i };
    if (text === '' || text.startsWith('#')) continue;
    const colon = text.indexOf(':');
    const key = colon > 0 ? text.slice(0, colon).trim().toLowerCase() : '';
    if (!/^[a-z][a-z0-9_-]*$/.test(key)) throw new UsageError(`${file}:${i + 1}: a front matter line must read "key: value"`);
    if (values.has(key)) throw new UsageError(`${file}:${i + 1}: the front matter key "${key}" is given twice`);
    values.set(key, { value: text.slice(colon + 1).trim(), line: i + 1 });
  }
  throw new UsageError(`${file}: the front matter block is not closed (no second --- line)`);
}

// Dates are counted as UTC milliseconds. A year before 1900 is refused (Date.UTC reads 0 to 99 as 1900 to 1999).
function parseDay(text: string): number | null {
  const match = DATE.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < MIN_YEAR || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  return Date.UTC(year, month - 1, day);
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// {start, end} (UTC milliseconds, the first and the last day of the period) of YYYY, YYYY-MM or YYYY-MM-DD, or null.
function parseDataDate(text: string): Period | null {
  const match = DATA_DATE.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = match[2] === undefined ? null : Number(match[2]);
  const day = match[3] === undefined ? null : Number(match[3]);
  if (year < MIN_YEAR || (month !== null && (month < 1 || month > 12))) return null;
  if (day !== null && (day < 1 || day > daysIn(year, month!))) return null;
  if (month === null) return { start: Date.UTC(year, 0, 1), end: Date.UTC(year, 11, 31) };
  if (day === null) return { start: Date.UTC(year, month - 1, 1), end: Date.UTC(year, month - 1, daysIn(year, month)) };
  return { start: Date.UTC(year, month - 1, day), end: Date.UTC(year, month - 1, day) };
}

// The day `months` months before `today`, the day of the month kept as far as the month allows.
function monthsBefore(today: number, months: number): number {
  const date = new Date(today);
  const total = date.getUTCFullYear() * 12 + date.getUTCMonth() - months;
  const year = Math.floor(total / 12);
  const month = total - year * 12 + 1;
  return Date.UTC(year, month - 1, Math.min(date.getUTCDate(), daysIn(year, month)));
}

function headingLevel(line: string): number {
  let level = 0;
  while (level < 6 && line[level] === '#') level++;
  return level > 0 && (line[level] === ' ' || line[level] === '\t') ? level : 0;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const SECTION_KEYS = SECTIONS.map((name) => ({ name, key: normalize(name) }));

// The edit distance of two short strings, or `limit + 1` when it is over `limit`.
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row.push(Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    previous = row;
  }
  return previous[b.length]!;
}

// The section a heading looks like but is not exactly: the same letters in another form, or (levels 1 and 2 only)
// within two letters of a section name. null when it looks like none.
function lookalikeSection(text: string, level: number): string | null {
  const key = normalize(text.slice(0, 120));
  if (key === '' || key.length > 60) return null;
  const same = SECTION_KEYS.find((section) => section.key === key);
  if (same) return same.name;
  if (level > 2) return null;
  const close = SECTION_KEYS.filter((section) => distance(key, section.key, 2) <= 2);
  return close.length === 1 ? close[0]!.name : null;
}

// The sections of brief.md: Map<name, {line, body: [{text, n}]}> for the sections that have a heading, and the
// section gaps. A body runs to the next heading of level 1 or 2 or the next heading that opens a section.
function readSections(lines: string[], fenced: boolean[], from: number, add: Add): { sections: Map<string, Section>; opening: Heading[] } {
  const headings: Heading[] = [];
  for (let i = from; i < lines.length; i++) {
    const level = fenced[i] ? 0 : headingLevel(lines[i]);
    if (level > 0) headings.push({ level, line: i + 1, text: lines[i]!.slice(level).trim() });
  }
  const exact = new Set(headings.filter((h) => h.level === 2 && SECTIONS.includes(h.text)).map((h) => h.text));
  const opened = new Set<string>();
  const opening: Heading[] = [];
  for (const h of headings) {
    if (h.level === 2 && SECTIONS.includes(h.text)) {
      h.section = h.text;
    } else {
      const like = lookalikeSection(h.text, h.level);
      if (like !== null) {
        add(h.line, 'bad-heading', `"${shorten(lines[h.line - 1]!.trim())}" looks like the section "${like}"; write it exactly as "## ${like}"`);
        if (!exact.has(like) && !opened.has(like)) h.section = like;
      } else if (h.level === 2) {
        add(h.line, 'extra-section', `"${shorten(h.text)}" is not a section of the brief (sections: ${SECTIONS.join(', ')})`);
      }
    }
    if (h.section !== undefined) {
      if (opened.has(h.section)) {
        add(h.line, 'duplicate-section', `the section "${h.section}" is given more than once`);
        h.section = undefined;
        h.duplicate = true;
      } else {
        opened.add(h.section);
        opening.push(h);
      }
    }
  }
  const stops = headings.filter((h) => h.level <= 2 || h.section !== undefined || h.duplicate === true).map((h) => h.line);
  const sections = new Map<string, Section>();
  for (const h of opening) {
    const next = stops.find((line) => line > h.line) ?? lines.length + 1;
    const body: BodyLine[] = [];
    for (let n = h.line + 1; n < next; n++) if (!fenced[n - 1]) body.push({ text: lines[n - 1]!, n });
    sections.set(h.section!, { line: h.line, body });
  }
  return { sections, opening };
}

function checkSectionShape(sections: Map<string, Section>, opening: Heading[], endLine: number, add: Add): void {
  for (const name of SECTIONS) {
    if (!sections.has(name)) add(endLine, 'missing-section', `the brief has no "## ${name}" section`);
  }
  let highest = -1;
  for (const h of opening) {
    const index = SECTIONS.indexOf(h.section!);
    if (index < highest) {
      add(h.line, 'section-order', `"${h.section}" must come before "${SECTIONS[highest]}"`);
      break;
    }
    highest = index;
  }
  for (const [name, section] of sections) {
    if (section.body.every((entry) => entry.text.trim() === '')) add(section.line, 'empty-section', `the section "${name}" has no text`);
  }
}

// The bullets of a section body: [{line, text}], the text of a bullet joined with the lines that continue it.
function bulletsOf(section: Section): Bullet[] {
  const items: Bullet[] = [];
  let current: Bullet | null = null;
  for (const { text, n } of section.body) {
    const bullet = text[0] === ' ' || text[0] === '\t' ? null : BULLET.exec(text);
    if (bullet) {
      current = { line: n, text: bullet[1]!.trim() };
      items.push(current);
    } else if (text.trim() === '') {
      current = null;
    } else if (current !== null) {
      current.text += ` ${text.trim()}`;
    }
  }
  return items;
}

function checkFrontMatter(front: Front, lines: string[], add: Add): FrontInfo {
  const value = (key: string): FrontValue => front.values.get(key) ?? { value: '', line: 1 };
  const id = value('id');
  if (!SLUG.test(id.value)) add(id.line, 'front-matter', `id must be a slug such as team-standup-bot (lowercase letters, digits and dashes, up to 64 characters), not "${shorten(id.value)}"`);
  const status = value('status');
  const stage = STATUSES.includes(status.value) ? (status.value as Stage) : null;
  if (stage === null) add(status.line, 'front-matter', `status must be reviewed or researched, not "${shorten(status.value)}"`);
  const dated = (key: string, pattern: RegExp, form: string): 'empty' | 'ok' | 'bad' => {
    const entry = value(key);
    if (entry.value === '') return 'empty';
    const match = pattern.exec(lines[entry.line - 1]!);
    if (match && parseDay(match[1]!) !== null) return 'ok';
    add(entry.line, 'front-matter', `${key} must read exactly "${form}" (lower case, single spaces, a real date, no other text), not "${shorten(lines[entry.line - 1]!.trim())}"`);
    return 'bad';
  };
  return {
    stage,
    statusLine: status.line,
    premises: dated('premises', PREMISES_LINE, 'premises: confirmed <YYYY-MM-DD>, by user'),
    approved: dated('approved', APPROVED_LINE, 'approved: <YYYY-MM-DD>, by user'),
  };
}

function checkBottomLine(section: Section, stage: Stage | null, add: Add): { needs: { id: string; line: number }[] } {
  const first = section.body.find((entry) => entry.text.trim() !== '');
  if (!first) return { needs: [] };
  const text = first.text.trim();
  const verdict = VERDICT.exec(text);
  const undecided = UNDECIDED.exec(text);
  if (verdict && parseDay(verdict[1]!) !== null) return { needs: [] };
  if (undecided && parseDay(undecided[1]!) !== null) {
    if (stage === 'researched') {
      add(first.n, 'bad-bottom-line', 'a researched brief needs a verdict (Kill, Continue or Pivot), not "Not decided"');
      return { needs: [] };
    }
    return { needs: [...undecided[2]!.matchAll(QUESTION_MENTION)].map((m) => ({ id: m[0], line: first.n })) };
  }
  add(first.n, 'bad-bottom-line', `the bottom line must read "<Kill|Continue|Pivot> — <YYYY-MM-DD>. Test: <text>" (or "Not decided — <YYYY-MM-DD>. Needs: <text>" while reviewed), not "${shorten(text)}"`);
  return { needs: [] };
}

function checkPremises(section: Section, add: Add): Map<string, number> {
  const premises = new Map<string, number>();
  for (const item of bulletsOf(section)) {
    const match = PREMISE.exec(item.text);
    if (!match) {
      add(item.line, 'bad-premise', `a premise must read "- P-<n> (user): <text>" or "- P-<n> (proposal: <reason>): <text>", not "${shorten(item.text)}"`);
    } else if (premises.has(match[1]!)) {
      add(item.line, 'duplicate-id', `premise ${match[1]} is used more than once`);
    } else {
      premises.set(match[1]!, item.line);
    }
  }
  const written = !section.body.every((entry) => entry.text.trim() === '');
  if (premises.size === 0 && written && bulletsOf(section).length === 0) {
    add(section.line, 'no-premises', 'the Premises section holds no premise ("- P-<n> (user): <text>")');
  }
  return premises;
}

// Splits `<question> — <status>` at the first " — " that a status starts after.
function splitStatus(rest: string): { question: string; status: string } | null {
  let at = rest.indexOf(' — ');
  while (at !== -1) {
    STATUS_START.lastIndex = at + 3;
    if (STATUS_START.test(rest)) return { question: rest.slice(0, at).trim(), status: rest.slice(at + 3).trim() };
    at = rest.indexOf(' — ', at + 1);
  }
  return null;
}

function parseStatus(status: string): { kind: QuestionKind; ids: string[] } | null {
  if (status === 'open') return { kind: 'open', ids: [] };
  const answered = ANSWERED.exec(status);
  if (answered) return { kind: 'answered', ids: [...answered[1]!.matchAll(/E-\d+/g)].map((m) => m[0]) };
  if (status.startsWith('DATA GAP: ')) {
    const rest = status.slice('DATA GAP: '.length);
    const at = rest.indexOf('; closest proxy: ');
    if (at > 0 && rest.slice(0, at).trim() !== '') {
      return { kind: 'data_gap', ids: [] };
    }
  }
  if (status.startsWith('for the user: ') && status.slice('for the user: '.length).trim() !== '') {
    return { kind: 'for_the_user', ids: [] };
  }
  return null;
}

const QUESTION_FORM = '"- Q-<n>: <question> — <status>", the status being "answered [E-<n>]", "DATA GAP: <why>; closest proxy: <text>", "for the user: <what to do>" or "open"';

function checkQuestions(section: Section, stage: Stage | null, add: Add): Map<string, Question> {
  const questions = new Map<string, Question>();
  for (const item of bulletsOf(section)) {
    const head = QUESTION.exec(item.text);
    const split = head ? splitStatus(head[2]!) : null;
    const status = split && split.question !== '' ? parseStatus(split.status) : null;
    if (!head || status === null) {
      add(item.line, 'bad-question', `a question must read ${QUESTION_FORM}; not "${shorten(item.text)}"`);
      continue;
    }
    if (questions.has(head[1]!)) {
      add(item.line, 'duplicate-id', `question ${head[1]} is used more than once`);
      continue;
    }
    questions.set(head[1]!, { line: item.line, kind: status.kind, ids: status.ids });
    if (status.kind === 'open' && stage === 'researched') {
      add(item.line, 'open-question', `${head[1]} is still open: a researched brief answers it, marks it DATA GAP or leaves it for the user`);
    }
  }
  return questions;
}

// Every [E-<n>] of the brief body outside fenced code: {cited: Set, byLine: Map<line, ids>}, with the gaps of the
// citations that are not in their form or that evidence.md does not have.
function checkCitations(lines: string[], fenced: boolean[], from: number, evidenceIds: Set<string>, add: Add): Set<string> {
  const cited = new Set<string>();
  for (let i = from; i < lines.length; i++) {
    if (fenced[i]) continue;
    for (const match of lines[i]!.matchAll(CITATION)) {
      cited.add(match[1]!);
      if (!evidenceIds.has(match[1]!)) add(i + 1, 'unknown-evidence', `${match[1]} is not a row of evidence.md`);
    }
    for (const match of lines[i]!.matchAll(CITATION_LIKE)) {
      if (!EVIDENCE_ID.test(match[1]!)) add(i + 1, 'bad-citation', `"[${shorten(match[1]!, 30)}]" is not a citation; write [E-<n>] with n from 1 and one id in each bracket`);
    }
  }
  return cited;
}

function checkCitedBullets(sections: Map<string, Section>, stage: Stage | null, add: Add): void {
  if (stage !== 'researched') return;
  for (const name of CITING_SECTIONS) {
    const section = sections.get(name);
    if (!section) continue;
    for (const item of bulletsOf(section)) {
      if (!new RegExp(CITATION.source).test(item.text)) add(item.line, 'uncited-claim', `a bullet of "${name}" cites no evidence row ([E-<n>])`);
    }
  }
}

function judgementNotes(section: Section, notes: string[]): void {
  for (const { text, n } of section.body) {
    const words = new Set([...text.matchAll(HEDGES)].map((match) => match[0].toLowerCase()));
    for (const word of words) {
      notes.push(`${FILES.brief}:${n}: "${word}" is not one of the seven probability terms (${TERMS}); use a term or say what is not known`);
    }
  }
}

function citedIn(section: Section | undefined): Set<string> {
  return new Set(section ? section.body.flatMap(({ text }) => [...text.matchAll(CITATION)].map((m) => m[1]!)) : []);
}

function checkBrief(lines: string[], fenced: boolean[], add: Add, notes: string[]): BriefInfo {
  const file = FILES.brief;
  refuseOpenRows(lines, fenced, file);
  const front = readFrontMatter(lines, file);
  const info = checkFrontMatter(front, lines, add);
  const { sections, opening } = readSections(lines, fenced, front.end + 1, add);
  checkSectionShape(sections, opening, front.end + 1, add);
  const stage = info.stage;
  if (info.premises === 'empty') {
    if (stage === 'researched') add(front.values.get('premises')?.line ?? 1, 'premises-unconfirmed', 'a researched brief needs "premises: confirmed <YYYY-MM-DD>, by user" in the front matter: research starts only after the user confirms the premises');
    else if (stage === 'reviewed') notes.push(`${file}:1: the premises are not confirmed yet (premises: is empty or missing)`);
  }
  if (stage === 'researched' && info.approved === 'empty') notes.push(`${file}:1: the brief is not approved yet (approved: is empty or missing); arch takes only an approved brief`);
  if (stage === 'reviewed' && info.approved === 'ok') notes.push(`${file}:${front.values.get('approved')!.line}: the brief is approved but its status is still reviewed`);
  const bottom = sections.has('Bottom line') ? checkBottomLine(sections.get('Bottom line')!, stage, add) : { needs: [] };
  const premises = sections.has('Premises') ? checkPremises(sections.get('Premises')!, add) : new Map<string, number>();
  const questions = sections.has('Open questions') ? checkQuestions(sections.get('Open questions')!, stage, add) : new Map<string, Question>();
  for (const need of bottom.needs) {
    if (!questions.has(need.id)) add(need.line, 'unknown-question', `${need.id} in "Needs:" is not a question of the brief`);
  }
  const judgements = sections.get('Judgements');
  if (judgements) judgementNotes(judgements, notes);
  checkCitedBullets(sections, stage, add);
  return { info, premises, questions, counterCited: citedIn(sections.get('Counter-evidence')), start: front.end + 1 };
}

function checkAnswers(questions: Map<string, Question>, rows: EvidenceRow[], add: Add): void {
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const [id, question] of questions) {
    if (question.kind !== 'answered') continue;
    for (const eid of question.ids) {
      const row = byId.get(eid);
      if (row && row.cells.question !== id) {
        add(question.line, 'answer-mismatch', `${id} cites ${eid}, which is a row for ${row.cells.question || 'no question'}, not for ${id}`);
      }
    }
  }
}

function sourceOf(text: string): Source {
  if (text === 'user' || text === 'not found') return { type: text };
  if (text.startsWith('Estimate:')) return { type: 'estimate', body: text.slice('Estimate:'.length).trim() };
  if (/^https?:\/\/\S+$/i.test(text)) {
    try {
      const url = new URL(text);
      if (url.hostname !== '' && url.username === '' && url.password === '') {
        return { type: 'url', host: url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '') };
      }
    } catch {
      return { type: 'bad' };
    }
  }
  return { type: 'bad' };
}

function parseRows(table: Table, add: Add): EvidenceRow[] {
  const seen = new Set<string>();
  const rows: EvidenceRow[] = [];
  for (const { line, cells } of table.rows) {
    const row: EvidenceRow = { line, cells, id: null, source: sourceOf(cells.source!) };
    if (!EVIDENCE_ID.test(cells.id!)) {
      add(line, 'bad-evidence-id', `the id "${shorten(cells.id!)}" must be E-<n> with n from 1`);
    } else if (seen.has(cells.id!)) {
      add(line, 'duplicate-id', `evidence row ${cells.id} is used more than once`);
    } else {
      seen.add(cells.id!);
      row.id = cells.id!;
    }
    rows.push(row);
  }
  return rows;
}

// True when the text has a digit, then an operator, then another digit (words may stand between them); a date
// counts as one number.
function hasArithmetic(raw: string): boolean {
  const text = raw.replace(DATE_LIKE, '1');
  const first = text.search(/\d/);
  let last = text.length - 1;
  while (last >= 0 && !(text[last] >= '0' && text[last] <= '9')) last--;
  if (first === -1) return false;
  for (const match of text.matchAll(OPERATOR)) {
    if (match.index! > first && match.index! < last) return true;
  }
  return false;
}

function checkSource(row: EvidenceRow, dataGaps: Set<string>, add: Add): void {
  const { kind, source, question } = row.cells as Record<string, string>;
  const type = row.source.type;
  const who = row.id ?? 'the row';
  if (type === 'bad') {
    add(row.line, 'bad-source', `${who}: the source must be an http(s) URL, user, not found or "Estimate: <arithmetic>", not "${shorten(source!)}"`);
    return;
  }
  if (kind === 'estimate') {
    if (type !== 'estimate') add(row.line, 'bad-source', `${who}: the source of an estimate must read "Estimate: <arithmetic>", not "${shorten(source)}"`);
    else if (!hasArithmetic(row.source.body!)) add(row.line, 'estimate-no-arithmetic', `${who}: an estimate shows its arithmetic (numbers with × * x / + - or = between them), not "${shorten(row.source.body!)}"`);
    return;
  }
  if (kind === 'fact' && type !== 'url' && type !== 'user') {
    if (type !== 'not found' || !dataGaps.has(question)) {
      add(row.line, 'fact-no-source', `${who}: a fact needs a URL or user as its source${type === 'not found' ? ' (not found is allowed only for a question marked DATA GAP)' : ''}`);
    }
  } else if (type === 'not found' && kind !== 'fact' && kind !== 'assumption' && !dataGaps.has(question)) {
    add(row.line, 'bad-source', `${who}: not found is allowed for an assumption or for a row of a question marked DATA GAP`);
  }
}

function checkTier(row: EvidenceRow, add: Add): void {
  const tier = row.cells.tier!;
  const who = row.id ?? 'the row';
  if (row.source.type === 'url') {
    if (!['1', '2', '3'].includes(tier)) add(row.line, 'bad-tier', `${who}: a URL needs a tier of 1 (primary), 2 (curated secondary) or 3 (community), not "${shorten(tier)}"`);
  } else if (tier !== '') {
    add(row.line, 'bad-tier', `${who}: only a URL has a tier; leave it empty for ${row.source.type}`);
  }
}

function checkRowDate(row: EvidenceRow, opts: Options, add: Add): Period | null {
  const who = row.id ?? 'the row';
  const period = parseDataDate(row.cells.date!);
  if (period === null) {
    add(row.line, 'bad-date', `${who}: the date must be YYYY, YYYY-MM or YYYY-MM-DD, not "${shorten(row.cells.date!)}"`);
    return null;
  }
  if (period.start > opts.today) {
    add(row.line, 'bad-date', `${who}: the date ${row.cells.date} is in the future (the date of the data is meant)`);
    return null;
  }
  return period;
}

function checkQuestionCell(row: EvidenceRow, ctx: BriefInfo, add: Add): void {
  const question = row.cells.question!;
  const who = row.id ?? 'the row';
  if (!QUESTION_REF.test(question)) {
    add(row.line, 'bad-question', `${who}: the question must be Q-<n> or P-<n> of the brief, not "${shorten(question)}"`);
  } else if (!ctx.questions.has(question) && !ctx.premises.has(question)) {
    add(row.line, 'unknown-question', `${who}: ${question} is not a question or premise of the brief`);
  }
}

function checkConfidence(row: EvidenceRow, hosts: Map<string, Set<string>>, add: Add): void {
  const confidence = row.cells.confidence!;
  const who = row.id ?? 'the row';
  if (!CONFIDENCES.includes(confidence)) {
    add(row.line, 'bad-confidence', `${who}: the confidence must be one of ${CONFIDENCES.join(', ')}, not "${shorten(confidence)}"`);
    return;
  }
  const tier = row.source.type === 'url' ? row.cells.tier! : null;
  if (tier === '3' && (confidence === 'established' || confidence === 'likely')) {
    add(row.line, 'tier-confidence', `${who}: a tier 3 source can support emerging, contested or speculative, not ${confidence}`);
  } else if (confidence === 'established') {
    if (row.cells.kind !== 'fact') {
      add(row.line, 'established-support', `${who}: only a fact can be established, not ${row.cells.kind === 'estimate' ? 'an estimate' : `an ${row.cells.kind}`}`);
    } else if (row.source.type !== 'url' || (tier !== '1' && tier !== '2')) {
      add(row.line, 'established-support', `${who}: established needs a source of tier 1 or 2 (a URL), not ${row.source.type === 'url' ? `tier ${shorten(tier!)}` : row.source.type}`);
    } else if ((hosts.get(row.cells.question!)?.size ?? 0) < 2) {
      add(row.line, 'established-support', `${who}: established needs two sites of tier 1 or 2 among the rows of ${row.cells.question}; found ${hosts.get(row.cells.question!)?.size ?? 0}`);
    }
  }
}

function checkStale(row: EvidenceRow, period: Period | null, opts: Options, add: Add): void {
  const { kind, confidence } = row.cells;
  if (kind !== 'fact' || period === null || confidence === 'contested' || confidence === 'speculative') return;
  if (period.end < monthsBefore(opts.today, opts.staleMonths)) {
    add(row.line, 'stale', `${row.id ?? 'the row'}: a fact dated ${row.cells.date} is older than ${opts.staleMonths} months; find newer data or mark it contested or speculative`);
  }
}

function checkEvidence(lines: string[], fenced: boolean[], ctx: BriefInfo, opts: Options, add: Add): EvidenceRow[] {
  const file = FILES.evidence;
  const table = readTable(lines, fenced, file, COLUMNS);
  const rows = parseRows(table, add);
  const dataGaps = new Set([...ctx.questions].filter(([, q]) => q.kind === 'data_gap').map(([id]) => id));
  const hosts = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.cells.kind === 'fact' && row.source.type === 'url' && (row.cells.tier === '1' || row.cells.tier === '2')) {
      if (!hosts.has(row.cells.question!)) hosts.set(row.cells.question!, new Set());
      hosts.get(row.cells.question!)!.add(row.source.host!);
    }
  }
  for (const row of rows) {
    const who = row.id ?? 'the row';
    if (row.cells.claim === '') add(row.line, 'empty-claim', `${who} has no claim`);
    if (!KINDS.includes(row.cells.kind!)) add(row.line, 'bad-kind', `${who}: the kind must be one of ${KINDS.join(', ')}, not "${shorten(row.cells.kind!)}"`);
    else checkSource(row, dataGaps, add);
    if (row.source.type !== 'bad') checkTier(row, add);
    const period = checkRowDate(row, opts, add);
    checkQuestionCell(row, ctx, add);
    checkConfidence(row, hosts, add);
    checkStale(row, period, opts, add);
  }
  return rows;
}

function evidenceNotes(rows: EvidenceRow[], cited: Set<string>, counterCited: Set<string>, notes: string[]): void {
  for (const row of rows) {
    if (row.id === null) continue;
    if (row.cells.kind === 'fact' && !cited.has(row.id)) {
      notes.push(`${FILES.evidence}:${row.line}: ${row.id} is a fact row that no [${row.id}] in ${FILES.brief} cites`);
    }
    if (row.cells.confidence === 'contested' && !counterCited.has(row.id)) {
      notes.push(`${FILES.evidence}:${row.line}: ${row.id} is contested, so the Counter-evidence section should cite it`);
    }
  }
}

/** Checks the brief and its evidence table in a folder; `staleMonths` and `today` (UTC milliseconds) as the options of the command line. */
export function checkFolder(folder: string, options: { staleMonths?: number; today?: number } = {}): Report {
  const now = new Date();
  const opts: Options = {
    folder, json: false, staleMonths: options.staleMonths ?? DEFAULT_STALE_MONTHS,
    today: options.today ?? Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
  };
  return check(opts);
}

function check(opts: Options): Report {
  const gaps: Gap[] = [];
  const notes: string[] = [];
  const add = (file: string): Add => (line, kind, message) => {
    gaps.push({ file, line, kind, message });
  };
  const briefLines = readLines(opts.folder, FILES.brief);
  const evidenceLines = readLines(opts.folder, FILES.evidence);
  const briefFenced = fencedLines(briefLines);
  const brief = checkBrief(briefLines, briefFenced, add(FILES.brief), notes);
  const rows = checkEvidence(evidenceLines, fencedLines(evidenceLines), brief, opts, add(FILES.evidence));
  const evidenceIds = new Set(rows.flatMap((row) => (row.id !== null ? [row.id] : [])));
  const cited = checkCitations(briefLines, briefFenced, brief.start, evidenceIds, add(FILES.brief));
  checkAnswers(brief.questions, rows.filter((row) => row.id !== null), add(FILES.brief));
  evidenceNotes(rows, cited, brief.counterCited, notes);
  gaps.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  const counts: Counts = { total: brief.questions.size, answered: 0, data_gap: 0, for_the_user: 0, open: 0 };
  for (const question of brief.questions.values()) counts[question.kind]++;
  return { status: brief.info.stage, premises: brief.premises.size, questions: counts, evidence_rows: rows.length, gaps, notes };
}

/** Runs the command line and returns the exit code with the text for stdout and stderr; it prints and writes nothing. */
export function run(argv: string[]): RunResult {
  try {
    const opts = parseArgs(argv);
    const report = check(opts);
    const { gaps, notes, questions: counts } = report;
    let stdout = '';
    if (opts.json) {
      stdout = `${JSON.stringify(report)}\n`;
    } else {
      for (const g of gaps) stdout += `${g.file}:${g.line}: ${g.kind}: ${g.message}\n`;
      for (const note of notes) stdout += `note: ${note}\n`;
      const tally = `${counts.answered} answered, ${plural(counts.data_gap, 'data gap')}, ${counts.for_the_user} for the user, ${counts.open} open`;
      stdout += `brief-check: ${plural(report.premises, 'premise')}, ${plural(counts.total, 'question')} (${tally}), ${plural(report.evidence_rows, 'evidence row')}, ${plural(gaps.length, 'gap')}\n`;
    }
    return { code: gaps.length > 0 ? 1 : 0, stdout, stderr: '' };
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { code: 2, stdout: '', stderr: `brief-check: ${err.message}\n` };
  }
}

// The command line runs only when this file is the entry point; a test imports the functions above.
// True when this file is the entry point. An argv[1] that is not a real file (a program started as `node runner`)
// means it is not.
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

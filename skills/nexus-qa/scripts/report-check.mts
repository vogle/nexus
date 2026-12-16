#!/usr/bin/env node
// Nexus qa check: checks a test plan, and a test report against its plan.
//
//   report-check.mts plan   <folder> [--json]
//   report-check.mts report <folder> [--evidence <dir>] [--json]
//
// The folder `<qa_dir>/<id>` holds plan.md (written by the plan stage) and, after a run, report.md. `plan` mode
// reads plan.md. `report` mode reads both: everything `plan` checks, then the report against the plan. With
// `--evidence <dir>` it also looks for each evidence file the report names in <dir> (`<evidence_dir>/<id>`).
//
// Output: each gap as `<file>:<line>: <kind>: <message>`, then `note:` lines, then one summary line such as
// `report-check: 4 scenarios (2 pass, 1 fail, 1 blocked, 0 not_run), 0 gaps` (plan mode: `4 scenarios, 0 gaps`).
// With --json the output is one object {mode, scenarios, counts, gaps: [{file, line, kind, message}], notes}:
// `scenarios` is the number of scenarios in the plan, `counts` the results of the report rows (null in plan mode).
// Exit code: 0 when there is no gap, 1 when there is a gap, 2 for bad input (the reason goes to stderr and nothing
// is written to stdout). Needs only Node: it reads the files, makes no network call and writes nothing. A file
// over 5 MiB is bad input.
//
// plan.md
//   Front matter (a `---` block on the first line): `id` (a slug, `[a-z0-9][a-z0-9-]{0,63}`), `target` (a target
//   name), `source` (a SPEC path, a trace.md path, `user` or `exploratory`), and `approved` (`<YYYY-MM-DD>, by user`).
//   `approved` is empty or absent until the user approves the plan; then the whole line must be exactly
//   `approved: <YYYY-MM-DD>, by user` (lower case key, single spaces, nothing else), and any other form is a
//   `front-matter` gap that never counts as approved. An unapproved plan is a note in plan mode and
//   the gap `unapproved` in report mode.
//   Scenarios: a level-3 heading `### Q-<n> <name>` (`<n>` a number from 1, no leading zero), unique in the plan.
//   The body, up to the next heading of level 1 to 3, holds these lines, each once and in this order (the labels
//   are read in any case; `Kind:` is optional, the others are required):
//     Traces:    ids such as AC-1, REQ-2 or SFR-001 separated by commas, or the single word `exploratory`.
//     Target:    one target name.
//     Viewport:  `desktop`, `mobile` or `<width>x<height>`.
//     Kind:      `flow` (an end-to-end user flow, the default when the line is absent) or `debug` (a bug or
//                console-logic check). Optional. A debug step may hold a read-only script, written inline as
//                `js: <expression>` (a code span); the check does not read the script. A fenced code block in
//                the Steps that holds a script (info string js or javascript, or a first line that starts
//                `js:`) is the gap `bad-script-form`, and a `js:` span in a scenario that is not `Kind: debug`
//                is the gap `script-outside-debug`.
//     Risk:      `none`, or entries `<step> <kind>` separated by commas, where kind is `writes data`,
//                `sends message`, `pays`, `deletes` or `logs in`; each step must be a step of the scenario.
//     Steps:     the label alone on its line, then a numbered list (`1.` or `1)`) that runs 1, 2, 3 and so on.
//     Expected:  the expected result, on the line and the lines after it.
//   Text before the first scenario, other text and fenced code (``` or ~~~) are ignored.
//
// report.md
//   Front matter: `plan` (plan.md), `run` (a date, YYYY-MM-DD), `tools` (the tools used and why any was skipped).
//   One results table, with these columns in this order (the names are matched without regard to case or spacing,
//   and the separator line follows the header): `scenario`, `result`, `tool`, `viewport`, `evidence`, `note`.
//   Rows start and end with `|`, and a `|` inside a cell is written `\|`. A second table, a row after the table has
//   ended, or a line that starts with `|` and does not end with `|` (outside fenced code) is bad input.
//   `result` is `pass`, `fail`, `blocked` or `not_run`. `evidence` is file names separated by commas
//   (`[A-Za-z0-9][A-Za-z0-9._-]{0,99}`, no `..`, an extension of png, jpg, jpeg, webp, txt, json or log) or empty.
//     pass            needs a tool, and evidence or a note that starts `no evidence: <reason>`.
//     fail            needs a tool, evidence, a failure section and a bug candidate line.
//     blocked, not_run  need a note that gives the reason.
//   Failure sections: under `## Failures`, one `### Q-<n> <name>` for each `fail` row, with these lines, each once:
//   `Steps to reproduce:` (a numbered list), `Expected:`, `Actual:`, `Evidence:` (names that are all in the row's
//   evidence cell) and `Severity:` (`critical`, `major` or `minor`).
//   Bug candidates: under `## Bug candidates`, exactly one line `- Q-<n> [<ids>] <text>` for each `fail` row, where
//   the ids are the scenario's Traces ids (separated by commas, in any order) or `exploratory`.
//
// Gaps (exit 1). The kinds, as they appear in the output:
//   `front-matter`            a front matter value that is missing or in another form (id, target, source, approved,
//                           plan, run, tools).
//   `bad-heading`             a level-3 heading that looks like a scenario heading (it starts with `q`, optional
//                             blanks, then a dash or a digit, in any case) but is not `### Q-<n> <name>`.
//   `duplicate-id`            a scenario id, or a failure section, used twice (the second one is shown).
//   `no-scenarios`            the plan has no scenario.
//   `missing-field`           a field line (or a failure section's line) that is not there.
//   `repeated-field`          a field line given more than once.
//   `field-order`             the plan's field lines are not in the order above.
//   `empty-field`             a field line with nothing after it.
//   `bad-field-value`         a value in another form (Traces, Target, Viewport, Kind, Risk, Severity).
//   `bad-steps`               steps that are not a numbered list from 1.
//   `risk-step`               a Risk entry for a step the scenario does not have.
//   `bad-script-form`         a fenced code block in the Steps that holds a script (write it inline as `js: ...`).
//   `script-outside-debug`    a `js:` code span in a scenario that is not `Kind: debug`.
//   `unapproved`              report mode: the plan is not approved.
//   `missing-row`             a plan scenario with no row in the table.
//   `unknown-scenario`        a row for a scenario that is not in the plan.
//   `repeated-row`            a second row for one scenario.
//   `bad-result`              a result that is not one of the four.
//   `missing-tool`            a pass or fail row with no tool.
//   `bad-evidence-name`       an evidence cell with a name that breaks the name rule, an empty item or a repeated name.
//   `pass-no-evidence`        a pass with neither evidence nor `no evidence: <reason>`.
//   `missing-note`            a blocked or not_run row with no note.
//   `fail-no-evidence`        a fail row with no evidence.
//   `missing-failure-section` a fail row with no failure section.
//   `stray-failure`           a failure section for a scenario whose row is not a fail.
//   `failure-evidence`        an `Evidence:` name that is not in the row's evidence cell.
//   `missing-bug-candidate`   a fail row with no bug candidate line.
//   `stray-bug-candidate`     a bug candidate line for a scenario whose row is not a fail.
//   `bad-bug-candidate`       a bug candidate line that is not `- Q-<n> [<ids>] <text>`, or whose ids are not the
//                             Traces of its scenario.
//   `repeated-bug-candidate`  a second bug candidate line for one fail row.
//   `evidence-missing`        (with --evidence) a named file that is not in the folder, or is not a regular file.
//   `evidence-symlink`        (with --evidence) a named file that is a symlink.

import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type Gap = { file: string; line: number; kind: string; message: string };
export type Counts = Record<string, number>;
export type RunResult = { code: number; stdout: string; stderr: string };
type Mode = 'plan' | 'report';
type Options = { mode: Mode; folder: string; json: boolean; evidence: string | null };
type Add = (line: number, kind: string, message: string) => void;
type Row = { line: number; cells: Record<string, string> };
type Table = { headerLine: number; rows: Row[] };
type Block = { level: number; text: string; raw: string; line: number; h2: string; body: BodyLine[] };
type BodyLine = { text: string; n: number };
type FenceBlock = { start: number; end: number; info: string };
type Label = { name: string; list: boolean };
type Record_ = {
  name: string; list: boolean; line: number; value: string; text: string[]; items: { num: number; line: number }[];
  problem: { line: number; text: string } | null;
};
type Fields = { found: Map<string, Record_>; repeated: { name: string; line: number }[]; order: Record_[] };
type FrontValue = { value: string; line: number };
type Front = { values: Map<string, FrontValue>; end: number };
type Scenario = { id: string; name: string; line: number; body: BodyLine[]; traces?: string[] | null };
type Approved = { state: 'empty' | 'ok' | 'bad'; line: number };
type Plan = { scenarios: Scenario[]; ids: Set<string>; approved: Approved };
type EvidenceCell = { names: Set<string>; problem: string | null };
type ReportRow = { line: number; result: string | null; names: Set<string>; checked: boolean };
type State = { rows: Map<string, ReportRow>; sections: Set<string>; counts: Counts };

const MAX_BYTES = 5 * 1024 * 1024;
const FILES = { plan: 'plan.md', report: 'report.md' } as const;
const REPORT_COLUMNS = ['scenario', 'result', 'tool', 'viewport', 'evidence', 'note'];
const RESULTS = ['pass', 'fail', 'blocked', 'not_run'] as const;
const PLAN_FIELDS = ['Traces', 'Target', 'Viewport', 'Kind', 'Risk', 'Steps', 'Expected'];
const OPTIONAL_FIELDS: readonly string[] = ['Kind'];
const KINDS: readonly string[] = ['flow', 'debug'];
const FAILURE_FIELDS = ['Steps to reproduce', 'Expected', 'Actual', 'Evidence', 'Severity'];
const SEVERITIES: readonly string[] = ['critical', 'major', 'minor'];
const RISK_KINDS = ['writes data', 'sends message', 'pays', 'deletes', 'logs in'];
const PLAN_LABELS = labelTable(PLAN_FIELDS, 'Steps');
const FAILURE_LABELS = labelTable(FAILURE_FIELDS, 'Steps to reproduce');

const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const SCRIPT_INFO = /^\{?\.?(?:js|javascript)\b/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const APPROVED_LINE = /^approved: (\d{4}-\d{2}-\d{2}), by user$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SCENARIO_HEADING = /^###[ \t]+(Q-[1-9]\d{0,8})[ \t]+(\S.*)$/;
const SCENARIO_LIKE = /^q[ \t]*[-\d]/i;
const TRACE_ID = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+$/;
const TARGET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const VIEWPORT = /^(?:desktop|mobile|[1-9]\d{1,4}x[1-9]\d{1,4})$/;
const RISK_ENTRY = /^(\d{1,6})[ \t]+(writes data|sends message|pays|deletes|logs in)$/;
const STEP_ITEM = /^[ \t]*(\d{1,6})[.)][ \t]+(\S.*)$/;
const EVIDENCE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const EVIDENCE_EXTENSION = /\.(?:png|jpe?g|webp|txt|json|log)$/i;
const NO_EVIDENCE = /^no evidence:([^]*)$/i;
const BUG_LINE = /^[-*][ \t]+(Q-[1-9]\d{0,8})(?:[ \t]|$)/;
const BUG_FORM = /^[-*][ \t]+Q-[1-9]\d{0,8}[ \t]+\[([^\]]*)\][ \t]+\S/;

class UsageError extends Error {}

function labelTable(names: string[], listName: string): Map<string, Label> {
  return new Map(names.map((name) => [name.toLowerCase(), { name, list: name === listName }]));
}

function shorten(text: string, length = 60): string {
  return text.length > length ? `${text.slice(0, length)}...` : text;
}

function errorCode(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code ?? (err instanceof Error ? err.message : String(err));
}

function parseArgs(argv: string[]): Options {
  let mode: Mode | null = null;
  let folder: string | null = null;
  const opts = { json: false, evidence: null as string | null };
  const usage = 'usage: report-check.mts <plan|report> <folder> [--evidence <dir>] [--json]';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--evidence') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('-')) throw new UsageError('--evidence needs a folder');
      if (opts.evidence !== null) throw new UsageError('give --evidence once');
      opts.evidence = value;
    } else if (arg.startsWith('-')) {
      throw new UsageError(`unknown argument: ${arg}`);
    } else if (mode === null) {
      if (arg !== 'plan' && arg !== 'report') throw new UsageError(`the mode must be plan or report, not ${shorten(arg)}`);
      mode = arg;
    } else if (folder === null) {
      folder = arg;
    } else {
      throw new UsageError('give one folder');
    }
  }
  if (mode === null || folder === null) throw new UsageError(usage);
  if (mode === 'plan' && opts.evidence !== null) throw new UsageError('--evidence belongs to report mode');
  return { mode, folder, json: opts.json, evidence: opts.evidence };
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

// The fenced code blocks: {start, end, info} as line indexes, the fence lines included; an unclosed fence runs on.
function fenceBlocks(lines: string[]): FenceBlock[] {
  const blocks: FenceBlock[] = [];
  let open: { char: string; length: number; start: number; info: string } | null = null;
  for (let n = 0; n < lines.length; n++) {
    const fence = FENCE.exec(lines[n]!);
    if (open === null) {
      if (fence && !(fence[1]![0] === '`' && fence[2]!.includes('`'))) {
        open = { char: fence[1]![0]!, length: fence[1]!.length, start: n, info: fence[2]!.trim() };
      }
    } else if (fence && fence[1]![0] === open.char && fence[1]!.length >= open.length && fence[2]!.trim() === '') {
      blocks.push({ start: open.start, end: n, info: open.info });
      open = null;
    }
  }
  if (open !== null) blocks.push({ start: open.start, end: lines.length - 1, info: open.info });
  return blocks;
}

// One flag per line: true for the lines of a fenced code block, fence lines included.
function fencedLines(lines: string[]): boolean[] {
  const flags = lines.map(() => false);
  for (const block of fenceBlocks(lines)) flags.fill(true, block.start, block.end + 1);
  return flags;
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
  const header = splitCells(lines[start]).map((cell) => cell.toLowerCase().replace(/\s+/g, ' ').trim());
  if (header.join('|') !== columns.join('|')) {
    throw new UsageError(`${file}:${start + 1}: the header must be exactly | ${columns.join(' | ')} |`);
  }
  if (!lines[start + 1] || !isSeparator(lines[start + 1])) {
    throw new UsageError(`${file}:${start + 2}: the header must be followed by a separator line such as | --- | --- |`);
  }
  const rows: Row[] = [];
  let n = start + 2;
  for (; n < lines.length && isRow(lines[n]); n++) {
    const values = splitCells(lines[n]);
    if (values.length !== columns.length) {
      throw new UsageError(`${file}:${n + 1}: expected ${columns.length} cells, found ${values.length}`);
    }
    rows.push({ line: n + 1, cells: Object.fromEntries(columns.map((column, i) => [column, values[i]])) });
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

function isDate(text: string): boolean {
  if (!DATE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function headingLevel(line: string): number {
  let level = 0;
  while (level < 6 && line[level] === '#') level++;
  return level > 0 && (line[level] === ' ' || line[level] === '\t') ? level : 0;
}

// The blocks of a file below its front matter: {level, text, line, h2, body: [{text, n}]} for each heading of
// level 1 to 3, where h2 is the lowercase text of the level-2 heading it is under. Fenced lines are left out.
function readBlocks(lines: string[], fenced: boolean[], from: number): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  let h2 = '';
  for (let i = from; i < lines.length; i++) {
    if (fenced[i]) continue;
    const level = headingLevel(lines[i]);
    if (level >= 1 && level <= 3) {
      if (level <= 2) h2 = level === 2 ? lines[i]!.slice(2).trim().toLowerCase() : '';
      current = { level, text: lines[i]!.slice(level).trim(), raw: lines[i]!, line: i + 1, h2, body: [] };
      blocks.push(current);
    } else if (current !== null) {
      current.body.push({ text: lines[i]!, n: i + 1 });
    }
  }
  return blocks;
}

function fieldLabel(text: string, labels: Map<string, Label>): Label | null {
  const colon = text.indexOf(':');
  if (colon < 1 || text[0] === ' ' || text[0] === '\t') return null;
  return labels.get(text.slice(0, colon).toLowerCase()) ?? null;
}

function readStepLine(record: Record_, text: string, n: number): void {
  const item = STEP_ITEM.exec(text);
  if (item) {
    record.items.push({ num: Number(item[1]!), line: n });
  } else if (text.trim() !== '' && text[0] !== ' ' && text[0] !== '\t' && record.problem === null) {
    record.problem = { line: n, text: shorten(text.trim()) };
  }
}

// The field lines of a block body: {found: Map<name, record>, repeated: [{name, line}], order: [record]}. A record
// holds its line, the text on its line (value), the lines after it (text) and, for a list field, its items.
function scanFields(body: BodyLine[], labels: Map<string, Label>): Fields {
  const found = new Map<string, Record_>();
  const repeated: { name: string; line: number }[] = [];
  const order: Record_[] = [];
  let current: Record_ | null = null;
  for (const { text, n } of body) {
    const label = fieldLabel(text, labels);
    if (label !== null) {
      if (found.has(label.name)) {
        repeated.push({ name: label.name, line: n });
        current = null;
      } else {
        current = { name: label.name, list: label.list, line: n, value: text.slice(text.indexOf(':') + 1).trim(), text: [], items: [], problem: null };
        found.set(label.name, current);
        order.push(current);
      }
    } else if (current !== null && current.list) {
      readStepLine(current, text, n);
    } else if (current !== null && text.trim() !== '') {
      current.text.push(text.trim());
    }
  }
  return { found, repeated, order };
}

function bodyText(record: Record_): string {
  return [record.value, ...record.text].filter((part) => part !== '').join(' ');
}

function checkSteps(record: Record_, who: string, add: Add): void {
  if (record.value !== '') add(record.line, 'bad-steps', `${who}: the numbered list starts on the line after "${record.name}:", not on the same line`);
  if (record.problem !== null) add(record.problem.line, 'bad-steps', `${who}: "${record.problem.text}" is not a numbered item`);
  if (record.items.length === 0) {
    add(record.line, 'bad-steps', `${who} has no numbered steps under "${record.name}:"`);
    return;
  }
  const at = record.items.findIndex((item, i) => item.num !== i + 1);
  if (at !== -1) add(record.items[at].line, 'bad-steps', `${who}: steps must be numbered 1, 2, 3 and so on; found ${record.items[at].num} where ${at + 1} belongs`);
}

// Returns the ids of the Traces line, or null when the line is not in its form.
function checkTraces(value: string, who: string, line: number, add: Add): string[] | null {
  const tokens = value.split(',').map((token) => token.trim());
  if (tokens.length === 1 && tokens[0] === 'exploratory') return tokens;
  const bad = tokens.find((token) => !TRACE_ID.test(token));
  if (bad === undefined) return tokens;
  add(line, 'bad-field-value', `${who}: Traces must be ids such as AC-1 separated by commas, or the word exploratory; "${shorten(bad)}" is neither`);
  return null;
}

// Returns the steps the Risk line names, after checking its form.
function checkRisk(value: string, who: string, line: number, add: Add): number[] {
  if (value.toLowerCase() === 'none') return [];
  const steps: number[] = [];
  for (const entry of value.split(',')) {
    const match = RISK_ENTRY.exec(entry.trim());
    if (!match) {
      add(line, 'bad-field-value', `${who}: Risk must be "none" or entries like "4 writes data" separated by commas (kinds: ${RISK_KINDS.join(', ')}); "${shorten(entry.trim())}" is not one`);
      return [];
    }
    steps.push(Number(match[1]!));
  }
  return steps;
}

const VALUE_CHECKS: Record<string, (value: string) => true | string> = {
  Target: (value) => TARGET.test(value) || 'Target must be one name such as local',
  Viewport: (value) => VIEWPORT.test(value) || 'Viewport must be desktop, mobile or <width>x<height>',
  Kind: (value) => KINDS.includes(value) || `Kind must be ${KINDS.join(' or ')}`,
};

// A fenced block in a scenario's Steps that holds a script is a gap: the script is written inline as `js: ...`.
function checkScriptForms(lines: string[], fenced: boolean[], from: number, add: Add): void {
  const starts = new Map(fenceBlocks(lines).map((block) => [block.start, block] as const));
  let scenario: string | null = null;
  let field: string | null = null;
  for (let i = from; i < lines.length; i++) {
    const block = starts.get(i);
    if (block !== undefined) {
      const first = block.end > block.start + 1 ? lines[block.start + 1]!.trim() : '';
      if (field === 'Steps' && (SCRIPT_INFO.test(block.info) || first.startsWith('js:'))) {
        add(block.start + 1, 'bad-script-form', `${scenario}: write the expression inline as \`js: <expression>\` in the step, not in a fenced code block`);
      }
      continue;
    }
    if (fenced[i]) continue;
    const level = headingLevel(lines[i]!);
    if (level >= 1 && level <= 3) {
      scenario = SCENARIO_HEADING.exec(lines[i]!)?.[1] ?? null;
      field = null;
    } else if (scenario !== null) {
      field = fieldLabel(lines[i]!, PLAN_LABELS)?.name ?? field;
    }
  }
}

function checkScenario(scenario: Scenario, add: Add): string[] | null {
  const who = scenario.id;
  const { found, repeated, order } = scanFields(scenario.body, PLAN_LABELS);
  for (const dup of repeated) add(dup.line, 'repeated-field', `${who} has "${dup.name}:" more than once`);
  for (const name of PLAN_FIELDS.filter((field) => !OPTIONAL_FIELDS.includes(field))) {
    if (!found.has(name)) add(scenario.line, 'missing-field', `${who} has no "${name}:" line`);
  }
  let highest = -1;
  for (const record of order) {
    const index = PLAN_FIELDS.indexOf(record.name);
    if (index < highest) {
      add(record.line, 'field-order', `"${record.name}" must come before "${PLAN_FIELDS[highest]}" in ${who}`);
      break;
    }
    highest = index;
  }
  for (const name of ['Traces', 'Target', 'Viewport', 'Kind', 'Risk']) {
    const record = found.get(name);
    if (record && record.value === '') add(record.line, 'empty-field', `${who} has "${name}:" with nothing after it`);
  }
  for (const name of Object.keys(VALUE_CHECKS)) {
    const record = found.get(name);
    const verdict = record && record.value !== '' ? VALUE_CHECKS[name](record.value) : true;
    if (verdict !== true && record) add(record.line, 'bad-field-value', `${who}: ${verdict}; "${shorten(record.value)}" is not`);
  }
  const traces = found.get('Traces');
  const traceIds = traces && traces.value !== '' ? checkTraces(traces.value, who, traces.line, add) : null;
  const risk = found.get('Risk');
  const riskSteps = risk && risk.value !== '' ? checkRisk(risk.value, who, risk.line, add) : [];
  const steps = found.get('Steps');
  if (steps) checkSteps(steps, who, add);
  if (steps && risk) {
    const known = new Set(steps.items.map((item) => item.num));
    const unknown = [...new Set(riskSteps.filter((step) => !known.has(step)))];
    if (unknown.length > 0) add(risk.line, 'risk-step', `${who}: Risk names step ${unknown.slice(0, 5).join(', ')}, which ${who} does not have`);
  }
  const kind = found.get('Kind');
  const script = scenario.body.find(({ text }) => text.includes('`js:'));
  if (script && !(kind && kind.value === 'debug')) {
    add(script.n, 'script-outside-debug', `${who}: a \`js:\` script belongs in a scenario with "Kind: debug"`);
  }
  const expected = found.get('Expected');
  if (expected && bodyText(expected) === '') add(expected.line, 'empty-field', `${who} has "Expected:" with nothing after it`);
  return traceIds;
}

// The plan: {scenarios: [{id, name, line, body}], approved: {state, line}}. Gaps go to add.
function checkPlan(lines: string[], fenced: boolean[], add: Add): Plan {
  const file = FILES.plan;
  refuseOpenRows(lines, fenced, file);
  const front = readFrontMatter(lines, file);
  const value = (key: string): FrontValue => front.values.get(key) ?? { value: '', line: 1 };
  const id = value('id');
  if (!SLUG.test(id.value)) add(id.line, 'front-matter', `id must be a slug such as checkout-smoke (lowercase letters, digits and dashes, up to 64 characters), not "${shorten(id.value)}"`);
  for (const key of ['target', 'source']) {
    if (value(key).value === '') add(value(key).line, 'front-matter', `${key} is missing or empty in the front matter`);
  }
  const approved = value('approved');
  let approvedState: Approved['state'] = approved.value === '' ? 'empty' : 'ok';
  if (approvedState === 'ok') {
    const match = APPROVED_LINE.exec(lines[approved.line - 1]!);
    if (!match || !isDate(match[1]!)) {
      approvedState = 'bad';
      add(approved.line, 'front-matter', `the approval must read exactly "approved: <YYYY-MM-DD>, by user" (lower case, single spaces, no other text), not "${shorten(lines[approved.line - 1]!.trim())}"`);
    }
  }
  const scenarios: Scenario[] = [];
  const seen = new Set<string>();
  for (const block of readBlocks(lines, fenced, front.end + 1)) {
    if (block.level !== 3 || !SCENARIO_LIKE.test(block.text)) continue;
    const heading = SCENARIO_HEADING.exec(block.raw);
    if (!heading) {
      add(block.line, 'bad-heading', `a scenario heading must read "### Q-<n> <name>" with n from 1, not "${shorten(block.text)}"`);
      continue;
    }
    if (seen.has(heading[1]!)) add(block.line, 'duplicate-id', `scenario ${heading[1]} is used more than once`);
    seen.add(heading[1]!);
    scenarios.push({ id: heading[1]!, name: heading[2]!.trimEnd(), line: block.line, body: block.body });
  }
  if (scenarios.length === 0) add(1, 'no-scenarios', 'the plan has no scenario (### Q-<n> <name>)');
  for (const scenario of scenarios) scenario.traces = checkScenario(scenario, add);
  checkScriptForms(lines, fenced, front.end + 1, add);
  return { scenarios, ids: seen, approved: { state: approvedState, line: approved.line } };
}

// Evidence names in a cell: {names, problem}. problem is the first fault, null when the cell is well formed.
function readEvidence(cell: string): EvidenceCell {
  if (cell === '') return { names: new Set(), problem: null };
  const names = new Set<string>();
  for (const part of cell.split(',')) {
    const name = part.trim();
    if (!EVIDENCE_NAME.test(name) || name.includes('..') || !EVIDENCE_EXTENSION.test(name)) {
      return { names, problem: name === '' ? 'an empty item' : `"${shorten(name)}" is not a safe evidence file name` };
    }
    if (names.has(name)) return { names, problem: `${name} is named twice` };
    names.add(name);
  }
  return { names, problem: null };
}

function checkRow(row: Row, plan: Plan, state: State, add: Add): void {
  const { cells, line } = row;
  const id = cells.scenario!;
  if (!plan.ids.has(id)) {
    add(line, 'unknown-scenario', `${shorten(id)} is not a scenario of ${FILES.plan}`);
    return;
  }
  if (state.rows.has(id)) {
    add(line, 'repeated-row', `${id} has more than one row`);
    return;
  }
  const evidence = readEvidence(cells.evidence);
  const entry: ReportRow = { line, result: null, names: evidence.names, checked: evidence.problem === null };
  state.rows.set(id, entry);
  if (evidence.problem !== null) add(line, 'bad-evidence-name', `${id}: ${evidence.problem}`);
  const result = cells.result!;
  if (!(RESULTS as readonly string[]).includes(result)) {
    add(line, 'bad-result', `${id}: the result must be one of ${RESULTS.join(', ')}, not "${shorten(result)}"`);
    return;
  }
  entry.result = result;
  state.counts[result] = (state.counts[result] ?? 0) + 1;
  const hasNote = cells.note !== '';
  if ((result === 'pass' || result === 'fail') && cells.tool === '') {
    add(line, 'missing-tool', `${id} is a ${result} and must name the tool that ran it`);
  }
  if (result === 'pass' && evidence.names.size === 0 && evidence.problem === null) {
    const reason = NO_EVIDENCE.exec(cells.note!);
    if (!reason || reason[1]!.trim() === '') add(line, 'pass-no-evidence', `${id} passed with no evidence file and no "no evidence: <reason>" note`);
  }
  if (result === 'fail' && evidence.names.size === 0 && evidence.problem === null) {
    add(line, 'fail-no-evidence', `${id} failed and must name at least one evidence file`);
  }
  if ((result === 'blocked' || result === 'not_run') && !hasNote) {
    add(line, 'missing-note', `${id} is ${result} and its note must give the reason`);
  }
}

function checkFailureSection(block: Block, state: State, add: Add): void {
  const heading = SCENARIO_HEADING.exec(block.raw);
  if (!heading) {
    add(block.line, 'bad-heading', `a failure section heading must read "### Q-<n> <name>", not "${shorten(block.text)}"`);
    return;
  }
  const id = heading[1]!;
  if (state.sections.has(id)) {
    add(block.line, 'duplicate-id', `${id} has more than one failure section`);
    return;
  }
  state.sections.add(id);
  const row = state.rows.get(id);
  if (!row || row.result !== 'fail') {
    add(block.line, 'stray-failure', `${id} has a failure section but its row is not a fail`);
    return;
  }
  const { found, repeated } = scanFields(block.body, FAILURE_LABELS);
  const who = `the failure section of ${id}`;
  for (const dup of repeated) add(dup.line, 'repeated-field', `${who} has "${dup.name}:" more than once`);
  for (const name of FAILURE_FIELDS) {
    if (!found.has(name)) add(block.line, 'missing-field', `${who} has no "${name}:" line`);
  }
  const steps = found.get('Steps to reproduce');
  if (steps) checkSteps(steps, who, add);
  for (const name of ['Expected', 'Actual']) {
    const record = found.get(name);
    if (record && bodyText(record) === '') add(record.line, 'empty-field', `${who} has "${name}:" with nothing after it`);
  }
  const severity = found.get('Severity');
  if (severity && severity.value === '') add(severity.line, 'empty-field', `${who} has "Severity:" with nothing after it`);
  else if (severity && !SEVERITIES.includes(severity.value)) {
    add(severity.line, 'bad-field-value', `${who}: Severity must be ${SEVERITIES.join(', ')}, not "${shorten(severity.value)}"`);
  }
  const evidence = found.get('Evidence');
  if (evidence && evidence.value === '') {
    add(evidence.line, 'empty-field', `${who} has "Evidence:" with nothing after it`);
  } else if (evidence && row.checked) {
    const missing = evidence.value.split(',').map((name) => name.trim()).filter((name) => !row.names.has(name));
    if (missing.length > 0) {
      add(evidence.line, 'failure-evidence', `${who} names ${missing.slice(0, 5).map((name) => shorten(name)).join(', ')}, which is not in the evidence cell of ${id}`);
    }
  }
}

function checkBugCandidates(blocks: Block[], state: State, plan: Plan, add: Add): void {
  const listed = new Set<string>();
  const traces = new Map(plan.scenarios.map((scenario) => [scenario.id, scenario.traces ?? null] as const));
  for (const block of blocks.filter((b) => b.h2 === 'bug candidates')) {
    for (const { text, n } of block.body) {
      const match = BUG_LINE.exec(text);
      if (!match) continue;
      const id = match[1]!;
      if (state.rows.get(id)?.result !== 'fail') {
        add(n, 'stray-bug-candidate', `${id} has a bug candidate line but its row is not a fail`);
      } else if (listed.has(id)) {
        add(n, 'repeated-bug-candidate', `${id} has more than one bug candidate line`);
      } else {
        listed.add(id);
        checkBugForm(id, text, traces.get(id) ?? null, n, add);
      }
    }
  }
  for (const [id, row] of state.rows) {
    if (row.result === 'fail' && !listed.has(id)) add(row.line, 'missing-bug-candidate', `${id} failed and has no "- ${id} [<trace ids>] <text>" line under "## Bug candidates"`);
  }
}

// A bug candidate line reads `- Q-<n> [<ids>] <text>`, and the ids are exactly the Traces ids of the scenario.
function checkBugForm(id: string, text: string, ids: string[] | null, line: number, add: Add): void {
  const form = BUG_FORM.exec(text);
  if (!form) {
    add(line, 'bad-bug-candidate', `the bug candidate line of ${id} must read "- ${id} [<trace ids>] <what is wrong>"`);
    return;
  }
  if (ids === null) return;
  const given = new Set(form[1]!.split(',').map((part) => part.trim()));
  if (given.size !== ids.length || ids.some((trace) => !given.has(trace))) {
    add(line, 'bad-bug-candidate', `the ids in [...] on the bug candidate line of ${id} must be exactly its Traces (${ids.join(', ')})`);
  }
}

function checkEvidenceFolder(dir: string, state: State, add: Add): void {
  for (const [id, row] of state.rows) {
    if (!row.checked) continue;
    for (const name of row.names) {
      let info;
      try {
        info = lstatSync(join(dir, name));
      } catch (err) {
        add(row.line, 'evidence-missing', `${id} names ${name}, which is not in ${dir} (${errorCode(err)})`);
        continue;
      }
      if (info.isSymbolicLink()) add(row.line, 'evidence-symlink', `${id} names ${name}, which is a symlink in ${dir}`);
      else if (!info.isFile()) add(row.line, 'evidence-missing', `${id} names ${name}, which is not a regular file in ${dir}`);
    }
  }
}

function checkReport(lines: string[], fenced: boolean[], plan: Plan, evidenceDir: string | null, add: Add): Counts {
  const file = FILES.report;
  const front = readFrontMatter(lines, file);
  const planLine = front.values.get('plan') ?? { value: '', line: 1 };
  if (planLine.value !== FILES.plan) add(planLine.line, 'front-matter', `plan must be ${FILES.plan} in the front matter, not "${shorten(planLine.value)}"`);
  const run = front.values.get('run') ?? { value: '', line: 1 };
  if (!isDate(run.value)) add(run.line, 'front-matter', `run must be a date (YYYY-MM-DD), not "${shorten(run.value)}"`);
  const tools = front.values.get('tools') ?? { value: '', line: 1 };
  if (tools.value === '') add(tools.line, 'front-matter', 'tools is missing or empty in the front matter (name the tools used and why any was skipped)');
  const table = readTable(lines, fenced, file, REPORT_COLUMNS);
  const state: State = { rows: new Map(), sections: new Set(), counts: Object.fromEntries(RESULTS.map((result) => [result, 0])) };
  for (const row of table.rows) checkRow(row, plan, state, add);
  for (const scenario of plan.scenarios) {
    if (!state.rows.has(scenario.id)) add(table.headerLine, 'missing-row', `${scenario.id} has no row in the table`);
  }
  const blocks = readBlocks(lines, fenced, front.end + 1);
  for (const block of blocks.filter((b) => b.level === 3 && b.h2 === 'failures' && SCENARIO_LIKE.test(b.text))) {
    checkFailureSection(block, state, add);
  }
  for (const [id, row] of state.rows) {
    if (row.result === 'fail' && !state.sections.has(id)) add(row.line, 'missing-failure-section', `${id} failed and has no "### ${id} <name>" section under "## Failures"`);
  }
  checkBugCandidates(blocks, state, plan, add);
  if (evidenceDir !== null) checkEvidenceFolder(evidenceDir, state, add);
  return state.counts;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export type Report = { mode: Mode; scenarios: number; counts: Counts | null; gaps: Gap[]; notes: string[] };

/** Checks the plan, and in report mode the report against it, in a folder; `evidence` is the evidence folder or null. */
export function checkFolder(folder: string, mode: Mode, evidence: string | null = null): Report {
  const gaps: Gap[] = [];
  const notes: string[] = [];
  const add = (file: string): Add => (line, kind, message) => {
    gaps.push({ file, line, kind, message });
  };
  const planLines = readLines(folder, FILES.plan);
  const reportLines = mode === 'report' ? readLines(folder, FILES.report) : null;
  const plan = checkPlan(planLines, fencedLines(planLines), add(FILES.plan));
  if (plan.approved.state === 'empty') {
    if (mode === 'plan') notes.push(`${FILES.plan}:${plan.approved.line}: the plan is not approved yet (approved: is empty or missing)`);
    else add(FILES.plan)(plan.approved.line, 'unapproved', 'the plan is not approved: the run needs "approved: <YYYY-MM-DD>, by user" in the front matter');
  }
  const counts = reportLines === null ? null
    : checkReport(reportLines, fencedLines(reportLines), plan, evidence, add(FILES.report));
  gaps.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  return { mode, scenarios: plan.scenarios.length, counts, gaps, notes };
}

/** Runs the command line and returns the exit code with the text for stdout and stderr; it prints and writes nothing. */
export function run(argv: string[]): RunResult {
  try {
    const opts = parseArgs(argv);
    const { mode, scenarios, counts, gaps, notes } = checkFolder(opts.folder, opts.mode, opts.evidence);
    let stdout = '';
    if (opts.json) {
      stdout = `${JSON.stringify({ mode, scenarios, counts, gaps, notes })}\n`;
    } else {
      for (const g of gaps) stdout += `${g.file}:${g.line}: ${g.kind}: ${g.message}\n`;
      for (const note of notes) stdout += `note: ${note}\n`;
      const tally = counts === null ? '' : ` (${RESULTS.map((result) => `${counts[result]} ${result}`).join(', ')})`;
      stdout += `report-check: ${plural(scenarios, 'scenario')}${tally}, ${plural(gaps.length, 'gap')}\n`;
    }
    return { code: gaps.length > 0 ? 1 : 0, stdout, stderr: '' };
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { code: 2, stdout: '', stderr: `report-check: ${err.message}\n` };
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

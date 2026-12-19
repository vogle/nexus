#!/usr/bin/env node
// Nexus SPEC check: checks the form of dev SPEC files and the approval digest.
//
//   spec-check.mts [--closure] [--json] <file-or-folder>
//   spec-check.mts digest <file>
//
// A file is one SPEC (`<specs_dir>/SPEC-<yyyymmdd>-<slug>.md`, the form of references/spec-template.md); a folder
// stands for every `.md` file directly in it. The check reads the files, makes no network call and writes nothing.
//
// Output: one line per finding, `<path>:<line> <rule-id> <message>`; a warning's message starts with `warning: `.
// Then one summary line, `spec-check: 2 files, 1 error, 0 warnings`. With --json the output is one object
// {files, errors, warnings, findings: [{file, line, rule, severity, message}]}. `digest <file>` prints the approval
// digest (below) and nothing else.
// Exit code: 0 when there is no error (warnings do not count), 1 when there is an error, 2 for bad input (the
// reason goes to stderr and nothing is written to stdout): a missing option value, an unknown option, a path that
// is not a file or folder, a folder with no `.md` file, or a file over 5 MiB. Needs only Node.
//
// What it reads
//   Front matter (a `---` block on the first line; blank lines and HTML comment lines may come before it): `id`,
//   `status` (`draft`, `approved`, `implemented` or `completed`) and `approved`. A value that starts with `#` is a
//   comment (the template's). A section is a `## <Name>` heading up to the next `## ` heading. A requirement is a
//   list item `- REQ-<n>[ (REQ-<m>, ...)]: <text>`, an acceptance criterion `- AC-<n>[ (REQ-<m>, ...)]: <text>`
//   followed by indented lines, `verify: <command>` or `withdrawn: <reason>`. A list item runs on over the indented
//   lines after it and over the unindented lines right after it, up to a blank line or a heading. Scope lines are `- write:`,
//   `- read-only:` and `- forbidden:`, each with its paths in code spans (on the line or in nested list items).
//   Text in fenced code and in inline code spans never counts: a `shall` or a `[NEEDS CLARIFICATION` written
//   in backticks is only quoted.
//
// Errors (exit 1), by rule id
//   front-matter          no front matter, or no `id` or `status` in it.
//   status-invalid        a status other than the four.
//   section-missing       a required section is not there: `## Intent`, `## Requirements`, `## Acceptance`,
//   section-duplicate     `## Scope` (with `--closure` also `## Result`, rule result-missing); or it is there twice.
//   req-format, ac-format a list item that starts `REQ` or `AC` (after `-`, `*`, `+` or `1.`) but is not in the form
//                         above.
//   req-none, ac-none     a `## Requirements` or `## Acceptance` section with no requirement or no criterion.
//   req-duplicate         a REQ id used twice.      ac-duplicate: an AC id used twice.
//   req-gears             a requirement whose text does not hold the word `shall` exactly once (outside code).
//   req-failure-path      a `When` requirement (the word `When`, capital W, before its `shall`) that no
//                         `- REQ-<m> (REQ-<n>): IF ..., THEN ...` requirement names and that does not carry
//                         `· failure: none — <reason>`.
//   req-ref-unknown       an AC or REQ line whose parenthesis names a REQ id that is not defined.
//   ac-verify             an AC with neither a `verify:` line nor a `withdrawn:` line, or with one that is empty.
//   scope-path            no `write:` path at all, or a `write:` path that is absolute (`/`, `~`, a drive letter)
//                         or has a `..` segment.
//   needs-clarification   a `[NEEDS CLARIFICATION` in a SPEC whose status is not `draft`.
//   In a SPEC whose status is `completed`, req-gears and req-failure-path are warnings that end with
//   `(completed SPEC, kept as written)`: a completed SPEC is a record and is not rewritten. Every other rule stays an
//   error, and before completion (`finish` runs `--closure` on an `implemented` SPEC) both are errors.
//   approval-stale        an approval digest is recorded and differs from the digest of the file now.
//   approval-digest-form  the `approved` line says `digest:` and it is not followed by 64 lower case hex digits.
//   --closure adds (the closure check, run before a SPEC is completed):
//   result-missing        no `## Result` section.
//   result-ac             an AC with no Result line or more than one (`- AC-<n>: met ...` or
//                         `- AC-<n>: withdrawn ...`), a Result line that reads anything else (`not met`), or one
//                         for an AC that Acceptance does not define.
//
// Warnings (the exit code stays 0)
//   size                  more than 12 requirements, or more than 400 lines.
//   needs-clarification   a `[NEEDS CLARIFICATION` left in a draft.
//   approval-unbound      the status is `approved` or later and the `approved` line records no digest.
//
// The approval digest
//   Approval of a SPEC is bound to its content: on approval the `spec` stage records the digest in the front
//   matter, as the end of the `approved` line, `approved: <YYYY-MM-DD>, by user (<basis>); digest: <64 hex>`, and
//   every later check recomputes it. The digest is the SHA-256 (hex, lower case) of this text, in UTF-8:
//     `nexus-spec-digest-v1`, then for each of the four groups below, in this order, a line `<name> <count>` and
//     the lines of the group, each followed by a line end (`\n`):
//       requirements  every REQ list item of `## Requirements`: its first line and its run-on lines;
//       acceptance    every AC list item of `## Acceptance`: its first line and its run-on lines, except the
//                     `verify:` lines (a `verify:` line and the lines that run on after it, up to a
//                     `withdrawn:` line or the end of the item);
//       forbidden     the `- forbidden:` item of `## Scope` with its nested lines;
//       decisions     every line of `## Decisions`.
//   Each line is first normalized: line ends are `\n` (a `\r` is dropped), trailing whitespace is removed, and a
//   line that is then empty is left out. Nothing else is: the case, inner spacing and indentation count. The front
//   matter, Intent, the `write:` and `read-only:` lines, the `verify:` commands, Risks, Non-goals, Plan and Result
//   are not part of it, so build and finish may change them freely; a withdrawn AC is (its `withdrawn:` line is).
//   A section that is there twice counts every copy, in file order.

import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type Severity = 'error' | 'warning';
export type Finding = { file: string; line: number; rule: string; severity: Severity; message: string };
export type RunResult = { code: number; stdout: string; stderr: string };
type Line = { n: number; text: string; fenced: boolean };
type Section = { name: string; line: number; from: number; to: number };
type Item = { header: Line; rest: Line[] };
type Front = { values: Map<string, { value: string; line: number }>; end: number } | null;
type Doc = { lines: Line[]; front: Front; sections: Section[] };
type Requirement = { id: string; refs: string[]; line: number; text: string; item: Item };
type Options = { target: string; json: boolean; closure: boolean };

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REQUIREMENTS = 12;
const MAX_LINES = 400;
const REQUIRED = ['Intent', 'Requirements', 'Acceptance', 'Scope'] as const;
const STATUSES: readonly string[] = ['draft', 'approved', 'implemented', 'completed'];
const SPEC_USAGE = 'usage: spec-check.mts [--closure] [--json] <file-or-folder>\n       spec-check.mts digest <file>';
const DIGEST_VERSION = 'nexus-spec-digest-v1';

const FENCE = /^[ \t]*(`{3,}|~{3,})/;
const SECTION_HEADING = /^## +(\S.*)$/;
const ANY_HEADING = /^#{1,6}(?: |$)/;
const FRONT_KEY = /^([A-Za-z_][A-Za-z0-9_-]*):[ \t]*(.*)$/;
const BULLET = /^(?:[-*+]|\d{1,9}[.)]) /;
const REQ_LIKE = /^(?:[-*+]|\d{1,9}[.)]) +REQ\b/;
const AC_LIKE = /^(?:[-*+]|\d{1,9}[.)]) +AC\b/;
const INDENTED = /^[ \t]+\S/;
const REQ_HEADER = /^- (REQ-\d+)(?:[ \t]*\(([^)]*)\))?[ \t]*:[ \t]*(.*)$/;
const AC_HEADER = /^- (AC-\d+)(?:[ \t]*\(([^)]*)\))?[ \t]*:[ \t]*(.*)$/;
const RESULT_LINE = /^- (AC-\d+)[ \t]*:[ \t]*(.*)$/;
const SCOPE_LABEL = /^- (write|read-only|forbidden)[ \t]*:[ \t]*(.*)$/;
const FAILURE_NONE = /·[ \t]*failure:[ \t]*none[ \t]*[—–-]+[ \t]*\S/;
const DIGEST_TOKEN = /(?:^|[;,\s])digest:[ \t]*([^\s;,]*)/g;
const HEX64 = /^[0-9a-f]{64}$/;
const ABSOLUTE = /^(?:[\\/]|~|[A-Za-z]:[\\/])/;
const DOTDOT = /(?:^|[\\/])\.\.(?:$|[\\/])/;

class UsageError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// Reading a SPEC

/** The lines of a text without line ends (`\n`, `\r\n` and `\r`); a final empty piece is not a line. */
function splitLines(text: string): string[] {
  const body = text.startsWith('﻿') ? text.slice(1) : text;
  const lines = body.split(/\r\n|\r|\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Marks the lines of fenced code (the fence lines included). */
function parseLines(texts: string[]): Line[] {
  const lines: Line[] = [];
  let fence: { char: string; size: number } | null = null;
  texts.forEach((text, index) => {
    const match = FENCE.exec(text);
    let fenced = fence !== null;
    if (fence === null && match) {
      fence = { char: match[1]![0]!, size: match[1]!.length };
      fenced = true;
    } else if (fence !== null && match && match[1]![0] === fence.char && match[1]!.length >= fence.size && text.trim() === match[1]) {
      fence = null;
      fenced = true;
    }
    lines.push({ n: index + 1, text, fenced });
  });
  return lines;
}

/** The index of the `---` that opens the front matter: blank lines and HTML comment lines may come first. */
function frontStart(lines: Line[]): number {
  let i = 0;
  while (i < lines.length) {
    const text = lines[i]!.text.trim();
    if (text === '') {
      i++;
    } else if (text.startsWith('<!--')) {
      while (i < lines.length && !lines[i]!.text.includes('-->')) i++;
      i++;
    } else {
      break;
    }
  }
  return i < lines.length && lines[i]!.text.trimEnd() === '---' ? i : -1;
}

function parseFront(lines: Line[]): Front {
  const start = frontStart(lines);
  if (start === -1) return null;
  const values = new Map<string, { value: string; line: number }>();
  for (let i = start + 1; i < lines.length; i++) {
    const text = lines[i]!.text;
    if (text.trimEnd() === '---') return { values, end: i };
    const match = FRONT_KEY.exec(text);
    // a value that starts with `#` is a comment, as in the template (`approved:   # <date>, by user ...`)
    const value = match ? (match[2]!.trim().startsWith('#') ? '' : match[2]!.trim()) : '';
    if (match && !values.has(match[1]!)) values.set(match[1]!, { value, line: lines[i]!.n });
  }
  return null;
}

/** The level-2 sections (`## Name`), each with the index range of its body; only another `## ` heading ends one. */
function parseSections(lines: Line[], start: number): Section[] {
  const sections: Section[] = [];
  let open: Section | null = null;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.fenced) continue;
    const match = SECTION_HEADING.exec(line.text);
    if (!match) continue;
    if (open) open.to = i;
    open = { name: match[1]!.trimEnd(), line: line.n, from: i + 1, to: lines.length };
    sections.push(open);
  }
  return sections;
}

function parseDoc(text: string): Doc {
  const lines = parseLines(splitLines(text));
  const front = parseFront(lines);
  return { lines, front, sections: parseSections(lines, front ? front.end + 1 : 0) };
}

function sectionsNamed(doc: Doc, name: string): Section[] {
  return doc.sections.filter((section) => section.name === name);
}

/**
 * The list items in a range: a list marker at the line start (`-`, `*`, `+`, `1.`), and the lines that run on: the
 * indented lines, and the unindented lines right after it up to a blank line (a Markdown lazy continuation). A
 * heading, a list marker or fenced code ends it, and so does a blank line unless an indented line follows.
 */
function itemsIn(doc: Doc, from: number, to: number): Item[] {
  const items: Item[] = [];
  let open: Item | null = null;
  for (let i = from; i < to; i++) {
    const line = doc.lines[i]!;
    if (line.fenced) {
      open = null;
    } else if (BULLET.test(line.text)) {
      open = { header: line, rest: [] };
      items.push(open);
    } else if (line.text.trim() === '') {
      // a blank line ends the item unless an indented line follows
      let next = i + 1;
      while (next < to && doc.lines[next]!.text.trim() === '') next++;
      if (!(next < to && !doc.lines[next]!.fenced && INDENTED.test(doc.lines[next]!.text))) open = null;
    } else if (open !== null && !ANY_HEADING.test(line.text)) {
      open.rest.push(line);
    } else {
      open = null;
    }
  }
  return items;
}

function itemsOf(doc: Doc, name: string): Item[] {
  return sectionsNamed(doc, name).flatMap((section) => itemsIn(doc, section.from, section.to));
}

/** The text of a line with the inline code spans taken out, and the spans themselves (without their backticks). */
function scanCode(text: string): { plain: string; spans: string[] } {
  const runs: { at: number; size: number }[] = [];
  for (let i = 0; i < text.length; ) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    let end = i;
    while (text[end] === '`') end++;
    runs.push({ at: i, size: end - i });
    i = end;
  }
  let plain = '';
  const spans: string[] = [];
  let copied = 0;
  for (let r = 0; r < runs.length; r++) {
    const open = runs[r]!;
    if (open.at < copied) continue;
    let close = -1;
    for (let c = r + 1; c < runs.length; c++) {
      if (runs[c]!.size === open.size) {
        close = c;
        break;
      }
    }
    if (close === -1) continue;
    const end = runs[close]!;
    plain += `${text.slice(copied, open.at)} `;
    spans.push(text.slice(open.at + open.size, end.at).trim());
    copied = end.at + end.size;
    r = close;
  }
  return { plain: plain + text.slice(copied), spans };
}

function itemText(item: Item): string {
  return [item.header.text, ...item.rest.map((line) => line.text.trim())].join(' ');
}

function refsOf(parenthesis: string | undefined): string[] {
  return parenthesis === undefined ? [] : (parenthesis.match(/REQ-\d+/g) ?? []);
}

// ---------------------------------------------------------------------------------------------------------------
// The checks

function parseRequirements(doc: Doc, add: Add): Requirement[] {
  const found: Requirement[] = [];
  for (const item of itemsOf(doc, 'Requirements')) {
    if (!REQ_LIKE.test(item.header.text)) continue;
    const match = REQ_HEADER.exec(item.header.text);
    if (!match) {
      add(item.header.n, 'req-format', 'a requirement is `- REQ-<n>[ (REQ-<m>)]: <text>`');
      continue;
    }
    const text = [match[3]!, ...item.rest.map((line) => line.text.trim())].join(' ');
    found.push({ id: match[1]!, refs: refsOf(match[2]), line: item.header.n, text, item });
  }
  return found;
}

type Add = (line: number, rule: string, message: string, severity?: Severity) => void;

function checkRequirements(requirements: Requirement[], add: Add, addSentence: Add): void {
  const seen = new Set<string>();
  const covered = new Set<string>();
  for (const req of requirements) {
    if (seen.has(req.id)) add(req.line, 'req-duplicate', `${req.id} is defined twice`);
    seen.add(req.id);
    if (/^IF\b/.test(req.text)) for (const ref of req.refs) covered.add(ref);
  }
  for (const req of requirements) {
    const { plain } = scanCode(req.text);
    const shalls = plain.match(/\bshall\b/g)?.length ?? 0;
    if (shalls !== 1) addSentence(req.line, 'req-gears', `${req.id} has ${shalls === 0 ? 'no' : shalls} \`shall\`; a requirement has exactly one`);
    for (const ref of req.refs) {
      if (!seen.has(ref)) add(req.line, 'req-ref-unknown', `${req.id} names ${ref}, which is not defined`);
    }
    const before = plain.split(/\bshall\b/)[0]!;
    if (!/^IF\b/.test(req.text) && /\bWhen\b/.test(before) && !covered.has(req.id) && !FAILURE_NONE.test(plain)) {
      addSentence(req.line, 'req-failure-path', `${req.id} is a When requirement with no failure path: add \`- REQ-<m> (${req.id}): IF ..., THEN ...\` or end it with \`· failure: none — <reason>\``);
    }
  }
  if (requirements.length > MAX_REQUIREMENTS) {
    add(1, 'size', `warning: ${requirements.length} requirements; more than ${MAX_REQUIREMENTS}: propose splitting the SPEC`, 'warning');
  }
}

type Criterion = { id: string; line: number; item: Item };

function checkAcceptance(doc: Doc, requirementIds: Set<string>, add: Add): Criterion[] {
  const found: Criterion[] = [];
  const seen = new Set<string>();
  for (const item of itemsOf(doc, 'Acceptance')) {
    if (!AC_LIKE.test(item.header.text)) continue;
    const match = AC_HEADER.exec(item.header.text);
    if (!match) {
      add(item.header.n, 'ac-format', 'an acceptance criterion is `- AC-<n>[ (REQ-<m>)]: <text>`');
      continue;
    }
    const id = match[1]!;
    if (seen.has(id)) add(item.header.n, 'ac-duplicate', `${id} is defined twice`);
    seen.add(id);
    found.push({ id, line: item.header.n, item });
    for (const ref of refsOf(match[2])) {
      if (!requirementIds.has(ref)) add(item.header.n, 'req-ref-unknown', `${id} names ${ref}, which is not defined`);
    }
    if (!hasLabel(item, 'verify') && !hasLabel(item, 'withdrawn')) {
      add(item.header.n, 'ac-verify', `${id} has neither a \`verify:\` line nor a \`withdrawn:\` line`);
    } else if (emptyLabel(item, 'verify') || emptyLabel(item, 'withdrawn')) {
      add(item.header.n, 'ac-verify', `${id} has a \`verify:\` or \`withdrawn:\` line with nothing after it`);
    }
  }
  return found;
}

/** The text after `<label>:` on the line of an item that starts with the label, with the lines that run on. */
function labelText(item: Item, label: string): string | null {
  const at = item.rest.findIndex((line) => line.text.trim().startsWith(`${label}:`));
  if (at === -1) return null;
  const first = item.rest[at]!.text.trim().slice(label.length + 1);
  const more = [];
  for (let i = at + 1; i < item.rest.length && !/^(?:verify|withdrawn):/.test(item.rest[i]!.text.trim()); i++) more.push(item.rest[i]!.text);
  return [first, ...more].join(' ').trim();
}

function hasLabel(item: Item, label: string): boolean {
  return labelText(item, label) !== null;
}

function emptyLabel(item: Item, label: string): boolean {
  return labelText(item, label) === '';
}

function checkScope(doc: Doc, add: Add): void {
  const sections = sectionsNamed(doc, 'Scope');
  if (sections.length === 0) return;
  let writeLine = sections[0]!.line;
  let paths = 0;
  for (const section of sections) {
    for (const item of itemsIn(doc, section.from, section.to)) {
      const label = SCOPE_LABEL.exec(item.header.text);
      if (label?.[1] !== 'write') continue;
      writeLine = item.header.n;
      for (const path of scopePaths(item)) {
        paths++;
        if (ABSOLUTE.test(path)) add(item.header.n, 'scope-path', `write path \`${path}\` is absolute; paths are relative to the repository`);
        else if (DOTDOT.test(path)) add(item.header.n, 'scope-path', `write path \`${path}\` has a \`..\` segment`);
      }
    }
  }
  if (paths === 0) add(writeLine, 'scope-path', 'Scope has no `write:` path');
}

/** The paths of a scope item: its code spans, or without any the comma-separated words; a `<placeholder>` is none. */
function scopePaths(item: Item): string[] {
  const scanned = [item.header, ...item.rest].map((line, index) => scanCode(index === 0 ? line.text.replace(SCOPE_LABEL, '$2') : line.text));
  const spans = scanned.flatMap((s) => s.spans);
  if (spans.length > 0) return spans;
  return scanned.flatMap((s) => s.plain.split(',')).map((word) => word.replace(/^[ \t-]+/, '').trim()).filter((word) => word !== '' && !/^<.*>$/.test(word));
}

function checkClarification(doc: Doc, status: string | null, add: Add): void {
  for (const line of doc.lines) {
    if (line.fenced || !line.text.includes('[NEEDS CLARIFICATION')) continue;
    if (!scanCode(line.text).plain.includes('[NEEDS CLARIFICATION')) continue;
    if (status === 'draft') add(line.n, 'needs-clarification', 'warning: a [NEEDS CLARIFICATION is left in the draft', 'warning');
    else add(line.n, 'needs-clarification', 'a [NEEDS CLARIFICATION is left in a SPEC that is not a draft');
  }
}

export function checkSpec(text: string, file: string, closure: boolean): Finding[] {
  const findings: Finding[] = [];
  const add: Add = (line, rule, message, severity = 'error') => findings.push({ file, line, rule, severity, message });
  const doc = parseDoc(text);

  let status: string | null = null;
  if (doc.front === null) {
    add(1, 'front-matter', 'the SPEC starts with no front matter (a `---` block with `id` and `status`)');
  } else {
    for (const key of ['id', 'status']) {
      if (!doc.front.values.get(key)?.value) add(1, 'front-matter', `the front matter has no \`${key}\``);
    }
    const raw = doc.front.values.get('status');
    if (raw?.value) {
      status = raw.value.split(/\s+#/)[0]!.trim();
      if (!STATUSES.includes(status)) add(raw.line, 'status-invalid', `status \`${status}\` is not one of ${STATUSES.join(', ')}`);
    }
  }

  for (const name of [...REQUIRED, ...(closure ? ['Result'] : [])]) {
    const found = sectionsNamed(doc, name);
    if (found.length === 0) add(1, name === 'Result' ? 'result-missing' : 'section-missing', `the SPEC has no \`## ${name}\` section`);
    for (const extra of found.slice(1)) add(extra.line, 'section-duplicate', `\`## ${name}\` appears twice`);
  }

  // A completed SPEC is kept as written: its requirement sentences are only advice.
  const addSentence: Add = (line, rule, message) => {
    if (status === 'completed') add(line, rule, `warning: ${message} (completed SPEC, kept as written)`, 'warning');
    else add(line, rule, message);
  };
  const requirements = parseRequirements(doc, add);
  checkRequirements(requirements, add, addSentence);
  for (const [name, rule, like] of [['Requirements', 'req-none', REQ_LIKE], ['Acceptance', 'ac-none', AC_LIKE]] as const) {
    const present = sectionsNamed(doc, name);
    if (present.length > 0 && itemsOf(doc, name).every((item) => !like.test(item.header.text))) {
      add(present[0]!.line, rule, `\`## ${name}\` has no ${name === 'Requirements' ? 'requirement' : 'acceptance criterion'}`);
    }
  }
  const criteria = checkAcceptance(doc, new Set(requirements.map((req) => req.id)), add);
  checkScope(doc, add);
  checkClarification(doc, status, add);
  if (doc.lines.length > MAX_LINES) add(1, 'size', `warning: ${doc.lines.length} lines; more than ${MAX_LINES}: propose splitting the SPEC`, 'warning');
  if (closure) checkResult(doc, criteria, add);
  return findings;
}

function checkResult(doc: Doc, criteria: Criterion[], add: Add): void {
  const sections = sectionsNamed(doc, 'Result');
  if (sections.length === 0) return;
  const results = new Map<string, { line: number; text: string }[]>();
  for (const section of sections) {
    for (const item of itemsIn(doc, section.from, section.to)) {
      const match = RESULT_LINE.exec(item.header.text);
      if (match) results.set(match[1]!, [...(results.get(match[1]!) ?? []), { line: item.header.n, text: match[2]!.trim() }]);
    }
  }
  const known = new Set(criteria.map((criterion) => criterion.id));
  for (const criterion of criteria) {
    const lines = results.get(criterion.id) ?? [];
    if (lines.length === 0) {
      add(sections[0]!.line, 'result-ac', `${criterion.id} has no Result line`);
    } else if (lines.length > 1) {
      add(lines[1]!.line, 'result-ac', `${criterion.id} has ${lines.length} Result lines; it has exactly one`);
    } else if (!/^(?:met|withdrawn)(?![\p{L}\p{N}_])/u.test(lines[0]!.text)) {
      add(lines[0]!.line, 'result-ac', `${criterion.id} reads \`${lines[0]!.text.slice(0, 40)}\`, not \`met\` or \`withdrawn\``);
    }
  }
  for (const [id, lines] of results) {
    if (!known.has(id)) add(lines[0]!.line, 'result-ac', `the Result names ${id}, which Acceptance does not define`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The approval digest

/** The lines of one group, normalized: trailing whitespace removed, empty lines left out. */
function normalized(lines: Line[]): string[] {
  return lines.map((line) => line.text.trimEnd()).filter((text) => text !== '');
}

function acceptanceLines(item: Item): Line[] {
  const kept = [item.header];
  let inVerify = false;
  for (const line of item.rest) {
    const text = line.text.trim();
    if (text.startsWith('verify:')) inVerify = true;
    else if (text.startsWith('withdrawn:')) inVerify = false;
    if (!inVerify) kept.push(line);
  }
  return kept;
}

/** The approval digest of a SPEC text: see the header comment for exactly what it covers. */
export function digestOf(text: string): string {
  const doc = parseDoc(text);
  const requirements = itemsOf(doc, 'Requirements').filter((item) => REQ_LIKE.test(item.header.text)).flatMap((item) => [item.header, ...item.rest]);
  const acceptance = itemsOf(doc, 'Acceptance').filter((item) => AC_LIKE.test(item.header.text)).flatMap(acceptanceLines);
  const forbidden = itemsOf(doc, 'Scope').filter((item) => SCOPE_LABEL.exec(item.header.text)?.[1] === 'forbidden').flatMap((item) => [item.header, ...item.rest]);
  const decisions = sectionsNamed(doc, 'Decisions').flatMap((section) => doc.lines.slice(section.from, section.to));
  const hash = createHash('sha256');
  hash.update(`${DIGEST_VERSION}\n`);
  for (const [name, lines] of [['requirements', requirements], ['acceptance', acceptance], ['forbidden', forbidden], ['decisions', decisions]] as const) {
    const kept = normalized(lines);
    hash.update(`${name} ${kept.length}\n`);
    for (const line of kept) hash.update(`${line}\n`);
  }
  return hash.digest('hex');
}

/** What the `approved` line records: the digest, `null` when it records none, or `'bad'` with its line. */
export function recordedDigest(text: string): { state: 'none' } | { state: 'bad' | 'ok'; value: string; line: number } {
  const front = parseFront(parseLines(splitLines(text)));
  const approved = front?.values.get('approved');
  if (!approved) return { state: 'none' };
  const tokens = [...approved.value.matchAll(DIGEST_TOKEN)];
  if (tokens.length === 0) return { state: 'none' };
  const value = tokens.at(-1)![1]!;
  return { state: HEX64.test(value) ? 'ok' : 'bad', value, line: approved.line };
}

function checkApproval(text: string, file: string, findings: Finding[]): void {
  const statusMatch = parseFront(parseLines(splitLines(text)))?.values.get('status');
  const status = statusMatch ? statusMatch.value.split(/\s+#/)[0]!.trim() : null;
  const recorded = recordedDigest(text);
  const approvedLine = parseFront(parseLines(splitLines(text)))?.values.get('approved')?.line ?? 1;
  const add = (line: number, rule: string, message: string, severity: Severity): void => {
    findings.push({ file, line, rule, severity, message });
  };
  if (recorded.state === 'bad') {
    add(recorded.line, 'approval-digest-form', 'the `approved` line says `digest:` without 64 lower case hex digits', 'error');
  } else if (recorded.state === 'ok') {
    const now = digestOf(text);
    if (now !== recorded.value) {
      add(recorded.line, 'approval-stale', `the requirements, acceptance criteria, forbidden paths or decisions changed after approval (recorded ${recorded.value.slice(0, 12)}…, now ${now.slice(0, 12)}…): approve the SPEC again`, 'error');
    }
  } else if (status !== null && status !== 'draft' && STATUSES.includes(status)) {
    add(approvedLine, 'approval-unbound', `warning: the approval records no digest (\`approved: <date>, by user (<basis>); digest: <hex>\`); a change after approval would go unnoticed`, 'warning');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Command line

function readSpec(path: string): string {
  let size: number;
  try {
    size = statSync(path).size;
  } catch (err) {
    throw new UsageError(`cannot read ${path}: ${errorCode(err)}`);
  }
  if (size > MAX_BYTES) throw new UsageError(`${path} is over 5 MiB`);
  try {
    return new TextDecoder('utf-8').decode(readFileSync(path));
  } catch (err) {
    throw new UsageError(`cannot read ${path}: ${errorCode(err)}`);
  }
}

function errorCode(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code ?? (err instanceof Error ? err.message : String(err));
}

/** The files a target stands for: itself, or the `.md` files directly in a folder, by name. */
function filesOf(target: string): string[] {
  let info;
  try {
    info = statSync(target);
  } catch (err) {
    throw new UsageError(`cannot read ${target}: ${errorCode(err)}`);
  }
  if (info.isFile()) return [target];
  if (!info.isDirectory()) throw new UsageError(`${target} is neither a file nor a folder`);
  const names = readdirSync(target).filter((name) => name.endsWith('.md') && lstatSync(join(target, name)).isFile()).sort();
  if (names.length === 0) throw new UsageError(`no .md file in ${target}`);
  return names.map((name) => join(target, name));
}

function parseArgs(argv: string[]): Options | { digest: string } {
  if (argv[0] === 'digest') {
    if (argv.length !== 2 || argv[1]!.startsWith('-')) throw new UsageError(SPEC_USAGE);
    return { digest: argv[1]! };
  }
  let target: string | null = null;
  let json = false;
  let closure = false;
  for (const arg of argv) {
    if (arg === '--json') json = true;
    else if (arg === '--closure') closure = true;
    else if (arg.startsWith('-')) throw new UsageError(`unknown argument: ${arg}`);
    else if (target === null) target = arg;
    else throw new UsageError('give one file or folder');
  }
  if (target === null) throw new UsageError(SPEC_USAGE);
  return { target, json, closure };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function run(argv: string[]): RunResult {
  try {
    const opts = parseArgs(argv);
    if ('digest' in opts) return { code: 0, stdout: `${digestOf(readSpec(opts.digest))}\n`, stderr: '' };
    const files = filesOf(opts.target);
    const findings: Finding[] = [];
    for (const file of files) {
      const text = readSpec(file);
      findings.push(...checkSpec(text, file, opts.closure));
      checkApproval(text, file, findings);
    }
    const errors = findings.filter((finding) => finding.severity === 'error').length;
    const warnings = findings.length - errors;
    let stdout = '';
    if (opts.json) {
      stdout = `${JSON.stringify({ files: files.length, errors, warnings, findings })}\n`;
    } else {
      for (const f of findings) stdout += `${f.file}:${f.line} ${f.rule} ${f.message}\n`;
      stdout += `spec-check: ${plural(files.length, 'file')}, ${plural(errors, 'error')}, ${plural(warnings, 'warning')}\n`;
    }
    return { code: errors > 0 ? 1 : 0, stdout, stderr: '' };
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { code: 2, stdout: '', stderr: `spec-check: ${err.message}\n` };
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

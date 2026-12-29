#!/usr/bin/env node
// Nexus task draft: checks the draft of a new issue before the task pack shows it and before it registers it
// (SPEC-20261229-task-push REQ-5, REQ-6).
//
//   task-draft.mts check <draft folder> --repo <owner>/<repo> --labels <JSON file> [--json]
//
// <draft folder> holds the draft as four files:
//   title.txt      the title. One `\n` after it is allowed and is not part of the title; the `\r` of a `\r\n` is title-hidden.
//   body.md        the body, taken as it is.
//   labels.txt     one label per line; empty lines are skipped. A missing or empty file means none.
//   assignees.txt  one assignee per line, in the same way.
// Anything else in the folder is not read (`push` keeps its first draft in a `draft/` folder there).
// --labels is the output of `gh api "repos/<owner>/<repo>/labels?per_page=100" --paginate --slurp`: a list of pages, each a
// list of objects with a `name`. A flat list of such objects is taken too.
//
// The script reads the files it is given, makes no network call (no network), starts no process and writes nothing. The draft
// may hold a key or a private name, so no output repeats a piece of it, of the labels file or of the command line: a problem
// says the file, the line, the rule and at most a position or a count. Characters are counted as Unicode code points.
//
// Rules, each a problem of its own:
// title-empty         the title is empty or only white space.
// title-lines         the title has more than one line.
// title-long          the title is over 256 characters.
// title-hidden        the title holds a control character (a tab too) or an invisible one (below).
// body-long           the body is over 65,536 characters. An empty body is accepted.
// body-hidden         the body holds one, other than its line ends (`\n`, `\r\n`) and tabs; one problem per line of the body.
// label-unsafe        the label holds `'` (it would end a single-quoted shell word), `,` or `"` (gh reads the value of --label as
//                     CSV, so it would split it or change it), or starts with `-`. Refused even when the repository has it.
// label-hidden        the label holds a control or invisible character. Refused even when the repository has it.
// label-unknown       the repository has no label of exactly this name (case and spaces count).
// label-duplicate     the label stands on an earlier line.
// assignee-bad        the assignee is not `@me` and not a GitHub login: letters, digits and single inner hyphens, with one
//                     `_<letters and digits>` at the end for a managed user (`name_company`), at most 39 characters in all.
// assignee-duplicate  the assignee stands on an earlier line (a login counts without its case).
//
// Invisible characters are all that draw nothing: at least those `task-state.mts` refuses in a title (zero-width and
// bidirectional controls, the byte order mark), and also the soft hyphen, the Arabic letter mark, the line and paragraph
// separators, the blank fillers and the tag characters. The zero-width joiner (U+200D) is one of them, so an emoji joined from
// several (a family, a profession) is refused, and so is a flag made of tag characters. Variation selectors are accepted: they
// stand after many plain emoji.
//
// Digest: an accepted draft prints one SHA-256 (hex) of the JSON list [repo, title, body, labels, assignees], so any change of
// a field, of an order or of the place of a text gives another one. It covers the title without its line end, which is the
// title `"$(cat title.txt)"` gives gh: that drops the `\n` and would keep a `\r`. A refused draft prints no digest.
//
// Output: `digest <hex>` for an accepted draft or one line per problem (`<file>:<line> <rule> <message>`), then a summary line;
// with --json one object instead: accepted, digest (only when accepted), labels and assignees (counts), problems.
// Exit code: 0 when the draft is accepted, 1 when it is refused, 2 for bad input (the reason goes to stderr and nothing to
// stdout): a command line that is not the usage, a missing folder or file, a symbolic link for the folder or any file, a file
// that is over its size limit or not valid UTF-8, a labels file that is not a JSON list of labels. Needs only Node.

import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs, TextDecoder } from 'node:util';

export type Result = { code: number; stdout: string; stderr: string };
export type Problem = { file: string; line: number; rule: string; message: string };
type Entry = { text: string; line: number };
type Draft = { title: string; body: string; labels: Entry[]; assignees: Entry[] };
type Options = { folder: string; repo: string; labels: string; json: boolean };

const TITLE = 'title.txt';
const BODY = 'body.md';
const LABELS = 'labels.txt';
const ASSIGNEES = 'assignees.txt';
const MAX_TITLE = 256;
const MAX_BODY = 65_536;
const MIB = 1024 * 1024;
/** Well over the longest body GitHub takes (65,536 characters of four bytes). */
const MAX_DRAFT_MIB = 1;
const MAX_LABELS_MIB = 5;

/** The controls, the line and paragraph separators, and everything that draws nothing, without the variation selectors. */
const HIDDEN = /[\p{Cc}\u2028\u2029\ufff9-\ufffb]|(?!\p{Variation_Selector})\p{Default_Ignorable_Code_Point}/u;
const LINE_END = /\r\n|\n/;
const UNSAFE_LABEL = /^-|['",]/;
const LOGIN = /^(?=.{1,39}$)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*(?:_[A-Za-z0-9]+)?$/;
const REPO = /^(?!-)[A-Za-z0-9._-]+\/(?!\.{1,2}$)[A-Za-z0-9._-]+$/;
const USAGE = 'usage: task-draft.mts check <draft folder> --repo <owner>/<repo> --labels <JSON file> [--json]';

class UsageError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// Reading the files

/** What stands at a path, not following a link; undefined when nothing does. `what` names it in a reason. */
function infoOf(path: string, what: string): ReturnType<typeof lstatSync> | undefined {
  let info;
  try {
    info = lstatSync(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new UsageError(`${what} cannot be read`);
  }
  if (info.isSymbolicLink()) throw new UsageError(`${what} is a symbolic link`);
  return info;
}

/** The text of a file, or undefined when there is none. A byte order mark stays in the text, so the checks see it. */
function readText(path: string, what: string, maxMib: number): string | undefined {
  const info = infoOf(path, what);
  if (info === undefined) return undefined;
  if (!info.isFile()) throw new UsageError(`${what} is not a file`);
  if (info.size > maxMib * MIB) throw new UsageError(`${what} is over ${maxMib} MiB`);
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch {
    throw new UsageError(`${what} cannot be read`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new UsageError(`${what} is not valid UTF-8`);
  }
}

function readRequired(path: string, what: string, maxMib: number): string {
  const text = readText(path, what, maxMib);
  if (text === undefined) throw new UsageError(`${what} does not exist`);
  return text;
}

/** The lines of a list file that hold something, each with its number. */
function entriesOf(text: string): Entry[] {
  return text.split(LINE_END).map((line, index) => ({ text: line, line: index + 1 })).filter((entry) => entry.text !== '');
}

function readDraft(given: string): Draft {
  // Without `resolve` a slash after the name of a link would make lstat follow it.
  const folder = resolve(given);
  const info = infoOf(folder, 'the draft folder');
  if (info === undefined) throw new UsageError('the draft folder does not exist');
  if (!info.isDirectory()) throw new UsageError('the draft folder is not a folder');
  return {
    title: readRequired(join(folder, TITLE), TITLE, MAX_DRAFT_MIB).replace(/\n$/, ''),
    body: readRequired(join(folder, BODY), BODY, MAX_DRAFT_MIB),
    labels: entriesOf(readText(join(folder, LABELS), LABELS, MAX_DRAFT_MIB) ?? ''),
    assignees: entriesOf(readText(join(folder, ASSIGNEES), ASSIGNEES, MAX_DRAFT_MIB) ?? ''),
  };
}

/** The names of the repository's labels, from a list of pages or a flat list. */
function readLabelNames(path: string): Set<string> {
  const text = readRequired(resolve(path), 'the --labels file', MAX_LABELS_MIB);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    // The message of JSON.parse quotes the text, so it is not passed on.
    throw new UsageError('the --labels file is not JSON');
  }
  if (!Array.isArray(data)) throw new UsageError('the --labels file is not a list of labels');
  return new Set(data.flat(1).map((item: unknown) => {
    const name = typeof item === 'object' && item !== null ? (item as { name?: unknown }).name : undefined;
    if (typeof name !== 'string') throw new UsageError('the --labels file holds an entry that is not a label with a name');
    return name;
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// The checks

const lengthOf = (text: string): number => [...text].length;

/** The position (from 1, in code points) of the first hidden character of a line, or null when it has none. */
function hiddenAt(line: string): number | null {
  const at = line.search(HIDDEN);
  return at === -1 ? null : lengthOf(line.slice(0, at)) + 1;
}

function hiddenProblems(file: string, rule: string, lines: string[]): Problem[] {
  return lines.flatMap((line, index) => {
    const at = hiddenAt(line);
    return at === null ? [] : [{ file, line: index + 1, rule, message: `character ${at} of the line is a control or invisible character` }];
  });
}

function titleProblems(title: string): Problem[] {
  if (title.trim() === '') return [{ file: TITLE, line: 1, rule: 'title-empty', message: 'the title is empty' }];
  const lines = title.split(LINE_END);
  const length = lengthOf(title);
  return [
    ...(lines.length > 1 ? [{ file: TITLE, line: 2, rule: 'title-lines', message: `the title has ${lines.length} lines, not one` }] : []),
    ...(length > MAX_TITLE ? [{ file: TITLE, line: 1, rule: 'title-long', message: `the title has ${length} characters, over ${MAX_TITLE}` }] : []),
    ...hiddenProblems(TITLE, 'title-hidden', lines),
  ];
}

function bodyProblems(body: string): Problem[] {
  const length = lengthOf(body);
  return [
    ...(length > MAX_BODY ? [{ file: BODY, line: 1, rule: 'body-long', message: `the body has ${length} characters, over ${MAX_BODY}` }] : []),
    // A tab is allowed here; a space in its place keeps the positions.
    ...hiddenProblems(BODY, 'body-hidden', body.replaceAll('\t', ' ').split(LINE_END)),
  ];
}

/** The line each value stands on first, by the key two equal values share. */
function firstLines(entries: Entry[], keyOf: (text: string) => string): Map<string, number> {
  return new Map([...entries].reverse().map((entry) => [keyOf(entry.text), entry.line]));
}

function labelProblems(labels: Entry[], known: Set<string>): Problem[] {
  const first = firstLines(labels, (text) => text);
  return labels.flatMap(({ text, line }) => {
    const problem = (rule: string, message: string): Problem[] => [{ file: LABELS, line, rule, message }];
    if (UNSAFE_LABEL.test(text)) return problem('label-unsafe', 'the label holds a quote or a comma, or starts with a hyphen, so it cannot go on a command line');
    const at = hiddenAt(text);
    if (at !== null) return problem('label-hidden', `character ${at} of the label is a control or invisible character`);
    if (!known.has(text)) return problem('label-unknown', 'the repository has no label of this name');
    return first.get(text) === line ? [] : problem('label-duplicate', `the label is on line ${first.get(text)} already`);
  });
}

function assigneeProblems(assignees: Entry[]): Problem[] {
  const keyOf = (text: string): string => text.toLowerCase();
  const first = firstLines(assignees, keyOf);
  return assignees.flatMap(({ text, line }) => {
    const problem = (rule: string, message: string): Problem[] => [{ file: ASSIGNEES, line, rule, message }];
    if (text !== '@me' && !LOGIN.test(text)) return problem('assignee-bad', 'the assignee is neither @me nor a GitHub login');
    const earlier = first.get(keyOf(text));
    return earlier === line ? [] : problem('assignee-duplicate', `the assignee is on line ${earlier} already`);
  });
}

/** The digest of what is registered. JSON keeps the fields apart: no text can look like the end of its field. */
function digestOf(repo: string, draft: Draft): string {
  const fields = [repo, draft.title, draft.body, draft.labels.map(({ text }) => text), draft.assignees.map(({ text }) => text)];
  return createHash('sha256').update(JSON.stringify(fields), 'utf8').digest('hex');
}

// ---------------------------------------------------------------------------------------------------------------
// The command line

/** The options and the other arguments. A reason names no argument: it could be a piece of the draft in the wrong place. */
function splitArgs(args: string[]) {
  try {
    return parseArgs({
      args, allowPositionals: true,
      options: { repo: { type: 'string', multiple: true }, labels: { type: 'string', multiple: true }, json: { type: 'boolean' } },
    });
  } catch (err) {
    const unknown = (err as NodeJS.ErrnoException).code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION';
    throw new UsageError(unknown ? 'unknown option' : 'an option needs a value, or has one it does not take');
  }
}

function single(values: string[] | undefined, name: string): string {
  if (values === undefined) throw new UsageError(`check needs ${name}`);
  if (values.length > 1) throw new UsageError(`${name} is given twice`);
  return values[0]!;
}

function readOptions(args: string[]): Options {
  const { values, positionals } = splitArgs(args);
  const [mode, folder, ...rest] = positionals;
  if (mode === undefined) throw new UsageError('no mode given');
  if (mode !== 'check') throw new UsageError('unknown mode');
  if (folder === undefined || folder === '') throw new UsageError('no draft folder given');
  if (rest.length > 0) throw new UsageError('unexpected argument');
  const repo = single(values.repo, '--repo <owner>/<repo>');
  if (!REPO.test(repo)) throw new UsageError('--repo must be <owner>/<repo>');
  return { folder, repo, labels: single(values.labels, '--labels <JSON file>'), json: values.json ?? false };
}

function checkMode({ folder, repo, labels: labelsFile, json }: Options): Result {
  const draft = readDraft(folder);
  const known = readLabelNames(labelsFile);
  const problems = [...titleProblems(draft.title), ...bodyProblems(draft.body), ...labelProblems(draft.labels, known), ...assigneeProblems(draft.assignees)];
  const accepted = problems.length === 0;
  const code = accepted ? 0 : 1;
  const digest = accepted ? { digest: digestOf(repo, draft) } : {};
  const counts = { labels: draft.labels.length, assignees: draft.assignees.length };
  if (json) return { code, stdout: `${JSON.stringify({ accepted, ...digest, ...counts, problems }, null, 2)}\n`, stderr: '' };
  const lines = [
    ...problems.map((p) => `${p.file}:${p.line} ${p.rule} ${p.message}`),
    ...Object.values(digest).map((hex) => `digest ${hex}`),
    `task-draft check: ${counts.labels} labels, ${counts.assignees} assignees, ${problems.length} problems`,
  ];
  return { code, stdout: `${lines.join('\n')}\n`, stderr: '' };
}

/** Runs one command line (without `node` and the script path); never throws for bad input. */
export function run(args: string[]): Result {
  try {
    return checkMode(readOptions(args));
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { code: 2, stdout: '', stderr: `task-draft: ${err.message}\n${USAGE}\n` };
  }
}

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

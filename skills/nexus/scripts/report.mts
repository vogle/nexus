#!/usr/bin/env node
// Nexus report: the deterministic parts of `/nexus report` (workflows/report.md), which files a bug report or a
// feature request on vogle/nexus after the user has seen it.
//
//   report.mts redact <file> --project <absolute folder> [--home <absolute folder>] [--names <file>]
//   report.mts fingerprint [<file>|-] [--marker]
//   report.mts link <body file> --title-file <file> --kind <bug|feature>
//
// redact       Prints the text of <file> with what must not reach a public issue replaced: the project folder
//              (`<project>`), the home folder (`~`; default: this user's), e-mail addresses and the tokens and keys of
//              the dev skill's key-scan (`<redacted>`, a private key block whole) and the names in the private-names
//              file (`<name>`; `--names`, else `.git/info/private-names` of the project when it exists, found with
//              `git rev-parse --git-path`, so a linked worktree works). Nothing else is changed. A one-line count of
//              what was replaced goes to stderr and never shows a value.
// fingerprint  Prints a 16-character hex value for a bug, from the minor line of the Nexus version, the pack, the stage,
//              the script name and the first error line with its quoted text, paths and numbers taken out. The facts
//              are lines `key: value` in the file (or on standard input): version, pack, stage, script, error. Only
//              `error` is needed; the others default to `unknown`. `--marker` prints the hidden marker line instead.
// link         Prints the https://github.com/vogle/nexus/issues/new link that opens the issue form of <kind> with the
//              draft filled in: the title, and each `### <label>` section of the body in the field with that label
//              (GitHub fills a form field from the query value named by its `id`). When the link would be longer than
//              8000 characters, prints the link with the template and the title only, says so on stderr, and exits 1;
//              the caller then gives the user the body to paste.
//
// The script reads the files it is given, writes nothing, makes no network call and starts no process but `git`
// (to find the private-names file). Exit code: 0 done, 1 `link` too long, 2 bad input (the reason goes to stderr and
// nothing to stdout): no mode, an unknown mode or option, a missing file, a relative folder, no error line. Needs only Node.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type Result = { code: number; stdout: string; stderr: string };
export type Field = readonly [label: string, id: string];
export type Form = { template: string; fields: readonly Field[] };
export type Kind = 'bug' | 'feature';

const USAGE = [
  'usage: report.mts redact <file> --project <absolute folder> [--home <absolute folder>] [--names <file>]',
  '       report.mts fingerprint [<file>|-] [--marker]',
  '       report.mts link <body file> --title-file <file> --kind <bug|feature>',
].join('\n');

/**
 * The pattern of skills/nexus-dev/scripts/key-scan, written the same (an ERE that JavaScript reads the same way).
 * tests/report.test.mts compares this string with that file, so the two cannot drift apart.
 */
export const KEY_PATTERN = '(^|[^A-Za-z0-9_-])(sk-ant-[A-Za-z0-9_-]{20,}|sk-(proj|svcacct|admin)-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35})|-----BEGIN ([A-Z]+ )*PRIVATE KEY( BLOCK)?-----';

/**
 * The two issue forms of .github/ISSUE_TEMPLATE/ as the drafts use them: the sections in order, each with the `id` of
 * the form field that holds it. The order is the order of a draft body and of the form; tests/report-workflow.test.mts
 * compares this table with the two form files and with references/issue-format.md.
 */
export const FORMS: Record<Kind, Form> = {
  bug: {
    template: 'bug_report.yml',
    fields: [
      ['What happened', 'happened'],
      ['What you expected', 'expected'],
      ['Nexus version', 'version'],
      ['Pack', 'pack'],
      ['Stage', 'stage'],
      ['Failing command and exit code', 'command'],
      ['Error output', 'error'],
      ['Environment', 'environment'],
      ['Additional context', 'context'],
    ],
  },
  feature: {
    template: 'feature_request.yml',
    fields: [
      ['Problem', 'problem'],
      ['Wished behavior', 'wished'],
      ['Pack', 'pack'],
    ],
  },
};

export const ISSUES_NEW = 'https://github.com/vogle/nexus/issues/new';
export const LINK_LIMIT = 8000;
const REDACTED = '<redacted>';
const MARKER_PREFIX = 'nexus-report:fp:';
const NO_RESPONSE = '_No response_';

class UsageError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// redact

export type Counts = { project: number; home: number; email: number; key: number; name: number };

const PEM_BLOCK = new RegExp(
  '-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----(?:[\\s\\S]*?-----END (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----|(?:(?:\\r?\\n|(?:\\\\r)?\\\\n)[A-Za-z0-9+/=]{32,})*)',
  'g',
);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A folder as the spellings a text may hold: with / and with \, and its real path when the folder exists. */
function folderSpellings(folder: string): string[] {
  const stripped = folder.length > 1 ? folder.replace(/[\\/]+$/, '') : folder;
  if (stripped === '' || stripped === '/' || /^[A-Za-z]:$/.test(stripped)) return [];
  const bases = new Set([stripped]);
  try {
    bases.add(realpathSync(stripped));
  } catch {
    // a folder that is not on this machine (a log from another one) is replaced as written
  }
  const spellings = new Set<string>();
  for (const base of bases) {
    spellings.add(base);
    spellings.add(base.replaceAll('\\', '/'));
    spellings.add(base.replaceAll('/', '\\'));
  }
  return [...spellings].sort((a, b) => b.length - a.length);
}

/** Replaces each spelling of a folder where it stands as a whole path (not as the start of another folder's name). */
function replaceFolder(text: string, folder: string, replacement: string, count: () => void): string {
  let result = text;
  for (const spelling of folderSpellings(folder)) {
    const pattern = new RegExp(`(?<![\\w.~-])${escapeRegExp(spelling)}(?![\\w-]|\\.\\w)`, 'g');
    result = result.replace(pattern, () => {
      count();
      return replacement;
    });
  }
  return result;
}

export function redact(text: string, options: { project: string; home: string; names: readonly string[] }): { text: string; counts: Counts } {
  const counts: Counts = { project: 0, home: 0, email: 0, key: 0, name: 0 };
  let result = text.replace(PEM_BLOCK, () => {
    counts.key += 1;
    return REDACTED;
  });
  result = result.replace(new RegExp(KEY_PATTERN, 'g'), (_match, lead: string | undefined, key: string | undefined) => {
    counts.key += 1;
    return key !== undefined ? `${lead ?? ''}${REDACTED}` : REDACTED;
  });
  result = result.replace(EMAIL, () => {
    counts.email += 1;
    return REDACTED;
  });
  result = replaceFolder(result, options.project, '<project>', () => { counts.project += 1; });
  result = replaceFolder(result, options.home, '~', () => { counts.home += 1; });
  const names = [...new Set(options.names.filter((name) => name !== ''))].sort((a, b) => b.length - a.length);
  for (const name of names) {
    result = result.replace(new RegExp(escapeRegExp(name), 'giu'), () => {
      counts.name += 1;
      return '<name>';
    });
  }
  return { text: result, counts };
}

function countsLine(counts: Counts): string {
  const parts = ([['project', counts.project], ['home', counts.home], ['e-mail', counts.email], ['key', counts.key], ['name', counts.name]] as const)
    .filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}`);
  return `report: redacted ${parts.length > 0 ? parts.join(', ') : 'nothing'}\n`;
}

/** The names of a private-names file: one per line, blank lines and `#` lines skipped. */
function namesOf(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));
}

/** The private-names file of the project's repository, or null when there is none. */
function defaultNamesFile(project: string): string | null {
  const asked = spawnSync('git', ['-C', project, 'rev-parse', '--git-path', 'info/private-names'], { encoding: 'utf8' });
  const candidate = asked.status === 0 && asked.stdout.trim() !== ''
    ? resolve(project, asked.stdout.trim())
    : join(project, '.git', 'info', 'private-names');
  return isFile(candidate) ? candidate : null;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function readFileText(path: string, what: string): string {
  if (!isFile(path)) throw new UsageError(`${what} ${path} is not a readable file`);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)).replace(/\r\n?/g, '\n');
  } catch {
    throw new UsageError(`${what} ${path} is not valid UTF-8 text`);
  }
}

function isAbsoluteFolder(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\');
}

// ---------------------------------------------------------------------------------------------------------------
// fingerprint

export type Facts = { version: string; pack: string; stage: string; script: string; error: string };

/** The minor line of a version: 1.8.3 and v1.8.0 are both 1.8. */
export function minorLine(version: string): string {
  const match = /^v?(\d+)\.(\d+)/.exec(version.trim());
  return match ? `${match[1]}.${match[2]}` : 'unknown';
}

/** The file name of a script, given as a name, a path or a command line. */
export function scriptName(script: string): string {
  const first = script.trim().split(/\s+/).filter((word) => word !== 'node')[0] ?? '';
  const name = first.split(/[\\/]/).at(-1) ?? '';
  return name === '' ? 'unknown' : name.toLowerCase();
}

const QUOTED = /(?<![\w])(['"`])(?:(?!\1).)*\1(?!\w)/g;
const TOKEN = /[^\s()'"`,;]+/g;
const NUMBER = /\b0x[0-9a-f]+\b|\b\d+(?:[.,:]\d+)*\b/gi;

/** A token that names a file: it holds a slash and starts at a root, has two slashes or ends in an extension. */
function looksLikePath(token: string): boolean {
  if (!/[\\/]/.test(token)) return false;
  if (/^(?:[A-Za-z]:[\\/]|[\\/]|~|\.{1,2}[\\/]|<[a-z-]+>[\\/])/.test(token)) return true;
  if ((token.match(/[\\/]/g) ?? []).length >= 2) return true;
  return /\.\w{1,6}(?::\d+)*$/.test(token);
}

/** An error line with its quoted text, paths and numbers replaced, in lower case with single spaces. */
export function normalizeError(line: string): string {
  return line.trim().replace(/\s+/g, ' ')
    .replace(QUOTED, '<q>')
    .replace(TOKEN, (token) => (looksLikePath(token) ? '<path>' : token))
    .replace(NUMBER, '<n>')
    .toLowerCase();
}

export function fingerprint(facts: Facts): string {
  const parts = [minorLine(facts.version), facts.pack.trim().toLowerCase() || 'unknown', facts.stage.trim().toLowerCase() || 'unknown',
    scriptName(facts.script), normalizeError(facts.error)];
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16);
}

export function marker(value: string): string {
  return `<!-- ${MARKER_PREFIX}${value} -->`;
}

function parseFacts(text: string): Facts {
  const seen = new Map<string, string>();
  for (const line of text.split('\n')) {
    const match = /^(version|pack|stage|script|error):[ \t]*(.*)$/.exec(line);
    if (match && !seen.has(match[1]!)) seen.set(match[1]!, match[2]!.trim());
  }
  const error = seen.get('error') ?? '';
  if (error === '') throw new UsageError('the facts hold no error line (`error: <the first error line>`), so there is nothing to fingerprint');
  const get = (key: string): string => (seen.get(key) ?? '') || 'unknown';
  return { version: get('version'), pack: get('pack'), stage: get('stage'), script: get('script'), error };
}

// ---------------------------------------------------------------------------------------------------------------
// link

/** The sections of a draft body: `### <label>` headings (not inside a code fence) and the text under each. */
export function sectionsOf(body: string): Map<string, string> {
  const sections = new Map<string, string>();
  let label: string | null = null;
  let lines: string[] = [];
  let fenced = false;
  const close = (): void => {
    if (label === null) return;
    if (sections.has(label)) throw new UsageError(`the section "${label}" is in the body twice`);
    sections.set(label, lines.join('\n').replace(/^\n+|\n+$/g, ''));
  };
  for (const line of body.split('\n')) {
    if (!fenced && label === null && line.trim() !== '' && !line.startsWith('### ')) {
      throw new UsageError('the body has text before the first "### <label>" section, which the form has no field for');
    }
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^### (.+?)\s*$/.exec(line);
    if (heading) {
      close();
      label = heading[1]!;
      lines = [];
    } else if (label !== null) {
      lines.push(line);
    }
  }
  close();
  return sections;
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

export function issueLink(kind: Kind, title: string, body: string): { url: string; short: string; tooLong: boolean } {
  const form = FORMS[kind];
  const byLabel = new Map(form.fields.map(([label, id]) => [label, id] as const));
  const query: string[] = [`template=${encode(form.template)}`, `title=${encode(title)}`];
  const short = `${ISSUES_NEW}?${query.join('&')}`;
  for (const [label, value] of sectionsOf(body)) {
    const id = byLabel.get(label);
    if (id === undefined) throw new UsageError(`the section "${label}" is not in the ${kind} form (sections: ${form.fields.map(([name]) => name).join(', ')})`);
    if (value !== '' && value !== NO_RESPONSE) query.push(`${id}=${encode(value)}`);
  }
  const url = `${ISSUES_NEW}?${query.join('&')}`;
  return { url, short, tooLong: url.length > LINK_LIMIT };
}

// ---------------------------------------------------------------------------------------------------------------
// the command line

type Parsed = { positional: string[]; values: Record<string, string>; flags: Set<string> };

function parseArgs(args: string[], valued: readonly string[], flagged: readonly string[]): Parsed {
  const parsed: Parsed = { positional: [], values: {}, flags: new Set() };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === '-' || !arg.startsWith('--')) {
      parsed.positional.push(arg);
    } else if (valued.includes(arg.slice(2))) {
      const value = args[i + 1];
      if (value === undefined) throw new UsageError(`${arg} needs a value`);
      if (arg.slice(2) in parsed.values) throw new UsageError(`${arg} is given twice`);
      parsed.values[arg.slice(2)] = value;
      i += 1;
    } else if (flagged.includes(arg.slice(2))) {
      parsed.flags.add(arg.slice(2));
    } else {
      throw new UsageError(`unknown option ${arg}`);
    }
  }
  return parsed;
}

function redactMode(args: string[]): Result {
  const parsed = parseArgs(args, ['project', 'home', 'names'], []);
  if (parsed.positional.length !== 1) throw new UsageError('redact takes one file');
  const project = parsed.values.project;
  if (project === undefined) throw new UsageError('redact needs --project <absolute folder>');
  if (!isAbsoluteFolder(project)) throw new UsageError(`--project must be an absolute folder, not ${project}`);
  const home = parsed.values.home ?? homedir();
  if (!isAbsoluteFolder(home)) throw new UsageError(`--home must be an absolute folder, not ${home}`);
  const text = readFileText(parsed.positional[0]!, 'the draft');
  const namesFile = parsed.values.names ?? defaultNamesFile(project);
  const names = namesFile === null ? [] : namesOf(readFileText(namesFile, 'the names file'));
  const redacted = redact(text, { project, home, names });
  return { code: 0, stdout: redacted.text, stderr: countsLine(redacted.counts) };
}

function fingerprintMode(args: string[], stdin: () => string): Result {
  const parsed = parseArgs(args, [], ['marker']);
  if (parsed.positional.length > 1) throw new UsageError('fingerprint takes one file, or - for standard input');
  const source = parsed.positional[0];
  const text = source === undefined || source === '-' ? stdin().replace(/\r\n?/g, '\n') : readFileText(source, 'the facts file');
  const value = fingerprint(parseFacts(text));
  return { code: 0, stdout: `${parsed.flags.has('marker') ? marker(value) : value}\n`, stderr: '' };
}

function linkMode(args: string[]): Result {
  const parsed = parseArgs(args, ['title-file', 'kind'], []);
  if (parsed.positional.length !== 1) throw new UsageError('link takes one body file');
  const kind = parsed.values.kind;
  if (kind !== 'bug' && kind !== 'feature') throw new UsageError('link needs --kind bug or --kind feature');
  const titleFile = parsed.values['title-file'];
  if (titleFile === undefined) throw new UsageError('link needs --title-file <file>');
  const body = readFileText(parsed.positional[0]!, 'the body');
  const title = readFileText(titleFile, 'the title file').split('\n').map((line) => line.trim()).filter((line) => line !== '').join(' ');
  const link = issueLink(kind, title, body);
  if (!link.tooLong) return { code: 0, stdout: `${link.url}\n`, stderr: '' };
  return {
    code: 1,
    stdout: `${link.short}\n`,
    stderr: `report: link too long (${link.url.length} characters, limit ${LINK_LIMIT}): open the short link and paste the body into the form\n`,
  };
}

/** Runs one command line (without `node` and the script path); never throws for bad input. */
export function run(args: string[], stdin: () => string = () => readFileSync(0, 'utf8')): Result {
  try {
    const [mode, ...rest] = args;
    if (mode === 'redact') return redactMode(rest);
    if (mode === 'fingerprint') return fingerprintMode(rest, stdin);
    if (mode === 'link') return linkMode(rest);
    throw new UsageError(mode === undefined ? 'no mode given' : `unknown mode ${mode}`);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { code: 2, stdout: '', stderr: `report: ${err.message}\n${USAGE}\n` };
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

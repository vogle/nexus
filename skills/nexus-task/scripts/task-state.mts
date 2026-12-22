#!/usr/bin/env node
// Nexus task state: reads the task records of the task pack and works out their state and the tracker writes still to do.
//
//   task-state.mts check <task_dir> [--json]
//   task-state.mts board <task_dir> --agents <file> --prs <file> [--project <dir>] [--gh-user <login>] [--json]
//   task-state.mts plan-sync <task_dir> --agents <file> --prs <file> --issues <folder> [--project <dir>]
//                            [--gh-user <login>] [--label <state>=<name>]... [--comments-language <auto|ko|ja|en>] [--json]
//   task-state.mts language <record>
//   task-state.mts command <settings file> (--personal <personal file> [--draft] | --no-personal) --project <absolute project folder> [--json]
//   task-state.mts settings <absolute task folder> --project <absolute project folder>
//
// <task_dir> holds one record per task: `github-<owner>-<repo>-<number>.md` (the form of references/formats.md); other
// files and folders in it are ignored. The script reads the files it is given, makes no network call (no network),
// starts no process and writes nothing: the caller runs `gh` and `claude agents --json --all` and passes their JSON as files.
//
// check      The records are well formed and their source keys are unique. A record's `language` field (ko, ja or en) is the
//            one `language` works out from the text in its untrusted block; a field that differs is `language-mismatch`.
// language   Prints ko, ja or en for one record file, counted from the letters of the text inside its untrusted block
//            (Hangul, Kana and Latin letters; code, links and the fixed lines `pull` writes are not counted; too few
//            letters, Han characters alone, or a tie give en). `pull` writes the printed value into the record, so the
//            model never chooses it and the issue text never goes through a command line.
// command    The command the pack runs Claude Code with, the approvals mode and the watch mode. All three are personal settings: they are read only
//            from the personal file (`.nexus/.local/task.yaml`, kept out of git; a missing file means the defaults), from its
//            `run.command`, `run.approvals` and `run.watch`. The file must be the real file `<project>/.nexus/.local/task.yaml`: when `.nexus`,
//            `.nexus/.local` or the file is a symlink, or its real path is any other, it is `personal-file-bad` (exit 1) and
//            nothing is read from it, so a link committed to the repository cannot stand in for it. `--no-personal` ignores it
//            (the caller found that git does not ignore it); `--draft` (setup only) reads a draft kept elsewhere. A non-default value in the committed settings file (`.nexus/task.yaml`) is
//            `setting-committed` (exit 1, naming the personal file): a change to a committed file must never choose what a
//            reader's machine runs. The command is `auto` or a missing key (`claude`, called with the session's own
//            environment unchanged), a bare command name (no `/`), or an absolute path outside the project folder (`--project`,
//            compared by real path), of letters, digits and `. _ / + @ -`, not starting with `-` or `.` and not a shell builtin
//            (`source`, `eval`, `exec`, `command`, `builtin`, ...); else `command-bad`. A relative `PATH` entry (`.`, `./bin`) is
//            not seen by this check. On Windows an absolute path may also have a drive letter (`C:/tools/claude.exe`, or with
//            backslashes, which are printed as slashes because Git Bash drops them).
//            `approvals-bad` is a value that is not `attended` or `autonomous`; `watch-setting-bad` is a `run.watch` that is not `off`,
//            `summary` or `panes` (`off`, the default, shows nothing after `run` starts the sessions). A file this small reader could mistake for the
//            defaults (a quoted or merged key, a BOM, a key twice) is refused too. The script reads the files itself so that
//            a value is never put on a command line before it is checked. `board --command <name>` shows the `attach` lines
//            with that command instead of `claude`.
// settings   The `--settings` value of a launch: one `Read` allow rule on the task folder (`Read(//<path>/**)`), printed as JSON
//            on one line. The project folder and the task folder are resolved by real path (a symlink is followed) and the
//            rule is built only for a task folder strictly inside `<project>/.nexus/.local/`, of letters, digits, spaces and
//            `. _ / + @ -`; any other is `settings-path-bad` (exit 1, no value), so neither a glob character, a symlink nor the
//            project folder itself can widen the rule. On Windows the path in the rule is the POSIX form that Claude Code's
//            permission rules take (`C:\Users\a` is `//c/Users/a/**`, docs: code.claude.com/docs/en/permissions, "How path
//            patterns match"); a folder with no drive letter (a network share) gets no rule.
// board      Each record's state, from the record, the sessions (`--agents`, the JSON of `claude agents --json --all`)
//            and the pull requests (`--prs`, a list from `gh api repos/<owner>/<repo>/pulls?state=all`). A task in
//            `needs-input` carries its `claude attach <id>` line. `--project` is the project folder (default: the
//            current folder); a session is found by id, and otherwise by the name `task-<number>` in
//            `<project>/<worktree>`. A pull request counts only when it is a pull request of the record's
//            repository from a branch of that same repository (a fork's is ignored) and, with `--gh-user` (the login
//            `gh api user` prints), by that user. The title is shown in quotes, without control characters, cut at 80.
// plan-sync  The tracker writes not yet done: the comments a task's state calls for (events `start`, `pr`, `done`) and
//            the state labels (`--label running=nexus:running`, ...), each only when the issue (`--issues`, a folder with the raw `gh api`
//            JSON of each task's issue, `<record name>.issue.json`, and of its comments, `<record name>.comments.json`)
//            does not hold it already. A marker counts only in a comment of a member (OWNER, MEMBER,
//            COLLABORATOR) or of the `--gh-user`. A comment is built only
//            from the fixed templates, the state and the pull request URL, and ends with its hidden marker
//            `<!-- nexus-task:<source key>:<event> -->`. Each body is checked against its template (the state one of
//            the six, the URL a pull request address of the record's repository); one that is not is dropped and
//            reported as `comment-template`, which makes the exit code 1. The words are those of the comment language:
//            `--comments-language` (default `auto`) is `comments.language` of .nexus/task.yaml; `auto` takes each record's
//            `language` field, and ko, ja or en fixes one language for every comment. Only the words differ: the state
//            words, the marker and the checks are the same in all three.
//
// Output: one line per finding or row, then a summary line; with --json one object instead.
// Exit code: 0 when nothing is wrong, 1 when a problem is found (a record that fails `check`, or a pull request URL
// that is not one), 2 for bad input (the reason goes to stderr and nothing to stdout): no mode, an unknown mode or
// option, a missing or unreadable file or folder, a JSON file that does not parse. Needs only Node.

import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, resolve, win32 } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type Result = { code: number; stdout: string; stderr: string };
export type Problem = { file: string; line: number; rule: string; message: string };
export type Fields = Record<string, string>;
export type TaskRecord = { file: string; fields: Fields; lines: Record<string, number> };

export type Language = 'ko' | 'ja' | 'en';

export const LANGUAGES = ['ko', 'ja', 'en'] as const;
export const STATES = ['imported', 'running', 'needs-input', 'pr-open', 'done', 'failed'] as const;
const STARTED = new Set<string>(['running', 'needs-input', 'pr-open', 'done']);
const REQUIRED = ['tracker', 'repo', 'number', 'key', 'url', 'title', 'author', 'association', 'language', 'state'] as const;
const RUN_FIELDS = ['worktree', 'branch', 'session'] as const;
const BEGIN = '<!-- nexus-task:untrusted:begin -->';
const END = '<!-- nexus-task:untrusted:end -->';
const BODY_HEADING = '## Issue text (untrusted data)';
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_TITLE = 80;
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;

/**
 * A line as a forger would have to spell it to be read as a marker: Unicode compatibility forms folded (NFKC: full-width
 * letters and colons), every hyphen look-alike (U+2010 to U+2015, U+2212, U+FE63, U+FF0D) as `-`, lower case, and no
 * spaces, zero-width or bidirectional characters.
 */
const squash = (line: string): string => line.normalize('NFKC').toLowerCase()
  .replace(/[\u2010-\u2015\u2212\ufe63\uff0d]/g, '-').replace(/[\s\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');

/** A line inside the block that holds both words of a block marker (nexus and untrusted), however spelled. */
const forgedLine = (line: string): boolean => {
  const flat = squash(line);
  return flat.includes('nexus') && flat.includes('untrusted');
};

// ---------------------------------------------------------------------------------------------------------------
// The language of a text

const HANGUL = /\p{Script=Hangul}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAN = /\p{Script=Han}/u;
const LATIN = /^[\p{Script=Latin}]$/u;
const LETTER = /^\p{L}$/u;
/** The fewest Hangul or Kana letters a text needs to be called ko or ja; with fewer it is en. */
const MIN_LETTERS = 4;
/** A Hangul syllable or a Kana carries about as much as two Latin letters, so each counts twice against Latin text. */
const SCRIPT_WEIGHT = 2;
/** The lines `pull` writes itself inside the block: they say nothing about the language of the issue. */
const FIXED_LINE = /^(?:Comment by \S+ \([A-Z_]+\):|\[line removed: it looked like a record marker\]|\[cut: \d+ characters left out\])$/;

/** The words of a text without fenced code, inline code and links: they are not in the language the author wrote in. */
const proseOf = (value: string): string => value
  .replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ');

/**
 * The language of a text, from the letters in it: `ko` when Hangul is the largest share, `ja` when Kana is, otherwise
 * `en`. Hangul and Kana count twice against Latin letters (a syllable is about two letters), and a script needs at least
 * four letters. With no Hangul and at least one Kana the kanji (Han) count as Japanese too. A text with too few letters,
 * with Han characters only (it may be Chinese), or with a tie is `en`.
 */
export function languageOf(value: string): Language {
  let hangul = 0;
  let kana = 0;
  let han = 0;
  let latin = 0;
  for (const char of proseOf(value)) {
    if (HANGUL.test(char)) hangul += 1;
    else if (KANA.test(char)) kana += 1;
    else if (HAN.test(char)) han += 1;
    else if (LATIN.test(char) && LETTER.test(char)) latin += 1;
  }
  if (hangul >= MIN_LETTERS && hangul > kana && hangul * SCRIPT_WEIGHT > latin) return 'ko';
  // Japanese is often mostly kanji: once there is a Kana and no Hangul the kanji count with the Kana (Han alone may be Chinese).
  const japanese = hangul === 0 && kana >= 1 ? kana + han : kana;
  if (japanese >= MIN_LETTERS && japanese > hangul && japanese * SCRIPT_WEIGHT > latin) return 'ja';
  return 'en';
}

/** The language of the lines inside an untrusted block: the issue text, without the `Title:` word and the fixed lines. */
function blockLanguage(block: string[]): Language {
  const kept = block.map((line) => line.trim()).filter((line) => !FIXED_LINE.test(line));
  const first = kept.findIndex((line) => line !== '');
  if (first !== -1) kept[first] = kept[first]!.replace(/^Title:[ \t]*/, '');
  return languageOf(kept.join('\n'));
}

const FRONT_KEY = /^([a-z_]+):[ \t]*(.*)$/;
const REPO = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;
const AUTHOR = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\[bot\])?$/;
const ASSOCIATION = /^[A-Z][A-Z_]*$/;
const PATHLIKE = /^[A-Za-z0-9._\/-]+$/;
const WORD = /^[A-Za-z0-9._-]+$/;
const USAGE = [
  'usage: task-state.mts check <task_dir> [--json]',
  '       task-state.mts language <record>',
  '       task-state.mts command <settings file> (--personal <personal file> [--draft] | --no-personal) --project <project folder> [--json]',
  '       task-state.mts settings <absolute task folder> --project <project folder>',
  '       task-state.mts board <task_dir> --agents <file> --prs <file> [--project <dir>] [--gh-user <login>] [--command <name>] [--json]',
  '       task-state.mts plan-sync <task_dir> --agents <file> --prs <file> --issues <folder> [--project <dir>]',
  '                                [--gh-user <login>] [--label <state>=<name>]... [--comments-language <auto|ko|ja|en>] [--json]',
].join('\n');

class UsageError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// Reading the records

/** The lines of a text without line ends (`\n`, `\r\n` and `\r`); a final empty piece is not a line. */
function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function readFolder(folder: string): string[] {
  let info;
  try {
    info = statSync(folder);
  } catch {
    throw new UsageError(`${folder} does not exist`);
  }
  if (!info.isDirectory()) throw new UsageError(`${folder} is not a folder`);
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
}

function readSmallFile(path: string): string {
  let info;
  try {
    info = statSync(path);
  } catch {
    throw new UsageError(`${path} does not exist`);
  }
  if (!info.isFile()) throw new UsageError(`${path} is not a file`);
  if (info.size > MAX_BYTES) throw new UsageError(`${path} is over 5 MiB`);
  return readFileSync(path, 'utf8');
}

/** The value of a front matter title: a JSON string on one line, or null when it is not one. */
function titleOf(raw: string): string | null {
  if (!raw.startsWith('"')) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** The file name a record of this repository and number has. */
export function fileNameOf(tracker: string, repo: string, number: string): string {
  return `${tracker}-${repo.replace('/', '-')}-${number}.md`;
}

type Parsed = { record: TaskRecord; problems: Problem[]; language: Language | null };

/** One record file: its fields and every problem in its form. */
function parseRecord(file: string, text: string): Parsed {
  const problems: Problem[] = [];
  const problem = (line: number, rule: string, message: string): void => void problems.push({ file, line, rule, message });
  const lines = splitLines(text);
  const fields: Fields = {};
  const at: Record<string, number> = {};
  const record: TaskRecord = { file, fields, lines: at };
  if (lines[0] !== '---') {
    problem(1, 'front-matter', 'the record must start with a --- front matter block');
    return { record, problems, language: null };
  }
  let close = -1;
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line === '---') {
      close = index;
      break;
    }
    const match = FRONT_KEY.exec(line);
    if (match === null) {
      if (line.trim() !== '') problem(index + 1, 'front-matter', `not a key: value line: ${JSON.stringify(line.slice(0, 60))}`);
      continue;
    }
    const name = match[1]!;
    if (name in fields) problem(index + 1, 'field-duplicate', `${name} is given twice`);
    else {
      fields[name] = match[2]!.trim();
      at[name] = index + 1;
    }
  }
  if (close === -1) {
    problem(1, 'front-matter', 'the front matter block has no closing ---');
    return { record, problems, language: null };
  }
  checkFields(record, problem);
  const block = checkBody(lines, close + 1, fields.title === undefined ? null : titleOf(fields.title), problem);
  const language = block === null ? null : blockLanguage(block);
  const claimed = fields.language;
  if (language !== null && claimed !== undefined && (LANGUAGES as readonly string[]).includes(claimed) && claimed !== language) {
    problem(at.language ?? 1, 'language-mismatch', `language is ${claimed}, but the issue text in the block reads as ${language}; write the value \`task-state.mts language <record>\` prints`);
  }
  return { record, problems, language };
}

function checkFields(record: TaskRecord, problem: (line: number, rule: string, message: string) => void): void {
  const { fields, lines: at, file } = record;
  const where = (name: string): number => at[name] ?? 1;
  for (const name of REQUIRED) {
    if (fields[name] === undefined || fields[name] === '') {
      problem(1, 'field-missing', name === 'language'
        ? 'language is missing (a record written before the field existed): run /nexus:task pull <number> to refresh it'
        : `${name} is missing`);
    }
  }
  const bad = (name: string, message: string): void => problem(where(name), 'field-bad', `${name}: ${message}`);
  const { tracker, repo, number, key, url, title, author, association, language, state } = fields;
  if (tracker !== undefined && tracker !== '' && tracker !== 'github') bad('tracker', 'only github is supported');
  if (repo !== undefined && repo !== '' && !REPO.test(repo)) bad('repo', 'must be <owner>/<repo>');
  if (number !== undefined && number !== '' && !NUMBER.test(number)) bad('number', 'must be a positive integer');
  const sourced = tracker === 'github' && repo !== undefined && REPO.test(repo) && number !== undefined && NUMBER.test(number);
  if (sourced) {
    if (key !== undefined && key !== '' && key !== `github:${repo}#${number}`) bad('key', `must be github:${repo}#${number}`);
    const expectedUrl = `https://github.com/${repo}/issues/${number}`;
    if (url !== undefined && url !== '' && url !== expectedUrl) bad('url', `must be ${expectedUrl}`);
    if (file !== fileNameOf(tracker, repo, number)) {
      problem(1, 'file-name', `the file must be named ${fileNameOf(tracker, repo, number)}`);
    }
  }
  if (title !== undefined && title !== '' && titleOf(title) === null) bad('title', 'must be a JSON string on one line');
  else if (title !== undefined && title !== '' && HIDDEN.test(titleOf(title) ?? '')) bad('title', 'holds control, zero-width or bidirectional characters');
  if (author !== undefined && author !== '' && !AUTHOR.test(author)) bad('author', 'must be a GitHub login');
  if (association !== undefined && association !== '' && !ASSOCIATION.test(association)) {
    bad('association', 'must be an upper case word such as MEMBER');
  }
  if (language !== undefined && language !== '' && !(LANGUAGES as readonly string[]).includes(language)) bad('language', 'must be ko, ja or en');
  if (state !== undefined && state !== '' && !(STATES as readonly string[]).includes(state)) {
    problem(where('state'), 'state-bad', `state ${JSON.stringify(state)} is not one of ${STATES.join(', ')}`);
  }
  for (const name of RUN_FIELDS) {
    const value = fields[name];
    if (value !== undefined && value !== '' && (name === 'session' ? !WORD.test(value) : !PATHLIKE.test(value) || value.includes('..'))) {
      bad(name, 'holds characters a path or id does not');
    }
  }
  if (state !== undefined && STARTED.has(state)) {
    for (const name of RUN_FIELDS) {
      if (fields[name] === undefined || fields[name] === '') problem(where('state'), 'run-fields', `a ${state} task needs ${name}`);
    }
  }
  if (state === 'failed' && (fields.reason === undefined || fields.reason === '')) {
    problem(where('state'), 'reason-missing', 'a failed task needs a reason');
  }
}

/**
 * The body after the front matter: the issue text lives in one marked block and nowhere else. Returns the lines of the
 * block, or null when the block is not exactly one begin and one end line in order.
 */
function checkBody(
  lines: string[], from: number, title: string | null, problem: (line: number, rule: string, message: string) => void,
): string[] | null {
  let inside = false;
  let begins = 0;
  let ends = 0;
  let order = true;
  let outside = 0;
  let forged = 0;
  const block: { text: string; line: number }[] = [];
  let blockDone = false;
  for (let index = from; index < lines.length; index += 1) {
    const line = lines[index]!.trimEnd();
    if (line === BEGIN) {
      begins += 1;
      if (inside) order = false;
      inside = true;
    } else if (line === END) {
      ends += 1;
      if (!inside) order = false;
      inside = false;
      blockDone = true;
    } else if (inside) {
      if (!blockDone) block.push({ text: line, line: index + 1 });
      if (forged === 0 && forgedLine(line)) forged = index + 1;
    } else if (line !== '' && line !== BODY_HEADING && outside === 0) {
      outside = index + 1;
    }
  }
  const sound = begins === 1 && ends === 1 && order;
  if (!sound) {
    problem(from + 1, 'untrusted-block', `the issue text must sit in exactly one ${BEGIN} ... ${END} block (found ${begins} begin, ${ends} end)`);
  } else if (forged > 0) {
    problem(forged, 'untrusted-block', 'a line inside the block holds the words of a block marker (nexus and untrusted, in any spelling); a marker is only the two exact lines');
  } else if (title !== null) {
    const first = block.find((entry) => entry.text !== '');
    if (first === undefined || first.text !== `Title: ${title}`) {
      problem(first?.line ?? from + 1, 'title-block', 'the block must start with the line "Title: <the title>", the same as the title field');
    }
  }
  if (outside > 0) problem(outside, 'body-outside-block', 'text outside the untrusted block; the issue text and comments belong inside it');
  return sound ? block.map((entry) => entry.text) : null;
}

/** Every record of the folder with the problems of its form and the source keys used twice. */
export function readRecords(folder: string): { records: TaskRecord[]; problems: Problem[] } {
  const records: TaskRecord[] = [];
  const problems: Problem[] = [];
  const firstOf = new Map<string, string>();
  for (const name of readFolder(folder)) {
    const parsed = parseRecord(name, readSmallFile(join(folder, name)));
    records.push(parsed.record);
    problems.push(...parsed.problems);
    const key = parsed.record.fields.key;
    if (key === undefined || key === '') continue;
    const earlier = firstOf.get(key);
    if (earlier === undefined) firstOf.set(key, name);
    else problems.push({ file: name, line: parsed.record.lines.key ?? 1, rule: 'key-duplicate', message: `source key ${key} is also in ${earlier}` });
  }
  return { records, problems };
}

// ---------------------------------------------------------------------------------------------------------------
// Sessions and pull requests

type Agent = { id: string; sessionId: string; name: string; cwd: string; state: string; status: string; waitingFor: string };
type Pull = { number: number; state: string; merged: boolean; url: string; ref: string; repo: string; headRepo: string; login: string };
type Derived = { state: string; reason?: string; note?: string; prUrl?: string; attach?: string; waitingFor?: string };

const PULL_URL = /^https:\/\/github\.com\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)\/pull\/[1-9][0-9]*$/;

function readJsonFile(path: string): unknown {
  try {
    return JSON.parse(readSmallFile(path));
  } catch (err) {
    if (err instanceof SyntaxError) throw new UsageError(`${path} is not valid JSON`);
    throw err;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The sessions of `claude agents --json --all`: a list, or an object with an `agents` list. */
function readAgents(path: string): Agent[] {
  const data = readJsonFile(path);
  const list = Array.isArray(data) ? data : isObject(data) && Array.isArray(data.agents) ? data.agents : null;
  if (list === null) throw new UsageError(`${path} must be a list of sessions, or an object with an agents list`);
  return list.filter(isObject).map((entry) => ({
    id: text(entry.id), sessionId: text(entry.sessionId), name: text(entry.name), cwd: text(entry.cwd),
    state: text(entry.state), status: text(entry.status), waitingFor: text(entry.waitingFor),
  }));
}

/** The pull requests of `gh api repos/<owner>/<repo>/pulls?state=all`; a URL that is not a pull request is a problem. */
function readPulls(path: string): { pulls: Pull[]; problems: Problem[] } {
  const data = readJsonFile(path);
  if (!Array.isArray(data)) throw new UsageError(`${path} must be a list of pull requests`);
  const pulls: Pull[] = [];
  const problems: Problem[] = [];
  data.forEach((entry, index) => {
    if (!isObject(entry)) return;
    const url = text(entry.html_url);
    const match = PULL_URL.exec(url);
    if (match === null) {
      problems.push({ file: path, line: index + 1, rule: 'pr-url-bad', message: `pull request ${String(entry.number)} has no github.com pull request URL` });
      return;
    }
    const head = isObject(entry.head) ? entry.head : {};
    const merged = entry.merged === true || (typeof entry.merged_at === 'string' && entry.merged_at !== '');
    const headRepo = isObject(head.repo) ? text(head.repo.full_name).toLowerCase() : '';
    const login = isObject(entry.user) ? text(entry.user.login).toLowerCase() : '';
    pulls.push({ number: Number(entry.number), state: text(entry.state), merged, url, ref: text(head.ref), repo: match[1]!.toLowerCase(), headRepo, login });
  });
  return { pulls, problems };
}

/**
 * The pull request of a record's branch: open before merged before closed, then the newest. It must be a pull request of
 * the record's repository from a branch of that same repository (not a fork), and by the gh user when one is given.
 */
function pullOf(record: TaskRecord, pulls: Pull[], ghUser: string | undefined): Pull | undefined {
  const rank = (pull: Pull): number => (pull.merged ? 2 : pull.state === 'open' ? 3 : 1);
  const repo = (record.fields.repo ?? '').toLowerCase();
  return pulls
    .filter((pull) => pull.ref !== '' && pull.ref === record.fields.branch && pull.repo === repo && pull.headRepo === repo)
    .filter((pull) => ghUser === undefined || pull.login === ghUser)
    .sort((a, b) => rank(b) - rank(a) || b.number - a.number)[0];
}

/** The session of a record: by its id, else by the name `task-<number>` in the task's worktree of the project. */
function agentOf(record: TaskRecord, agents: Agent[], project: string): Agent | undefined {
  const { session, worktree, number } = record.fields;
  const byId = session === undefined || session === '' ? undefined : agents.find((agent) => agent.id === session || agent.sessionId === session);
  if (byId !== undefined) return byId;
  if (worktree === undefined || worktree === '') return undefined;
  const folder = resolve(project, worktree);
  return agents.find((agent) => agent.name === `task-${number}` && agent.cwd !== '' && resolve(agent.cwd) === folder);
}

/** A task's state now, from the record, its session and its pull request. */
function derive(record: TaskRecord, agent: Agent | undefined, pull: Pull | undefined, command = DEFAULT_COMMAND): Derived {
  const recorded = record.fields.state ?? '';
  if (recorded === 'failed' || recorded === 'imported') return { state: recorded, reason: record.fields.reason || undefined };
  if (pull !== undefined) {
    if (pull.merged) return { state: 'done', prUrl: pull.url };
    if (pull.state === 'open') return { state: 'pr-open', prUrl: pull.url };
    return { state: 'failed', prUrl: pull.url, reason: 'the pull request was closed without a merge' };
  }
  if (agent === undefined) {
    const lost = recorded === 'running' || recorded === 'needs-input';
    return { state: recorded, note: lost ? `no session found for ${record.fields.session ?? ''}` : undefined };
  }
  const attach = `${command} attach ${agent.id || agent.sessionId}`;
  if (agent.state === 'blocked' || agent.waitingFor !== '') {
    return { state: 'needs-input', attach, waitingFor: agent.waitingFor || undefined };
  }
  if (agent.state === 'done') return { state: 'needs-input', attach, note: 'the session stopped and no pull request is open' };
  return { state: 'running' };
}

// ---------------------------------------------------------------------------------------------------------------
// command

/** The command the pack runs Claude Code with when `run.command` is `auto` or missing. */
const DEFAULT_COMMAND = 'claude';
/** The personal settings file, relative to the project folder: it holds `run.command`, `run.approvals` and `run.watch` and stays out of git. */
const PERSONAL_FILE = '.nexus/.local/task.yaml';
/** A bare command name: found on PATH, no `/`. It goes first on a shell line, so no space, option, quote or shell character may be in it. */
const COMMAND_NAME = /^[A-Za-z0-9_][A-Za-z0-9._+@-]*$/;
/** Shell builtins and precommand modifiers: a name that is one of them would run its arguments or a file, not a program. */
const BUILTINS = new Set(['source', 'eval', 'exec', 'command', 'builtin', 'noglob', 'nocorrect']);
/** An absolute path to a command: `/dir/x`, and on Windows also `C:/dir/x` (a drive letter, as Git Bash takes it). */
const COMMAND_PATH = /^\/[A-Za-z0-9._/+@-]+$/;
const COMMAND_PATH_WINDOWS = /^(?:\/|[A-Za-z]:\/)[A-Za-z0-9._/+@-]+$/;
const MAX_COMMAND = 200;
const COMMAND_RULE = 'run.command must be `auto`, one command name (no `/`, not starting with `.`, not a shell builtin such as source or eval) or an absolute path outside the project folder, of letters, digits and . _ / + @ - (no space, option, quote or shell character)';

/** The real path of `path`, or when it does not exist yet, the real path of its nearest existing folder with the rest appended. */
function realPathLoose(path: string): string {
  const full = resolve(path);
  let head = full;
  let tail = '';
  for (;;) {
    try {
      const real = realpathSync.native(head);
      return tail === '' ? real : join(real, tail);
    } catch {
      const parent = dirname(head);
      if (parent === head) return full;
      tail = tail === '' ? basename(head) : join(basename(head), tail);
      head = parent;
    }
  }
}

/** True when `path` is `folder` or below it (both real paths). Windows compares without regard to case. */
function within(path: string, folder: string): boolean {
  const fold = (text: string): string => (process.platform === 'win32' ? text.toLowerCase() : text);
  const here = fold(path);
  const root = fold(folder);
  const part = process.platform === 'win32' ? win32.sep : posix.sep;
  return here === root || here.startsWith(root.endsWith(part) ? root : `${root}${part}`);
}

/**
 * The command as it goes onto a shell line. On Windows a path with a drive letter may be written with backslashes
 * (`C:\tools\claude.exe`); Git Bash, the shell of Claude Code there, would drop them, so it is used as `C:/tools/claude.exe`.
 * Any other value is as written.
 */
export function normalizeCommand(value: string, platform: string = process.platform): string {
  return platform === 'win32' && /^[A-Za-z]:[\\/]/.test(value) ? value.replaceAll('\\', '/') : value;
}

/** A command path as the file system knows it: Git Bash's `/c/dir/x` is `C:/dir/x` on Windows. */
function nativeCommandPath(command: string, platform: string): string {
  const drive = platform === 'win32' ? /^\/([A-Za-z])\/(.+)$/.exec(command) : null;
  return drive === null ? command : `${drive[1]!.toUpperCase()}:/${drive[2]!}`;
}

/**
 * Why a `run.command` value is refused, or null when it is `auto`, one command name or an absolute path. With `project`
 * (the project folder) an absolute path inside it is refused too, whatever symlinks lead there: a file of the repository
 * must not become the command that a change to the repository could swap.
 */
export function commandProblem(value: string, project?: string, platform: string = process.platform): string | null {
  if (value === 'auto') return null;
  const command = normalizeCommand(value, platform);
  if (command.length > MAX_COMMAND) return `${COMMAND_RULE}; this one is over ${MAX_COMMAND} characters`;
  const path = platform === 'win32' ? COMMAND_PATH_WINDOWS : COMMAND_PATH;
  if (BUILTINS.has(command) || (!COMMAND_NAME.test(command) && !path.test(command))) return `${COMMAND_RULE}; got ${JSON.stringify(plain(value).slice(0, MAX_TITLE))}`;
  if (project !== undefined && !COMMAND_NAME.test(command) && within(realPathLoose(nativeCommandPath(command, platform)), realPathLoose(project))) {
    return `run.command is ${JSON.stringify(command)}, a path inside the project folder: a command must be a bare name or an absolute path outside it`;
  }
  return null;
}

type RunValue = { value: string | null; line: number; problem?: string };
type RunKey = 'command' | 'approvals' | 'watch';
type RunSettings = { problems: { line: number; message: string; key: RunKey }[]; command: RunValue | null; approvals: RunValue | null; watch: RunValue | null };
/** The rule a problem of each key is reported as. */
const KEY_RULE: Record<RunKey, string> = { command: 'command-bad', approvals: 'approvals-bad', watch: 'watch-setting-bad' };

/** The scalar after `key:` of a settings line: a plain, a single-quoted or a double-quoted value, without the trailing comment. */
function scalarOf(rest: string): string | null {
  const text = rest.trim();
  const double = /^"((?:[^"\\]|\\.)*)"[ \t]*(?:#.*)?$/.exec(text);
  if (double !== null) {
    try {
      const value: unknown = JSON.parse(`"${double[1]}"`);
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  }
  const single = /^'((?:[^']|'')*)'[ \t]*(?:#.*)?$/.exec(text);
  if (single !== null) return single[1]!.replace(/''/g, "'");
  return text.replace(/(?:^|[ \t]+)#.*$/, '').trim();
}

const blankOrComment = (line: string): boolean => line.trim() === '' || line.trimStart().startsWith('#');

/**
 * `run.command`, `run.approvals` and `run.watch` of a settings file (`.nexus/task.yaml`), read from the lines of its `run:` block. A key
 * that is missing is null. Whatever this small reader cannot be sure of would silently read as the default, so it is a
 * problem instead: a byte order mark, a `run:` written inline, quoted or twice, a quoted, merged or complex key in the
 * block, a key twice, and a value that goes on to the next line.
 */
function runSettingsOf(text: string): RunSettings {
  const out: RunSettings = { problems: [], command: null, approvals: null, watch: null };
  const fail = (line: number, message: string, key: RunKey = 'command'): void => { out.problems.push({ line, message, key }); };
  if (text.startsWith('﻿')) {
    fail(1, 'the file starts with a byte order mark, so its keys cannot be read: save it as UTF-8 without one');
    return out;
  }
  const lines = splitLines(text);
  const starts = lines.flatMap((line, index) => (/^(?:run|"run"|'run')[ \t]*:/.test(line) ? [index] : []));
  if (starts.length === 0) return out;
  if (starts.length > 1) {
    fail(starts[1]! + 1, 'run is written twice: keep one run block');
    return out;
  }
  const start = starts[0]!;
  if (!/^run:[ \t]*(?:#.*)?$/.test(lines[start]!)) {
    fail(start + 1, 'run is written inline or quoted, so run.command cannot be read: write the run block as indented lines');
    return out;
  }
  let indent = -1;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (blankOrComment(line)) continue;
    const width = line.length - line.trimStart().length;
    if (width === 0) break;
    if (indent === -1) indent = width;
    if (width !== indent) continue;
    const body = line.trimStart();
    if (/^(?:<<|\?|["'])/.test(body)) {
      fail(index + 1, 'the run block has a quoted, merged or complex key, which cannot be read: write plain keys');
      continue;
    }
    const found = /^(command|approvals|watch)[ \t]*:(?:[ \t]+(.*))?$/.exec(body);
    if (found === null) continue;
    const key = found[1] as RunKey;
    if (out[key] !== null) {
      fail(index + 1, `run.${key} is written twice: keep one`, key);
      continue;
    }
    let problem: string | undefined;
    for (let next = index + 1; next < lines.length; next += 1) {
      const after = lines[next]!;
      if (blankOrComment(after)) continue;
      if (after.length - after.trimStart().length > indent) problem = `run.${key} goes on to the next line: write one value on one line`;
      break;
    }
    out[key] = problem === undefined ? { value: scalarOf(found[2] ?? ''), line: index + 1 } : { value: null, line: index + 1, problem };
  }
  return out;
}

const APPROVALS = ['attended', 'autonomous'];
const WATCH = ['off', 'summary', 'panes'];

/** A file's text; a file that does not exist is empty (the settings are then the defaults). Any other problem is bad input. */
function readOptionalFile(path: string): string {
  try {
    statSync(path);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return '';
    throw new UsageError(`${path} cannot be read`);
  }
  return readSmallFile(path);
}

/** The project folder given with `--project`: an absolute path. */
function projectOf(options: Options): string {
  const project = options.values.project;
  if (project === undefined || !isAbsolute(project)) throw new UsageError('--project must be the absolute path of the project folder');
  return project;
}

/**
 * Why the personal file may not be read, or null when it is the real file `<project>/.nexus/.local/task.yaml` (or does not
 * exist, which means the defaults). A symlink anywhere on that path, or any other real path, is refused: a link committed to
 * the repository must not make a committed file stand in for the personal one.
 */
function personalFileProblem(file: string, project: string): string | null {
  const real = realPathLoose(project);
  const wanted = join(real, '.nexus', '.local', 'task.yaml');
  const path = isAbsolute(file) ? file : resolve(file);
  for (const part of [join(project, '.nexus'), join(project, '.nexus', '.local'), join(project, '.nexus', '.local', 'task.yaml')]) {
    try {
      if (lstatSync(part).isSymbolicLink()) return `${part} is a symbolic link: the personal file must be a real file at ${PERSONAL_FILE} in the project folder`;
    } catch {
      // a part that does not exist is not a link; the real-path check below decides
    }
  }
  let found: string;
  try {
    found = realpathSync.native(path);
  } catch {
    return null; // no such file: nothing is read, the settings are the defaults
  }
  return found === wanted ? null : `the personal file must be the real file ${PERSONAL_FILE} in the project folder (${wanted}); ${JSON.stringify(plain(file).slice(0, MAX_TITLE))} resolves elsewhere`;
}

/** The problems of a settings file that this reader cannot read with certainty, as `command-bad`, `approvals-bad` or `watch-setting-bad`. */
function readerProblems(found: RunSettings, file: string): Problem[] {
  return found.problems.map((problem) => ({
    file, line: problem.line, rule: KEY_RULE[problem.key], message: problem.message,
  }));
}

/**
 * The value of a key in the committed settings file: it must be missing or the default. Anything else is `setting-committed`,
 * and says where the setting belongs.
 */
function committedProblems(found: RunSettings, file: string): Problem[] {
  const out: Problem[] = [];
  for (const [key, normal] of [['command', 'auto'], ['approvals', 'attended'], ['watch', 'off']] as const) {
    const entry = found[key];
    if (entry === null) continue;
    if (entry.problem !== undefined) {
      out.push({ file, line: entry.line, rule: KEY_RULE[key], message: entry.problem });
    } else if (entry.value !== normal) {
      const shown = JSON.stringify(plain(entry.value ?? '').slice(0, MAX_TITLE));
      out.push({
        file, line: entry.line, rule: 'setting-committed',
        message: `run.${key} is ${shown} in this committed file: it is a personal setting that a pull request must not change for someone else, so it is read only from ${PERSONAL_FILE} (kept out of git); move it there and leave ${normal} here`,
      });
    }
  }
  return out;
}

/** The command, the approvals and the watch mode: `claude`, `attended` and `off` for a missing key, else the value of the personal file or a problem. */
function commandMode(options: Options): Result {
  const project = projectOf(options);
  const committedFile = options.folder;
  const personalFile = options.flags.includes('no-personal') ? undefined : options.values.personal!;
  const problems: Problem[] = [];
  const committed = runSettingsOf(readSmallFile(committedFile));
  problems.push(...readerProblems(committed, committedFile), ...committedProblems(committed, committedFile));
  let found = runSettingsOf('');
  if (personalFile !== undefined) {
    const why = options.flags.includes('draft') ? null : personalFileProblem(personalFile, project);
    if (why !== null) problems.push({ file: personalFile, line: 1, rule: 'personal-file-bad', message: why });
    else {
      found = runSettingsOf(readOptionalFile(personalFile));
      problems.push(...readerProblems(found, personalFile));
    }
  }
  let command: string | null = DEFAULT_COMMAND;
  let source = 'auto';
  if (found.command !== null) {
    const why = found.command.problem ?? (found.command.value === null ? commandProblem('') : commandProblem(found.command.value, project));
    if (why !== null) problems.push({ file: personalFile ?? PERSONAL_FILE, line: found.command.line, rule: 'command-bad', message: why });
    else if (found.command.value !== 'auto') {
      command = normalizeCommand(found.command.value!);
      source = 'personal file';
    }
  }
  let approvals: string | null = 'attended';
  let approvalsSource = 'default';
  if (found.approvals !== null) {
    const value = found.approvals.value;
    if (found.approvals.problem !== undefined || value === null || !APPROVALS.includes(value)) {
      const message = found.approvals.problem ?? `run.approvals must be attended or autonomous; got ${JSON.stringify(plain(value ?? '').slice(0, MAX_TITLE))}`;
      problems.push({ file: personalFile ?? PERSONAL_FILE, line: found.approvals.line, rule: 'approvals-bad', message });
    } else {
      approvals = value;
      approvalsSource = 'personal file';
    }
  }
  let watch: string | null = 'off';
  let watchSource = 'default';
  if (found.watch !== null) {
    const value = found.watch.value;
    if (found.watch.problem !== undefined || value === null || !WATCH.includes(value)) {
      const message = found.watch.problem ?? `run.watch must be off, summary or panes; got ${JSON.stringify(plain(value ?? '').slice(0, MAX_TITLE))}`;
      problems.push({ file: personalFile ?? PERSONAL_FILE, line: found.watch.line, rule: 'watch-setting-bad', message });
    } else {
      watch = value;
      watchSource = 'personal file';
    }
  }
  const code = problems.length > 0 ? 1 : 0;
  if (code === 1) {
    command = null;
    approvals = null;
    watch = null;
  }
  if (options.json) {
    const report = { command, source: command === null ? null : source, approvals, approvals_source: approvals === null ? null : approvalsSource, watch, watch_source: watch === null ? null : watchSource, problems };
    return { code, stdout: `${JSON.stringify(report, null, 2)}\n`, stderr: '' };
  }
  const summary = command === null ? 'task-state command: refused\n' : `task-state command: ${command} (${source}); approvals: ${approvals} (${approvalsSource}); watch: ${watch} (${watchSource})\n`;
  return { code, stdout: problemLines(problems) + summary, stderr: '' };
}

const SETTINGS_PATH = /^\/[\p{L}\p{N} ._/+@-]+$/u;

/**
 * A real path in the form of Claude Code's permission rules (code.claude.com/docs/en/permissions, "How path patterns
 * match", read 2026-12-20): on Windows the paths are normalized to POSIX form before matching, `C:\Users\alice` becomes
 * `/c/Users/alice`, and `//c/...` is the absolute pattern. A path that has no drive letter (a network share, for one,
 * which the same page says asks for its own permission) has no such form: null.
 */
export function rulePath(path: string, platform: string = process.platform): string | null {
  if (platform !== 'win32') return path;
  const drive = /^([A-Za-z]):[\\/](.*)$/.exec(path);
  return drive === null ? null : `/${drive[1]!.toLowerCase()}/${drive[2]!.replaceAll('\\', '/')}`;
}

const SETTINGS_STRICT = 'the task folder must be strictly inside .nexus/.local/ of the project folder, by real path (a symlink that leads out, the project folder and every other folder are refused)';
const SETTINGS_CHARS = 'the task folder must be an absolute path of letters, digits, spaces and . _ / + @ - only (a glob character, a quote or another character could widen the rule)';
const SETTINGS_DRIVE = 'the task folder must be on a drive with a letter (C:\\...): Claude Code has no permission rule form for another Windows path';

/**
 * The `Read` allow rule for a task folder, or why there is none. Both paths are real paths (links followed); the rule is
 * built only for a folder strictly inside `<project>/.nexus/.local/`, of letters, digits, spaces and `. _ / + @ -`.
 */
export function settingsRule(realProject: string, realFolder: string, platform: string = process.platform): { rule: string } | { why: string } {
  const flavor = platform === 'win32' ? win32 : posix;
  const fold = (text: string): string => (platform === 'win32' ? text.toLowerCase() : text);
  const base = flavor.join(realProject, '.nexus', '.local');
  // A real path has no `.` or `..` part; one that does could climb out of the folder after the prefix check.
  if (realFolder.split(/[\\/]/).some((part) => part === '.' || part === '..')) return { why: SETTINGS_STRICT };
  if (!fold(realFolder).startsWith(`${fold(base)}${flavor.sep}`)) return { why: SETTINGS_STRICT };
  const form = rulePath(realFolder, platform);
  if (form === null) return { why: SETTINGS_DRIVE };
  if (!SETTINGS_PATH.test(form)) return { why: SETTINGS_CHARS };
  return { rule: `Read(/${form}/**)` };
}

/**
 * The `--settings` value of a launch: one `Read` allow rule on the task folder, or the reason there is none. Both paths are
 * resolved by real path, and the rule is built only for a task folder strictly inside `<project>/.nexus/.local/`.
 */
function settingsMode(options: Options): Result {
  const project = options.values.project!;
  const refuse = (why: string): Result => ({
    code: 1, stdout: problemLines([{ file: 'task_dir', line: 1, rule: 'settings-path-bad', message: why }]), stderr: '',
  });
  if (!isAbsolute(project)) return refuse('the project folder must be an absolute path that exists');
  if (!isAbsolute(options.folder)) return refuse('the task folder must be an absolute path that exists');
  let realProject: string;
  let realFolder: string;
  try {
    realProject = realpathSync.native(project);
    realFolder = realpathSync.native(options.folder);
    if (!statSync(realFolder).isDirectory()) return refuse('the task folder is not a folder');
  } catch {
    return refuse('the project folder and the task folder must exist');
  }
  const found = settingsRule(realProject, realFolder);
  if ('why' in found) return refuse(found.why);
  const settings = { permissions: { allow: [found.rule] } };
  return { code: 0, stdout: `${JSON.stringify(settings)}\n`, stderr: '' };
}

/** The command the board shows in its `attach` lines: `--command`, `claude` for `auto` or none. A bad value is bad input. */
function commandOf(options: Options): string {
  const value = options.values.command;
  if (value === undefined || value === 'auto') return DEFAULT_COMMAND;
  const why = commandProblem(value, resolve(options.values.project ?? process.cwd()));
  if (why !== null) throw new UsageError(`--command: ${why}`);
  return normalizeCommand(value);
}

// ---------------------------------------------------------------------------------------------------------------
// board

const ORDER = ['needs-input', 'pr-open', 'running', 'imported', 'failed', 'done'];
const INTERNAL = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

type Row = {
  key: string; number: number; title: string; state: string; recorded_state: string; author: string; association: string;
  external: boolean; pr_url?: string; attach?: string; waiting_for?: string; reason?: string; note?: string;
};

const plain = (value: string): string => value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');

/** A title as the board shows it: without control characters and cut at 80 characters; the screen quotes it. */
const shortTitle = (title: string): string => {
  const clean = plain(title).trim();
  return clean.length > MAX_TITLE ? `${clean.slice(0, MAX_TITLE)}…` : clean;
};

/** One row per record that passed `check`, in the order the user needs them. */
function boardRows(
  records: TaskRecord[], agents: Agent[], pulls: Pull[], project: string, ghUser: string | undefined, command: string,
): Row[] {
  const rows: Row[] = records.map((record) => {
    const f = record.fields;
    const derived = derive(record, agentOf(record, agents, project), pullOf(record, pulls, ghUser), command);
    const row: Row = {
      key: f.key!, number: Number(f.number), title: shortTitle(titleOf(f.title!) ?? ''), state: derived.state, recorded_state: f.state!,
      author: f.author!, association: f.association!, external: !INTERNAL.has(f.association!),
    };
    if (derived.prUrl !== undefined) row.pr_url = derived.prUrl;
    if (derived.attach !== undefined) row.attach = derived.attach;
    if (derived.waitingFor !== undefined) row.waiting_for = plain(derived.waitingFor);
    if (derived.reason !== undefined) row.reason = plain(derived.reason);
    if (derived.note !== undefined) row.note = plain(derived.note);
    return row;
  });
  return rows.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.key.localeCompare(b.key, 'en', { numeric: true }));
}

function rowLines(row: Row): string {
  const mark = row.external ? ` [external: ${row.association}]` : '';
  let out = `${row.state} ${row.key} ${JSON.stringify(row.title)}${mark}\n`;
  if (row.attach !== undefined) out += `  attach: ${row.attach}\n`;
  if (row.waiting_for !== undefined) out += `  waiting for: ${row.waiting_for}\n`;
  if (row.pr_url !== undefined) out += `  pull request: ${row.pr_url}\n`;
  if (row.reason !== undefined) out += `  reason: ${row.reason}\n`;
  if (row.note !== undefined) out += `  note: ${row.note}\n`;
  return out;
}

/** The records that have no problem of their own, with the problems of all. */
function usable(folder: string): { records: TaskRecord[]; problems: Problem[] } {
  const { records, problems } = readRecords(folder);
  const broken = new Set(problems.map((problem) => problem.file));
  return { records: records.filter((record) => !broken.has(record.file)), problems };
}

function boardMode(options: Options): Result {
  const { records, problems } = usable(options.folder);
  const agents = readAgents(options.values.agents!);
  const read = readPulls(options.values.prs!);
  problems.push(...read.problems);
  const rows = boardRows(records, agents, read.pulls, resolve(options.values.project ?? process.cwd()), ghUserOf(options), commandOf(options));
  const code = problems.length > 0 ? 1 : 0;
  if (options.json) return { code, stdout: `${JSON.stringify({ tasks: rows, problems }, null, 2)}\n`, stderr: '' };
  const counts = ORDER.map((state) => [state, rows.filter((row) => row.state === state).length] as const).filter(([, n]) => n > 0);
  const detail = counts.length > 0 ? ` (${counts.map(([state, n]) => `${n} ${state}`).join(', ')})` : '';
  const trouble = problems.length > 0 ? `, ${problems.length} problems` : '';
  return { code, stdout: `${problemLines(problems)}${rows.map(rowLines).join('')}task-state board: ${rows.length} tasks${detail}${trouble}\n`, stderr: '' };
}

// ---------------------------------------------------------------------------------------------------------------
// plan-sync

export type Write = {
  key: string; repo: string; number: number; kind: 'comment' | 'label'; event?: string; body?: string; pr_url?: string;
  add?: string; remove?: string[];
};
type Comment = { body: string; login: string; association: string };
type Issue = { labels: string[]; comments: Comment[] };

const LABEL_NAME = /^[^\u0000-\u001f\u007f,]{1,50}$/;

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const STATE_WORDS = STATES.join('|');

/**
 * The words of each comment, as the source of a regular expression: a state of the six, a pull request URL (`\\S+`, checked
 * afterwards) and the fixed words of the language. The check adds the marker line. Written out by hand and not from
 * `TEMPLATES`, so a change to the builder that lets other text in is still caught. Korean uses the polite 해요체.
 */
const S = `(${STATE_WORDS})`;
const PATTERNS: Record<Language, Record<string, string>> = {
  en: {
    start: `Nexus started a task session for this issue\\. Current state: ${S}\\.`,
    pr: `Nexus opened a pull request for this issue: (\\S+)\\n\\nCurrent state: ${S}\\.`,
    done: `The pull request (\\S+) for this issue was merged\\. Current state: ${S}\\.`,
  },
  ko: {
    start: `Nexus가 이 이슈의 작업 세션을 시작했어요\\. 현재 상태: ${S}\\.`,
    pr: `Nexus가 이 이슈의 PR을 열었어요: (\\S+)\\n\\n현재 상태: ${S}\\.`,
    done: `이 이슈의 PR이 머지됐어요: (\\S+)\\n\\n현재 상태: ${S}\\.`,
  },
  ja: {
    start: `Nexus がこのイシューの作業セッションを開始しました。現在の状態: ${S}。`,
    pr: `Nexus がこのイシューの PR を作成しました: (\\S+)\\n\\n現在の状態: ${S}。`,
    done: `このイシューの PR (\\S+) がマージされました。現在の状態: ${S}。`,
  },
};

/** The text of each comment, without its marker line: the same three things in every language. */
const TEMPLATES: Record<Language, Record<string, (state: string, prUrl: string) => string>> = {
  en: {
    start: (state) => `Nexus started a task session for this issue. Current state: ${state}.`,
    pr: (state, prUrl) => `Nexus opened a pull request for this issue: ${prUrl}\n\nCurrent state: ${state}.`,
    done: (state, prUrl) => `The pull request ${prUrl} for this issue was merged. Current state: ${state}.`,
  },
  ko: {
    start: (state) => `Nexus가 이 이슈의 작업 세션을 시작했어요. 현재 상태: ${state}.`,
    pr: (state, prUrl) => `Nexus가 이 이슈의 PR을 열었어요: ${prUrl}\n\n현재 상태: ${state}.`,
    done: (state, prUrl) => `이 이슈의 PR이 머지됐어요: ${prUrl}\n\n현재 상태: ${state}.`,
  },
  ja: {
    start: (state) => `Nexus がこのイシューの作業セッションを開始しました。現在の状態: ${state}。`,
    pr: (state, prUrl) => `Nexus がこのイシューの PR を作成しました: ${prUrl}\n\n現在の状態: ${state}。`,
    done: (state, prUrl) => `このイシューの PR ${prUrl} がマージされました。現在の状態: ${state}。`,
  },
};

/**
 * The reason a comment body is not its template, or null when it is: the template of its event in `language` with only a state of the
 * six, and for `pr` and `done` a pull request URL of `repo`, filled in, and its own marker. Independent of the code that
 * builds the body, so a change there that lets other text in is caught.
 */
export function checkComment(body: string, event: string, key: string, repo: string, language: Language = 'en'): string | null {
  const marker = escapeRegExp(`<!-- nexus-task:${key}:${event} -->`);
  const pattern = PATTERNS[language][event];
  if (pattern === undefined) return `no template for the event ${JSON.stringify(event)} in ${JSON.stringify(language)}`;
  const match = new RegExp(`^${pattern}\\n\\n${marker}$`).exec(body);
  if (match === null) return `the ${event} comment is not its ${language} template with only a state and a pull request URL filled in`;
  if (event !== 'start') {
    const url = PULL_URL.exec(match[1]!);
    if (url === null || url[1]!.toLowerCase() !== repo.toLowerCase()) return `the pull request URL is not a pull request address of ${repo}`;
  }
  return null;
}

/** A comment that may hold a marker: one of a member (OWNER, MEMBER, COLLABORATOR) or of the gh user. */
function trusted(comment: Comment, ghUser: string | undefined): boolean {
  return INTERNAL.has(comment.association) || (ghUser !== undefined && comment.login === ghUser);
}

/** The comment of an event: fixed words, the state, the pull request URL and the hidden marker; never issue text. */
export function commentBody(key: string, event: string, state: string, prUrl: string, language: Language = 'en'): string {
  const marker = `<!-- nexus-task:${key}:${event} -->`;
  const templates = TEMPLATES[language];
  return `${(templates[event] ?? templates.done!)(state, prUrl)}\n\n${marker}`;
}

/** `--label running=nexus:running` options as a map from state to label name. */
function readLabels(options: string[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const option of options) {
    const at = option.indexOf('=');
    const state = at === -1 ? '' : option.slice(0, at);
    const name = at === -1 ? '' : option.slice(at + 1);
    if (at === -1) throw new UsageError(`--label ${JSON.stringify(option)} must be <state>=<label>`);
    if (!(STATES as readonly string[]).includes(state)) throw new UsageError(`--label: ${JSON.stringify(state)} is not a task state`);
    if (!LABEL_NAME.test(name)) throw new UsageError(`--label ${JSON.stringify(option)}: a label is 1 to 50 characters with no comma`);
    labels.set(state, name);
  }
  return labels;
}

/** The labels and comments `gh` returned for one task's issue, or undefined when a file is not there. */
function readIssue(folder: string, record: TaskRecord): Issue | undefined {
  const stem = record.file.replace(/\.md$/, '');
  const issuePath = join(folder, `${stem}.issue.json`);
  const commentsPath = join(folder, `${stem}.comments.json`);
  if (!isFile(issuePath) || !isFile(commentsPath)) return undefined;
  const issue = readJsonFile(issuePath);
  if (!isObject(issue) || !Array.isArray(issue.labels)) throw new UsageError(`${issuePath} must be the JSON of one issue, with a labels list`);
  const pages = readJsonFile(commentsPath);
  if (!Array.isArray(pages)) throw new UsageError(`${commentsPath} must be a list of comments, or a list of pages of them (gh api --paginate --slurp)`);
  const comments = pages.flat().filter(isObject).map((comment) => ({
    body: text(comment.body), login: isObject(comment.user) ? text(comment.user.login).toLowerCase() : '', association: text(comment.author_association),
  }));
  const labels = issue.labels.map((label) => (isObject(label) ? text(label.name) : text(label))).filter((label) => label !== '');
  return { labels, comments };
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function eventsOf(state: string, prUrl: string | undefined): string[] {
  const events: string[] = [];
  if (STARTED.has(state)) events.push('start');
  if ((state === 'pr-open' || state === 'done') && prUrl !== undefined) events.push('pr');
  if (state === 'done' && prUrl !== undefined) events.push('done');
  return events;
}

/** The writes of one task that its issue does not hold yet. */
function writesFor(
  record: TaskRecord, derived: Derived, issue: Issue, labels: Map<string, string>, ghUser: string | undefined, language: Language,
): Write[] {
  const { key, repo, number } = record.fields;
  const base = { key: key!, repo: repo!, number: Number(number) };
  const writes: Write[] = [];
  for (const event of eventsOf(derived.state, derived.prUrl)) {
    const body = commentBody(key!, event, derived.state, derived.prUrl ?? '', language);
    const marker = `<!-- nexus-task:${key}:${event} -->`;
    if (issue.comments.some((comment) => trusted(comment, ghUser) && comment.body.includes(marker))) continue;
    writes.push({ ...base, kind: 'comment', event, body, ...(event === 'start' ? {} : { pr_url: derived.prUrl }) });
  }
  const target = labels.get(derived.state);
  if (target !== undefined) {
    const others = [...new Set(labels.values())].filter((name) => name !== target && issue.labels.includes(name));
    if (!issue.labels.includes(target) || others.length > 0) writes.push({ ...base, kind: 'label', add: target, remove: others });
  }
  return writes;
}

/** The language of a record's comments: `--comments-language` when it is ko, ja or en, else (auto) the record's own. */
function commentLanguage(options: Options, record: TaskRecord): Language {
  const setting = options.values['comments-language'] ?? 'auto';
  const own = record.fields.language ?? '';
  if ((LANGUAGES as readonly string[]).includes(setting)) return setting as Language;
  return (LANGUAGES as readonly string[]).includes(own) ? (own as Language) : 'en';
}

function writeLine(write: Write): string {
  if (write.kind === 'label') return `label ${write.key} +${write.add}${(write.remove ?? []).map((name) => ` -${name}`).join('')}\n`;
  return `comment ${write.event} ${write.key}${write.pr_url === undefined ? '' : ` ${write.pr_url}`}\n`;
}

function planSyncMode(options: Options): Result {
  const labels = readLabels(options.labels);
  const { records, problems } = usable(options.folder);
  const agents = readAgents(options.values.agents!);
  const read = readPulls(options.values.prs!);
  if (!isFolder(options.values.issues!)) throw new UsageError(`${options.values.issues} is not a folder`);
  problems.push(...read.problems);
  const project = resolve(options.values.project ?? process.cwd());
  const writes: Write[] = [];
  const ordered = [...records].sort((a, b) => a.fields.key!.localeCompare(b.fields.key!, 'en', { numeric: true }));
  for (const record of ordered) {
    const derived = derive(record, agentOf(record, agents, project), pullOf(record, read.pulls, ghUserOf(options)));
    if (eventsOf(derived.state, derived.prUrl).length === 0 && !labels.has(derived.state)) continue;
    const issue = readIssue(options.values.issues!, record);
    if (issue === undefined) {
      problems.push({ file: record.file, line: 1, rule: 'issue-unread', message: `the issue ${record.fields.key} was not read (no ${record.file.replace(/\.md$/, '')}.issue.json and .comments.json), so its writes cannot be told` });
      continue;
    }
    const language = commentLanguage(options, record);
    for (const write of writesFor(record, derived, issue, labels, ghUserOf(options), language)) {
      const reason = write.kind === 'comment' ? checkComment(write.body!, write.event!, write.key, write.repo, language) : null;
      if (reason === null) writes.push(write);
      else problems.push({ file: record.file, line: 1, rule: 'comment-template', message: `${write.event} comment of ${write.key} dropped: ${reason}` });
    }
  }
  const code = problems.length > 0 ? 1 : 0;
  if (options.json) return { code, stdout: `${JSON.stringify({ writes, problems }, null, 2)}\n`, stderr: '' };
  const comments = writes.filter((write) => write.kind === 'comment').length;
  const trouble = problems.length > 0 ? `, ${problems.length} problems` : '';
  const summary = `task-state plan-sync: ${writes.length} writes (${comments} comments, ${writes.length - comments} labels)${trouble}\n`;
  return { code, stdout: problemLines(problems) + writes.map(writeLine).join('') + summary, stderr: '' };
}

// ---------------------------------------------------------------------------------------------------------------
// The command line

type Options = { mode: string; folder: string; json: boolean; values: Record<string, string>; labels: string[]; flags: string[] };

/** Options that take no value. */
const FLAG_OPTIONS: Record<string, string[]> = { command: ['no-personal', 'draft'] };

const VALUE_OPTIONS: Record<string, string[]> = {
  check: [],
  language: [],
  command: ['personal', 'project'],
  settings: ['project'],
  board: ['agents', 'prs', 'project', 'gh-user', 'command'],
  'plan-sync': ['agents', 'prs', 'issues', 'project', 'label', 'gh-user', 'comments-language'],
};
const NEEDED: Record<string, string[]> = { check: [], language: [], command: ['project'], settings: ['project'], board: ['agents', 'prs'], 'plan-sync': ['agents', 'prs', 'issues'] };

function parseArgs(args: string[]): Options {
  const mode = args[0];
  if (mode === undefined) throw new UsageError('no mode given');
  if (!(mode in VALUE_OPTIONS)) throw new UsageError(`unknown mode ${JSON.stringify(mode)}`);
  let folder: string | undefined;
  let json = false;
  const values: Record<string, string> = {};
  const labels: string[] = [];
  const flags: string[] = [];
  const rest = args.slice(1);
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]!;
    if (arg === '--json') json = true;
    else if (arg.startsWith('--') && (FLAG_OPTIONS[mode] ?? []).includes(arg.slice(2))) flags.push(arg.slice(2));
    else if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (!VALUE_OPTIONS[mode]!.includes(name)) throw new UsageError(`unknown option ${arg} for ${mode}`);
      const value = rest[index + 1];
      if (value === undefined || value.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      index += 1;
      if (name === 'label') labels.push(value);
      else values[name] = value;
    } else if (folder === undefined) folder = arg;
    else throw new UsageError(`unexpected argument ${JSON.stringify(arg)}`);
  }
  if (folder === undefined) throw new UsageError(mode === 'language' ? 'no record file given' : mode === 'command' ? 'no settings file given' : 'no task folder given');
  if (values['gh-user'] !== undefined && !AUTHOR.test(values['gh-user'])) throw new UsageError('--gh-user must be a GitHub login');
  if (values['comments-language'] !== undefined && !['auto', ...LANGUAGES].includes(values['comments-language'])) {
    throw new UsageError('--comments-language must be auto, ko, ja or en');
  }
  if (mode === 'command') {
    if (flags.includes('no-personal') && (values.personal !== undefined || flags.includes('draft'))) throw new UsageError('--no-personal cannot be used with --personal or --draft');
    if (!flags.includes('no-personal') && values.personal === undefined) throw new UsageError('command needs --personal <file> or --no-personal');
    if (flags.includes('draft') && values.personal === undefined) throw new UsageError('--draft needs --personal <file>');
  }
  for (const name of NEEDED[mode]!) {
    if (values[name] === undefined) throw new UsageError(`${mode} needs --${name} <${name === 'issues' || name === 'project' ? 'folder' : 'file'}>`);
  }
  return { mode, folder, json, values, labels, flags };
}

/** The login of the gh user (`gh api user`), lower case, or undefined when none was given. */
function ghUserOf(options: Options): string | undefined {
  return options.values['gh-user']?.toLowerCase();
}

function problemLines(problems: Problem[]): string {
  return problems.map((p) => `${p.file}:${p.line} ${p.rule} ${p.message}\n`).join('');
}

function checkMode(options: Options): Result {
  const { records, problems } = readRecords(options.folder);
  if (options.json) {
    return { code: problems.length > 0 ? 1 : 0, stdout: `${JSON.stringify({ records: records.length, problems }, null, 2)}\n`, stderr: '' };
  }
  const summary = `task-state check: ${records.length} records, ${problems.length} problems\n`;
  return { code: problems.length > 0 ? 1 : 0, stdout: problemLines(problems) + summary, stderr: '' };
}

/** The language of one record file, from the text in its untrusted block. */
function languageMode(options: Options): Result {
  const parsed = parseRecord(basename(options.folder), readSmallFile(options.folder));
  if (parsed.language === null) {
    throw new UsageError(`${options.folder} has no sound untrusted block (one begin and one end line), so its language cannot be told`);
  }
  return { code: 0, stdout: `${parsed.language}\n`, stderr: '' };
}

/** Runs one command line (without `node` and the script path); never throws for bad input. */
export function run(args: string[]): Result {
  try {
    const options = parseArgs(args);
    if (options.mode === 'check') return checkMode(options);
    if (options.mode === 'language') return languageMode(options);
    if (options.mode === 'command') return commandMode(options);
    if (options.mode === 'settings') return settingsMode(options);
    if (options.mode === 'board') return boardMode(options);
    return planSyncMode(options);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { code: 2, stdout: '', stderr: `task-state: ${err.message}\n${USAGE}\n` };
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

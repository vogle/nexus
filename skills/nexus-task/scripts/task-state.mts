#!/usr/bin/env node
// Nexus task state: reads the task records of the task pack and works out their state and the tracker writes still to do.
//
//   task-state.mts check <task_dir> [--json]
//   task-state.mts board <task_dir> --agents <file> --prs <file> [--project <dir>] [--gh-user <login>] [--json]
//   task-state.mts plan-sync <task_dir> --agents <file> --prs <file> --issues <folder> [--project <dir>]
//                            [--gh-user <login>] [--label <state>=<name>]... [--json]
//
// <task_dir> holds one record per task: `github-<owner>-<repo>-<number>.md` (the form of references/formats.md); other
// files and folders in it are ignored. The script reads the files it is given, makes no network call (no network),
// starts no process and writes nothing: the caller runs `gh` and `claude agents --json --all` and passes their JSON as files.
//
// check      The records are well formed and their source keys are unique.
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
//            reported as `comment-template`, which makes the exit code 1.
//
// Output: one line per finding or row, then a summary line; with --json one object instead.
// Exit code: 0 when nothing is wrong, 1 when a problem is found (a record that fails `check`, or a pull request URL
// that is not one), 2 for bad input (the reason goes to stderr and nothing to stdout): no mode, an unknown mode or
// option, a missing or unreadable file or folder, a JSON file that does not parse. Needs only Node.

import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type Result = { code: number; stdout: string; stderr: string };
export type Problem = { file: string; line: number; rule: string; message: string };
export type Fields = Record<string, string>;
export type TaskRecord = { file: string; fields: Fields; lines: Record<string, number> };

export const STATES = ['imported', 'running', 'needs-input', 'pr-open', 'done', 'failed'] as const;
const STARTED = new Set<string>(['running', 'needs-input', 'pr-open', 'done']);
const REQUIRED = ['tracker', 'repo', 'number', 'key', 'url', 'title', 'author', 'association', 'state'] as const;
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

const FRONT_KEY = /^([a-z_]+):[ \t]*(.*)$/;
const REPO = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;
const AUTHOR = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\[bot\])?$/;
const ASSOCIATION = /^[A-Z][A-Z_]*$/;
const PATHLIKE = /^[A-Za-z0-9._\/-]+$/;
const WORD = /^[A-Za-z0-9._-]+$/;
const USAGE = [
  'usage: task-state.mts check <task_dir> [--json]',
  '       task-state.mts board <task_dir> --agents <file> --prs <file> [--project <dir>] [--gh-user <login>] [--json]',
  '       task-state.mts plan-sync <task_dir> --agents <file> --prs <file> --issues <folder> [--project <dir>]',
  '                                [--gh-user <login>] [--label <state>=<name>]... [--json]',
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

type Parsed = { record: TaskRecord; problems: Problem[] };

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
    return { record, problems };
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
    return { record, problems };
  }
  checkFields(record, problem);
  checkBody(lines, close + 1, fields.title === undefined ? null : titleOf(fields.title), problem);
  return { record, problems };
}

function checkFields(record: TaskRecord, problem: (line: number, rule: string, message: string) => void): void {
  const { fields, lines: at, file } = record;
  const where = (name: string): number => at[name] ?? 1;
  for (const name of REQUIRED) {
    if (fields[name] === undefined || fields[name] === '') problem(1, 'field-missing', `${name} is missing`);
  }
  const bad = (name: string, message: string): void => problem(where(name), 'field-bad', `${name}: ${message}`);
  const { tracker, repo, number, key, url, title, author, association, state } = fields;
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

/** The body after the front matter: the issue text lives in one marked block and nowhere else. */
function checkBody(
  lines: string[], from: number, title: string | null, problem: (line: number, rule: string, message: string) => void,
): void {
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
function derive(record: TaskRecord, agent: Agent | undefined, pull: Pull | undefined): Derived {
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
  const attach = `claude attach ${agent.id || agent.sessionId}`;
  if (agent.state === 'blocked' || agent.waitingFor !== '') {
    return { state: 'needs-input', attach, waitingFor: agent.waitingFor || undefined };
  }
  if (agent.state === 'done') return { state: 'needs-input', attach, note: 'the session stopped and no pull request is open' };
  return { state: 'running' };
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
function boardRows(records: TaskRecord[], agents: Agent[], pulls: Pull[], project: string, ghUser: string | undefined): Row[] {
  const rows: Row[] = records.map((record) => {
    const f = record.fields;
    const derived = derive(record, agentOf(record, agents, project), pullOf(record, pulls, ghUser));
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
  const rows = boardRows(records, agents, read.pulls, resolve(options.values.project ?? process.cwd()), ghUserOf(options));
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
 * The reason a comment body is not its template, or null when it is: the template of its event with only a state of the
 * six, and for `pr` and `done` a pull request URL of `repo`, filled in, and its own marker. Independent of the code that
 * builds the body, so a change there that lets other text in is caught.
 */
export function checkComment(body: string, event: string, key: string, repo: string): string | null {
  const marker = escapeRegExp(`<!-- nexus-task:${key}:${event} -->`);
  const templates: Record<string, RegExp> = {
    start: new RegExp(`^Nexus started a task session for this issue\\. Current state: (${STATE_WORDS})\\.\\n\\n${marker}$`),
    pr: new RegExp(`^Nexus opened a pull request for this issue: (\\S+)\\n\\nCurrent state: (${STATE_WORDS})\\.\\n\\n${marker}$`),
    done: new RegExp(`^The pull request (\\S+) for this issue was merged\\. Current state: (${STATE_WORDS})\\.\\n\\n${marker}$`),
  };
  const template = templates[event];
  if (template === undefined) return `no template for the event ${JSON.stringify(event)}`;
  const match = template.exec(body);
  if (match === null) return `the ${event} comment is not its template with only a state and a pull request URL filled in`;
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
export function commentBody(key: string, event: string, state: string, prUrl: string): string {
  const marker = `<!-- nexus-task:${key}:${event} -->`;
  if (event === 'start') return `Nexus started a task session for this issue. Current state: ${state}.\n\n${marker}`;
  if (event === 'pr') return `Nexus opened a pull request for this issue: ${prUrl}\n\nCurrent state: ${state}.\n\n${marker}`;
  return `The pull request ${prUrl} for this issue was merged. Current state: ${state}.\n\n${marker}`;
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
function writesFor(record: TaskRecord, derived: Derived, issue: Issue, labels: Map<string, string>, ghUser: string | undefined): Write[] {
  const { key, repo, number } = record.fields;
  const base = { key: key!, repo: repo!, number: Number(number) };
  const writes: Write[] = [];
  for (const event of eventsOf(derived.state, derived.prUrl)) {
    const body = commentBody(key!, event, derived.state, derived.prUrl ?? '');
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
    for (const write of writesFor(record, derived, issue, labels, ghUserOf(options))) {
      const reason = write.kind === 'comment' ? checkComment(write.body!, write.event!, write.key, write.repo) : null;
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

type Options = { mode: string; folder: string; json: boolean; values: Record<string, string>; labels: string[] };

const VALUE_OPTIONS: Record<string, string[]> = {
  check: [],
  board: ['agents', 'prs', 'project', 'gh-user'],
  'plan-sync': ['agents', 'prs', 'issues', 'project', 'label', 'gh-user'],
};
const NEEDED: Record<string, string[]> = { check: [], board: ['agents', 'prs'], 'plan-sync': ['agents', 'prs', 'issues'] };

function parseArgs(args: string[]): Options {
  const mode = args[0];
  if (mode === undefined) throw new UsageError('no mode given');
  if (!(mode in VALUE_OPTIONS)) throw new UsageError(`unknown mode ${JSON.stringify(mode)}`);
  let folder: string | undefined;
  let json = false;
  const values: Record<string, string> = {};
  const labels: string[] = [];
  const rest = args.slice(1);
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]!;
    if (arg === '--json') json = true;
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
  if (folder === undefined) throw new UsageError('no task folder given');
  if (values['gh-user'] !== undefined && !AUTHOR.test(values['gh-user'])) throw new UsageError('--gh-user must be a GitHub login');
  for (const name of NEEDED[mode]!) if (values[name] === undefined) throw new UsageError(`${mode} needs --${name} <${name === 'issues' ? 'folder' : 'file'}>`);
  return { mode, folder, json, values, labels };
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

/** Runs one command line (without `node` and the script path); never throws for bad input. */
export function run(args: string[]): Result {
  try {
    const options = parseArgs(args);
    if (options.mode === 'check') return checkMode(options);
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

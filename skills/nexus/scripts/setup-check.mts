#!/usr/bin/env node
// Nexus setup check: which packs are installed, how much each needs its setup, and what its settings file lacks
// (SPEC-20261230-setup-hub REQ-1, REQ-2), and what is new since the last look (REQ-13 to REQ-15).
//
//   setup-check.mts status <project> [--json] [--skills <folder>]
//   setup-check.mts news <project> [--skills <folder>]
//
// The packs are the rows of the core catalog (`<skills>/nexus/references/packs.md`), in their order. `core` is always
// installed; another pack is installed when `<skills>/nexus-<pack>/SKILL.md` exists. <skills> is the folder that holds
// this script's own skill folder; --skills points at another one (the tests use it).
//
// Output: one line per pack, `<pack> <yes|no> <required|recommended|optional> <state>`, where the state is
//   -                       the pack is not installed
//   missing                 the pack's settings file does not exist
//   saved                   the file holds every key path of the pack's template
//   new-keys <a.b>,<c>      the template's key paths the file lacks, dotted, sorted; a key holding `.`, `,` or `"` is quoted
//   unreadable <reason>     the file or the template cannot be read or parsed
// With --json one object instead: {"packs": [{pack, installed, need, state (null when not installed), keys, reason?}]}.
// Only the keys of mappings are compared: not list items, not commented-out lines, not the values. A file with an anchor,
// an alias or a merge key is unreadable.
// Exit code: 0, or 2 (one line on stderr, nothing on stdout) when the project path is not a folder, the catalog cannot
// be read or has no pack row, or the command line is not the usage. No output holds a path of this machine.
//
// news compares the present state with the record `<project>/.nexus/.local/seen.json`
// ({"version": 1, "packs": {"<installed pack>": [<missing key paths>] | null}}), prints one line for each pack installed
// since then and for each pack that lacks a key it did not lack then, and saves the present state. null means that no
// settings file has been read yet: when one is, its keys are recorded without a notice. With no record, or one that
// cannot be parsed, it saves the present state and prints nothing. A settings file that cannot be read keeps what the
// record holds. It always exits 0 and keeps stderr empty, wherever its options stand, and prints and writes nothing
// when there is no .nexus folder, when .nexus, .nexus/.local or the record is a symbolic link or not what it should be,
// when the record would lie outside the project or cannot be read or written, and on every other failure. It creates
// .nexus/.local (never .nexus) and, as state.mjs does, a .gitignore in it so that nothing there is committed.
// Needs only Node; starts no process and makes no network call.

import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, type Stats } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, TextDecoder } from 'node:util';

export type Need = 'required' | 'recommended' | 'optional';
export type State = 'missing' | 'saved' | 'new-keys' | 'unreadable';
export type Pack = { id: string; settings: string; need: Need };
export type PackState = { pack: string; installed: boolean; need: Need; state: State | null; keys: string[]; reason?: string };
export type Result = { code: number; stdout: string; stderr: string };

const USAGE = 'usage: setup-check.mts status <project> [--json] [--skills <folder>] | news <project> [--skills <folder>]';
const NEEDS: readonly string[] = ['required', 'recommended', 'optional'];
const PACK_ROW = /^\|\s*`([a-z0-9-]+)`\s*\|/;
const MAX_BYTES = 1024 * 1024;
const RECORD_VERSION = 1;
/** The same text as state.mjs writes. */
const IGNORE = '# Nexus local state; never committed.\n*\n';

/** A command line, project or catalog the script cannot work with; the message holds no path. */
class Refusal extends Error {}

/** The reason a file cannot be used; the message holds no path. */
class Unreadable extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// The key paths of a YAML settings file. Only what settings files use: block and flow mappings, lists (skipped),
// quoted, plain and block scalars. Anything else that could hide or invent a key is refused.

/** The keys from the top of a file down to one key. */
type Path = readonly string[];
type Level = { indent: number; path: Path };
type Cursor = {
  lines: readonly string[];
  at: number;
  levels: Level[];
  open: Level | null; // the last key without a value, whose block may follow
  list: number | null; // the indent of the list being read
  scalar: number | null; // the indent of the last key whose value may go on to deeper lines
  keys: Map<string, Path>;
};
type Scalar = { token: string; line: string; end: number };

const KEY_LINE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#[\]{}|>&*!%@`?][^#]*?)[ \t]*:(?=[ \t]|$)(.*)$/;
/** The rest of a quoted scalar up to its closing quote, on one line; sticky, so a line is scanned once. */
const CLOSING: Record<string, RegExp> = { '"': /[^"\\]*(?:\\[\s\S][^"\\]*)*"/y, "'": /[^']*(?:''[^']*)*'(?!')/y };
/** The flow indicators after which a node, and so a quoted scalar, an anchor or an alias, may start. */
const NODE_START: ReadonlySet<string> = new Set(['{', '[', ',', ':']);
const ALIAS = 'an anchor or an alias is not read';
const COMMENT_LINE = /^\s*(?:#.*)?$/;

const unquote = (text: string): string => (/^["']/.test(text) ? text.slice(1, -1) : text);
const idOf = (path: Path): string => JSON.stringify(path);
/** A key path as printed: dotted, a key that holds a dot, a comma or a quote written as a JSON string. */
const printed = (path: Path): string => path.map((key) => (/[.,"]/.test(key) ? JSON.stringify(key) : key)).join('.');
const indentOf = (line: string): number => line.length - line.trimStart().length;
const fail = (cursor: Cursor, message: string): never => {
  throw new Unreadable(`line ${cursor.at + 1}: ${message}`);
};

/** Moves past the lines that belong to the line above: the blank ones and those indented more than `indent`. */
function skipDeeper(cursor: Cursor, indent: number): void {
  while (cursor.at + 1 < cursor.lines.length) {
    const next = cursor.lines[cursor.at + 1]!;
    if (!COMMENT_LINE.test(next) && indentOf(next) <= indent) return;
    cursor.at += 1;
  }
}

/**
 * The quoted scalar whose opening quote is `first[at]`, which may close on a later line; null when it never does. Each
 * line is scanned once.
 */
function readScalar(cursor: Cursor, first: string, at: number): Scalar | null {
  const closing = CLOSING[first[at]!]!;
  const parts: string[] = [];
  let line = first;
  let kept = at;
  closing.lastIndex = at + 1;
  while (!closing.test(line)) {
    if (cursor.at + 1 >= cursor.lines.length) return null;
    parts.push(line.slice(kept));
    cursor.at += 1;
    line = cursor.lines[cursor.at]!;
    kept = 0;
    closing.lastIndex = 0;
  }
  const end = closing.lastIndex;
  parts.push(line.slice(kept, end));
  return { token: parts.join('\n'), line, end };
}

/** A quoted value starting `first`; only a comment may follow it. */
function readQuoted(cursor: Cursor, first: string): void {
  const start = cursor.at;
  const found = readScalar(cursor, first, 0);
  if (found === null) {
    cursor.at = start;
    return fail(cursor, 'a quote is not closed');
  }
  if (!/^(?:[ \t]*|[ \t]+#.*)$/.test(found.line.slice(found.end))) fail(cursor, 'text follows a closing quote');
}

/**
 * The token at `line[at]`: a quoted scalar or one character. A quote, `&` or `*` counts as such only where a node starts;
 * inside a plain scalar it is a character like any other. Null for a quote that never closes.
 */
function flowToken(cursor: Cursor, line: string, at: number, previous: string | undefined): Scalar | null {
  const char = line[at]!;
  const starts = previous === undefined || NODE_START.has(previous);
  if (starts && (char === '&' || char === '*')) fail(cursor, ALIAS);
  if (starts && (char === '"' || char === "'")) return readScalar(cursor, line, at);
  return { token: char, line, end: at + 1 };
}

/** The tokens of a flow collection that starts `first` and may go on over later lines, without comments and spaces. */
function flowTokens(cursor: Cursor, first: string): string[] {
  const start = cursor.at;
  const tokens: string[] = [];
  const unclosed = (): never => {
    cursor.at = start;
    return fail(cursor, 'a bracket or a quote is not closed');
  };
  let depth = 0;
  let line = first;
  for (let at = 0; ; ) {
    if (at >= line.length) {
      if (cursor.at + 1 >= cursor.lines.length) return unclosed();
      cursor.at += 1;
      line = cursor.lines[cursor.at]!;
      at = 0;
    } else if (/\s/.test(line[at]!)) {
      at += 1;
    } else if (line[at] === '#' && /\s/.test(line[at - 1] ?? ' ')) {
      at = line.length;
    } else {
      const found = flowToken(cursor, line, at, tokens[tokens.length - 1]);
      if (found === null) return unclosed();
      tokens.push(found.token);
      ({ line, end: at } = found);
      if (found.token === '{' || found.token === '[') depth += 1;
      if (found.token === '}' || found.token === ']') depth -= 1;
      if (depth === 0) {
        if (!/^(?:\s*|\s+#.*)$/.test(line.slice(at))) fail(cursor, 'text follows a closing bracket');
        return tokens;
      }
    }
  }
}

/** The keys of the flow mappings in `tokens`, under `path`; the mappings inside a list are list items and add none. */
function flowKeys(tokens: readonly string[], path: Path): Path[] {
  const found: Path[] = [];
  const open: { list: boolean; path: Path }[] = [];
  let word = ''; // the text since the last punctuation
  let child = path; // the path of what is being read: the open mapping's own while a key is expected
  for (const token of tokens) {
    const top = open[open.length - 1];
    const inMap = top !== undefined && !top.list;
    const keyHere = inMap && child === top.path && word !== '' ? [...top.path, unquote(word)] : null;
    if (token === '{' || token === '[') {
      open.push({ list: token === '[' || top?.list === true, path: child });
      word = '';
    } else if (token === ':' && keyHere !== null) {
      found.push(keyHere);
      child = keyHere;
      word = '';
    } else if (token === ',' || token === '}' || token === ']') {
      if (keyHere !== null) found.push(keyHere); // a key without a value
      if (token !== ',') open.pop();
      child = open[open.length - 1]?.path ?? path;
      word = '';
    } else {
      word += token;
    }
  }
  return found;
}

/** The value written after a key: where it ends, and what it adds. */
function readValue(cursor: Cursor, level: Level, written: string): void {
  const value = written.trim().replace(/^(?:!\S*(?:\s+|$))+/, ''); // tags add no key
  if (/^[&*]/.test(value)) fail(cursor, ALIAS);
  if (value === '' || value.startsWith('#')) {
    cursor.open = level;
  } else if (/^["']/.test(value)) {
    readQuoted(cursor, value);
  } else if (/^[[{]/.test(value)) {
    for (const key of flowKeys(flowTokens(cursor, value), level.path)) cursor.keys.set(idOf(key), key);
  } else if (/^[|>]/.test(value)) {
    skipDeeper(cursor, level.indent);
  } else {
    if (/:(?:\s|$)/.test(value.replace(/\s+#.*$/, ''))) fail(cursor, 'a colon inside a plain value');
    cursor.scalar = level.indent;
  }
}

/** A list item: its lines are skipped, so nothing inside it is a key. */
function readItem(cursor: Cursor, indent: number): void {
  const under = cursor.open !== null && indent >= cursor.open.indent;
  if (!under && cursor.list !== indent) fail(cursor, 'a list where a "key: value" line belongs');
  Object.assign(cursor, { list: indent, open: null, scalar: null });
  skipDeeper(cursor, indent);
}

/** The mapping a key at `indent` belongs to: a new one under the open key, or one already open at that indent. */
function levelFor(cursor: Cursor, indent: number): Level {
  if (cursor.open !== null && indent > cursor.open.indent) {
    cursor.levels.push({ indent, path: cursor.open.path });
  } else {
    while (cursor.levels.length > 1 && cursor.levels[cursor.levels.length - 1]!.indent > indent) cursor.levels.pop();
  }
  const top = cursor.levels[cursor.levels.length - 1];
  if (top === undefined) {
    const root = { indent, path: [] };
    cursor.levels.push(root);
    return root;
  }
  if (top.indent !== indent) fail(cursor, 'inconsistent indentation');
  return top;
}

/** A line that is no key: the value of the open key or the rest of a plain value; anything else is refused. */
function readContinuation(cursor: Cursor, indent: number, content: string): void {
  if (cursor.open !== null && indent > cursor.open.indent) {
    const level = cursor.open;
    cursor.open = null;
    readValue(cursor, level, content);
  } else if (cursor.scalar === null || indent <= cursor.scalar) {
    fail(cursor, 'not a "key: value" line');
  }
}

function readLine(cursor: Cursor, line: string): void {
  if (COMMENT_LINE.test(line) || /^(?:---|\.\.\.)(?:\s|$)|^%/.test(line)) return;
  if (/^ *\t/.test(line)) fail(cursor, 'a tab in the indentation');
  const indent = indentOf(line);
  const content = line.slice(indent).trimEnd();
  if (/^-(?:\s|$)/.test(content)) return readItem(cursor, indent);
  const found = KEY_LINE.exec(content);
  if (found === null) return readContinuation(cursor, indent, content);
  const name = unquote(found[1]!);
  if (name === '<<') fail(cursor, 'a merge key (<<) is not read');
  const parent = levelFor(cursor, indent);
  const path = [...parent.path, name];
  const id = idOf(path);
  if (cursor.keys.has(id)) fail(cursor, 'a key is written twice');
  cursor.keys.set(id, path);
  Object.assign(cursor, { open: null, list: null, scalar: null });
  readValue(cursor, { indent, path }, found[2]!);
}

/** The key paths of the mappings in a YAML text, by an id that tells a dotted key from a nested one. */
function readKeys(text: string): ReadonlyMap<string, Path> {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const cursor: Cursor = { lines, at: 0, levels: [], open: null, list: null, scalar: null, keys: new Map() };
  for (; cursor.at < lines.length; cursor.at += 1) readLine(cursor, lines[cursor.at]!);
  return cursor.keys;
}

/** The key paths of a YAML text as printed; throws for a text it cannot read with certainty. */
export function keyPaths(text: string): Set<string> {
  return new Set([...readKeys(text).values()].map(printed));
}

// ---------------------------------------------------------------------------------------------------------------
// Files, the catalog and the state of each pack.

/** The text of a regular UTF-8 file of at most 1 MiB, or null when nothing is there. */
function readSmallText(path: string): string | null {
  try {
    const info = statSync(path);
    if (!info.isFile()) throw new Unreadable('not a regular file');
    if (info.size > MAX_BYTES) throw new Unreadable('larger than 1 MiB');
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
  } catch (error) {
    if (error instanceof Unreadable) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    if (error instanceof TypeError) throw new Unreadable('not valid UTF-8');
    throw new Unreadable(`cannot be read (${code ?? 'unknown error'})`);
  }
}

/** A settings path of the catalog: relative, with `/`, and not leaving the project. */
const insideProject = (path: string): boolean =>
  /^[A-Za-z0-9._/-]+$/.test(path) && !path.startsWith('/') && !path.split('/').includes('..');

function packOf(row: string, id: string): Pack {
  const cells = row.split('|').slice(1, 5).map((cell) => cell.trim().replace(/^`(.*)`$/, '$1'));
  const [, , settings, need] = cells;
  if (settings === undefined || !insideProject(settings) || need === undefined || !NEEDS.includes(need)) {
    throw new Refusal(`the catalog row of pack ${id} has no settings path or no setup need`);
  }
  return { id, settings, need: need as Need };
}

/** The packs of the core catalog, in its order. */
export function readCatalog(skills: string): Pack[] {
  let text: string | null;
  try {
    text = readSmallText(join(skills, 'nexus', 'references', 'packs.md'));
  } catch {
    text = null;
  }
  if (text === null) throw new Refusal('the core catalog cannot be read');
  const packs = text.split(/\r\n?|\n/).flatMap((row) => {
    const found = PACK_ROW.exec(row);
    return found === null ? [] : [packOf(row, found[1]!)];
  });
  if (packs.length === 0) throw new Refusal('the core catalog has no pack row');
  return packs;
}

function isInstalled(skills: string, id: string): boolean {
  if (id === 'core') return true;
  try {
    return statSync(join(skills, `nexus-${id}`, 'SKILL.md')).isFile();
  } catch {
    return false;
  }
}

function templatePath(skills: string, id: string): string {
  if (id === 'core') return join(skills, 'nexus', 'references', 'project-template.yaml');
  return join(skills, `nexus-${id}`, 'references', `${id}-template.yaml`);
}

/** The key paths of a pack's template; its reason says that the template, not the settings file, is at fault. */
function templateKeys(skills: string, id: string): ReadonlyMap<string, Path> {
  try {
    const text = readSmallText(templatePath(skills, id));
    if (text === null) throw new Unreadable('not found');
    return readKeys(text);
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    throw new Unreadable(`the pack template: ${error.message}`);
  }
}

function settingsState(skills: string, project: string, pack: Pack): Pick<PackState, 'state' | 'keys' | 'reason'> {
  try {
    const text = readSmallText(join(project, ...pack.settings.split('/')));
    if (text === null) return { state: 'missing', keys: [] };
    const present = readKeys(text);
    const lacked = [...templateKeys(skills, pack.id)].filter(([id]) => !present.has(id));
    const keys = lacked.map(([, path]) => printed(path)).sort();
    return { state: keys.length === 0 ? 'saved' : 'new-keys', keys };
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    return { state: 'unreadable', keys: [], reason: error.message };
  }
}

/** The state of every pack of the catalog for one project. */
export function packStates(skills: string, project: string): PackState[] {
  return readCatalog(skills).map((pack) => {
    const installed = isInstalled(skills, pack.id);
    const found = installed ? settingsState(skills, project, pack) : { state: null, keys: [] };
    return { pack: pack.id, installed, need: pack.need, ...found };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The record of what has been seen.

/** The missing key paths of each pack that was installed; null while no settings file of the pack has been read. */
type Seen = ReadonlyMap<string, readonly string[] | null>;
type Place = { local: string; record: string; text: string | null };

/** What is at a path, a link not followed; null when nothing is there. */
function entryAt(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

/** Whether `path` is a real folder that resolves to its own place inside the project, with no link on the way. */
function isOwnFolder(project: string, ...parts: string[]): boolean {
  const path = join(project, ...parts);
  if (entryAt(path)?.isDirectory() !== true) return false;
  return realpathSync.native(path) === join(realpathSync.native(project), ...parts);
}

/**
 * Where the record is and what it holds (null: there is none; '': one too large to be a record). Null instead of the
 * place when the record must not be used: then nothing is printed or written.
 */
function recordPlace(project: string): Place | null {
  if (!isFolder(project) || !isOwnFolder(project, '.nexus')) return null;
  const local = join(project, '.nexus', '.local');
  if (entryAt(local) !== null && !isOwnFolder(project, '.nexus', '.local')) return null;
  const record = join(local, 'seen.json');
  const found = entryAt(record);
  if (found === null) return { local, record, text: null };
  if (!found.isFile()) return null;
  return { local, record, text: found.size > MAX_BYTES ? '' : readFileSync(record, 'utf8') };
}

/** The record's content, or null when the text is not a record. */
function parseRecord(text: string): Seen | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const { version, packs } = (data ?? {}) as { version?: unknown; packs?: unknown };
  if (version !== RECORD_VERSION || typeof packs !== 'object' || packs === null || Array.isArray(packs)) return null;
  const entries = Object.entries(packs as Record<string, unknown>);
  const isKeys = (keys: unknown): boolean => keys === null || (Array.isArray(keys) && keys.every((key) => typeof key === 'string'));
  return entries.every(([, keys]) => isKeys(keys)) ? new Map(entries as [string, string[] | null][]) : null;
}

/** What to record for a pack: an unreadable file keeps the record, a missing one has no keys to record. */
function seenKeys({ pack, state, keys }: PackState, seen: Seen | null): readonly string[] | null {
  if (state === 'unreadable') return seen?.get(pack) ?? null;
  return state === 'missing' ? null : keys;
}

function recordText(states: readonly PackState[], seen: Seen | null): string {
  const packs = states
    .filter((found) => found.installed)
    .map((found) => [found.pack, seenKeys(found, seen)]);
  return `${JSON.stringify({ version: RECORD_VERSION, packs: Object.fromEntries(packs) }, null, 2)}\n`;
}

/** Writes a file that nothing is at; a file, folder or link that is there is left as it is. */
function writeNew(path: string, text: string): void {
  if (entryAt(path) !== null) return;
  try {
    writeFileSync(path, text, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

/** Replaces the record through a temporary file and a rename, in a .local folder that ignores itself. */
function writeRecord({ local, record }: Place, text: string): void {
  try {
    mkdirSync(local);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  writeNew(join(local, '.gitignore'), IGNORE);
  const temp = join(local, `.seen.json.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  try {
    writeFileSync(temp, text, { flag: 'wx' });
    renameSync(temp, record);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function newsLines(seen: Seen, states: readonly PackState[]): string[] {
  return states.filter((found) => found.installed).flatMap(({ pack, keys }) => {
    const known = seen.get(pack);
    if (known === undefined) return [`Nexus: the ${pack} pack is new. Set it up with /nexus setup ${pack}.`];
    const gained = known === null ? [] : keys.filter((key) => !known.includes(key));
    return gained.length === 0 ? [] : [`Nexus: new settings keys in ${pack}: ${gained.join(', ')}. Add them with /nexus setup ${pack}.`];
  });
}

/** The notices since the record, which is saved before they are returned: a notice that cannot be saved is not given. */
function newsSince(skills: string, project: string): string[] {
  const place = recordPlace(project);
  if (place === null) return [];
  const states = packStates(skills, project);
  const seen = place.text === null ? null : parseRecord(place.text);
  const text = recordText(states, seen);
  if (text !== place.text) writeRecord(place, text);
  return seen === null ? [] : newsLines(seen, states);
}

// ---------------------------------------------------------------------------------------------------------------
// The command line.

function statusLine({ pack, installed, need, state, keys, reason }: PackState): string {
  const detail = state === 'new-keys' ? ` ${keys.join(',')}` : state === 'unreadable' ? ` ${reason}` : '';
  return `${pack} ${installed ? 'yes' : 'no'} ${need} ${state ?? '-'}${detail}`;
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The skills folder that holds this script's own skill folder. */
const ownSkills = (): string => resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

type Options = { mode: 'status' | 'news'; project: string; skills: string; json: boolean };

function readOptions(args: string[]): Options {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' }, skills: { type: 'string' } } });
  } catch {
    throw new Refusal(`unknown option; ${USAGE}`);
  }
  const [mode, project, ...rest] = parsed.positionals;
  const json = parsed.values.json ?? false;
  if ((mode !== 'status' && !(mode === 'news' && !json)) || project === undefined || rest.length > 0) throw new Refusal(USAGE);
  return { mode, project, skills: parsed.values.skills ?? ownSkills(), json };
}

function status({ project, skills, json }: Options): Result {
  if (!isFolder(project)) throw new Refusal('the project path is not a folder');
  const states = packStates(skills, project);
  const stdout = json ? JSON.stringify({ packs: states }, null, 2) : states.map(statusLine).join('\n');
  return { code: 0, stdout: `${stdout}\n`, stderr: '' };
}

/** The first word that is no option, so that `news` is known also when an option before it is one the script refuses. */
function modeOf(args: string[]): string | undefined {
  const options = { json: { type: 'boolean' }, skills: { type: 'string' } } as const;
  return parseArgs({ args, strict: false, allowPositionals: true, options }).positionals[0];
}

/** A notice never fails or disturbs the stage that asks for it, so every failure here is a silent exit 0 (REQ-15). */
function news(args: string[]): Result {
  try {
    const { project, skills } = readOptions(args);
    const stdout = newsSince(skills, project).map((line) => `${line}\n`).join('');
    return { code: 0, stdout, stderr: '' };
  } catch {
    return { code: 0, stdout: '', stderr: '' };
  }
}

/** Runs one command line (without `node` and the script path); never throws for bad input. */
export function run(args: string[]): Result {
  if (modeOf(args) === 'news') return news(args);
  try {
    return status(readOptions(args));
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { code: 2, stdout: '', stderr: `setup-check: ${error.message}\n` };
  }
}

// True when this file is the entry point, also through a symbolic link.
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

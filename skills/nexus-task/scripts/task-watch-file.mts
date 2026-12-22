// `<task_dir>/watch.json`: the panes this script opened, so that `close` touches those and nothing else (SPEC-20261221-task-watch
// REQ-7, REQ-8). The file is read strictly: one entry that does not look like what `open` writes makes the whole file `watch-bad`,
// and then nothing in it is passed to a host program. It is written whole to a temporary file beside it and renamed over it.

import { randomBytes } from 'node:crypto';
import { linkSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ADAPTERS, isHost, type HostName } from './task-watch-hosts.mts';
import { SESSION_ID } from './task-watch-select.mts';

const WATCH_FILE = 'watch.json';
const LOCK_FILE = 'watch.json.lock';
/** A lock that names no process is the leftover of a run that was killed while it wrote it once it is older than this. */
const STALE_MS = 10 * 60 * 1000;
const VERSION = 1;
const MAX_BYTES = 1024 * 1024;
const TIME = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]{8,16}Z$/;

/** One pane that is open: the host, the task, the session it shows, the pane id in the host, a scope some hosts need, and when. */
export type SessionEntry = { kind?: undefined; host: HostName; task: number; session: string; pane: string; scope?: string; opened: string };
/** The summary pane (`open --summary`): it shows no one session, so it has no task and no session. Only this form carries `kind`. */
export type SummaryEntry = { kind: 'summary'; host: HostName; pane: string; scope?: string; opened: string };
export type Entry = SessionEntry | SummaryEntry;

/** The file is not one `open` wrote: the message says what is wrong with it. */
export class WatchError extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const ENTRY_KEYS = new Set(['host', 'kind', 'task', 'session', 'pane', 'scope', 'opened']);
const FILE_KEYS = new Set(['version', 'panes']);

function entryOf(value: unknown, index: number): Entry {
  const bad = (what: string): WatchError => new WatchError(`entry ${index + 1}: ${what}`);
  if (!isObject(value)) throw bad('not an object');
  const unknown = Object.keys(value).filter((key) => !ENTRY_KEYS.has(key));
  if (unknown.length > 0) throw bad(`unknown field ${unknown[0]}`);
  const { host, kind, task, session, pane, scope, opened } = value;
  if (typeof host !== 'string' || !isHost(host)) throw bad('host is not one of tmux, rex');
  if (kind !== undefined && kind !== 'summary') throw bad('kind is not summary');
  if (kind === 'summary') {
    if (task !== undefined || session !== undefined) throw bad('a summary entry has no task or session');
  } else {
    if (typeof task !== 'number' || !Number.isInteger(task) || task < 1) throw bad('task is not a task number');
    if (typeof session !== 'string' || !SESSION_ID.test(session)) throw bad('session is not a session id');
  }
  const adapter = ADAPTERS[host];
  if (typeof pane !== 'string' || !adapter.validPane(pane)) throw bad(`pane is not a ${host} pane id`);
  if (scope !== undefined && (typeof scope !== 'string' || !adapter.validScope(scope))) throw bad(`scope is not a ${host} scope`);
  if (typeof opened !== 'string' || !TIME.test(opened)) throw bad('opened is not a time');
  const rest = { pane, ...(scope === undefined ? {} : { scope }), opened };
  return kind === 'summary' ? { kind, host, ...rest } : { host, task: task as number, session: session as string, ...rest };
}

/** The recorded panes; none when there is no file. A file that is a link, too big or not in the form `open` writes is a WatchError. */
export function readWatch(taskDir: string): Entry[] {
  const path = join(taskDir, WATCH_FILE);
  let info;
  try {
    info = lstatSync(path);
  } catch {
    return [];
  }
  if (info.isSymbolicLink() || !info.isFile()) throw new WatchError(`${WATCH_FILE} is a link or not a file: it must be the file this script wrote`);
  if (info.size > MAX_BYTES) throw new WatchError(`${WATCH_FILE} is over 1 MiB`);
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new WatchError(`${WATCH_FILE} is not valid JSON`);
  }
  if (!isObject(data) || data.version !== VERSION || !Array.isArray(data.panes) || Object.keys(data).some((key) => !FILE_KEYS.has(key))) throw new WatchError(`${WATCH_FILE} must be {"version":${VERSION},"panes":[...]}`);
  return data.panes.map(entryOf);
}

/** Writes the entries: a temporary file beside `watch.json`, renamed over it, so a reader never sees half a file. */
export function writeWatch(taskDir: string, entries: Entry[]): void {
  const path = join(taskDir, WATCH_FILE);
  const temporary = join(taskDir, `.${WATCH_FILE}.${process.pid}.tmp`);
  try {
    writeFileSync(temporary, `${JSON.stringify({ version: VERSION, panes: entries }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    renameSync(temporary, path);
  } catch (err) {
    rmSync(temporary, { force: true });
    throw err;
  }
}

/** Another `open` or `close` holds the lock of this task folder (or the lock cannot be made). */
export class LockedError extends Error {}

/** `<pid> <token>`: who holds the lock. The token is this run's own, so that only the holder removes it. */
const parseLock = (text: string): { pid: number; token: string } | null => {
  const found = /^([1-9][0-9]{0,9}) ([0-9a-f]{16}|[A-Za-z0-9_-]{1,40})\n?$/.exec(text);
  return found === null ? null : { pid: Number(found[1]), token: found[2]! };
};

/** True when a process with this id is running (one that may not be signalled is running too). */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Whether the lock is the leftover of a run that is gone: the process it names is not running. A lock whose holder is running is
 * never stale, however old. A lock that does not name a process (a run that was killed while it wrote it) is stale when older
 * than STALE_MS.
 */
function isStale(path: string): { stale: boolean; text: string } {
  let text: string;
  let age: number;
  try {
    text = readFileSync(path, 'utf8');
    age = Date.now() - lstatSync(path).mtimeMs;
  } catch {
    return { stale: false, text: '' };
  }
  const holder = parseLock(text);
  return { stale: holder === null ? age > STALE_MS : !alive(holder.pid), text };
}

function writeLock(path: string, token: string): void {
  writeFileSync(path, `${process.pid} ${token}\n`, { flag: 'wx', mode: 0o600 });
}

/**
 * Takes the lock with an exclusive create. A stale lock is taken over atomically: it is renamed to a name of this run (only one
 * run can rename it), checked to be the lock that was judged stale, and only then removed and made again; a run that loses any of
 * these steps gets LockedError.
 */
function takeLock(path: string, token: string): void {
  try {
    writeLock(path, token);
    return;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw new LockedError(`the lock ${LOCK_FILE} cannot be made in the task folder`);
  }
  const judged = isStale(path);
  if (!judged.stale) throw new LockedError(`another watch open or close holds ${LOCK_FILE}; run again when it has ended`);
  const taken = `${path}.stale-${token}`;
  try {
    renameSync(path, taken);
  } catch {
    throw new LockedError(`${LOCK_FILE} was taken over by another run`);
  }
  let same = false;
  try {
    same = readFileSync(taken, 'utf8') === judged.text;
  } catch {
    same = false;
  }
  if (!same) {
    // Not the lock that was judged: a live run's lock was moved. Put it back if its place is free, and give way.
    try {
      linkSync(taken, path);
    } catch {
      // its place is taken again: the other run made a new lock, which stands
    }
    rmSync(taken, { force: true });
    throw new LockedError(`another watch open or close holds ${LOCK_FILE}; run again when it has ended`);
  }
  rmSync(taken, { force: true });
  try {
    writeLock(path, token);
  } catch {
    throw new LockedError(`${LOCK_FILE} was taken by another run`);
  }
}

/** Removes the lock only when it is still this run's own. */
function dropLock(path: string, token: string): void {
  try {
    if (parseLock(readFileSync(path, 'utf8'))?.token === token) rmSync(path, { force: true });
  } catch {
    // no lock any more: nothing to remove
  }
}

/**
 * Runs `body` with the lock of the task folder: an exclusive `watch.json.lock` that names this process and a token of this run.
 * It is removed when the body ends, if it is still this run's, so two runs cannot lose each other's entries.
 */
export async function withLock<T>(taskDir: string, body: () => Promise<T>): Promise<T> {
  const path = join(taskDir, LOCK_FILE);
  const token = randomBytes(8).toString('hex');
  takeLock(path, token);
  try {
    return await body();
  } finally {
    dropLock(path, token);
  }
}

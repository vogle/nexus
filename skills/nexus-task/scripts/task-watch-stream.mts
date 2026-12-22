// `stream`: follow the transcript files of the chosen sessions and print one line per step (SPEC-20261221-task-watch REQ-1).
// A transcript is only read: the script opens it for reading, keeps a byte offset and a carry of the unfinished last line, and
// never writes, renames or locks anything.

import { closeSync, constants, lstatSync, openSync, readdirSync, readSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';

import { plain, stepsOf } from './task-watch-steps.mts';
import { SESSION_ID, type Chosen } from './task-watch-select.mts';

/** The most bytes read from the end of a transcript to find the last steps: a transcript can be many megabytes. */
const MAX_TAIL = 4 * 1024 * 1024;
const MAX_CHUNK = 1024 * 1024;
export const DEFAULT_LAST = 20;
export const DEFAULT_POLL_MS = 1000;

/** The folder that holds the transcripts: the flag, else `NEXUS_TASK_WATCH_PROJECTS`, else `projects` of the Claude Code folder. */
export function projectsFolder(flag: string | undefined, env: NodeJS.ProcessEnv): string {
  if (flag !== undefined && flag !== '') return flag;
  const named = env.NEXUS_TASK_WATCH_PROJECTS;
  if (named !== undefined && named !== '') return named;
  const claude = env.CLAUDE_CONFIG_DIR;
  return join(claude !== undefined && claude !== '' ? claude : join(homedir(), '.claude'), 'projects');
}

/** The folder name Claude Code gives a working folder: every character that is not a letter or a digit becomes `-`. */
const slugOf = (cwd: string): string => cwd.replace(/[^A-Za-z0-9]/g, '-');

type Found = { path: string } | { skipped: 'transcript missing' | 'transcript is a link' };

/** What `path` is, without following a link: a file, a folder, a link, or nothing. */
function kindOf(path: string): 'file' | 'folder' | 'link' | 'none' {
  try {
    const info = lstatSync(path);
    return info.isSymbolicLink() ? 'link' : info.isFile() ? 'file' : info.isDirectory() ? 'folder' : 'none';
  } catch {
    return 'none';
  }
}

/** The transcript file in `folder` (a folder directly below `projects`): found, a link (never followed), or absent. */
function inFolder(root: string, folder: string, name: string): Found | null {
  const kind = kindOf(folder);
  if (kind === 'link') return { skipped: 'transcript is a link' };
  if (kind !== 'folder') return null;
  const path = join(folder, name);
  const file = kindOf(path);
  if (file === 'link') return { skipped: 'transcript is a link' };
  if (file !== 'file') return null;
  // The real path of a file in a real folder of the real `projects` stays inside it; anything else is not read.
  try {
    return realpathSync(path).startsWith(`${root}${sep}`) ? { path } : { skipped: 'transcript is a link' };
  } catch {
    return null;
  }
}

/**
 * The transcript of a session: `<projects>/<slug of the cwd>/<session id>.jsonl`; when that file is not there, the same file name
 * in a folder directly below `projects` (the folder name rule has exceptions for long paths). A link is never followed: not the
 * file, not a folder on the way (the slug folder), and the real path of the file must stay inside the real `projects` folder.
 * A link at the place the file should be is `transcript is a link`; a link among the folders searched is passed over.
 */
export function transcriptOf(projects: string, cwd: string, sessionId: string): Found {
  const missing: Found = { skipped: 'transcript missing' };
  if (!SESSION_ID.test(sessionId)) return missing;
  let root: string;
  try {
    root = realpathSync(projects);
  } catch {
    return missing;
  }
  const name = `${sessionId}.jsonl`;
  const direct = inFolder(root, join(projects, slugOf(cwd)), name);
  if (direct !== null) return direct;
  let folders: string[];
  try {
    folders = readdirSync(projects, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.isSymbolicLink()).map((entry) => entry.name).sort();
  } catch {
    return missing;
  }
  for (const folder of folders) {
    const found = inFolder(root, join(projects, folder), name);
    if (found !== null) return found;
  }
  return missing;
}

/** The bytes of `path` from `start` up to `end`, or nothing when the file cannot be read. */
function readRange(path: string, start: number, end: number): Buffer {
  let fd: number;
  try {
    // O_NOFOLLOW: a file that was swapped for a link after the check is not opened (where the system has the flag).
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch {
    return Buffer.alloc(0);
  }
  try {
    const out = Buffer.alloc(Math.min(Math.max(end - start, 0), MAX_CHUNK));
    const count = readSync(fd, out, 0, out.length, start);
    return out.subarray(0, count);
  } catch {
    return Buffer.alloc(0);
  } finally {
    closeSync(fd);
  }
}

/** One followed transcript: where the next read starts, and the bytes of a last line that has no line end yet. */
export type Follower = { task: string; path: string; offset: number; carry: Buffer };

/** Splits `data` into its finished lines and the rest (a last line without a line end). */
function split(data: Buffer): { lines: string[]; rest: Buffer } {
  const lines: string[] = [];
  let from = 0;
  for (let at = data.indexOf(10, from); at !== -1; at = data.indexOf(10, from)) {
    lines.push(data.subarray(from, at).toString('utf8'));
    from = at + 1;
  }
  return { lines, rest: data.subarray(from) };
}

/**
 * Starts following a transcript: its last `last` steps (from the end of the file, at most MAX_TAIL bytes of it) and a Follower
 * that reads from the end of what was read.
 */
export function start(task: string, path: string, last: number): { follower: Follower; steps: string[] } {
  let size = 0;
  try {
    size = lstatSync(path).size;
  } catch {
    size = 0;
  }
  const from = Math.max(0, size - MAX_TAIL);
  const chunks: Buffer[] = [];
  for (let at = from; at < size; at += MAX_CHUNK) chunks.push(readRange(path, at, size));
  let data = Buffer.concat(chunks);
  // From the middle of a file the first line is a piece: drop it.
  if (from > 0) {
    const newline = data.indexOf(10);
    data = newline === -1 ? Buffer.alloc(0) : data.subarray(newline + 1);
  }
  const { lines, rest } = split(data);
  const steps = lines.flatMap(stepsOf);
  return { follower: { task, path, offset: from + chunks.reduce((sum, chunk) => sum + chunk.length, 0), carry: rest }, steps: last > 0 ? steps.slice(-last) : [] };
}

/**
 * The steps appended to a followed transcript since the last read, and the follower to read from next. A file that became
 * shorter is read again from its start.
 */
export function poll(follower: Follower): { next: Follower; steps: string[] } {
  let size: number;
  try {
    size = lstatSync(follower.path).size;
  } catch {
    return { next: follower, steps: [] };
  }
  let offset = size < follower.offset ? 0 : follower.offset;
  let carry = size < follower.offset ? Buffer.alloc(0) : follower.carry;
  const steps: string[] = [];
  while (offset < size) {
    const chunk = readRange(follower.path, offset, size);
    if (chunk.length === 0) break;
    offset += chunk.length;
    const parts = split(Buffer.concat([carry, chunk]));
    carry = parts.rest;
    steps.push(...parts.lines.flatMap(stepsOf));
  }
  return { next: { ...follower, offset, carry }, steps };
}

/** The line that says a session waits for the user, from the agents file; null for a session that works. */
export function waitingLine(chosen: Chosen): string | null {
  if (chosen.waitingFor !== '') return `[${chosen.task}] ! waiting for: ${plain(chosen.waitingFor)}`;
  return chosen.state === 'blocked' ? `[${chosen.task}] ! blocked` : null;
}

export const stepLine = (task: string, step: string): string => `[${task}] ${step}`;

// Shared by the parts of the Excel script: the errors, paths as the old script printed them, output files and CSV.
// See ../xlsx.mts for what the script does.

import { closeSync, existsSync, fstatSync, fsyncSync, lstatSync, openSync, realpathSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, parse as parsePath, resolve, sep } from 'node:path';

export const PROG = 'xlsx.mts';
const BOM = '\ufeff';
// A CSV cell that starts with one of these can run as a formula when opened in a spreadsheet (OWASP CSV injection).
const CSV_FORMULA_STARTS = ['=', '+', '-', '@', '\t', '\r'];
// What Python's str.strip() treats as space.
const SPACE = '\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const STRIP = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'g');

/** The input, an output path or the table is not usable: exit 2. */
export class InputError extends Error {}

/** A zip or XML file that cannot be read; a workbook part that is damaged. */
export class FormatError extends Error {}

export const strip = (text: string): string => text.replace(STRIP, '');

// ---------------------------------------------------------------------------------------------------------------------
// Paths, the way the old script printed them (a path is shown as typed, minus empty and `.` parts)

const SEPARATOR = process.platform === 'win32' ? /[\\/]+/ : /\/+/;

function splitPath(path: string): { root: string; parts: string[] } {
  const root = parsePath(path).root;
  const parts = path.slice(root.length).split(SEPARATOR).filter((part) => part !== '' && part !== '.');
  return { root, parts };
}

/** A path as it is shown in a message: `./a//b` is `a/b`, an empty path is `.`; `..` stays. */
export function shownPath(path: string): string {
  const { root, parts } = splitPath(path);
  return root + parts.join(sep) || '.';
}

function parentOf(path: string): string {
  const { root, parts } = splitPath(path);
  return root + parts.slice(0, -1).join(sep) || '.';
}

export function nameOf(path: string): string {
  const { parts } = splitPath(path);
  return parts.length > 0 ? parts[parts.length - 1]! : '';
}

export function suffixOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot) : '';
}

export function stemOf(name: string): string {
  const suffix = suffixOf(name);
  return suffix ? name.slice(0, -suffix.length) : name;
}

export function withName(path: string, name: string): string {
  const { root, parts } = splitPath(path);
  if (parts.length === 0) throw new InputError(`${shownPath(path)} has an empty name`);
  return shownPath(root + [...parts.slice(0, -1), name].join(sep));
}

export function withCsvSuffix(path: string): string {
  const name = nameOf(path);
  return withName(path, stemOf(name) + '.csv');
}

function statOrNull(path: string) {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

const isDir = (path: string): boolean => statOrNull(path)?.isDirectory() ?? false;
const isFile = (path: string): boolean => statOrNull(path)?.isFile() ?? false;

/** Where a path leads, following links as far as the path exists (a missing tail is kept as it is). */
function resolveLoose(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch {
    const parent = dirname(absolute);
    if (parent === absolute) return absolute;
    return resolve(resolveLoose(parent), absolute.slice(parent.length).replace(/^[\\/]+/, ''));
  }
}

function sameFile(a: string, b: string): boolean {
  const first = statOrNull(a);
  const second = statOrNull(b);
  return first !== null && second !== null && first.ino === second.ino && first.dev === second.dev;
}

export function checkSource(path: string): void {
  if (!existsSync(path)) throw new InputError(`input not found: ${shownPath(path)}`);
  if (!isFile(path)) throw new InputError(`input is not a file: ${shownPath(path)}`);
}

/**
 * The folder of an output with its links followed, refused when it is not the working folder, the temporary folder or
 * below one of them. This is the folder the output is written in: the file is made inside it, and moved to a name inside
 * it, so a link put in the folder's place after the check cannot send the write elsewhere.
 */
function checkPlace(target: string): string {
  const parent = realpathSync(resolve(parentOf(target)));
  const roots = [process.cwd(), tmpdir()].map((root) => {
    try {
      return realpathSync(root);
    } catch {
      return resolve(root);
    }
  });
  if (!roots.some((root) => parent === root || parent.startsWith(root.endsWith(sep) ? root : root + sep))) {
    throw new InputError(`refusing to write outside the working folder and the temporary folder: ${shownPath(target)}`);
  }
  return parent;
}

/** Refuse an output that is a folder, a symlink, in a missing folder, or the input itself. */
export function checkTarget(target: string, source: string, suffix: '.csv' | '.xlsx'): void {
  if (suffixOf(nameOf(target)).toLowerCase() !== suffix) {
    throw new InputError(`the name of the output must end in ${suffix} (with a name before it): ${shownPath(target)}`);
  }
  if (isSymlink(target)) throw new InputError(`refusing to write through a symlink: ${shownPath(target)}`);
  if (isDir(target)) throw new InputError(`output is a folder: ${shownPath(target)}`);
  if (!isDir(parentOf(target))) throw new InputError(`folder of the output does not exist: ${parentOf(target)}`);
  checkPlace(target);
  if (existsSync(target) && !isFile(target)) throw new InputError(`output is not a regular file: ${shownPath(target)}`);
  if (resolveLoose(target) === resolveLoose(source) || (existsSync(target) && sameFile(target, source))) {
    throw new InputError(`output would overwrite the input: ${shownPath(target)}`);
  }
}

/** A new empty file for the content that is moved to `target` when it is complete, and the name of the target next to it. */
export interface Temp {
  path: string;
  fd: number;
  /** The target inside the folder the temporary file is in (the folder with its links followed). */
  target: string;
  /** Which file the open `fd` is, to see that the path still leads to it before the file is moved. */
  dev: number;
  ino: number;
}

/** Points where a test can change the temporary file between the steps of a write; nothing sets them in the script. */
export const testHooks: { beforeWrite?: (temp: Temp) => void; beforeMove?: (temp: Temp) => void } = {};

/**
 * A new empty file next to the target. The folder is resolved once and checked as a place to write; the file is made
 * inside it, and a check afterwards that it is there. The target to move it to is a name in the same folder.
 */
export function createTemp(target: string): Temp {
  const dir = checkPlace(target);
  const path = join(dir, `.xlsx-mts-${randomBytes(6).toString('hex')}.tmp`);
  const fd = openSync(path, 'wx');
  const made = fstatSync(fd);
  const temp: Temp = { path, fd, target: join(dir, nameOf(target)), dev: made.dev, ino: made.ino };
  confirmTemp(temp, dir);
  return temp;
}

/** Make sure the temporary file is in `dir` (its links followed) and is the file made; if not, remove it and refuse. */
export function confirmTemp(temp: Temp, dir: string): void {
  let problem: string | null = null;
  try {
    const here = lstatSync(temp.path);
    const made = fstatSync(temp.fd);
    if (here.ino !== made.ino || here.dev !== made.dev) problem = 'the temporary file is not the file that was made';
    else if (dirname(realpathSync(temp.path)) !== dir) problem = 'the folder of the output changed while it was being written';
  } catch {
    problem = 'the temporary file cannot be checked';
  }
  if (problem === null) return;
  try {
    closeSync(temp.fd);
  } catch {
    // already closed
  }
  removeQuietly(temp.path);
  throw new InputError(`refusing to write: ${problem}: ${shownPath(temp.target)}`);
}

export function removeQuietly(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // already gone
  }
}

/** Close `fd`, which may already be closed. */
export function closeQuietly(fd: number): void {
  try {
    closeSync(fd);
  } catch {
    // already closed
  }
}

/**
 * Move the finished temporary file to its target, then close its `fd`. The `fd` stays open until after the move, so the
 * file system cannot give its inode number to another file in the meantime (Linux reuses a freed number at once, so a
 * check after the close could take a new file for the one written). First look at the path once more: it must still be
 * a regular file that is the file the open `fd` holds, not a link or another file put there since. A file that is not
 * is removed (a link is removed, not what it leads to) and the move is refused.
 */
export function moveIntoPlace(temp: Temp): void {
  testHooks.beforeMove?.(temp);
  let same = false;
  try {
    const here = lstatSync(temp.path);
    const open = fstatSync(temp.fd);
    same = here.isFile() && here.dev === temp.dev && here.ino === temp.ino && open.dev === temp.dev && open.ino === temp.ino;
  } catch {
    same = false;
  }
  if (!same) {
    closeQuietly(temp.fd);
    removeQuietly(temp.path);
    throw new InputError(`refusing to write: the temporary file was replaced while it was being written: ${shownPath(temp.target)}`);
  }
  try {
    renameSync(temp.path, temp.target);
  } finally {
    closeQuietly(temp.fd);
  }
}

/** Write all of `content` to the open file `fd`, then flush it to disk. */
export function writeAll(fd: number, content: Buffer | string): void {
  const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  let offset = 0;
  while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset);
  fsyncSync(fd);
}

/** Write bytes to a temp file next to target, then move it into place; leave nothing behind on a failure. */
export function replaceFile(target: string, content: Buffer | string): void {
  const temp = createTemp(target);
  try {
    testHooks.beforeWrite?.(temp);
    writeAll(temp.fd, content);
  } catch (error) {
    closeQuietly(temp.fd);
    removeQuietly(temp.path);
    throw error;
  }
  try {
    moveIntoPlace(temp);
  } catch (error) {
    closeQuietly(temp.fd);
    removeQuietly(temp.path);
    throw error;
  }
}


// ---------------------------------------------------------------------------------------------------------------------
// CSV

/** The cell with a single quote in front when a spreadsheet could read it as a formula. */
export function csvSafe(text: string): string {
  return CSV_FORMULA_STARTS.some((start) => text.startsWith(start)) ? `'${text}` : text;
}

function csvField(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One CSV record, quoted the way Python's csv module writes it (a lone empty cell is `""`). */
export function csvLine(row: readonly string[]): string {
  if (row.length === 1 && row[0] === '') return '""\r\n';
  return row.map(csvField).join(',') + '\r\n';
}

export function writeCsv(rows: readonly (readonly string[])[], target: string): void {
  const lines = rows.map((row) => csvLine(row.map(csvSafe))).join('');
  replaceFile(target, BOM + lines);
}

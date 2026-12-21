// The files of one run: the checks on the name and the output folder, the image type, the next free versioned name and the
// sidecar. Nothing here overwrites a file: an image is written with an exclusive flag, so an existing file is never replaced.

import { constants, copyFileSync, lstatSync, mkdirSync, realpathSync, unlinkSync, writeFileSync, type Stats } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { Failure } from './image-types.mts';

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
/** Folders an image is never saved into, however the setting names them: git's own and Nexus's settings. */
const FORBIDDEN_SEGMENTS = new Set(['.git', '.nexus']);

/**
 * A folder name as the file system may read it: in lower case (macOS and Windows treat `.NEXUS` as `.nexus`) and without the
 * dots and spaces Windows drops at the end of a name (`.git.` is `.git`).
 */
function foldedSegment(part: string): string {
  return part.replace(/[. ]+$/, '').toLowerCase();
}
const MAX_VERSION = 10_000;

export function checkName(name: string): string {
  if (!NAME.test(name) || name.endsWith('.')) {
    throw new Failure(2, `name-bad: ${JSON.stringify(name.slice(0, 60))} is not a plain file name (letters, digits, . _ -, up to 100, not starting with a dot or a dash, not ending with a dot)`);
  }
  return name;
}

function lstatOrNull(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

/**
 * The output folder as an absolute path, or `out-bad` (exit 2). It must be inside the project, not in `.git` or `.nexus`, and
 * no folder of the path below the project may be a symbolic link or a file: a setting in a committed file must not be able to
 * send an image anywhere else. The folder is not created here; `saveImage` creates it when there is an image to save.
 */
export function checkOutDir(project: string, out: string): string {
  const base = resolve(project);
  const dir = resolve(base, out);
  const rel = relative(base, dir);
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) throw new Failure(2, `out-bad: ${JSON.stringify(out)} is outside the project folder`);
  const parts = rel === '' ? [] : rel.split(sep);
  if (parts.some((part) => FORBIDDEN_SEGMENTS.has(foldedSegment(part)))) throw new Failure(2, `out-bad: ${JSON.stringify(out)} is inside a folder images are never saved to (.git, .nexus)`);
  let at = base;
  for (const part of parts) {
    at = join(at, part);
    const info = lstatOrNull(at);
    if (info === null) break;
    if (info.isSymbolicLink()) throw new Failure(2, `out-bad: ${at} is a symbolic link; it is not followed`);
    if (!info.isDirectory()) throw new Failure(2, `out-bad: ${at} is not a folder`);
  }
  return dir;
}

/** The type of an image from its first bytes, or null when they are not an image this pack saves. */
export function sniffImage(bytes: Buffer): { ext: string; mime: string } | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (bytes.length >= 6 && (bytes.subarray(0, 6).toString('latin1') === 'GIF87a' || bytes.subarray(0, 6).toString('latin1') === 'GIF89a')) return { ext: 'gif', mime: 'image/gif' };
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

export const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);

/** What the sidecar `<file>.json` holds (SPEC REQ-4). */
export interface SidecarInfo {
  prompt: string;
  engine: string;
  /** The model the engine reported, or `unknown`. */
  model: string;
  /** Where the image came from: the path of the file the engine saved, or the URL an API answered from. */
  source: string;
}

export interface Saved {
  file: string;
  sidecar: string;
}

/** `<name>.<ext>` for the first try, then `<name>-v2.<ext>`, `-v3`, ... */
export function versionedName(name: string, ext: string, version: number): string {
  return version === 1 ? `${name}.${ext}` : `${name}-v${version}.${ext}`;
}

/**
 * Checks the output folder again, right before a write, and once more after it exists: the folder may have been swapped for a
 * link while the engine ran (`checkOutDir` at the start of the run cannot know that). After `mkdir` the real path of the
 * folder has to be inside the real path of the project.
 */
function guardOutDir(project: string, dir: string): void {
  checkOutDir(project, dir);
  mkdirSync(dir, { recursive: true });
  checkOutDir(project, dir);
  const root = realpathSync(project);
  const real = realpathSync(dir);
  if (real !== root && !real.startsWith(`${root}${sep}`)) throw new Failure(2, `out-bad: ${dir} leads outside the project folder; nothing was written`);
}

/**
 * Saves one image under the first free name (`icon.png`, `icon-v2.png`, ...) and writes its sidecar. `write` puts the bytes at
 * the path it is given and must fail with EEXIST when the file is there (`copyFile` with COPYFILE_EXCL, or `writeFile` with
 * the `wx` flag). A name whose sidecar exists is taken too. When the sidecar cannot be written, the image is removed again.
 */
export function saveImage(project: string, dir: string, name: string, ext: string, write: (path: string) => void, info: SidecarInfo, bytes: number): Saved {
  guardOutDir(project, dir);
  for (let version = 1; version <= MAX_VERSION; version += 1) {
    const fileName = versionedName(name, ext, version);
    const file = join(dir, fileName);
    const sidecar = `${file}.json`;
    if (lstatOrNull(sidecar) !== null) continue;
    try {
      write(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    const body = { file: fileName, prompt: info.prompt, engine: info.engine, model: info.model, source: info.source, time: new Date().toISOString(), format: ext, bytes };
    try {
      writeFileSync(sidecar, `${JSON.stringify(body, null, 2)}\n`, { flag: 'wx' });
    } catch (error) {
      try {
        unlinkSync(file);
      } catch {
        // the image is left; the error below says what happened to the sidecar
      }
      throw new Failure(1, `sidecar-failed: ${sidecar} could not be written (${(error as NodeJS.ErrnoException).code ?? 'error'}); the image was removed again`);
    }
    return { file, sidecar };
  }
  throw new Failure(1, `out-full: no free name for ${name}.${ext} up to -v${MAX_VERSION} in ${dir}`);
}

export const copyExclusive = (from: string) => (to: string): void => copyFileSync(from, to, constants.COPYFILE_EXCL);
export const writeExclusive = (bytes: Buffer) => (to: string): void => writeFileSync(to, bytes, { flag: 'wx' });

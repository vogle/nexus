// Finding the image an engine saved on its own: a snapshot of a folder before the run, then the files that are new after it.
// Used for Codex (`generated_images`) and agy (its brain folder, where the image lands after `agy -p` has returned).

import { lstatSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

import { IMAGE_EXTENSIONS } from './image-files.mts';
import { sleep } from './image-process.mts';

export interface Seen {
  path: string;
  mtimeMs: number;
  size: number;
}

const MAX_DEPTH = 4;
/** File times can be coarser than a clock reading: a file counts as new from this much before the run started. */
const SLACK_MS = 2000;

/** Every image file in the folder and below it (a link is never followed). A missing folder is empty. */
export function listImages(root: string, depth = 0): Seen[] {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  const found: Seen[] = [];
  for (const name of names) {
    const path = join(root, name);
    let info;
    try {
      info = lstatSync(path);
    } catch {
      continue;
    }
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) {
      if (depth < MAX_DEPTH) found.push(...listImages(path, depth + 1));
    } else if (info.isFile() && IMAGE_EXTENSIONS.has(extname(name).slice(1).toLowerCase())) {
      found.push({ path, mtimeMs: info.mtimeMs, size: info.size });
    }
  }
  return found;
}

export function snapshot(root: string): Map<string, number> {
  return new Map(listImages(root).map((seen) => [seen.path, seen.mtimeMs]));
}

/** The images that were not there before, or were changed since, and are not older than the start; the newest first. */
export function newImages(root: string, before: Map<string, number>, startedMs: number): Seen[] {
  return listImages(root)
    .filter((seen) => seen.size > 0 && seen.mtimeMs >= startedMs - SLACK_MS && before.get(seen.path) !== seen.mtimeMs)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/**
 * Polls until a new image has stopped growing (the same size in two polls in a row), the deadline passes (null) or `abort`
 * says to stop (null).
 */
export async function waitForNew(root: string, before: Map<string, number>, startedMs: number, deadlineMs: number, pollMs: number, abort: () => boolean): Promise<Seen | null> {
  const sizes = new Map<string, number>();
  for (;;) {
    const fresh = newImages(root, before, startedMs);
    for (const seen of fresh) {
      if (sizes.get(seen.path) === seen.size) return seen;
      sizes.set(seen.path, seen.size);
    }
    if (abort() || Date.now() >= deadlineMs) return null;
    await sleep(Math.min(pollMs, Math.max(10, deadlineMs - Date.now())));
  }
}

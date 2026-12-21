// The personal file `.nexus/.local/image.yaml` and the one thing the script reads from it: whether the user acknowledged the
// risk of engine `agy` (`agy.terms_acknowledged: true`). Whether a third-party agent may call Antigravity's image tool is not
// settled by its terms, so the engine runs only for a user who said yes on this machine. The file has to stay out of git, and
// it is the only file that counts: the committed `.nexus/image.yaml` can never switch the engine on, because a pull request
// could change it for someone else (the same rule as the task pack's personal settings).

import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { start } from './image-process.mts';
import { Failure } from './image-types.mts';

export const PERSONAL_FILE = '.nexus/.local/image.yaml';
export const COMMITTED_FILE = '.nexus/image.yaml';
const MAX_BYTES = 64 * 1024;

/**
 * Whether the text of a settings file holds `agy:` with the key `terms_acknowledged: true` directly under it. This reads the
 * block form only: the key must be the unquoted word `true` (a comment after it is fine), and it must appear once. Any other
 * reading (`"true"`, `True`, `yes`, `agy: {…}`, the key at the top, the key twice, a tab for indentation) is no.
 */
export function acknowledged(text: string): boolean {
  const values: string[] = [];
  let inAgy = false;
  let childIndent: number | null = null;
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (raw.trim() === '' || /^\s*#/.test(raw)) continue;
    const indent = raw.length - raw.trimStart().length;
    if (indent === 0) {
      inAgy = /^agy:\s*(?:#.*)?$/.test(raw);
      childIndent = null;
      continue;
    }
    if (!inAgy) continue;
    if (/^\s*\t/.test(raw) || raw.slice(0, indent).includes('\t')) return false;
    childIndent ??= indent;
    if (indent !== childIndent) continue;
    const found = /^\s+terms_acknowledged:\s*([^\s#]+)\s*(?:#.*)?$/.exec(raw);
    if (found !== null) values.push(found[1] as string);
    else if (/^\s+terms_acknowledged:/.test(raw)) return false;
  }
  return values.length === 1 && values[0] === 'true';
}

function lstatKind(path: string): 'link' | 'file' | 'folder' | 'other' | 'none' {
  try {
    const info = lstatSync(path);
    if (info.isSymbolicLink()) return 'link';
    return info.isFile() ? 'file' : info.isDirectory() ? 'folder' : 'other';
  } catch {
    return 'none';
  }
}

/** Why the personal file cannot be trusted, or null. Reads nothing from the file yet. */
function personalProblem(project: string): string | null {
  const parts = [join(project, '.nexus'), join(project, '.nexus', '.local'), join(project, PERSONAL_FILE)];
  for (const part of parts) {
    if (lstatKind(part) === 'link') return `${part} is a symbolic link: the personal file must be a real file at ${PERSONAL_FILE}`;
  }
  if (lstatKind(parts[2] as string) !== 'file') return `there is no personal file ${PERSONAL_FILE} in this project`;
  try {
    if (realpathSync.native(parts[2] as string) !== join(realpathSync.native(project), PERSONAL_FILE)) return `${PERSONAL_FILE} does not resolve to the file in this project`;
  } catch {
    return `${PERSONAL_FILE} cannot be resolved`;
  }
  return null;
}

/** Exit 1 `agy-not-acknowledged` unless the personal file is real, ignored by git, and says `agy.terms_acknowledged: true`. */
export async function requireAgyAcknowledged(project: string, env: NodeJS.ProcessEnv): Promise<void> {
  const refuse = (reason: string): never => {
    const notes: string[] = [];
    if (lstatKind(join(project, COMMITTED_FILE)) === 'file' && committedClaims(project)) {
      notes.push(`note: ${COMMITTED_FILE} holds agy.terms_acknowledged, which is ignored there; only the personal file ${PERSONAL_FILE} counts, because a committed file can be changed by anyone who can open a pull request.`);
    }
    throw new Failure(1, 'agy-not-acknowledged', `reason: ${reason}`, ...notes, `To use agy, run the image setup and say yes to the risk; it writes agy.terms_acknowledged: true to ${PERSONAL_FILE}.`);
  };
  const problem = personalProblem(project);
  if (problem !== null) return refuse(problem);
  const ignored = await start('git', ['check-ignore', '-q', '--', PERSONAL_FILE], { cwd: project, env, timeoutMs: 15_000 }).done;
  if (ignored.spawnError !== null || ignored.code !== 0) return refuse(`${PERSONAL_FILE} is not ignored by git (or git could not tell): add .nexus/.local/ to .gitignore and keep the file untracked`);
  let text: string;
  try {
    const bytes = readFileSync(join(project, PERSONAL_FILE));
    if (bytes.length > MAX_BYTES) return refuse(`${PERSONAL_FILE} is larger than ${MAX_BYTES} bytes`);
    text = bytes.toString('utf8');
  } catch {
    return refuse(`${PERSONAL_FILE} cannot be read`);
  }
  if (!acknowledged(text)) return refuse(`${PERSONAL_FILE} does not hold agy.terms_acknowledged: true`);
}

function committedClaims(project: string): boolean {
  try {
    const bytes = readFileSync(join(project, COMMITTED_FILE));
    return bytes.length <= MAX_BYTES && acknowledged(bytes.toString('utf8'));
  } catch {
    return false;
  }
}

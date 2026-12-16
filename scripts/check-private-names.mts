// Block internal project names from public text.
//
// The names live outside the repository, one per line, in the file that
// `git rev-parse --git-path info/private-names` prints (normally
// .git/info/private-names). Lines starting with # are comments. Matching
// ignores case. Keeping the list there means the list itself is never
// committed.
//
// Usage:
//   check-private-names --staged          added lines staged anywhere in the repository
//   check-private-names --message FILE    a commit message (lines starting with # skipped)
//   check-private-names --text [FILE]     any text, such as a PR body; stdin without FILE
//
// Exit codes: 0 clean or no list, 1 a name was found, 2 usage or git error.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isFile, isMain, pyRepr, readText, splitLines } from './lib/compat.mts';

class UsageError extends Error {}

type Line = [where: string, text: string];

function git(...args: string[]): string {
  const result = spawnSync('git', args, { maxBuffer: 1 << 30 });
  if (result.error) throw new UsageError(`git ${args.join(' ')} failed: ${result.error.message}`);
  if (result.status !== 0) throw new UsageError(`git ${args.join(' ')} failed: ${result.stderr.toString('utf8').trim()}`);
  // Strict decoding: output that is not valid UTF-8 (a staged file in another encoding) is an error, exit 2.
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(result.stdout).replace(/\r\n?/g, '\n');
}

// The names in the list, or null when there is no list.
function loadNames(): string[] | null {
  const path = git('rev-parse', '--git-path', 'info/private-names').trim();
  if (!isFile(path)) return null;
  return splitLines(readText(path))
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

// 'where: name' for every name found in the (where, text) pairs.
export function find(names: string[], lines: Line[]): string[] {
  const hits: string[] = [];
  for (const [where, text] of lines) {
    const lowered = text.toLowerCase();
    for (const name of names) {
      if (lowered.includes(name.toLowerCase())) hits.push(`${where}: ${name}`);
    }
  }
  return hits;
}

// The repository is public and the marketplace installs all of it, so every staged path is checked.
export function stagedLines(): Line[] {
  const diff = git('-c', 'core.quotepath=false', 'diff', '--cached', '-U0', '--no-color', '--', ':/');
  const lines: Line[] = [];
  let current = '?';
  let number = 0;
  for (const line of splitLines(diff)) {
    if (line.startsWith('+++ ')) {
      // git ends the name with a tab when the path holds a space.
      current = (line.startsWith('+++ b/') ? line.slice(6) : line.slice(4)).replace(/\t+$/, '');
    } else if (line.startsWith('@@')) {
      const added = line.slice(line.indexOf('+') + 1);
      number = Number.parseInt(added.split(' ', 1)[0]!.split(',', 1)[0]!, 10);
    } else if (line.startsWith('+')) {
      lines.push([`${current}:${number}`, line.slice(1)]);
      number += 1;
    }
  }
  return lines;
}

export function textLines(label: string, text: string, skipComments: boolean): Line[] {
  const lines: Line[] = [];
  splitLines(text).forEach((line, index) => {
    if (!(skipComments && line.startsWith('#'))) lines.push([`${label}:${index + 1}`, line]);
  });
  return lines;
}

// The text of a file named on the command line; a read error that does not name the file gets its path.
function readNamedFile(path: string): string {
  try {
    return readText(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && !('path' in error)) (error as NodeJS.ErrnoException).path = path;
    throw error;
  }
}

function readStdin(): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(0)).replace(/\r\n?/g, '\n');
}

function readInput(args: string[]): Line[] {
  if (args.length === 1 && args[0] === '--staged') return stagedLines();
  if (args.length === 2 && args[0] === '--message') {
    return textLines('commit message', readNamedFile(args[1] as string), true);
  }
  if (args.length >= 1 && args.length <= 2 && args[0] === '--text') {
    if (args.length === 2) return textLines(args[1] as string, readNamedFile(args[1] as string), false);
    return textLines('stdin', readStdin(), false);
  }
  throw new UsageError('usage: check-private-names --staged | --message FILE | --text [FILE]');
}

export function main(args: string[]): number {
  let lines: Line[];
  let names: string[] | null;
  try {
    lines = readInput(args);
    names = loadNames();
  } catch (error) {
    // A usage error, a git failure, or a file that cannot be read or decoded; anything else is a bug and is thrown.
    if (error instanceof UsageError || (error instanceof Error && 'code' in error)) {
      process.stderr.write(`check-private-names: ${errorText(error)}\n`);
      return 2;
    }
    throw error;
  }
  if (names === null) {
    process.stderr.write('check-private-names: no name list (.git/info/private-names); skipped\n');
    return 0;
  }
  const hits = find(names, lines);
  if (hits.length === 0) return 0;
  process.stderr.write('Internal project names found; use a neutral description instead:\n');
  for (const hit of hits) process.stderr.write(`  ${hit}\n`);
  return 1;
}

// The message of an error; a file error is worded the way the Python script's was.
function errorText(error: Error): string {
  const { code, path } = error as NodeJS.ErrnoException;
  const reasons: Record<string, string> = {
    ENOENT: '[Errno 2] No such file or directory',
    EACCES: '[Errno 13] Permission denied',
    EISDIR: '[Errno 21] Is a directory',
  };
  const reason = code === undefined ? undefined : reasons[code];
  return reason !== undefined && path !== undefined ? `${reason}: ${pyRepr(path)}` : error.message;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));

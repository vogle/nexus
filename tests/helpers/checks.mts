// Shared helpers for the tests of the pack check scripts (trace-check, report-check, aside-evidence, brief-check).
// A test copies the sample files of a fixture folder into a temporary folder of its own, edits them there and runs
// the check on that folder, so no test depends on another and nothing is written in the repository.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURES = join(REPO, 'tests', 'fixtures');

export type RunResult = { code: number; stdout: string; stderr: string };
export type Snapshot = Map<string, string>;

/** The text of a repository file, with the BOM and nothing else left alone. */
export function readRepo(...parts: string[]): string {
  return readFileSync(join(REPO, ...parts), 'utf8');
}

/** A temporary folder that a test removes in `after`; `dir` is where the test works. */
export class Sandbox {
  readonly root: string;

  constructor(prefix = 'nexus-check-') {
    this.root = mkdtempSync(join(tmpdir(), prefix));
  }

  path(...parts: string[]): string {
    return join(this.root, ...parts);
  }

  cleanup(): void {
    rmSync(this.root, { recursive: true, force: true });
  }

  /** Every file below the sandbox with its size and modification time: a run that writes nothing leaves it equal. */
  snapshot(): Snapshot {
    const found: Snapshot = new Map();
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else {
          const info = lstatSync(full, { bigint: true });
          found.set(relative(this.root, full), `${info.size}:${info.mtimeNs}`);
        }
      }
    };
    walk(this.root);
    return found;
  }
}

/** A folder of Markdown files that a test reads and edits. */
export class Docs {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  /** Copies the files of a fixture folder (all of them, or only the named ones) into this folder. */
  static fromFixture(dir: string, fixture: string, names?: string[]): Docs {
    const docs = new Docs(dir);
    if (names === undefined) cpSync(fixture, dir, { recursive: true });
    else for (const name of names) cpSync(join(fixture, name), join(dir, name));
    return docs;
  }

  path(name: string): string {
    return join(this.dir, name);
  }

  exists(name: string): boolean {
    return existsSync(this.path(name));
  }

  read(name: string): string {
    return readFileSync(this.path(name), 'utf8');
  }

  write(name: string, text: string): void {
    mkdirSync(dirname(this.path(name)), { recursive: true });
    writeFileSync(this.path(name), text, 'utf8');
  }

  remove(name: string): void {
    rmSync(this.path(name), { force: true });
  }

  /** Replaces one text in a sample file; fails when the text is not there exactly once. */
  edit(name: string, old: string, replacement: string): void {
    const text = this.read(name);
    assert.equal(countOf(text, old), 1, `${JSON.stringify(old)} must occur once in ${name}`);
    this.write(name, text.replace(old, () => replacement));
  }

  /** Removes the one line that holds `containing`. */
  dropLine(name: string, containing: string): void {
    const lines = this.read(name).split(/(?<=\n)/);
    const kept = lines.filter((line) => !line.includes(containing));
    assert.equal(lines.length - kept.length, 1, `${JSON.stringify(containing)} must be on one line of ${name}`);
    this.write(name, kept.join(''));
  }

  /** The 1-based number of the first line that holds `containing`. */
  lineOf(name: string, containing: string): number {
    return lineOf(this.read(name), containing);
  }
}

export function countOf(text: string, part: string): number {
  return part === '' ? 0 : text.split(part).length - 1;
}

/** The lines of a text, without the line ends (like Python's splitlines for \n and \r\n). */
export function linesOf(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** The 1-based number of the first line of `text` that holds `containing`. */
export function lineOf(text: string, containing: string): number {
  const at = linesOf(text).findIndex((line) => line.includes(containing));
  assert.notEqual(at, -1, `${JSON.stringify(containing)} is on no line`);
  return at + 1;
}

/** Runs a script file as a process, like a user does; the text comes back as UTF-8. */
export function spawnScript(script: string, args: string[], options: { cwd?: string; input?: string | Buffer; timeout?: number } = {}): RunResult {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: options.cwd, input: options.input, encoding: 'utf8', timeout: options.timeout, maxBuffer: 512 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

/** A refused call: exit code 2, nothing on stdout, the reason on stderr, and every needle in the reason. */
export function assertRefused(result: RunResult, ...needles: string[]): void {
  assert.equal(result.code, 2, result.stdout + result.stderr);
  assert.equal(result.stdout, '');
  assert.notEqual(result.stderr.trim(), '');
  for (const needle of needles) assert.ok(result.stderr.includes(needle), `${JSON.stringify(needle)} is not in the reason: ${result.stderr}`);
}

/** The imported modules of a script's source (static imports, import() and require()). */
export function importedModules(source: string): Set<string> {
  const found = new Set<string>();
  for (const pattern of [/from\s+['"]([^'"]+)['"]/g, /import\(\s*['"]([^'"]+)['"]/g, /require\(\s*['"]([^'"]+)['"]/g]) {
    for (const match of source.matchAll(pattern)) found.add(match[1]!);
  }
  return found;
}

/** The comment lines (`//`) among the first `count` lines: the documented header of a script. */
export function headerOf(source: string, count: number): string {
  return linesOf(source).slice(0, count).filter((line) => line.startsWith('//')).join('\n');
}

/** Runs one case of a loop (Python's subTest): a failure names the case. */
export function subtest<T>(label: unknown, body: () => T): T {
  try {
    return body();
  } catch (err) {
    if (err instanceof Error) err.message = `[${typeof label === 'string' ? label : JSON.stringify(label)}] ${err.message}`;
    throw err;
  }
}

/**
 * Imports a script from a child process whose argv[1] is not a file (a program started as `node runner`), the way
 * a host that loads the module would: the import must not throw and the script must print nothing of its own.
 * The child prints `imported` when the import finished.
 */
export function importWithBadEntry(script: string): RunResult {
  const code = "process.argv[1] = '/no/such/runner'; import(process.env.SCRIPT_URL).then(() => console.log('imported'))";
  const result = spawnSync(process.execPath, ['-e', code], {
    encoding: 'utf8', input: '', env: { ...process.env, SCRIPT_URL: pathToFileURL(script).href },
  });
  if (result.error) throw result.error;
  return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

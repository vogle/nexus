// Run the test suite in parallel, one process per test file.
//
// Finds the node:test files (<start>/**/*.test.mts) and the Python unittest modules (<start>/test_*.py), runs each
// file as its own process, several at the same time, and prints one line per file as it finishes:
//
//   ok    tests/prose-check.test.mts  41 tests  0.8s
//   FAIL  tests/state.test.mts  12 tests  1.1s
//
// A failing file's output follows its line (on stderr); a passing file's output is shown only with --verbose. The
// last line is the summary. Any file may run beside any other, so a test must not write anywhere another test
// reads: the tests here write only in temporary folders of their own.
//
// A node file runs as `node --test --test-reporter=spec <file>`; a Python module as `python3 -m unittest <module>`
// with the start folder first on the import path, as unittest discover puts it.
//
// Exit codes: 0 every test passed, 1 a test failed, a file crashed or no test file was found, 2 a usage error.
//
// Usage: scripts/run-tests [-s DIR] [-j N] [--only PATTERN]... [--verbose]
//   -s, --start DIR     folder to look for test files in (default: tests)
//   -j, --jobs N        files run at the same time (default: the number of CPUs)
//   --only PATTERN      run only the files whose name holds PATTERN (repeat it for more than one); a ./ prefix
//                       and an absolute path are understood
//   --timeout S         kill a file that runs longer than S seconds and count it as failed (default: 120)
//   -v, --verbose       show the output of passing files too

import { spawn } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { isMain } from './lib/compat.mts';

const USAGE = 'usage: run-tests [-h] [-s DIR] [-j N] [--only PATTERN] [--timeout S] [-v]';
const SKIPPED_FOLDERS = new Set(['fixtures', 'node_modules']);
const ANSI = /\x1b\[[0-9;]*m/g;
// Puts the start folder first on the import path, as unittest discover does, then runs the module given after it.
const PYTHON_BOOT =
  "import sys, unittest; sys.path.insert(0, sys.argv[1]); unittest.main(module=None, argv=['run-tests', *sys.argv[2:]])";

type Kind = 'node' | 'python';

export interface TestFile {
  path: string;
  label: string;
  kind: Kind;
  size: number;
}

export interface FileResult {
  file: TestFile;
  ok: boolean;
  tests: number;
  skipped: number;
  seconds: number;
  code: number | null;
  signal: NodeJS.Signals | null;
  problem: string | null;
  timedOut: boolean;
  output: string;
}

interface Options {
  start: string;
  jobs: number;
  only: string[];
  timeout: number;
  verbose: boolean;
}

class UsageError extends Error {}

function parseArgs(args: string[]): Options | 'help' {
  const options: Options = { start: 'tests', jobs: availableParallelism(), only: [], timeout: 120, verbose: false };
  const value = (flag: string, index: number): string => {
    const next = args[index + 1];
    if (next === undefined) throw new UsageError(`argument ${flag}: expected one argument`);
    return next;
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] as string;
    const [flag, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const take = (): string => {
      if (inline !== undefined) return inline;
      const taken = value(flag, index);
      index += 1;
      return taken;
    };
    if (flag === '-h' || flag === '--help') return 'help';
    else if (flag === '-s' || flag === '--start') options.start = take();
    else if (flag === '-j' || flag === '--jobs') {
      const text = take();
      if (!/^[+-]?\d+$/.test(text)) throw new UsageError(`argument -j/--jobs: invalid job_count value: '${text}'`);
      options.jobs = Number(text);
      if (options.jobs < 1) throw new UsageError('argument -j/--jobs: must be 1 or more');
    } else if (flag === '--only') options.only.push(take());
    else if (flag === '--timeout') {
      const text = take();
      options.timeout = Number(text);
      if (text.trim() === '' || !Number.isFinite(options.timeout) || options.timeout <= 0) {
        throw new UsageError(`argument --timeout: must be a number above 0, not '${text}'`);
      }
    }
    else if (flag === '-v' || flag === '--verbose') options.verbose = true;
    else throw new UsageError(`unrecognized arguments: ${arg}`);
  }
  return options;
}

// Every node:test file below a folder: *.test.mts, leaving out fixtures, node_modules and dot folders.
function findNodeFiles(folder: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name) && !entry.name.startsWith('.')) found.push(...findNodeFiles(path));
    } else if (entry.name.endsWith('.test.mts')) {
      found.push(path);
    }
  }
  return found;
}

// Every test file under start: the node files at any depth, the Python modules directly in start.
export function discover(start: string): TestFile[] {
  const cwd = process.cwd();
  const toFile = (path: string, kind: Kind): TestFile => ({
    path,
    label: relative(cwd, path) || basename(path),
    kind,
    size: statSync(path).size,
  });
  const python = readdirSync(start, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^test_.*\.py$/.test(entry.name))
    .map((entry) => join(start, entry.name));
  const files = [...findNodeFiles(start).map((path) => toFile(path, 'node')), ...python.map((path) => toFile(path, 'python'))];
  return files.sort((left, right) => (left.label < right.label ? -1 : left.label > right.label ? 1 : 0));
}

function lastNumber(text: string, pattern: RegExp): number | null {
  const found = [...text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))].pop();
  return found ? Number(found[1]) : null;
}

// The counts and the verdict of one finished process, from its output and exit status.
export function judge(
  file: TestFile,
  output: string,
  code: number | null,
): Pick<FileResult, 'ok' | 'tests' | 'skipped' | 'problem'> {
  const text = output.replace(ANSI, '');
  if (file.kind === 'python') {
    const ran = [...text.matchAll(/^Ran (\d+) tests? in /gm)].reduce((sum, found) => sum + Number(found[1]), 0);
    const skipped = lastNumber(text, /^OK \(.*?\bskipped=(\d+)/gm) ?? 0;
    if (ran === 0) return { ok: false, tests: 0, skipped, problem: 'no tests ran' };
    return { ok: code === 0, tests: ran, skipped, problem: null };
  }
  const tests = lastNumber(text, /^ℹ tests (\d+)$/m);
  const failed = lastNumber(text, /^ℹ fail (\d+)$/m) ?? 0;
  const cancelled = lastNumber(text, /^ℹ cancelled (\d+)$/m) ?? 0;
  const skipped = lastNumber(text, /^ℹ skipped (\d+)$/m) ?? 0;
  if (tests === null) return { ok: false, tests: 0, skipped, problem: 'no test summary in the output' };
  // A file that registers no test is reported as one test named after the file.
  const escaped = basename(file.path).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`^[✔✖] .*${escaped} \\(`, 'm').test(text) && code === 0) {
    return { ok: false, tests: 0, skipped, problem: 'no tests registered' };
  }
  return { ok: code === 0 && failed === 0 && cancelled === 0, tests, skipped, problem: null };
}

function commandFor(file: TestFile, start: string): [string, string[]] {
  if (file.kind === 'node') {
    return [process.execPath, ['--disable-warning=ExperimentalWarning', '--test', '--test-reporter=spec', file.path]];
  }
  return ['python3', ['-c', PYTHON_BOOT, start, basename(file.path, '.py')]];
}

// The environment of a test process: no colours, and not the one `node --test` gives its own children.
function testEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
  delete env.FORCE_COLOR;
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function runFile(file: TestFile, start: string, timeout: number): Promise<FileResult> {
  const began = performance.now();
  const [command, args] = commandFor(file, start);
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let timedOut = false;
    const finish = (code: number | null, signal: NodeJS.Signals | null, spawnProblem: string | null): void => {
      const output = Buffer.concat(chunks).toString('utf8');
      const problem = timedOut ? `timed out after ${timeout}s` : spawnProblem;
      const verdict = problem === null ? judge(file, output, code) : { ok: false, tests: 0, skipped: 0, problem };
      done({ file, ...verdict, seconds: (performance.now() - began) / 1000, code, signal, timedOut, output });
    };
    // Its own process group, so that a timeout kills the files a test started too.
    const child = spawn(command, args, { env: testEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-(child.pid as number), 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, timeout * 1000);
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      finish(null, null, `cannot start ${command}: ${error.message}`);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      finish(code, signal, null);
    });
  });
}

// An --only pattern as a label substring: no leading ./, and an absolute path inside the current folder made relative.
export function onlyPattern(pattern: string): string {
  const plain = pattern.replace(/^(\.\/)+/, '');
  if (!isAbsolute(plain)) return plain;
  const inside = relative(process.cwd(), plain);
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? plain : inside;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function lineFor(result: FileResult): string {
  const status = result.ok ? 'ok' : 'FAIL';
  if (result.timedOut) return `${status.padEnd(4)}  ${result.file.label}  ${result.problem}`;
  return `${status.padEnd(4)}  ${result.file.label}  ${plural(result.tests, 'test')}  ${result.seconds.toFixed(1)}s`;
}

function failureReport(result: FileResult): string {
  const how = result.signal ? `was stopped by ${result.signal}` : `exited ${String(result.code)}`;
  const why = result.problem ? `; ${result.problem}` : '';
  return `--- ${result.file.label} ${how}${why}:\n${result.output.replace(/\n*$/, '\n')}`;
}

// Runs the files, at most jobs at a time, calling report with each result as it finishes.
async function runAll(files: TestFile[], start: string, jobs: number, timeout: number, report: (result: FileResult) => void): Promise<FileResult[]> {
  // The biggest files first, so a slow one does not start last.
  const queue = [...files].sort((left, right) => right.size - left.size);
  const results: FileResult[] = [];
  const worker = async (): Promise<void> => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const result = await runFile(file, start, timeout);
      results.push(result);
      report(result);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, worker));
  return results;
}

export async function main(args: string[]): Promise<number> {
  let options: Options | 'help';
  try {
    options = parseArgs(args);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${USAGE}\nrun-tests: error: ${error.message}\n`);
    return 2;
  }
  if (options === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const began = performance.now();
  const start = resolve(options.start);
  let files: TestFile[];
  try {
    files = discover(start);
  } catch {
    process.stderr.write(`no tests found under ${options.start}\n`);
    return 1;
  }
  if (files.length === 0) {
    process.stderr.write(`no tests found under ${options.start}\n`);
    return 1;
  }
  const only = options.only.map(onlyPattern);
  if (only.length > 0) {
    files = files.filter((file) => only.some((pattern) => file.label.includes(pattern)));
    if (files.length === 0) {
      process.stderr.write(`no test files match --only ${options.only.join(' --only ')}\n`);
      return 1;
    }
  }
  const jobs = Math.min(options.jobs, files.length);
  const results = await runAll(files, start, jobs, options.timeout, (result) => {
    process.stdout.write(`${lineFor(result)}\n`);
    if (!result.ok) process.stderr.write(failureReport(result));
    else if (options.verbose) process.stdout.write(result.output.replace(/\n*$/, '\n'));
  });
  const tests = results.reduce((sum, result) => sum + result.tests, 0);
  const skipped = results.reduce((sum, result) => sum + result.skipped, 0);
  const failed = results.filter((result) => !result.ok);
  const seconds = ((performance.now() - began) / 1000).toFixed(1);
  const scope = `ran ${plural(tests, 'test')} in ${plural(results.length, 'file')}, ${seconds}s on ${plural(jobs, 'job')}`;
  if (failed.length > 0) {
    process.stdout.write(`FAILED: ${failed.length} of ${plural(results.length, 'file')} failed; ${scope}\n`);
    return 1;
  }
  process.stdout.write(`OK: ${scope}${skipped > 0 ? ` (skipped=${skipped})` : ''}\n`);
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));

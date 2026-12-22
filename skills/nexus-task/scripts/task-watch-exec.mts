// Starting a host program: always `execFile` with an argument array, never through a shell (SPEC-20261221-task-watch REQ-13).
// Every value in an argument array reaches the program as one argument, so no quote, `$(...)` or `;` in it is read by anything.

import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

interface Finished {
  /** The exit code; null when the program did not start, was killed or timed out. */
  code: number | null;
  stdout: string;
  stderr: string;
  /** `ENOENT` and the like when the program could not be started at all. */
  spawnError: string | null;
}

export type Runner = (file: string, args: string[]) => Promise<Finished>;

const MAX_BUFFER = 4 * 1024 * 1024;
/** How long one host command may take: a host that does not answer is a host that failed. */
const TIMEOUT_MS = 15000;

/** A runner that starts programs with `env` and waits for each to end. Nothing is sent to a program's standard input. */
export function runnerFor(env: NodeJS.ProcessEnv): Runner {
  return (file, args) => new Promise((done) => {
    const child = execFile(file, args, { env, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error === null) {
        done({ code: 0, stdout, stderr, spawnError: null });
        return;
      }
      const failure = error as NodeJS.ErrnoException;
      done({
        code: typeof failure.code === 'number' ? failure.code : null,
        stdout: stdout ?? '',
        stderr: stderr ?? '',
        spawnError: typeof failure.code === 'string' ? failure.code : null,
      });
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end();
  });
}

function isProgram(path: string): boolean {
  try {
    const info = statSync(path);
    return info.isFile() && (process.platform === 'win32' || (info.mode & 0o111) !== 0);
  } catch {
    return false;
  }
}

/** The path of the program `name` in the PATH of `env`, or null. On Windows the extensions of PATHEXT are tried too. */
export function findOnPath(name: string, env: NodeJS.ProcessEnv): string | null {
  const path = env.PATH ?? env.Path ?? '';
  const extensions = process.platform === 'win32' ? ['', ...(env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean)] : [''];
  for (const folder of path.split(delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = join(folder, `${name}${extension}`);
      if (isProgram(candidate)) return candidate;
    }
  }
  return null;
}

/** The last `max` characters of a program's output on one line, for a message; control characters are gone. */
export function tail(text: string, max = 160): string {
  const flat = text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `…${flat.slice(-max)}` : flat;
}

/** True when the program was started but did not end by itself: it timed out or was killed, so what it began may be done. */
const ranOut = (done: Finished): boolean => done.code === null && done.spawnError === null;

/** Why a program failed, on one line: its error output (else its output), the error that stopped it starting, or its exit code. */
export function failureOf(done: Finished): string {
  return tail(done.stderr) || tail(done.stdout) || done.spawnError || (ranOut(done) ? 'timed out or killed' : `exit ${done.code}`);
}

/**
 * Why an `open` failed. A program that was cut off, or that succeeded without saying which pane it made, may have made one: the
 * message says so plainly, because nothing then records the pane and the user has to look for it.
 */
export function openFailure(done: Finished, hostName: string): string {
  if (ranOut(done)) return `pane may be open, not recorded (${hostName} ${failureOf(done)})`;
  return failureOf(done);
}

/** The message of an `open` that succeeded but left no pane id to record. */
export const unrecorded = (what: string): string => `pane may be open, not recorded (${what})`;

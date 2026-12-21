// Starting an engine command: always `execFile` with an argument array, never a shell (SPEC REQ-10). The prompt is one
// element of that array, so no quote, `$(...)` or backtick in it is read by anything.

import { execFile } from 'node:child_process';

export interface Finished {
  /** The exit code; null when the process did not start, was killed or timed out. */
  code: number | null;
  stdout: string;
  stderr: string;
  /** `ENOENT` and the like when the command could not be started at all. */
  spawnError: string | null;
  timedOut: boolean;
}

export interface Running {
  done: Promise<Finished>;
  kill(): void;
}

const MAX_BUFFER = 16 * 1024 * 1024;

export function start(command: string, args: string[], options: { cwd?: string; env: NodeJS.ProcessEnv; timeoutMs?: number }): Running {
  let finish: (value: Finished) => void = () => {};
  let killedByUs = false;
  const done = new Promise<Finished>((resolve) => {
    finish = resolve;
  });
  const child = execFile(
    command,
    args,
    { cwd: options.cwd, env: options.env, timeout: options.timeoutMs, maxBuffer: MAX_BUFFER, windowsHide: true, encoding: 'utf8' },
    (error, stdout, stderr) => {
      if (error === null) {
        finish({ code: 0, stdout, stderr, spawnError: null, timedOut: false });
        return;
      }
      const failure = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string | null };
      const exited = typeof failure.code === 'number';
      finish({
        code: exited ? (failure.code as unknown as number) : null,
        stdout: stdout ?? '',
        stderr: stderr ?? '',
        spawnError: typeof failure.code === 'string' ? failure.code : null,
        timedOut: failure.killed === true && !killedByUs,
      });
    },
  );
  // An engine that waits for input on a pipe that never closes would hang: nothing is ever sent to it.
  child.stdin?.on('error', () => {});
  child.stdin?.end();
  return {
    done,
    kill: () => {
      killedByUs = true;
      child.kill();
    },
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The last `max` characters of an engine's output, on one line, for an error message (never a key: none is passed to a local engine). */
export function tail(text: string, max = 300): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `…${flat.slice(-max)}` : flat;
}

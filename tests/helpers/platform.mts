// What the tests need to know about the operating system, in one place (SPEC-20261221-windows-support).
//
// A test is skipped on Windows only through `windowsSkip`, and only for the two kinds REQ-3 allows: a test of a development
// tool of `scripts/`, and a POSIX feature the user-facing scripts do not use on Windows (a symbolic link the test makes, a
// file mode, a signal). tests/windows.test.mts reads every call and fails on one with no reason or one of another kind.
// Everything else that differs (a path separator, a folder for temporary files, the home folder) is adapted here or in the
// test, and the test still runs.

import { sep } from 'node:path';

export const ON_WINDOWS = process.platform === 'win32';

export type WindowsSkipKind = 'dev-tool' | 'posix-feature';

/**
 * The `skip` option of a test: a reason on Windows, `false` elsewhere. `dev-tool` is a test of a development tool of
 * `scripts/` (or `evals/`), which runs on macOS and Linux only; `posix-feature` is a test of something that only POSIX has.
 */
export function windowsSkip(kind: WindowsSkipKind, reason: string, platform: string = process.platform): string | false {
  return platform === 'win32' ? `${kind}: ${reason}` : false;
}

/** A path with `/` in place of `\` on Windows, for a comparison with text written with `/` or for a shell command line. */
export function portable(text: string): string {
  return ON_WINDOWS ? text.replaceAll('\\', '/') : text;
}

/** `text` without the folder `dir` and its separator, wherever a script printed a path inside it. */
export function withoutFolder(text: string, dir: string): string {
  return text.split(`${dir}${sep}`).join('');
}

/** The environment variables that name the folder of temporary files: `TMPDIR` on POSIX, `TEMP` and `TMP` on Windows. */
export function tmpEnv(dir: string): { TMPDIR: string; TEMP: string; TMP: string } {
  return { TMPDIR: dir, TEMP: dir, TMP: dir };
}

/**
 * Sets the folder of temporary files for the rest of a test, in this process (`os.tmpdir()` reads the variables at each
 * call), and puts the old values back when the test ends.
 */
export function setTmpFolder(t: { after: (hook: () => void) => void }, dir: string): void {
  const names = ['TMPDIR', 'TEMP', 'TMP'] as const;
  const before = names.map((name) => process.env[name]);
  Object.assign(process.env, tmpEnv(dir));
  t.after(() => {
    names.forEach((name, index) => {
      const old = before[index];
      if (old === undefined) delete process.env[name];
      else process.env[name] = old;
    });
  });
}

/** The null device as git reads it from `GIT_CONFIG_GLOBAL`: git for Windows maps `/dev/null`, but not `\\.\nul`. */
export const GIT_NULL = '/dev/null';

/** The home folder variables a child process reads: `HOME` on POSIX, `USERPROFILE` on Windows (`os.homedir()`). */
export function homeEnv(home: string): { HOME: string; USERPROFILE: string } {
  return { HOME: home, USERPROFILE: home };
}

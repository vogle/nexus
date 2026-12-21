// Helpers shared by the tests of the core skill's scripts (prose-check, guard, state).

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { homeEnv } from './platform.mts';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

export function read(path: string): string {
  return readFileSync(path, 'utf8');
}

// The text under a `## <heading>` line, up to the next `## ` line.
export function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) throw new Error(`no "## ${heading}" heading`);
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => line.startsWith('## '));
  return (next === -1 ? rest : rest.slice(0, next)).join('\n');
}

// A fresh temporary folder; the caller removes it with cleanup().
export function tempFolder(prefix: string): { path: string; cleanup: () => void } {
  const path = mkdtempSync(join(tmpdir(), prefix));
  return { path, cleanup: () => rmSync(path, { recursive: true, force: true }) };
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
}

// Runs a script with this Node, the way the CLI is used: `node <script> <args>`.
export function runNode(
  script: string,
  args: string[],
  options: { input?: string; cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {},
): Run {
  const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', script, ...args], {
    input: options.input ?? '',
    cwd: options.cwd,
    env: options.env,
    encoding: 'utf8',
    timeout: options.timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// The core skill's prose check and its patterns file.
export const PROSE_SCRIPT = join(REPO, 'skills/nexus/scripts/prose-check.mts');
export const PATTERNS = join(REPO, 'skills/nexus/references/writing/patterns.json');

export interface RawPattern {
  id: string;
  class: string;
  regex: string;
  example: string;
  flags?: string;
  threshold?: number;
}

export function langPatterns(lang: 'ko' | 'ja' | 'en'): RawPattern[] {
  return (JSON.parse(read(PATTERNS)) as Record<'ko' | 'ja' | 'en', RawPattern[]>)[lang];
}

// ---------------------------------------------------------------------------------------------------------------
// The session state script (state.mjs) and the status line (statusline.sh), run in a throw-away project.

export const STATE = join(REPO, 'skills/nexus/scripts/state.mjs');
export const STATUSLINE = join(REPO, 'skills/nexus/scripts/statusline.sh');
export const SESSION = '11111111-2222-3333-4444-555555555555';
// What CLAUDE_CODE_SESSION_ID holds in the tests that need it.
export const LIVE_SESSION = '99999999-8888-7777-6666-555555555555';

export class StateEnv {
  readonly temp = tempFolder('nexus-state-');
  readonly home: string;
  readonly root: string;
  env: NodeJS.ProcessEnv;

  constructor() {
    this.home = join(this.temp.path, 'home');
    this.root = join(this.temp.path, 'project');
    mkdirSync(this.home);
    mkdirSync(this.root);
    const env: NodeJS.ProcessEnv = { ...process.env, ...homeEnv(this.home), CLAUDE_PROJECT_DIR: '/somewhere/else' };
    delete env.CLAUDE_CONFIG_DIR;
    // The test run inherits the live session id from Claude Code; the tests that need it set it themselves.
    delete env.CLAUDE_CODE_SESSION_ID;
    this.env = env;
    this.git('init', '-q', '-b', 'main');
  }

  cleanup(): void {
    this.temp.cleanup();
  }

  // A path inside the temporary folder (outside the project and the home folder).
  inTemp(...parts: string[]): string {
    return join(this.temp.path, ...parts);
  }

  withEnv(values: Record<string, string | undefined>): void {
    const next = { ...this.env, ...values };
    for (const [key, value] of Object.entries(values)) if (value === undefined) delete next[key];
    this.env = next;
  }

  git(...args: string[]): void {
    const result = spawnSync('git', ['-C', this.root, ...args], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }

  runState(args: string[], project?: string): Run {
    return runNode(STATE, [...args, '--project', project ?? this.root], { cwd: this.root, env: this.env });
  }

  setState(...args: string[]): Run {
    return this.runState(['set', '--session', SESSION, ...args]);
  }

  stateFile(suffix = 'json', session = SESSION): string {
    return join(this.root, '.nexus', '.local', 'state', `${session}.${suffix}`);
  }

  readState(): Record<string, any> {
    return JSON.parse(read(this.stateFile())) as Record<string, any>;
  }

  // The environment with NO_COLOR set (plain text) or removed (colored).
  colorEnv(color: boolean): NodeJS.ProcessEnv {
    const env = { ...this.env };
    delete env.NO_COLOR;
    return color ? env : { ...env, NO_COLOR: '1' };
  }

  statusline(session = SESSION, icons?: string, color = false): string {
    const payload = JSON.stringify({ session_id: session, model: { display_name: 'Opus' } }, null, 2);
    const env = this.colorEnv(color);
    if (icons) env.nexus_icons = icons;
    const result = spawnSync('sh', [STATUSLINE, this.root], { input: payload, env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`statusline.sh exited ${result.status}: ${result.stderr}`);
    return result.stdout;
  }
}

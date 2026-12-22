// Shared by tests/task-watch.test.mts: one test's own folders (a project with a task folder, a transcripts folder, the fake host
// programs alone on PATH) and the helpers that write records and transcripts into them.
// The fake `tmux` and `rex` are in ./bin; nothing here starts a real terminal tool or reads a real transcript.

import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { fieldsOf, recordName, recordText } from '../../helpers/task.mts';
import { repoPath } from '../../helpers/packs.mts';
import { homeEnv } from '../../helpers/platform.mts';
import { runProgram, type Run } from '../../helpers/scripts.mts';

export const SCRIPT = repoPath('skills', 'nexus-task', 'scripts', 'task-watch.mts');
export const SCRIPTS = repoPath('skills', 'nexus-task', 'scripts');
export const FIXTURES = repoPath('tests', 'fixtures', 'task-watch');
export const FAKE_BIN = join(FIXTURES, 'bin');
export const AGENTS_FIXTURE = join(FIXTURES, 'agents.json');
export const TRANSCRIPTS = join(FIXTURES, 'transcripts');

/** The project folder the agents fixture names in its `cwd` values (the sessions' worktrees are below it). */
export const PROJECT_OF_AGENTS = '/work/shop';

/** Task number, id and session id of each session in the agents fixture. */
export const SESSIONS: Record<number, { id: string; sessionId: string }> = {
  8: { id: 'ab8cd8ef1', sessionId: 'ab8cd8ef-1111-4222-8333-444455556666' },
  9: { id: 'ab9cd9ef2', sessionId: 'ab9cd9ef-1111-4222-8333-444455556666' },
  11: { id: 'abbcdbef4', sessionId: 'abbcdbef-1111-4222-8333-444455556666' },
  13: { id: 'abccdcef5', sessionId: 'abccdcef-1111-4222-8333-444455556666' },
};

let root: string | null = null;
let counter = 0;

/** The folder every World lives in, made on first use. It is the real path (macOS keeps /tmp under /private). */
export function rootDir(): string {
  root ??= realpathSync(mkdtempSync(join(tmpdir(), 'task-watch-')));
  return root;
}

/** Removes the folder of every World; the test file calls it once at the end. */
export function removeWorlds(): void {
  if (root !== null) rmSync(root, { recursive: true, force: true });
  root = null;
}

/** The folder name Claude Code gives a working folder under `projects/`: every character that is not a letter or digit is `-`. */
export const slugOf = (cwd: string): string => cwd.replace(/[^A-Za-z0-9]/g, '-');

/** Every file below `dir` with its bytes, keyed by the path relative to `dir`: a run that changes nothing leaves it equal. */
export function snapshotOf(dir: string): Map<string, string> {
  const found = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const full = join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else found.set(relative(dir, full), readFileSync(full).toString('base64'));
    }
  };
  walk(dir);
  return found;
}

export type RecordOptions = { state?: string; session?: string | null };

/** One test's own folders: a project, its task folder, the transcripts folder, a home folder, and the fake hosts on an own PATH. */
export class World {
  readonly dir: string;
  readonly project: string;
  readonly taskDir: string;
  readonly projects: string;
  readonly bin: string;
  readonly home: string;
  readonly log: string;
  readonly agents: string;
  extraEnv: Record<string, string> = {};

  constructor() {
    counter += 1;
    this.dir = join(rootDir(), String(counter));
    this.project = join(this.dir, 'project');
    this.taskDir = join(this.project, '.nexus', '.local', 'task');
    this.projects = join(this.dir, 'projects');
    this.bin = join(this.dir, 'bin');
    this.home = join(this.dir, 'home');
    this.log = join(this.dir, 'host.log');
    this.agents = join(this.dir, 'agents.json');
    for (const folder of [this.taskDir, this.projects, this.bin, this.home]) mkdirSync(folder, { recursive: true });
    cpSync(AGENTS_FIXTURE, this.agents);
  }

  /** Puts the fake host programs on PATH, with node beside them (the fakes start with `#!/usr/bin/env node`). */
  install(...names: string[]): void {
    const node = join(this.bin, 'node');
    if (!existsSync(node)) symlinkSync(process.execPath, node);
    for (const name of names) {
      const target = join(this.bin, name);
      cpSync(join(FAKE_BIN, name), target);
      chmodSync(target, 0o755);
    }
  }

  /** A task record the state script accepts: `state`, and for a started state the worktree, branch and session of the agents fixture. */
  addRecord(number: number, options: RecordOptions = {}): string {
    const state = options.state ?? 'running';
    const session = options.session === undefined ? SESSIONS[number]?.id ?? `none${number}` : options.session;
    const over: Record<string, string | null> = { state };
    if (state === 'running' || state === 'needs-input') {
      over.worktree = `.claude/worktrees/task-${number}`;
      over.branch = `worktree-task-${number}`;
      over.session = session;
    }
    const path = join(this.taskDir, recordName(number));
    writeFileSync(path, recordText(fieldsOf(number, over)));
    return path;
  }

  /** Copies the fixture transcript of a task to where Claude Code keeps it: `projects/<slug of the cwd>/<session id>.jsonl`. */
  addTranscript(number: number, from = number): string {
    const session = SESSIONS[number]!;
    const folder = join(this.projects, slugOf(`${PROJECT_OF_AGENTS}/.claude/worktrees/task-${number}`));
    mkdirSync(folder, { recursive: true });
    const path = join(folder, `${session.sessionId}.jsonl`);
    cpSync(join(TRANSCRIPTS, `task-${from}.jsonl`), path);
    return path;
  }

  /** Writes a transcript of your own lines (text, one line each) where Claude Code keeps the one of `number`. */
  writeTranscript(number: number, transcriptLines: string[]): string {
    const session = SESSIONS[number]!;
    const folder = join(this.projects, slugOf(`${PROJECT_OF_AGENTS}/.claude/worktrees/task-${number}`));
    mkdirSync(folder, { recursive: true });
    const path = join(folder, `${session.sessionId}.jsonl`);
    writeFileSync(path, `${transcriptLines.join('\n')}\n`);
    return path;
  }

  /** The environment of the script: PATH is the fake hosts alone, a home folder of its own, the transcripts folder, no tmux variables. */
  env(more: Record<string, string> = {}): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const name of ['NODE_TEST_CONTEXT', 'TMUX', 'TMUX_PANE', 'NEXUS_TASK_WATCH_PROJECTS', 'CLAUDE_CONFIG_DIR', 'REX_BLOCK', 'REX_SESSION']) delete env[name];
    return {
      ...env,
      PATH: this.bin,
      NEXUS_TASK_WATCH_PROJECTS: this.projects,
      NEXUS_TASK_WATCH_POLL_MS: '50',
      FAKE_HOST_LOG: this.log,
      ...homeEnv(this.home),
      ...this.extraEnv,
      ...more,
    };
  }

  /** Runs the script in the project folder. */
  run(args: string[], more: Record<string, string> = {}): Promise<Run> {
    return runProgram(process.execPath, [SCRIPT, ...args], { cwd: this.project, env: this.env(more) });
  }

  /** `stream --once` on the task folder and the agents file, with `extra` arguments (task numbers, options). */
  streamOnce(extra: string[] = [], more: Record<string, string> = {}): Promise<Run> {
    return this.run(['stream', this.taskDir, '--agents', this.agents, '--project', this.project, '--once', ...extra], more);
  }

  /** `open` with the fake host `host` forced, the command `claude` and `extra` arguments. */
  open(host: string, extra: string[] = [], more: Record<string, string> = {}): Promise<Run> {
    return this.run(['open', this.taskDir, '--agents', this.agents, '--project', this.project, '--host', host, '--command', 'claude', ...extra], more);
  }

  /** `open --summary` with the fake host `host` forced and `extra` arguments (task numbers, options). */
  openSummary(host: string, extra: string[] = [], more: Record<string, string> = {}): Promise<Run> {
    return this.run(['open', this.taskDir, '--agents', this.agents, '--project', this.project, '--host', host, '--summary', ...extra], more);
  }

  close(extra: string[] = [], more: Record<string, string> = {}): Promise<Run> {
    return this.run(['close', this.taskDir, ...extra], more);
  }

  /** What the fakes recorded: one object per call. */
  calls(kind?: string): { tool: string; kind: string; args: string[]; autostart?: boolean; socket?: string }[] {
    const all = existsSync(this.log) ? readFileSync(this.log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { tool: string; kind: string; args: string[]; autostart?: boolean; socket?: string }) : [];
    return kind === undefined ? all : all.filter((call) => call.kind === kind);
  }

  /** `watch.json` of the task folder, parsed; null when there is none. */
  watch(): { version: number; panes: { host: string; kind?: string; task?: number; session?: string; pane: string; scope?: string; opened: string }[] } | null {
    const path = join(this.taskDir, 'watch.json');
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  }

  /** Writes a `watch.json` with these panes (for a close test that starts from a recorded state). */
  writeWatch(panes: object[]): void {
    writeFileSync(join(this.taskDir, 'watch.json'), `${JSON.stringify({ version: 1, panes }, null, 2)}\n`);
  }
}

/** The lines of a text that are not empty. */
export const lines = (text: string): string[] => text.split('\n').filter((line) => line !== '');
/** Any control character but the line end. */
export const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;
/** The environment of a run inside tmux: a server (pid 4242) and the pane this session runs in. */
export const TMUX_ENV = { TMUX: '/tmp/tmux-501/default,4242,0', TMUX_PANE: '%7' };
export const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
/** The arguments after the `--` of a recorded call: the command the host runs. */
export const commandOf = (args: string[]): string[] => args.slice(args.indexOf('--') + 1);

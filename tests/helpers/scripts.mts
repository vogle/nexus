// Helpers for the tests of the repository scripts (render-agents, check-names, check-private-names, run-tests).
//
// A Sandbox is a temporary copy of skills/, packs.json, scripts/ and agents/ (when present). A test changes the copy
// and runs the script there, so the real tree is never touched.

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const AGENTS = 'skills/nexus-dev/references/agents';

export interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

// Runs a program to its end and collects its output; input, when given, is written to its stdin.
export function runProgram(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string } = {},
): Promise<Run> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', fail);
    child.on('close', (status) =>
      done({ status, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }),
    );
    child.stdin.on('error', () => {});
    child.stdin.end(options.input ?? '');
  });
}

export function skillText(name: string): string {
  return `---\nname: ${name}\ndescription: test\n---\n\n# ${name}\n`;
}

type Pack = Record<string, unknown> & { skills: Record<string, unknown> };

export class Sandbox {
  readonly dir: string;
  readonly env: NodeJS.ProcessEnv;

  constructor() {
    this.dir = mkdtempSync(join(tmpdir(), 'nexus-scripts-'));
    cpSync(join(REPO, 'skills'), join(this.dir, 'skills'), { recursive: true });
    cpSync(join(REPO, 'packs.json'), join(this.dir, 'packs.json'));
    cpSync(join(REPO, 'scripts'), join(this.dir, 'scripts'), { recursive: true });
    if (existsSync(join(REPO, 'agents'))) cpSync(join(REPO, 'agents'), join(this.dir, 'agents'), { recursive: true });
    this.env = { ...process.env, CODEX_HOME: join(this.dir, 'no-codex') };
    delete this.env.NODE_TEST_CONTEXT;
  }

  path(rel: string): string {
    return join(this.dir, rel);
  }

  // `node scripts/<name>.mts <args>` in the sandbox.
  run(name: string, args: string[] = [], options: { input?: string } = {}): Promise<Run> {
    return runProgram(process.execPath, [this.path(`scripts/${name}.mts`), ...args], {
      cwd: this.dir,
      env: this.env,
      input: options.input,
    });
  }

  // `scripts/<name> <args>`: the extensionless command, the way AGENTS.md and the git hooks call it.
  runCommand(name: string, args: string[] = [], options: { input?: string; command?: string } = {}): Promise<Run> {
    return runProgram(options.command ?? this.path(`scripts/${name}`), args, {
      cwd: this.dir,
      env: this.env,
      input: options.input,
    });
  }

  write(rel: string, text: string): string {
    const path = this.path(rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf8');
    return path;
  }

  read(rel: string): string {
    return readFileSync(this.path(rel), 'utf8');
  }

  exists(rel: string): boolean {
    return existsSync(this.path(rel));
  }

  remove(rel: string): void {
    rmSync(this.path(rel), { recursive: true, force: true });
  }

  json(rel: string): { packs: Record<string, Pack> } & Record<string, unknown> {
    return JSON.parse(this.read(rel)) as { packs: Record<string, Pack> };
  }

  // Rewrites one pack of the sandbox packs.json as change(old pack) returns it.
  editPack(pack: string, change: (old: Pack) => Record<string, unknown>): void {
    const data = this.json('packs.json');
    this.write('packs.json', JSON.stringify({ ...data, packs: { ...data.packs, [pack]: change(data.packs[pack] as Pack) } }));
  }

  // A copy of the dev skill, agent sources included, at skills/<folder>.
  copyDevSkill(folder: string): void {
    cpSync(this.path('skills/nexus-dev'), this.path(`skills/${folder}`), { recursive: true });
  }

  git(...args: string[]): Promise<Run> {
    return runProgram('git', args, { cwd: this.dir, env: this.env });
  }

  cleanup(): void {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

// Runs a test body in a sandbox of its own and removes the sandbox afterwards.
export async function sandboxed(body: (sandbox: Sandbox) => Promise<void> | void): Promise<void> {
  const sandbox = new Sandbox();
  try {
    await body(sandbox);
  } finally {
    sandbox.cleanup();
  }
}

// Runs a test body in an empty temporary folder (no copy of the repository) and removes it afterwards.
export async function inTempFolder(body: (folder: string) => Promise<void> | void): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'nexus-run-tests-'));
  try {
    await body(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

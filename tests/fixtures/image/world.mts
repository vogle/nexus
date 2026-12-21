// Shared by tests/image-run.test.mts: one test's own folders (a project, the fake engines alone on PATH, a Codex home, an agy
// brain folder, a home folder), a fake API server that records every request, and a project with a personal file.
// The fake `codex` and `agy` are in ./bin; nothing here calls a real engine.

import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { PERSONAL_FILE } from '../../../skills/nexus-image/scripts/image-personal.mts';
import { GIT_NULL, homeEnv } from '../../helpers/platform.mts';

import { repoPath } from '../../helpers/packs.mts';
import { runProgram, type Run } from '../../helpers/scripts.mts';

export const SCRIPT = repoPath('skills', 'nexus-image', 'scripts', 'image-run.mts');
export const SCRIPTS = repoPath('skills', 'nexus-image', 'scripts');
export const FAKE_BIN = repoPath('tests', 'fixtures', 'image', 'bin');
/** The real git, found on the PATH of the test run: the script asks it whether a file is ignored. */
export const REAL_GIT = (process.env.PATH ?? '').split(delimiter).map((dir) => join(dir, process.platform === 'win32' ? 'git.exe' : 'git')).find((path) => existsSync(path)) ?? 'git';

let root: string | null = null;
let counter = 0;

/** The folder every World lives in, made on first use. It is the real path: a script run in a folder sees the folder under its real name (/private/var on macOS). */
export function rootDir(): string {
  root ??= realpathSync(mkdtempSync(join(tmpdir(), 'image-run-')));
  return root;
}

/** Removes the folder of every World; the test file calls it once at the end. */
export function removeWorlds(): void {
  if (root !== null) rmSync(root, { recursive: true, force: true });
  root = null;
}

/** One test's own folders: a project, the fakes alone on PATH, a Codex home, an agy brain folder and a home folder. */
export class World {
  readonly dir: string;
  readonly project: string;
  readonly bin: string;
  readonly codexHome: string;
  readonly brain: string;
  readonly home: string;
  readonly log: string;
  extraEnv: Record<string, string> = {};
  gitDir: string | null = null;

  constructor() {
    counter += 1;
    this.dir = join(rootDir(), String(counter));
    this.project = join(this.dir, 'project');
    this.bin = join(this.dir, 'bin');
    this.codexHome = join(this.dir, 'codex-home');
    this.brain = join(this.dir, 'brain');
    this.home = join(this.dir, 'home');
    this.log = join(this.dir, 'engine.log');
    for (const folder of [this.project, this.bin, this.codexHome, this.brain, this.home]) mkdirSync(folder, { recursive: true });
    // The fakes start with `#!/usr/bin/env node`, so node is the one program of PATH besides them. It is a link to the node of this run,
    // and the folder node lives in is not on PATH: a codex or agy installed next to it (a global npm install) must stay out of sight.
    symlinkSync(process.execPath, join(this.bin, 'node'));
  }

  /** Puts the fake `codex` and/or `agy` on PATH. */
  install(...names: string[]): void {
    for (const name of names) {
      const target = join(this.bin, name);
      cpSync(join(FAKE_BIN, name), target);
      chmodSync(target, 0o755);
    }
  }

  /** Puts `git` on PATH as a small wrapper around the real one, so that no real codex or agy next to it is found too. */
  installGit(): void {
    // Windows cannot run a shell-script wrapper without a shell: put the folder of git.exe on PATH instead (Git for Windows keeps
    // only git there, in its cmd folder).
    if (process.platform === 'win32') {
      this.gitDir = dirname(REAL_GIT);
      return;
    }
    const target = join(this.bin, 'git');
    writeFileSync(target, `#!/bin/sh\nexec "${REAL_GIT}" "$@"\n`);
    chmodSync(target, 0o755);
  }

  prompt(text: string, name = 'prompt.txt'): string {
    const path = join(this.dir, name);
    writeFileSync(path, text);
    return path;
  }

  /** The environment of the script: PATH is the folder of the fakes alone (node, git and the fakes), no keys, a home folder of its own. */
  env(more: Record<string, string> = {}): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const name of ['NODE_TEST_CONTEXT', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'CODEX_HOME']) delete env[name];
    return {
      ...env,
      PATH: this.gitDir === null ? this.bin : `${this.bin}${delimiter}${this.gitDir}`,
      CODEX_HOME: this.codexHome,
      NEXUS_IMAGE_AGY_BRAIN: this.brain,
      NEXUS_IMAGE_POLL_MS: '100',
      FAKE_ENGINE_LOG: this.log,
      GIT_CONFIG_GLOBAL: GIT_NULL,
      GIT_CONFIG_NOSYSTEM: '1',
      ...homeEnv(this.home),
      ...this.extraEnv,
      ...more,
    };
  }

  /** Runs the script in the project folder. */
  run(args: string[], more: Record<string, string> = {}): Promise<Run> {
    return runProgram(process.execPath, [SCRIPT, ...args], { cwd: this.project, env: this.env(more) });
  }

  /** The usual call: an engine, a prompt text, the output folder `assets/generated` and a name. */
  make(engine: string, text: string, extra: string[] = [], more: Record<string, string> = {}, name = 'icon'): Promise<Run> {
    return this.run(['--engine', engine, '--prompt-file', this.prompt(text), '--out', 'assets/generated', '--name', name, ...extra], more);
  }

  out(...parts: string[]): string {
    return join(this.project, 'assets', 'generated', ...parts);
  }

  /** The files of the output folder, sorted; empty when the folder does not exist. */
  outFiles(): string[] {
    return existsSync(this.out()) ? readdirSync(this.out()).sort() : [];
  }

  /** What the fakes recorded: one object per call. */
  calls(): { tool: string; args: string[]; cwd: string }[] {
    return existsSync(this.log) ? readFileSync(this.log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  }
}

export const sidecar = (path: string): Record<string, unknown> => JSON.parse(readFileSync(`${path}.json`, 'utf8')) as Record<string, unknown>;

export interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

export const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const JPG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF api image')]);

export class FakeApi {
  readonly seen: Seen[] = [];
  /** What the next requests get: a status and a body, or a delay before the answer. */
  reply: { status: number; body: unknown; delayMs?: number; location?: string } = { status: 200, body: {} };
  private server: Server | null = null;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        this.seen.push({ method: request.method ?? '', url: request.url ?? '', headers: request.headers, body: Buffer.concat(chunks).toString('utf8') });
        const answer = (): void => {
          const headers: Record<string, string> = { 'content-type': 'application/json' };
          if (this.reply.location !== undefined) headers.location = this.reply.location;
          response.writeHead(this.reply.status, headers);
          response.end(JSON.stringify(this.reply.body));
        };
        if (this.reply.delayMs === undefined) answer();
        else setTimeout(answer, this.reply.delayMs).unref();
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    const address = this.server.address();
    assert.ok(address !== null && typeof address === 'object');
    return `http://127.0.0.1:${address.port}`;
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (server === null) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export const openAiAnswer = (bytes: Buffer): unknown => ({ data: [{ b64_json: bytes.toString('base64') }] });
export const geminiAnswer = (bytes: Buffer, mimeType: string): unknown => ({ candidates: [{ content: { parts: [{ text: 'here you go' }, { inlineData: { mimeType, data: bytes.toString('base64') } }] } }] });

/** Runs `body` with a fake API and the environment that points both API engines at it. */
export async function withApi(body: (api: FakeApi, env: Record<string, string>) => Promise<void>): Promise<void> {
  const api = new FakeApi();
  const url = await api.start();
  try {
    await body(api, { NEXUS_IMAGE_OPENAI_BASE_URL: url, NEXUS_IMAGE_GEMINI_BASE_URL: url });
  } finally {
    await api.stop();
  }
}

export const ACK = 'schema_version: 1\nagy:\n  terms_acknowledged: true\n';

/** A project that is a git repository ignoring `.nexus/.local/`, with a personal file holding `text` (null: no file). */
export async function projectWith(world: World, personal: string | null, options: { ignore?: boolean; git?: boolean } = {}): Promise<void> {
  world.installGit();
  if (options.git !== false) assert.equal((await runProgram(REAL_GIT, ['init', '-q'], { cwd: world.project, env: world.env() })).status, 0);
  if (options.ignore !== false) writeFileSync(join(world.project, '.gitignore'), '.nexus/.local/\n');
  if (personal !== null) {
    mkdirSync(join(world.project, '.nexus', '.local'), { recursive: true });
    writeFileSync(join(world.project, PERSONAL_FILE), personal);
  }
}

// Shared types of the image script: the engines, the options of one run, what an engine hands back and the one error
// class, which carries the exit code and the lines printed on stderr.

export const ENGINES = ['codex', 'openai-api', 'gemini-api', 'agy'] as const;
export type Engine = (typeof ENGINES)[number];

/** The engines that call a paid API with a key from the environment: they need `--confirmed` first. */
export const API_ENGINES: readonly Engine[] = ['openai-api', 'gemini-api'];

/** What one run was asked to do. */
export interface Job {
  engine: Engine;
  /** The user's prompt, byte for byte as the prompt file holds it. */
  prompt: string;
  /** The project folder, absolute. */
  project: string;
  /** The output folder, absolute, inside the project and checked. */
  outDir: string;
  name: string;
  confirmed: boolean;
  count: number;
  timeoutMs: number;
  pollMs: number;
  /** `--model` and `--size` of an API engine; null means the engine's default. */
  model: string | null;
  size: string | null;
  env: NodeJS.ProcessEnv;
}

/** What an engine hands back: a file it saved somewhere (copied), or the image bytes it received (written). */
export type Produced =
  | { kind: 'file'; path: string; model: string }
  | { kind: 'bytes'; bytes: Buffer; ext: string; source: string; model: string };

/** A refusal or a failure: the exit code (1 a run failed, 2 the call was refused) and the lines for stderr. */
export class Failure extends Error {
  readonly exitCode: number;
  readonly lines: string[];

  constructor(exitCode: number, ...lines: string[]) {
    super(lines[0] ?? 'failure');
    this.exitCode = exitCode;
    this.lines = lines;
  }
}

#!/usr/bin/env node
// Nexus image: makes one image with an outside engine and brings it into the project.
//
//   image-run.mts --engine <codex|openai-api|gemini-api|agy> --prompt-file <path> --out <dir> --name <base>
//                 [--confirmed] [--count <n>] [--timeout <seconds>] [--project <dir>] [--model <id>] [--size <WxH>]
//
// The prompt is read from a file and handed to the engine as one argument of an `execFile` call (or in a request body),
// never through a shell. The image is saved as `<out>/<name>.<ext>` (the format the engine made: no conversion), or as
// `<name>-v2.<ext>`, `-v3`, ... when the name is taken, and `<file>.json` next to it records the prompt, the engine, the model
// the engine reported (or `unknown`), the source and the time. An existing file is never changed.
//
// Output: on success stdout has `saved: <path>`, `sidecar: <path>`, `engine: <engine>`, `model: <model>`. On a failure stdout
// is empty and the first line of stderr says what happened (exit 1 a run failed, exit 2 the call was refused):
//   engine-unavailable: <engine>           the command is not found, or the user is not signed in           exit 1
//   confirm-needed: <engine>, <n> image(s)  an API engine without --confirmed; nothing was sent             exit 2
//   key-missing: <VARIABLE>                 the API key is not in the environment; nothing was sent          exit 1
//   agy-not-acknowledged                    .nexus/.local/image.yaml does not hold agy.terms_acknowledged   exit 1
//   timeout: <engine>  (then `watched: <folder>`)  no image appeared in time                                exit 1
//   engine-failed, no-image, bad-response, sidecar-failed, out-full  other failures                         exit 1
//   usage, name-bad, out-bad, prompt-bad, unknown engine  the call itself is wrong                          exit 2
//
// The places the engines use are in image-locations.mts; the engines are image-codex.mts, image-agy.mts and image-api.mts.

import { readFileSync, realpathSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { checkApiOptions, gate, isApiEngine, runApi } from './image-api.mts';
import { runAgy } from './image-agy.mts';
import { runCodex } from './image-codex.mts';
import { checkName, checkOutDir, copyExclusive, saveImage, sniffImage, writeExclusive, type Saved } from './image-files.mts';
import { requireAgyAcknowledged } from './image-personal.mts';
import { DEFAULT_POLL_MS, DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S } from './image-locations.mts';
import { ENGINES, Failure, type Engine, type Job, type Produced } from './image-types.mts';

const USAGE = 'usage: image-run.mts --engine <codex|openai-api|gemini-api|agy> --prompt-file <path> --out <dir> --name <base> [--confirmed] [--count <n>] [--timeout <seconds>] [--project <dir>] [--model <id>] [--size <WxH>]';
const MAX_PROMPT = 20_000;

export interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

function readPrompt(path: string): string {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Failure(2, `prompt-bad: the prompt file ${JSON.stringify(path.slice(0, 200))} cannot be read`);
  }
  if (text.trim() === '') throw new Failure(2, 'prompt-bad: the prompt file is empty');
  if (text.length > MAX_PROMPT) throw new Failure(2, `prompt-bad: the prompt is longer than ${MAX_PROMPT} characters`);
  return text;
}

function number(label: string, value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max) throw new Failure(2, `usage: ${label} must be a whole number from ${min} to ${max}`);
  return n;
}

/** Reads the command line and the environment into a checked job. */
export function parseJob(argv: string[], env: NodeJS.ProcessEnv, cwd: string): Job {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        engine: { type: 'string' }, 'prompt-file': { type: 'string' }, out: { type: 'string' }, name: { type: 'string' },
        confirmed: { type: 'boolean' }, count: { type: 'string' }, timeout: { type: 'string' }, project: { type: 'string' },
        model: { type: 'string' }, size: { type: 'string' },
      },
    }).values;
  } catch (error) {
    throw new Failure(2, `usage: ${(error as Error).message}`, USAGE);
  }
  const { engine, 'prompt-file': promptFile, out, name } = parsed;
  if (engine === undefined || promptFile === undefined || out === undefined || name === undefined) throw new Failure(2, USAGE);
  if (!(ENGINES as readonly string[]).includes(engine)) throw new Failure(2, `unknown engine: ${engine.slice(0, 40)} (one of ${ENGINES.join(', ')})`);
  const project = resolve(cwd, parsed.project ?? '.');
  checkApiOptions(parsed.model ?? null, parsed.size ?? null);
  return {
    engine: engine as Engine,
    prompt: readPrompt(promptFile),
    project,
    outDir: checkOutDir(project, out),
    name: checkName(name),
    confirmed: parsed.confirmed === true,
    count: number('--count', parsed.count, 1, 1, 100),
    timeoutMs: number('--timeout', parsed.timeout, DEFAULT_TIMEOUT_S, 1, MAX_TIMEOUT_S) * 1000,
    pollMs: number('NEXUS_IMAGE_POLL_MS', env.NEXUS_IMAGE_POLL_MS, DEFAULT_POLL_MS, 10, 10_000),
    model: parsed.model ?? null,
    size: parsed.size ?? null,
    env,
  };
}

async function produce(job: Job): Promise<Produced> {
  if (isApiEngine(job.engine)) {
    const apiJob = job as Job & { engine: 'openai-api' | 'gemini-api' };
    return runApi(apiJob, gate(apiJob));
  }
  if (job.engine === 'agy') {
    await requireAgyAcknowledged(job.project, job.env);
    return runAgy(job);
  }
  return runCodex(job);
}

function save(job: Job, made: Produced): Saved {
  const info = { prompt: job.prompt, engine: job.engine, model: made.model };
  if (made.kind === 'bytes') return saveImage(job.project, job.outDir, job.name, made.ext, writeExclusive(made.bytes), { ...info, source: made.source }, made.bytes.length);
  const bytes = readFileSync(made.path);
  // The format the engine made, read from the bytes; the file name's own extension only when the bytes are not a known image.
  const ext = sniffImage(bytes)?.ext ?? extname(made.path).slice(1).toLowerCase().replace('jpeg', 'jpg');
  return saveImage(job.project, job.outDir, job.name, ext === '' ? 'png' : ext, copyExclusive(made.path), { ...info, source: made.path }, bytes.length);
}

export async function run(argv: string[], env: NodeJS.ProcessEnv, cwd: string): Promise<Outcome> {
  try {
    const job = parseJob(argv, env, cwd);
    const made = await produce(job);
    const saved = save(job, made);
    return { code: 0, stdout: `saved: ${saved.file}\nsidecar: ${saved.sidecar}\nengine: ${job.engine}\nmodel: ${made.model}\n`, stderr: '' };
  } catch (error) {
    if (error instanceof Failure) return { code: error.exitCode, stdout: '', stderr: `${error.lines.join('\n')}\n` };
    return { code: 1, stdout: '', stderr: `engine-failed: ${(error as Error).message}\n` };
  }
}

function isMain(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const outcome = await run(process.argv.slice(2), process.env, process.cwd());
  process.stdout.write(outcome.stdout);
  process.stderr.write(outcome.stderr);
  process.exitCode = outcome.code;
}

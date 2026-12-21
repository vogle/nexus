// Engine `agy` (the Antigravity CLI): `agy -p` in print mode, never with `--dangerously-skip-permissions`. In print mode
// agy returns BEFORE the image is finished, and the image lands later as a file in its brain folder
// (`~/.gemini/antigravity-cli/brain/<conversation>/<name>_<epoch ms>.jpg`); shell commands inside print mode are denied, so
// the script cannot ask agy to copy it. It watches that folder for a file newer than the start and copies it.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { agyBrainDir } from './image-locations.mts';
import { start, tail, type Finished } from './image-process.mts';
import { snapshot, waitForNew } from './image-watch.mts';
import { Failure, type Job, type Produced } from './image-types.mts';

/** Only a plain statement that the user is signed out: an ordinary failure that happens to say "login" or "sign-in" is not one. */
const SIGNED_OUT = /\bnot (?:currently )?(?:signed|logged)[ -]?in\b|\bplease (?:sign|log)[ -]?in\b|\b(?:sign|log)[ -]?in (?:is )?required\b|\bauthentication required\b|\b(?:not authenticated|unauthenticated)\b/i;

/** The text sent to `agy -p`: an instruction to use the image tool, then the user's prompt unchanged. */
export function agyPrompt(prompt: string): string {
  return `Generate one image with your image generation tool for the prompt below. Do not run shell commands. The prompt starts after the next line.\n${prompt}`;
}

/** The failure an agy that ended badly stands for, or null when it ended well (the image may still be on its way). */
function endedBadly(result: Finished): Failure | null {
  if (result.spawnError !== null) return new Failure(1, 'engine-unavailable: agy', 'The agy command was not found.');
  if (result.timedOut || result.code === 0) return null;
  const said = `${result.stderr}\n${result.stdout}`;
  if (SIGNED_OUT.test(said)) return new Failure(1, 'engine-unavailable: agy', `agy is not signed in: ${tail(said)}`);
  return new Failure(1, `engine-failed: agy (exit ${result.code ?? 'none'})`, tail(said));
}

export async function runAgy(job: Job): Promise<Produced> {
  const watched = agyBrainDir(job.env);
  const before = snapshot(watched);
  const startedMs = Date.now();
  const cwd = mkdtempSync(join(tmpdir(), 'nexus-image-'));
  const child = start('agy', ['-p', agyPrompt(job.prompt), '--output-format', 'json'], { cwd, env: job.env, timeoutMs: job.timeoutMs });
  let ended: Finished | null = null;
  void child.done.then((result) => {
    ended = result;
  });
  try {
    const found = await waitForNew(watched, before, startedMs, startedMs + job.timeoutMs, job.pollMs, () => ended !== null && endedBadly(ended) !== null);
    if (found !== null) return { kind: 'file', path: found.path, model: 'unknown' };
    const failure = ended === null ? null : endedBadly(ended);
    if (failure !== null) throw failure;
    throw new Failure(1, 'timeout: agy', `watched: ${watched}`, `waited: ${job.timeoutMs / 1000} seconds`);
  } finally {
    child.kill();
    rmSync(cwd, { recursive: true, force: true });
  }
}

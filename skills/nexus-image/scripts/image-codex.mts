// Engine `codex`: `codex exec` with a prompt that asks for Codex's built-in image_gen tool. Codex saves the image under
// $CODEX_HOME/generated_images/<thread>/<call>.png; the script finds the file that appeared after the run started.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { codexImagesDir } from './image-locations.mts';
import { start, tail } from './image-process.mts';
import { newImages, snapshot } from './image-watch.mts';
import { Failure, type Job, type Produced } from './image-types.mts';

/** The text sent to `codex exec`: an instruction to use the image tool, then the user's prompt unchanged. */
export function codexPrompt(prompt: string): string {
  return `Use your built-in image_gen tool to generate one image for the prompt below. Do not write code and do not run shell commands. The prompt starts after the next line.\n${prompt}`;
}

const STATUS_TIMEOUT_MS = 20_000;

/** The command is found and the user is signed in: `codex login status` exits 0 and does not say "not logged in". */
async function signedIn(job: Job): Promise<boolean> {
  const status = await start('codex', ['login', 'status'], { env: job.env, timeoutMs: STATUS_TIMEOUT_MS }).done;
  return status.spawnError === null && !status.timedOut && status.code === 0 && !/not logged in/i.test(`${status.stdout}\n${status.stderr}`);
}

export async function runCodex(job: Job): Promise<Produced> {
  if (!(await signedIn(job))) throw new Failure(1, 'engine-unavailable: codex', 'The codex command was not found or you are not signed in (codex login status).');
  const watched = codexImagesDir(job.env);
  const before = snapshot(watched);
  const startedMs = Date.now();
  // Codex runs in a folder of its own, so that nothing it does lands in the project.
  const cwd = mkdtempSync(join(tmpdir(), 'nexus-image-'));
  try {
    const run = await start('codex', ['exec', '--skip-git-repo-check', codexPrompt(job.prompt)], { cwd, env: job.env, timeoutMs: job.timeoutMs }).done;
    if (run.timedOut) throw new Failure(1, 'timeout: codex', `watched: ${watched}`, `waited: ${job.timeoutMs / 1000} seconds`);
    if (run.code !== 0) throw new Failure(1, `engine-failed: codex (exit ${run.code ?? 'none'})`, tail(run.stderr || run.stdout));
    const [found] = newImages(watched, before, startedMs);
    if (found === undefined) throw new Failure(1, 'no-image: codex finished but saved no new image', `watched: ${watched}`);
    return { kind: 'file', path: found.path, model: 'unknown' };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

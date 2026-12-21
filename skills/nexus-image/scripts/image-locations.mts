// Where the engines keep or take things, in one place. When Codex or agy move their files, this is the only module to change.
//
//   Codex  saves an image under  <CODEX_HOME>/generated_images/<thread>/<call>.png      (CODEX_HOME defaults to ~/.codex)
//   agy    saves an image under  ~/.gemini/antigravity-cli/brain/<conversation>/<name>_<epoch ms>.jpg, after `agy -p` has
//          already returned, so the script has to watch that folder
//   OpenAI Images API            POST <base>/v1/images/generations           Authorization: Bearer $OPENAI_API_KEY
//   Gemini API (Nano Banana)     POST <base>/v1beta/models/<model>:generateContent   x-goog-api-key: $GEMINI_API_KEY
//
// The folders and the two base URLs can be changed through the environment (the tests point them at temporary folders and a
// fake local server); a base URL must be https, or http on this machine.

import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_TIMEOUT_S = 180;
export const MAX_TIMEOUT_S = 3600;
export const DEFAULT_POLL_MS = 1000;

export const DEFAULT_MODELS = { 'openai-api': 'gpt-image-2.5-sunburst', 'gemini-api': 'gemini-nano-banana-3' } as const;
export const DEFAULT_SIZE = '1024x1024';

/** The environment variable that holds the key of an API engine. */
export const KEY_VARIABLES = { 'openai-api': 'OPENAI_API_KEY', 'gemini-api': 'GEMINI_API_KEY' } as const;

export function codexImagesDir(env: NodeJS.ProcessEnv): string {
  const home = env.CODEX_HOME?.trim();
  return join(home !== undefined && home !== '' ? home : join(homedir(), '.codex'), 'generated_images');
}

export function agyBrainDir(env: NodeJS.ProcessEnv): string {
  const set = env.NEXUS_IMAGE_AGY_BRAIN?.trim();
  return set !== undefined && set !== '' ? set : join(homedir(), '.gemini', 'antigravity-cli', 'brain');
}

export function baseUrl(engine: 'openai-api' | 'gemini-api', env: NodeJS.ProcessEnv): string {
  const variable = engine === 'openai-api' ? 'NEXUS_IMAGE_OPENAI_BASE_URL' : 'NEXUS_IMAGE_GEMINI_BASE_URL';
  const fallback = engine === 'openai-api' ? 'https://api.openai.com' : 'https://generativelanguage.googleapis.com';
  return (env[variable]?.trim() || fallback).replace(/\/+$/, '');
}

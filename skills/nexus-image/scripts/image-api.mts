// Engines `openai-api` and `gemini-api`: one JSON request to the API, the image read from the answer. They cost money per
// image, so the script refuses to send anything until the caller passes `--confirmed` (the skill passes it after the user's
// yes), and it sends nothing when the key is not in the environment. The key goes only in a request header, never in a
// URL, a message or a file. A redirect is not followed, so the key cannot be sent to another host.

import { baseUrl, DEFAULT_MODELS, DEFAULT_SIZE, KEY_VARIABLES } from './image-locations.mts';
import { sniffImage } from './image-files.mts';
import { API_ENGINES, Failure, type Engine, type Job, type Produced } from './image-types.mts';

type ApiEngine = 'openai-api' | 'gemini-api';

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const SIZE = /^(?:auto|\d{2,5}x\d{2,5})$/;

export const isApiEngine = (engine: Engine): engine is ApiEngine => API_ENGINES.includes(engine);

/** `--model` and `--size` checked, so neither can change the URL or the body in a way the caller did not mean. */
export function checkApiOptions(model: string | null, size: string | null): void {
  if (model !== null && !MODEL.test(model)) throw new Failure(2, `usage: --model ${JSON.stringify(model.slice(0, 60))} is not a model id (letters, digits, . _ -)`);
  if (size !== null && !SIZE.test(size)) throw new Failure(2, `usage: --size ${JSON.stringify(size.slice(0, 30))} must be auto or <width>x<height>`);
}

/** The refusals that come before any request: no `--confirmed` (exit 2), then no key (exit 1). */
export function gate(job: Job & { engine: ApiEngine }): string {
  if (!job.confirmed) throw new Failure(2, `confirm-needed: ${job.engine}, ${job.count} image(s)`, 'This engine is paid per image. Ask the user, then run again with --confirmed.');
  const variable = KEY_VARIABLES[job.engine];
  const key = job.env[variable]?.trim();
  if (key === undefined || key === '') throw new Failure(1, `key-missing: ${variable}`, `Set ${variable} in the environment of the session that runs this script.`);
  return key;
}

/** The base URL, https or this machine over http, without credentials. */
function checkedBase(engine: ApiEngine, env: NodeJS.ProcessEnv): string {
  const raw = baseUrl(engine, env);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Failure(2, `base-url-bad: ${JSON.stringify(raw.slice(0, 80))} is not a URL`);
  }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local)) || url.username !== '' || url.password !== '') {
    throw new Failure(2, `base-url-bad: ${JSON.stringify(raw.slice(0, 80))} must be an https address (http only on this machine) without a user name or password`);
  }
  return raw;
}

interface Request {
  url: string;
  headers: Record<string, string>;
  body: string;
  source: string;
  model: string;
}

function build(job: Job & { engine: ApiEngine }, key: string): Request {
  const base = checkedBase(job.engine, job.env);
  const model = job.model ?? DEFAULT_MODELS[job.engine];
  if (job.engine === 'openai-api') {
    const url = `${base}/v1/images/generations`;
    return {
      url, source: url, model,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ model, prompt: job.prompt, n: 1, size: job.size ?? DEFAULT_SIZE }),
    };
  }
  const url = `${base}/v1beta/models/${model}:generateContent`;
  return {
    url, source: url, model,
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: job.prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The base64 image of an OpenAI answer (`data[0].b64_json`) or a Gemini answer (the first inline data part), or null. */
function imageData(engine: ApiEngine, answer: unknown): string | null {
  if (!isObject(answer)) return null;
  if (engine === 'openai-api') {
    const first = Array.isArray(answer.data) ? answer.data[0] : undefined;
    return isObject(first) && typeof first.b64_json === 'string' ? first.b64_json : null;
  }
  const candidates = Array.isArray(answer.candidates) ? answer.candidates : [];
  for (const candidate of candidates) {
    const parts = isObject(candidate) && isObject(candidate.content) && Array.isArray(candidate.content.parts) ? candidate.content.parts : [];
    for (const part of parts) {
      const inline = isObject(part) ? (part.inlineData ?? part.inline_data) : undefined;
      if (isObject(inline) && typeof inline.data === 'string') return inline.data;
    }
  }
  return null;
}

/** What an API said was wrong, short, and without the key even when the API repeats it. */
function apiMessage(text: string, key: string): string {
  let message = text;
  try {
    const parsed: unknown = JSON.parse(text);
    if (isObject(parsed) && isObject(parsed.error) && typeof parsed.error.message === 'string') message = parsed.error.message;
  } catch {
    // not JSON: the start of the text is shown
  }
  return message.split(key).join('***').replace(/\s+/g, ' ').trim().slice(0, 300);
}

export async function runApi(job: Job & { engine: ApiEngine }, key: string): Promise<Produced> {
  const request = build(job, key);
  let status: number;
  let text: string;
  try {
    const response = await fetch(request.url, {
      method: 'POST', headers: request.headers, body: request.body, redirect: 'error', signal: AbortSignal.timeout(job.timeoutMs),
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    const name = (error as Error).name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new Failure(1, `timeout: ${job.engine}`, `waited: ${job.timeoutMs / 1000} seconds for ${new URL(request.url).host}`);
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    throw new Failure(1, `engine-failed: ${job.engine} (network error: ${cause?.code ?? cause?.message ?? (error as Error).message})`.replace(key, '***'));
  }
  if (status < 200 || status >= 300) throw new Failure(1, `engine-failed: ${job.engine} (HTTP ${status})`, apiMessage(text, key));
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Failure(1, `bad-response: ${job.engine} answered with text that is not JSON`);
  }
  const data = imageData(job.engine, answer);
  const bytes = data === null ? null : Buffer.from(data, 'base64');
  const type = bytes === null ? null : sniffImage(bytes);
  if (bytes === null || type === null) throw new Failure(1, `bad-response: ${job.engine} answered without an image it can save (PNG, JPEG, WebP or GIF)`);
  return { kind: 'bytes', bytes, ext: type.ext, source: request.source, model: request.model };
}

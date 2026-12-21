#!/usr/bin/env node
// Nexus ui sketch gallery: shows every sketch and every saved version of one design side by side.
//
//   sketch-gallery.mts <folder> [--widths <w,w>] [--serve] [--idle-minutes <n>]
//
// <folder> is `<ui_dir>/<id>/`: it holds `sketch-a.html`, `sketch-b.html` ... and `history/<sketch>.v<n>.html`.
// The script writes `<folder>/gallery.html`: for every sketch and every version one row with its name, and in the row
// one iframe per width (default 1280 and 375), each frame captioned with the file name and the width. A gallery that
// is not served has no script; open it from the file.
//
// With --serve it also serves the folder, on 127.0.0.1 only, on a free port that it prints, and the page reloads when
// a file in the folder changes (a server-sent event; the reload script is in gallery.html, never in a sketch). When
// the server stops it writes gallery.html again without the script, since nothing is left to answer the page. It
// serves only `gallery.html`, `sketch-*.html` and `history/*.html` under the folder, refuses anything else (`..`,
// encoded or absolute paths, a NUL byte, a symlink that leads out of the folder) and a request for another host
// name, and a thirty-third event stream. It stops on Ctrl-C, or after --idle-minutes (default 30) without a visit; an open event stream is not a visit.
//
// Output: the address (or the file written) on stdout. Exit code: 0 done or stopped, 2 bad input (the reason goes to
// stderr and nothing to stdout). Needs only Node: node:http, node:fs and node:path; it calls no other service.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { lstatSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_WIDTHS: number[] = [1280, 375];
export const DEFAULT_IDLE_MINUTES = 30;
const FRAME_HEIGHT = 800;
const MIN_WIDTH = 200;
const MAX_WIDTH = 4000;
const MAX_WIDTHS = 6;
const GALLERY = 'gallery.html';
const EVENTS = '/__events';
const SKETCH_NAME = /^sketch-[a-z0-9]+(?:-[a-z0-9]+)*\.html$/;
const VERSION_NAME = /^(sketch-[a-z0-9]+(?:-[a-z0-9]+)*)\.v(\d{1,6})\.html$/;

class UsageError extends Error {}

export type GalleryEntry = { rel: string; sketch: string; version: number | null };

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------------------------------------------------------
// the files

/** The real path of `path` when it is a regular file inside `realRoot`, otherwise null. */
function regularFileInside(realRoot: string, path: string): string | null {
  try {
    const real = realpathSync(path);
    if (!real.startsWith(realRoot + sep) || !statSync(real).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}

function namesIn(dir: string): string[] {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

/**
 * Every sketch and every version in the folder: the sketches (`sketch-a.html`) in name order, each followed by its
 * versions (`history/sketch-a.v1.html`) in number order. A name that is not one of those, a folder, and a link that
 * leads out of the folder are left out.
 */
export function listEntries(folder: string): GalleryEntry[] {
  let realRoot: string;
  try {
    realRoot = realpathSync(folder);
  } catch {
    return [];
  }
  const sketches = new Map<string, { current: boolean; versions: number[] }>();
  const slot = (name: string): { current: boolean; versions: number[] } => {
    let found = sketches.get(name);
    if (found === undefined) {
      found = { current: false, versions: [] };
      sketches.set(name, found);
    }
    return found;
  };
  for (const name of namesIn(folder)) {
    if (SKETCH_NAME.test(name) && regularFileInside(realRoot, join(folder, name)) !== null) slot(name.slice(0, -'.html'.length)).current = true;
  }
  for (const name of namesIn(join(folder, 'history'))) {
    const match = VERSION_NAME.exec(name);
    if (match !== null && regularFileInside(realRoot, join(folder, 'history', name)) !== null) slot(match[1]!).versions.push(Number(match[2]));
  }
  const entries: GalleryEntry[] = [];
  for (const sketch of [...sketches.keys()].sort()) {
    const { current, versions } = sketches.get(sketch)!;
    if (current) entries.push({ rel: `${sketch}.html`, sketch, version: null });
    for (const version of [...new Set(versions)].sort((a, b) => a - b)) entries.push({ rel: `history/${sketch}.v${version}.html`, sketch, version });
  }
  return entries;
}

// ---------------------------------------------------------------------------------------------------------------
// the page

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const PAGE_STYLE = `
  body { margin: 0; padding: 1.5rem; font: 15px/1.5 system-ui, sans-serif; background: #eef0f2; color: #1c1e21; }
  h1 { margin: 0 0 .25rem; font-size: 1.4rem; }
  .note { margin: 0 0 1.5rem; color: #4d5359; }
  section { margin: 0 0 2rem; }
  h2 { margin: 0 0 .5rem; font-size: 1.05rem; }
  .row { display: flex; gap: 1.5rem; align-items: flex-start; overflow-x: auto; padding-bottom: .5rem; }
  figure { margin: 0; flex: none; }
  figcaption { margin: 0 0 .25rem; font-size: .85rem; color: #4d5359; }
  iframe { display: block; border: 1px solid #8a9096; background: #fff; }
`;

const RELOAD_SCRIPT = `<script>
  const events = new EventSource('/__events');
  events.addEventListener('reload', () => location.reload());
</script>
`;

/** The gallery page. `reload` adds the script that reloads it on an event; only a served gallery has it. */
export function renderGallery(entries: readonly GalleryEntry[], widths: readonly number[], reload: boolean): string {
  const rows = entries.map((entry) => {
    const frames = widths.map((width) => {
      const caption = `${entry.rel} · ${width} px`;
      return `      <figure><figcaption>${escapeHtml(caption)}</figcaption>` +
        `<iframe title="${escapeHtml(caption)}" width="${width}" height="${FRAME_HEIGHT}" sandbox="" loading="lazy" src="${escapeHtml(entry.rel)}"></iframe></figure>`;
    });
    const label = entry.version === null ? `${entry.sketch} (current)` : `${entry.sketch}, version ${entry.version}`;
    return `  <section>\n    <h2>${escapeHtml(label)}</h2>\n    <div class="row">\n${frames.join('\n')}\n    </div>\n  </section>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sketch gallery</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<h1>Sketch gallery</h1>
<p class="note">${escapeHtml(plural(entries.length, 'file'))} at ${escapeHtml(widths.join(' and '))} px. Written by sketch-gallery; the sketches are not changed.</p>
${rows.join('\n')}
${reload ? RELOAD_SCRIPT : ''}</body>
</html>
`;
}

/** Writes `<folder>/gallery.html` (through a temporary file, so a reader never sees half a page). */
export function writeGallery(folder: string, widths: readonly number[], reload: boolean): { path: string; entries: GalleryEntry[] } {
  const entries = listEntries(folder);
  const path = join(folder, GALLERY);
  const temp = join(folder, `${GALLERY}.tmp-${process.pid}`);
  writeFileSync(temp, renderGallery(entries, widths, reload));
  renameSync(temp, path);
  return { path, entries };
}

// ---------------------------------------------------------------------------------------------------------------
// the paths the server accepts

export type Resolved = { ok: true; file: string; real: string } | { ok: false; status: number; reason: string };

const refuse = (status: number, reason: string): Resolved => ({ ok: false, status, reason });

/**
 * The file a request target stands for, or why not. The target must be an absolute path (`/name`); its query and
 * fragment are cut; percent escapes are decoded once; a NUL byte, a control character, a backslash, an empty,
 * `.` or `..` segment is refused; only `gallery.html`, a sketch and a version are served; and the real path of the
 * file (links followed) must be a regular file inside the folder.
 */
export function resolveTarget(folder: string, target: string): Resolved {
  if (!target.startsWith('/')) return refuse(400, 'the target is not a path');
  const cut = target.search(/[?#]/);
  const raw = cut === -1 ? target : target.slice(0, cut);
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return refuse(400, 'the path is not valid');
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) return refuse(400, 'the path holds a control character or a backslash');
  const segments = decoded.slice(1).split('/');
  if (segments.at(-1) === '') segments.pop();
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return refuse(400, 'the path is not plain');
  const served =
    (segments.length === 1 && (segments[0] === GALLERY || SKETCH_NAME.test(segments[0]!))) ||
    (segments.length === 2 && segments[0] === 'history' && VERSION_NAME.test(segments[1]!));
  if (!served) return refuse(404, 'not found');
  const file = join(folder, ...segments);
  let realRoot: string;
  let real: string;
  try {
    realRoot = realpathSync(folder);
    real = realpathSync(file);
  } catch {
    return refuse(404, 'not found');
  }
  if (!real.startsWith(realRoot + sep)) return refuse(403, 'outside the folder');
  try {
    if (!statSync(real).isFile()) return refuse(404, 'not found');
  } catch {
    return refuse(404, 'not found');
  }
  return { ok: true, file, real };
}

// ---------------------------------------------------------------------------------------------------------------
// the server

export type GalleryServer = {
  /** The address it listens on: always 127.0.0.1. */
  address: string;
  port: number;
  /** The address of the gallery page. */
  url: string;
  /** Resolves when the server has stopped: `idle` after the idle limit, `closed` after close(). */
  stopped: Promise<'idle' | 'closed'>;
  close(): Promise<void>;
};

export type ServeOptions = { widths: readonly number[]; idleMs: number; pollMs?: number };

const HOST = '127.0.0.1';
const MAX_STREAMS = 32;

/** What the poller compares: each listed file with its modification time and size. */
function snapshotOf(folder: string): string {
  const parts: string[] = [];
  for (const entry of listEntries(folder)) {
    try {
      const info = statSync(join(folder, entry.rel));
      parts.push(`${entry.rel}:${info.mtimeMs}:${info.size}`);
    } catch {
      // gone between the listing and the stat: the next poll sees it
    }
  }
  return parts.join('\n');
}

function send(res: ServerResponse, status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...extra,
  });
  res.end(body);
}

const GALLERY_POLICY = "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'";

/** Serves the folder on 127.0.0.1 and a free port; see the header of this file for what it serves and refuses. */
export async function serveGallery(folder: string, options: ServeOptions): Promise<GalleryServer> {
  const root = resolve(folder);
  const widths = [...options.widths];
  const pollMs = options.pollMs ?? 300;
  writeGallery(root, widths, true);
  let snapshot = snapshotOf(root);
  let names = listEntries(root).map((entry) => entry.rel).join('\n');
  let lastVisit = Date.now();
  let port = 0;
  const streams = new Set<ServerResponse>();

  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    const host = req.headers.host;
    if (host !== `${HOST}:${port}` && host !== `localhost:${port}`) {
      send(res, 403, 'text/plain; charset=utf-8', 'forbidden\n');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'text/plain; charset=utf-8', 'method not allowed\n', { Allow: 'GET, HEAD' });
      return;
    }
    const target = req.url ?? '';
    if (target.split(/[?#]/)[0] === EVENTS) {
      if (streams.size >= MAX_STREAMS) {
        send(res, 503, 'text/plain; charset=utf-8', 'too many open pages\n', { 'Retry-After': '5' });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'keep-alive' });
      res.write('retry: 1000\n\n');
      streams.add(res);
      res.on('close', () => streams.delete(res));
      return;
    }
    lastVisit = Date.now();
    const resolved = resolveTarget(root, target.split(/[?#]/)[0] === '/' ? `/${GALLERY}` : target);
    if (!resolved.ok) {
      const text = resolved.status === 404 ? 'not found\n' : resolved.status === 403 ? 'forbidden\n' : 'bad request\n';
      send(res, resolved.status, 'text/plain; charset=utf-8', text);
      return;
    }
    let body: Buffer;
    try {
      body = readFileSync(resolved.real);
    } catch {
      send(res, 404, 'text/plain; charset=utf-8', 'not found\n');
      return;
    }
    const extra: Record<string, string> = resolved.file.endsWith(`${sep}${GALLERY}`) ? { 'Content-Security-Policy': GALLERY_POLICY } : {};
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
      res.end();
    } else send(res, 200, 'text/html; charset=utf-8', body, extra);
  };

  const server: Server = createServer(handle);
  let finish: (reason: 'idle' | 'closed') => void = () => undefined;
  const stopped = new Promise<'idle' | 'closed'>((resolveStopped) => {
    finish = resolveStopped;
  });
  let closing: Promise<void> | null = null;
  const timers: NodeJS.Timeout[] = [];
  const stop = (reason: 'idle' | 'closed'): Promise<void> => {
    if (closing === null) {
      for (const timer of timers) clearInterval(timer);
      for (const stream of streams) stream.end();
      streams.clear();
      try {
        writeGallery(root, widths, false);
      } catch {
        // the folder is gone or read-only: there is no page to leave behind
      }
      closing = new Promise<void>((resolveClosed) => {
        server.close(() => {
          finish(reason);
          resolveClosed();
        });
        server.closeAllConnections();
      });
    }
    return closing;
  };

  timers.push(setInterval(() => {
    try {
      const now = snapshotOf(root);
      if (now === snapshot) return;
      snapshot = now;
      const nowNames = listEntries(root).map((entry) => entry.rel).join('\n');
      if (nowNames !== names) {
        names = nowNames;
        writeGallery(root, widths, true);
      }
      for (const stream of streams) stream.write('event: reload\ndata: 1\n\n');
    } catch {
      // the folder is being changed under us: the next poll reads it again
    }
  }, pollMs));
  timers.push(setInterval(() => {
    for (const stream of streams) stream.write(': keep-alive\n\n');
  }, 15000));
  timers.push(setInterval(() => {
    if (Date.now() - lastVisit >= options.idleMs) void stop('idle');
  }, Math.max(20, Math.min(1000, Math.floor(options.idleMs / 5)))));

  await new Promise<void>((resolveListening, rejectListening) => {
    server.once('error', rejectListening);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', rejectListening);
      resolveListening();
    });
  }).catch((error: unknown) => {
    for (const timer of timers) clearInterval(timer);
    throw error;
  });
  const bound = server.address();
  if (bound === null || typeof bound === 'string') throw new Error('the server has no address');
  port = bound.port;
  return { address: bound.address, port, url: `http://${HOST}:${port}/${GALLERY}`, stopped, close: () => stop('closed') };
}

// ---------------------------------------------------------------------------------------------------------------
// the command line

type Options = { folder: string; widths: number[]; serve: boolean; idleMinutes: number };

const USAGE = 'usage: sketch-gallery.mts <folder> [--widths <w,w>] [--serve] [--idle-minutes <n>]';

function parseWidths(value: string): number[] {
  const parts = value.split(',');
  const widths = parts.map((part) => (/^\d{1,5}$/.test(part.trim()) ? Number(part.trim()) : Number.NaN));
  if (widths.some((width) => !(width >= MIN_WIDTH && width <= MAX_WIDTH)) || widths.length > MAX_WIDTHS || new Set(widths).size !== widths.length) {
    throw new UsageError(`--widths needs up to ${MAX_WIDTHS} different widths from ${MIN_WIDTH} to ${MAX_WIDTH} px, separated by commas`);
  }
  return widths;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { folder: '', widths: [...DEFAULT_WIDTHS], serve: false, idleMinutes: DEFAULT_IDLE_MINUTES };
  const folders: string[] = [];
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at]!;
    if (arg === '--serve') options.serve = true;
    else if (arg === '--widths') {
      const value = argv[(at += 1)];
      if (value === undefined) throw new UsageError('--widths needs a comma list of widths');
      options.widths = parseWidths(value);
    } else if (arg === '--idle-minutes') {
      const value = argv[(at += 1)];
      const minutes = value !== undefined && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
      if (!(minutes > 0 && minutes <= 24 * 60)) throw new UsageError('--idle-minutes needs a number of minutes above 0 and up to 1440');
      options.idleMinutes = minutes;
    } else if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`);
    else folders.push(arg);
  }
  if (folders.length !== 1) throw new UsageError(USAGE);
  options.folder = folders[0]!;
  return options;
}

function checkFolder(folder: string): void {
  let isDirectory = false;
  try {
    isDirectory = lstatSync(folder).isDirectory() || statSync(folder).isDirectory();
  } catch {
    throw new UsageError(`cannot read ${folder}`);
  }
  if (!isDirectory) throw new UsageError(`${folder} is not a folder`);
  if (listEntries(folder).length === 0) throw new UsageError(`${folder} holds no sketch-<name>.html file to show`);
}

async function main(argv: string[]): Promise<number> {
  let options: Options;
  try {
    options = parseArgs(argv);
    checkFolder(options.folder);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`sketch-gallery: ${error.message}\n`);
    return 2;
  }
  const out = (line: string): void => {
    process.stdout.write(`${line}\n`);
  };
  if (!options.serve) {
    const { path, entries } = writeGallery(options.folder, options.widths, false);
    out(`wrote ${path}: ${plural(entries.length, 'file')} at ${options.widths.join(' and ')} px`);
    out(`open it in a browser: ${pathToFileURL(resolve(path)).href}`);
    return 0;
  }
  const server = await serveGallery(options.folder, { widths: options.widths, idleMs: options.idleMinutes * 60 * 1000 });
  // The handlers come before the address is printed: a reader that stops the server as soon as it sees the address
  // (a pipe write is synchronous on Linux) must not meet the default handler, which ends the process with no clean-up.
  const quit = (): void => {
    void server.close();
  };
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
  out(server.url);
  out(`serving ${resolve(options.folder)} on ${server.address} only; Ctrl-C stops it, and so do ${options.idleMinutes} minutes without a visit`);
  const reason = await server.stopped;
  out(reason === 'idle' ? `stopped: no visit for ${options.idleMinutes} minutes (idle)` : 'stopped');
  return 0;
}

// The command line runs only when this file is the entry point; a test imports the functions above.
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  process.exitCode = await main(process.argv.slice(2));
}

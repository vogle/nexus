#!/usr/bin/env node
// Nexus ui sketch import: turns a design the user exported from another tool into the fourth sketch, `sketch-d.html`.
//
//   sketch-import.mts <file> --out <sketch-d.html> [--brief <brief.md>] [--font-hosts <hosts|none>] [--lang <code>] [--force]
//
// <file> is a DESIGN.md, an .html page or a .zip that holds one (the page `index.html`, else the first .html, else a
// DESIGN.md). The sketch takes the colors, the two typefaces, the radii and the copy of the file and writes them as a
// plain one-column page with the tokens in the `:root` block (references/formats.md, Sketches); nothing of the page's
// markup, script or address comes across, and the layout is not carried over. With --brief the headline, sub line and
// button of the brief's `## Real copy` take the place of the file's own text. The sketch then goes through the same
// check as every sketch (`design-check sketch`); a sketch that fails it is not written.
//
// The script reads only the paths it is given and calls no service. A zip is read with limits (at most 200 entries,
// 8 MiB declared in all, a page of at most 2 MiB, every entry name inside the folder it is unpacked into, sizes that
// match what inflates), and the one part taken is unpacked into a temporary folder that is removed afterwards.
//
// Output: `wrote <out>`, then one `note:` line for each value that had to be filled in or left out. Exit code: 0 written,
// 1 the sketch fails a check (the gaps go to stdout, nothing is written), 2 bad input (the reason goes to stderr and
// nothing to stdout). Needs only Node.

import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkSketch, DEFAULT_FONT_HOSTS } from './design-check.mts';
import { type Copy, ImportError, readDesignMd, readHtml, renderSketch } from './design-import.mts';
import { entryProblem, ZipArchive, ZipError } from './design-zip.mts';

const MAX_TEXT = 2 * 1024 * 1024;
const MAX_BRIEF = 1024 * 1024;
const MAX_ZIP = 16 * 1024 * 1024;
const ZIP_LIMITS = { maxEntries: 200, maxUnpacked: 8 * 1024 * 1024 };
const USAGE = 'usage: sketch-import.mts <file> --out <sketch-d.html> [--brief <brief.md>] [--font-hosts <hosts|none>] [--lang <code>] [--force]';

type Kind = 'design' | 'html';
type Options = { input: string; out: string; brief: string | null; fontHosts: string[]; lang: string; force: boolean };

const shown = (text: string): string => text.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 80);

function readFileBounded(path: string, limit: number): Buffer {
  let size: number;
  try {
    const info = lstatSync(path);
    if (!info.isFile()) throw new ImportError(`${shown(path)} is not a file`);
    size = info.size;
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(`cannot read ${shown(path)}`);
  }
  if (size > limit) throw new ImportError(`${shown(path)} is over ${limit / 1024 / 1024} MiB`);
  try {
    return readFileSync(path);
  } catch {
    throw new ImportError(`cannot read ${shown(path)}`);
  }
}

function utf8(bytes: Buffer, label: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ImportError(`${shown(label)} is not UTF-8 text`);
  }
}

/** The page or the DESIGN.md a zip holds, unpacked into a temporary folder that is removed before this returns. */
function fromZip(path: string, bytes: Buffer): { kind: Kind; text: string } {
  let archive: ZipArchive;
  try {
    if (!ZipArchive.isZip(bytes)) throw new ZipError('the file is not a zip file');
    archive = ZipArchive.open(bytes, ZIP_LIMITS);
  } catch (error) {
    if (error instanceof ZipError) throw new ImportError(`${shown(path)}: ${error.message}`);
    throw error;
  }
  for (const name of archive.entries.keys()) {
    const problem = entryProblem(name);
    if (problem !== null) throw new ImportError(`${shown(path)}: the entry ${shown(name)} leads outside the folder it is unpacked into (it ${problem})`);
  }
  const files = [...archive.entries.values()].filter((entry) => !entry.name.endsWith('/'));
  const pages = files.filter((entry) => /\.html?$/i.test(entry.name)).sort((a, b) => a.name.split('/').length - b.name.split('/').length || (a.name < b.name ? -1 : 1));
  const chosen = pages.find((entry) => /(?:^|\/)index\.html?$/i.test(entry.name) && entry.name.split('/').length === 1) ?? pages.find((entry) => /(?:^|\/)index\.html?$/i.test(entry.name))
    ?? pages[0] ?? files.find((entry) => /(?:^|\/)design\.md$/i.test(entry.name));
  if (chosen === undefined) throw new ImportError(`${shown(path)} holds no .html file and no DESIGN.md`);
  if (chosen.size > MAX_TEXT) throw new ImportError(`${shown(path)}: the page ${shown(chosen.name)} is ${chosen.size} bytes, over the 2 MiB allowed`);
  const kind: Kind = /\.html?$/i.test(chosen.name) ? 'html' : 'design';
  const temp = mkdtempSync(join(tmpdir(), 'nexus-sketch-import-'));
  try {
    const file = join(temp, kind === 'html' ? 'page.html' : 'DESIGN.md');
    if (!resolve(file).startsWith(`${resolve(temp)}${sep}`)) throw new ImportError(`${shown(path)}: the unpacked file would lie outside the temporary folder`);
    try {
      writeFileSync(file, archive.read(chosen.name));
    } catch (error) {
      if (error instanceof ZipError) throw new ImportError(`${shown(path)}: ${shown(chosen.name)}: ${error.message}`);
      throw error;
    }
    return { kind, text: utf8(readFileBounded(file, MAX_TEXT), `${path} (${chosen.name})`) };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function readInput(path: string): { kind: Kind; text: string } {
  const bytes = readFileBounded(path, MAX_ZIP);
  const lower = path.toLowerCase();
  if (lower.endsWith('.zip')) return fromZip(path, bytes);
  if (bytes.length > MAX_TEXT) throw new ImportError(`${shown(path)} is over 2 MiB`);
  if (/\.html?$/.test(lower)) return { kind: 'html', text: utf8(bytes, path) };
  if (/\.(?:md|markdown)$/.test(lower)) return { kind: 'design', text: utf8(bytes, path) };
  throw new ImportError(`${shown(path)} is not a DESIGN.md, an .html page or a .zip`);
}

/** The headline, sub line and button of a brief's `## Real copy` section. */
function briefCopy(path: string): Partial<Copy> {
  const text = utf8(readFileBounded(path, MAX_BRIEF), path);
  const start = /^##\s+Real copy\s*$/m.exec(text);
  const body = start === null ? '' : text.slice(start.index + start[0].length).split(/^##\s/m)[0]!;
  const line = (label: RegExp): string => {
    const found = new RegExp(`^\\s*[-*]\\s*(?:${label.source})\\s*:\\s*(.+)$`, 'im').exec(body);
    return found === null ? '' : found[1]!.replace(/\s*\(draft\)\s*$/i, '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
  };
  return { headline: line(/headline/), sub: line(/sub(?:\s*line)?/), button: line(/button/) };
}

function parseArgs(argv: string[]): Options {
  const options: Options = { input: '', out: '', brief: null, fontHosts: [...DEFAULT_FONT_HOSTS], lang: 'en', force: false };
  const inputs: string[] = [];
  const value = (at: number, what: string): string => {
    const next = argv[at + 1];
    if (next === undefined) throw new ImportError(`${argv[at]} needs ${what}`);
    return next;
  };
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at]!;
    if (arg === '--force') options.force = true;
    else if (arg === '--out') options.out = value(at++, 'a file name');
    else if (arg === '--brief') options.brief = value(at++, 'a file');
    else if (arg === '--lang') {
      options.lang = value(at++, 'a language code');
      if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(options.lang)) throw new ImportError('--lang needs a language code such as en or ko');
    } else if (arg === '--font-hosts') {
      const hosts = value(at++, 'a comma list of host names, or none');
      const none = hosts.trim() === '' || hosts.trim().toLowerCase() === 'none';
      options.fontHosts = none ? [] : hosts.split(',').map((host) => host.trim().toLowerCase()).filter((host) => host !== '');
      if (!none && (options.fontHosts.length === 0 || options.fontHosts.some((host) => !/^[a-z0-9.-]+$/.test(host)))) throw new ImportError('--font-hosts needs a comma list of host names, or none');
    } else if (arg.startsWith('--')) throw new ImportError(`unknown option ${arg}`);
    else inputs.push(arg);
  }
  if (inputs.length !== 1) throw new ImportError(USAGE);
  if (options.out === '') throw new ImportError(`--out is required: the sketch file to write\n${USAGE}`);
  options.input = inputs[0]!;
  return options;
}

export type ImportResult = { code: number; stdout: string; stderr: string };

/** Runs the command line; it writes only the sketch, and returns the text for stdout and stderr. */
export function run(argv: string[]): ImportResult {
  try {
    const options = parseArgs(argv);
    if (!/^sketch-[a-z0-9]+\.html$/.test(basename(options.out))) throw new ImportError('--out must be a sketch-<name>.html file, such as sketch-d.html');
    let parent: string;
    try {
      parent = realpathSync(dirname(resolve(options.out)));
    } catch {
      throw new ImportError(`cannot write ${shown(options.out)}: its folder does not exist`);
    }
    const target = join(parent, basename(options.out));
    const input = readInput(options.input);
    const brief = options.brief === null ? {} : briefCopy(options.brief);
    const tokens = input.kind === 'html' ? readHtml(input.text) : readDesignMd(input.text);
    const { html, notes } = renderSketch(tokens, shown(options.input), { fontHosts: options.fontHosts, lang: options.lang, brief });
    const { gaps } = checkSketch(html, options.out, options.fontHosts);
    if (gaps.length > 0) {
      const lines = gaps.map((gap) => `${gap.file}:${gap.line}: ${gap.kind}: ${gap.message}\n`).join('');
      return { code: 1, stdout: `${lines}sketch-import: the imported sketch fails design-check sketch (${gaps.length} gap${gaps.length === 1 ? '' : 's'}) and was not written\n`, stderr: '' };
    }
    // Anything already at the name is looked at without following a link: a file is replaced only with --force, and a link
    // (even one that leads nowhere) never. The `wx` flag below stays for a file that appears in between; on its own it
    // would create the file a dangling link points to on Windows.
    let existing: ReturnType<typeof lstatSync> | null = null;
    try {
      existing = lstatSync(target);
    } catch {
      existing = null;
    }
    if (existing !== null && !options.force) throw new ImportError(`${shown(options.out)} exists: pass --force to replace it`);
    if (existing !== null && !existing.isFile()) throw new ImportError(`${shown(options.out)} exists and is not a regular file: it is not replaced`);
    try {
      writeFileSync(target, html, { flag: options.force ? 'w' : 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new ImportError(`${shown(options.out)} exists: pass --force to replace it`);
      throw new ImportError(`cannot write ${shown(options.out)}`);
    }
    return { code: 0, stdout: `wrote ${options.out} from ${shown(options.input)} (${input.kind === 'html' ? 'an HTML page' : 'a DESIGN.md'})\n${notes.map((note) => `note: ${note}\n`).join('')}`, stderr: '' };
  } catch (error) {
    if (!(error instanceof ImportError)) throw error;
    return { code: 2, stdout: '', stderr: `sketch-import: ${error.message}\n` };
  }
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
  const result = run(process.argv.slice(2));
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.code;
}

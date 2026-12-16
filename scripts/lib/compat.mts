// Small helpers shared by the repository scripts (render-agents, check-names, check-private-names, run-tests).
// They keep the behaviour the original Python scripts had where it shows in the output: text read with universal
// newlines, Python's str.splitlines, Path ordering, repr() of a string and json.dumps(ensure_ascii=True).

import { readdirSync, readFileSync, realpathSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// True when the module at metaUrl is the program being run (import.meta.main needs Node 24.2; this form works on 22.18).
export function isMain(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return metaUrl === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

export type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The text of a file as strict UTF-8 (throws on bad bytes), with \r\n and \r turned into \n like Python's read_text.
// A byte order mark stays unless stripBom is set (Python's utf-8-sig).
export function readText(path: string, options: { stripBom?: boolean } = {}): string {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
  const body = options.stripBom && text.startsWith('﻿') ? text.slice(1) : text;
  return body.replace(/\r\n?/g, '\n');
}

export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

// Python's str.splitlines: the line boundaries are \n \r \v \f \x1c-\x1e \x85 \u2028 \u2029, and a final one adds no line.
export function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// repr() of a Python value that the scripts print inside error messages.
export function pyRepr(value: unknown): string {
  if (typeof value === 'string') return pyString(value);
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (value === null || value === undefined) return 'None';
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(', ')}]`;
  if (isObject(value)) {
    return `{${Object.entries(value).map(([key, item]) => `${pyString(key)}: ${pyRepr(item)}`).join(', ')}}`;
  }
  return String(value);
}

function pyString(text: string): string {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
  let out = quote;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === quote || char === '\\') out += `\\${char}`;
    else if (char === '\n') out += '\\n';
    else if (char === '\r') out += '\\r';
    else if (char === '\t') out += '\\t';
    else if (code < 0x20 || (code >= 0x7f && code < 0xa0)) out += `\\x${code.toString(16).padStart(2, '0')}`;
    else out += char;
  }
  return out + quote;
}

// json.dumps(text, ensure_ascii=True): the JSON string with every non-ASCII character written as \uXXXX.
export function jsonAscii(text: string): string {
  return JSON.stringify(text).replace(/[^\x20-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

// The parts of a posix path, with empty and "." parts dropped as pathlib does.
export function pathParts(path: string): string[] {
  return path.split('/').filter((part) => part !== '' && part !== '.');
}

// Python sorts paths part by part, so skills/nexus sorts before skills/nexus-dev, where a plain string sort would not.
export function comparePaths(left: string, right: string): number {
  const a = pathParts(left);
  const b = pathParts(right);
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    if (a[index] !== b[index]) return a[index]! < b[index]! ? -1 : 1;
  }
  return a.length - b.length;
}

export function sortPaths(paths: readonly string[]): string[] {
  return [...paths].sort(comparePaths);
}

// Path.suffix: the part of the name from its last dot, none for a name that starts with its only dot or ends in one.
export function suffixOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 || dot === name.length - 1 ? '' : name.slice(dot);
}

export function stemOf(name: string): string {
  return name.slice(0, name.length - suffixOf(name).length);
}

function entries(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

// The names in a folder that are folders (a link to a folder counts), unsorted.
export function subfolders(folder: string): string[] {
  return entries(folder)
    .filter((entry) => entry.isDirectory() || (entry.isSymbolicLink() && isDirectory(join(folder, entry.name))))
    .map((entry) => entry.name);
}

// Every path below a folder, files and folders alike, not following links to folders (pathlib's folder.glob("**/*")).
export function walk(folder: string): string[] {
  const found: string[] = [];
  for (const entry of entries(folder)) {
    const path = join(folder, entry.name);
    found.push(path);
    if (entry.isDirectory()) found.push(...walk(path));
  }
  return found;
}

// The names in a folder, files and folders alike, unsorted.
export function names(folder: string): string[] {
  return entries(folder).map((entry) => entry.name);
}

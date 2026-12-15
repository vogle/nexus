#!/usr/bin/env node
// Nexus qa evidence writer: turns the evidence lines in the output of `aside repl --json` into files.
//
//   aside repl --json --file <script.js> | aside-evidence.mjs <evidence dir>
//   aside-evidence.mjs <evidence dir> <json file>
//
// The Aside REPL cannot write outside its own session folder, and a one-shot session folder is removed when the run
// ends. So a script prints each file as one line, `EVIDENCE <name> <base64>` (single spaces; for example
// console.log('EVIDENCE Q-1-expected.png ' + Buffer.from(await page.screenshot()).toString('base64'))), and this
// script writes the files on the caller's side.
//
// Input: the JSON that `aside repl --json` prints, {"run": {"content": [{"type": "text", "text": "..."}],
// "error": null, "elapsedMs": 5219}}. The texts of the content items are joined by a newline and read line by line.
// A line that starts with `EVIDENCE ` is evidence; every other line is text.
//
// Rules (everything is checked before anything is written, so the run is all-or-nothing):
//   name     `[A-Za-z0-9][A-Za-z0-9._-]{0,99}`, no `..`, and an extension of png, jpg, jpeg, webp, txt, json or log
//            (any case). The name is a file name in the evidence folder and never a path.
//   base64   standard alphabet with correct padding and nothing else (no spaces, no URL-safe characters, no
//            non-canonical trailing bits). An empty payload is refused.
//   names    a name used twice (the same name in another case counts) is refused, and so is a name that already
//            exists in the folder, whatever it is: a file is never overwritten, and a symlink is never followed.
//   sizes    one decoded file over 20 MiB, the decoded files over 100 MiB together, and an input over 150 MiB are
//            refused. The size of the input is checked before it is read.
//   folder   created, with its parents, when missing, and only when there is evidence to write. It is refused when
//            the folder, or a parent below the working folder, is a symlink, or is not a folder.
//
// Output: the text lines unchanged, then `wrote <name> (<bytes> bytes)` for each file, in the order of the lines.
// The exit code is 0 when the run reported no error; 1 when `run.error` is set (any truthy value or any object; null,
// false, 0 and "" are no error): the evidence is written and the text printed first, then the error goes to stderr.
// A run that threw may have no `run.content`: with an error set and no content list, only the error is printed, and
// the exit code is still 1. The exit code is 2 for bad input (the reason goes to stderr and nothing is written or
// printed on stdout): a bad call, bad JSON, no `run` object, a missing `run.content` when there is no error, or any
// rule above. Needs only Node: it makes no network call and writes only the evidence files.

import { lstatSync, mkdirSync, readSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import process from 'node:process';

const MIB = 1024 * 1024;
const MAX_FILE = 20 * MIB;
const MAX_TOTAL = 100 * MIB;
const MAX_INPUT = 150 * MIB;
const PREFIX = 'EVIDENCE ';
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const EXTENSION = /\.(?:png|jpe?g|webp|txt|json|log)$/i;

class UsageError extends Error {}

function shorten(text, length = 80) {
  return text.length > length ? `${text.slice(0, length)}...` : text;
}

function parseArgs(argv) {
  const positional = [];
  for (const arg of argv) {
    if (arg.startsWith('-')) throw new UsageError(`unknown argument: ${arg}`);
    positional.push(arg);
  }
  if (positional.length < 1 || positional.length > 2 || positional[0] === '') {
    throw new UsageError('usage: aside-evidence.mjs <evidence dir> [<json file>]  (without a file the JSON is read from stdin)');
  }
  return { dir: positional[0], file: positional[1] ?? null };
}

function readFile(path) {
  let size;
  try {
    const info = statSync(path);
    if (!info.isFile()) throw new UsageError(`cannot read ${path}: not a file`);
    size = info.size;
  } catch (err) {
    if (err instanceof UsageError) throw err;
    throw new UsageError(`cannot read ${path}: ${err.code ?? err.message}`);
  }
  if (size > MAX_INPUT) throw new UsageError(`${path} is over the 150 MiB input limit`);
  try {
    return readFileSync(path);
  } catch (err) {
    throw new UsageError(`cannot read ${path}: ${err.code ?? err.message}`);
  }
}

function readStdin() {
  const chunks = [];
  const buffer = Buffer.alloc(MIB);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let total = 0;
  for (;;) {
    let size;
    try {
      size = readSync(0, buffer, 0, buffer.length, null);
    } catch (err) {
      if (err.code === 'EAGAIN') {
        Atomics.wait(pause, 0, 0, 5);
        continue;
      }
      if (err.code === 'EOF') break;
      throw err;
    }
    if (size === 0) break;
    total += size;
    if (total > MAX_INPUT) throw new UsageError('the input is over the 150 MiB limit');
    chunks.push(Buffer.from(buffer.subarray(0, size)));
  }
  return Buffer.concat(chunks);
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// An error is any truthy value, an empty object or list too; null, false, 0 and "" mean the run had none.
function hasError(error) {
  return Boolean(error);
}

// The run: {texts: [string], error: null | string | object}. Content items that are not text are ignored.
function parseRun(raw) {
  let data;
  try {
    data = JSON.parse(raw.toString('utf8').replace(/^﻿/, ''));
  } catch (err) {
    throw new UsageError(`the input is not valid JSON: ${err.message}`);
  }
  if (!isObject(data) || !isObject(data.run)) throw new UsageError('the JSON has no "run" object (is this `aside repl --json` output?)');
  const error = hasError(data.run.error) ? data.run.error : null;
  // A run that threw may carry no content: report its error (exit 1) instead of refusing the input.
  if (!Array.isArray(data.run.content)) {
    if (error !== null) return { texts: [], error };
    throw new UsageError('run.content is missing or is not a list');
  }
  const texts = [];
  for (const item of data.run.content) {
    if (!isObject(item)) throw new UsageError('run.content holds an item that is not an object');
    if (item.type !== 'text') continue;
    if (typeof item.text !== 'string') throw new UsageError('run.content holds a text item with no text');
    texts.push(item.text);
  }
  return { texts, error };
}

// Splits the text into the lines to print and the evidence entries: {name, payload}.
function splitLines(texts) {
  const text = [];
  const entries = [];
  for (const line of texts.join('\n').split('\n')) {
    if (!line.startsWith(PREFIX)) {
      text.push(line);
      continue;
    }
    const parts = (line.endsWith('\r') ? line.slice(0, -1) : line).split(' ');
    if (parts.length !== 3) {
      throw new UsageError(`an EVIDENCE line must read "EVIDENCE <name> <base64>" with single spaces: ${shorten(line, 60)}`);
    }
    entries.push({ name: parts[1], payload: parts[2] });
  }
  return { text, entries };
}

function checkName(name) {
  if (!NAME.test(name) || name.includes('..') || !EXTENSION.test(name)) {
    throw new UsageError(`"${shorten(name)}" is not a safe evidence name `
      + '(letters, digits, dot, dash and underscore, up to 100 characters, an extension of png, jpg, jpeg, webp, txt, json or log)');
  }
}

function decodedSize(name, payload) {
  if (payload === '') throw new UsageError(`${name}: the base64 payload is empty`);
  if (payload.length % 4 !== 0) throw new UsageError(`${name}: the payload is not valid base64 (its length is not a multiple of 4)`);
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return (payload.length / 4) * 3 - padding;
}

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return false;
    throw new UsageError(`cannot look at ${path}: ${err.code ?? err.message}`);
  }
}

// Every folder of the path below the working folder (and always the last one) must be a real folder, if it exists.
function checkFolder(dir) {
  const parts = dir.split(sep);
  const cwdParts = process.cwd().split(sep);
  let common = 0;
  while (common < parts.length && common < cwdParts.length && parts[common] === cwdParts[common]) common++;
  for (let i = Math.min(common, parts.length - 1) + 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join(sep) || sep;
    let info;
    try {
      info = lstatSync(path);
    } catch (err) {
      if (err.code === 'ENOENT') return;
      throw new UsageError(`cannot look at ${path}: ${err.code ?? err.message}`);
    }
    if (info.isSymbolicLink()) throw new UsageError(`${path} is a symlink; the evidence folder must be a real folder`);
    if (!info.isDirectory()) throw new UsageError(`${path} is not a folder`);
  }
}

// Checks every entry and returns [{name, data}]. Nothing is written here.
function validate(entries, dir) {
  const seen = new Set();
  let total = 0;
  entries.forEach(({ name, payload }) => {
    checkName(name);
    if (seen.has(name.toLowerCase())) throw new UsageError(`${name} is used twice`);
    seen.add(name.toLowerCase());
    if (exists(join(dir, name))) throw new UsageError(`${name} already exists in ${dir}; evidence is never overwritten`);
    const size = decodedSize(name, payload);
    if (size > MAX_FILE) throw new UsageError(`${name} is ${size} bytes, over the 20 MiB limit for one file`);
    total += size;
    if (total > MAX_TOTAL) throw new UsageError('the evidence is over the 100 MiB limit in total');
  });
  return entries.map(({ name, payload }) => {
    const data = Buffer.from(payload, 'base64');
    if (data.toString('base64') !== payload) throw new UsageError(`${name}: the payload is not valid base64`);
    return { name, data };
  });
}

function writeAll(files, dir) {
  const written = [];
  let attempting = null;
  try {
    mkdirSync(dir, { recursive: true });
    for (const { name, data } of files) {
      attempting = name;
      writeFileSync(join(dir, name), data, { flag: 'wx' });
      written.push(name);
      attempting = null;
    }
  } catch (err) {
    // A file that stopped part way is ours to remove too, unless it was somebody else's file that was in the way.
    const remove = attempting !== null && err.code !== 'EEXIST' ? [...written, attempting] : written;
    for (const name of remove) {
      try {
        unlinkSync(join(dir, name));
      } catch {
        // the file is already gone
      }
    }
    throw new UsageError(`cannot write the evidence in ${dir}: ${err.code ?? err.message}`);
  }
}

function describe(error) {
  return typeof error === 'string' ? error : JSON.stringify(error);
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    const { texts, error } = parseRun(opts.file === null ? readStdin() : readFile(opts.file));
    const { text, entries } = splitLines(texts);
    const dir = resolve(opts.dir);
    if (entries.length > 0) checkFolder(dir);
    const files = validate(entries, dir);
    if (files.length > 0) writeAll(files, dir);
    const printed = text.join('\n');
    if (printed !== '') process.stdout.write(printed.endsWith('\n') ? printed : `${printed}\n`);
    for (const { name, data } of files) process.stdout.write(`wrote ${name} (${data.length} bytes)\n`);
    if (error === null) return 0;
    process.stderr.write(`aside-evidence: the Aside run reported an error: ${describe(error)}\n`);
    return 1;
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    process.stderr.write(`aside-evidence: ${err.message}\n`);
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));

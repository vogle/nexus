#!/usr/bin/env node
// @ts-check
// Nexus session state: what a pack is doing in one Claude Code session.
//
//   state.mjs set [--session ID] --pack dev --stage build [--title TEXT]
//                 [--done N --total M --unit WORD] [--checks pass|fail|running|none]
//                 [--note TEXT] [--data DIR] [--project DIR]
//   state.mjs clear [--session ID] [--pack dev] [--data DIR] [--project DIR]
//   state.mjs show [--session ID] [--project DIR]
//   state.mjs list [--project DIR]
//   state.mjs install-statusline [--icons emoji|nerd] [--data DIR] [--dry-run] [--allow-outside]
//                 [--project DIR]
//   state.mjs uninstall-statusline [--dry-run] [--allow-outside] [--project DIR]
//   state.mjs attribution [--mode off|custom|default] [--commit TEXT] [--pr TEXT] [--scope local|project]
//                         [--dry-run] [--allow-outside] [--project DIR]
//
// The session is the CLAUDE_CODE_SESSION_ID environment variable when it is set
// and valid, else --session (required then). The id a skill embeds as
// ${CLAUDE_SESSION_ID} is fixed when the skill loads, so it is stale once the
// conversation continues in a new session; the variable is the live id.
//
// The project is --project, else the current folder. Skills pass the folder Claude
// Code fills in for ${CLAUDE_PROJECT_DIR}; the environment variable of that name is
// not read, because a shell can inherit a stale one.
//
// `set` writes <project>/.nexus/.local/state/<session>.json and, next to it,
// <session>.line: the status line's parts, one per line (see lineFile), so
// statusline.sh (run on every refresh) needs neither Node nor JSON parsing. The
// folder ignores itself through its own .gitignore.
//
// install-statusline replaces `statusLine` in .claude/settings.local.json with a
// shell command that runs the status line in effect now, unchanged, then
// statusline.sh. The replaced setting is kept in the same command, in a comment,
// so uninstall-statusline restores it and nothing else stores it.
//
// --data is a folder that outlives the skill folder (a plugin's data folder,
// whose path stays the same across plugin updates). install-statusline copies
// statusline.sh there and points the command at the copy; `set` replaces the copy
// when it differs from this script's statusline.sh, and ignores any error doing
// so; `clear` accepts --data and ignores it. A missing or empty --data (an
// `npx skills` install, where the shell fills in an empty value) points the
// command at the statusline.sh next to this script, and `set` copies nothing.
//
// Exit codes: 0 done or nothing to do, 1 a file could not be read or written,
// 2 usage error.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCHEMA_VERSION = 1;
const STALE_AFTER_S = 12 * 60 * 60;
const PRUNE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const TEXT_MAX = 200;
const SHOW_TITLE = 40;
const SHOW_NOTE = 40;
const SESSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const WORD_RE = /^[a-z][a-z0-9-]{0,31}$/;
const CHECKS = { pass: true, fail: true, running: true };
const ICON_SETS = ["emoji", "nerd"];
// Nerd Font glyphs live in the Private Use Areas.
const PUA_RE = /[\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u;
const STATUS_KEYS = ["padding", "refreshInterval", "hideVimModeIndicator"];
const WRAP_TAG = "# nexus-wrap:";
const WRAP_RE = /# nexus-wrap:([A-Za-z0-9_-]+)/;
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** @typedef {Record<string, any>} Json Parsed JSON read from a file. */
/** @typedef {{ done: number, total: number, unit: string }} Progress */
/**
 * What a pack is doing in one session, as stored in <session>.json.
 * @typedef {object} State
 * @property {number} schema_version
 * @property {string} pack
 * @property {string} stage
 * @property {string} [title]
 * @property {Progress} [progress]
 * @property {string} [checks] pass, fail or running
 * @property {string} [note]
 * @property {string} [branch]
 * @property {string} updated_at
 */
/**
 * The flags of one command line, by name without the dashes; dryRun and allowOutside are the two switches.
 * @typedef {object} Options
 * @property {string} [session]
 * @property {string} [pack]
 * @property {string} [stage]
 * @property {string} [title]
 * @property {string} [done]
 * @property {string} [total]
 * @property {string} [unit]
 * @property {string} [checks]
 * @property {string} [note]
 * @property {string} [project]
 * @property {string} [icons]
 * @property {string} [data]
 * @property {string} [mode]
 * @property {string} [commit]
 * @property {string} [pr]
 * @property {string} [scope]
 * @property {boolean} [dryRun]
 * @property {boolean} [allowOutside]
 */
/** @typedef {{ follow?: boolean }} WriteOptions */

class UsageError extends Error {}
class FileError extends Error {}

/** @param {unknown} error */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/** @param {unknown} error */
function errorCode(error) {
  return /** @type {NodeJS.ErrnoException} */ (error)?.code;
}

// ------------------------------------------------------------------ helpers

/**
 * @param {unknown} text
 * @param {number} [limit]
 */
function clean(text, limit = TEXT_MAX) {
  const printable = Array.from(String(text), (ch) => (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(ch) ? " " : ch));
  return printable.join("").split(/\s+/).filter(Boolean).join(" ").slice(0, limit);
}

/**
 * @param {string} text
 * @param {number} limit
 */
function short(text, limit) {
  const chars = Array.from(text);
  return chars.length <= limit ? text : chars.slice(0, limit - 1).join("") + "…";
}

/**
 * @param {string} folder
 * @returns {string | null}
 */
function gitBranch(folder) {
  try {
    const out = execFileSync("git", ["-C", folder, "symbolic-ref", "--short", "-q", "HEAD"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/** @param {string} root */
function localDir(root) {
  return path.join(root, ".nexus", ".local");
}

/**
 * @param {string} root
 * @param {string} session
 */
function statePaths(root, session) {
  const base = path.join(localDir(root), "state", session);
  return { json: `${base}.json`, line: `${base}.line` };
}

/**
 * @param {string} file
 * @returns {Json | null}
 */
function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw new FileError(`${file}: ${errorMessage(error)}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new FileError(`${file}: not valid JSON (${errorMessage(error)})`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new FileError(`${file}: not a JSON object`);
  return data;
}

// Write a file through a temporary file and a rename, keeping its mode. With
// follow, a symlink at `file` is kept and the file it points to is replaced
// (a settings file managed as a dotfile); without it, a symlink is replaced
// by a regular file and never followed.
/**
 * Moves `temp` over `target`. On Windows a rename onto a file that another process is replacing or has open fails for a
 * moment (EPERM, EACCES or EBUSY), where POSIX never does; the sessions of one project write the same state files at once,
 * so the move is tried again a few times before the error is given up.
 * @param {string} temp
 * @param {string} target
 */
function renameOver(temp, target) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(temp, target);
      return;
    } catch (error) {
      const code = errorCode(error);
      // Windows refuses a rename over a file another process holds open for a moment; POSIX fails at once, as before.
      if (process.platform !== "win32" || attempt >= 20 || (code !== "EPERM" && code !== "EACCES" && code !== "EBUSY")) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 + attempt * 5);
    }
  }
}

/**
 * @param {string} file
 * @param {string | Buffer} text
 * @param {WriteOptions} [options]
 */
function writeText(file, text, { follow = false } = {}) {
  let target = file;
  try {
    if (follow && fs.lstatSync(file).isSymbolicLink()) target = fs.realpathSync(file);
  } catch {
    // missing: written as a new file
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let mode = null;
  try {
    mode = fs.statSync(target).mode & 0o777;
  } catch {
    // new file
  }
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(temp, text, { encoding: "utf8", mode: mode ?? 0o644 });
    if (mode !== null) fs.chmodSync(temp, mode);
    renameOver(temp, target);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

/**
 * @param {string} file
 * @param {unknown} data
 * @param {number | string} [indent]
 * @param {WriteOptions} [options]
 */
function writeJson(file, data, indent = 2, options = {}) {
  writeText(file, JSON.stringify(data, null, indent) + "\n", options);
}

// The state folder, made safe to write and delete in: .nexus, .nexus/.local and
// .nexus/.local/state must be real folders, never symlinks, so a cloned
// repository cannot point them at a folder outside the project. Missing ones are
// created when `create` is set; otherwise null means there is no state folder.
/**
 * @param {string} root
 * @param {{ create?: boolean }} [options]
 * @returns {string | null}
 */
function stateDir(root, { create = false } = {}) {
  let folder = root;
  for (const part of [".nexus", ".local", "state"]) {
    folder = path.join(folder, part);
    /** @type {fs.Stats | null} */
    let stat = null;
    try {
      stat = fs.lstatSync(folder);
    } catch {
      if (!create) return null;
      try {
        fs.mkdirSync(folder);
        continue;
      } catch (error) {
        // Another session made it first: check what it made.
        if (errorCode(error) !== "EEXIST") throw error;
        stat = fs.lstatSync(folder);
      }
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new FileError(`${folder}: not a real folder (a symlink or a file); refusing to use it`);
    }
  }
  return folder;
}

/** @param {string} root */
function ensureLocal(root) {
  stateDir(root, { create: true });
  const ignore = path.join(localDir(root), ".gitignore");
  // Anything at that name (a file, a folder, a link, even one that leads nowhere) is left as it is. The `wx` flag alone
  // refuses a link on POSIX but, on Windows, creates the file the link points to.
  try {
    fs.lstatSync(ignore);
    return;
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
  try {
    fs.writeFileSync(ignore, "# Nexus local state; never committed.\n*\n", { flag: "wx" });
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
  }
}

const STATE_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(json|line)$/;

/**
 * @param {string | undefined} session
 * @returns {string | null}
 */
function checkSession(session) {
  if (!session || session.includes("$") || session.includes("{")) return null;
  if (!SESSION_RE.test(session)) throw new UsageError(`invalid session id: ${JSON.stringify(session)}`);
  return session;
}

// The session a command works on: the live id from the environment when it is
// set and valid (Claude Code sets it in the Bash tool's environment), else the
// --session value. `from` is "env" only when the environment id was used;
// `given` is the --session value it replaced, when that differs.
/** @returns {string | null} */
function liveSession() {
  const live = process.env.CLAUDE_CODE_SESSION_ID;
  return live && SESSION_RE.test(live) ? live : null;
}

/**
 * @param {Options} options
 * @returns {{ session: string | null, from: string, given?: string }}
 */
function resolveSession(options) {
  const live = liveSession();
  if (live === null) return { session: checkSession(options.session), from: "option" };
  /** @type {{ session: string | null, from: string, given?: string }} */
  const resolved = { session: live, from: "env" };
  if (options.session !== undefined && options.session !== live) resolved.given = options.session;
  return resolved;
}

/**
 * @param {string} name
 * @param {unknown} value
 * @returns {string}
 */
function checkWord(name, value) {
  if (typeof value !== "string" || !WORD_RE.test(value)) {
    throw new UsageError(`invalid ${name}: ${JSON.stringify(value)} (lowercase letters, digits and '-')`);
  }
  return value;
}

/** @param {Options} options */
function projectDir(options) {
  return path.resolve(options.project || process.cwd());
}

// ------------------------------------------------------------------ state

/**
 * @param {string} file
 * @returns {State | null}
 */
function loadState(file) {
  try {
    const data = readJson(file);
    return data && typeof data.pack === "string" && typeof data.stage === "string" ? /** @type {State} */ (data) : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} name
 * @param {string | undefined} value
 * @returns {number | undefined}
 */
function integer(name, value) {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new UsageError(`${name} must be a whole number`);
  return Number(value);
}

/**
 * @param {Options} options
 * @returns {Progress | null}
 */
function progressOf(options) {
  const done = integer("--done", options.done);
  const total = integer("--total", options.total);
  const given = [done, total, options.unit].filter((value) => value !== undefined).length;
  if (given === 0) return null;
  if (given !== 3) throw new UsageError("--done, --total and --unit go together");
  if (/** @type {number} */ (total) < 1 || /** @type {number} */ (done) > /** @type {number} */ (total)) throw new UsageError("--done must be between 0 and --total, and --total at least 1");
  return { done: /** @type {number} */ (done), total: /** @type {number} */ (total), unit: checkWord("unit", options.unit) };
}

/**
 * @param {State | null} old
 * @param {Options} options
 * @param {string | null} branch
 * @returns {State}
 */
function buildState(old, options, branch) {
  const state = /** @type {State} */ ({
    schema_version: SCHEMA_VERSION, pack: checkWord("pack", options.pack), stage: checkWord("stage", options.stage),
  });
  if (old && old.pack === state.pack) {
    const keep = old.stage === state.stage ? ["title", "progress", "checks", "note"] : ["title"];
    for (const key of keep) if (key in old) /** @type {Json} */ (state)[key] = /** @type {Json} */ (old)[key];
  }
  for (const key of /** @type {Array<"title" | "note">} */ (["title", "note"])) {
    if (options[key] === undefined) continue;
    const text = clean(options[key]);
    if (text) state[key] = text;
    else delete state[key];
  }
  const progress = progressOf(options);
  if (progress) state.progress = progress;
  if (options.checks !== undefined) {
    if (options.checks === "none") delete state.checks;
    else if (options.checks in CHECKS) state.checks = options.checks;
    else throw new UsageError("--checks is pass, fail, running or none");
  }
  if (branch) state.branch = branch;
  state.updated_at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  return state;
}

// The progress part, such as "2/5 slices", or "" when there is none.
/** @param {State} state */
function progressText(state) {
  const progress = state.progress;
  if (progress && Number.isInteger(progress.done) && Number.isInteger(progress.total) && WORD_RE.test(progress.unit || "")) {
    return `${progress.done}/${progress.total} ${progress.unit}`;
  }
  return "";
}

// Eight lines for statusline.sh, one value each: expiry (epoch seconds), branch,
// check result (pass, fail, running or empty), PACK and STAGE in capitals, title
// (cleaned and shortened), progress ("2/5 slices" or empty), note (cleaned and
// shortened). Colors and icons are statusline.sh's, so they can change without
// new state.
/** @param {State} state */
function lineFile(state) {
  const expires = Math.floor(Date.parse(state.updated_at) / 1000) + STALE_AFTER_S;
  const checks = state.checks !== undefined && state.checks in CHECKS ? state.checks : "";
  const title = state.title ? short(clean(state.title), SHOW_TITLE) : "";
  const note = state.note ? short(clean(state.note), SHOW_NOTE) : "";
  const values = [expires, state.branch || "", checks, state.pack.toUpperCase(), state.stage.toUpperCase(), title, progressText(state), note];
  return values.join("\n") + "\n";
}

/** @param {string} root */
function prune(root) {
  const folder = stateDir(root);
  if (!folder) return;
  const cutoff = Date.now() - PRUNE_AFTER_MS;
  for (const name of fs.readdirSync(folder)) {
    if (!STATE_FILE_RE.test(name)) continue;
    try {
      const file = path.join(folder, name);
      const stat = fs.lstatSync(file);
      if (stat.isFile() && stat.mtimeMs < cutoff) fs.rmSync(file, { force: true });
    } catch {
      // another session removed it
    }
  }
}

// The status line copy in the --data folder, or null when --data is missing or empty.
/**
 * @param {Options} options
 * @returns {string | null}
 */
function statuslineCopy(options) {
  return options.data ? path.join(path.resolve(options.data), "statusline.sh") : null;
}

// Bring an existing copy in line with this script's statusline.sh. Only a regular
// file is replaced, never followed or created; a failure leaves the old copy.
/** @param {Options} options */
function refreshCopy(options) {
  const copy = statuslineCopy(options);
  if (!copy) return;
  try {
    if (!fs.lstatSync(copy).isFile()) return;
    const source = fs.readFileSync(path.join(HERE, "statusline.sh"));
    if (!source.equals(fs.readFileSync(copy))) writeText(copy, source);
  } catch {
    // missing or unwritable: the status line keeps the old copy
  }
}

/** @param {Options} options */
function cmdSet(options) {
  const { session } = resolveSession(options);
  if (session === null) {
    console.log("nexus state: no session id (not Claude Code); nothing recorded");
    return 0;
  }
  const root = projectDir(options);
  ensureLocal(root);
  const files = statePaths(root, session);
  const state = buildState(loadState(files.json), options, gitBranch(root));
  refreshCopy(options);
  writeJson(files.json, state);
  writeText(files.line, lineFile(state));
  prune(root);
  return 0;
}

/** @param {Options} options */
function cmdClear(options) {
  const { session } = resolveSession(options);
  if (session === null) return 0;
  const root = projectDir(options);
  if (!stateDir(root)) return 0;
  const files = statePaths(root, session);
  const state = loadState(files.json);
  if (options.pack === undefined || (state && state.pack === options.pack)) {
    fs.rmSync(files.json, { force: true });
    fs.rmSync(files.line, { force: true });
  }
  return 0;
}

/** @param {Options} options */
function cmdShow(options) {
  const { session, from, given } = resolveSession(options);
  if (session === null) return 0;
  const root = projectDir(options);
  if (!stateDir(root)) return 0;
  const state = loadState(statePaths(root, session).json);
  if (state) {
    const note = given === undefined ? {} : { session_from: from, session_given: given };
    console.log(JSON.stringify({ ...state, ...note }));
  }
  return 0;
}

/** @param {Options} options */
function cmdList(options) {
  const folder = stateDir(projectDir(options));
  if (!folder) return 0;
  const names = fs.readdirSync(folder).filter((name) => STATE_FILE_RE.test(name) && name.endsWith(".json"));
  /** @type {Array<State & { session: string, age_minutes: number, this_session?: boolean }>} */
  const rows = [];
  const live = liveSession();
  for (const name of names) {
    const state = loadState(path.join(folder, name));
    const updated = state ? Date.parse(state.updated_at) : NaN;
    if (state && !Number.isNaN(updated)) {
      const session = name.slice(0, -5);
      const row = { ...state, session, age_minutes: Math.floor((Date.now() - updated) / 60000) };
      rows.push(live === session ? { ...row, this_session: true } : row);
    }
  }
  rows.sort((a, b) => a.age_minutes - b.age_minutes);
  for (const row of rows) console.log(JSON.stringify(row));
  return 0;
}

// ------------------------------------------------------------------ status line

function userSettings() {
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  return path.join(base, "settings.json");
}

/**
 * @param {string} root
 * @returns {Array<[string, string]>}
 */
function settingsFiles(root) {
  return [
    ["local", path.join(root, ".claude", "settings.local.json")],
    ["project", path.join(root, ".claude", "settings.json")],
    ["user", userSettings()],
  ];
}

/**
 * @param {string} root
 * @returns {[string, Json] | [null, null]}
 */
function effectiveStatus(root) {
  for (const [source, file] of settingsFiles(root)) {
    const data = readJson(file);
    if (data && data.statusLine && typeof data.statusLine === "object") return [source, data.statusLine];
  }
  return [null, null];
}

/** @param {unknown} text */
function shQuote(text) {
  return `'${String(text).replace(/'/g, "'\\''")}'`;
}

/**
 * @param {Json | null} wrap
 * @param {string | null} source
 */
function encodeWrap(wrap, source) {
  return Buffer.from(JSON.stringify({ wrap, source }), "utf8").toString("base64url");
}

/**
 * @param {unknown} command
 * @returns {Json | null}
 */
function decodeWrap(command) {
  const match = typeof command === "string" ? WRAP_RE.exec(command) : null;
  if (!match) return null;
  try {
    const data = JSON.parse(Buffer.from(/** @type {string} */ (match[1]), "base64url").toString("utf8"));
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

// Whether the status line being wrapped already draws Nerd Font glyphs: in its
// command, or in a script file the command names.
/**
 * @param {Json | null} wrap
 * @param {string} root
 */
function usesNerdFont(wrap, root) {
  const command = wrap && typeof wrap.command === "string" ? wrap.command : "";
  if (PUA_RE.test(command)) return true;
  for (const raw of command.split(/\s+/)) {
    const token = raw.replace(/^["']|["';]$/g, "")
      .replace(/^~(?=\/)/, os.homedir())
      .replace(/\$\{?HOME\}?/g, os.homedir())
      .replace(/\$\{?CLAUDE_PROJECT_DIR\}?/g, root);
    if (!token.includes("/")) continue;
    try {
      const stat = fs.statSync(token);
      if (stat.isFile() && stat.size < 1024 * 1024 && PUA_RE.test(fs.readFileSync(token, "utf8"))) return true;
    } catch {
      // not a readable file
    }
  }
  return false;
}

/** @param {string | undefined} command */
function iconsOf(command) {
  const match = /^nexus_icons='(emoji|nerd)'$/m.exec(command || "");
  return match ? match[1] : "emoji";
}

/**
 * @param {string} root
 * @param {Json | null} wrap
 * @param {string | null} source
 * @param {string} icons
 * @param {string} script
 */
function installCommand(root, wrap, source, icons, script) {
  const wrapped = wrap && typeof wrap.command === "string" && wrap.command.trim() ? wrap.command : null;
  const lines = ["input=$(cat)"];
  if (wrapped) lines.push(`printf '%s' "$input" | {`, wrapped, "}");
  // statusline.sh is sourced, not run: one shell process less on every refresh.
  lines.push(
    `nexus_project=${shQuote(root)}`,
    `nexus_icons='${icons}'`,
    `S=${shQuote(script)}`,
    `[ -f "$S" ] && . "$S" 2>/dev/null`,
    "true",
    `${WRAP_TAG}${encodeWrap(wrap, source)}`,
  );
  return lines.join("\n");
}

/**
 * @param {string} file
 * @returns {number | string}
 */
function indentOf(file) {
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n").slice(1)) {
      const width = line.length - line.trimStart().length;
      if (line.trim() && width) return line.startsWith("\t") ? "\t" : width;
    }
  } catch {
    // missing file
  }
  return 2;
}

/**
 * @param {Json | null | undefined} status
 * @returns {status is Json}
 */
function isOurs(status) {
  return Boolean(status && typeof status.command === "string" && WRAP_RE.test(status.command));
}

// Where a write to the settings file really lands, following a symlinked file or
// a symlinked .claude folder: null when that is the path itself.
/**
 * @param {string} file
 * @returns {string | null}
 */
function settingsTarget(file) {
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    try {
      real = path.join(fs.realpathSync(path.dirname(file)), path.basename(file));
    } catch {
      return null;
    }
  }
  return real === path.resolve(file) ? null : real;
}

/**
 * @param {string} file
 * @param {string} root
 */
function insideProject(file, root) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    realRoot = path.resolve(root);
  }
  const relative = path.relative(realRoot, file);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

// A settings file that leads outside the project (a dotfile link, or a link a
// cloned repository planted) is written only with --allow-outside, which
// /nexus setup passes after the user confirms the target.
/**
 * @param {string} file
 * @param {string} root
 * @param {Options} options
 */
function checkSettingsWrite(file, root, options) {
  const target = settingsTarget(file);
  if (target && !insideProject(target, root) && !options.allowOutside) {
    throw new FileError(`${file} leads to ${target}, outside the project; run again with --allow-outside to write there`);
  }
}

/**
 * @param {string} action
 * @param {Json} change
 * @param {boolean | undefined} dryRun
 * @param {string} root
 */
function report(action, change, dryRun, root) {
  const target = change.settings ? settingsTarget(change.settings) : null;
  const extra = target ? { settings_target: target, outside_project: !insideProject(target, root) } : {};
  console.log(JSON.stringify({ action, dry_run: dryRun, ...change, ...extra }, null, 2));
}

/** @param {string | undefined} value */
function checkIcons(value) {
  if (value !== undefined && !ICON_SETS.includes(value)) throw new UsageError("--icons is emoji or nerd");
  return value;
}

/** @param {Options} options */
function cmdInstall(options) {
  const root = projectDir(options);
  const asked = checkIcons(options.icons);
  const localFile = settingsFiles(root)[0][1];
  const local = readJson(localFile) || {};
  const [source, current] = effectiveStatus(root);
  if (isOurs(current)) {
    const icons = iconsOf(current.command);
    if (!asked || asked === icons || !isOurs(local.statusLine)) {
      report("already-installed", { settings: localFile, icons }, options.dryRun, root);
      return 0;
    }
    const command = /^nexus_icons=/m.test(current.command)
      ? current.command.replace(/^nexus_icons='(emoji|nerd)'$/m, `nexus_icons='${asked}'`)
      : current.command.replace(/^(nexus_project=.*)$/m, `$1\nnexus_icons='${asked}'`);
    const status = { ...local.statusLine, command };
    if (!options.dryRun) checkSettingsWrite(localFile, root, options);
    if (!options.dryRun) writeJson(localFile, { ...local, statusLine: status }, indentOf(localFile), { follow: true });
    report("icons-changed", { settings: localFile, icons: asked, was: icons }, options.dryRun, root);
    return 0;
  }
  const suggested = usesNerdFont(current, root) ? "nerd" : "emoji";
  const icons = asked || suggested;
  const copy = statuslineCopy(options);
  const script = copy || path.join(HERE, "statusline.sh");
  /** @type {Json} */
  const status = { type: "command", command: installCommand(root, current, source, icons, script) };
  for (const key of STATUS_KEYS) if (current && key in current) status[key] = current[key];
  if (!options.dryRun) {
    checkSettingsWrite(localFile, root, options);
    // writeText replaces a symlink at the copy with a regular file; it never follows it.
    if (copy) writeText(copy, fs.readFileSync(path.join(HERE, "statusline.sh")));
    writeJson(localFile, { ...local, statusLine: status }, indentOf(localFile), { follow: true });
  }
  report("install", {
    settings: localFile, icons, suggested_icons: suggested, statusLine: status, wraps: current, wraps_from: source,
    ...(copy ? { statusline_copy: copy } : {}),
  }, options.dryRun, root);
  return 0;
}

/** @param {Options} options */
function cmdUninstall(options) {
  const root = projectDir(options);
  const localFile = settingsFiles(root)[0][1];
  const local = readJson(localFile) || {};
  if (!isOurs(local.statusLine)) {
    report("not-installed", { settings: localFile }, options.dryRun, root);
    return 0;
  }
  const saved = decodeWrap(local.statusLine.command) || {};
  const next = { ...local };
  if (saved.source === "local" && saved.wrap && typeof saved.wrap === "object") next.statusLine = saved.wrap;
  else delete next.statusLine;
  if (!options.dryRun) {
    checkSettingsWrite(localFile, root, options);
    writeJson(localFile, next, indentOf(localFile), { follow: true });
  }
  report("uninstall", { settings: localFile, statusLine: next.statusLine ?? null }, options.dryRun, root);
  return 0;
}

// attribution reads or writes only the `attribution` key of a project settings
// file: the text Claude Code adds to commits and pull requests. Without --mode it
// reports the key in each settings file, and the deprecated `includeCoAuthoredBy`
// that older settings hide the text with. `off` writes the object form with empty
// texts, which older Claude Code versions also read (they skip a whole file that
// holds `attribution: false`).
const ATTRIBUTION_MODES = ["off", "custom", "default"];
/** @type {Record<string, number>} */
const ATTRIBUTION_SCOPES = { local: 0, project: 1 };

/**
 * @param {Options} options
 * @returns {Json | undefined}
 */
function attributionValue(options) {
  const texts = { commit: options.commit, pr: options.pr };
  const given = Object.fromEntries(Object.entries(texts).filter(([, text]) => text !== undefined));
  if (options.mode !== "custom" && Object.keys(given).length) throw new UsageError("--commit and --pr go with --mode custom");
  if (options.mode === "off") return { commit: "", pr: "", sessionUrl: false };
  if (options.mode === "custom") {
    if (!Object.keys(given).length) throw new UsageError("--mode custom needs --commit, --pr or both");
    return given;
  }
  return undefined;
}

/** @param {Options} options */
function cmdAttribution(options) {
  const root = projectDir(options);
  if (options.mode !== undefined && !ATTRIBUTION_MODES.includes(options.mode)) {
    throw new UsageError("--mode is off, custom or default");
  }
  const scope = options.scope ?? "local";
  if (!(scope in ATTRIBUTION_SCOPES)) throw new UsageError("--scope is local or project");
  if (options.mode === undefined && (options.commit !== undefined || options.pr !== undefined)) {
    throw new UsageError("--commit and --pr go with --mode custom");
  }
  const files = settingsFiles(root);
  /** @type {Array<[string, Json]>} */
  const read = files.map(([source, file]) => [source, readJson(file) || {}]);
  const current = Object.fromEntries(read.map(([source, data]) => [source, data.attribution ?? null]));
  const legacy = Object.fromEntries(read.map(([source, data]) => [source, data.includeCoAuthoredBy ?? null]));
  if (options.mode === undefined) {
    console.log(JSON.stringify({ action: "show", current, legacy }, null, 2));
    return 0;
  }
  const value = attributionValue(options);
  const file = files[ATTRIBUTION_SCOPES[scope]][1];
  const data = readJson(file) || {};
  const had = Object.hasOwn(data, "attribution");
  const was = had ? data.attribution : null;
  const next = { ...data };
  if (value === undefined) delete next.attribution;
  else next.attribution = value;
  const action = value !== undefined ? "set" : had ? "remove" : "unchanged";
  if (!options.dryRun && action !== "unchanged") {
    checkSettingsWrite(file, root, options);
    writeJson(file, next, indentOf(file), { follow: true });
  }
  report(action, { settings: file, attribution: value ?? null, was, current, legacy }, options.dryRun, root);
  return 0;
}

// ------------------------------------------------------------------ main

const VALUE_FLAGS = new Set([
  "session", "pack", "stage", "title", "done", "total", "unit", "checks", "note", "project", "icons", "data",
  "mode", "commit", "pr", "scope",
]);
/** @type {Record<string, string[]>} */
const ALLOWED = {
  set: ["session", "pack", "stage", "title", "done", "total", "unit", "checks", "note", "project", "data"],
  clear: ["session", "pack", "project", "data"],
  show: ["session", "project"],
  list: ["project"],
  "install-statusline": ["project", "dryRun", "icons", "allowOutside", "data"],
  "uninstall-statusline": ["project", "dryRun", "allowOutside"],
  attribution: ["project", "dryRun", "allowOutside", "mode", "commit", "pr", "scope"],
};
/** @type {Record<string, string[]>} */
const REQUIRED = { set: ["session", "pack", "stage"], clear: ["session"], show: ["session"] };
/** @type {Record<string, (options: Options) => number>} */
const COMMANDS = {
  set: cmdSet, clear: cmdClear, show: cmdShow, list: cmdList,
  "install-statusline": cmdInstall, "uninstall-statusline": cmdUninstall, attribution: cmdAttribution,
};

/**
 * @param {string[]} argv
 * @returns {[string, Options]}
 */
export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (command === undefined || !(command in COMMANDS)) throw new UsageError(`unknown command: ${command ?? "(none)"}; use ${Object.keys(COMMANDS).join(", ")}`);
  /** @type {Json} */
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    const flag = /** @type {string} */ (rest[i]);
    if (flag === "--dry-run" || flag === "--allow-outside") {
      options[flag === "--dry-run" ? "dryRun" : "allowOutside"] = true;
      continue;
    }
    const name = flag.startsWith("--") ? flag.slice(2) : "";
    if (!VALUE_FLAGS.has(name) || i + 1 >= rest.length) throw new UsageError(`unexpected argument: ${flag}`);
    options[name] = rest[(i += 1)];
  }
  for (const name of Object.keys(options)) {
    if (!(ALLOWED[command] ?? []).includes(name)) throw new UsageError(`${command} does not take --${name}`);
  }
  for (const name of REQUIRED[command] || []) {
    if (name === "session" && liveSession() !== null) continue;
    if (options[name] === undefined) throw new UsageError(`${command} needs --${name}`);
  }
  options.dryRun = Boolean(options.dryRun);
  return [command, /** @type {Options} */ (options)];
}

/** @param {string[]} argv */
function main(argv) {
  try {
    const [command, options] = parseArgs(argv);
    return /** @type {(options: Options) => number} */ (COMMANDS[command])(options);
  } catch (error) {
    console.error(`nexus state: ${errorMessage(error)}`);
    return error instanceof UsageError ? 2 : 1;
  }
}

// True when this file is the program being run, not imported. An argv[1] that is not a file (`node -e`, a REPL,
// a path that vanished) means it is not.
function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) {
  process.exitCode = main(process.argv.slice(2));
}

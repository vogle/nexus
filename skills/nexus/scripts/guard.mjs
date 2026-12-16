#!/usr/bin/env node
// @ts-check
// Nexus guard: a Claude Code PreToolUse hook (see references/guard.md).
// Asks before an edit to a protected path or a file that configures the
// project's checks, and denies git commands that skip checks or force a push.
// It catches mistakes; it is not a sandbox. Any input it cannot read gets no
// decision, so Claude Code's normal permission flow runs.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** @typedef {"ask" | "deny"} Decision */
/** @typedef {{ file_path?: unknown, notebook_path?: unknown, command?: unknown }} ToolInput */
/** @typedef {{ cwd?: unknown, tool_name?: unknown, tool_input?: unknown }} Payload */

const FILE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const DEFAULT_PROTECTED = [".env", ".env.*", "**/*secret*", "**/*.pem", "**/*.key"];

// Files that configure or run the project's checks. A name pattern matches at any depth.
const GATE_PATHS = [/^\.nexus\/[^/]+\.yaml$/i, /^REVIEW\.md$/i, /^\.github\/workflows\//i, /^\.githooks\//i,
  /^\.husky\//i, /^\.git\/hooks\//i, /^\.git\/config$/i];
const GATE_NAMES = [/^\.gitlab-ci\.ya?ml$/i, /^\.pre-commit-config\.ya?ml$/i, /^lefthook\.ya?ml$/i,
  /^\.eslintrc(\..+)?$/i, /^eslint\.config\.[cm]?[jt]s$/i, /^\.prettierrc(\..+)?$/i, /^prettier\.config\.[cm]?[jt]s$/i,
  /^\.stylelintrc(\..+)?$/i, /^tsconfig(\..+)?\.json$/i, /^biome\.jsonc?$/i, /^\.?ruff\.toml$/i, /^\.flake8$/i,
  /^mypy\.ini$/i, /^pytest\.ini$/i, /^jest\.config\.[cm]?[jt]s$/i, /^vitest\.config\.[cm]?[jt]s$/i,
  /^\.golangci\.ya?ml$/i, /^\.?clippy\.toml$/i, /^\.rubocop\.yml$/i, /^\.swiftlint\.yml$/i];

class Unreadable extends Error {}

/**
 * @param {Decision} decision
 * @param {string} reason
 */
function decide(decision, reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: reason },
  }));
}

// ---- protected patterns ---------------------------------------------------

// A gitignore-style reading: a leading "/" or a "/" inside anchors the pattern at the root,
// a trailing "/" means a folder, "**" crosses folders, "[...]" is a set. Case is ignored,
// since macOS and Windows file systems usually ignore it too.
/** @param {string} pattern */
function globToRegex(pattern) {
  let p = pattern.trim().replace(/\/+$/, "");
  const anchored = p.includes("/");
  p = p.replace(/^\/+/, "");
  let out = "";
  for (let i = 0; i < p.length; i += 1) {
    const c = p[i];
    const close = c === "[" ? p.indexOf("]", i + 2) : -1;
    if (c === "*" && p[i + 1] === "*") {
      const slash = p[i + 2] === "/";
      out += slash ? "(?:.*/)?" : ".*";
      i += slash ? 2 : 1;
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (close > 0) {
      const set = p.slice(i + 1, close).replace(/^!/, "^").replace(/\\/g, "\\\\");
      out += `[${set}]`;
      i = close;
    } else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${anchored ? "" : "(?:.*/)?"}${out}(?:/.*)?$`, "i");
}

/** @param {string} value */
function unquote(value) {
  const v = value.trim();
  if (v.startsWith('"')) return v.slice(1, v.indexOf('"', 1));
  if (v.startsWith("'")) return v.slice(1, v.indexOf("'", 1));
  return v.replace(/\s+#.*$/, "").trim();
}

/**
 * Reads the `protected` list of .nexus/project.yaml; the defaults when the file or key is missing.
 * @param {string} root
 * @returns {string[]}
 */
function protectedPatterns(root) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, ".nexus", "project.yaml"), "utf8");
  } catch (error) {
    const failure = /** @type {NodeJS.ErrnoException} */ (error);
    if (failure.code === "ENOENT") return DEFAULT_PROTECTED;
    throw new Unreadable(failure.message);
  }
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^protected\s*:/.test(line));
  if (start < 0) return DEFAULT_PROTECTED;
  const flow = (lines[start] ?? "").match(/^protected\s*:\s*\[(.*)\]/);
  if (flow) return (flow[1] ?? "").split(",").map(unquote).filter(Boolean);
  /** @type {string[]} */
  const patterns = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    const item = line.match(/^\s*-\s+(.+)$/);
    if (!item) break;
    patterns.push(unquote(item[1] ?? ""));
  }
  return patterns.filter(Boolean);
}

// ---- file paths -----------------------------------------------------------

/** @param {string} p */
function exists(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * The real path of p, following links, also a link whose target does not exist yet.
 * @param {string} p
 * @param {number} [depth]
 * @returns {string}
 */
function realish(p, depth = 0) {
  try {
    return fs.realpathSync(p);
  } catch {
    try {
      if (depth < 8 && fs.lstatSync(p).isSymbolicLink()) {
        return realish(path.resolve(path.dirname(p), fs.readlinkSync(p)), depth + 1);
      }
    } catch {
      // Not there at all: resolve the parent instead.
    }
    const parent = path.dirname(p);
    return parent === p ? p : path.join(realish(parent, depth), path.basename(p));
  }
}

// The roots a path is checked against: the folder Claude Code was started in (else cwd), and,
// when Claude moved into a worktree or nested repository inside it, the nearest folder holding
// .git above cwd. A path is checked against each root that holds it; paths outside the project
// get no decision.
/**
 * @param {string} cwd
 * @returns {string[]}
 */
function projectRoots(cwd) {
  const project = realish(process.env.CLAUDE_PROJECT_DIR ? path.resolve(process.env.CLAUDE_PROJECT_DIR) : cwd);
  const here = realish(cwd);
  const roots = [project];
  if (!path.relative(project, here).startsWith("..")) {
    for (let dir = here; dir !== project && path.dirname(dir) !== dir; dir = path.dirname(dir)) {
      if (exists(path.join(dir, ".git"))) {
        roots.push(dir);
        break;
      }
    }
  }
  return [...new Set(roots.map((root) => realish(root)))];
}

/**
 * @param {string} root
 * @param {string} p
 * @returns {string | null}
 */
function relativeIn(root, p) {
  const rel = path.relative(root, p).split(path.sep).join("/");
  return rel === "" || rel === ".." || rel.startsWith("../") || path.isAbsolute(rel) ? null : rel;
}

/**
 * The reason to ask about a path under one root, or null.
 * @param {string} root
 * @param {string[]} paths
 * @returns {string | null}
 */
function askReason(root, paths) {
  const rels = /** @type {string[]} */ ([...new Set(paths.map((p) => relativeIn(root, p)).filter(Boolean))]);
  if (rels.length === 0) return null;
  for (const pattern of protectedPatterns(root)) {
    const hit = rels.find((rel) => globToRegex(pattern).test(rel));
    if (hit) return `Nexus guard: \`${hit}\` matches the protected pattern \`${pattern}\`; confirm this edit.`;
  }
  const gate = rels.find((rel) => GATE_PATHS.some((re) => re.test(rel))
    || GATE_NAMES.some((re) => re.test(rel.split("/").pop() ?? "")));
  return gate ? `Nexus guard: \`${gate}\` configures the project's checks; confirm this edit.` : null;
}

/**
 * @param {ToolInput} input
 * @param {string} cwd
 */
function checkFile(input, cwd) {
  const raw = input.file_path ?? input.notebook_path;
  if (typeof raw !== "string" || raw === "") return;
  const abs = path.resolve(cwd, raw);
  const paths = [path.join(realish(path.dirname(abs)), path.basename(abs)), realish(abs)];
  for (const root of projectRoots(cwd)) {
    const reason = askReason(root, paths);
    if (reason) {
      decide("ask", reason);
      return;
    }
  }
}

// ---- shell commands -------------------------------------------------------

// Splits a shell command into simple commands, each a list of words. Quoted text stays one
// word; redirections and their targets are dropped.
/**
 * @param {string} command
 * @returns {string[][]}
 */
function simpleCommands(command) {
  /** @type {string[][]} */
  const commands = [];
  /** @type {string[]} */
  let words = [];
  /** @type {string | null} */
  let word = null;
  let dropNext = false;
  const endWord = () => {
    if (word !== null && !dropNext) words.push(word);
    if (word !== null) dropNext = false;
    word = null;
  };
  const endCommand = () => {
    endWord();
    dropNext = false;
    if (words.length) commands.push(words);
    words = [];
  };
  for (let i = 0; i < command.length; i += 1) {
    const c = /** @type {string} */ (command[i]);
    if (c === "'") {
      const close = command.indexOf("'", i + 1);
      const end = close < 0 ? command.length : close;
      word = (word ?? "") + command.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let j = i + 1;
      let text = "";
      for (; j < command.length && command[j] !== '"'; j += 1) {
        if (command[j] === "\\" && j + 1 < command.length) j += 1;
        text += command[j];
      }
      word = (word ?? "") + text;
      i = j;
    } else if (c === "\\" && i + 1 < command.length) {
      word = (word ?? "") + command[i + 1];
      i += 1;
    } else if (c === ">" || c === "<") {
      if (word !== null && /^\d+$/.test(word)) word = null;
      endWord();
      let j = i + 1;
      while (j < command.length && ">|".includes(/** @type {string} */ (command[j]))) j += 1;
      if (command[j] === "&") {
        j += 1;
        while (j < command.length && /[\d-]/.test(/** @type {string} */ (command[j]))) j += 1;
      } else dropNext = true;
      i = j - 1;
    } else if (";&|()`\n".includes(c)) {
      endCommand();
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word = (word ?? "") + c;
    }
  }
  endCommand();
  return commands;
}

const KEYWORDS = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "{", "}", "!"]);
const WRAPPERS = new Set(["sudo", "doas", "env", "command", "builtin", "exec", "time", "nohup", "nice", "ionice",
  "timeout", "stdbuf", "xargs"]);
const WRAPPER_VALUE_OPTIONS = new Set(["-a", "-u", "-g", "-n", "-p", "-s", "-c", "-C", "-D", "-P", "-I", "-L", "-k"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);

/**
 * Index of the command word after keywords, assignments and wrappers with their options.
 * @param {string[]} words
 */
function commandStart(words) {
  let i = 0;
  let wrapped = false;
  while (i < words.length) {
    const w = /** @type {string} */ (words[i]);
    if (KEYWORDS.has(w) || WRAPPERS.has(path.basename(w))) {
      wrapped = wrapped || WRAPPERS.has(path.basename(w));
      i += 1;
    } else if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) i += 1;
    else if (wrapped && w.startsWith("-")) i += WRAPPER_VALUE_OPTIONS.has(w) ? 2 : 1;
    else if (wrapped && /^\d+(\.\d+)?[smhd]?$/.test(w)) i += 1;
    else break;
  }
  return i;
}

const EXPORTS = new Set(["export", "declare", "typeset"]);

/**
 * @param {string[]} words
 * @param {number} start
 */
function envSetsHooksPath(words, start) {
  const assigned = EXPORTS.has(words[start] ?? "") ? words : words.slice(0, start);
  return assigned.some((w) => /^GIT_CONFIG_KEY_\d+=core\.hookspath$/i.test(w)
    || (/^GIT_CONFIG_PARAMETERS=/.test(w) && /core\.hookspath/i.test(w)));
}

// A long option `name` (without "=value") that git would read as `full`: git accepts a unique prefix.
/**
 * @param {string} name
 * @param {string} full
 * @param {number} min
 */
const abbreviates = (name, full, min) => name.length >= min && full.startsWith(name);
const VALUE_OPTIONS = new Set(["-m", "--message", "-F", "--file", "-c", "-C", "--reuse-message", "--reedit-message",
  "-t", "--template", "--author", "--date", "--fixup", "--squash", "--trailer", "--cleanup", "-o", "--push-option",
  "--repo", "--receive-pack", "--exec"]);

// Short options that take a value: attached (`-mdone`) or, for the `next` ones, the next word.
/** @type {Record<string, { any: string, next: string }>} */
const SHORT_VALUES = { commit: { any: "mFcCtuS", next: "mFcCt" }, push: { any: "o", next: "o" } };

/**
 * True when a short-option cluster ends in a value letter that takes the next word.
 * @param {string} word
 * @param {string} sub
 */
function clusterTakesNext(word, sub) {
  const values = SHORT_VALUES[sub];
  if (!values || !/^-[A-Za-z0-9]{2,}$/.test(word)) return false;
  const letters = word.slice(1);
  const first = [...letters].findIndex((ch) => values.any.includes(ch));
  return first === letters.length - 1 && values.next.includes(letters[first] ?? "");
}

/**
 * The words of a git subcommand without the values of value options: `options` up to "--",
 * and `operands`, every word after "--" (never read as options).
 * @param {string} sub
 * @param {string[]} args
 * @returns {{ options: string[], operands: string[] }}
 */
function gitWords(sub, args) {
  /** @type {string[]} */
  const options = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = /** @type {string} */ (args[i]);
    if (arg === "--") return { options, operands: args.slice(i + 1) };
    options.push(arg);
    if (VALUE_OPTIONS.has(arg) || clusterTakesNext(arg, sub)) i += 1;
  }
  return { options, operands: [] };
}

/**
 * True when a short-option cluster sets `flag`; a letter in `takesValue` ends the cluster.
 * @param {string} word
 * @param {string} flag
 * @param {string} takesValue
 */
function clusterHas(word, flag, takesValue) {
  if (!/^-[A-Za-z0-9]+$/.test(word)) return false;
  for (const ch of word.slice(1)) {
    if (ch === flag) return true;
    if (takesValue.includes(ch)) return false;
  }
  return false;
}

/**
 * git config reads its key and value on either side of "--"; its own options only before it.
 * @param {string[]} options
 * @param {string[]} operands
 * @returns {string | null}
 */
function configBypass(options, operands) {
  const words = [...options, ...operands];
  const key = words.findIndex((w) => /^core\.hookspath$/i.test(w));
  if (key < 0) return null;
  if (options.some((w) => ["--unset", "--unset-all", "unset", "--replace-all"].includes(w))) {
    return "unsets core.hooksPath";
  }
  const reading = options.some((w) => ["--get", "--get-all", "get", "--list", "-l"].includes(w));
  const value = words.slice(key + 1).some((w, k) => key + 1 + k >= options.length || !w.startsWith("-"));
  return !reading && value ? "sets core.hooksPath" : null;
}

/**
 * @param {string} sub
 * @param {string[]} args
 * @returns {string | null}
 */
function gitSubcommandBypass(sub, args) {
  const { options: words, operands } = gitWords(sub, args);
  const longs = words.filter((w) => w.startsWith("--")).map((w) => /** @type {string} */ (w.split("=")[0]));
  if (longs.some((n) => abbreviates(n, "--no-verify", 9))) return "uses --no-verify";
  if (sub === "commit" && words.some((w) => clusterHas(w, "n", /** @type {{ any: string }} */ (SHORT_VALUES.commit).any))) return "uses commit -n (--no-verify)";
  if (sub === "push") {
    const force = longs.some((n) => abbreviates(n, "--force", 5) || abbreviates(n, "--force-with-lease", 5)
      || abbreviates(n, "--force-if-includes", 5) || abbreviates(n, "--mirror", 4));
    const plus = words.some((w) => !w.startsWith("-") && w.startsWith("+")) || operands.some((w) => w.startsWith("+"));
    if (force || plus || words.some((w) => clusterHas(w, "f", /** @type {{ any: string }} */ (SHORT_VALUES.push).any))) return "forces a push";
  }
  return sub === "config" ? configBypass(words, operands) : null;
}

const GIT_VALUE_OPTIONS = new Set(["-c", "-C", "--git-dir", "--work-tree", "--namespace", "--config-env"]);

/**
 * @param {string[]} words
 * @param {number} start
 * @returns {string | null}
 */
function gitBypass(words, start) {
  let i = start + 1;
  /** @type {string[]} */
  const configs = [];
  while (i < words.length && /** @type {string} */ (words[i]).startsWith("-")) {
    const word = /** @type {string} */ (words[i]);
    const option = /** @type {string} */ (word.split("=")[0]);
    if (GIT_VALUE_OPTIONS.has(word)) {
      configs.push(words[i + 1] ?? "");
      i += 2;
    } else {
      if (option === "--config-env") configs.push(word.slice(option.length + 1));
      i += 1;
    }
  }
  if (configs.some((value) => /^core\.hookspath(=|$)/i.test(value))) return "sets core.hooksPath";
  return gitSubcommandBypass(words[i] ?? "", words.slice(i + 1));
}

/**
 * Why a command, or a shell or eval it starts, bypasses the checks; null when it does not.
 * @param {string} command
 * @param {number} [depth]
 * @returns {string | null}
 */
export function bypass(command, depth = 0) {
  if (depth > 3) return null;
  for (const words of simpleCommands(command)) {
    const start = commandStart(words);
    if (envSetsHooksPath(words, start)) return "sets core.hooksPath";
    const name = path.basename(words[start] ?? "");
    /** @type {string | null} */
    let why = null;
    if (name === "git") why = gitBypass(words, start);
    else if (name === "eval") why = bypass(words.slice(start + 1).join(" "), depth + 1);
    else if (SHELLS.has(name)) {
      const flag = words.findIndex((w, k) => k > start && /^-[a-z]*c[a-z]*$/.test(w));
      const script = words[flag + 1];
      if (flag > 0 && script !== undefined) why = bypass(script, depth + 1);
    }
    if (why) return why;
  }
  return null;
}

/** @param {ToolInput} input */
function checkBash(input) {
  if (typeof input.command !== "string") return;
  const why = bypass(input.command);
  if (why) {
    decide("deny", `Nexus guard: this git command ${why}, which skips the project's checks or rewrites `
      + "remote history, so Claude does not run it. If you mean it, run it yourself: type `! <command>` "
      + "in the Claude Code prompt, or use a terminal. See references/guard.md in the nexus skill.");
  }
}

function main() {
  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    return;
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return;
  const input = payload.tool_input;
  if (input === null || typeof input !== "object") return;
  const cwd = path.resolve(typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd());
  if (payload.tool_name === "Bash") checkBash(input);
  else if (FILE_TOOLS.has(payload.tool_name)) checkFile(input, cwd);
}

// True when this file is the program being run, not imported (a test imports it for `bypass`). A guard that
// wrongly stayed silent would fail open, so a program whose file name is guard.mjs always counts as run.
function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  if (path.basename(entry) === "guard.mjs") return true;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    main();
  } catch {
    // An input the guard cannot read gets no decision; the normal permission flow runs.
  }
  process.exitCode = 0;
}

#!/usr/bin/env node
// Nexus agent check: tells whether the agent files a project installed from a pack skill folder have fallen behind
// the files the skill ships.
//
//   agent-check.mts <project> [--host <claude|codex>] [--json] [--fail-on-older]
//
// A skill-folder install (`npx skills`, or links) has each pack's setup copy its generated agent files
// (`../nexus-<pack>/references/agents/claude/<pack>-<role>.md`, `.../codex/<pack>-<role>.toml`) into
// `<project>/.claude/agents/` and `<project>/.codex/agents/`; the copies then fall behind when the skill updates.
// For every pack skill folder next to this skill's own folder and every generated file in it, this prints the state of
// the installed file of the same name:
//
//   missing         no installed file (a link to nothing counts as none)
//   up to date      the same bytes, or a link that resolves to the generated file
//   older version   the marker line names a lower version than the generated file's
//   newer version   the marker line names a higher version
//   edited          the same version, different bytes
//   no marker       a file of that name with no `nexus-agent <role> v<n>` marker line
//   unreadable      the installed file cannot be read (its permissions); the run goes on with the other files
//
// --host limits the check to the files of one host (`claude`: `.claude/agents`; `codex`: `.codex/agents`), for a caller
// that cares about one of them, such as a Claude Code install whose plugin already ships the Claude Code agents.
//
// The marker is `<!-- nexus-agent <role> v<n> · ... -->` after the Claude Code frontmatter and
// `# nexus-agent <role> v<n> · ...` on the first lines of a Codex file. Only generated files that exist are checked: an
// installed file whose name no pack ships is ignored, and so is a generated file without a marker.
//
// A host the project does not use is not checked: when `<project>/.claude/agents` (or `.codex/agents`) is not a
// folder, that host's files are left out of the table and the count line ends with `skipped: codex (no .codex/agents)`. A host no pack ships files for is never named.
// A folder with no file in it is a host in use, and its files are `missing`.
//
// Output: one table row per file and a count line; with --json one object
// {project, packs, files: [{pack, host, file, installed, generated, state, installed_version, generated_version}],
// skipped, counts, older}. Exit code: 0 whatever the states, 1 only with --fail-on-older when a copy is `older version`,
// 2 for a bad call (the reason goes to stderr and nothing to stdout).
//
// Needs only Node (22.18 or newer, which runs .mts files without a build). It reads the project's agent folders and
// the packs' generated agent files, writes nothing and makes no network call. The checking functions are exported for
// the tests; the pack folders are looked up next to this script's own skill folder.

import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import process from 'node:process';

export const STATES = ['missing', 'up to date', 'older version', 'newer version', 'edited', 'no marker', 'unreadable'] as const;
export const HOSTS = ['claude', 'codex'] as const;

export type State = (typeof STATES)[number];
export type Host = (typeof HOSTS)[number];

export interface Options {
  project: string;
  json: boolean;
  failOnOlder: boolean;
  host: Host | null;
}

export interface FileReport {
  pack: string;
  host: Host;
  file: string;
  installed: string;
  generated: string;
  state: State;
  installed_version: number | null;
  generated_version: number | null;
}

export interface Report {
  project: string;
  packs: string[];
  files: FileReport[];
  skipped: Host[];
  counts: Record<State, number>;
  older: boolean;
}

// The extension of the generated agent files of each host.
const EXTENSION: Record<Host, string> = { claude: '.md', codex: '.toml' };
// Where each host looks for a project's agent files.
const INSTALLED_DIR: Record<Host, string> = { claude: '.claude/agents', codex: '.codex/agents' };
// The marker line of a generated file (a Claude Code file carries it in an HTML comment, a Codex file in a TOML comment).
const MARKER = /^(?:<!--|#) nexus-agent ([a-z0-9-]+) v(\d+)(?=\s)/m;
// A marker sits among the first lines of a file (after the frontmatter); text further down is never read as one.
const MARKER_LINES = 40;
const USAGE = 'usage: agent-check.mts <project> [--host <claude|codex>] [--json] [--fail-on-older]';

export class UsageError extends Error {}

export function parseArgs(argv: string[]): Options {
  let json = false;
  let failOnOlder = false;
  let host: Host | null = null;
  const folders: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--json') json = true;
    else if (arg === '--fail-on-older') failOnOlder = true;
    else if (arg === '--host') {
      if (host !== null) throw new UsageError(`give --host once\n${USAGE}`);
      const value = argv[++i];
      if (!(HOSTS as readonly (string | undefined)[]).includes(value)) throw new UsageError(`--host must be claude or codex\n${USAGE}`);
      host = value as Host;
    } else if (arg.startsWith('-')) throw new UsageError(`unknown argument: ${arg}\n${USAGE}`);
    else folders.push(arg);
  }
  if (folders.length !== 1) throw new UsageError(`give exactly one project folder\n${USAGE}`);
  return { project: folders[0] as string, json, failOnOlder, host };
}

/** The version number in a file's marker line, or null when it has none. */
export function markerVersion(text: string): number | null {
  const head = text.split('\n', MARKER_LINES).join('\n');
  const found = MARKER.exec(head);
  return found === null ? null : Number(found[2]);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// The kind of thing at a path, following links: a regular file, a folder, something else, or nothing.
function kindOf(path: string): 'file' | 'other' | 'none' {
  try {
    return statSync(path).isFile() ? 'file' : 'other';
  } catch {
    return 'none';
  }
}

function readFile(path: string): Buffer {
  try {
    return readFileSync(path);
  } catch (err) {
    throw new UsageError(`cannot read ${path}: ${messageOf(err)}`);
  }
}

// What an installed copy is, compared with the generated file it should match.
export function stateOf(generated: string, installed: string): { state: State; installed_version: number | null; generated_version: number | null } {
  const generatedBytes = readFile(generated);
  const generatedVersion = markerVersion(generatedBytes.toString('utf8'));
  const result = (state: State, installedVersion: number | null) => ({ state, installed_version: installedVersion, generated_version: generatedVersion });

  const kind = kindOf(installed);
  if (kind === 'none') return result('missing', null);
  if (kind === 'other') return result('no marker', null);
  let installedBytes: Buffer;
  try {
    installedBytes = readFileSync(installed);
  } catch {
    return result('unreadable', null);
  }
  const installedVersion = markerVersion(installedBytes.toString('utf8'));
  // A link that resolves to the generated file reads the same bytes, so it is up to date here too.
  if (installedBytes.equals(generatedBytes)) return result('up to date', installedVersion);
  if (installedVersion === null || generatedVersion === null) return result('no marker', installedVersion);
  if (installedVersion < generatedVersion) return result('older version', installedVersion);
  if (installedVersion > generatedVersion) return result('newer version', installedVersion);
  return result('edited', installedVersion);
}

// The names of the folders `nexus-<pack>` in a skills folder, with the pack's name, sorted.
function packFolders(skillsRoot: string): Array<{ pack: string; dir: string }> {
  let entries: string[];
  try {
    entries = readdirSync(skillsRoot);
  } catch {
    return [];
  }
  return entries
    .map((name) => ({ name, match: /^nexus-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(name) }))
    .filter((entry) => entry.match !== null && kindOfDir(join(skillsRoot, entry.name)))
    .map((entry) => ({ pack: (entry.match as RegExpExecArray)[1] as string, dir: join(skillsRoot, entry.name) }))
    .sort((a, b) => (a.pack < b.pack ? -1 : 1));
}

function kindOfDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

// The generated agent files of one pack and host: the names that have the host's extension and a marker line.
function generatedFiles(packDir: string, host: Host): string[] {
  const dir = join(packDir, 'references', 'agents', host);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(EXTENSION[host]) && kindOf(join(dir, name)) === 'file')
    .filter((name) => markerVersion(readFile(join(dir, name)).toString('utf8')) !== null)
    .sort();
}

/** Compares every generated agent file of every pack folder in `skillsRoot` with the copy in `project`. */
export function check(project: string, skillsRoot: string, only: Host | null = null): Report {
  const root = resolve(project);
  const files: FileReport[] = [];
  const packs = packFolders(skillsRoot);
  const hosts = HOSTS.filter((host) => only === null || host === only);
  const used = hosts.filter((host) => kindOfDir(join(root, INSTALLED_DIR[host])));
  const shipped = new Set<Host>();
  for (const { pack, dir } of packs) {
    for (const host of hosts) {
      for (const file of generatedFiles(dir, host)) {
        shipped.add(host);
        if (!used.includes(host)) continue;
        const generated = join(dir, 'references', 'agents', host, file);
        const installed = join(root, INSTALLED_DIR[host], file);
        files.push({ pack, host, file, installed, generated, ...stateOf(generated, installed) });
      }
    }
  }
  const skipped = hosts.filter((host) => shipped.has(host) && !used.includes(host));
  const counts = Object.fromEntries(STATES.map((state) => [state, files.filter((f) => f.state === state).length])) as Record<State, number>;
  return { project: root, packs: packs.map((p) => p.pack), files, skipped, counts, older: counts['older version'] > 0 };
}

// A cell of the table: a version as `v<n>`, or `-` when there is none.
function versionCell(version: number | null): string {
  return version === null ? '-' : `v${version}`;
}

/** The text a finished check prints. */
export function render(report: Report, json: boolean): string {
  if (json) return `${JSON.stringify(report)}\n`;
  const skipped = report.skipped.map((host) => `${host} (no ${INSTALLED_DIR[host]})`).join(', ');
  const skippedNote = skipped === '' ? '' : `skipped: ${skipped}`;
  if (report.files.length === 0) {
    const none = report.skipped.length > 0
      ? 'no agent folder in the project'
      : `no generated agent files found in ${report.packs.length} pack folder(s) next to this skill`;
    return `${[none, skippedNote].filter((part) => part !== '').join('; ')}\n`;
  }
  const header = ['pack', 'host', 'file', 'state', 'installed', 'shipped'];
  const rows = report.files.map((f) => [f.pack, f.host, f.file, f.state, versionCell(f.installed_version), versionCell(f.generated_version)]);
  const widths = header.map((_, i) => Math.max(...[header, ...rows].map((row) => (row[i] as string).length)));
  const line = (row: string[]) => row.map((cell, i) => cell.padEnd(widths[i] as number)).join('  ').trimEnd();
  const summary = STATES.filter((state) => report.counts[state] > 0).map((state) => `${report.counts[state]} ${state}`).join(', ');
  const count = `${report.files.length} file(s): ${summary}${skippedNote === '' ? '' : `; ${skippedNote}`}`;
  return `${[line(header), ...rows.map(line)].join('\n')}\n${count}\n`;
}

// The skills folder this script lives in: this file is `<skills>/nexus/scripts/agent-check.mts`.
function ownSkillsRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
}

function main(argv: string[]): number {
  try {
    const opts = parseArgs(argv);
    if (!kindOfDir(opts.project)) throw new UsageError(`not a folder: ${opts.project}`);
    const report = check(opts.project, ownSkillsRoot(), opts.host);
    process.stdout.write(render(report, opts.json));
    return opts.failOnOlder && report.older ? 1 : 0;
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    process.stderr.write(`agent-check: ${err.message}\n`);
    return 2;
  }
}

// True when this file is the program being run (import.meta.main needs Node 24.2; this form works on 22.18).
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) process.exitCode = main(process.argv.slice(2));

// Render Nexus agent sources into host agent files.
//
// Source:  skills/<skill>/references/agents/<role>.md
// Output:  .../references/agents/claude/<pack>-<role>.md   (Claude Code subagent)
//          .../references/agents/codex/<pack>-<role>.toml  (Codex custom agent)
//          agents/<pack>-<role>.md                         (Claude Code plugin agent, at the
//                                                          repository root; the claude/ text with
//                                                          the skill folder named as
//                                                          ${CLAUDE_PLUGIN_ROOT}/skills/<skill folder>/)
//          .../references/agent-contract.md               (the model and ladder tables
//                                                          between render-agents markers)
//
// Each agent is named <pack>-<role>: the id of the pack in the root packs.json
// whose skills list the skill folder holding the source (matched by the entry's
// repository-relative path), then the source file's name. A skill folder with
// agent sources that no pack lists, and a missing or unreadable packs.json, are
// errors (exit 2). A skill with agent sources must ship references/agent-contract.md
// with a render-agents:models marker pair, and a render-agents:ladder pair
// exactly when builder.md has a ladder line. Agent names must be unique across
// the repository. The .md files in claude/ and the .toml files in codex/ of every
// agents folder, and the .md files in the root agents/ (those in its subfolders too,
// which Claude Code would load as agents), are generated; one that no source produces
// is an orphan. Dotfiles and dot folders there are left alone. A plain run removes an
// orphan in the root agents/ only when it carries the nexus-agent marker comment that
// generated files have; any other file there is reported as left in place.
//
// Usage:
//   scripts/render-agents           write the outputs and remove orphaned ones
//   scripts/render-agents --check   exit 1 when an output is missing, out of date or orphaned
//
// Exit codes: 0 ok, 1 an output (root agents/ included) missing, out of date or orphaned
// (--check only), 2 bad source, bad packs.json or bad arguments. A plain run that leaves
// an unmarked file in the root agents/ in place still exits 0.
// Both modes also warn, without failing, about Codex model names (gpt-*-<family>)
// that this machine's Codex does not list or that have a newer version.
// Node only, no packages.

import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isDirectory,
  isFile,
  isMain,
  isObject,
  jsonAscii,
  names as listNames,
  pathParts,
  pyRepr,
  readText,
  sortPaths,
  splitLines,
  stemOf,
  subfolders,
  suffixOf,
  walk,
  type JsonObject,
} from './lib/compat.mts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACKS_FILE = join(REPO, 'packs.json');
// The folder a Claude Code plugin loads agents from; Claude Code substitutes
// ${CLAUDE_PLUGIN_ROOT} in plugin agent files, so it is written literally.
const PLUGIN_AGENTS = join(REPO, 'agents');
const PLUGIN_ROOT = '${CLAUDE_PLUGIN_ROOT}';
const SOURCE_PATTERN = 'skills/*/references/agents/*.md';
const REQUIRED_KEYS = ['name', 'description', 'readonly', 'claude', 'codex', 'why', 'order', 'reads', 'version'];
// ladder: the builder's hard and escalate rungs, {"hard": {"claude": .., "codex": ..}, "escalate": {..}}.
const OPTIONAL_KEYS = ['ladder'];
const HOSTS = ['claude', 'codex'] as const;
type Host = (typeof HOSTS)[number];
const RUNGS = ['hard', 'escalate'] as const;
const LADDER_ROLE = 'builder';
const REGIONS = ['models', 'ladder'] as const;
type Region = (typeof REGIONS)[number];
// why becomes one Markdown table cell between HTML-comment markers.
const TABLE_CELL_BAD = /[|\n\t]|<!--|-->/;
const REGION_MARKER = /<!-- render-agents:[a-z]+ (begin|end) -->/;
// Default model and effort per host. A project overrides them at spawn time
// through agents.<role>.<host> in the pack's settings file, .nexus/<pack>.yaml.
const CLAUDE_MODEL = /^(sonnet|opus|haiku|fable|inherit|claude-[a-z0-9.-]+)$/;
const CODEX_MODEL = /^[a-z0-9][a-z0-9.-]*$/;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const READONLY_TOOLS = 'Write, Edit, NotebookEdit';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const INTEGER = /^[0-9]+$/;
// TOML literal strings and YAML both reject these; tab and newline are allowed.
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/;
const USAGE = 'usage: scripts/render-agents [--check]';
// Codex model names named anywhere in the skills, checked against the local Codex
// model list. Warnings only: the list is per machine, so it never fails a run.
const CODEX_SLUG = /\bgpt-\d+(?:\.\d+)*-[a-z]+\b/g;
const CODEX_SLUG_PARTS = /^gpt-(\d+(?:\.\d+)*)-([a-z]+)$/;
const MENTION_SUFFIXES = new Set(['.md', '.yaml', '.json']);
const GENERATED_DIRS = new Set(['claude', 'codex']);
// The comment every generated agent file carries, as marker() writes it into a Claude file.
const GENERATED_MARKER = /^<!-- nexus-agent [a-z0-9-]+ v\d+ /m;

// A source file that cannot be rendered.
export class SourceError extends Error {}

type Meta = JsonObject;
type Loaded = [source: string, meta: Meta];

function has(object: JsonObject, key: string): boolean {
  return Object.hasOwn(object, key);
}

// One frontmatter value: a JSON string or object, a [list], a bool, an int or plain text.
function parseValue(path: string, key: string, raw: string): unknown {
  const text = raw.trim();
  if (text.startsWith('"') || text.startsWith('{')) {
    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new SourceError(`${path}: ${key}: not valid JSON (${(error as Error).message})`);
    }
  }
  if (text.startsWith('[') && text.endsWith(']')) {
    return text.slice(1, -1).split(',').map((item) => item.trim()).filter((item) => item !== '');
  }
  if (text === 'true' || text === 'false') return text === 'true';
  if (INTEGER.test(text)) return Number(text);
  return text;
}

// The frontmatter and the body of a source file.
export function splitSource(path: string): { meta: Meta; body: string } {
  const lines = readText(path, { stripBom: true }).split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end === -1) throw new SourceError(`${path}: no frontmatter between --- lines`);
  const meta: Meta = {};
  for (const line of lines.slice(1, end)) {
    const colon = line.indexOf(':');
    const key = (colon === -1 ? line : line.slice(0, colon)).trim();
    if (colon === -1 || !key) {
      throw new SourceError(`${path}: frontmatter line is not 'key: value': ${pyRepr(line)}`);
    }
    if (has(meta, key)) throw new SourceError(`${path}: duplicate frontmatter key ${pyRepr(key)}`);
    meta[key] = parseValue(path, key, line.slice(colon + 1));
  }
  const body = `${lines.slice(end + 1).join('\n').replace(/^\n+|\n+$/g, '')}\n`;
  return { meta, body };
}

function validateKeys(path: string, meta: Meta): void {
  const missing = REQUIRED_KEYS.filter((key) => !has(meta, key));
  const unknown = Object.keys(meta).filter((key) => !REQUIRED_KEYS.includes(key) && !OPTIONAL_KEYS.includes(key)).sort();
  if (missing.length > 0 || unknown.length > 0) {
    throw new SourceError(`${path}: missing keys ${pyRepr(missing)}, unknown keys ${pyRepr(unknown)}`);
  }
}

function isInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value);
}

function validateTypes(path: string, meta: Meta, name: string): void {
  const role = stemOf(basename(path));
  if (!SLUG.test(role)) throw new SourceError(`${path}: file name must be a lowercase slug (a-z, 0-9, -)`);
  if (meta.name !== name) throw new SourceError(`${path}: name must be ${name}`);
  if (typeof meta.description !== 'string' || !meta.description.trim()) {
    throw new SourceError(`${path}: description must be a non-empty string`);
  }
  if (typeof meta.readonly !== 'boolean') throw new SourceError(`${path}: readonly must be true or false`);
  for (const key of ['version', 'order']) {
    if (!isInteger(meta[key])) throw new SourceError(`${path}: ${key} must be an integer`);
  }
  if (typeof meta.why !== 'string' || !meta.why.trim()) throw new SourceError(`${path}: why must be a non-empty string`);
}

const MODEL_PATTERNS: Record<Host, RegExp> = { claude: CLAUDE_MODEL, codex: CODEX_MODEL };

function sameKeys(value: JsonObject, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  return keys.length === expected.length && [...expected].sort().every((key, index) => key === keys[index]);
}

// A host setting: {"model": <name>, "effort": <level>}, both required.
function validateHost(path: string, label: string, value: unknown, host: Host): void {
  if (!isObject(value) || !sameKeys(value, ['model', 'effort'])) {
    throw new SourceError(`${path}: ${label} must be {"model": ..., "effort": ...}`);
  }
  if (typeof value.model !== 'string' || !MODEL_PATTERNS[host].test(value.model)) {
    throw new SourceError(`${path}: ${label}.model ${pyRepr(value.model)} is not a ${host} model name`);
  }
  if (!EFFORTS.includes(value.effort as string)) {
    throw new SourceError(`${path}: ${label}.effort must be one of ${pyRepr(EFFORTS)}`);
  }
}

// The builder ladder: every rung names a model and effort for every host.
function validateLadder(path: string, meta: Meta): void {
  if (!has(meta, 'ladder')) return;
  if (stemOf(basename(path)) !== LADDER_ROLE) throw new SourceError(`${path}: only ${LADDER_ROLE}.md may have a ladder`);
  const ladder = meta.ladder;
  if (!isObject(ladder) || !sameKeys(ladder, RUNGS)) {
    throw new SourceError(`${path}: ladder must have exactly the rungs ${pyRepr(RUNGS)}`);
  }
  for (const rung of RUNGS) {
    const hosts = ladder[rung];
    if (!isObject(hosts) || !sameKeys(hosts, HOSTS)) {
      throw new SourceError(`${path}: ladder.${rung} must have exactly the hosts ${pyRepr(HOSTS)}`);
    }
    for (const host of HOSTS) validateHost(path, `ladder.${rung}.${host}`, hosts[host], host);
  }
}

function validateReads(path: string, meta: Meta): void {
  const reads = meta.reads;
  if (!Array.isArray(reads) || reads.length === 0) throw new SourceError(`${path}: reads must be a non-empty [list]`);
  const references = dirname(dirname(path));
  for (const name of reads as string[]) {
    if (!SLUG.test(name)) throw new SourceError(`${path}: reads item ${pyRepr(name)} must be a slug`);
    if (!isFile(join(references, `${name}.md`))) {
      throw new SourceError(`${path}: reads item ${pyRepr(name)}: references/${name}.md does not exist`);
    }
  }
}

function validateText(path: string, label: string, text: string): void {
  const found = CONTROL.exec(text);
  if (found) throw new SourceError(`${path}: ${label} contains control character ${pyRepr(found[0])}`);
  if (text.includes("'''")) throw new SourceError(`${path}: ${label} must not contain ''' (Codex literal string)`);
}

// Throws SourceError when the source breaks a rule the renderers rely on.
function validate(path: string, meta: Meta, body: string, name: string): void {
  validateKeys(path, meta);
  validateTypes(path, meta, name);
  for (const host of HOSTS) validateHost(path, host, meta[host], host);
  validateLadder(path, meta);
  validateReads(path, meta);
  validateText(path, 'description', meta.description as string);
  validateText(path, 'why', meta.why as string);
  if (TABLE_CELL_BAD.test(meta.why as string)) {
    throw new SourceError(`${path}: why must be one line without |, <!-- or -->`);
  }
  validateText(path, 'body', body);
}

// {skill folder path relative to the repository: pack id}, from packs.json.
// packs.json is {"packs": {"<id>": {..., "skills": {"<key>": {"name": ..., "path": ...}}}}}.
export function loadPacks(): Map<string, string> {
  const rel = basename(PACKS_FILE);
  if (!isFile(PACKS_FILE)) throw new SourceError(`${rel}: missing`);
  let data: unknown;
  try {
    data = JSON.parse(readText(PACKS_FILE)) as unknown;
  } catch (error) {
    throw new SourceError(`${rel}: cannot be read (${(error as Error).message})`);
  }
  const packs = isObject(data) ? data.packs : undefined;
  if (!isObject(packs) || !Object.values(packs).every((pack) => isObject(pack) && isObject(pack.skills ?? {}))) {
    throw new SourceError(`${rel}: packs must be an object of pack objects, each with a skills object`);
  }
  const index = new Map<string, string>();
  for (const [packId, pack] of Object.entries(packs)) {
    for (const [key, skill] of Object.entries((pack as JsonObject).skills ?? {})) {
      const path = isObject(skill) ? skill.path : undefined;
      if (typeof path !== 'string' || !path.trim()) {
        throw new SourceError(`${rel}: pack ${packId}: skill ${key} needs a string path`);
      }
      const folder = pathParts(path).join('/');
      const owner = index.get(folder);
      if (owner !== undefined && owner !== packId) {
        throw new SourceError(`${rel}: ${folder} is listed by both pack ${owner} and pack ${packId}`);
      }
      index.set(folder, packId);
    }
  }
  return index;
}

// The skill folder of a source: <skill folder>/references/agents/<role>.md.
function skillFolder(path: string): string {
  return dirname(dirname(dirname(path)));
}

function posix(path: string): string {
  return path.split(sep).join('/');
}

function relativeToRepo(path: string): string {
  return posix(relative(REPO, path));
}

// The id of the pack whose packs.json entry lists the source's skill folder.
function packOf(path: string, packs: Map<string, string>): string {
  const folder = relativeToRepo(skillFolder(path));
  const pack = packs.get(folder);
  if (pack === undefined) {
    throw new SourceError(`${folder}: holds agent sources, but no pack in ${basename(PACKS_FILE)} lists this skill folder`);
  }
  return pack;
}

function agentName(path: string, packs: Map<string, string>): string {
  return `${packOf(path, packs)}-${stemOf(basename(path))}`;
}

// Lines every rendered agent starts its instructions with.
//
// A plugin agent finds the skill under the plugin root; a project agent under
// the folders a skill installer uses. A Codex agent may also run next to the
// Codex plugin, which keeps the skill in its plugin cache and fills in no
// variables, so its preamble names that cache too.
function preamble(path: string, meta: Meta, options: { plugin?: boolean; codex?: boolean } = {}): string {
  const refs = (meta.reads as string[]).map((name) => `\`references/${name}.md\``).join(', ');
  const skill = basename(skillFolder(path));
  const rel = relativeToRepo(skillFolder(path));
  let folders: string;
  if (options.plugin) {
    folders = `\`${PLUGIN_ROOT}/${rel}/\``;
  } else if (options.codex) {
    folders =
      `\`.agents/skills/${skill}/\`, \`.claude/skills/${skill}/\`, or for the Codex plugin ` +
      `\`${rel}/\` in the version folder with the highest version number under ` +
      '`$CODEX_HOME/plugins/cache/vogle/nexus/` ' +
      '(by default `~/.codex/plugins/cache/vogle/nexus/`)';
  } else {
    folders = `\`.agents/skills/${skill}/\` or \`.claude/skills/${skill}/\``;
  }
  return `Read these files first, from the ${skill} skill folder (${folders}): ${refs}.\n`;
}

function marker(role: string, version: unknown, sourceRel: string): string {
  return `nexus-agent ${role} v${String(version)} · generated from ${sourceRel} by scripts/render-agents; do not edit`;
}

function hostSetting(meta: Meta, host: Host): { model: string; effort: string } {
  return meta[host] as { model: string; effort: string };
}

function renderClaude(path: string, meta: Meta, body: string, sourceRel: string, plugin = false): string {
  const role = stemOf(basename(path));
  const front = ['---', `name: ${String(meta.name)}`, `description: ${jsonAscii(meta.description as string)}`];
  if (meta.readonly) front.push(`disallowedTools: ${READONLY_TOOLS}`);
  front.push(`model: ${hostSetting(meta, 'claude').model}`);
  front.push(`effort: ${hostSetting(meta, 'claude').effort}`);
  front.push('---');
  const head = front.join('\n');
  return `${head}\n<!-- ${marker(role, meta.version, sourceRel)} -->\n\n${preamble(path, meta, { plugin })}\n${body}`;
}

function renderCodex(path: string, meta: Meta, body: string, sourceRel: string): string {
  const role = stemOf(basename(path));
  const lines = [
    `# ${marker(role, meta.version, sourceRel)}`,
    `name = ${jsonAscii(meta.name as string)}`,
    `description = ${jsonAscii(meta.description as string)}`,
    `model = ${jsonAscii(hostSetting(meta, 'codex').model)}`,
    `model_reasoning_effort = ${jsonAscii(hostSetting(meta, 'codex').effort)}`,
  ];
  const instructions = `${preamble(path, meta, { codex: true })}\n${body}`;
  lines.push(`developer_instructions = '''\n${instructions}'''`);
  return `${lines.join('\n')}\n`;
}

// A validated source named name.
function load(path: string, name: string): { meta: Meta; body: string } {
  const { meta, body } = splitSource(path);
  validate(path, meta, body, name);
  return { meta, body };
}

// Each output path with its expected text for one source file.
function outputsFor(path: string, meta: Meta, body: string, name: string): [string, string][] {
  const sourceRel = posix(relative(skillFolder(path), path));
  const folder = dirname(path);
  return [
    [join(folder, 'claude', `${name}.md`), renderClaude(path, meta, body, sourceRel)],
    [join(folder, 'codex', `${name}.toml`), renderCodex(path, meta, body, sourceRel)],
    [join(PLUGIN_AGENTS, `${name}.md`), renderClaude(path, meta, body, sourceRel, true)],
  ];
}

// True when no part of out below folder is a dotfile or dot folder.
function visible(folder: string, out: string): boolean {
  return !posix(relative(folder, out)).split('/').some((part) => part.startsWith('.'));
}

// The files directly in folder/<sub> whose name ends in suffix, as folder.glob("<sub>/*<suffix>") finds them.
function globIn(folder: string, sub: string, suffix: string): string[] {
  return listNames(join(folder, sub)).filter((name) => name.endsWith(suffix)).map((name) => join(folder, sub, name));
}

// The skills/*/references/agents folders.
function agentFolders(): string[] {
  const skills = join(REPO, 'skills');
  return subfolders(skills).map((name) => join(skills, name, 'references', 'agents')).filter(isDirectory);
}

function sourceFiles(): string[] {
  return sortPaths(agentFolders().flatMap((folder) => globIn(folder, '.', '.md')).filter(isFile));
}

// Generated files in the agents folders and the root agents/ that no source produces any more.
// The root agents/ is searched through its subfolders too: Claude Code loads a .md file there as an agent.
function orphans(folders: string[], expected: Map<string, string>): string[] {
  const found: string[] = [];
  const candidates: [string, string[]][] = sortPaths(folders).flatMap((folder): [string, string[]][] => [
    [folder, sortPaths(globIn(folder, 'claude', '.md'))],
    [folder, sortPaths(globIn(folder, 'codex', '.toml'))],
  ]);
  candidates.push([PLUGIN_AGENTS, sortPaths(walk(PLUGIN_AGENTS).filter((path) => path.endsWith('.md')))]);
  for (const [folder, outs] of candidates) {
    found.push(...outs.filter((out) => isFile(out) && visible(folder, out) && !expected.has(out)));
  }
  return found;
}

function inPluginAgents(path: string): boolean {
  return path.startsWith(`${PLUGIN_AGENTS}${sep}`);
}

// True when the file carries the marker comment of a generated Claude agent file.
function isGenerated(path: string): boolean {
  try {
    return GENERATED_MARKER.test(readText(path));
  } catch {
    return false;
  }
}

function cell(value: { model: string; effort: string }): string {
  return `${value.model} · ${value.effort}`;
}

// The contract's default model table, in the sources' order.
function modelsTable(loaded: Loaded[]): string {
  const rows = ['| Role | Claude Code | Codex | Why |', '| --- | --- | --- | --- |'];
  for (const [path, meta] of [...loaded].sort((left, right) => (left[1].order as number) - (right[1].order as number))) {
    rows.push(`| ${stemOf(basename(path))} | ${cell(hostSetting(meta, 'claude'))} | ${cell(hostSetting(meta, 'codex'))} | ${String(meta.why)} |`);
  }
  return rows.join('\n');
}

// The contract's builder ladder table: the default rung is the role's own model and effort.
function ladderTable(path: string, meta: Meta): string {
  const role = stemOf(basename(path));
  const rows = [
    '| Rung | Claude Code | Codex | Override |',
    '| --- | --- | --- | --- |',
    `| default | ${cell(hostSetting(meta, 'claude'))} | ${cell(hostSetting(meta, 'codex'))} | \`agents.${role}.<host>.model\` / \`.effort\` |`,
  ];
  const ladder = meta.ladder as Record<string, Record<Host, { model: string; effort: string }>>;
  for (const rung of RUNGS) {
    const rungs = ladder[rung]!;
    rows.push(`| ${rung} | ${cell(rungs.claude)} | ${cell(rungs.codex)} | \`agents.${role}.<host>.${rung}\` (\`model\`, \`effort\`) |`);
  }
  return rows.join('\n');
}

function markers(name: string): [begin: string, end: string] {
  return [`<!-- render-agents:${name} begin -->`, `<!-- render-agents:${name} end -->`];
}

// [start, stop] of a marker pair, or null when neither marker is present.
function regionSpan(path: string, text: string, name: string): [number, number] | null {
  const [begin, end] = markers(name);
  if (!text.includes(begin) && !text.includes(end)) return null;
  const count = (needle: string) => text.split(needle).length - 1;
  if (count(begin) !== 1 || count(end) !== 1 || text.indexOf(begin) > text.indexOf(end)) {
    throw new SourceError(`${path}: needs one ${begin} ... ${end} pair`);
  }
  return [text.indexOf(begin), text.indexOf(end) + end.length];
}

// Every wanted region present, no unwanted one, and no two overlapping.
function checkRegions(path: string, text: string, wanted: Region[]): void {
  const spans = new Map<Region, [number, number] | null>(REGIONS.map((name) => [name, regionSpan(path, text, name)]));
  for (const name of REGIONS) {
    if ((spans.get(name) === null) === wanted.includes(name)) {
      const state = wanted.includes(name) ? 'missing' : 'present, but no source has a ladder';
      throw new SourceError(`${path}: render-agents:${name} region ${state}`);
    }
  }
  const ordered = [...spans.values()].filter((span): span is [number, number] => span !== null).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let index = 0; index + 1 < ordered.length; index += 1) {
    if (ordered[index]![1] > ordered[index + 1]![0]) throw new SourceError(`${path}: render-agents regions overlap`);
  }
}

// Swaps the text between a marker pair; checkRegions has vetted the pairs.
function replaceRegion(text: string, name: string, content: string): string {
  const [begin, end] = markers(name);
  const [head, rest] = text.split(begin) as [string, string];
  const tail = rest.split(end)[1] as string;
  return `${head}${begin}\n${content}\n${end}${tail}`;
}

function duplicateOrders(loaded: Loaded[]): string | null {
  const seen = new Map<unknown, string>();
  for (const [source, meta] of loaded) {
    const earlier = seen.get(meta.order);
    if (earlier !== undefined) {
      return `${basename(earlier)} and ${basename(source)} both have order ${String(meta.order)}`;
    }
    seen.set(meta.order, source);
  }
  return null;
}

// The skill's agent-contract.md with its generated tables brought up to date.
function contractOutput(references: string, loaded: Loaded[]): [string, string] {
  const path = join(references, 'agent-contract.md');
  if (!isFile(path)) throw new SourceError(`${path}: missing; it holds the generated model tables`);
  const clash = duplicateOrders(loaded);
  if (clash) throw new SourceError(`${join(references, 'agents')}: ${clash}`);
  const laddered = loaded.filter(([, meta]) => has(meta, 'ladder'));
  const tables: Partial<Record<Region, string>> = { models: modelsTable(loaded) };
  if (laddered.length > 0) tables.ladder = ladderTable(...(laddered[0] as Loaded));
  const wanted = (Object.keys(tables) as Region[]);
  let text = readText(path);
  checkRegions(path, text, wanted);
  for (const name of wanted) text = replaceRegion(text, name, tables[name] as string);
  checkRegions(path, text, wanted);
  return [path, text];
}

// Renders every source first, so a bad source writes nothing.
function plan(sources: string[], packs: Map<string, string>): { expected: Map<string, string>; stale: string[]; dead: string[] } {
  const expected = new Map<string, string>();
  const bySkill = new Map<string, Loaded[]>();
  const produced = new Map<string, string>();
  for (const source of sources) {
    const name = agentName(source, packs);
    const { meta, body } = load(source, name);
    const earlier = produced.get(name);
    if (earlier !== undefined) throw new SourceError(`${source}: agent name ${name} is also produced by ${earlier}`);
    produced.set(name, source);
    for (const [out, text] of outputsFor(source, meta, body, name)) expected.set(out, text);
    const references = dirname(dirname(source));
    bySkill.set(references, [...(bySkill.get(references) ?? []), [source, meta]]);
  }
  for (const [references, loaded] of bySkill) {
    const [path, text] = contractOutput(references, loaded);
    expected.set(path, text);
  }
  const stale = [...expected].filter(([out, text]) => !isFile(out) || readText(out) !== text).map(([out]) => out);
  return { expected, stale, dead: orphans(agentFolders(), expected) };
}

// Model slugs this machine's Codex lists, or null when the list cannot be read.
//
// Codex takes only full model names (gpt-6.2-sol, never sol), so pinned names
// go stale when a model is retired or a newer one in the family ships.
function codexModelList(): { path: string; listed: Set<string> | null } {
  const home = process.env.CODEX_HOME ?? join(homedir(), '.codex');
  const path = join(home, 'models_cache.json');
  try {
    const data = JSON.parse(readText(path)) as { models: unknown[] };
    const slugs = new Set<string>();
    for (const model of data.models) {
      if (!isObject(model)) throw new TypeError('a model entry is not an object');
      if (typeof model.slug === 'string') slugs.add(model.slug);
    }
    return { path, listed: slugs };
  } catch {
    return { path, listed: null };
  }
}

// Every file name below skills/ with its suffix, in the order Python's sorted(glob) gives.
function mentionFiles(): string[] {
  return sortPaths(walk(join(REPO, 'skills')).filter((path) => isFile(path)));
}

// Every Codex model name the skills name, with where: {slug: ["file:line", ...]}.
function codexModelMentions(): Map<string, string[]> {
  const mentions = new Map<string, string[]>();
  for (const path of mentionFiles()) {
    if (!MENTION_SUFFIXES.has(suffixOf(basename(path))) || GENERATED_DIRS.has(basename(dirname(path)))) continue;
    let generated = false;
    splitLines(readText(path)).forEach((line, index) => {
      const found = REGION_MARKER.exec(line);
      if (found) {
        generated = found[1] === 'begin';
        return;
      }
      if (generated) return;
      for (const match of line.matchAll(CODEX_SLUG)) {
        const where = `${relativeToRepo(path)}:${index + 1}`;
        mentions.set(match[0], [...(mentions.get(match[0]) ?? []), where]);
      }
    });
  }
  return mentions;
}

// '6.10' -> [6, 10], so versions compare as numbers.
function versionKey(text: string): number[] {
  return text.split('.').map(Number);
}

function compareVersions(left: number[], right: number[]): number {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) return left[index]! - right[index]!;
  }
  return left.length - right.length;
}

// The newest listed model of the same family when it is newer than slug, else null.
function newerInFamily(slug: string, listed: Set<string>): string | null {
  const [, version, family] = CODEX_SLUG_PARTS.exec(slug) as RegExpExecArray;
  let best: { key: number[]; slug: string } | null = null;
  for (const other of listed) {
    const match = CODEX_SLUG_PARTS.exec(other);
    if (!match || match[2] !== family) continue;
    const key = versionKey(match[1] as string);
    if (compareVersions(key, versionKey(version as string)) <= 0) continue;
    const order = best === null ? 1 : compareVersions(key, best.key) || (other > best.slug ? 1 : other < best.slug ? -1 : 0);
    if (order > 0) best = { key, slug: other };
  }
  return best === null ? null : best.slug;
}

// Warning lines for Codex model names that are unlisted or have a newer version.
function codexModelWarnings(): string[] {
  const { path, listed } = codexModelList();
  if (listed === null) return [`note: no Codex model list at ${path}; Codex model names not checked`];
  const lines: string[] = [];
  const mentions = [...codexModelMentions()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [slug, where] of mentions) {
    const places = where.slice(0, 3).join(', ') + (where.length > 3 ? ` (+${where.length - 3} more)` : '');
    const newer = listed.has(slug) ? newerInFamily(slug, listed) : null;
    if (!listed.has(slug)) lines.push(`warning: ${slug} is not in the Codex model list (${path}); used at ${places}`);
    else if (newer) lines.push(`warning: ${slug} has a newer version, ${newer}; used at ${places}`);
  }
  return lines;
}

export function main(args: string[]): number {
  if (!(args.length === 0 || (args.length === 1 && args[0] === '--check'))) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const checkOnly = args.length === 1;
  const sources = sourceFiles();
  if (sources.length === 0) {
    process.stderr.write(`no sources match ${SOURCE_PATTERN}\n`);
    return 2;
  }
  const { expected, stale, dead } = plan(sources, loadPacks());
  // A plain run never deletes a root agents/ file that lacks the generated-file marker.
  const kept = checkOnly ? [] : dead.filter((out) => inPluginAgents(out) && !isGenerated(out));
  if (!checkOnly) {
    for (const out of stale) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, expected.get(out) as string, 'utf8');
    }
    for (const out of dead) {
      if (!kept.includes(out)) unlinkSync(out);
    }
  }
  const lines: string[] = [];
  for (const out of stale) lines.push(`${checkOnly ? 'out of date' : 'written'}: ${relativeToRepo(out)}`);
  for (const out of dead) {
    if (kept.includes(out)) lines.push(`left in place (no nexus-agent marker): ${relativeToRepo(out)}`);
    else lines.push(`${checkOnly ? 'orphaned' : 'removed'}: ${relativeToRepo(out)}`);
  }
  lines.push(`${sources.length} sources, ${stale.length} stale, ${dead.length} orphaned`);
  process.stdout.write(`${lines.join('\n')}\n`);
  for (const line of codexModelWarnings()) process.stderr.write(`${line}\n`);
  return checkOnly && (stale.length > 0 || dead.length > 0) ? 1 : 0;
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 2;
  }
}

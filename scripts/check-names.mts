// Check that every pack skill follows the Nexus naming rule.
//
// Rule: a pack's entry skill is nexus:<pack> (nexus:dev), any other skill is
// nexus:<pack>-<skill> (nexus:react-review), where <pack> is the pack whose
// packs.json entry lists the skill; nexus:<pack>-<pack> is refused. The one
// exception is the core pack, whose entry skill is nexus. A skill's folder is
// its name with : replaced by - (skills/nexus-dev), the folder npx skills
// installs it into. Agents are <pack>-<role> (render-agents checks those).
// Skill names are unique across the repository, because every installed skill
// shares one folder per tool.
//
// Packs are described in one root file, packs.json:
// {"packs": {"<id>": {..., "skills": {"<key>": {"name": ..., "path": ...}}}}}
// with each path relative to the repository root and exactly skills/<folder>,
// since npx skills and render-agents look only there. A skill's pack is the pack
// that lists it. A missing or malformed packs.json is an error on its own.
//
// Also checks that every skill folder (skills/<folder>/SKILL.md) is listed in
// packs.json under a name matching its SKILL.md and its folder, and that the
// core catalog (packs.md) has exactly one row per pack with an existing entry
// skill, and that every pack has a `setup` need (required, recommended or
// optional) that its catalog row repeats in the Setup column. A listed skills/<folder> path that does not exist yet is reported as
// planned, not as an error.
//
// Usage: scripts/check-names
// Exit codes: 0 ok, 1 a rule is broken, 2 bad arguments.

import { realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isFile, isMain, isObject, pathParts, readText, subfolders, type JsonObject } from './lib/compat.mts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS = join(REPO, 'skills');
const PACKS_FILE = join(REPO, 'packs.json');
const PACKS_NAME = basename(PACKS_FILE);
const HUB = ['core', 'nexus'] as const;
const CATALOG = join(SKILLS, 'nexus', 'references', 'packs.md');
const CATALOG_REL = 'skills/nexus/references/packs.md';
const NAME_LINE = /^name:\s*(\S+)\s*$/m;
// Pack, entry skill and, when the row has them, the Settings cell and the Setup cell.
const CATALOG_ROW = /^\| `([a-z0-9-]+)` \| `([a-z0-9:-]+)` \|(?:[^|\n]*\|(?: `([a-z]+)` \|)?)?/gm;
const NEEDS: readonly unknown[] = ['required', 'recommended', 'optional'];
const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;

type Skill = { name: string; path: string };
type Packs = Record<string, JsonObject>;

// The name in a SKILL.md frontmatter, or null when there is none.
function skillName(skillMd: string): string | null {
  const text = readText(skillMd);
  if (!text.startsWith('---\n')) return null;
  const front = text.slice(4, text.indexOf('\n---', 4));
  const match = NAME_LINE.exec(front);
  if (!match) return null;
  const name = match[1] as string;
  if (name.length > 1 && name[0] === name[name.length - 1] && '\'"'.includes(name[0] as string)) {
    return name.slice(1, -1);
  }
  return name;
}

function isEntry(pack: string, name: string): boolean {
  return (pack === HUB[0] && name === HUB[1]) || name === `nexus:${pack}`;
}

function nameOk(pack: string, name: string): boolean {
  if (isEntry(pack, name)) return true;
  const prefix = `nexus:${pack}-`;
  const rest = name.startsWith(prefix) ? name.slice(prefix.length) : name;
  return rest !== name && rest !== pack && rest !== '';
}

function folderFor(name: string): string {
  return name.replaceAll(':', '-');
}

// Why data is not {"packs": {id: {"skills": {key: {name, path}}}}}; empty when it is.
function shapeErrors(data: unknown): string[] {
  const packs = isObject(data) ? data.packs : undefined;
  if (!isObject(packs) || !Object.values(packs).every(isObject)) {
    return [`${PACKS_NAME}: packs must be an object of pack objects`];
  }
  const errors: string[] = [];
  for (const [packId, pack] of Object.entries(packs as Packs)) {
    const skills = pack.skills ?? {};
    if (!isObject(skills)) {
      errors.push(`${PACKS_NAME}: pack ${packId}: skills must be an object`);
      continue;
    }
    for (const [key, skill] of Object.entries(skills)) {
      const fields = isObject(skill) ? skill : {};
      const { name, path } = fields;
      if (typeof name !== 'string' || typeof path !== 'string' || !SAFE_PATH.test(path)) {
        errors.push(`${PACKS_NAME}: pack ${packId}: skill ${key} needs a string name and a safe relative path`);
      }
    }
  }
  return errors;
}

// The packs object of packs.json, or null after recording why it cannot be used.
function loadPacks(errors: string[]): Packs | null {
  if (!isFile(PACKS_FILE)) {
    errors.push(`${PACKS_NAME}: missing`);
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(readText(PACKS_FILE)) as unknown;
  } catch (error) {
    errors.push(`${PACKS_NAME}: ${(error as Error).message}`);
    return null;
  }
  const problems = shapeErrors(data);
  if (problems.length > 0) {
    errors.push(...problems);
    return null;
  }
  return (data as { packs: Packs }).packs;
}

function skillsOf(pack: JsonObject): [string, Skill][] {
  return Object.entries((pack.skills ?? {}) as Record<string, Skill>);
}

// One listed skill; returns its folder when its SKILL.md exists.
function checkSkill(pack: string, key: string, skill: Skill, errors: string[], notes: string[]): string | null {
  const parts = pathParts(skill.path);
  const normal = parts.join('/');
  const folder = join(REPO, normal);
  const name = skill.name;
  if (parts.slice(0, -1).join('/') !== 'skills') {
    errors.push(`${PACKS_NAME}: skill ${key} of pack ${pack}: path ${skill.path} must be skills/<folder>`);
    return null;
  }
  const skillMd = join(folder, 'SKILL.md');
  if (!isFile(skillMd)) {
    notes.push(`${PACKS_NAME}: skill ${key} (${name}) of pack ${pack} is planned; ${skill.path} does not exist yet`);
    return null;
  }
  const rel = `${normal}/SKILL.md`;
  const found = skillName(skillMd);
  if (found === null) errors.push(`${rel}: no name in the frontmatter`);
  else if (found !== name) {
    errors.push(`${PACKS_NAME}: skill ${key} of pack ${pack} names ${name}, but its SKILL.md says ${found}`);
  }
  if (!nameOk(pack, name)) errors.push(`${rel}: name ${name} must be nexus:${pack} or nexus:${pack}-<skill>`);
  if (basename(folder) !== folderFor(name)) errors.push(`${rel}: folder ${basename(folder)} must be ${folderFor(name)}`);
  return folder;
}

// Every listed skill and every skill folder; returns [{name: path}, {pack: entry skill name}].
function checkPacks(packs: Packs, errors: string[], notes: string[]): [Map<string, string>, Map<string, string>] {
  const seen = new Map<string, string>();
  const entries = new Map<string, string>();
  const listed = new Set<string>();
  for (const [pack, data] of Object.entries(packs)) {
    for (const [key, skill] of skillsOf(data)) {
      const folder = checkSkill(pack, key, skill, errors, notes);
      if (folder === null) continue;
      const { name, path: rel } = skill;
      const earlier = seen.get(name);
      if (earlier !== undefined) errors.push(`${rel}: name ${name} is also used by ${earlier}`);
      seen.set(name, rel);
      listed.add(realpathSync(folder));
      if (isEntry(pack, name)) entries.set(pack, name);
    }
  }
  for (const folder of subfolders(SKILLS).sort()) {
    const skillMd = join(SKILLS, folder, 'SKILL.md');
    if (isFile(skillMd) && !listed.has(realpathSync(join(SKILLS, folder)))) {
      errors.push(`skills/${folder}/SKILL.md: not listed in ${PACKS_NAME}`);
    }
  }
  return [seen, entries];
}

// Every pack says how much it needs its setup.
function checkNeeds(packs: Packs, errors: string[]): void {
  for (const [packId, pack] of Object.entries(packs)) {
    if (!NEEDS.includes(pack.setup)) {
      errors.push(`${PACKS_NAME}: pack ${packId}: setup must be required, recommended or optional`);
    }
  }
}

// The catalog repeats each valid setup need of packs.json.
function checkRowNeeds(packs: Packs, needs: Map<string, string | undefined>, errors: string[]): void {
  for (const [packId, pack] of Object.entries(packs)) {
    const here = needs.get(packId);
    if (!needs.has(packId) || !NEEDS.includes(pack.setup) || here === pack.setup) continue;
    errors.push(`${CATALOG_REL}: pack ${packId}: setup is ${here ?? 'missing'} here and ${String(pack.setup)} in ${PACKS_NAME}`);
  }
}

function checkCatalog(errors: string[], entries: Map<string, string>, packs: Packs): void {
  if (!isFile(CATALOG)) {
    errors.push(`${CATALOG_REL}: missing`);
    return;
  }
  const listed = new Map<string, string>();
  const needs = new Map<string, string | undefined>();
  for (const [, pack, entry, need] of readText(CATALOG).matchAll(CATALOG_ROW)) {
    if (listed.has(pack as string)) errors.push(`${CATALOG_REL}: pack ${pack} has more than one row`);
    listed.set(pack as string, entry as string);
    needs.set(pack as string, need);
  }
  checkRowNeeds(packs, needs, errors);
  for (const [pack, entry] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    if (listed.get(pack) !== entry) errors.push(`${CATALOG_REL}: no row for pack ${pack} (entry skill ${entry})`);
  }
  for (const pack of [...listed.keys()].filter((id) => !entries.has(id)).sort()) {
    errors.push(`${CATALOG_REL}: row for pack ${pack}, which has no entry skill in the repository`);
  }
}

export function main(args: string[]): number {
  if (args.length > 0) {
    process.stderr.write('usage: scripts/check-names\n');
    return 2;
  }
  const errors: string[] = [];
  const notes: string[] = [];
  const packs = loadPacks(errors);
  let seen = new Map<string, string>();
  let entries = new Map<string, string>();
  if (packs !== null) {
    [seen, entries] = checkPacks(packs, errors, notes);
    checkNeeds(packs, errors);
    checkCatalog(errors, entries, packs);
  }
  for (const note of notes) process.stderr.write(`note: ${note}\n`);
  for (const error of errors) process.stderr.write(`error: ${error}\n`);
  process.stdout.write(`${seen.size} skills, ${entries.size} packs with an entry skill, ${errors.length} errors\n`);
  return errors.length > 0 ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));

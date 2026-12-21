// Helpers for the tests of the pack skills (qa, idea, arch): reading skill and reference files, cutting a Markdown
// document into its sections, the small YAML subset the settings templates use, the JSON Schema keywords the settings
// schemas use, and a real YAML 1.1 reader (ruby) for the checks that must see what such a reader makes of a file.
//
// The text helpers keep the semantics of the Python helpers they replace: `section` cuts at the first `## <heading>`
// substring (not only at the start of a line), and a missing marker throws, as `str.split(...)[1]` did.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ON_WINDOWS } from './platform.mts';

export { countOf, subtest } from './checks.mts';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function repoPath(...parts: string[]): string {
  return join(REPO, ...parts);
}

export function read(path: string): string {
  return readFileSync(path, 'utf8');
}

export function readBytes(path: string): Buffer {
  return readFileSync(path);
}

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Dict = Record<string, any>;

export function readJson(path: string): Dict {
  return JSON.parse(read(path)) as Dict;
}

// ---------------------------------------------------------------------------------------------------------------
// Text

/** Everything after the first `marker`; throws when the marker is missing. */
export function after(text: string, marker: string): string {
  const at = text.indexOf(marker);
  if (at === -1) throw new Error(`text has no ${JSON.stringify(marker)}`);
  return text.slice(at + marker.length);
}

/** Everything before the first `marker` (the whole text when it is missing). */
export function before(text: string, marker: string): string {
  const at = text.indexOf(marker);
  return at === -1 ? text : text.slice(0, at);
}

/** The position of `part` in `text`; throws when it is missing (Python's str.index). */
export function indexOf(text: string, part: string): number {
  const at = text.indexOf(part);
  if (at === -1) throw new Error(`text has no ${JSON.stringify(part)}`);
  return at;
}

/** The body of a `## <heading>` section. */
export function section(text: string, heading: string): string {
  return before(after(text, `## ${heading}`), '\n## ');
}

/** The body of a `### <heading>` section. */
export function subsection(text: string, heading: string): string {
  return before(before(after(text, `### ${heading}`), '\n## '), '\n### ');
}

/** The text of numbered step `number` of a workflow's Steps list. */
export function step(text: string, number: number): string {
  return before(after(text, `\n${number}. **`), `\n${number + 1}. **`);
}

/** The key: value lines between the first two --- lines, values unquoted. */
export function frontMatter(text: string): Record<string, string> {
  let block = before(text, '\n---');
  if (block.startsWith('---\n')) block = block.slice(4);
  const pairs: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    const key = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1).trim();
    if (value.length > 1 && value[0] === value[value.length - 1] && '\'"'.includes(value[0]!)) value = value.slice(1, -1);
    pairs[key] = value;
  }
  return pairs;
}

/** The key: value lines of an agent source's front matter (split at the first `: `); JSON values stay as text. */
export function agentFront(path: string): Record<string, string> {
  let block = before(read(path), '\n---\n');
  if (block.startsWith('---\n')) block = block.slice(4);
  const pairs: Record<string, string> = {};
  for (const line of block.split('\n')) {
    const at = line.indexOf(': ');
    if (at === -1) throw new Error(`front matter line without ": ": ${JSON.stringify(line)}`);
    pairs[line.slice(0, at)] = line.slice(at + 2);
  }
  return pairs;
}

/** The text between `<!-- render-agents:<name> begin -->` and its end marker, or null when there is no such pair. */
export function region(text: string, name: string): string | null {
  const begin = `<!-- render-agents:${name} begin -->`;
  const end = `<!-- render-agents:${name} end -->`;
  return text.includes(begin) ? before(after(text, begin), end) : null;
}

/** The cells of one Markdown table row; `\|` inside a cell is a pipe. */
export function splitCells(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|')) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/** Lines the way Python's str.splitlines gives them (no empty last line for a final newline). */
export function lines(text: string): string[] {
  const parts = text.split(/\r\n|\r|\n/);
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/** `<word>`, `<path>` of every route row of an entry skill: `| `word` | ... | `workflows/word.md` |`. */
export function routeRows(text: string): [string, string][] {
  return [...text.matchAll(/^\| `([a-z]+)` \| .* \| `(workflows\/[a-z]+\.md)` \|$/gm)].map((m) => [m[1]!, m[2]!]);
}

/** `<kind>`, `<pack>` of every session state command in the text: `set --pack qa`, `clear --pack qa`. */
export function stateCommands(text: string): [string, string][] {
  return [...text.matchAll(/`(set|clear) --pack ([a-z]+)/g)].map((m) => [m[1]!, m[2]!]);
}

/** The text with every regular-expression character escaped, to build a pattern from a literal (re.escape). */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whether the text holds a here-document start such as `<<EOF` or `<<-'EOT'`. */
export function hasHeredoc(text: string): boolean {
  return /<<-?\s*['"]?[A-Za-z_]+/.test(text);
}

// ---------------------------------------------------------------------------------------------------------------
// Assertions with the argument order of the Python ones: (member, container)

function shown(value: unknown, limit = 240): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
}

function contains(container: string | readonly unknown[] | object, member: string): boolean {
  if (typeof container === 'string') return container.includes(member);
  if (Array.isArray(container)) return container.includes(member);
  return Object.hasOwn(container, member);
}

export function assertIn(member: string, container: string | readonly unknown[] | object, message?: string): void {
  assert.ok(contains(container, member), message ?? `${shown(member)} is not in ${shown(container)}`);
}

export function assertNotIn(member: string, container: string | readonly unknown[] | object, message?: string): void {
  assert.ok(!contains(container, member), message ?? `${shown(member)} should not be in ${shown(container)}`);
}

/** Every part is in the text; the failure names the part. */
export function assertAllIn(parts: readonly string[], text: string): void {
  for (const part of parts) assertIn(part, text);
}

export function assertRegex(text: string, pattern: RegExp): void {
  assert.ok(pattern.test(text), `${shown(text)} does not match ${pattern}`);
}

export function assertNotRegex(text: string, pattern: RegExp): void {
  assert.ok(!pattern.test(text), `${shown(text)} should not match ${pattern}`);
}

/** `first` is found in the text before `second` (both must be there). */
export function assertBefore(text: string, first: string, second: string): void {
  assert.ok(indexOf(text, first) < indexOf(text, second), `${shown(first)} should come before ${shown(second)}`);
}

// ---------------------------------------------------------------------------------------------------------------
// The small YAML subset of the settings templates

/** A scalar of the small YAML subset the settings templates use. */
export function scalar(raw: string): Json {
  const text = raw.trim();
  if (text === 'null' || text === '~' || text === '') return null;
  if (text === 'true' || text === 'false') return text === 'true';
  if (text === '{}') return {};
  if (text.startsWith('[') && text.endsWith(']')) {
    return text.slice(1, -1).split(',').filter((part) => part.trim() !== '').map(scalar);
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    const map: { [key: string]: Json } = {};
    for (const part of text.slice(1, -1).split(',')) {
      if (part.trim() === '') continue;
      const colon = part.indexOf(':');
      map[(colon === -1 ? part : part.slice(0, colon)).trim()] = scalar(colon === -1 ? '' : part.slice(colon + 1));
    }
    return map;
  }
  if (text[0] === "'" || text[0] === '"') return text.slice(1, -1);
  return /^\d+$/.test(text) ? Number(text) : text;
}

/** Parses block maps, inline `{ a: b }` maps, inline `[a, b]` lists and scalars, with `#` comments. */
export function parseSettings(text: string): Dict {
  const parsed: [indent: number, line: string][] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimStart().startsWith('#') ? '' : raw.replace(/\s+#.*$/, '').trimEnd();
    if (line.trim() !== '') parsed.push([line.length - line.trimStart().length, line.trim()]);
  }
  const root: Dict = {};
  const stack: [number, Dict][] = [[-1, root]];
  for (const [indent, line] of parsed) {
    const colon = line.indexOf(':');
    const key = (colon === -1 ? line : line.slice(0, colon)).trim();
    const value = colon === -1 ? '' : line.slice(colon + 1);
    while (stack[stack.length - 1]![0] >= indent) stack.pop();
    const parent = stack[stack.length - 1]![1];
    if (value.trim() !== '') {
      parent[key] = scalar(value);
    } else {
      const child: Dict = {};
      parent[key] = child;
      stack.push([indent, child]);
    }
  }
  return root;
}

// ---------------------------------------------------------------------------------------------------------------
// The JSON Schema keywords the settings schemas use

function kindOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value; // object, string, boolean
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Errors of `value` against the schema; the same keywords and messages the Python validator had. */
export function schemaErrors(value: unknown, schema: Dict, root: Dict): string[] {
  if ('$ref' in schema) {
    let target: Dict = root;
    for (const part of String(schema.$ref).replace(/^#\//, '').split('/')) target = target[part];
    return schemaErrors(value, target, root);
  }
  const errors: string[] = [];
  const kinds = schema.type;
  const kind = kindOf(value);
  if (kinds !== undefined && !(Array.isArray(kinds) ? kinds : [kinds]).includes(kind)) {
    return [`type ${kind} is not ${JSON.stringify(kinds)}`];
  }
  if ('const' in schema && !sameValue(value, schema.const)) errors.push(`${JSON.stringify(value)} is not ${JSON.stringify(schema.const)}`);
  if ('enum' in schema && !(schema.enum as unknown[]).some((item) => sameValue(item, value))) {
    errors.push(`${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  }
  if (typeof value === 'boolean') return errors;
  if (typeof value === 'number' && Number.isInteger(value)) {
    if (value < (schema.minimum ?? value)) errors.push(`${value} is below ${schema.minimum}`);
    if (value > (schema.maximum ?? value)) errors.push(`${value} is above ${schema.maximum}`);
  }
  if (typeof value === 'string') {
    if ('pattern' in schema && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${JSON.stringify(value)} does not match ${schema.pattern}`);
    }
    if (value.length < (schema.minLength ?? 0)) errors.push('too short');
  }
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0)) errors.push('too few items');
    if (schema.uniqueItems && new Set(value.map(String)).size !== value.length) errors.push('items are not unique');
    for (const item of value) errors.push(...schemaErrors(item, schema.items ?? {}, root).map((e) => `item: ${e}`));
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const object = value as Dict;
    for (const name of (schema.required ?? []) as string[]) if (!(name in object)) errors.push(`missing ${name}`);
    const props: Dict = schema.properties ?? {};
    const namePattern: string | undefined = schema.propertyNames?.pattern;
    const extra = schema.additionalProperties;
    for (const [name, item] of Object.entries(object)) {
      if (namePattern && !new RegExp(namePattern).test(name)) errors.push(`name ${JSON.stringify(name)} does not match ${namePattern}`);
      if (name in props) errors.push(...schemaErrors(item, props[name], root).map((e) => `${name}: ${e}`));
      else if (extra === false) errors.push(`unknown key ${name}`);
      else if (extra !== null && typeof extra === 'object') errors.push(...schemaErrors(item, extra, root).map((e) => `${name}: ${e}`));
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------------------------
// A real YAML 1.1 reader (ruby), for the checks that must see what such a reader makes of a settings file

const RUBY_YAML = ['-ryaml', '-rjson', '-e', 'puts JSON.generate(YAML.load(ARGV[0]))'];

/** Whether `ruby` can be started here. */
export function rubyInstalled(): boolean {
  return spawnSync('ruby', ['-e', '0'], { encoding: 'utf8' }).error === undefined;
}

/** The value a real YAML 1.1 reader makes of `text`. */
export function rubyLoad(text: string): Dict {
  const result = spawnSync('ruby', [...RUBY_YAML, text], { encoding: 'utf8', timeout: 30_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout) as Dict;
}

// ---------------------------------------------------------------------------------------------------------------
// Running a repository script as a process (the extensionless wrapper, the way AGENTS.md and the git hooks call it)

export interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

export function runScript(name: string, args: string[] = []): Run {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  // Windows cannot start the extensionless shell wrapper, so the TypeScript script behind it is started with Node, as
  // scripts/run-tests.mts is in CI. The wrapper itself is tested by tests/scripts.test.mts.
  const [command, commandArgs] = ON_WINDOWS ? [process.execPath, [join(REPO, 'scripts', `${name}.mts`), ...args]] : [join(REPO, 'scripts', name), args];
  const result = spawnSync(command, commandArgs, { cwd: REPO, env, encoding: 'utf8', timeout: 300_000 });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

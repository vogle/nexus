// Helpers for the tests of the arch pack's documents (arch.test.mts, arch-workflows.test.mts, arch-agents.test.mts):
// the Markdown readers they share, and the paths and lists the pack's documents are checked against.
//
// Text is cut the way the Python tests cut it: `after`/`before` split at the first occurrence, and `sectionOf` takes
// the text of a `## <heading>` section up to the next `## ` line. A marker that is not in the text is an error, so a
// renamed heading fails the test instead of passing on an empty string. The reader functions come from packs.mts.

import assert from 'node:assert/strict';
import { join } from 'node:path';

import { linesOf, REPO } from './checks.mts';
import { after, before, escapeRegExp, read, section, splitCells } from './packs.mts';

export { REPO };
// The generic readers are the shared ones in packs.mts, re-exported so a test imports everything from one place.
export {
  after, agentFront, before, frontMatter, parseSettings, read, region, routeRows, schemaErrors, splitCells,
  stateCommands,
} from './packs.mts';
export { escapeRegExp as escapeRegex, section as sectionOf };

export const PACKS = join(REPO, 'packs.json');
export const SKILL_DIR = join(REPO, 'skills', 'nexus-arch');
export const SKILL = join(SKILL_DIR, 'SKILL.md');
export const CATALOG = join(REPO, 'skills', 'nexus', 'references', 'packs.md');
export const REFERENCES = join(SKILL_DIR, 'references');
export const FORMATS = join(REFERENCES, 'formats.md');
export const KINDS = join(REFERENCES, 'rfp-kinds.md');
export const DESIGN_TEMPLATE = join(REFERENCES, 'design-template.md');
export const TRACE_FIXTURE = join(REPO, 'tests', 'fixtures', 'arch', 'trace');
export const TRACE_CHECK = join(SKILL_DIR, 'scripts', 'trace-check.mts');
export const RFP_FIXTURES = join(REPO, 'tests', 'fixtures', 'arch', 'rfp');
export const WORKFLOWS = join(SKILL_DIR, 'workflows');
export const SCHEMA = join(REFERENCES, 'arch-schema.json');
export const TEMPLATE = join(REFERENCES, 'arch-template.yaml');
export const NOTICES = join(REPO, 'THIRD_PARTY_NOTICES');
export const DEV_REFERENCES = join(REPO, 'skills', 'nexus-dev', 'references');
export const DEV_SPEC = join(REPO, 'skills', 'nexus-dev', 'workflows', 'spec.md');
export const AGENT_SOURCE = join(REFERENCES, 'agents', 'reviewer.md');
export const AGENT_CONTRACT = join(REFERENCES, 'agent-contract.md');
export const DEV_REVIEWER = join(DEV_REFERENCES, 'agents', 'reviewer.md');
export const DEV_CONTRACT = join(DEV_REFERENCES, 'agent-contract.md');

export const ROUTES = ['setup', 'intake', 'design', 'review', 'export'];
export const REGISTER_COLUMNS = ['id', 'generated', 'source file', 'page or section', 'category', 'priority', 'statement',
  'design requirement', 'reason'];
export const MATRIX_COLUMNS = ['requirement id', 'source', 'statement summary', 'priority', 'design elements',
  'verification method', 'acceptance', 'status'];
export const METHODS = ['Analysis', 'Demonstration', 'Inspection', 'Test'];
export const SAMPLE_KINDS = ['kr-public', 'na-public', 'jp-enterprise', 'private'];
export const GENERATED_ID = /^R-\d+$/;
export const TEMPLATE_SECTIONS = ['Source and scope', 'Terms and id prefixes', 'Requirements overview', 'Approach',
  'System context', 'Cross-cutting rules', 'Data and interfaces', 'Design elements', 'Decisions',
  'Structure, runtime and deployment', 'Verification', 'Risks and open questions', 'SPEC candidates'];
// arc42's twelve section topics, by meaning and in arc42's own order.
export const ARC42_TOPICS = ['introduction and goals', 'constraints', 'context', 'solution strategy', 'building blocks',
  'runtime', 'deployment', 'crosscutting', 'decisions', 'quality', 'risks', 'glossary'];
// The arc42 topic (an index into ARC42_TOPICS) that each of our sections is closest to; null for a section with no
// arc42 counterpart. A section that spans several topics takes the one it mainly answers.
export const ARC42_COUNTERPART: Record<string, number | null> = {
  'Source and scope': 0, 'Terms and id prefixes': 11, 'Requirements overview': 1, 'Approach': 3, 'System context': 2,
  'Cross-cutting rules': 7, 'Decisions': 8, 'Design elements': 4, 'Structure, runtime and deployment': 5,
  'Data and interfaces': null, 'Verification': 9, 'Risks and open questions': 10, 'SPEC candidates': null,
};
// The template fails when 8 or more of its sections follow arc42's relative order.
export const MOST_IN_ARC42_ORDER = 7;
export const UNCONFIRMED_MARK = 'common in practice, not from an official source';
export const KIND_FIELDS = ['Detection signs', 'Requirements are in', 'Id pattern', 'Priority words', 'Not-design markers',
  'Notes'];
export const TOOLS = ['pandoc', 'pdftotext', 'textutil', 'uv'];
export const HEREDOC = /<<-?\s*['"]?[A-Za-z_]+/;
export const PIPED_TEXT = /\|\s*(sh|bash|zsh|node|python3?|pandoc|uv|xargs|tee)\b|\b(echo|printf)\b|\bcat\s+<</;
export const APPROVED_MARK = 'approved: <YYYY-MM-DD>, by user';
export const STATE_PREFIX = 'set --pack arch --stage';
export const XLSX_READ = 'uv run --no-project --with openpyxl python -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" read';
export const XLSX_WRITE = 'uv run --no-project --with openpyxl python -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write';
export const CSV_WRITE = 'python3 -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write';
export const TRACE_RUN = 'node "${CLAUDE_SKILL_DIR}/scripts/trace-check.mts" <docs_dir>/<id>';
export const PROSE_RUN = 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" --lang <language.docs>';
export const MOAI_NOTICE = 'Modified from MoAI-ADK (Apache-2.0)';
export const FINGERPRINT = '{ git rev-parse HEAD; git status --porcelain=v1 -uall; git diff HEAD --binary; '
  + 'git ls-files --others --exclude-standard -z | xargs -0 git hash-object --; } | git hash-object --stdin';

// ---------------------------------------------------------------------------------------------------------------
// Reading and cutting text

export function workflow(name: string): string {
  return read(join(WORKFLOWS, `${name}.md`));
}

/** The text of the first line that starts with `prefix`; the line must exist. */
export function lineStarting(text: string, prefix: string): string {
  const found = linesOf(text).find((line) => line.startsWith(prefix));
  assert.notEqual(found, undefined, `no line starts with ${JSON.stringify(prefix)}`);
  return found!;
}

function everywhere(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
}

/** The first group of every match of `pattern` in `text`. */
export function matches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(everywhere(pattern))].map((m) => m[1]!);
}

/** Every whole match of `pattern` in `text` (Python's findall for a pattern without groups). */
export function findAll(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(everywhere(pattern))].map((m) => m[0]);
}

/** The `## ` headings of a text, in order. */
export function headings(text: string): string[] {
  return matches(text, /^## (.+)$/gm);
}

// ---------------------------------------------------------------------------------------------------------------
// Tables and the register

const SEPARATOR_CELL = /^:?-+:?$/;

function isSeparator(row: string[]): boolean {
  return row.every((cell) => SEPARATOR_CELL.test(cell));
}

/** The first table after a `## <heading>` line, as rows of cells, separator dropped. */
export function tableAfter(text: string, heading: string): string[][] {
  const body = before(after(text, `## ${heading}`), '\n## ');
  const rows = linesOf(body).filter((line) => line.trim().startsWith('|')).map(splitCells);
  return rows.filter((row) => !isSeparator(row));
}

export type Row = Record<string, string>;

/** The rows of a register file as objects keyed by column name. */
export function registerRows(path: string): { header: string[]; rows: Row[] } {
  const rows = linesOf(read(path)).filter((line) => line.trim().startsWith('|')).map(splitCells);
  const header = rows[0]!;
  const body = rows.slice(1).filter((row) => !isSeparator(row));
  return {
    header,
    rows: body.map((row) => {
      assert.equal(row.length, header.length, `a row of ${path} has ${row.length} cells, not ${header.length}`);
      return Object.fromEntries(header.map((name, index) => [name, row[index]!]));
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// rfp-kinds.md

/** rfp-kinds.md: kind name -> the text of its `## <kind>` section (a kind name is lower case, like `private`). */
export function kindSections(): Map<string, string> {
  const parts = read(KINDS).split(/^## /m).slice(1);
  const found = new Map<string, string>();
  for (const part of parts) {
    const name = before(part, '\n').trim();
    if (/^[a-z]+(?:-[a-z]+)?$/.test(name)) found.set(name, part);
  }
  return found;
}

/** The text of the `- **<label>**:` bullet, with its indented lines, up to the next top-level bullet. */
export function kindField(section: string, label: string): string | null {
  const match = new RegExp(`^- \\*\\*${escapeRegExp(label)}\\*\\*:(.*?)(?=^- \\*\\*|(?![^]))`, 'ms').exec(section);
  return match ? match[1]! : null;
}

export function kindIdPattern(section: string): RegExp {
  const field = kindField(section, 'Id pattern');
  assert.notEqual(field, null, 'no Id pattern bullet');
  const code = /`([^`]+)`/.exec(field!);
  assert.notEqual(code, null, 'the Id pattern bullet has no backticked pattern');
  return new RegExp(code![1]!);
}

/** The not-design marker strings: the first backticked text of each indented bullet under the label. */
export function kindMarkers(section: string): string[] {
  const field = kindField(section, 'Not-design markers');
  assert.notEqual(field, null, 'no Not-design markers bullet');
  return matches(field!, /^\s+- `([^`]+)`/m);
}

export type RfpSection = { headings: string[]; body: string };

/** rfp.md as a list of {headings: the heading texts from the top down, body} per heading. */
export function rfpSections(text: string): RfpSection[] {
  const sections: RfpSection[] = [];
  let stack: Array<[number, string]> = [];
  let body: string[] = [];
  const close = (): void => {
    if (stack.length > 0) sections.push({ headings: stack.map(([, name]) => name), body: body.join('\n') });
  };
  for (const line of linesOf(text)) {
    const heading = /^(#+)[ \t]+(.*\S)[ \t]*$/.exec(line);
    if (heading) {
      close();
      body = [];
      const level = heading[1]!.length;
      stack = [...stack.filter(([depth]) => depth < level), [level, heading[2]!]];
    } else {
      body.push(line);
    }
  }
  close();
  return sections;
}

// ---------------------------------------------------------------------------------------------------------------
// design.md and the design template

const FENCE_LINE = /^[ \t]*(`{3,}|~{3,})/;

/** The text with the lines of fenced code blocks removed. */
export function outsideFences(text: string): string {
  const kept: string[] = [];
  let fence: string | null = null;
  for (const line of linesOf(text)) {
    const match = FENCE_LINE.exec(line);
    if (match && fence === null) fence = match[1]![0]!;
    else if (match && match[1]![0] === fence) fence = null;
    else if (fence === null) kept.push(line);
  }
  return kept.join('\n');
}

/** The bodies of the fenced blocks that open with ```<language>. */
export function fencedBlocks(text: string, language: string): string[] {
  return matches(text, new RegExp(`^\`\`\`${language}[^\\n]*\\n(.*?)^\`\`\``, 'gms'));
}

export type DesignElement = { heading: string; body: string[] };

/** The `### D-` headings with their bodies, read the way trace-check reads them: the body runs to the next heading
 * of level 1 to 3. `text` has no fenced blocks in it. */
export function designElements(text: string): DesignElement[] {
  const elements: DesignElement[] = [];
  let current: DesignElement | null = null;
  for (const line of linesOf(text)) {
    if (/^#{1,3}[ \t]/.test(line)) current = null;
    if (/^###[ \t]+D-/.test(line)) {
      current = { heading: line, body: [] };
      elements.push(current);
    } else if (current) {
      current.body.push(line);
    }
  }
  return elements;
}

/** A regex constant of trace-check.mts (`const NAME = /.../;`), as a RegExp. */
export function scriptRegex(name: string): RegExp {
  const found = new RegExp(`const ${name} = /(.+)/;`).exec(read(TRACE_CHECK));
  assert.notEqual(found, null, `no regex constant ${name} in trace-check.mts`);
  return new RegExp(found![1]!);
}

export function hasTraceOrAdded(body: string[]): boolean {
  return body.some((line) => /^(traces|added):[ \t]*\S/i.test(line));
}

/** The length of the longest run of `indexes` (a subsequence, not necessarily adjacent) that only goes up. */
export function longestInOrder(indexes: number[]): number {
  const lengths: number[] = [];
  indexes.forEach((value, position) => {
    let best = 0;
    for (let earlier = 0; earlier < position; earlier += 1) {
      if (indexes[earlier]! < value) best = Math.max(best, lengths[earlier]!);
    }
    lengths.push(1 + best);
  });
  return lengths.length === 0 ? 0 : Math.max(...lengths);
}

// ---------------------------------------------------------------------------------------------------------------
// The settings template and schema

// ---------------------------------------------------------------------------------------------------------------
// Pandoc commands

/** The commands a text gives for pandoc: backtick spans that start with `pandoc` and have arguments. */
export function pandocCommands(text: string): string[] {
  return matches(text, /`([^`\n]+)`/g).filter((span) => {
    const words = span.split(/\s+/).filter(Boolean);
    return words[0] === 'pandoc' && words.length > 1;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Assertions on text

/** Every part is in the text (a missing part is named in the failure). */
export function assertIncludes(text: string, ...parts: string[]): void {
  for (const part of parts) assert.ok(text.includes(part), `${JSON.stringify(part)} is not in the text`);
}

/** No part is in the text. */
export function assertExcludes(text: string, ...parts: string[]): void {
  for (const part of parts) assert.ok(!text.includes(part), `${JSON.stringify(part)} is in the text`);
}

/** The position of `part` in `text` (Python's str.index): the part must be there. */
export function indexIn(text: string, part: string): number {
  const at = text.indexOf(part);
  assert.notEqual(at, -1, `${JSON.stringify(part)} is not in the text`);
  return at;
}

/** The text has neither a here document nor text piped through the shell: no command is built from document text. */
export function assertNoShellText(text: string): void {
  assert.doesNotMatch(text, HEREDOC);
  assert.doesNotMatch(text, PIPED_TEXT);
}

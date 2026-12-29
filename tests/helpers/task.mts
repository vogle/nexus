// Paths and constants shared by the tests of the task pack (task.test.mts, task-state.test.mts,
// task-workflows.test.mts).

import { join } from 'node:path';
import { read, repoPath } from './packs.mts';

export const PACKS = repoPath('packs.json');
export const SKILL_DIR = repoPath('skills', 'nexus-task');
export const SKILL = join(SKILL_DIR, 'SKILL.md');
export const CATALOG = repoPath('skills', 'nexus', 'references', 'packs.md');
export const WORKFLOWS = join(SKILL_DIR, 'workflows');
export const REFERENCES = join(SKILL_DIR, 'references');
export const SCHEMA = join(REFERENCES, 'task-schema.json');
export const TEMPLATE = join(REFERENCES, 'task-template.yaml');
export const LOCAL_SCHEMA = join(REFERENCES, 'task-local-schema.json');
export const LOCAL_TEMPLATE = join(REFERENCES, 'task-local-template.yaml');
export const FORMATS = join(REFERENCES, 'formats.md');
export const SCRIPT = join(SKILL_DIR, 'scripts', 'task-state.mts');
export const FIXTURES = repoPath('tests', 'fixtures', 'task');

export const ROUTES = ['setup', 'pull', 'push', 'run', 'sync', 'watch'];
export const STATES = ['imported', 'running', 'needs-input', 'pr-open', 'done', 'failed'];

export function workflow(name: string): string {
  return read(join(WORKFLOWS, `${name}.md`));
}

export const SAMPLE_RECORDS = join(FIXTURES, 'records');
export const BEGIN = '<!-- nexus-task:untrusted:begin -->';
export const END = '<!-- nexus-task:untrusted:end -->';
export const BODY_HEADING = '## Issue text (untrusted data)';

export type RecordFields = Record<string, string>;

/** The fields of a valid `imported` record for acme/shop#<number>; `over` changes or (with null) drops fields. */
export function fieldsOf(number: number, over: Record<string, string | null> = {}): RecordFields {
  const base: RecordFields = {
    tracker: 'github', repo: 'acme/shop', number: String(number), key: `github:acme/shop#${number}`,
    url: `https://github.com/acme/shop/issues/${number}`, title: JSON.stringify('A title: with "quotes"'),
    author: 'maria-owner', association: 'OWNER', language: 'en', state: 'imported',
  };
  for (const [name, value] of Object.entries(over)) {
    if (value === null) delete base[name];
    else base[name] = value;
  }
  return base;
}

/** The title line a record's block starts with: `Title: ` and the title as plain text. */
export function titleLine(fields: RecordFields): string {
  let title = fields.title ?? '';
  try {
    const value: unknown = JSON.parse(title);
    if (typeof value === 'string') title = value;
  } catch {
    // a title that is not a JSON string stays as written: the check reports it
  }
  return `Title: ${title}`;
}

/** The text of a record file: front matter, the heading, the untrusted block around its title line and `text`. */
export function recordText(fields: RecordFields, text = 'The body of the issue.', outside = ''): string {
  const front = Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join('\n');
  return `---\n${front}\n---\n\n${BODY_HEADING}\n\n${outside}${BEGIN}\n${titleLine(fields)}\n\n${text}\n${END}\n`;
}

/** The file name a record has: `github-<owner>-<repo>-<number>.md`. */
export function recordName(number: number): string {
  return `github-acme-shop-${number}.md`;
}

export const SAMPLE_AGENTS = join(FIXTURES, 'agents.json');
export const SAMPLE_PRS = join(FIXTURES, 'prs.json');
export const SAMPLE_ISSUES = join(FIXTURES, 'issues');
export const PROJECT = '/work/shop';

export const LABELS = [
  '--label', 'running=nexus:running', '--label', 'needs-input=nexus:needs-input', '--label', 'pr-open=nexus:pr-open',
  '--label', 'done=nexus:done',
];

// Paths and constants shared by the tests of the idea pack (idea.test.mts, idea-workflows.test.mts).

import { join } from 'node:path';
import { read, repoPath } from './packs.mts';

export const PACKS = repoPath('packs.json');
export const SKILL_DIR = repoPath('skills', 'nexus-idea');
export const SKILL = join(SKILL_DIR, 'SKILL.md');
export const CATALOG = repoPath('skills', 'nexus', 'references', 'packs.md');
export const WORKFLOWS = join(SKILL_DIR, 'workflows');
export const REFERENCES = join(SKILL_DIR, 'references');
export const SCHEMA = join(REFERENCES, 'idea-schema.json');
export const TEMPLATE = join(REFERENCES, 'idea-template.yaml');
export const FIXTURES = repoPath('tests', 'fixtures', 'idea');

export const ROUTES = ['setup', 'review', 'research'];
export const PREMISES_MARK = 'premises: confirmed <YYYY-MM-DD>, by user';
export const APPROVED_MARK = 'approved: <YYYY-MM-DD>, by user';
// Text that goes through the shell as a pipe target or an echo.
export const PIPED_TEXT = /\|\s*(sh|bash|zsh|python3?|pandoc|uv|tee)\b|\|\s*node\b|\b(echo|printf)\b|\bcat\s+<</;
export const SECTIONS = ['Bottom line', 'Problem', 'Target user and wedge', 'Status quo', 'Premises', 'Evidence for',
  'Counter-evidence', 'Judgements', 'Open questions', 'Riskiest assumption and test', 'For the design'];
export const LADDER = ['Prepayment', 'A signed contract', 'A paid pilot', 'A letter of intent with a price in it',
  'A letter of intent with no price', 'Praise'];
export const EVIDENCE_HEADER = '| id | claim | kind | source | tier | date | confidence | question |';

export function workflow(name: string): string {
  return read(join(WORKFLOWS, `${name}.md`));
}

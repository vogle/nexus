// Paths and constants shared by the tests of the qa pack (qa.test.mts, qa-workflows.test.mts, qa-run.test.mts,
// qa-browsers.test.mts).

import { join } from 'node:path';
import { read, repoPath } from './packs.mts';

export const PACKS = repoPath('packs.json');
export const SKILL_DIR = repoPath('skills', 'nexus-qa');
export const SKILL = join(SKILL_DIR, 'SKILL.md');
export const CATALOG = repoPath('skills', 'nexus', 'references', 'packs.md');
export const WORKFLOWS = join(SKILL_DIR, 'workflows');
export const REFERENCES = join(SKILL_DIR, 'references');
export const SCHEMA = join(REFERENCES, 'qa-schema.json');
export const TEMPLATE = join(REFERENCES, 'qa-template.yaml');
export const BROWSERS = join(REFERENCES, 'browsers.md');
export const FORMATS = join(REFERENCES, 'formats.md');
export const FIXTURE = repoPath('tests', 'fixtures', 'qa', 'sample');

export const ROUTES = ['setup', 'plan', 'run', 'review'];
export const STATE_PREFIX = 'set --pack qa --stage';
export const APPROVED_MARK = 'approved: <YYYY-MM-DD>, by user';
// Text that goes through the shell as a pipe target or an echo. The one allowed pipe is the output of
// `aside repl --json` into aside-evidence.mts, which carries evidence, not document text.
export const PIPED_TEXT = new RegExp(
  '\\|\\s*(sh|bash|zsh|python3?|pandoc|uv|tee)\\b|\\|\\s*node\\b(?! "\\$\\{CLAUDE_SKILL_DIR\\}/scripts/aside-evidence\\.mts")' +
    '|\\b(echo|printf)\\b|\\bcat\\s+<<',
);
export const ASIDE_PIPE =
  'aside repl --agent claude-code --title "<id> Q-<n>" --json --file "<work>/Q-<n>.js" | ' +
  'node "${CLAUDE_SKILL_DIR}/scripts/aside-evidence.mts" "<evidence_dir>/<id>"';
export const RESULTS = ['pass', 'fail', 'blocked', 'not_run'];
export const RISK_KINDS = ['writes data', 'sends message', 'pays', 'deletes', 'logs in'];
export const PLAN_FIELDS = ['Traces', 'Target', 'Viewport', 'Kind', 'Risk', 'Steps', 'Expected'];
export const DEFAULT_ORDER = ['agent-browser', 'aside', 'playwright'];
export const REPORT_COLUMNS = ['scenario', 'result', 'tool', 'viewport', 'evidence', 'note'];

export function workflow(name: string): string {
  return read(join(WORKFLOWS, `${name}.md`));
}

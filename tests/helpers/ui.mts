// Paths and constants shared by the tests of the ui pack (ui.test.mts, ui-workflows.test.mts, design-check.test.mts).

import { join } from 'node:path';
import { read, repoPath } from './packs.mts';

export const PACKS = repoPath('packs.json');
export const SKILL_DIR = repoPath('skills', 'nexus-ui');
export const SKILL = join(SKILL_DIR, 'SKILL.md');
export const CATALOG = repoPath('skills', 'nexus', 'references', 'packs.md');
export const WORKFLOWS = join(SKILL_DIR, 'workflows');
export const REFERENCES = join(SKILL_DIR, 'references');
export const SCHEMA = join(REFERENCES, 'ui-schema.json');
export const TEMPLATE = join(REFERENCES, 'ui-template.yaml');
export const FORMATS = join(REFERENCES, 'formats.md');
export const SAMPLE = repoPath('tests', 'fixtures', 'ui', 'sample');
export const DESIGN_CHECK = join(SKILL_DIR, 'scripts', 'design-check.mts');
export const SKETCH_GALLERY = join(SKILL_DIR, 'scripts', 'sketch-gallery.mts');
export const SKETCH_IMPORT = join(SKILL_DIR, 'scripts', 'sketch-import.mts');
export const IMPORT_FIXTURES = repoPath('tests', 'fixtures', 'ui', 'import');

export const ROUTES = ['setup', 'direction', 'build', 'review'];
export const STATE_PREFIX = 'set --pack ui --stage';
export const APPROVED_MARK = 'approved: <YYYY-MM-DD>, by user';
export const DEFAULT_ORDER = ['agent-browser', 'aside', 'playwright'];
export const DEFAULT_VIEWPORTS = [375, 768, 1280, 1920];
// Text that goes through the shell as a pipe target or an echo. The one allowed pipe is the output of
// `aside repl --json` into qa's aside-evidence.mts, which carries evidence, not document text.
export const PIPED_TEXT = new RegExp(
  '\\|\\s*(sh|bash|zsh|python3?|pandoc|uv|tee)\\b|\\|\\s*node\\b(?! "\\$\\{CLAUDE_SKILL_DIR\\}/\\.\\./nexus-qa/scripts/aside-evidence\\.mts")' +
    '|\\b(echo|printf)\\b|\\bcat\\s+<<',
);

export function workflow(name: string): string {
  return read(join(WORKFLOWS, `${name}.md`));
}

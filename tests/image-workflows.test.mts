// Tests for the image pack's text: the registration in packs.json (REQ-11), the entry skill, the two workflows and the settings
// files (REQ-12, REQ-5, REQ-7; SPEC-20261221-image-pack AC-9, AC-10). Plain text checks, as for the other packs' workflows.
// Run: scripts/run-tests --only image-workflows

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { acknowledged } from '../skills/nexus-image/scripts/image-personal.mts';
import {
  after, assertAllIn, assertBefore, assertIn, assertNotIn, assertRegex, before, frontMatter, parseSettings, read, readJson, repoPath, schemaErrors, section,
} from './helpers/packs.mts';

const PACK = repoPath('skills', 'nexus-image');
const SKILL = read(join(PACK, 'SKILL.md'));
const SETUP = read(join(PACK, 'workflows', 'setup.md'));
const MAKE = read(join(PACK, 'workflows', 'make.md'));
const SCHEMA = readJson(join(PACK, 'references', 'image-schema.json'));
const LOCAL_SCHEMA = readJson(join(PACK, 'references', 'image-local-schema.json'));
const TEMPLATE = read(join(PACK, 'references', 'image-template.yaml'));
const LOCAL_TEMPLATE = read(join(PACK, 'references', 'image-local-template.yaml'));
const SCRIPT_PATH = 'node "${CLAUDE_SKILL_DIR}/scripts/image-run.mts"';

/** The text of numbered step `title` of a workflow's Steps list: from `N. **<title>.**` to the next numbered step or section. */
function stepTitled(text: string, title: string): string {
  const found = new RegExp(`\\n\\d+\\. \\*\\*${title}\\.\\*\\*`).exec(text);
  assert.ok(found, `no step titled ${title}`);
  const rest = text.slice(found.index + 1);
  return rest.slice(0, rest.search(/\n(?:\d+\. \*\*|## )/m) === -1 ? undefined : rest.search(/\n(?:\d+\. \*\*|## )/m));
}

describe('the pack is registered (REQ-11; AC-9)', () => {
  const entry = (readJson(repoPath('packs.json')).packs as Record<string, Record<string, any>>).image;

  test('packs.json lists pack image with its settings file, the core pack as its requirement and the skill nexus:image', () => {
    assert.ok(entry, 'packs.json has no pack image');
    assert.equal(entry.settings, '.nexus/image.yaml');
    assert.deepEqual(entry.requires, ['core']);
    assert.deepEqual(entry.skills.flow, { name: 'nexus:image', path: 'skills/nexus-image' });
    assert.equal(typeof entry.description, 'string');
    for (const key of ['domain', 'version', 'targets']) assert.ok(key in entry, `missing ${key}`);
  });

  test('SKILL.md names itself nexus:image, the folder is nexus-image and the front matter holds the fields the other packs have', () => {
    const front = frontMatter(SKILL);
    assert.equal(front.name, 'nexus:image');
    assert.ok(front.description!.length > 200 && front.description!.includes('/nexus:image') && front.description!.includes('$nexus:image'));
    assert.equal(front['argument-hint'], '[setup|make] <what to make>');
    assertAllIn(['Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" *)'], front['allowed-tools'] ?? '');
  });

  test('the script is not in allowed-tools: the host asks before each run, because a run calls an outside service', () => {
    assertNotIn('image-run.mts', frontMatter(SKILL)['allowed-tools'] ?? '');
    assertAllIn(['not in `allowed-tools`', 'on purpose'], section(SKILL, 'Privacy'));
  });
});

describe('the entry skill', () => {
  test('it opens with the same language rule as the other packs, and each workflow carries the one-line rule', () => {
    const rule = read(repoPath('skills', 'nexus-ui', 'SKILL.md')).split('\n').find((line) => line.startsWith('**Language.**'));
    assert.ok(rule);
    assert.ok(SKILL.split('\n').includes(rule), 'SKILL.md lacks the language rule line');
    for (const text of [SETUP, MAKE]) assert.ok(before(text, '\n## ').split('\n').includes('Reply to the user in `language.conversation` (SKILL.md, Language).'));
  });

  test('the routes are setup and make, each with its workflow file, and the files exist', () => {
    const routes = [...SKILL.matchAll(/^\| `([a-z]+)` \| .* \| `(workflows\/[a-z]+\.md)` \|$/gm)].map((m) => [m[1], m[2]]);
    assert.deepEqual(routes, [['setup', 'workflows/setup.md'], ['make', 'workflows/make.md']]);
    assert.deepEqual(readdirSync(join(PACK, 'workflows')).sort(), ['make.md', 'setup.md']);
  });

  test('it lists the four engines with how each is paid for and the default', () => {
    const engines = section(SKILL, 'Engines');
    assertAllIn(['`codex`', '`openai-api`', '`gemini-api`', '`agy`', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'per image', 'default'], engines);
  });

  test('the settings it reads, and the personal file that only holds the agy acknowledgement', () => {
    const settings = section(SKILL, 'Project settings');
    assertAllIn(['`.nexus/image.yaml`', '`.nexus/.local/image.yaml`', '`engine`', '`output_dir`', '`assets/generated`', '`agy.terms_acknowledged`', 'never from `.nexus/image.yaml`'], settings);
    assertAllIn(['`protected`', 'language.conversation'], settings);
  });

  test('the privacy section says the prompt goes to the chosen engine only, stays in the sidecar, and holds no secret', () => {
    const privacy = section(SKILL, 'Privacy');
    assertAllIn(['sidecar', 'secret', 'only to the engine', 'Codex'], privacy);
    assertRegex(privacy, /hooks?/);
  });

  test('session state uses pack image, and the stage state set at the start of make', () => {
    assertAllIn(['set --pack image --stage make', 'clear --pack image'], SKILL);
  });
});

describe('make reports what it saved (REQ-12; AC-10)', () => {
  test('SPEC-20261221-image-pack AC-10: the report step names each saved path, the final prompt and the engine used', () => {
    const report = stepTitled(MAKE, 'Report');
    assertAllIn(['each saved path', 'the final prompt', 'the engine'], report);
    assertRegex(report, /saved:/);
  });

  test('the report is the last step, and a failed run reports the script error line instead of an image', () => {
    const numbers = [...MAKE.matchAll(/\n(\d+)\. \*\*([^*]+)\.\*\*/g)].map((m) => [Number(m[1]), m[2]]);
    assert.equal(numbers.at(-1)![1], 'Report');
    assert.deepEqual(numbers.map((n) => n[0]), numbers.map((_, index) => index + 1), 'the steps are numbered in order');
    assertAllIn(['error line', 'instead'], stepTitled(MAKE, 'Report'));
  });

  test('it handles a new image, an edit, variants and several images', () => {
    const request = stepTitled(MAKE, 'Take the request');
    assertAllIn(['new image', 'edit', 'variants', 'several'], request);
  });

  test('the prompt goes to the script through a file, written with the file-writing tool, never through the shell', () => {
    const run = stepTitled(MAKE, 'Run the engine');
    assertAllIn(['--prompt-file', 'file-writing tool', 'never', 'shell', SCRIPT_PATH, '--project "${CLAUDE_PROJECT_DIR}"'], run);
  });

  test('an API engine is run only after the user has seen the count and the engine and said yes; only then is --confirmed passed (REQ-5)', () => {
    const approval = stepTitled(MAKE, 'Ask before it costs');
    assertAllIn(['`openai-api`', '`gemini-api`', 'the number of images', 'the engine', 'yes', '--confirmed'], approval);
    assertAllIn(['confirm-needed', 'never pass `--confirmed`', 'without'], MAKE);
    assertBefore(MAKE, 'Ask before it costs.', 'Run the engine.');
    const run = stepTitled(MAKE, 'Run the engine');
    assertAllIn(['`--confirmed`', 'only'], run);
  });

  test('a subscription engine with more than one image shows the count first, because each image uses the plan', () => {
    assertAllIn(['`codex`', '`agy`', 'more than one', 'plan'], stepTitled(MAKE, 'Ask before it costs'));
  });

  test('Claude opens each saved image and compares it with the request before it reports', () => {
    const look = stepTitled(MAKE, 'Look at the result');
    assertAllIn(['each saved image', 'Read', 'the request'], look);
    assertBefore(MAKE, 'Look at the result.', 'Report.');
  });

  test('the errors of the script are named and none is worked around: not another engine, not a key from elsewhere', () => {
    const errors = section(MAKE, 'What the script says');
    assertAllIn(['engine-unavailable', 'confirm-needed', 'key-missing', 'agy-not-acknowledged', 'timeout', 'engine-failed', 'no-image', 'bad-response', 'out-bad', 'name-bad'], errors);
    assertRegex(errors, /never (?:switch|try)[^.]*another engine/i);
    assertRegex(MAKE, /never (?:put|type|print)[^.]*(?:key|OPENAI_API_KEY)/i);
  });

  test('the prompt is kept free of secrets because the sidecar stores it, and the output folder honours protected paths', () => {
    assertAllIn(['sidecar', 'secret', '`protected`'], MAKE);
  });
});

describe('setup (REQ-7)', () => {
  test('it checks the engines without running a generation, and says what each check is', () => {
    const detect = stepTitled(SETUP, 'Detect');
    assertAllIn(['`codex login status`', '`command -v codex`', '`command -v agy`', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'never', 'generate'], detect);
    assertNotIn('codex exec', detect);
  });

  test('it writes .nexus/image.yaml with engine codex and output_dir assets/generated after the user approves, and reads it back', () => {
    assertAllIn(['`.nexus/image.yaml`', '`engine`', '`codex`', '`output_dir`', '`assets/generated`', 'only after the user approves', 'read it back'], SETUP);
    assertNotIn('agy.terms_acknowledged', stepTitled(SETUP, 'Write'));
  });

  test('it explains the agy risk, and writes the personal file only on an explicit yes', () => {
    const agy = stepTitled(SETUP, 'The agy engine');
    assertAllIn(['terms', 'account', 'suspended', 'explicit', '`.nexus/.local/image.yaml`', '`agy.terms_acknowledged: true`', '`git check-ignore -q .nexus/.local/image.yaml`', 'never edit `.gitignore`'], agy);
    assertRegex(agy, /only (?:when|after) the user (?:says|answers|gives)[^.]*yes/i);
    assertRegex(agy, /not (?:ask|offer)[^.]*(?:again|unless)|default/i);
  });

  test('a committed value of the acknowledgement is never written and never honoured', () => {
    assertAllIn(['never in `.nexus/image.yaml`', 'committed'], SETUP);
  });
});

describe('the settings files (REQ-7)', () => {
  test('the committed template follows its schema and holds no agy key; engine defaults to codex and output_dir to assets/generated', () => {
    const settings = parseSettings(TEMPLATE);
    assert.deepEqual(schemaErrors(settings, SCHEMA, SCHEMA), []);
    assert.equal(settings.engine, 'codex');
    assert.equal(settings.output_dir, 'assets/generated');
    assert.ok(!('agy' in settings));
    assertAllIn(['`.nexus/image.yaml`', 'Commit this file'].map((text) => text.replaceAll('`', '')), TEMPLATE);
  });

  test('the schema of the committed file refuses an agy key, an absolute or parent output folder and an unknown engine', () => {
    const base = { schema_version: 1, engine: 'codex', output_dir: 'assets/generated' };
    assert.deepEqual(schemaErrors(base, SCHEMA, SCHEMA), []);
    for (const bad of [
      { ...base, agy: { terms_acknowledged: true } }, { ...base, output_dir: '/etc' }, { ...base, output_dir: '../x' },
      { ...base, output_dir: 'a/../../x' }, { ...base, output_dir: '.git/x' }, { ...base, output_dir: '.Git/objects' }, { ...base, output_dir: '.NEXUS/x' }, { ...base, output_dir: 'a/.git./b' }, { ...base, output_dir: '.nexus.' }, { ...base, output_dir: 'a/.NeXuS...' }, { ...base, engine: 'dalle' }, { ...base, extra: 1 },
    ]) assert.notDeepEqual(schemaErrors(bad, SCHEMA, SCHEMA), [], JSON.stringify(bad));
    for (const engine of ['codex', 'openai-api', 'gemini-api', 'agy']) assert.deepEqual(schemaErrors({ ...base, engine }, SCHEMA, SCHEMA), [], engine);
    for (const output_dir of ['assets/gitignore', '.github/images', '.gitkeep-dir/x', 'nexus/images', 'a.git/b']) assert.deepEqual(schemaErrors({ ...base, output_dir }, SCHEMA, SCHEMA), [], output_dir);
  });

  test('the personal template and schema hold the acknowledgement and nothing else, and the script reads the template as no until it is set to true', () => {
    const settings = parseSettings(LOCAL_TEMPLATE);
    assert.deepEqual(schemaErrors(settings, LOCAL_SCHEMA, LOCAL_SCHEMA), []);
    assert.deepEqual(schemaErrors({ schema_version: 1, agy: { terms_acknowledged: true }, engine: 'agy' }, LOCAL_SCHEMA, LOCAL_SCHEMA).length > 0, true);
    assert.equal(acknowledged(LOCAL_TEMPLATE), false, 'the shipped template does not acknowledge anything');
    assert.equal(acknowledged(LOCAL_TEMPLATE.replace('terms_acknowledged: false', 'terms_acknowledged: true')), true, 'and the one line the user changes is the one the script reads');
  });

  test('the defaults the template shows are the ones the skill and the script use', () => {
    const script = read(join(PACK, 'scripts', 'image-locations.mts'));
    assertAllIn(['gpt-image-2.5-sunburst', 'gemini-nano-banana-3'], script);
    assertAllIn(['gpt-image-2.5-sunburst', 'gemini-nano-banana-3'], TEMPLATE);
    assertIn(String(after(script, 'DEFAULT_TIMEOUT_S = ').split(';')[0]), SKILL);
  });
});

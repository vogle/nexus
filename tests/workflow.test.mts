// Tests for the wording of the TypeScript migration's workflow changes (SPEC-20261216-ts-migration, AC-5: REQ-8 the
// Node check in every setup, REQ-9 the faster dev build, REQ-10 the docs and the version). Plain text checks.
// Run: node --test tests/workflow.test.mts

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, REPO } from './helpers/core.mts';

const DEV = join(REPO, 'skills/nexus-dev');
const BUILD = read(join(DEV, 'workflows/build.md'));
const TEST_DESIGN = read(join(DEV, 'references/test-design.md'));
const BUILDER = read(join(DEV, 'references/agents/builder.md'));
const DEV_SKILL = read(join(DEV, 'SKILL.md'));
const SETUPS: Array<[string, string]> = [
  ['nexus', 'skills/nexus/workflows/setup.md'],
  ['nexus-dev', 'skills/nexus-dev/workflows/setup.md'],
  ['nexus-arch', 'skills/nexus-arch/workflows/setup.md'],
  ['nexus-qa', 'skills/nexus-qa/workflows/setup.md'],
  ['nexus-idea', 'skills/nexus-idea/workflows/setup.md'],
  ['nexus-task', 'skills/nexus-task/workflows/setup.md'],
];
const READMES = ['README.md', 'README.ko.md', 'README.ja.md'];

// The text of a "## <heading>" section, up to the next "## " line.
function sectionOf(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  assert.notEqual(start, -1, `no "## ${heading}" heading`);
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => line.startsWith('## '));
  return (next === -1 ? rest : rest.slice(0, next)).join('\n');
}

function assertAllIn(text: string, ...needles: string[]): void {
  for (const needle of needles) assert.ok(text.includes(needle), `missing: ${needle}`);
}

describe('REQ-8: the Node version check in each setup', () => {
  for (const [name, path] of SETUPS) {
    const text = read(join(REPO, path));

    test(`${name} setup checks node --version and names the 22.18 floor and the upgrade routes`, () => {
      assertAllIn(
        text,
        '`node --version`',
        'Node 22.18 or newer',
        '`.mts`',
        'nodejs.org/api/typescript.html',
        'the package manager, nvm, or nodejs.org',
      );
    });

    test(`${name} setup pins the threshold: below 22.18, or when node is not found`, () => {
      assert.ok(
        text.includes('Below 22.18, or when `node` is not found, tell the user once'),
        'the threshold sentence changed or is missing',
      );
      assert.ok(!/Below (?!22\.18)\d/.test(text), 'another Node version is named as the threshold');
    });

    test(`${name} setup repeats the old-Node advice in its Report step`, () => {
      const steps = sectionOf(text, 'Steps');
      const at = steps.indexOf('**Report.**');
      assert.notEqual(at, -1, 'no Report step');
      const report = steps.slice(at);
      assert.ok(
        report.includes('when the Node check found an old version, repeat the upgrade advice in one line'),
        'the Report step has no old-Node line',
      );
    });

    test(`${name} setup says the hooks and the status line keep working and then goes on`, () => {
      assertAllIn(text, 'The hooks and the status line keep working on older Node', 'go on with setup');
    });

    test(`${name} setup never installs or upgrades Node, and its Never list still bars installs`, () => {
      const never = sectionOf(text, 'Never');
      assert.ok(never.includes('- Install or upgrade Node.'), 'the Never list has no Node line');
    });

    test(`${name} setup puts the Node check in its detection step, before anything is written`, () => {
      const steps = sectionOf(text, 'Steps');
      const detect = steps.slice(steps.indexOf('2. **Detect.'), steps.indexOf('\n3. '));
      assert.ok(detect.includes('`node --version`'), 'the Node check is not in step 2 (Detect)');
    });
  }
});

describe('REQ-9: the dev build runs the slice tests, then the suite once', () => {
  test('build: a slice runs only the tests of the files it changes', () => {
    assertAllIn(
      BUILD,
      '**Only the slice\'s tests while building.**',
      '`commands.test_one`',
      "the test runner's file filter",
      '`--only <pattern>`',
      'the whole suite runs once, in step 4',
    );
  });

  test('build: the whole suite is named in step 4 validation only', () => {
    const step4 = BUILD.slice(BUILD.indexOf('4. **Validate**'), BUILD.indexOf('5. **Sync.**'));
    assert.ok(step4.includes('the whole suite runs, once'), 'step 4 does not say the suite runs once');
    assert.ok(step4.includes('`commands.test`'), 'step 4 lost the whole-suite command');
    const step1 = BUILD.slice(BUILD.indexOf('1. **Write each slice**'), BUILD.indexOf('2. **Check each slice'));
    assert.ok(!step1.includes('run `commands.test`'), 'step 1 tells the builder to run the whole suite');
  });

  test('build: a mutation check runs only when the plan, the SPEC or a review asks', () => {
    assertAllIn(
      BUILD,
      '**No mutation check by default.**',
      'only when the plan, the SPEC or a review asks for it',
      '`references/test-design.md` item 9',
    );
  });

  test('build: the parent records progress after each slice with the state.mjs set command', () => {
    const step2 = BUILD.slice(BUILD.indexOf('2. **Check each slice'), BUILD.indexOf('3. **Collect**'));
    assertAllIn(
      step2,
      'set --pack dev --stage build --done <slices done> --total <slices> --unit slices --checks pass',
      'status line',
      '`SKILL.md` (Session state)',
    );
  });

  test('build: the progress command is the one SKILL.md already defines', () => {
    assert.ok(
      DEV_SKILL.includes('`set --pack dev --stage build --done <slices done> --total <slices> --unit slices --checks pass`'),
      'SKILL.md does not define the build progress command',
    );
    assert.ok(DEV_SKILL.includes('state.mjs'), 'SKILL.md does not name state.mjs');
  });

  test('test-design item 9: the mutation check is on request only', () => {
    const item = TEST_DESIGN.split('\n').find((line) => line.startsWith('9. '));
    assert.ok(item, 'no item 9');
    assertAllIn(item, 'Optional mutation check', 'only when the plan, the SPEC or a review asks for it', 'never by default');
    assert.ok(!item.includes('large changes'), 'item 9 still runs for every large change');
  });

  test('builder source: the slice tests while working, the whole suite only when the handoff asks', () => {
    assertAllIn(
      BUILDER,
      "run the slice's own tests",
      '`commands.test_one`',
      'Run the whole suite (`commands.test`) only when the handoff asks',
      'the parent runs it once at validation',
      'not_run (not asked)',
    );
  });

  test('builder source: no mutation check unless the handoff asks', () => {
    assert.ok(BUILDER.includes('Do not run a mutation check unless the handoff asks for one.'));
  });

  test('the generated builder agent files carry the same rule (render-agents is current)', () => {
    for (const path of [
      'skills/nexus-dev/references/agents/claude/dev-builder.md',
      'skills/nexus-dev/references/agents/codex/dev-builder.toml',
      'agents/dev-builder.md',
    ]) {
      const text = read(join(REPO, path));
      assertAllIn(text, 'only when the handoff asks', 'Do not run a mutation check unless the handoff asks for one.');
    }
  });
});

describe('REQ-10: the docs and the plugin version', () => {
  const version = (JSON.parse(read(join(REPO, '.claude-plugin/plugin.json'))) as { version: string }).version;

  test('the plugin version is at least 1.2.1 and the changelog starts with it', () => {
    const parts = version.split('.').map(Number);
    const atLeast = parts[0] > 1 || (parts[0] === 1 && (parts[1] > 2 || (parts[1] === 2 && parts[2] >= 1)));
    assert.ok(atLeast, `plugin version ${version} is below 1.2.1`);
    const log = read(join(REPO, 'CHANGELOG.md'));
    assert.match(log, new RegExp(`^## ${version.replaceAll('.', '\\.')} — \\d{4}-\\d{2}-\\d{2}$`, 'm'));
  });

  test('the changelog has dated 1.2.1 and 1.2.0 entries above 1.1.0', () => {
    const changelog = read(join(REPO, 'CHANGELOG.md'));
    const at121 = changelog.indexOf('## 1.2.1 — 2026-12-16');
    const at120 = changelog.indexOf('## 1.2.0 — 2026-12-16');
    const at110 = changelog.indexOf('## 1.1.0');
    assert.ok(at121 !== -1 && at121 < at120, 'no 1.2.1 heading with its date above 1.2.0');
    assert.ok(at120 !== -1, 'no 1.2.0 heading with its date');
    assert.ok(at110 !== -1 && at120 < at110, '1.2.0 is not above 1.1.0');
    const entry = changelog.slice(at120, at110);
    assertAllIn(entry, 'TypeScript', '`node:test`', 'Node 22.18 or newer', 'mutation check');
  });

  for (const readme of READMES) {
    test(`${readme} names Node 22.18, run-tests --only and typecheck`, () => {
      const text = read(join(REPO, readme));
      assertAllIn(text, '22.18', 'nodejs.org/api/typescript.html', 'scripts/run-tests', '--only', 'scripts/typecheck');
    });
  }

  test('docs/design.md has the 2026-12-16 TS entry', () => {
    const design = read(join(REPO, 'docs/design.md'));
    assert.ok(design.includes('### 2026-12-16 TS 전환'), 'no TS 전환 heading');
    const at = design.indexOf('### 2026-12-16 TS 전환');
    const entry = design.slice(at, design.indexOf('\n## ', at));
    assertAllIn(entry, 'node:test', '22.18', 'mutation');
  });
});

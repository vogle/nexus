// The `approvals.plan` setting in the dev pack's texts (SPEC-20261218-plan-auto-approval): plan.md's approval ①
// step names the setting and its auto conditions, and the run record names an approval the setting gave.
// Run: node --test tests/dev-approvals.test.mts

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, REPO, section } from './helpers/core.mts';

const DEV = join(REPO, 'skills', 'nexus-dev');
const PLAN = read(join(DEV, 'workflows', 'plan.md'));
const RUN_RECORD = read(join(DEV, 'references', 'run-record.md'));
const SETUP = read(join(DEV, 'workflows', 'setup.md'));
const SKILL = read(join(DEV, 'SKILL.md'));

/** plan.md from the approval ① step up to the QA report section. */
function approvalStep(): string {
  const start = PLAN.indexOf('6. **Approval ①**');
  const end = PLAN.indexOf('\n## Input from a QA report');
  assert.ok(start !== -1, 'no approval ① step in plan.md');
  assert.ok(end > start, 'the QA report section does not follow the approval ① step');
  return PLAN.slice(start, end);
}

function assertHas(text: string, ...parts: string[]): void {
  for (const part of parts) assert.ok(text.includes(part), `missing: ${part}`);
}

describe('plan.md approval ① with approvals.plan (SPEC-20261218-plan-auto-approval AC-2)', () => {
  test('AC-2: the step names the setting, its default and the auto line', () => {
    assertHas(approvalStep(), '`approvals.plan`', '`.nexus/dev.yaml`', '(default `ask`)',
      '`approval ①: auto (approvals.plan)`');
  });

  test('AC-2: the Input line lists approvals.plan among the dev.yaml keys', () => {
    const input = section(PLAN, 'Input');
    assertHas(input, '`.nexus/dev.yaml`', '`approvals.plan`');
  });

  test('AC-2: each auto condition is named', () => {
    assertHas(approvalStep(),
      'the tier is standard',
      'no open question is left',
      '`Unconfirmed`',
      '`Conflicts`',
      'adds no dependency',
      '`protected` pattern',
      'configures or runs checks',
      '`guard.md`',
      '"What it asks"',
      '`nexus` skill folder',
      'security or public-API signal of the size tiers',
      'asked in this session to approve the plan first');
  });

  test('AC-2: a failing condition is named in one line and approval ① is asked', () => {
    assertHas(approvalStep(), 'When a condition fails', 'in one line', 'ask for approval ①');
  });

  test('AC-2: the ask behavior stays (reverse check)', () => {
    assertHas(approvalStep(), 'Do not write implementation code until the user approves',
      'For small, show the plan and continue unless the user objects');
  });
});

describe('what approvals.plan leaves alone (SPEC-20261218-plan-auto-approval AC-3)', () => {
  test('AC-3: large, small, trivial and every "approval ① again" stay as they are', () => {
    assertHas(approvalStep(),
      'small and trivial',
      'SPEC approval of a large change',
      '"approval ① again"',
      'build step 0',
      '`workflows/spec.md` (Changes after approval)',
      '`references/run-record.md` (Resuming)',
      'stay as they are');
  });

  test('AC-3: the run record approved line names auto (approvals.plan) beside the user\'s words', () => {
    const lines = RUN_RECORD.split('\n').filter((line) => line.startsWith('- approved:'));
    assert.equal(lines.length, 1, `- approved: lines: ${lines.length}`);
    assertHas(lines[0]!, "<the user's words>", '`auto (approvals.plan)`');
  });
});

/** setup.md step 4, from `4. **Ask what cannot be read.**` up to the next numbered step. */
function setupAskStep(): string {
  const start = SETUP.indexOf('4. **Ask what cannot be read.**');
  assert.ok(start !== -1, 'no step 4 in setup.md');
  const end = SETUP.indexOf('\n5. ', start);
  assert.ok(end > start, 'step 5 does not follow step 4 in setup.md');
  return SETUP.slice(start, end);
}

/** The first line of SKILL.md that starts with `prefix`. */
function skillLine(prefix: string): string {
  const line = SKILL.split('\n').find((l) => l.startsWith(prefix));
  assert.ok(line !== undefined, `no SKILL.md line starting with ${prefix}`);
  return line;
}

describe('setup.md and SKILL.md name approvals.plan (SPEC-20261218-plan-auto-approval AC-4)', () => {
  test('AC-4: setup asks approvals.plan with git.commit and git.push, ask recommended, and says what auto gives up', () => {
    const step = setupAskStep();
    assertHas(step, '`approvals.plan`', '`git.commit`', '`git.push`', 'with `ask` recommended',
      'build starts without your look at a standard plan');
  });

  test('AC-4: SKILL.md approval rule names approvals.plan', () => {
    assertHas(skillLine('- Two approvals only:'), '`approvals.plan: auto`');
  });

  test('AC-4: the standard row of the size table names approvals.plan, the large row does not', () => {
    assertHas(skillLine('| standard |'), '`approvals.plan: auto`');
    assert.ok(!skillLine('| large |').includes('approvals.plan'), 'the large row names approvals.plan');
  });

  test('AC-4: the settings table has an approvals.plan row used by plan', () => {
    const row = SKILL.split('\n').find((l) => l.startsWith('|') && l.includes('`approvals.plan`') && !l.includes('| standard |'));
    assert.ok(row !== undefined, 'no settings table row with approvals.plan');
    const cells = row.split('|').map((c) => c.trim()).filter((c) => c !== '');
    assert.equal(cells[1], 'plan');
  });
});

describe('docs/design.md and the READMEs name approvals.plan (SPEC-20261218-plan-auto-approval AC-4)', () => {
  /** The lines of a file that hold every part. */
  function linesWith(path: string, ...parts: string[]): string[] {
    return read(join(REPO, path)).split('\n').filter((line) => parts.every((part) => line.includes(part)));
  }

  test('AC-4: docs/design.md has a line holding approvals.plan and ask', () => {
    assert.ok(linesWith('docs/design.md', 'approvals.plan', 'ask').length > 0, 'no such line in docs/design.md');
  });

  for (const file of ['README.md', 'README.ko.md', 'README.ja.md']) {
    test(`AC-4: ${file} has a line holding approvals.plan and auto`, () => {
      assert.ok(linesWith(file, 'approvals.plan', 'auto').length > 0, `no such line in ${file}`);
    });
  }
});

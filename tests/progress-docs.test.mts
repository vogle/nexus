// What the skills tell a session to do for the lines above the prompt (SPEC-20261228-running-line, REQ-11 and REQ-12).
// Plain text checks.
// Run: scripts/run-tests --only progress-docs

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, REPO } from './helpers/core.mts';

const DEV_SKILL = read(join(REPO, 'skills/nexus-dev/SKILL.md'));
const SETUP = read(join(REPO, 'skills/nexus/workflows/setup.md'));

/** The command cell of the state table's row that starts with `when`. */
function commandFor(skill: string, when: string): string {
  const row = skill.split('\n').find((line) => line.startsWith(`| ${when}`));
  assert.ok(row, `the state table has no row "${when}"`);
  return row.split('|')[2]!.trim();
}

function assertWaitRecorded(skill: string): void {
  assert.match(commandFor(skill, 'finish: a wait for pull request checks starts'), /^`set --pack dev --stage finish .*--note '/);
  assert.match(commandFor(skill, 'finish: that wait ended'), /^`clear --pack dev`$/);
}

/** Step 9 of the setup workflow, up to the next numbered step. */
function statusLineStep(setup: string): string {
  const step = /^9\. \*\*Status line[^]*?(?=^10\. )/m.exec(setup)?.[0];
  assert.ok(step, 'setup.md has no step 9 about the status line');
  return step;
}

const PLUGIN_RULE = /^ +\*\*Under the Claude Code plugin\*\*.*offer it only when the user asks for it.*above the prompt.*$/m;

function assertOfferedOnRequest(setup: string): void {
  const step = statusLineStep(setup);
  const rule = PLUGIN_RULE.exec(step);
  assert.ok(rule, 'step 9 has no rule for a plugin install');
  assert.ok(rule.index < step.indexOf('| Icons |'), 'the rule comes after the offer');
  // A user who asks still gets the offer: only the others end the step here.
  assert.match(rule[0], /When the user did not ask for the status line .* end the step there\. Otherwise go on below/);
}

describe('a wait after the commit', () => {
  test('SPEC-20261228-running-line AC-9: the dev state table records a note, then clears it', () => {
    assertWaitRecorded(DEV_SKILL);
  });

  test('SPEC-20261228-running-line AC-9: without either row the check fails', () => {
    for (const row of ['| finish: a wait for pull request checks starts', '| finish: that wait ended']) {
      const without = DEV_SKILL.split('\n').filter((line) => !line.startsWith(row)).join('\n');
      assert.throws(() => assertWaitRecorded(without), assert.AssertionError);
    }
  });
});

describe('the status line in setup', () => {
  test('SPEC-20261228-running-line AC-9: a plugin install offers it only on request', () => {
    assertOfferedOnRequest(SETUP);
  });

  test('SPEC-20261228-running-line AC-9: without the rule the check fails', () => {
    assert.throws(() => assertOfferedOnRequest(SETUP.replace(PLUGIN_RULE, '')), assert.AssertionError);
  });
});

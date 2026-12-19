// The SPEC check and the approval digest in the dev pack's texts (SPEC-20261219-spec-check AC-4, REQ-7 to REQ-9):
// spec.md runs the check before showing the SPEC and records the digest on approval, build.md runs it before slicing,
// finish.md runs it with --closure before the SPEC is completed, SKILL.md allows and describes the command, and the
// SPEC template shows the digest form. Plain text checks of the workflow files.
// Run: node --test tests/dev-spec-check.test.mts

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, REPO, section } from './helpers/core.mts';

const DEV = join(REPO, 'skills', 'nexus-dev');
const SPEC = read(join(DEV, 'workflows', 'spec.md'));
const BUILD = read(join(DEV, 'workflows', 'build.md'));
const FINISH = read(join(DEV, 'workflows', 'finish.md'));
const SKILL = read(join(DEV, 'SKILL.md'));
const TEMPLATE = read(join(DEV, 'references', 'spec-template.md'));
const SCRIPT = read(join(DEV, 'scripts', 'spec-check.mts'));

const COMMAND = 'node "${CLAUDE_SKILL_DIR}/scripts/spec-check.mts"';

function assertHas(text: string, ...parts: string[]): void {
  for (const part of parts) assert.ok(text.includes(part), `missing: ${part}`);
}

/** The numbered step of a workflow: from `<n>. **` up to the next numbered step or the next heading. */
function step(text: string, number: number): string {
  const start = text.search(new RegExp(`^${number}\\. `, 'm'));
  assert.ok(start !== -1, `no step ${number}`);
  const rest = text.slice(start + 1);
  const end = rest.search(/\n(?:\d+\. |## )/);
  return end === -1 ? text.slice(start) : text.slice(start, start + 1 + end);
}

describe('SKILL.md allows and describes the command (AC-4)', () => {
  test('allowed-tools lists the script, as it does the other scripts', () => {
    const allowed = SKILL.split('\n').find((line) => line.startsWith('allowed-tools:'))!;
    assert.ok(allowed.includes(`Bash(${COMMAND} *)`), allowed);
  });

  test('The core skill section shows the check, the closure check and the digest', () => {
    const text = section(SKILL, 'The core skill');
    assertHas(text, COMMAND, '--closure', `${COMMAND} digest`, 'exactly this path');
  });
});

describe('spec: check before showing, digest on approval (REQ-7)', () => {
  test('step 9 runs the check, fixes every error, and keeps the by-eye items the script cannot cover', () => {
    const text = step(SPEC, 9);
    assertHas(text, 'scripts/spec-check.mts', 'Fix every error', '`size`', '`needs-clarification`', '**Risks** names a rollback');
    assert.ok(!text.includes('every REQ has one `shall`;'), 'the script-covered items are no longer a list to check by eye');
  });

  test('step 10 records the digest in the approved line and checks again', () => {
    const text = step(SPEC, 10);
    assertHas(text, '`approved: <YYYY-MM-DD>, by user (<basis>); digest: <hex>`', 'spec-check.mts" digest', 'approval-stale');
  });

  test('the digest section gives the exact normalization and what is left out', () => {
    const text = section(SPEC, 'Approval digest');
    assertHas(text, 'SHA-256', 'trailing whitespace', 'blank lines', 'requirement', 'acceptance criteria', '`verify:`',
      '`forbidden:`', '## Decisions', 'Plan, Risks, Result', '`write:`', '`read-only:`', 'front matter', 'nexus-spec-digest-v1');
  });

  test('the digest section says the digest cannot notice a change of Intent, Non-goals or write paths', () => {
    assertHas(section(SPEC, 'Approval digest'), 'Intent', 'Non-goals', 'approval ① again');
  });

  test('Changes after approval records a new digest on re-approval', () => {
    assertHas(section(SPEC, 'Changes after approval'), 'approval-stale', 're-approved', 'new digest');
  });

  test('the digest section says a completed SPEC is kept as written', () => {
    assertHas(section(SPEC, 'Approval digest'), '`completed`', 'kept as written', 'warning');
  });

  test('the normalization of the workflow is the one the script documents', () => {
    assertHas(SCRIPT, 'nexus-spec-digest-v1', 'trailing whitespace is removed', 'verify:', 'forbidden', 'decisions');
  });
});

describe('build: check before slicing (REQ-8)', () => {
  test('Before you start runs the check on a large change and stops on approval-stale', () => {
    const text = section(BUILD, 'Before you start');
    assertHas(text, 'scripts/spec-check.mts', 'approval-stale', 'back to `spec`', 'approval ① again');
  });

  test('the check runs before step 0, the slices', () => {
    const text = section(BUILD, 'Before you start');
    assert.ok(text.indexOf('spec-check.mts') > -1);
    assert.ok(BUILD.indexOf('spec-check.mts') < BUILD.indexOf('0. **Slices.**'));
  });
});

describe('finish: closure check before completing (REQ-9)', () => {
  test('Before you start and step 5 run spec-check --closure', () => {
    assertHas(section(FINISH, 'Before you start'), 'spec-check.mts', '--closure');
    const text = step(FINISH, 5);
    assertHas(text, 'spec-check.mts', '--closure', 'before', 'status: completed');
  });

  test('a failing closure check stops finish and goes back to build', () => {
    assertHas(step(FINISH, 5), 'exits 1', 'stop', '`build`');
  });

  test('step 5 sets the status once', () => {
    assert.equal(step(FINISH, 5).split('set `status: completed`').length - 1, 1);
  });
});

describe('the template shows the digest form (AC-4)', () => {
  test('the approved line comment names the digest', () => {
    const line = TEMPLATE.split('\n').find((l) => l.startsWith('approved:'))!;
    assertHas(line, 'by user (<basis>)', 'digest:');
  });

  test('the template says the digest comes from the script', () => {
    assertHas(TEMPLATE, 'spec-check.mts digest');
  });
});

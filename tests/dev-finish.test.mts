// The wording of finish's rule for a change without a pass verdict (eval run 5 in SPEC-20261213-eval-suite):
// when the user asked only to finish and the review it runs fails, finish stops and asks; it never goes back to
// build and changes the code on its own. Plain text checks of the workflow files.
// Run: node --test tests/dev-finish.test.mts

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, REPO, section } from './helpers/core.mts';

const DEV = join(REPO, 'skills/nexus-dev');
const FINISH = read(join(DEV, 'workflows/finish.md'));
const REVIEW = read(join(DEV, 'workflows/review.md'));
const NO_VERDICT = section(FINISH, 'No pass verdict');

function assertAllIn(text: string, ...needles: string[]): void {
  for (const needle of needles) assert.ok(text.includes(needle), `missing: ${needle}`);
}

describe('finish without a pass verdict', () => {
  test('finish has a section for it, between "Before you start" and "Steps"', () => {
    const headings = FINISH.split('\n').filter((line) => line.startsWith('## '));
    assert.deepEqual(headings.slice(0, 3), ['## Before you start', '## No pass verdict', '## Steps']);
  });

  test('it runs the review first and goes on only when the review passes', () => {
    assertAllIn(NO_VERDICT, 'run `review` first', 'only when it returns `pass`');
  });

  test('a failed review stops finish: no return to build, the findings shown, one question', () => {
    assertAllIn(
      NO_VERDICT,
      'When the review returns `fail`, do not go back to `build` and do not change the code',
      'Stop and show the findings',
      'ask once',
    );
  });

  test('the question offers to fix now or to stop, and never to commit past a blocking finding', () => {
    assertAllIn(NO_VERDICT, '- fix them now: go to `build`', '- stop');
    assertAllIn(NO_VERDICT, 'Do not offer to commit anyway while a blocking finding is open');
    assert.ok(!/commit anyway\W*:/i.test(NO_VERDICT), 'commit anyway is listed as an option');
  });

  test('a blocked review stops finish without going to build', () => {
    assertAllIn(NO_VERDICT, 'When the review returns `blocked`', 'which reviewers were tried');
  });

  test('the early return to build stays for a change finish itself was not asked to review', () => {
    assertAllIn(NO_VERDICT, 'A user who asked for the whole change');
  });

  test('"Before you start" points at the section', () => {
    const before = section(FINISH, 'Before you start');
    assertAllIn(before, 'No pass verdict');
  });

  test('review.md names the exception to "go back to build" for finish', () => {
    assertAllIn(REVIEW, 'asked only to finish', 'workflows/finish.md', 'No pass verdict');
  });
});

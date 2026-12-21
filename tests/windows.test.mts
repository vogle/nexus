// SPEC-20261221-windows-support, REQ-3 and AC-3: a test is skipped on Windows only through `windowsSkip`
// (tests/helpers/platform.mts), only for a development tool of `scripts/` or a POSIX feature, and with its reason named.
// This test reads the source of every test file, lists each skip and fails on one that breaks the rule.
// Run: scripts/run-tests --only windows

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, test } from 'node:test';

import { REPO, subtest } from './helpers/checks.mts';
import { portable, windowsSkip, withoutFolder } from './helpers/platform.mts';

const TESTS = join(REPO, 'tests');
const KINDS = ['dev-tool', 'posix-feature'];
const MIN_REASON_WORDS = 4;

/** What a reason of each kind has to name: the tool of `scripts/` (or `evals/`), or the POSIX feature. */
const NAMES: Record<string, RegExp> = {
  'dev-tool': /\b(?:scripts|evals)\//,
  'posix-feature': /symbolic link|symlink|file mode|permission bits|signal|SIGINT|executable bit|ulimit/i,
};
/** Folders of the user-facing scripts: a development-tool skip may not name one (that would hide a user-facing test). */
const USER_FACING = /\b(?:skills|hooks)\//;

interface Skip {
  file: string;
  kind: string;
  reason: string;
}

const files = (folder: string): string[] =>
  readdirSync(join(TESTS, folder), { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.mts')).map((entry) => join(TESTS, folder, entry.name));

/** The test files and helpers that are scanned: not this file, and not the helper that defines the function. */
function scanned(): string[] {
  const tests = readdirSync(TESTS, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.test.mts')).map((entry) => join(TESTS, entry.name));
  const helpers = files('helpers');
  return [...tests, ...helpers].filter((path) => !path.endsWith('windows.test.mts') && !path.endsWith('platform.mts')).sort();
}

const CALL = /windowsSkip\(/g;
const LITERAL = /windowsSkip\(\s*(['"])([^'"\n]*)\1\s*,\s*(['"`])((?:\\.|(?!\3)[^\\\n])*)\3\s*\)/g;

function skipsOf(path: string): { found: Skip[]; calls: number } {
  const text = readFileSync(path, 'utf8');
  const found = [...text.matchAll(LITERAL)].map((match) => ({ file: path.slice(REPO.length + 1), kind: match[2]!, reason: match[4]! }));
  return { found, calls: [...text.matchAll(CALL)].length };
}

const all = scanned().flatMap((path) => {
  const { found, calls } = skipsOf(path);
  return [{ path, found, calls }];
});

describe('Windows skips (REQ-3, AC-3)', () => {
  test('every call of windowsSkip is a kind and a reason written out as text', () => {
    for (const { path, found, calls } of all) {
      subtest(path.slice(REPO.length + 1), () => assert.equal(found.length, calls, `a windowsSkip call whose kind or reason is not a plain string literal followed by )`));
    }
  });

  test('every skip has an allowed kind and a reason that names what it skips', (t) => {
    const skips = all.flatMap(({ found }) => found);
    t.diagnostic(`${skips.length} Windows skips: ${skips.map((skip) => `${skip.file} [${skip.kind}]`).join(', ')}`);
    assert.ok(skips.length > 0, 'the tests skip nothing on Windows: either the list moved or this scan is blind');
    for (const skip of skips) {
      subtest(`${skip.file}: ${skip.reason}`, () => {
        assert.ok(KINDS.includes(skip.kind), `kind ${JSON.stringify(skip.kind)} is not one of ${KINDS.join(', ')}`);
        assert.ok(skip.reason.trim().split(/\s+/).length >= MIN_REASON_WORDS, 'the reason is missing or too short to say why');
        assert.match(skip.reason, NAMES[skip.kind]!, `a ${skip.kind} reason has to name what it skips (${NAMES[skip.kind]})`);
        if (skip.kind === 'dev-tool') assert.doesNotMatch(skip.reason, USER_FACING, 'a user-facing script is never skipped as a development tool');
      });
    }
  });

  test('no test file decides on its own to skip on Windows: process.platform is read in helpers/platform.mts only', () => {
    for (const path of scanned()) {
      const text = readFileSync(path, 'utf8');
      subtest(path.slice(REPO.length + 1), () => assert.ok(!/process\.platform/.test(text), 'use ON_WINDOWS or windowsSkip from helpers/platform.mts'));
    }
  });

  test('a skip is a reason on Windows and nothing elsewhere', () => {
    assert.equal(windowsSkip('dev-tool', 'a test of scripts/render-agents', 'linux'), false);
    assert.equal(windowsSkip('dev-tool', 'a test of scripts/render-agents', 'darwin'), false);
    assert.equal(windowsSkip('dev-tool', 'a test of scripts/render-agents', 'win32'), 'dev-tool: a test of scripts/render-agents');
    assert.equal(windowsSkip('posix-feature', 'it makes a symbolic link', 'win32'), 'posix-feature: it makes a symbolic link');
  });

  test('the scan reads a skip that breaks the rule', () => {
    const bad = [
      "windowsSkip('anything', 'a test of scripts/x with words')",
      "windowsSkip('dev-tool', 'short')",
      "windowsSkip('dev-tool', 'a test of skills/nexus/scripts/state.mjs here')",
      "windowsSkip('posix-feature', 'it is slow on this machine anyway')",
    ];
    const reads = bad.map((text) => [...text.matchAll(LITERAL)].map((match) => ({ kind: match[2]!, reason: match[4]! }))[0]!);
    assert.equal(reads.length, 4);
    assert.equal(KINDS.includes(reads[0]!.kind), false);
    assert.ok(reads[1]!.reason.split(/\s+/).length < MIN_REASON_WORDS);
    assert.match(reads[2]!.reason, USER_FACING);
    assert.doesNotMatch(reads[3]!.reason, NAMES['posix-feature']!);
    assert.equal([...'windowsSkip(kind, reason)'.matchAll(LITERAL)].length, 0, 'a call with variables is not a literal');
  });
});

describe('the path helpers the tests share', () => {
  test('withoutFolder removes the folder and its own separator, wherever the script printed it', () => {
    const dir = join('/a', 'b');
    assert.equal(withoutFolder(`sheet 1 S: ${join(dir, 'out.1-S.csv')} (1 rows)\n`, dir), 'sheet 1 S: out.1-S.csv (1 rows)\n');
    assert.equal(withoutFolder('no path here', dir), 'no path here');
  });

  test('portable turns a Windows separator into a slash on Windows only, and leaves text with no backslash alone', () => {
    assert.equal(portable('plain/text'), 'plain/text');
    assert.equal(portable(`a${sep}b`), 'a/b');
  });
});

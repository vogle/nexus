// Tests for scripts/run-tests, the parallel test runner.
//
// Each test writes a small test folder into a temporary directory and runs the runner on it there.
// Run: node --test tests/run-tests.test.mts

import assert from 'node:assert/strict';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { REPO, inTempFolder, runProgram, type Run } from './helpers/scripts.mts';

const RUNNER = join(REPO, 'scripts', 'run-tests.mts');

const PASSING = `import assert from 'node:assert/strict';
import { test } from 'node:test';

test('one', () => assert.ok(true));
test('two', () => assert.equal(1 + 1, 2));
test('three', async (t) => {
  await t.test('inner', () => assert.ok(true));
});
`;

const FAILING = `import assert from 'node:assert/strict';
import { test } from 'node:test';

test('fine', () => assert.ok(true));
test('broken', () => assert.equal('left', 'right', 'the values differ'));
`;

const SUBTEST_FAILING = `import assert from 'node:assert/strict';
import { test } from 'node:test';

test('cases', async (t) => {
  for (const n of [1, 2]) {
    await t.test(\`n=\${n}\`, () => assert.equal(n, 1));
  }
});
`;

const SKIPPING = `import { test } from 'node:test';

test('runs', () => {});
test('skipped', { skip: 'not here' }, () => {});
`;

const SIBLING = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VALUE } from './helper.mts';

test('value', () => assert.equal(VALUE, 3));
`;

// Each test leaves a mark, then waits until all four marks are there: only tests that run at the same time pass.
const TOGETHER = (marks: string, n: number): string => `import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';

test('together ${n}', async () => {
  mkdirSync(${JSON.stringify(marks)}, { recursive: true });
  writeFileSync(${JSON.stringify(marks)} + '/${n}', '');
  const deadline = Date.now() + 10_000;
  while (readdirSync(${JSON.stringify(marks)}).length < 4) {
    assert.ok(Date.now() < deadline, 'the other tests never started');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
});
`;

const PYTHON_PASSING = `import unittest

class Passing(unittest.TestCase):
    def test_one(self):
        self.assertTrue(True)

    def test_two(self):
        self.assertEqual(1 + 1, 2)
`;

const PYTHON_FAILING = `import unittest

class Failing(unittest.TestCase):
    def test_fine(self):
        self.assertTrue(True)

    def test_broken(self):
        self.assertEqual("left", "right", "the values differ")
`;

const PYTHON_SKIPPING = `import unittest

class Skipping(unittest.TestCase):
    def test_runs(self):
        self.assertTrue(True)

    @unittest.skip("not here")
    def test_skipped(self):
        pass
`;

const PYTHON_SIBLING = `import unittest
from helper import VALUE

class UsesHelper(unittest.TestCase):
    def test_value(self):
        self.assertEqual(VALUE, 3)
`;

const PYTHON_EXITS_EARLY = `import os
import unittest

class Early(unittest.TestCase):
    def test_a(self):
        self.assertTrue(True)

    def test_b(self):
        os._exit(0)
`;

const output = (run: Run): string => run.stdout + run.stderr;

// Writes the given files into <folder>/tests and runs the runner there with the given arguments.
async function runner(folder: string, files: Record<string, string>, ...args: string[]): Promise<Run> {
  for (const [name, text] of Object.entries(files)) {
    const path = join(folder, 'tests', name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf8');
  }
  mkdirSync(join(folder, 'tests'), { recursive: true });
  return runProgram(process.execPath, [RUNNER, '-s', 'tests', ...args], { cwd: folder, env: process.env });
}

describe('run-tests', { concurrency: true }, () => {
  test('all passing exits zero and counts every test', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'a.test.mts': PASSING, 'b.test.mts': PASSING, 'test_c.py': PYTHON_PASSING });
      assert.equal(result.status, 0, output(result));
      assert.match(result.stdout, /^OK: ran 10 tests in 3 files, [0-9.]+s on 3 jobs$/m);
      assert.equal(result.stderr, '');
    }));

  test('prints one line per file with its tests and time', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'a.test.mts': PASSING, 'test_c.py': PYTHON_PASSING });
      assert.match(result.stdout, /^ok {4}tests\/a\.test\.mts {2}4 tests {2}[0-9.]+s$/m);
      assert.match(result.stdout, /^ok {4}tests\/test_c\.py {2}2 tests {2}[0-9.]+s$/m);
      assert.equal(result.stdout.split('\n').filter((line) => line.startsWith('ok ')).length, 2);
    }));

  test('a failing test fails and is shown', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'a.test.mts': PASSING, 'f.test.mts': FAILING });
      assert.equal(result.status, 1);
      assert.match(result.stdout, /^FAIL {2}tests\/f\.test\.mts {2}2 tests/m);
      assert.ok(result.stderr.includes('broken'), result.stderr);
      assert.ok(result.stderr.includes('the values differ'), result.stderr);
      assert.match(result.stdout, /^FAILED: 1 of 2 files failed; ran 6 tests in 2 files/m);
    }));

  test('a failing Python test fails and is shown', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'test_a.py': PYTHON_PASSING, 'test_f.py': PYTHON_FAILING });
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('test_broken'), result.stderr);
      assert.ok(result.stderr.includes('the values differ'), result.stderr);
      assert.match(result.stdout, /^FAILED: /m);
    }));

  test('a failing subtest fails', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 's.test.mts': SUBTEST_FAILING });
      assert.equal(result.status, 1, output(result));
    }));

  test('a module that does not import fails', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, {
        'a.test.mts': PASSING,
        'bad.test.mts': "import './no-such-module-here.mts';\n",
        'test_bad.py': 'import no_such_module_here\n',
      });
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('no-such-module-here'), result.stderr);
      assert.ok(result.stderr.includes('no_such_module_here'), result.stderr);
    }));

  test('no tests fails', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, {});
      assert.equal(result.status, 1);
      assert.match(output(result).toLowerCase(), /no tests/);
    }));

  test('a test can import a sibling module', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, {
        'helper.mts': 'export const VALUE = 3;\n',
        'h.test.mts': SIBLING,
        'helper.py': 'VALUE = 3\n',
        'test_h.py': PYTHON_SIBLING,
      });
      assert.equal(result.status, 0, output(result));
    }));

  test('one job runs everything', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'a.test.mts': PASSING, 'f.test.mts': FAILING }, '-j', '1');
      assert.equal(result.status, 1);
      assert.match(result.stdout, /ran 6 tests in 2 files, [0-9.]+s on 1 job$/m);
    }));

  test('a job count below one is refused', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'a.test.mts': PASSING }, '-j', '0');
      assert.equal(result.status, 2);
      assert.ok(result.stderr.includes('must be 1 or more'), result.stderr);
    }));

  test('files run at the same time', () =>
    inTempFolder(async (folder) => {
      const marks = join(folder, 'marks');
      const files = Object.fromEntries([0, 1, 2, 3].map((n) => [`together${n}.test.mts`, TOGETHER(marks, n)]));
      const result = await runner(folder, files, '-j', '4');
      assert.equal(result.status, 0, output(result));
    }));

  test('files that registered no test or never finished fail the run', () =>
    inTempFolder(async (folder) => {
      const empty = await runner(folder, { 'empty.test.mts': '// no tests here\n' });
      assert.equal(empty.status, 1, output(empty));
      assert.match(empty.stdout, /^FAIL {2}tests\/empty\.test\.mts/m);
      assert.ok(empty.stderr.includes('no tests registered'), empty.stderr);
    }));

  test('a Python module that stops early fails the run', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'test_early.py': PYTHON_EXITS_EARLY }, '-j', '1');
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('no tests ran'), result.stderr);
    }));

  test('a node file that throws before its tests run fails the run', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'boom.test.mts': "throw new Error('boom at load');\n" });
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('boom at load'), result.stderr);
    }));

  test('skipped tests are counted', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'skip.test.mts': SKIPPING, 'test_skip.py': PYTHON_SKIPPING });
      assert.equal(result.status, 0, output(result));
      assert.match(result.stdout, /^OK: ran 4 tests in 2 files, [0-9.]+s on 2 jobs \(skipped=2\)$/m);
    }));

  test('the tests folder comes first on the Python import path', () =>
    inTempFolder(async (folder) => {
      writeFileSync(join(folder, 'helper.py'), 'VALUE = 0\n', 'utf8');
      const result = await runner(folder, { 'helper.py': 'VALUE = 3\n', 'test_h.py': PYTHON_SIBLING });
      assert.equal(result.status, 0, output(result));
    }));

  test('--only runs the matching files only', () =>
    inTempFolder(async (folder) => {
      const files = { 'alpha.test.mts': PASSING, 'beta.test.mts': FAILING, 'test_gamma.py': PYTHON_PASSING };
      const one = await runner(folder, files, '--only', 'alpha');
      assert.equal(one.status, 0, output(one));
      assert.match(one.stdout, /ran 4 tests in 1 file,/);
      assert.doesNotMatch(one.stdout, /beta|gamma/);
      const two = await runner(folder, files, '--only', 'alpha', '--only', 'gamma');
      assert.equal(two.status, 0, output(two));
      assert.match(two.stdout, /ran 6 tests in 2 files,/);
    }));

  test('--only with no match fails', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, { 'a.test.mts': PASSING }, '--only', 'nothing-like-this');
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('no test files match --only nothing-like-this'), result.stderr);
    }));

  test('--only accepts ./ paths and absolute paths', () =>
    inTempFolder(async (folder) => {
      const files = { 'alpha.test.mts': PASSING, 'beta.test.mts': FAILING };
      const dotted = await runner(folder, files, '--only', './tests/alpha.test.mts');
      assert.equal(dotted.status, 0, output(dotted));
      assert.match(dotted.stdout, /ran 4 tests in 1 file,/);
      // The temporary folder may be reached through a symlink (/var -> /private/var); the runner's cwd is the real one.
      const absolute = await runner(folder, files, '--only', join(realpathSync(folder), 'tests', 'alpha.test.mts'));
      assert.equal(absolute.status, 0, output(absolute));
      assert.match(absolute.stdout, /ran 4 tests in 1 file,/);
      assert.doesNotMatch(absolute.stdout, /beta/);
    }));

  test('a file that runs too long is killed and fails the run', () =>
    inTempFolder(async (folder) => {
      const hanging = "import { test } from 'node:test';\ntest('hangs', () => new Promise(() => setInterval(() => {}, 1000)));\n";
      const result = await runner(folder, { 'a.test.mts': PASSING, 'hang.test.mts': hanging }, '--timeout', '2');
      assert.equal(result.status, 1, output(result));
      assert.match(result.stdout, /^FAIL {2}tests\/hang\.test\.mts {2}timed out after 2s$/m);
      assert.match(result.stdout, /^ok {4}tests\/a\.test\.mts/m);
      assert.match(result.stdout, /^FAILED: 1 of 2 files failed/m);
    }));

  test('a bad --timeout is refused', () =>
    inTempFolder(async (folder) => {
      for (const value of ['0', 'soon']) {
        const result = await runner(folder, { 'a.test.mts': PASSING }, '--timeout', value);
        assert.equal(result.status, 2, value);
        assert.ok(result.stderr.includes('--timeout'), result.stderr);
      }
    }));

  test('a node file that exits non-zero with no failed test fails', () =>
    inTempFolder(async (folder) => {
      const exits = `${PASSING}process.on('exit', () => {\n  process.exitCode = 3;\n});\n`;
      const result = await runner(folder, { 'exits.test.mts': exits });
      assert.equal(result.status, 1, output(result));
      assert.match(result.stdout, /^FAIL {2}tests\/exits\.test\.mts/m);
    }));

  test('--verbose shows the output of passing files too', () =>
    inTempFolder(async (folder) => {
      const quiet = await runner(folder, { 'a.test.mts': PASSING });
      assert.doesNotMatch(quiet.stdout, /✔ one/);
      const loud = await runner(folder, { 'a.test.mts': PASSING }, '--verbose');
      assert.match(loud.stdout, /✔ one/);
    }));

  test('fixtures folders are not searched and helpers are not run', () =>
    inTempFolder(async (folder) => {
      const result = await runner(folder, {
        'a.test.mts': PASSING,
        'fixtures/x.test.mts': FAILING,
        'helpers/shared.mts': 'export const SHARED = 1;\n',
      });
      assert.equal(result.status, 0, output(result));
      assert.match(result.stdout, /ran 4 tests in 1 file,/);
    }));

  test('the extensionless command runs the TypeScript runner', () =>
    inTempFolder(async (folder) => {
      mkdirSync(join(folder, 'tests'));
      writeFileSync(join(folder, 'tests', 'a.test.mts'), PASSING, 'utf8');
      const result = await runProgram(join(REPO, 'scripts', 'run-tests'), ['-s', 'tests'], { cwd: folder, env: process.env });
      assert.equal(result.status, 0, output(result));
      assert.match(result.stdout, /^OK: ran 4 tests in 1 file,/m);
    }));
});

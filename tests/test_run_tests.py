"""Tests for scripts/run-tests, the parallel test runner.

Each test writes a small test folder into a temporary directory and runs the runner on it there.
Run: python3 -m unittest tests/test_run_tests.py
"""

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

RUNNER = Path(__file__).resolve().parent.parent / "scripts" / "run-tests"

PASSING = """import unittest

class Passing(unittest.TestCase):
    def test_one(self):
        self.assertTrue(True)

    def test_two(self):
        self.assertEqual(1 + 1, 2)

    def test_three(self):
        with self.subTest(n=1):
            self.assertTrue(True)
"""

FAILING = """import unittest

class Failing(unittest.TestCase):
    def test_fine(self):
        self.assertTrue(True)

    def test_broken(self):
        self.assertEqual("left", "right", "the values differ")
"""

SUBTEST_FAILING = """import unittest

class Sub(unittest.TestCase):
    def test_cases(self):
        for n in (1, 2):
            with self.subTest(n=n):
                self.assertEqual(n, 1)
"""

TOGETHER = """import time
import unittest
from pathlib import Path

MARKS = Path(__file__).parent / "marks"

class Together(unittest.TestCase):
{methods}
"""

# Each test leaves a mark, then waits until all four marks are there: only tests that run at the same time pass.
WAIT_FOR_ALL = """    def test_{n}(self):
        MARKS.mkdir(exist_ok=True)
        (MARKS / "{n}").touch()
        deadline = time.monotonic() + 10
        while len(list(MARKS.iterdir())) < 4:
            self.assertLess(time.monotonic(), deadline, "the other tests never started")
            time.sleep(0.05)
"""

EXITS_EARLY = """import os
import unittest

class Early(unittest.TestCase):
    def test_a(self):
        self.assertTrue(True)

    def test_b(self):
        os._exit(0)
"""

SKIPPING = """import unittest

class Skipping(unittest.TestCase):
    def test_runs(self):
        self.assertTrue(True)

    @unittest.skip("not here")
    def test_skipped(self):
        pass
"""

SIBLING = """import unittest
from helper import VALUE

class UsesHelper(unittest.TestCase):
    def test_value(self):
        self.assertEqual(VALUE, 3)
"""


class RunTestsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        (self.tmp / "tests").mkdir()

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def write(self, name, text):
        (self.tmp / "tests" / name).write_text(text, encoding="utf-8")

    def run_runner(self, *args):
        return subprocess.run(
            (sys.executable, str(RUNNER), "-s", "tests", *args),
            cwd=self.tmp, capture_output=True, text=True, check=False, timeout=120,
        )

    def test_all_passing_exits_zero_and_counts_every_test(self):
        self.write("test_a.py", PASSING)
        self.write("test_b.py", PASSING.replace("Passing", "AlsoPassing"))
        result = self.run_runner()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Ran 6 tests", result.stdout)
        self.assertIn("OK", result.stdout)

    def test_a_failing_test_fails_and_is_shown(self):
        self.write("test_a.py", PASSING)
        self.write("test_f.py", FAILING)
        result = self.run_runner()
        self.assertEqual(result.returncode, 1)
        output = result.stdout + result.stderr
        self.assertIn("test_broken", output)
        self.assertIn("the values differ", output)
        self.assertIn("FAILED", output)

    def test_a_failing_subtest_fails(self):
        self.write("test_s.py", SUBTEST_FAILING)
        self.assertEqual(self.run_runner().returncode, 1)

    def test_a_module_that_does_not_import_fails(self):
        self.write("test_a.py", PASSING)
        self.write("test_bad.py", "import no_such_module_here\n")
        result = self.run_runner()
        self.assertEqual(result.returncode, 1)
        self.assertIn("no_such_module_here", result.stdout + result.stderr)

    def test_no_tests_fails(self):
        result = self.run_runner()
        self.assertEqual(result.returncode, 1)
        self.assertIn("no tests", (result.stdout + result.stderr).lower())

    def test_a_test_can_import_a_sibling_module(self):
        self.write("helper.py", "VALUE = 3\n")
        self.write("test_h.py", SIBLING)
        result = self.run_runner()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_one_job_runs_everything(self):
        self.write("test_a.py", PASSING)
        self.write("test_f.py", FAILING)
        result = self.run_runner("-j", "1")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Ran 5 tests", result.stdout)

    def test_a_job_count_below_one_is_refused(self):
        self.write("test_a.py", PASSING)
        result = self.run_runner("-j", "0")
        self.assertEqual(result.returncode, 2)
        self.assertIn("must be 1 or more", result.stderr)

    def test_tests_run_at_the_same_time(self):
        self.write("test_together.py", TOGETHER.format(methods="\n".join(WAIT_FOR_ALL.format(n=n) for n in range(4))))
        result = self.run_runner("-j", "4")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_tests_that_never_ran_fail_the_run(self):
        self.write("test_early.py", EXITS_EARLY)
        result = self.run_runner("-j", "1")
        self.assertEqual(result.returncode, 1)
        self.assertIn("expected 2 tests, 0 ran", result.stderr)

    def test_skipped_tests_are_counted(self):
        self.write("test_skip.py", SKIPPING)
        result = self.run_runner()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("OK (skipped=1)", result.stdout)

    def test_the_tests_folder_comes_first_on_the_import_path(self):
        (self.tmp / "helper.py").write_text("VALUE = 0\n", encoding="utf-8")
        self.write("helper.py", "VALUE = 3\n")
        self.write("test_h.py", SIBLING)
        result = self.run_runner()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()

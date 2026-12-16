<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# Test design

Read before you write or change a test, and when you judge whether a test proves anything.

1. **Red first.** Write the test first and run it. Confirm it fails for the reason you expect before you change the code. Label each test run:
   - `expected red`: the new test runs and fails on its assertion, or on the missing behavior it is about. In a compiled language, add a stub first so the test compiles and fails on the assertion;
   - `tool failure`: the test does not reach that point for another reason: a compile error, a missing import or package, a crash in setup unrelated to the behavior, or a non-zero exit with no test output. It is not red: fix it and run again;
   - `regression`: a test that passed before now fails, or the new test still fails after the change meant to make it pass;
   - `pass`.

   A bug fix starts with a test that reproduces the reported bug.
2. **Edges.** Test every enforced limit at its edge: the last value that passes (N), the first that fails (N+1), and the empty case.
3. **Both directions.** A guard needs a test for what it lets through and for what it refuses. A rule tested only with invalid input passes a version that rejects everything.
4. **Zero tests is not a pass.** A run that selected no test (`0 passed`, `no tests found`) is `not_run`. A name filter that matched nothing is the usual cause.
5. **No hidden inputs.** Tests do not depend on the clock, the network, the real home folder or another checkout's build output. Fake or inject them.
6. **Expected values from the source.** Take an expected value from the constant, function or file the product reads, not from a literal copied into the test, so changing the source changes the expectation.
7. **One test language.** Tests of product behavior are written in the project's own test framework; do not bring in a second language for tests.
8. **Count work, not seconds.** A test that a routine stays within a time bound counts the work done (calls, bytes, iterations), not wall-clock time, which changes with machine load.
9. **Optional mutation check** (only when the plan, the SPEC or a review asks for it; never by default): for a new guard, break the guarded line on purpose, run its test and expect it to fail, then restore the file and confirm `git diff` is clean. A test that still passes is a missing test.
10. **Flaky is a finding from runs, not a guess.** Call a test flaky only from a failing and a passing run on the same commit and tree. A rerun that passes does not fix a failure: report both runs.
11. **Name the criterion.** In a change with a SPEC, put the acceptance criterion a test proves in its name or in a comment next to it (`SPEC-20261213-retry AC-3`), so `git grep` finds the test for each AC.

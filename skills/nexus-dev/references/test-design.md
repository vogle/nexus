<!-- Adapted from MoAI-ADK (modu-ai/moai-adk, v4, Apache-2.0). Modified for Nexus: tool-neutral, no MoAI CLI. See THIRD_PARTY_NOTICES. -->

# Test design

Read before you write or change a test, and when you judge whether a test proves anything.

1. **Red first.** Write the test first and run it. Confirm it fails for the reason you expect before you change the code.
2. **Edges.** Test every enforced limit at its edge: the last value that passes (N), the first that fails (N+1), and the empty case.
3. **Both directions.** A guard needs a test for what it lets through and for what it refuses. A rule tested only with invalid input passes a version that rejects everything.
4. **Zero tests is not a pass.** A run that selected no test (`0 passed`, `no tests found`) is `not_run`. A name filter that matched nothing is the usual cause.
5. **No hidden inputs.** Tests do not depend on the clock, the network, the real home folder or another checkout's build output. Fake or inject them.
6. **Expected values from the source.** Take an expected value from the constant, function or file the product reads, not from a literal copied into the test, so changing the source changes the expectation.
7. **One test language.** Tests of product behavior are written in the project's own test framework; do not bring in a second language for tests.
8. **Count work, not seconds.** A test that a routine stays within a time bound counts the work done (calls, bytes, iterations), not wall-clock time, which changes with machine load.
9. **Optional mutation check** (large changes, or when a review asks): for a new guard, break the guarded line on purpose, run its test and expect it to fail, then restore the file and confirm `git diff` is clean. A test that still passes is a missing test.

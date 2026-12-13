<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# Self-check

Walk this list after build and before review. One line per item. Skip an item that does not fit the change, with the reason; never skip silently. An item that did not run is reported as `not_run`, never as passed.

## Tests

1. **Limits:** every limit the change enforces has tests at N, N+1 and empty (`test-design.md` item 2).
2. **Red seen:** each new test had an `expected red` run before the fix (`test-design.md` item 1); a compile error or a crash in setup does not count. For a `refactor`, the covering tests passed before the first edit and after the last.
3. **Acceptance:** for a SPEC, every AC's `verify:` command ran; each is written with its exit code.
4. **Lint and format:** the project's linter and formatter pass on the changed files.
5. **Tests that read changed output:** if the change alters what a command prints, a file layout or a table, find the tests that read that output (search the test folders for the command, the file and the changed text) and run them.
6. **Paths:** new code that reads or writes files handles a missing parent, a symlink and a folder without permission, and refuses rather than follows when unsure.
7. **Leftovers:** temporary folders, fixtures and debug output created during the work are removed.

## Documents

8. **Docs match code:** every statement you changed about a default, limit, count, version or command matches the code or a command's output you can name. In a document for users, each changed claim is `verified` by `doc-claims.md`.
9. **Examples run:** every example in a help text or README you changed runs as typed.

## Change

10. **Scope:** `git diff --name-only` lists only paths in the plan or the SPEC's `write` scope.
11. **Whitespace:** `git diff --check` prints nothing.
12. **Tests and checks not weakened:** no test, assertion or SPEC was deleted, skipped or loosened, and no check setting was loosened or suppression added (`core-rules.md` rule 18), without a stated reason.
13. **Claims:** the claims list (`change-claims.md`) has evidence for every row.

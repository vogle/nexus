# build

Make the change test-first, prove it with commands, then bring the docs and the SPEC in line with what was built. Planning the slices and writing them go to agents; checking their work stays here.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## Input

The approved plan (standard), the approved SPEC (large), or the task itself (trivial, small).

## Before you start

- Read `references/agent-contract.md`, `references/test-design.md` and `references/self-check.md`.
- Not trivial: read `references/run-record.md`. When `.nexus/.local/runs/` holds a record of an unfinished build, resume from it as that file says (Resuming), instead of starting at step 0.
- Take the commands from `.nexus/dev.yaml` `commands`. A level whose command is `null` or missing is `not_run (no command)`, unless the user names one; never invent a command the project does not have. A configured tool that is missing on the machine is `blocked: <tool> not installed`, never a pass; do not install it or put it on PATH for the run.
- Do not change a `protected` path without asking first.
- A new dependency is added only when the plan names it with its registry lookup. The user installs it, or you do after their yes, before the slice that needs it starts; builders never install. Lockfiles change only through the package manager, never by hand.
- Large: read the SPEC. If any `[NEEDS CLARIFICATION]` is left or `status` is not `approved`, stop and go back to `spec`. Then run the SPEC check before slicing: `node "${CLAUDE_SKILL_DIR}/scripts/spec-check.mts" <spec file>` (`SKILL.md`, The core skill). An error stops the build: `approval-stale` means the approved content changed after approval, so go back to `spec` for approval ① again (`workflows/spec.md`, Approval digest); any other error is a SPEC to fix there first. A `warning:` line goes into the report; `approval-unbound` means the SPEC has no recorded digest, so ask the user whether to record one now.
- Stay inside the plan's files or the SPEC's `write` scope. A needed change outside it is a stop: report it, do not make it.
- Work in the checkout this session runs in. Never create a git worktree; if the session already runs in one, stay in it.

## Steps

0. **Slices.**
   - trivial: no slices and no agents; do steps 1–3 yourself.
   - small: write the slices yourself from the short plan: each with its test, the files it writes, its check, and `hard` by the `hard` reasons in `references/agents/slicer.md`.
   - small, standard and large: when the slices are settled, start the run record (`references/run-record.md`); in a fix round, or whenever a record with this change's id already exists, append to it (a `fix round` entry) and never start a new one over it; when that record's task and plan are not this change's, ask first whether to append or to delete the old record.
   - standard and large: hand the approved plan or SPEC to `slicer` (agent contract: who does the step, model, handoff block). Give `scope.read` the planned files, `commands` and `language` = `language.conversation`. Show its `Slices` as a progress board with a `hard` column (the reason, or empty); the user may add or remove a mark. Ask the user its `Open questions`; when an answer changes the approved plan, or a part of the SPEC that `workflows/spec.md` (Changes after approval) lists, get approval ① again before going on.
1. **Write each slice**, one at a time, in order. Hand the slice to `builder` with `slice`, `scope` (`write` = the slice's files, `read`, `forbidden` = `protected` paths not allowed in this session), `base` = `git rev-parse HEAD`, `commands`, `language` = `language.conversation` and `method` (`refactor` when the plan or the SPEC's Intent says `kind: refactor`, otherwise the project's `method`). Start each slice on its rung of the builder ladder (agent contract → Builder ladder): `hard` slices on `hard`, the rest on `default`; say which slices start where. In trivial changes do the slice yourself the same way: the test first by `method`, then the smallest change, then refactor while green.
   - `tdd` (default): write the test (for a bug fix, one that reproduces the reported bug), run it (`commands.test_one`, else `commands.test`), and confirm it fails for the expected reason.
   - `preserve-then-change`: pin what the existing code does now with a passing test, then write the test for the new behavior and see it fail.
   - `refactor`: run the tests that cover the code and see them pass before the first edit (add characterization tests when none do), change in small steps, and run them after each.
   - **Only the slice's tests while building.** A slice runs the tests of the files it changes: `commands.test_one` with those test files, or the test runner's file filter (such as `--only <pattern>`) when `test_one` is `null`. The builder does not run the whole suite unless its handoff asks; the whole suite runs once, in step 4.
   - **No mutation check by default.** Run one only when the plan, the SPEC or a review asks for it (`references/test-design.md` item 9). Then name it in the slice's `task`, with the guards to break.
2. **Check each slice yourself** before the next one, as the agent contract's parent checks say:
   - `Files written` matches `git status --short`, and every path is inside the slice's `write`;
   - run the slice's check again and record its exit code;
   - when the slice passes, record progress with the command in `SKILL.md` (Session state): `set --pack dev --stage build --done <slices done> --total <slices> --unit slices --checks pass`, sent with the next slice's handoff or the step 4 validation, so the status line shows how far the build is; when a check fails, send `set --pack dev --stage build --checks fail` as that table says;
   - `blocked`: read `Blocked by` and the reason.
     - `check` below the top rung: hand the slice once more on the next rung up, with the earlier attempts' commands and reasons in `task`. Their edits stay in the working tree for the next attempt.
     - `check` on the top rung, `decision`: ask the user, with the `Questions` and what was tried.
     - `refused`: ask the user, showing the refused command and the reason as given. Never hand it to a higher rung.
     - `scope`: a stop; report the path. `base`: someone moved HEAD; report it and ask before going on.
   - not trivial: append the slice's entry to the run record, when it passes and when it stops; after step 5, append `build done` with the files step 5 changed and their hashes.
3. **Collect** each slice's claims and `Doc mismatches` for steps 5 and 6.
4. **Validate** the whole change. This is where the whole suite runs, once; the slices ran only their own tests. Run every level the project has, in this order, and stop at the first failure to fix it (a fix is a new slice for `builder`):

   | Level | What | Setting |
   | --- | --- | --- |
   | 1 static | type check, lint, format check | `commands.typecheck`, `commands.lint`, `commands.format` |
   | 2 unit | the tests for the changed code, then the whole suite | `commands.test_one`, `commands.test` |
   | 3 build | the project builds | `commands.build` |
   | 4 integration | tests across modules, API or database | `commands.integration` |
   | 5 edge | the limits: N passes, N+1 fails, empty input | tests from `references/test-design.md` |

   When the change is visible in the running app and `commands.run_check` is set, do that check last and record what you saw.

   Large: also run each AC's `verify:` command (a withdrawn AC has none). Read each one first: a command that deletes, overwrites, pushes, deploys, or downloads and runs code (`curl … | sh`) runs only after the user confirms it.

   Record every check as `<command> → passed | failed | not_run (<reason>) | blocked`. A run that selected zero tests is `not_run`. When a check's output goes through a pipe (`<command> | tail`), run it with `set -o pipefail`: without it the pipe returns the last command's exit code.
5. **Sync.** Make the written record match the code:
   - **SPEC** (large): add `## Result` with one line per AC: `- AC-<n>: met — <command> exit 0`, `- AC-<n>: not met — <what is missing>`, or `- AC-<n>: withdrawn — <reason>, approved by the user <YYYY-MM-DD>`. An AC is withdrawn only through `spec` (Changes after approval), with approval ① again. Set `status: implemented` only when every AC is met or withdrawn; otherwise leave `approved` and report what is not met.
   - **Drift**: compare the change with the SPEC or plan and classify each difference:
     - *omission*: something planned was not built → build it or report it;
     - *amendment*: the code had to differ from the SPEC → stop, go back to `spec`, and get approval ① again;
     - *doc mismatch*: README, docs, comments or examples no longer match (the builders' `Doc mismatches` included) → fix them now;
     - `spec_oracle_conflict`: the SPEC's wording and a test's expected value contradict each other → quote both lines and treat it as an amendment; never edit either to make them agree;
     - `broken_reference`: a deletion or rename left a path, id, command or link pointing at nothing → quote the dangling reference and propose pointing it at the new target or restoring the target; a fix inside the write scope is a new slice for `builder`, otherwise report it.
   - Update comments, docs and examples the change made wrong. Leave unrelated text alone. Write new comments in `language.comments` and docs in `language.docs`.
   - Classify the drift yourself; omissions and amendments stay with you and the user. Hand the writing (doc mismatches, the SPEC `## Result` and `status`, a CHANGELOG entry when the project keeps one) to `documenter` for standard and large changes, with `task` = the claims list, the builders' `Doc mismatches` and each AC's command and exit code, or for a withdrawn AC its reason and approval date; `scope.write` = the SPEC file and the documents to change; `comments` = code files whose comments are wrong; `language.docs` and `language.comments`; `language` = `language.conversation`; `prose_check` (below). Do it yourself for small changes.
   - **Prose check** (writing rules: `references/writing/` in the `nexus` skill folder). The script is `scripts/prose-check.mts` in the `nexus` skill folder (`SKILL.md`, The core skill); `prose_check` is `node "<that path>"` with the path in quotes, so a path with spaces works, or `none` when `node` or the script is missing. Hand it over as `prose_check: node "<path>"`; in Claude Code write the path as `${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts` with the folder filled in, as `SKILL.md` (The core skill) says, so the allowed-tools rule matches.
     - small: run it yourself on each document you changed, `<prose_check> --lang <lang> <file>`, with `<lang>` the document's own language when it is `ko`, `ja` or `en` (`README.ja.md` is `ja`), otherwise `language.docs`. Rewrite every `hard` finding on the lines you changed, then run it again. Never check comment lines or the rules files under `references/writing/`.
     - standard and large: pass `prose_check` in the documenter's handoff and take its `Checks` into the check log.
     - **Lines this change wrote.** For the documenter, the ranges in its `Changed lines`. For your own small-change edits: the lines `git diff -U0 HEAD -- <file>` shows for a tracked file, and every line of a file new in this change (untracked, and not in `dirty at start` of the run record).
     - Record each run in the check log with its exit code. It is `failed` only when a `hard` finding is on a line this change wrote and is still there after the rewrite (the documenter lists one it could not rewrite under `Questions`). `count` and `judgment` findings, and any finding on a line this change did not write, never make it `failed`: exit 0 is `<command> → passed`, and for exit 1 without such a `hard` finding record `<command> → passed` and list the findings as advice (those on lines this change wrote) or as pre-existing (those on other lines), each with its id, class and the count. Exit 2, `none` or a missing `node` is `not_run (<reason>)`; go on, never round it up to passed.
   - Check its work as for a builder: `Files written` against `git status --short`, every path inside its scope, and read every changed sentence against the diff. A `Questions` entry goes to the user before review.
6. **Self-check.** Walk `references/self-check.md` and `references/change-claims.md` (implementer part). Merge the slices' claims into one claims list.

## Output

- The change, uncommitted.
- The check log from steps 2 and 4.
- For a SPEC: `## Result`, and `status: implemented` when every AC is met or withdrawn.
- A claims list: one row per claim with the `file:line` or the command and exit code that shows it.
- Which steps ran as agents and which in this session, and which rung each slice finished on and why (`hard: <reason>`, or `climbed after a check block`).

Next stage: `review` (trivial goes straight to `finish`).

## Stop when

- A check still fails after three fix attempts: report what was tried and the options.
- The change needs a path outside its scope, or the SPEC needs an amendment.
- A slice is still `blocked` on the top rung of the builder ladder: report every attempt and ask how to go on.

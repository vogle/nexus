# review

An independent, read-only check of the change before it is committed.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## Who reviews

Not the context that wrote the change. Read `references/agent-contract.md` and hand the review to `reviewer` in its order: the installed `dev-reviewer`, then a general subagent given `references/agents/reviewer.md`, then the other host when `review.other_host` is `true`, then a new session with no part in the change. Pass the model from `agents.reviewer`.

- **Other host** (`review.other_host: true`, off by default). The review package and every file the reviewer reads, protected files included, go to the other host's service, so:
  - When the change touches a `protected` path, ask before sending it, even with the setting on.
  - Before each run, say in one line which service gets the package and which command runs.
  - Make a temporary folder with `mktemp -d` (outside the checkout, readable only by the user). Write the prompt there: the body of `references/agents/reviewer.md`, then the files its `reads` list names (the reviewer may not reach the skill folder), then the review package as one handoff block. Run from the checkout:
    - Claude Code, when `codex` is on the PATH: `codex exec -s read-only --ephemeral -C <checkout> -o <result file> - < <prompt file>`, adding `-m <model>` from `agents.reviewer.codex` when set.
    - Codex, when `claude` is on the PATH: `claude -p --restricted --strict-mcp-config --tools Read,Grep,Glob < <prompt file> > <result file>`, adding `--model <model>` from `agents.reviewer.claude` when set. It gets no shell, which keeps it read-only and away from git, so add the output of `git status --porcelain=v1 -uall` and `git diff <base> --binary` to the package, and tell it to read the untracked files the status lists from the checkout; it reports the checks and the fingerprint as `not_run`.
  - Read the result's `RESULT` line and findings as from any reviewer, and check the fingerprint before and after.
  - Delete the temporary folder after the run, whatever its outcome.
  - When the setting is `false`, the command is missing, it exits non-zero, or it returns no `RESULT` line, say why and go on to the new session below.
- **New session.** Write the review package below as one handoff block. Codex: run `codex exec -s read-only` with the body of `references/agents/reviewer.md` and that block as the prompt. Claude Code: ask the user to open a new session in this checkout and paste the block after `/nexus:dev review`; that session reviews by `references/agents/reviewer.md` and ends with the verdict block, which the user pastes back here. Check its fingerprint as for any reviewer.
- **Never this session.** The session that wrote the change never reviews it, not even as a last resort. When no reviewer can run, the verdict is `blocked`: say which were tried, and do not go on to `finish`.

The reviewer changes nothing. Before you hand it over, compute the change fingerprint (agent contract); after it returns, compute it again. A different fingerprint means something changed during the review: show the user the changed files and let them decide what to keep; never delete them yourself. Review again once the cause is fixed. When a check writes files the ignore list does not cover, the user fixes the command or the ignore list (through `/nexus:dev setup` or by hand) and commits that before the review runs again, since the reviewer reads the settings at `base`.

## Review package

Give the reviewer the contract's handoff block with only:

- the diff: `git diff` for uncommitted work, or `git diff <base>...HEAD`;
- the plan or SPEC, and the scope;
- the build check log and the claims list;
- the project's instructions (`CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, `REVIEW.md` when it exists) and the `.nexus` settings files as they were before the change (`git show <base>:<path>`), so a change cannot weaken its own review;
- `commands` from `.nexus/dev.yaml` as they were at `base`: the checks the reviewer may run;
- `language` = `language.conversation`, the language of the reviewer's report.

## Steps

The reviewer follows `references/agents/reviewer.md`; a new session that reviews follows that file the same way. The steps it covers:

1. Read `references/change-claims.md` (reviewer part) and `references/check-completeness.md`.
2. **Find** candidate problems in each dimension:
   - correctness: the code does what the plan or SPEC says, including the failure paths;
   - scope: only files in the plan or the SPEC's `write` scope changed (`git diff --name-only`);
   - evidence: every AC that is not withdrawn and every claim has a command with an exit code; a missing one is a finding;
   - tests: deleted or weakened tests, added skips, and tests that never failed for the stated reason (a `refactor` has no red run; its covering tests pass before and after);
   - silent failures: swallowed errors, empty catch blocks, fallbacks that hide a failure;
   - security, when the diff touches a security trigger listed in `SKILL.md`: the "Security" part of `references/risk-checklist.md`;
   - docs: comments and docs that the change made wrong, and in a document for users the claim labels of `references/doc-claims.md`;
   - maintainability (non-blocking unless `review_blocks` lists it): deep nesting, duplication, type escape hatches, comments that only restate the code;
   - protected paths: any change to a path matching `protected`;
   - data loss: when the changed code deletes, moves or overwrites files, records or branches when it runs, each guard of "Delete, move or overwrite" in `references/risk-checklist.md`, with the mutation evidence taken from the build log.
3. **Verify** each candidate against the code: read the exact lines or reproduce it with a test or a command. Drop what you cannot confirm. A defect in the code is kept only when it names the line and the concrete failure; a finding about something missing or out of place (a missing check or test, a scope or protected path, anything in `review_blocks`) keeps its rank (`references/agents/reviewer.md` step 3). Zero findings is a valid review.
4. **Rank** what is left:
   - `blocking`: wrong behavior, a scope violation, a missing or failing check, a security problem, or anything listed in `review_blocks` (`secret-in-code`, `change-without-test`, `out-of-scope`, `failing-check`, or the project's own entries). Must be fixed before `finish`.
   - `non-blocking`: worth fixing, does not stop the commit.
   - `pre-existing`: present before the change. A note for later, not fixed here.

## Verdict

The parent writes the verdict from the reviewer's findings, after checking that each blocking finding's evidence holds (read the line or rerun the command).

```
verdict: pass | fail | blocked
independence: agent | subagent | other host | new session | none (blocked)
fingerprint: <change fingerprint>
findings:
- [blocking] path/to/file.ts:42 — <problem> — evidence: <quoted line or command output>
- [non-blocking] ...
```

`fail` when any blocking finding is open: go back to `build`, fix, and review again. The exception: when the user asked only to finish and `finish` started this review, do not go back to `build` on your own; stop, show the findings and ask (`workflows/finish.md`, No pass verdict). A fix is reviewed on the new diff, not on the old verdict. For each blocking finding it fixed, the build log shows the command that reproduces the finding, failing before the fix and passing after; for a finding no command reproduces (a missing check, a claim mismatch, a wrong document), say so and show how the fix was checked.

`blocked` when no independent reviewer could run: nothing goes back to `build`; review again once one can.

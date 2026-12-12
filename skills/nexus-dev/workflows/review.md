# review

An independent, read-only check of the change before it is committed.

## Who reviews

Not the context that wrote the change. Read `references/agent-contract.md` and hand the review to `reviewer` in its order: the installed `dev-reviewer`, then a general subagent given `references/agents/reviewer.md`, then a new session (Codex: `codex exec -s read-only`), then this session with `independence: same session`. Pass the model from `agents.reviewer`.

The reviewer changes nothing. Before you hand it over, compute the change fingerprint (agent contract); after it returns, compute it again. A different fingerprint means something changed during the review: say so and review again.

## Review package

Give the reviewer the contract's handoff block with only:

- the diff: `git diff` for uncommitted work, or `git diff <base>...HEAD`;
- the plan or SPEC, and the scope;
- the build check log and the claims list;
- the project's instructions (`CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`) and the `.nexus` settings files as they were before the change (`git show <base>:<path>`), so a change cannot weaken its own review.

## Steps

The reviewer follows `references/agents/reviewer.md`; when this session reviews, follow that file the same way. The steps it covers:

1. Read `references/change-claims.md` (reviewer part) and `references/check-completeness.md`.
2. **Find** candidate problems in each dimension:
   - correctness: the code does what the plan or SPEC says, including the failure paths;
   - scope: only files in the plan or the SPEC's `write` scope changed (`git diff --name-only`);
   - evidence: every AC and every claim has a command with an exit code; a missing one is a finding;
   - tests: deleted or weakened tests, added skips, and tests that never failed for the stated reason;
   - silent failures: swallowed errors, empty catch blocks, fallbacks that hide a failure;
   - security, when the diff touches a security trigger listed in `SKILL.md`;
   - docs: comments and docs that the change made wrong;
   - protected paths: any change to a path matching `protected`.
3. **Verify** each candidate against the code: read the exact lines or reproduce it with a test or a command. Drop what you cannot confirm.
4. **Rank** what is left:
   - `blocking`: wrong behavior, a scope violation, a missing or failing check, a security problem, or anything listed in `review_blocks` (`secret-in-code`, `change-without-test`, `out-of-scope`, `failing-check`, or the project's own entries). Must be fixed before `finish`.
   - `non-blocking`: worth fixing, does not stop the commit.
   - `pre-existing`: present before the change. A note for later, not fixed here.

## Verdict

The parent writes the verdict from the reviewer's findings, after checking that each blocking finding's evidence holds (read the line or rerun the command).

```
verdict: pass | fail
independence: agent | subagent | new session | same session
fingerprint: <change fingerprint>
findings:
- [blocking] path/to/file.ts:42 — <problem> — evidence: <quoted line or command output>
- [non-blocking] ...
```

`fail` when any blocking finding is open. Then go back to `build`, fix, and review again. A fix is reviewed on the new diff, not on the old verdict.

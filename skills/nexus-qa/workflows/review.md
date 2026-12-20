# review

An independent, read-only check of a QA report. An agent that did not run the tests reads the report against the plan and the evidence files and returns ranked findings; this stage runs the two checks, hands the work over and writes the verdict. The agent opens no browser.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:qa review <id>` (Claude Code) or `$nexus:qa review <id>` (Codex).
- The stage picker recommended it: `report.md` exists and no review verdict has been given in this conversation.
- Run it again after a `fail` was fixed. A fix is reviewed on the files as they are now, not on the old verdict.

## Steps

1. **Settings and the id.** Read `qa_dir` (default `docs/qa`), `evidence_dir`, `language.docs`, `protected` and `agents.reviewer` as `SKILL.md` says, and `references/core-rules.md` once per session. Take the id from the command, or when it is missing list the folders in `<qa_dir>` that hold a `report.md` and ask which one. Send `set --pack qa --stage review --title '<id>'` (`SKILL.md`, Session state) with the next tool call.
2. **Before the handoff.** Check the inputs; write nothing yet.
3. **Evidence for the reviewer.** Run the two checks.
4. **Hand over** to the reviewer (Who reviews) with the handoff block of `references/agent-contract.md`, and take both fingerprints before and after.
5. **Verdict.** Verify each blocking finding, write the verdict, record the state.
6. **Report.**

## Before the handoff

Read the first lines of `<qa_dir>/<id>/plan.md`, and check that `<qa_dir>/<id>/report.md` exists. Refuse, in `language.conversation`, when any of these holds; the stage then writes nothing:

- `plan.md` is missing, or its front matter has no `approved: <YYYY-MM-DD>, by user` line (the form `workflows/run.md` checks): send the user to `/nexus:qa plan <id>` (`$nexus:qa plan <id>` in Codex), which records the approval. Never write the marker here.
- `report.md` is missing: send the user to `/nexus:qa run <id>` (`$nexus:qa run <id>` in Codex).

Look at `<evidence_dir>/<id>/`: list its files with `/bin/ls`. A missing folder is not a refusal: the reviewer then reports every row that names evidence as unsupported, and `report-check` says which files are missing.

## Evidence for the reviewer

Run both checks now, even when `run` ran them, because a file may have changed since. Record each command with its exit code.

- `node "${CLAUDE_SKILL_DIR}/scripts/report-check.mts" report <qa_dir>/<id> --evidence <evidence_dir>/<id>`: exit 0 no gap, 1 gaps, 2 bad input. Report it as it came; do not fix anything here.
- `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" --lang <language.docs> <file>` on `report.md` and on `plan.md`, when `language.docs` is `ko`, `ja` or `en`. Exit 2, a missing `node` or script, or another `language.docs` is `not_run` with the reason, never `passed`.

Put the results into the handoff block as `report_check` and `prose_check`, each with its command, exit code and output, or `not_run` with the reason. They are evidence for the reviewer to weigh, not a verdict: a failing report check is a blocking finding the reviewer reports, and a passing one does not clear the report, because the check sees names and sections and not what a screenshot shows. Add `language` = `language.conversation` to the block, so the reviewer writes its report in the user's language.

## Who reviews

The session that ran the tests never reviews the report. Read `references/agent-contract.md` and hand the review to `reviewer` in its order: the plugin agent `nexus:qa-reviewer`, the installed `qa-reviewer`, a general subagent given `references/agents/reviewer.md`, then a new session with no part in running the tests. Pass the model and effort from `agents.reviewer.<host>` in `.nexus/qa.yaml` when it sets them.

- **New session.** Write the handoff block as one block. Codex: run `codex exec -s read-only` with the body of `references/agents/reviewer.md` and that block as the prompt. Claude Code: ask the user to open a new session in this folder and paste the block after `/nexus:qa review`; that session reviews by `references/agents/reviewer.md` and ends with the reviewer's result, which the user pastes back here. Check its fingerprints as for any reviewer.
- **Never this session.** Not even as a last resort. When no reviewer can run, the verdict is `blocked`: say which were tried, and do not go on.
- The plan, the report and the evidence stay on this machine: the block names paths and never pastes their text. The reviewer opens screenshots, which can show personal data, through the model service its host already uses, and nothing else is uploaded. Tell the user this before the handoff when the run used Aside.

The reviewer changes nothing. Before you hand it over, compute the change fingerprint (the agent contract) and the evidence fingerprint; after it returns, compute both again. The evidence folder is ignored by git, so the change fingerprint cannot see it: hash it with

`find "<evidence_dir>/<id>" -type f -exec shasum -a 256 {} + | sort | shasum -a 256`

A different fingerprint means something changed during the review: show the user the changed files and let them decide what to keep, and never delete them yourself. Review again once the cause is fixed.

## Verdict

The parent writes the verdict from the reviewer's findings, after checking that each blocking finding's evidence holds (read the line, open the screenshot, or rerun the command). A finding whose evidence does not hold is dropped and said so.

```
verdict: pass | fail | blocked
independence: agent | subagent | new session | none (blocked)
fingerprint: <change fingerprint>
evidence-fingerprint: <evidence fingerprint>
report-check: exit <n>
prose-check: exit <n> | not_run (<reason>)
findings:
- [blocking] <file>:<line> — <problem> — evidence: <quoted line or command output>
- [non-blocking] ...
- [pre-existing] ...
```

- `fail` when any blocking finding is open. Say where each goes back to: a result that the evidence does not support, a missing or unreadable screenshot, a failure with no way to reproduce it, a risky step run without a yes, or a visit outside the hosts goes back to `run` (`/nexus:qa run <id> Q-<n>` for the scenarios named); a scenario that cannot be checked as written, a risky step the plan did not mark, or a plan with no approval goes back to `plan`, and the user approves the plan again before `run`. Never fix a finding in this stage. Review again on the new files.
- `blocked` when no independent reviewer could run: nothing goes back to `run`; review again once one can.
- `pass` when no blocking finding is open: the report stands. Non-blocking findings are listed for the user to take or leave. The bug candidates go to `/nexus:dev plan`, one for each task.
- A `pre-existing` finding comes from the plan's source as issued, such as two acceptance criteria that contradict each other or a criterion no browser can check. List it for the user to settle with the SPEC's owner; the report does not fix it.

Record the result with the next tool call, or alone when the stage has none left: `set --pack qa --stage review --checks pass` for `pass`, `set --pack qa --stage review --checks fail` for `fail`, and `set --pack qa --stage review --checks none` for `blocked`. After a `pass`, send `clear --pack qa`.

## Report

The conclusion first: the verdict and who reviewed (`independence`). Then, in `language.conversation`: the blocking findings with where each goes back to, the non-blocking and pre-existing ones in a line each, the check log (each command with its exit code, or `not_run` with the reason), and the evidence files the reviewer could not open. Say that the reviewer wrote nothing and opened no browser. Never paste the result block as the reply.

Next: after `pass`, `/nexus:dev plan` for each bug candidate, then `/nexus:qa run <id> Q-<n>` to check a fix; after `fail`, `run` or `plan` as the findings say; after `blocked`, `review` again.

## Never

- Review in the session that ran the tests.
- Edit the plan, the report or the evidence, or write the approval marker.
- Open a browser or visit a page.
- Report a check as passed when its command did not run in this session or its exit code was not seen.
- Send plan, report or evidence text to any service other than the reviewer the user's session runs.

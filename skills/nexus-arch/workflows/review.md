# review

An independent, read-only check of the requirements register, the design document and the traceability matrix before they are exported. An agent that did not write them reads them against the RFP files and returns ranked findings; this stage runs the two checks, hands the work over and writes the verdict.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:arch review <id>` (Claude Code) or `$nexus:arch review <id>` (Codex).
- The stage picker recommended it: `design.md` and `trace.md` exist and no review verdict has been given in this conversation.
- Run it again after a `fail` was fixed. A fix is reviewed on the files as they are now, not on the old verdict.

## Steps

1. **Settings and the id.** Read `docs_dir` (default `docs/arch`), `language.docs`, `protected` and `agents.reviewer` as `SKILL.md` says, and `references/core-rules.md` once per session. Take the id from the command, or when it is missing list the folders in `<docs_dir>` that hold a `design.md` and ask which one. Send `set --pack arch --stage review --title '<id>'` (`SKILL.md`, Session state) with the next tool call.
2. **Before the handoff.** Check the three inputs; write nothing yet.
3. **Evidence for the reviewer.** Run the two checks.
4. **Hand over** to the reviewer (Who reviews) with the handoff block of `references/agent-contract.md`, and take the change fingerprint before and after.
5. **Verdict.** Verify each blocking finding, write the verdict, record the state.
6. **Report.**

## Before the handoff

Read the first lines of `<docs_dir>/<id>/requirements.md`, and check that `<docs_dir>/<id>/design.md` and `<docs_dir>/<id>/trace.md` exist. Refuse, in `language.conversation`, when any of these holds; the stage then writes nothing:

- `requirements.md` is missing, or its front matter has no `approved: <YYYY-MM-DD>, by user` line (the form `workflows/design.md` checks): send the user to `/nexus:arch intake <id>` (`$nexus:arch intake <id>` in Codex), which records the approval. Never write the marker here.
- `design.md` or `trace.md` is missing: send the user to `/nexus:arch design <id>` (`$nexus:arch design <id>` in Codex).

Read the register's `source file` column and list the RFP files it names. A file that no longer exists at that name is told to the user and passed on as missing; the reviewer then reports the checks that need it as `not_run`.

## Evidence for the reviewer

Run both checks now, even when `design` ran them, because a file may have changed since. Record each command with its exit code.

- `node "${CLAUDE_SKILL_DIR}/scripts/trace-check.mts" <docs_dir>/<id>`: exit 0 no gap, 1 gaps, 2 bad input. Report it as it came; do not fix anything here.
- `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" --lang <language.docs> <file>` on `design.md` and on `trace.md`, when `language.docs` is `ko`, `ja` or `en`. Do not check `requirements.md`: the register stays in the RFP's language. Exit 2, a missing `node` or script, or another `language.docs` is `not_run` with the reason, never `passed`.

Put the results into the handoff block as `trace_check` and `prose_check`, each with its command, exit code and output, or `not_run` with the reason. They are evidence for the reviewer to weigh, not a verdict: a failing trace check is a blocking finding the reviewer reports, and a passing one does not clear the design. Add `language` = `language.conversation` to the block, so the reviewer writes its report in the user's language.

An RFP file the reviewer cannot read as text (an XLSX, or a PDF it cannot open) gets a readable copy: make one new empty folder outside the project with `mktemp -d`, convert the file there as `workflows/intake.md` (Reading each format) does, and pass the copies in `rfp_copies`. Pass only file paths, quoted, to a command; never build a command from document text. Remove the folder with `rm -r` on the exact path `mktemp -d` printed once the review is done, whatever its outcome, since it holds copies of the RFP text.

## Who reviews

The session that wrote the design never reviews it. Read `references/agent-contract.md` and hand the review to `reviewer` in its order: the plugin agent `nexus:arch-reviewer`, the installed `arch-reviewer`, a general subagent given `references/agents/reviewer.md`, then a new session with no part in writing the design. Pass the model and effort from `agents.reviewer.<host>` in `.nexus/arch.yaml` when it sets them.

- **New session.** Write the handoff block as one block. Codex: run `codex exec -s read-only` with the body of `references/agents/reviewer.md` and that block as the prompt. Claude Code: ask the user to open a new session in this folder and paste the block after `/nexus:arch review`; that session reviews by `references/agents/reviewer.md` and ends with the reviewer's result, which the user pastes back here. Check its fingerprint as for any reviewer.
- **Never this session.** Not even as a last resort. When no reviewer can run, the verdict is `blocked`: say which were tried, and do not go on to `export`.
- The RFP files and the documents stay on this machine: the block names paths and never pastes their text. The reviewer reads them through the model service its host already uses, and nothing else is uploaded.

The reviewer changes nothing. Before you hand it over, compute the change fingerprint (the agent contract); after it returns, compute it again. A different fingerprint means something changed during the review: show the user the changed files and let them decide what to keep, and never delete them yourself. Review again once the cause is fixed.

## Verdict

The parent writes the verdict from the reviewer's findings, after checking that each blocking finding's evidence holds (read the line or rerun the command). A finding whose evidence does not hold is dropped and said so.

```
verdict: pass | fail | blocked
independence: agent | subagent | new session | none (blocked)
fingerprint: <change fingerprint>
trace-check: exit <n>
prose-check: exit <n> | not_run (<reason>)
findings:
- [blocking] <file>:<line> — <problem> — evidence: <quoted line or command output>
- [non-blocking] ...
- [pre-existing] ...
```

- `fail` when any blocking finding is open. Say where each goes back to: the design or the matrix go back to `design` (`/nexus:arch design <id>`); a problem in the register (a missing requirement, a changed id, a wrong `design requirement` value, no approval) goes back to `intake`, and the user approves the register again before `design` runs. Never fix a finding in this stage. Review again on the new files.
- `blocked` when no independent reviewer could run: nothing goes back to `design`; review again once one can.
- `pass` when no blocking finding is open: the next stage is `export`. Non-blocking findings are listed for the user to take or leave.
- A `pre-existing` finding comes from the RFP as issued, such as two requirements that contradict each other. List it for the user to settle with the issuer; the design does not fix it.

Record the result with the next tool call, or alone when the stage has none left: `set --pack arch --stage review --checks pass` for `pass`, `set --pack arch --stage review --checks fail` for `fail`, and `set --pack arch --stage review --checks none` for `blocked`.

## Report

The conclusion first: the verdict and who reviewed (`independence`). Then, in `language.conversation`: the blocking findings with where each goes back to, the non-blocking and pre-existing ones in a line each, the check log (each command with its exit code, or `not_run` with the reason), and the RFP files the reviewer could not read. Say that the reviewer wrote nothing. Never paste the result block as the reply.

Next stage: `export` after `pass`; `design` or `intake` after `fail`; `review` again after `blocked`.

## Never

- Review in the session that wrote the design.
- Edit the register, `design.md` or `trace.md`, or write the approval marker.
- Report a check as passed when its command did not run in this session or its exit code was not seen.
- Send RFP text, register text or design text to any service other than the reviewer the user's session runs.
- Leave the temporary folder of RFP copies in place.

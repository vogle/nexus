# review

An independent check of the built screens. This session takes the screenshots and runs the deterministic checks; an agent that did not build the screens scores them against the rubric and returns a ranked list of fixes; this stage writes the verdict and the review file. The agent opens no browser.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:ui review <id>` (Claude Code) or `$nexus:ui review <id>` (Codex).
- The stage picker recommended it: the user accepted the first screen and there is no `review.md`.
- Run it again after a `fail` was fixed. A fix is reviewed on the files and screens as they are now, not on the old verdict.

## Steps

1. **Settings and the id.** Read `ui_dir`, `design_file`, `evidence_dir`, `viewports`, `checks`, `hosts`, `language.docs`, `protected` and `agents.reviewer` as `SKILL.md` says, and `references/core-rules.md` once per session. Take the id from the command, or list the folders in `<ui_dir>` and ask which. Send `set --pack ui --stage review --title '<id>'` (`SKILL.md`, Session state) with the next tool call.
2. **Before the handoff.** Check the inputs; write nothing yet.
3. **Evidence for the reviewer.** Take the screenshots and run the checks.
4. **Hand over** to the reviewer (Who reviews) with the handoff block of `references/agent-contract.md`, and take both fingerprints before and after.
5. **Verdict.** Verify each blocking finding, write the verdict and `review.md`, record the state.
6. **Report.**

## Before the handoff

Refuse, in `language.conversation`, when any of these holds; the stage then writes nothing:

- `<design_file>` is missing, or `design-check doc <design_file> --require-approved` does not exit 0: send the user to `/nexus:ui direction <id>`, which records the approval. Never write the approval here.
- `<ui_dir>/<id>/brief.md` is missing: send the user to `direction`.

Ask which pages to review when the brief and `taste` do not say (a route or a URL on `dev_server.url` or a listed host, up to six), and which source files make them (default: the uncommitted changes of `git status --short` that are UI files; otherwise ask). Look at `<evidence_dir>/<id>/` with `/bin/ls`.

## Evidence for the reviewer

Take what a browser tool can, and run the code checks even when `build` ran them, because a file may have changed since. Record each command with its exit code.

- **Screenshots.** For each page and each width in `viewports`, open the page and take `<page>-<width>.png` (`references/browsers.md`; the dev server must run at `dev_server.url`, the same rule as in `build`). Read the address after each load and stop on a host that is not allowed.
- **Accessibility.** When `checks` has `a11y` and the tool is `agent-browser`, also run `agent-browser a11y --json` for each page into `a11y-<page>.json`. With another tool, which has no accessibility check, record `a11y: not_run (<tool> has no accessibility check)`; the reviewer then judges accessibility from the screenshots and the code only.
- **Console.** When `checks` has `console`, keep the console errors of each page in `console-<page>.txt` (`agent-browser errors`, or `browser_console_messages` with Playwright); Aside has no console check here, so say `console: not_run (aside)`.
- **No browser tool works:** run the code checks and the reviewer on the code, and record the screenshots and the accessibility check as `not_run` with the reason; the verdict can still be `fail`, and a `pass` says in its first line that no screen was looked at.
- `node "${CLAUDE_SKILL_DIR}/scripts/design-check.mts" lint <the source files> --design <design_file>`: exit 0 nothing blocks, 1 a `floor` finding or an unexcused `reflex` finding is left, 2 bad input.
- `node "${CLAUDE_SKILL_DIR}/scripts/design-check.mts" doc <design_file> --require-approved`: exit 0, 1 gaps, 2 bad input.
- `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" --lang <lang> <file>` on the brief (`language.docs`) and on the visible copy of the screens (written, as `build` does, into a file in a `mktemp -d` folder with the file-writing tool; the language of the copy). Exit 2, a missing `node` or script, or another language is `not_run` with the reason, never `passed`.

Put the results into the handoff block as `lint`, `doc_check`, `a11y` and `prose_check`, each with its command, exit code and output or path, or `not_run` with the reason, and list the screenshots under `screens` and the files under `code`. They are evidence for the reviewer to weigh, not a verdict. Add `language` = `language.conversation` to the block, so the reviewer writes its report in the user's language.

## Who reviews

The session that built the screens never reviews them. Read `references/agent-contract.md` and hand the review to `reviewer` in its order: the plugin agent `nexus:ui-reviewer`, the installed `ui-reviewer`, a general subagent given `references/agents/reviewer.md`, then a new session with no part in building the screens. Pass the model and effort from `agents.reviewer.<host>` in `.nexus/ui.yaml` when it sets them.

- **New session.** Write the handoff block as one block. Codex: run `codex exec -s read-only` with the body of `references/agents/reviewer.md` and that block as the prompt. Claude Code: ask the user to open a new session in this folder and paste the block after `/nexus:ui review`; that session reviews by `references/agents/reviewer.md` and ends with the reviewer's result, which the user pastes back here. Check its fingerprints as for any reviewer.
- **Never this session.** Not even as a last resort. When no reviewer can run, the verdict is `blocked`: say which were tried, and do not go on.
- The design file, the brief, the code and the screenshots stay on this machine: the block names paths and never pastes their text. The reviewer opens screenshots, which can show personal data, through the model service its host already uses, and nothing else is uploaded.

The reviewer changes nothing. Before you hand it over, compute the change fingerprint (the agent contract) and the evidence fingerprint; after it returns, compute both again. The evidence folder is ignored by git, so the change fingerprint cannot see it: hash it with

`find "<evidence_dir>/<id>" -type f -exec shasum -a 256 {} + | sort | shasum -a 256`

A different fingerprint means something changed during the review: show the user the changed files and let them decide what to keep, and never delete them yourself. Review again once the cause is fixed.

## Verdict

The parent writes the verdict from the checks and the reviewer's findings, after verifying that each blocking finding's evidence holds (read the line, open the screenshot, or rerun the command). A finding whose evidence does not hold is dropped and said so.

```
verdict: pass | fail | blocked
independence: agent | subagent | new session | none (blocked)
fingerprint: <change fingerprint>
evidence-fingerprint: <evidence fingerprint>
lint: exit <n>
doc: exit <n>
prose-check: exit <n> | not_run (<reason>)
a11y: <path> | not_run (<reason>)
findings:
- [blocking] <file or screenshot> — <problem> — fix: <the change> — evidence: <quoted line or command output>
- [non-blocking] ...
- [pre-existing] ...
```

- `fail` while a `floor` finding, or a `reflex` finding with no exception in `DESIGN.md`, is left in the lint result, or while any other blocking finding is open. The fixes go back to `build` (`/nexus:ui build <id>`); a finding that shows the direction itself is wrong goes back to `direction`. Never fix a finding in this stage.
- `blocked` when no independent reviewer could run: nothing goes back; review again once one can.
- `pass` when nothing blocks: non-blocking findings are listed for the user to take or leave. The ranked fixes of the non-blocking and pre-existing findings go to `/nexus:dev plan` when the user wants them done.
- The model's scores never block by themselves (`references/rubric.md`, The verdict).

Write `<ui_dir>/<id>/review.md` in the format of `references/formats.md` with the file-writing tool, in `language.docs`, with the screenshots' file names, the check results and the ranked fixes; run `prose-check` for `language.docs` on the lines written. The review file is the one thing this stage writes, besides the evidence files. Record the state with the next tool call, or alone when the stage has none left: `set --pack ui --stage review --checks pass` for `pass`, `--checks fail` for `fail`, and `--checks none` for `blocked`. After a `pass`, send `clear --pack ui`.

## Report

The conclusion first: the verdict and who reviewed (`independence`). Then, in `language.conversation`: the blocking findings with where each goes back to, the ranked fixes in a line each, the check log (each command with its exit code, or `not_run` with the reason), and the screenshots that could not be taken. Say that the reviewer wrote nothing and opened no browser. Never paste the result block as the reply.

Next: after `pass`, `/nexus:dev review` and `/nexus:dev finish` for the code review and the commit; after `fail`, `/nexus:ui build <id>` for the fixes; after `blocked`, `review` again.

## Never

- Review in the session that built the screens.
- Edit the code, `DESIGN.md`, the brief or the evidence, or write the approval line.
- Report a check as passed when its command did not run in this session or its exit code was not seen.
- Visit a host that is not allowed, or send the screenshots, the code or `DESIGN.md` to any service other than the reviewer the user's session runs.
- Commit.

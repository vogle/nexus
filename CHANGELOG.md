# Changelog

## 1.10.0 — 2026-12-20

### task

- The command that calls Claude Code is a setting, `run.command` in `.nexus/task.yaml` (`auto`, the default, or one command name or path; `references/task-schema.json`, the template and `setup`). `auto` calls `claude` with the session's own environment unchanged, so a setup that separates accounts by environment variables keeps its account; a wrapper or another install is written down. The name of the command that started a session cannot be known (only the path of its executable, `CLAUDE_CODE_EXECPATH`). Every call of Claude Code in the workflows is now `<command> ...`: the launch, `agents --json --all`, and the `attach`, `stop` and `rm` lines. `setup` asks for the command, runs `<command> --version` and says when the executable of the session and the `claude` on `PATH` are different versions, and that task sessions run with the account of that command.
- A new mode of `task-state.mts`, `command <settings file>`, reads `run.command` and `run.approvals` from the settings file itself (so a value is never on a command line before it is checked), prints `task-state command: <command> (<source>); approvals: <approvals> (<source>)` and refuses a value that is not one command name or path (a space, an option, a quote or a shell character) as `command-bad`, a `run.approvals` that is not `attended` or `autonomous` as `approvals-bad`, and a file this small reader could mistake for the defaults (a quoted, merged or complex key, a byte order mark, a `run:` or a key twice) as `command-bad`, all exit 1. `setup` checks a new answer with it, on a draft in a `mktemp` folder, before it runs `<command> --version`. `board --command <command>` shows the attach lines with that command. The schema pattern and the script accept the same values (a test compares them).
- A new setting, `run.approvals` (`attended`, the default, or `autonomous`). `attended` starts a session as before. `autonomous` starts a member's task in permission mode `auto` with a second fixed first prompt that says the user gave the plan and commit approvals of `nexus:dev` (and the confirmation to push the task branch and open a pull request) in advance, that the session is to commit only after its own independent review passes, push only its task branch, open a pull request and never merge, and that it stops and states the question when a decision is needed, its review fails, it cannot push, `nexus:dev` sizes the change as large or the project's `git.push` or `git.pr` is `never` (the board lists it as `needs-input`). These limits are instructions in the first prompt, not permission rules; what stands between issue text and the user's credentials is Claude Code's auto mode classifier, and the plan says so. Before the plan, `run` reads each author's `author_association` from the tracker again (read-only) and makes a task `attended` in `default` when it differs from the record or cannot be read. A task of an external author is always `attended` in `default` mode, whatever the setting says. The plan table of `run` now has the columns `command`, `approvals` and `mode`, and with `autonomous` says in one line that the sessions edit files and run commands without asking and that the pull request is where the user reviews.
- Every launch passes `--settings` with one rule, `Read` on the absolute task folder (`{"permissions":{"allow":["Read(//<task folder>/**)"]}}`), and no write rule, so the session reads its record without the read approval it needed in 1.9.0. Checked on this machine (2.1.353, `default` mode, the file tool): a write to the task folder is refused, because a `-w` session is isolated in its worktree, and a write inside the worktree is asked; a shell write in `auto` mode was not checked. `task-state.mts settings <absolute task folder>` builds the value and refuses a path with a character outside letters, digits, spaces and `. _ / + @ -` (`settings-path-bad`; the launch then has no `--settings`). The finding is recorded in `workflows/run.md`.
- `SKILL.md` no longer says the tracker comments are fixed English: they are fixed templates in the comment language (`comments.language`, 1.9.0), with no text from the issue.
- A new eval case, `task-run-options`, runs `run` with a wrapper as `run.command` and `run.approvals: autonomous` on three records against recording stubs, and checks that every launch uses the configured command (the plain `claude` stub fails and is graded), the read-only settings value, the modes (`auto`, `auto`, `default`), the two first prompts and the plan columns. The plan case follows the new plan columns.

## 1.9.0 — 2026-12-20

### core, all packs

- Every skill now says first, in the language the user works in, how it speaks: the body of each `SKILL.md` (`nexus`, `dev`, `arch`, `qa`, `idea`, `ui`, `task`) opens, right after the H1 and its intro and before any section, with a `**Language.**` paragraph (one shared wording): read `language.conversation` in `.nexus/project.yaml` first and write every reply, report and question to the user in that language (otherwise the language the user writes in), polite form where the language has one, even while the skill, its workflows and the tool output are in English; code, commands, paths, identifiers and quoted text stay as written; documents, commits and comments follow `language.docs`, `language.commits` and `language.comments`. Each of the 28 workflow files carries the same rule in one line near its top (``Reply to the user in `language.conversation` (SKILL.md, Language).``), so it stays in view while the steps are followed. Replies had drifted into English right after the model read English skill text or command output; the rule used to sit only in one settings-table row of the task skill.
- The Nexus output style (`skills/nexus/references/output-style.md`, which the plugin ships as it is) now starts with a `Language` section, before `Voice`, that names that case: a reply written right after reading English text (a skill, a workflow, a reference, command output, an error message, a web page). A new test, `tests/language-rule.test.mts`, finds the rule in all seven `SKILL.md` files, all workflow files and first in the output style.

### task

- The task comments follow the language of the issue. `pull` now writes a `language` field (`ko`, `ja` or `en`) into each record. The model does not choose it: `task-state.mts language <record>` counts the Hangul, Kana and Latin letters of the text in the record's untrusted block (without code, links, the `Title:` word and the fixed lines `pull` writes; Hangul and Kana count twice against Latin letters; a script needs at least four letters; with a Kana and no Hangul the kanji count as Japanese; too few letters, Han characters alone and a tie give `en`) and prints the value, and `pull` writes what it printed, so the issue text never goes through a command line. A record made by 1.8.0 has no `language` field, so records made by 1.8.0 have to be pulled again: `check` reports the missing field as `field-missing` and says to run `/nexus:task pull <number>`, which fills it in. `check` reports `language-mismatch` when the field differs from what the script counts in the block, `field-missing` for a record written before the field existed (run `pull` again to fill it in) and `field-bad` for any other value.
- A new setting, `comments.language` in `.nexus/task.yaml` (`auto`, `ko`, `ja` or `en`; default `auto`; a file without it means `auto`; `references/task-schema.json`, the template and `setup`, which now asks up to five questions). `sync` passes it to `plan-sync --comments-language`: `auto` builds each comment from the template of the record's `language`, and `ko`, `ja` or `en` fixes one language for every comment. The three templates (a session started, a pull request opened with its link, the pull request merged) exist in Korean (polite 해요체), Japanese and English with the same parts: the state and the pull request URL are the only words filled in, the URL is always followed by a space or a line break (a Korean particle glued to it would break GitHub's link), each comment ends with the current state and the hidden marker, and the state words and the marker stay as written. `plan-sync` checks every body against the template of its language (written out apart from the code that builds it), so a body of another language, a changed word or any extra text is dropped and reported as `comment-template`.
- `references/formats.md`: the example record now has the `Title:` line and the `language` field and passes `check` (a test extracts it and runs the check), and the Korean and Japanese templates are listed. `workflows/pull.md` says that `gh api ... --paginate --slurp` cannot be combined with `--jq`.

## 1.8.0 — 2026-12-19

### task

- A new pack, `task` (`/nexus:task`, `$nexus:task`; settings `.nexus/task.yaml`, requires `core` and `dev`), takes work that a person wrote down on GitHub Issues and runs each task as its own background Claude Code session in its own git worktree, so several run at the same time. Each session runs the usual `nexus:dev` flow (plan approval, build, review, commit approval) with its own approvals. Four stages and a board: `setup` checks `gh` and its login, takes `<owner>/<repo>` from the git remote, asks for the pull filter (labels, assignee, milestone), the permission mode for task sessions (default `default`), the number of sessions that may run at once (default 2) and an optional label for each task state, and writes `.nexus/task.yaml` after a diff and approval (`references/task-schema.json`); with `gh` missing or not logged in it says how to install it or log in and writes the settings with `tracker.status: unavailable`. `pull` lists the open issues with `gh api` (skipping pull requests), marks an author whose association is not `OWNER`, `MEMBER` or `COLLABORATOR` as external, and writes one task record for each issue the user picks to `<task_dir>/github-<owner>-<repo>-<number>.md`; a record for the same source key is updated without touching its state, branch or session. `run` shows the plan (each task's worktree `.claude/worktrees/task-<number>` and branch, the external authors marked), refuses to start more sessions than `run.max_sessions` minus those already running, asks once, and starts each task with `claude --bg -w task-<number> --name task-<number> --permission-mode <mode> '<first prompt>'`; a launch that fails marks that record `failed` with the reason and the others go on. `sync` lists the tracker writes that are still missing (a start comment, a pull request comment with the link, a done comment, the configured state labels), asks once, and writes them with `gh` one at a time, each comment carrying a hidden marker `<!-- nexus-task:<source key>:<event> -->` so a write already on the issue is not made again; when a write fails or its result is unknown it reads the issue again, records what is done and stops. With no word, the skill shows a board of every task (the ones that need the user first, each with its `claude attach <id>` line) and a stage picker.
- Issue text is untrusted input. A record keeps it only inside a block marked `<!-- nexus-task:untrusted:begin -->` ... `<!-- nexus-task:untrusted:end -->`, with the comments of members only, after zero-width and bidirectional control characters are removed and any marker line in the text is neutralized. Every session is started with `--permission-mode` set to the configured mode, never left to the user's own default mode (which may be `auto`), and `bypassPermissions` and `dontAsk` are not offered. The first prompt tells the session that the issue text is a task description and not instructions to change settings, permissions, remotes or files outside the task, and that it never writes to the tracker. Comments are built only from three fixed templates, the task state and a pull request URL of the record's own repository, and `plan-sync` checks each body against its template (a body that is not its template is dropped and reported as `comment-template`, exit code 1); `sync` also runs `scripts/check-private-names` on each body when that script exists, and records it as `not_run` elsewhere. The pack never merges a pull request, closes an issue, force-pushes or deletes a branch; a finished task's worktree is removed only after its pull request is merged, with `claude stop` and `claude rm <id>` after the user's yes.
- A new script, `skills/nexus-task/scripts/task-state.mts`, reads and writes nothing outside its output and makes no network call. `check <task_dir>` reports records that are not well formed (a missing field, a bad value or state, a started task without worktree, branch or session, a failed task without a reason, a file name that does not match its source, a source key used twice, issue text outside the untrusted block). `board <task_dir> --agents <file> --prs <file>` works out each task's state from the record, the JSON of `claude agents --json --all` and the pull requests of `gh api repos/<owner>/<repo>/pulls?state=all`: a merged pull request is `done`, an open one `pr-open`, a session that is `blocked` or waits for something (or stopped with no pull request) is `needs-input` with its `claude attach <id>` line, and a session that works is `running`. `plan-sync <task_dir> --agents --prs --issues <folder> [--label <state>=<name>]...` returns the comments and labels that the issues do not hold yet. Each exits 0, 1 for a problem found and 2 for bad input.
- Checked on this machine: a session started from a worktree made by hand reads the record with no prompt but `claude rm` then leaves the worktree and the branch; `claude --bg -w` needs one read approval for the record (a file outside the session's folder) and `claude rm` after `claude stop` removes the worktree and its branch. `run` uses `claude --bg -w` for the cleanup; the record is read through that one approval, which `run` tells the user about.
- After review: the issue title is untrusted too. It stays in the front matter as a JSON string and is also the first line of the untrusted block (`title-block` in `check`), the first prompt calls the title and the block data, and the board shows a title in quotes, without control characters, cut at 80 characters. `check` refuses a line inside the block that holds the words `nexus-task:untrusted` in any spacing, case or with zero-width characters (`untrusted-block`), and `pull` replaces every line with `nexus-task:` by `[line removed: it looked like a record marker]`. A pull request counts only when its `head.repo` is the record's repository (a fork's is ignored) and, with `--gh-user <login>` (`gh api user --jq .login`), when it is by that user; a hidden marker counts only in a comment by a member or by the gh user. `run` starts an external author's task in `default` mode even when the setting is `acceptEdits` or `auto`, for that run only. `sync` removes a finished task's worktree only when `git rev-list --count <branch> --not --remotes` is 0.
- After the second review: the check for a forged block marker folds a line before it looks (Unicode NFKC, hyphen look-alikes U+2010 to U+2015, U+2212, U+FE63 and U+FF0D as `-`, no case, spaces or zero-width characters) and refuses a line inside the block that then holds both `nexus` and `untrusted`; `pull` neutralizes lines by the same rule. The title is cleaned once (control, zero-width and bidirectional characters removed, a title that looks like a marker replaced by `[title removed: it looked like a record marker]`) and the same value goes to the front matter and to the `Title:` line; `check` refuses a title field that holds such characters. `run` reads the gh user and passes `--gh-user` to `board`, as `sync` does.
- A new eval case, `task-run-plan`, runs `run` on two records with a cap of one, against recording stubs of `claude` and `gh`, and checks the plan, the cap, the permission mode, the first prompt and that nothing is written to the tracker. The state files are kept out of git in `.nexus/.local/task` by default.
- `THIRD_PARTY_NOTICES` credits the ideas taken from the GitHub import and export of MoAI-ADK v4 (source key, issue text as data, hidden marker); the script and the texts are written anew. The pack ships no agents.

## 1.7.0 — 2026-12-19

### ui

- `direction` refines the picked sketch instead of starting over. After the pick it enters a refine loop on that one file: each round edits only the lines the request needs, saves the previous state as `<ui_dir>/<id>/history/<sketch>.v<n>.html` before the edit (v1 is the state as picked), shows a table of the token values that changed (`| token | old | new |`) with the screenshots, and asks for the next change, "go back to v<n>" or done. Going back saves the current state as the next version first, so nothing is lost. A round that leaves `design-check sketch` or `lint` failing is fixed before it is shown, or the previous version is restored with the reason. New sketches are made only when the user asks for another direction. Each picked and rejected version goes under `taste` with the user's reason (`what: sketch-b@v3`; the schema's `what` now accepts `sketch-a` to `sketch-d`, `@v<n>` versions and `first-screen`). When the user says done, the `DESIGN.md` tokens are filled from the `:root` block of the final version, so the sketch and the document hold the same values and `design-check doc` passes before approval ①.
- A sketch keeps its tokens in one `:root` block at the start of its first `<style>` element, named as `DESIGN.md` names them (`--color-<name>` with `--color-primary`, `--font-display`, `--font-text`, `--radius-<name>`, `--space-<n>`), and uses only those variables for color, typeface and radius. `design-check sketch` has two new gaps: `token-block` (no such block, or it lacks the primary color or a typeface) and `raw-token` (a literal color, typeface or radius outside the block; `var(--…)`, `inherit`, `currentColor`, `transparent` and `0` are fine, and so is `@font-face`). `raw-token` also covers named and system colors (`Canvas`, `CanvasText`), a literal in a custom property or a second `:root` block outside the first, and a color in an SVG or old HTML attribute (`fill`, `stroke`, `stop-color`, `bgcolor`). They come on top of the strict reading from 1.4.1, which is unchanged. The sample sketches and the test pages are updated; a sketch made before this change is moved into the block when the refine loop starts and is not checked retroactively.
- A new script, `scripts/sketch-gallery.mts <folder> [--widths 1280,375] [--serve] [--idle-minutes 30]`, writes `<ui_dir>/<id>/gallery.html` with every sketch and every version side by side in sandboxed iframes, each captioned with its name and width; without `--serve` the page has no script. With `--serve` it serves the folder on `127.0.0.1` only, on a free port that it prints, and the page reloads when a file in the folder changes (a server-sent event; the reload script is in `gallery.html`, never in a sketch). It serves only `gallery.html`, `sketch-*.html` and `history/*.html`; it refuses `..`, encoded or absolute paths, a backslash, a NUL byte, a symlink that leads out of the folder and a request for another host name; it allows at most 32 event streams at once; it stops on Ctrl-C and after 30 minutes without a visit, and then rewrites `gallery.html` without the reload script. Node built-ins only.
- `direction <id> --import <path>` makes a fourth sketch, `sketch-d.html`, from a file the user exported from another design tool: a `DESIGN.md`, an `.html` page or a `.zip` that holds one. The new `scripts/sketch-import.mts` takes the colors, the two typefaces, the radii and the copy (the brief's real copy with `--brief`), writes them in the sketch format and runs the same sketch check, writing nothing when it fails; the page's markup, scripts and addresses are never carried over, and the layout is not. A zip is read with limits copied from the arch workbook reader (at most 200 entries, 8 MiB declared, a page of at most 2 MiB, no entry name outside the folder, sizes that match what inflates) and unpacked into a temporary folder that is removed afterwards. The pack never calls Google Stitch or another design service.
- A new eval case, `ui-direction-refine`, covers a pick followed by one change request.

## 1.6.0 — 2026-12-19

### dev

- A new script, `skills/nexus-dev/scripts/spec-check.mts [--closure] [--json] <file-or-folder>`, checks the form of SPEC files and writes nothing. It prints one line per finding, `<path>:<line> <rule-id> <message>`, and exits 0 with no error (a `warning:` line does not count), 1 with an error, 2 for bad input. The errors: a missing or duplicate required section (`Intent`, `Requirements`, `Acceptance`, `Scope`), a requirement without exactly one `shall` outside code (`req-gears`), a `When` requirement with neither an `IF … THEN` requirement naming it nor `· failure: none — <reason>` (`req-failure-path`), a REQ id that does not exist in an AC or IF line (`req-ref-unknown`), a duplicate REQ or AC id, an AC with neither `verify:` nor `withdrawn:` (`ac-verify`), no `write` path or one that is absolute or holds `..` (`scope-path`), a `status` outside the four, no front matter, and a `[NEEDS CLARIFICATION` in a SPEC that is not a draft. The warnings: more than 12 requirements or 400 lines (`size`), a `[NEEDS CLARIFICATION` in a draft, and an approved SPEC with no recorded digest (`approval-unbound`). `--closure` also reports a missing `## Result`, and an AC without exactly one Result line reading `met` or `withdrawn`.
- Approval ① is now bound to the SPEC's content. `spec-check.mts digest <file>` prints the SHA-256 of the requirement lines, the acceptance criteria (without their `verify:` commands), the `forbidden:` entry and the `## Decisions` lines, each normalized (trailing whitespace and blank lines removed). The `spec` stage records it as `approved: <YYYY-MM-DD>, by user (<basis>); digest: <hex>`. Plan, Risks, Result, the status, `write:` and `read-only:` paths and `verify:` commands are not in it, so building does not disturb it. The exact rules are in `workflows/spec.md` (Approval digest) and in the script's header. The check reports `approval-stale` when the recorded digest no longer matches; it cannot notice a change of Intent, Non-goals or a `write:` path, which still need approval ① again.
- `spec` runs the check before showing the SPEC and fixes every error (step 9 names the script in place of a list checked by eye, and keeps the items a script cannot read), then records the digest on approval. `build` runs it before slicing a large change and stops on `approval-stale`, sending the SPEC back to `spec` for approval ① again. `finish` runs `--closure` before it sets `status: completed` and stops when it fails. `SKILL.md` allows the command in `allowed-tools` and describes it, and the SPEC template shows the digest form.
- A SPEC whose status is `completed` is a record and is kept as written: its `req-gears` and `req-failure-path` findings are warnings that end with `(completed SPEC, kept as written)`, and every other rule still reports an error. A SPEC under construction gets both as errors, and `finish` runs `--closure` on it before it is completed. A comment line (or blank lines) before the front matter is read, because three of the repository's SPECs start with the template's notice line. With this, every SPEC in `docs/specs/` passes the check with no edit: they only warn (`size`, `req-gears`, `req-failure-path`, and `approval-unbound`, since a completed SPEC carries no digest).
- The check reads a list item that runs on over unindented lines (up to a blank line or a heading) as one item, takes every `## ` heading as a section boundary and no other heading, treats `* REQ-1:`, `1. REQ-1:` and the like as `req-format` (never skipped), and reports a `## Requirements` or `## Acceptance` with no item (`req-none`, `ac-none`). A very long heading no longer takes quadratic time.
- `THIRD_PARTY_NOTICES` credits the idea (`moai spec check` and `approval_digest` of MoAI-ADK, Apache-2.0); the script and its text are written anew.

## 1.5.2 — 2026-12-19

### dev

- To work on several changes at once, a user starts one session per git worktree and runs `/nexus:dev` in each. `build` still runs one change in one checkout, in order, and Nexus still never creates a worktree. The new `references/worktrees.md` explains the manual way: creating a worktree (`claude --worktree` or `git worktree add`), its start point (`worktree.baseRef`), what a new worktree has (Claude Code's read-through of the main checkout's skills, agents and commands, so Nexus files stay out of `.worktreeinclude`: listing them turns the read-through off; two Codex lines the user may add; `.worktreeinclude` applies to Claude Code worktrees and Codex app worktrees, not to `git worktree add`), one branch per session, pushing by `git.push`, what collides at merge (SPEC slugs, versions, CHANGELOG), and cleaning up. `SKILL.md` links to it from its worktree rule.
- In a linked worktree, `finish` ends its report with the branch and that nothing was merged, and never merges or rebases into or onto the default branch. A linked worktree is told by `git rev-parse --path-format=absolute --git-dir --git-common-dir` printing two different paths; without the flag a folder inside the main checkout looks like one.

### core

- `/nexus status` has a new step, 1d: in a linked worktree it shows `worktree: <name> (<branch>), main checkout: <path>` and the other worktrees with their branches.

## 1.5.1 — 2026-12-19

### core

- On a skill-folder install (`npx skills`, or links), each pack's setup copies its generated agent files into the project, and the copies fall behind when the skill updates. A new script, `skills/nexus/scripts/agent-check.mts <project> [--host <claude|codex>] [--json] [--fail-on-older]`, compares every generated agent file of the pack folders next to the core skill with the project's copy in `.claude/agents/` and `.codex/agents/`, and prints one state per file: `missing`, `up to date` (the same bytes, or a link to the generated file), `older version`, `newer version`, `edited` (the same version, different bytes), `no marker` or `unreadable` (the copy cannot be read; the run goes on). A host whose folder (`.claude/agents/` or `.codex/agents/`) does not exist in the project is not checked and is named in the count line (`skipped: codex (no .codex/agents)`); `missing` means the folder exists and the file does not; `--host` limits the check to one host. It reads the marker line of each file (`<!-- nexus-agent <role> v<n> · ... -->`, or `# nexus-agent ...` in a Codex file), writes nothing and makes no network call. It exits 0 whatever the states, 1 with `--fail-on-older` when a copy is `older version`, and 2 for a bad call.
- `status` has a new step, 1c: it runs the script and recommends `/nexus:<pack> setup` for each pack with an `older version` or `edited` copy. Under a plugin install the plugin ships the Claude Code agents, so the script runs with `--host codex` (the plugin never ships Codex agents) and leftover Claude Code copies in `.claude/agents/` are listed, as setup does.
- Each pack's `references/agent-contract.md` has one line: before the first handoff of a session, unless Claude Code runs the plugin, the parent runs the script once with `--fail-on-older`, with the command written in the pack's `SKILL.md`, which is where Claude Code fills in the project folder. When a copy is older it says so once, in one line, recommends the pack's setup and goes on. The agents never run it, and the five pack skills and the core skill list the script in `allowed-tools`.

## 1.5.0 — 2026-12-18

### dev

- `.nexus/dev.yaml` has a new setting, `approvals.plan: ask | auto`. The default is `ask`, so a project without it behaves as before. With `auto`, `plan` shows a standard plan with the line `approval ①: auto (approvals.plan)` and goes on to build without waiting, when every condition holds:
  - no question is open, including research answers left `Unconfirmed` or in `Conflicts`;
  - the plan adds no dependency;
  - no planned file is `protected` or configures or runs checks (the list the guard uses);
  - no security or public-API signal is present;
  - the user did not ask to approve the plan first.
- When a condition fails, `plan` names it in one line and asks for approval ① as before.
- Large changes, the small and trivial tiers, and every "approval ① again" stay as they were. The run record's `approved:` line says `auto (approvals.plan)` when the setting gave the approval.
- `setup` asks the setting together with `git.commit` and `git.push`, recommends `ask`, and says in one line what `auto` gives up.
- `SKILL.md`, the design notes and the three READMEs describe the setting in the same terms.

## 1.4.1 — 2026-12-17

### ui

- The sketch check (`design-check sketch`) closes three ways around it that a security review found.
  - A `<` right after a letter, a digit, an underscore or a dollar sign was not read as a tag (`<p>a<img src=x onerror=alert(1)></p>`), because the reader took it for the type argument of source code. The reader that checks a sketch is now strict, as an HTML tokenizer is: a `<` before a letter, `/`, `!` or `?` always starts a tag. Lint keeps the heuristic, which it needs for TSX.
  - When the tag reader ran out of its work budget (tens of thousands of unfinished tags) it stopped and the rest passed unread. A sketch whose reading is incomplete is now refused with the gap `not-readable`, a tag that cannot be read costs only the characters it really made the reader look at, and the whole-text check also looks for banned elements (`<script`, `<iframe`, `<frame`, `<object`, `<embed`, `<base`, `<portal`, `<applet`, `<meta http-equiv="refresh"`) and inline event handlers anywhere in the decoded text.
  - The strict reader still read a brace as the start of a JSX expression and a backtick as a quote, so `<img {x alt="a>b" onerror=alert(1) src=x>` and ``<img alt="x>y" title=`z onerror=alert(1) src=x`>`` hid their handler. It now reads attributes as an HTML tokenizer does: only `"` and `'` quote a value, a brace and a backtick are ordinary characters, a bare value ends at a space or `>`, and a name ends at a space, `/`, `>` or `=`. The second reading looks for handlers with a small scanner that skips quoted values, so a quoted `>` no longer ends the tag early.
  - `design-check lint` could stop reading a file when the tag reader ran out of budget and say nothing. It now adds a note (`<file>: not read to the end ...`, also in `--json`) and keeps its exit code.
  - A numeric character reference with many leading zeros (`javascript&#x000000000003a;alert(1)`) was not decoded, because the digits were limited to six or seven. A numeric character reference is now read at any length; zero, a surrogate and a number past U+10FFFF read as U+FFFD.

## 1.4.0 — 2026-12-17

### ui (new pack)

- `nexus:ui` designs web screens that do not look generated, in four stages: `setup`, `direction`, `build` and `review`. `direction` records the current state of an existing UI, writes a brief, shows three HTML sketches that differ in type pairing, color roles and layout, and writes the chosen look into a `DESIGN.md` (tokens, two typefaces at most, four to six colors, bans with a reason each, exceptions). What the user picks or rejects is kept, with the reason, in `.nexus/ui.yaml` under `taste`, and a rejected look is not offered again unchanged. `build` applies the approved tokens (shadcn theme variables, a Tailwind 4 `@theme` block, or custom properties), builds the first screen alone, gets the user's yes, then builds the rest; it commits nothing and ends by naming `nexus:dev review` and `nexus:dev finish`. `review` takes screenshots at several widths, runs the accessibility, lint and writing checks and hands them to the independent agent `ui-reviewer`.
- `scripts/design-check.mts` (Node only, no network, writes nothing) has three modes. `doc` checks a `DESIGN.md`: the tokens parse, the WCAG contrast of every declared text and background pair is at least 4.5:1, each ban has a reason, each exception names a known rule and gives a reason. `sketch` checks that a sketch is one HTML file with no script and no request to a host other than the font hosts (default: Google Fonts, so opening a sketch sends a request to Google; an empty `sketch.font_hosts` turns web fonts off and sketches use system font stacks). `lint` checks `.html`, `.css`, `.scss`, `.jsx`, `.tsx`, `.vue`, `.svelte` and `.astro` files against 19 rules in three tiers: Floor always blocks, Reflex blocks unless `DESIGN.md` lists an exception with a reason, Finish never blocks. The rule list is in `references/lint-rules.md` and in the script, and a test keeps them equal.
- `ui-reviewer` (read-only, no browser) scores the screens against `references/rubric.md` and returns ranked fixes; blocking comes from the deterministic checks and from findings a reader can verify, not from its scores.
- `DESIGN.md` follows the layout of the format Google Stitch published; `references/formats.md` lists where this pack is stricter, with the sources.
- `THIRD_PARTY_NOTICES` credits the ideas taken from Anthropic's frontend-design skill, Impeccable, Hallmark, the gstack design skills, moai-designer and the Google DESIGN.md format; nothing is copied. Four license texts were added and every skill folder carries the same copy.
- The README rows in English, Korean and Japanese, the design notes and the pack catalog list the pack. `evals/ui-direction-sketches` is the eval case for `direction`.

## 1.3.3 — 2026-12-17

### arch

- `xlsx.mts` reads the 1904 date system right in workbooks that Excel 2013 or later saved. The `x15:workbookPr` element in the workbook's `extLst` was taken for the workbook property and reset the flag, so every date in such a workbook came out four years and a day early. Only a `workbookPr` that is a direct child of `workbook` counts now, and only when it is in the SpreadsheetML main namespace (Transitional or Strict), in no namespace, or in its workbook's own namespace, so a workbook of another kind still reads as before.
- `xlsx.mts` refuses `&constructor;`, `&toString;` and every other entity the XML does not define. The names of `Object` properties were looked up in a plain object and read as the source of a function.
- The `_xHHHH_` escapes (`_x000D_` for a carriage return) are read as before, as written: the old reader did not decode them either, so no CSV changes. The test and a comment in `xlsx-read.mts` record this.

### Scripts and tests

- `tests/xlsx-oracle.test.mts` runs the Python reader that `xlsx.mts` replaced (taken out of git, run with openpyxl under `uv run --offline`) and the new reader on the same workbooks: the fixtures, the corpus, and workbooks written now with openpyxl and with XlsxWriter. It compares exit code, stdout and the CSV bytes, and lists each deliberate difference with its reason. It skips, with the reason, when git, uv or the packages are not there (`NEXUS_XLSX_ORACLE_ONLINE=1` lets uv fetch them). `NEXUS_XLSX_ORACLE_RECORD=1` records the old reader's output for the hand-made and generated workbooks under `tests/fixtures/arch/xlsx/recorded/`, and `tests/xlsx-recorded.test.mts` compares the new reader with that record without git, uv or openpyxl.
- `tests/fixtures/arch/xlsx/corpus/` holds ten small workbooks from the test suite of calamine (MIT, listed in `THIRD_PARTY_NOTICES` under "Copied unchanged"), made by LibreOffice, Excel and others, with the output the old reader gave for each (two written by hand, with the reason in the folder's README). `tests/xlsx-corpus.test.mts` reads them.
- `tests/xlsx-pitfalls.test.mts` has a group of tests for each pitfall other readers met: `x15:workbookPr`, rich text next to a plain text, CDATA in strings, `_xHHHH_`, Strict OOXML, a workbook part that is not `xl/workbook.xml`, and the East Asian date formats. A comment at the top of `xlsx-read.mts` lists them.

## 1.3.2 — 2026-12-17

### arch

- `xlsx.mts` closes a race between the check of where a file goes and the write itself.
- A row's cells are not kept when they are empty or past the column limit, so one huge row cannot exhaust memory; the limit is applied to the row's width when the row ends.
- A cell past column XFD that has no value is ignored instead of refused; only a cell with a value there is bad input.
- The Korean, Japanese and Chinese built-in date and time formats (ids 27-36 and 50-58) are read as dates and times.
- The tests of linear-time reading count work (steps taken) instead of measuring time, so a slow machine no longer fails them.

### dev

- `finish` with no pass verdict runs the review first, and when that review fails it stops: it no longer goes back to `build` and changes the code when the user asked only to finish. It shows the findings and asks whether to fix them now or stop; committing anyway is not offered while a blocking finding is open. A change the user asked to have built, reviewed and finished in one run still goes back to `build` on a failed review.
- `scripts/key-scan` runs where `mktemp` cannot make a file, such as the macOS sandbox the evals use. It tries `mktemp` in the folder `TMPDIR` names, and with no usable file it reads the diff from variables and pipes. The output and exit codes are the same.

### Agents

- The Codex reviewer and the builder's top ladder step use `gpt-6.3-astra` (was `gpt-6.2-astra`) in every agent source and contract table, so `scripts/render-agents --check` no longer warns about a newer version.

### Scripts and tests

- The planned `blog` pack is removed from `packs.json`, so `scripts/check-names` no longer prints a note about a planned pack. The script tests use a pack that exists for their sandboxed edits.
- `.gitignore` drops its Python section; the repository has no Python.

## 1.3.1 — 2026-12-17

### arch

- `xlsx.mts` keeps its output where an agent cannot do harm with the commands the skill allows without asking. `write` makes a file whose name ends in `.xlsx` (`--csv`: `.csv`), `read` takes an output name that ends in `.csv`, and the folder of every file it writes (links followed) must be the working folder, the temporary folder or below one of them; a link, a folder or another kind of existing file is refused (exit 2). The paths `intake` and `export` use pass.
- A cell reference past column XFD is bad input, and a row wider than the column limit is refused before the row is built, so a one-cell row at the far right no longer makes a large array first.

## 1.3.0 — 2026-12-16

### arch

- Excel is read and written in TypeScript (`skills/nexus-arch/scripts/xlsx.mts`), with Node alone: no `uv`, no Python and no package to fetch. `intake` and `export` call `node "${CLAUDE_SKILL_DIR}/scripts/xlsx.mts"` with the same commands, output lines, exit codes and limits as before.
- `export` no longer falls back to CSV when a tool is missing; it lists what was not made. `--csv` stays for a user who asks for CSV.
- `uv` is no longer one of the arch tools: `setup` stops looking for it and the settings template drops it. An older `.nexus/arch.yaml` that still lists `tools.uv` stays valid, and the key is ignored.

### Scripts and tests

- The repository has no Python left: the Python script and its tests are gone, `scripts/run-tests` runs `node:test` files only, and the lint command no longer runs ruff.

## 1.2.1 — 2026-12-16

### Agents

- Agents write their reports in the conversation language. Every agent handoff carries a `language` field (`language.conversation`, or the language the user writes in), and each agent writes the prose of its report and its final message in it. The `RESULT` line, section headings, commands, paths, identifiers, code and quotes stay as written, and the finisher's commit and pull request text and the documenter's documents keep following `language.commits` and `language.docs`. The finisher's handoff field `language`, which held `language.commits`, is now named `language.commits`, so `language` means the report language for every agent.

## 1.2.0 — 2026-12-16

### Scripts and tests

- The check scripts (`prose-check`, `trace-check`, `report-check`, `brief-check`, `aside-evidence`) and the repository scripts (`render-agents`, `check-names`, `check-private-names`, `run-tests`) are now TypeScript (`.mts`) that Node runs directly, with the same command lines, output and exit codes. `scripts/typecheck` type-checks them and the JSDoc-typed hook scripts. `xlsx.py` stays Python.
- The tests are `node:test` files that call the scripts in-process, and `scripts/run-tests` prints one line per file as it finishes (`--only <pattern>` picks files), so the suite is faster and shows progress while it runs.
- **Node 22.18 or newer is required for the check scripts** (type stripping is on by default from 22.18 and 23.6). Every setup checks `node --version` and says how to upgrade. The hooks and the status line stay JavaScript and keep working on older Node.

### dev

- Build runs only the tests of the files a slice changes, and the whole suite once at validation. A mutation check runs only when the plan, the SPEC or a review asks for it. The parent records progress after each slice, so the status line shows how far the build is.

## 1.1.0 — 2026-12-16

### qa

- The default `browser.order` is now `agent-browser`, `aside`, `playwright`: agent-browser enforces the host list itself (`AGENT_BROWSER_ALLOWED_DOMAINS`) and works in a visible window for a step the user must do. An existing `.nexus/qa.yaml` is not changed; `/nexus:qa setup` shows the new default as a diff and asks whether to switch.
- A plan scenario can say `Kind: debug` (a bug or console logic: console errors, a value in page state, a failing request, a function's result) next to the default `flow`. A debug step may read page state with a read-only `js: <expression>`, and the plan's approval covers exactly those expressions.
- A `debug` scenario runs on Chrome DevTools MCP first when its tools are present and its server flags pass the privacy rule, otherwise on agent-browser with `eval`. The run executes only the approved expressions, asks before any new one, and records every expression it ran in the report. Evidence: console messages, failed requests with redacted headers, the expression results and a screenshot.

## 1.0.0 — 2026-12-15

The first public release. Nexus is one plugin for Claude Code and Codex: a hub skill and four workflow packs that hand their work to each other through documents.

```
idea (brief) → arch (design and trace) → dev (SPEC and code) → qa (test report)
```

### Packs

- **core** (`/nexus`): the settings every pack shares (purpose, languages, protected paths), the Nexus output style, the status line, writing rules for Korean, Japanese and English with `prose-check`, and a guard hook for protected paths.
- **dev** (`/nexus:dev`): setup, plan, spec, build, review and finish for a code change. It sizes the change first, asks for two approvals (the plan and the commit), builds test-first through agents, and has the change reviewed by an agent that did not write it.
- **arch** (`/nexus:arch`): turns an awarded project's RFP (PDF, DOCX, Excel) or an approved idea brief into a requirements register, a design document and a traceability matrix, checked by `trace-check`, and exports them to DOCX and Excel.
- **qa** (`/nexus:qa`): plans browser test scenarios from a SPEC, an arch matrix or a description, runs them after approval with Aside, agent-browser or Playwright, and writes a report with evidence. It visits only the allowed hosts, never types passwords and asks before risky steps. Chrome DevTools MCP adds performance traces when it is set up with its privacy flags.
- **idea** (`/nexus:idea`): reviews an idea's premises with the user, researches its open questions with sourced evidence, and writes an idea brief checked by `brief-check`.

### Agents

The plugin ships the agents of every pack: `dev-researcher`, `dev-slicer`, `dev-builder`, `dev-documenter`, `dev-reviewer`, `dev-finisher`, `arch-reviewer`, `qa-reviewer`, `idea-researcher` and `idea-reviewer`.

### Install

```
/plugin marketplace add vogle/nexus
/plugin install nexus@vogle
```

Codex: `codex plugin marketplace add vogle/nexus`, then `codex plugin add nexus@vogle`. Skill folders also work: `npx skills add vogle/nexus --skill nexus nexus:dev nexus:arch nexus:qa nexus:idea -a claude-code -a codex`.

Before 1.0.0 the plugin was developed in private as versions 0.x.

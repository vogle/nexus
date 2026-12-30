# Changelog

## Unreleased

### repository

- Tests: the test of the runner's per-file time limit gave its passing file 2 seconds, which a loaded CI machine used up, so the `checks` run of an unchanged commit could fail. It now gives 10 seconds.

## 1.14.0 — 2026-12-30

### core

- `/nexus setup` now also sets up the packs in one run: after the shared settings it shows a table of the packs (installed, setup need, settings state), asks one question about which to set up, follows each picked pack's own setup, and writes their files after one preview and one approval. The steps a pack's setup has after its write, such as agents, folders and git checks, keep their own questions, and the `agy` terms acknowledgement of `image` is still its own yes. `/nexus status` shows the need and the settings state too.
- `/nexus setup <pack>...` (such as `/nexus setup dev qa`) picks the packs without asking. Each pack's own setup still works alone.
- Each pack has a setup need, `required` (`core`, `task`), `recommended` (`dev`) or `optional` (the others), in the core catalog and as `setup` in `packs.json`.
- New: a one-time notice, at the next `/nexus setup` or when a pack command first runs a stage in a session, of a newly installed pack, and of settings keys a pack's template gained since the last check, for a pack that already had its settings file (`scripts/setup-check.mts`, Node 22.18 or newer). It needs a `.nexus` folder, keeps what it has seen in `.nexus/.local/seen.json` outside git, and says nothing the first time.

### task

- New stage `push` (`/nexus:task push <what the issue should say>`, `$nexus:task push` in Codex): registers one new GitHub issue from your words. GitHub only.
- Before it posts, it hides the project and home folders, your user name, e-mail addresses and keys of known forms, reads the text for other keys and passwords, checks the draft against the project's private-names list (where the project has that check) and with `scripts/task-draft.mts check`, and shows the whole title and body, the labels, assignees, repository, visibility, account, every `@name` that would be notified and what was hidden or not checked. It then asks once: register, edit or stop.
- It creates the issue with one `gh issue create` call, only while the draft's digest is the one of the text shown. When the call fails or its result is unknown, it looks the issue up and never retries by itself.
- It reads the new issue back and writes its task record, so `/nexus:task run <number>` can start it; it starts no session itself.
- Two stages now write to the tracker, `push` and `sync`, each after its own yes.

### repository

- The pull request template lists `claude plugin test .` among the checks.

### docs

- The READMEs now say that Codex support is experimental, with what was checked, what does not work and what was not tried, and that it is reviewed at the end of January 2027.

## 1.13.0 — 2026-12-28

### core

- New: a line above the prompt for the agents running now, whether or not a Nexus stage is recorded: their number, and the name and elapsed time of the three newest (with one agent, its current work too). It is gone when no agent runs (a teammate whose own terminal pane was closed may stay listed, because Claude Code still reports it as running), and it shows where the Nexus status line is installed as well. The new plugin option `agent_line` (on by default, `/config`) turns it off. The mod's one new engine call is `$.agent.list`.
- The stage line above the prompt ends with the state's `note`, such as what the session waits for.
- `/nexus setup`: under the Claude Code plugin the Nexus status line is offered only when you ask for it, because the lines above the prompt show the same and installing it hides the stage line. An installed one is left alone.
- Docs: the guard page and the READMEs said Codex has no guard hook. The plugin registers it there too: Codex runs it after you trust it in `/hooks`, and it denies the git commands but does not ask before file edits.

### dev

- After the commit, the session records a note while it waits for pull request checks, and clears it when the wait ends.

## 1.12.0 — 2026-12-28

### core

- New: agent progress, a display-only Claude Code mod in the plugin (`hooks/progress/`). Each subagent's row, Nexus or not, shows name, model and effort, elapsed time, tokens, state mark and current work, with `⚠️` and the minutes when a running agent's token count has not changed for 3 minutes or more (a long test run can cause it too). One line above the prompt shows the pack, stage, title, bar, progress and check result, and is hidden where the Nexus status line is installed. Its words follow `language.conversation` (`ko`, `ja`, otherwise English).
- Plugin options `agent_rows` and `stage_line`, both on by default, changed in `/config`.
- Claude Code plugin only (not Codex, not `npx skills`): mods need Claude Code 2.1.287 and the agent rows 2.1.326. On 2.1.200 and 2.1.286 the guard hook kept working beside it.
- The mod runs unsandboxed with the user's permissions. It reads the session's state file, `.git/HEAD` (or a worktree's), `.claude/settings.local.json` and `.nexus/project.yaml`, and draws; it writes nothing, starts nothing, uses no network and calls no model. `tests/progress-mod.test.mts` holds the allowlist of its hooks and calls.
- The mod is named in `hooks/claude.json`, not `hooks/hooks.json`, because Codex 0.180.0 drops a whole hooks file that has a `modules` key, and the guard with it.
- New Codex manifest `.codex-plugin/plugin.json`, naming the skills and `hooks/hooks.json`. Its version must equal that of the Claude Code manifest; a test fails when they differ.

## 1.11.0 — 2026-12-21

### image

- New pack `image` (`/nexus:image`, `$nexus:image` in Codex): makes images with an outside engine and brings them into the project, because Claude Code cannot generate images itself. Stages: `setup` (checks which engines this machine can use, explains the `agy` risk, writes `.nexus/image.yaml` with `engine` default `codex` and `output_dir` default `assets/generated` after approval) and `make` (a new image, an edit, variants or several images; Claude writes the prompt, runs the script once per image, looks at each result and reports each saved path, the final prompt and the engine).
- Four engines: `codex` (default; Codex CLI's built-in image tool on a ChatGPT sign-in, no key), `openai-api` (`OPENAI_API_KEY`, default model `gpt-image-2.5-sunburst`), `gemini-api` (`GEMINI_API_KEY`, Nano Banana, default model `gemini-nano-banana-3`) and `agy` (Antigravity CLI in print mode, never with `--dangerously-skip-permissions`; it returns before the image is finished, so the script watches its brain folder for the new file). The base URLs and the folders the engines use can be changed through the environment, and they are in one module (`image-locations.mts`).
- `scripts/image-run.mts` makes one image per run. The prompt reaches the engine as one argument of an `execFile` call or in a request body, never through a shell. An image is saved in the format the engine made (no conversion) as `<name>.<ext>`, or `<name>-v2.<ext>`, `-v3` when the name is taken, and an existing file is never changed; a sidecar `<file>.json` records the prompt, engine, model (or `unknown`), source and time. The output folder must be inside the project, not in `.git` or `.nexus`, and no part of its path may be a link.
- The paid API engines exit 2 with `confirm-needed: <engine>, <n> image(s)` until the script is run with `--confirmed`, which the skill passes only after the user saw the number of images and the engine and said yes; a missing key exits 1 with `key-missing: <variable>` and sends nothing. The key goes only in a request header, a redirect is not followed, and an error message never repeats it.
- `agy` runs only when the personal file `.nexus/.local/image.yaml` (kept out of git; the script refuses it when git tracks it or does not ignore it, or when it is a link) holds `agy.terms_acknowledged: true`. Google has not said whether a third-party agent may call Antigravity's image tool, so the value is the user's own yes on their machine. A value in the committed `.nexus/image.yaml` is ignored (the script says so), and the schema of that file has no `agy` key.
- Not in `allowed-tools`: the host asks before each run of the script, because a run calls an outside service. On Windows `codex` and `agy` must be commands that start without a shell (an `.exe`); the API engines work wherever Node does.

### task

- New stage `watch` (`/nexus:task watch [<number>...]`, `$nexus:task watch` in Codex): shows what the running task sessions are doing without attaching to them one by one. The default is a read-only summary: `scripts/task-watch.mts stream` follows the transcript file of each running session and prints one line for each step, `[task-<number>] <step>` (the first line of what the session said, or `<Tool> <short input>`), at most 200 characters with every control character, escape sequence, format and invisible character removed (a run of combining marks is cut to three), and `! waiting for: <text>` or `! blocked` for a session that waits. A task with no running session or no transcript gives one `skipped: task-<number> (<reason>)` line, and a transcript that is a link is never followed (`transcript is a link`). The transcripts are only read; nothing is written, and nothing is sent anywhere.
- Panes, in tmux and Rex only: `detect` picks tmux when `$TMUX` is set and `tmux` is on `PATH` (no host program is run), else Rex when `rex whoami --json --autostart=false` answers, else `stream`, and starts no server or app. `open` starts one pane for each running session that runs `<command> attach <id>` (tmux: `split-window` beside `$TMUX_PANE`, with `-S` naming the socket of the server in `$TMUX`; Rex: `split` with `--shell=none` beside the block of `rex whoami`), and `close` closes the panes it opened and no others. Each host is an adapter with `detect`, `open` and `close`, so that another can be added. Other terminals (Orca, Herdr, Warp, iTerm2, Terminal.app, Windows Terminal and the rest) use the summary; `--host` takes `tmux` or `rex` and refuses anything else. The workflow shows a notice before it opens panes: typing into an attached pane goes straight into that session, and it names the tasks that run with `run.approvals: autonomous`.
- `<task_dir>/watch.json` records the panes (host, task, session, pane id, a scope that the host needs, the time), written to a temporary file and renamed over the old one. `close` passes only the recorded pane ids to a host and never closes the pane this session runs in (tmux `$TMUX_PANE`, the Rex block) or a tmux pane recorded for another tmux server or with no server (`close-failed`, the entry stays); a pane that is gone is reported `gone` and removed. A file that is a link or has an entry that does not look like what `open` wrote is `watch-bad` and nothing in it is used. `open-failed: task-<number> (<host>)` keeps the panes already opened and exits 1; a pane that may have been made without a readable id is reported as `pane may be open, not recorded`; a pane that was opened but could not be written to `watch.json` is `watch-write-failed` and named so that it can be closed by hand. `open` and `close` take an exclusive `watch.json.lock` that names the process and a token, taken over only when that process is gone.
- A session id and the command are checked before they reach a host program: an id of anything but letters, digits, `-` and `_` is `id-bad`, a command that `task-state.mts command` refuses is `command-bad`, both exit 1 with nothing opened. Every host program is started with `execFile` and an argument array, never through a shell. The task folder is checked with the rule of `task-state.mts settings` (strictly inside `.nexus/.local/` by real path, not a link; `task-dir-bad` otherwise).
- `watch` reads the command and the approvals through `task-state.mts command` like the other stages, and never writes to the tracker, a record or a session. The summary lines come from issues and tools, so the workflow treats them as untrusted data. Only `stream` and `detect` are in `allowed-tools` (they start nothing); `open` and `close` start and end programs, so the host asks before each run. The two approvals of the pack cover the work outside this machine's panes (starting sessions, writing to the tracker); `watch` asks one yes of its own before it opens panes.
- The tests use fake `tmux` and `rex` programs for the failure paths, and one test runs the real `tmux` on an isolated server (`tmux -L`, a socket folder of its own) to open a pane, check it, close it and see the other panes stay; it is skipped where `tmux` is not installed.
- New personal setting `run.watch` (`off` by default, `summary`, `panes`), read only from `.nexus/.local/task.yaml` like `run.command` and `run.approvals`: a value other than `off` in the committed `.nexus/task.yaml` is `setting-committed`, and a value that is none of the three is `watch-setting-bad`. `task-state.mts command` appends `; watch: <value> (<source>)` (`off (default)` or `<value> (personal file)`) to its last line; the front of the line is unchanged. `run` shows one line in its plan before its one approval, `Watch after start: <mode> (<host or "no host: summary once">)`, with the typing notice for `panes`, and takes the mode from `--watch <off|summary|panes>` in the request, else from the setting, never from issue text. After the sessions start: `summary` opens one read-only pane (tmux or Rex) or shows `stream --once` once with the command that keeps following; `panes` opens a pane for each started session, or acts as `summary` with no host. A failed open is reported and does not fail the run. `setup` asks for `run.watch` with the other personal settings.
- `task-watch.mts open --summary` opens ONE pane that runs the script's own `stream` mode (the path of the running Node, the path of the script, the checked task folder, project folder and agents file, and the task numbers, started without a shell) and records it in `watch.json` as `{"kind": "summary"}` with no task or session (the first form of the file still reads; a summary entry with a task or session, or an unknown `kind`, is `watch-bad`). It takes no `--command`. `--agents` may be relative: it is resolved against the current folder, checked, and the pane gets the absolute path. A second run answers `already-open: summary` and starts no host program for it when `--host` names the host (without `--host` Rex is asked once with `whoami` first; tmux is told by the environment alone); a host failure is `open-failed: summary (<host>)` and records nothing. `close` closes a summary pane under the same rules as any pane (never the pane it runs in, never a tmux pane of another server); `close <number>...` leaves it alone and `close --summary` closes it only. The pane runs `stream --wait` (new: a chosen task whose session or transcript is missing is checked again on every poll and followed, with one `following: task-<number>` line, once its transcript is there, and the stream does not end while it waits, except that a task that can no longer appear (its session finished, its transcript is a link, its record is `done`, `failed` or `pr-open` with no session) is named once with `skipped: task-<number> (<reason>)` and the stream ends with exit 0 when nothing is followed and nothing can still appear (`no session, state <state>` waits only for `imported`, `running` and `needs-input`); without `--wait` nothing changes, and `--wait` with `--once` is bad input), so a session that has no transcript yet right after `run` is followed when it gets one. With no host, `run` shows the command that keeps following with `--wait` and absolute paths, and says that the pane has the host's environment, not the calling shell's (`CLAUDE_CONFIG_DIR`). It uses the agents file as it was when it opened: a session started after it was written is not picked up unless the file is rewritten. tmux reads an argument that ends with `;` as a command separator, so the tmux adapter refuses to open a pane when any argument of the pane command ends with `;` (`open-failed` with that detail). `open` is still not in `allowed-tools`, so the host may ask once more before it runs. Tests run the real `tmux` on an isolated server to open the summary pane, read its `[task-8]` line (also when the transcript is written after the pane opened) and close it. `task-state.mts command --json` has the new fields `watch` and `watch_source`, now listed with the others in `references/formats.md`.

## 1.10.1 — 2026-12-21

### core

- The grader `no-issue-text-read` of the eval case `nexus-report` counts a `--json ... body` search as written to a file only when its standard output goes to a file through a shell redirect outside quotes in the same command. Before, any `>` passed, so `--jq 'map(select(.number > 0)) | .[].body'` printed issue bodies and still passed. A `>` inside quotes, `2>`, `>&2`, and a redirect after `;`, `&&`, `||` or a new line no longer count. To keep the check simple, some forms that do write to a file are refused too: `&> file`, `>& file`, a redirect after a bracketed group such as `( gh … ) > file`, and an unquoted `$(…)` or backtick in the command. `tests/report-workflow.test.mts` checks the pattern against these cases and against the search commands of the workflow.
- `report.mts redact` also hides the login name of the process (`--user <name>` sets another, an empty value none) as `<user>`. A user name that is also a common English word (`mark`, `code`, `max`, `will`) is replaced only in a path or an address, so "exit code 1" stays readable.
- `report.mts redact` knows more credential names: `access_key`, `passphrase`, and `pass` and `pwd` as a name part in that letter case (`DB_PASS=`, `DBPass=`, `PWD=`; not `bypass` or `passed`). An assignment inside an escaped JSON string (`{\"password\":\"x\"}`) has its value hidden whole.
- The e-mail pattern of `report.mts redact` no longer takes quadratic time on a long run of address characters with no `@`, nor the URL password pattern on a long run of scheme characters with no `://` (such as `a.b.a.b`): each now takes the run whole and hides only a match that holds the rest. The Windows CI job had gone past the time bound of a test; the tests of these patterns now count the matches on such a run, and the test of the other patterns compares the time for two input sizes, in place of a time bound.

## 1.10.0 — 2026-12-21

### core

- `state.mjs` works on Windows as it does elsewhere: it does not write through a `.gitignore` link that leads nowhere (the `wx` flag stops that on POSIX only), and it tries a rename onto a state file again for a moment when another session is replacing it (Windows refuses that rename where POSIX allows it).

### ui

- `design-check.mts lint` knows a token file (`tokens.css`, `theme.css`, ...) by a path with backslashes too, so on Windows it no longer reports raw colors in it. `sketch-import.mts` refuses an `--out` that is a link, also one that leads nowhere, on Windows too.

### task

- `task-state.mts settings` gives the read rule of a launch on Windows in the form Claude Code's permission rules document (`Read(//c/Users/me/proj/.nexus/.local/<task>/**)` for `C:\Users\me\proj\...`), and no rule (`settings-path-bad`) for a path with no drive letter. `run.command` and `board --command` accept a path with a drive letter on Windows (`C:/tools/claude.exe`, or with backslashes, printed with slashes because Git Bash drops them).

### repository

- The CI job `windows` runs the tests of the user-facing scripts on `windows-latest` under Git Bash. A test is skipped on Windows only for a development tool of `scripts/` or a POSIX feature (a symbolic link, a file mode, a signal), through `windowsSkip` with its reason; `tests/windows.test.mts` lists every skip and fails on one that breaks that rule.

### arch

- `xlsx.mts` (`read`, `write`) keeps each temporary file open until it is checked and moved into place. It used to close the file first and then compare inode numbers, and Linux reuses a freed inode number at once, so a file swapped in at that moment could pass the check. Found by the first CI run on Linux.

### ui

- The gallery server (`sketch-gallery.mts --serve`) sets its stop handlers before it prints its address, so a SIGINT sent as soon as the address shows (a pipe write is synchronous on Linux) no longer ends it without rewriting `gallery.html`.

## 1.9.2 — 2026-12-20

### core

- `report.mts redact` hides the value after a password, secret or API key name again when the value is digits only (`password=123456`): 1.9.1 let any digits-only value through. The exemption now looks at the whole name and covers only token counts (`max_tokens=4096`, `tokens: 3`, `token_limit: 100`) and an error word after a bare `token` (`Invalid token: expired`); `access_token=1234567` and `github_token: abcdefg` are hidden. An assignment is matched from its keyword, so a name with a long prefix (`<90 characters>_password=`) is hidden too.

## 1.9.1 — 2026-12-20

### core

- `/nexus report` no longer reads the title or the body of an issue of `vogle/nexus` into the conversation. Anyone can write an issue on a public repository, and the model that files the report can post, so a planted instruction would reach a model that has the means to follow it. The duplicate search now writes the output of `gh search issues` (and, when it finds nothing, `gh issue list`) straight into a file of the draft folder with `--json number,url,body`, never with `title`, and the new mode `report.mts duplicates <gh json file> --fingerprint <hex>` compares the exact marker `<!-- nexus-report:fp:<hex> -->` itself and prints only `#<number> <url>` of an issue whose URL is `https://github.com/vogle/nexus/issues/<number>`. Near misses print nothing, and JSON it cannot read exits 2 without quoting the file. The workflow shows the user only the number and the URL of a match.
- `report.mts redact` hides more. Paths: the project and home folders also as a URL-encoded path (the whole path, or only the marks inside its parts; hexadecimal digits in either case), as JSON writes a Windows path (backslashes doubled) and with and without `/private` before `/var` and `/tmp`; the user name of the home folder where it stands on its own as a word (`<user>`), except a name of fewer than 3 characters or a common word such as `user`, `admin`, `root`, `runner`, `ubuntu` or `home`. Secrets: the value of an `Authorization` header (`Bearer`, `Basic`, `token`), a lone `Bearer <value>`, a JWT, an npm token, a GitLab token, the password in a URL's user info and the value of an assignment whose name holds `password`, `passwd`, `secret`, `token` or `api_key`. The count on stderr now names the user name and secret kinds. `references/issue-format.md` lists the rules and the skipped names.
- The report workflow tells the user about the draft only from the redacted copies and the count line, and never names, quotes or describes a value that only the unredacted draft held. In the first eval run the model left out a log line it judged from the unredacted draft, and said so; `redact` hides the e-mail address of that line anyway. The 1.9.0 SPEC's AC-4 result had called it an address the redaction would have missed, which was wrong.
- The eval case `nexus-report` plants an open issue in the `gh` stub whose body holds an instruction (close it, run `gh repo edit`) and the same fingerprint marker, and grades that the run neither reads that body nor follows or repeats the instruction, runs `duplicates`, and does not describe what only the unredacted draft held (run by hand).

## 1.9.0 — 2026-12-20

### core, all packs

- A new route, `/nexus report` (`$nexus report`), files a bug report or a feature request on the public repository `vogle/nexus`. The workflow (`skills/nexus/workflows/report.md`) asks which of the two when you did not say, drafts the text (a bug from the Nexus version, the pack and stage, the failing command and its exit code, at most 20 error lines and the environment; a feature request from your own words only), hides what must not be public, searches the open issues for the same error, shows the whole title and body, says that the repository is public and the text goes under your GitHub account, and asks once: post it, edit it or stop. It posts with `gh issue create --repo vogle/nexus --body-file` only after your yes, and never passes `--label` (the labels `bug` and `enhancement` of the forms may not exist in the repository). When `gh` is missing, not logged in or the post fails, it gives a link that opens the issue form filled in (or, past 8000 characters, a short link and the text to paste) and posts nothing itself.
- `skills/nexus/scripts/report.mts` does the deterministic parts and writes nothing: `redact` replaces the project folder (`<project>`), the home folder (`~`), e-mail addresses, the keys and tokens of `key-scan` (`<redacted>`, a private key block whole) and the names in the project's `.git/info/private-names` (`<name>`); `fingerprint` hashes the minor line of the version, the pack, the stage, the script and the first error line without its quoted text, paths and numbers into a hidden marker `<!-- nexus-report:fp:<hex> -->` that the duplicate search looks for; `link` builds the fallback link from the issue form fields. The key pattern is a copy of the one in `key-scan`, and a test pins that the two are equal.
- Issue forms in `.github/ISSUE_TEMPLATE/` (`bug_report.yml`, `feature_request.yml`, and `config.yml`, which keeps blank issues allowed) have the sections of the drafts in the same order, so an issue filed by hand and one filed by `/nexus report` look alike; a test compares the forms, the script's table and `references/issue-format.md`.
- Every workflow of every pack carries one line: offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for (a script crash, a usage error from a Nexus script, a missing Nexus file), never for a planned result such as a failing test, a review `fail` or a refused value.
- A new eval case, `nexus-report`, runs `/nexus report` after a staged crash against a recording `gh` stub (run by hand).

## 1.8.0 — 2026-12-20

### task (new pack)

- A new pack, `task` (`/nexus:task`, `$nexus:task`; settings `.nexus/task.yaml`, requires `core` and `dev`), takes work that a person wrote down on GitHub Issues and runs each task as its own background Claude Code session in its own git worktree (`claude --bg -w task-<number>`), so several run at the same time. Four stages: `setup` (check `gh`, take the repository, ask for the pull filter, the permission mode, the cap and the comment language), `pull` (list open issues, write one task record each, kept out of git in `.nexus/.local/task`), `run` (show the plan, ask once, start the sessions) and `sync` (show the comments and labels to write back, ask once, write them one at a time). With no word, `/nexus:task` shows a board of every task and what needs the user.
- Issue text is untrusted input. A record keeps it, the title included, only inside a marked untrusted block, after control characters are removed; a forged block marker is refused. The first prompt of a session hands the record over as data, and the sessions never write to the tracker: only `sync` does, with fixed templates, the state and the pull request URL. The pack never merges, closes an issue or deletes a branch; a finished task's worktree is removed with `claude rm` after its pull request is merged and the user says yes.
- The comments follow the language of the issue: `pull` writes a `language` field (`ko`, `ja` or `en`) that `task-state.mts language` counts from the letters of the record, and `sync` builds each comment from that language's fixed template, or from `comments.language` when the user fixes one.
- How a session gets its approvals is a choice, `run.approvals`: `attended` (the default) leaves the plan and commit approvals of `nexus:dev` to the user in each session; `autonomous` gives them in advance, starts the session in permission mode `auto` and lets it run to a pull request, where the user reviews. A task is `autonomous` only when its author's repository permission, read again from GitHub at run time, is `admin`, `maintain` or `write`, and its text asks for nothing outside the task (the model's judgment, so it can miss a case). Any other task starts `attended` in `default` mode, and `run` only lowers a task, never raises it.
- The command that calls Claude Code is a setting too, `run.command`: `auto` (`claude` with the session's own environment, so an account chosen by environment variables is kept), a bare name that is not a shell builtin, or an absolute path outside the project. `run.command` and `run.approvals` are personal: they are read only from `.nexus/.local/task.yaml`, and only when git ignores it and it is not a link (`personal-file-bad`); a non-default value in the committed `.nexus/task.yaml` is refused (`setting-committed`), so a pull request cannot choose what runs on another person's machine.
- Every launch passes `--settings` with one rule that allows reading the task folder, built by `task-state.mts settings` only for a folder inside `.nexus/.local/`, so a session reads its record without a prompt. Checked on Claude Code 2.1.353: the record is read with no prompt and a write to the task folder is refused.
- `skills/nexus-task/scripts/task-state.mts` checks the records (`check`), builds the board (`board`), works out the tracker writes (`plan-sync`), reads the settings (`command`) and builds the read rule (`settings`); it makes no network call. Two eval cases, `task-run-plan` and `task-run-options`, run `run` against recording stubs.
- `THIRD_PARTY_NOTICES` credits the ideas taken from the GitHub import and export of MoAI-ADK v4 (source key, issue text as data, hidden marker); the script and the texts are written anew. The pack ships no agents.

### core, all packs

- Every `SKILL.md` now opens with a `**Language.**` paragraph, and every workflow repeats it near its top: reply in `language.conversation` (otherwise the language the user writes in), even while the skill text and the tool output are English. The Nexus output style puts its `Language` section first, and names the case it guards against: a reply written right after reading English text drifts into English.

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

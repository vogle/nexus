# setup

Check that `gh` is installed and logged in, take the repository from the git remote, ask how issues are pulled and how the task sessions run (which command starts them, who gives their approvals, their permission mode and how many run at once), and save it in `.nexus/task.yaml`. Show the file before it is written and write it only after the user approves. The settings every Nexus pack shares (purpose, language, protected paths) stay in `.nexus/project.yaml`, which `/nexus setup` writes.

Reply to the user in `language.conversation` (SKILL.md, Language).

## When

- `/nexus:task setup` (Claude Code) or `$nexus:task setup` (Codex).
- Another stage found no `.nexus/task.yaml` and the user chose to set it up.
- Run it again after installing or logging in to `gh`, or when the filter, the command, the approvals mode, the permission mode or the number of sessions changes.

## Steps

1. **Read the current file.** If `.nexus/task.yaml` exists, load it. Its values are `saved` and are not asked again unless the user marks one wrong. A file that fails `references/task-schema.json` is shown with the errors; ask whether to fix it in this run.

2. **Detect.** Run these one at a time; each only reads.
   - `gh --version`. Not found: the tracker is unavailable (the section below).
   - `gh auth status`. Not logged in to github.com: the tracker is unavailable.
   - `git remote get-url origin`. Take `<owner>/<repo>` from a `github.com` address, `https://github.com/<owner>/<repo>.git` or `git@github.com:<owner>/<repo>.git`. No remote, or a remote on another host: ask for `<owner>/<repo>`.
   - `node --version`. Below 22.18, or when `node` is not found, tell the user once that the check script (`.mts`) needs Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. The hooks and the status line keep working on older Node. Then go on with setup.
   - Whether the `dev` pack is installed: its entry skill folder `nexus-dev` next to this skill's folder. Each task session starts with `/nexus:dev plan`, so when it is missing say so and where to get it (the Claude Code plugin `nexus`, or `npx skills add vogle/nexus --skill nexus nexus:dev`).
   Record for each where it was found (the command and today's date, `date +%F`).

3. **Ask what cannot be read.** At most seven questions, through the host's question tool when it has one, otherwise as numbered choices. Ask nothing about a value that is already `saved`.
   - **Pull filter.** Which open issues `pull` lists: labels (all of them must be on the issue), an assignee, a milestone. All optional; the default is no filter. Say that issues are untrusted input however they were filtered.
   - **Claude Code command** (`run.command`): `auto` (recommended) calls `claude` with this session's environment unchanged, so a setup that separates accounts by environment variables keeps its account; or one command name or path (a wrapper, another install), letters, digits and `. _ / + @ -` only, nothing with a space, an option, a quote or a shell character. Say that the name of the command that started this session cannot be known (only the path of its executable), so a wrapper is written down here, and that task sessions run with the account of that command.
   - **Approvals** (`run.approvals`): `attended` (recommended) starts each session as before, in the permission mode below, and the user gives the plan and commit approvals of `nexus:dev` in the session, after attaching to it. `autonomous` gives those approvals in advance: sessions start in permission mode `auto` and edit files and run commands without asking; they are told to commit only after their own independent review passes, to push only their task branch, to open a pull request and never to merge, so the pull request is where the user reviews; a session that needs a decision is told to stop and state the question. These limits (push only the task branch, no tracker write, no merge) are instructions in the first prompt, not permission rules: what stands between issue text and the user's credentials is Claude Code's auto mode classifier. Say that issue text is untrusted, that a task of an external author is always `attended` in `default` mode whatever this says, and that the permission mode below then applies to attended tasks only.
   - **Permission mode** for task sessions: `default` (recommended; the session asks before it edits or runs anything), `plan`, `acceptEdits` or `auto`. Say why `default` is the default: issue text is untrusted, and a session that starts without a mode of its own takes the user's own mode, which may be `auto`, where it can run without asking. Offer `auto` only when the user asks for it, and say that plainly. A mode that skips the approvals altogether is not offered (the Never list names them).
   - **The number of task sessions** that may run at once (default 2), from 1 to 8. Say that every session adds to the usage of the account.
   - **State labels** (optional): a GitHub label for each task state (`imported`, `running`, `needs-input`, `pr-open`, `done`, `failed`), such as `nexus:running`. Say that sync adds them to the issue, removes the others of the list, and that the labels must already exist in the repository: setup never creates one, because that is a write to the tracker.
   - **Comment language** (`comments.language`): the language of the comments sync writes on the issues. `auto` (recommended): each comment is in the language of its issue, which `pull` works out from the issue text and keeps in the record's `language` field (`ko`, `ja` or `en`; any other text is `en`). Or `ko`, `ja` or `en` for every comment. Say that the comments are fixed sentences in that language (a session started, a pull request opened with its link, the pull request merged), with no text from the issue, and that this is the language people who read the issue see, not the language of the conversation.

4. **Build the file.** Start from `references/task-template.yaml`, fill the confirmed values (`run.command`, `run.approvals` and `comments.language` too), and fill `decisions` with `source` (`detected` for the repository and `tracker.status`, `user` for an answer, `default` for a template value), `from` for detected values (`git remote get-url origin`), and `at` (today). Keep the template's comments.

5. **Check it** against `references/task-schema.json` before showing it: required keys present, enum values allowed, paths relative, no unknown keys, `tracker.repo` as `<owner>/<repo>`, `run.command` matching the schema's pattern. When a validator is available (`uvx check-jsonschema --schemafile references/task-schema.json <file>`, which reads YAML), run it; otherwise check by reading and say so. Then **check the command with the script, and only then try it**. The script is the gate: never run a value of `run.command` in a shell before `task-state.mts` has accepted it.
   - A value already in `.nexus/task.yaml` (saved, not asked again): `node "${CLAUDE_SKILL_DIR}/scripts/task-state.mts" command .nexus/task.yaml`.
   - A new answer: make a folder with `mktemp -d` outside the repository, write the draft settings there with the file-writing tool (the file of step 4), and run `node "${CLAUDE_SKILL_DIR}/scripts/task-state.mts" command <draft>`.
   - Exit 1 (`command-bad` or `approvals-bad`): do not run the value; say what the script printed and ask for another one (the answer may also be kept as it is and fixed later: it is saved either way and the report says so). Run the command only when it exits 0: take `<command>` from its last line (`task-state command: <command> (<source>); approvals: <approvals> (<source>)`; `auto` is `claude`) and run `<command> --version` to see that it starts and say the version. Also run `printenv CLAUDE_CODE_EXECPATH` and `command -v claude`: when the executable of this session (`CLAUDE_CODE_EXECPATH`) and the `claude` on `PATH` report different versions (`<path> --version` for each), tell the user which two versions they are, and that task sessions run with the account of that command, not necessarily the one of this session. A command that does not start is not a reason to stop: the answer is saved either way and the report says what failed.

6. **Preview and approve.** A new file: show it in full. An existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Say in one line what was found (`gh`, the login, the repository), then ask: write it (recommended), change an answer, or stop.

7. **Write** `.nexus/task.yaml` with the file-writing tool only after the user approves, read it back, run `node "${CLAUDE_SKILL_DIR}/scripts/task-state.mts" command .nexus/task.yaml` (exit 0 and the last line `task-state command: <command> (<source>)`; `command-bad` is reported, not written around), and report what the reads show.

8. **Task folder and git.** `task_dir` is inside the project. Check with `git check-ignore -q <task_dir>` whether git ignores it (exit 0 means yes). When it does not, say that `.nexus/.local/` is Nexus's folder for local files and belongs in the project's `.gitignore`, that the records hold issue text, and offer that line for the user to add; never edit `.gitignore` yourself.

9. **Report.** One table with `gh`, its login, the repository, the command and its version, the approvals mode, the permission mode, the cap and the filter. Then:
   - the file is meant to be committed; the task folder is not;
   - when the tracker is unavailable, the next section applies;
   - when the Node check found an old version, repeat the upgrade advice in one line;
   - the next stage is `pull`;
   - when `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there and never edit them yourself.

## When gh is missing or not logged in

Say so in the report, and write the settings anyway, with `tracker.status: unavailable` and the repository you could read, so the answers are not lost. `pull`, `run` and `sync` stop at once on that status and point back to `setup`, which finds a working `gh` once it is there. Show the commands for the user to run; setup never runs them:

| Missing | What to do |
| --- | --- |
| `gh` | `brew install gh`, or the installers at https://cli.github.com, then `gh --version` to see that it starts |
| the login | `gh auth login`, and in Claude Code run it after `!` so the prompt is yours: `! gh auth login` |

## Never

- Write any file other than `.nexus/task.yaml`.
- Edit `.nexus/project.yaml`, `CLAUDE.md`, `AGENTS.md`, `.gitignore` or any `settings*.json`.
- Run `gh auth login`, an install command, or any command that writes to GitHub.
- Create a label, an issue or a worktree.
- Install or upgrade Node.
- Merge a pull request, close an issue, force-push or delete a branch.
- Put a token, a password or an absolute home path into the file.
- Offer `bypassPermissions` or `dontAsk` as a permission mode.

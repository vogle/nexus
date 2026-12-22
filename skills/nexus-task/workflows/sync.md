# sync

Report each task's progress to the tracker: a start comment, a pull request comment with the link, a done comment, and the state labels the user configured. Work out what is still missing, show it, ask once, and write it one at a time. Every comment comes from a fixed template (`references/formats.md`, Comments written to the tracker) and carries a hidden marker, so a write already on the issue is not made again. Then offer to remove the worktrees of merged tasks.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:task sync` (Claude Code) or `$nexus:task sync` (Codex).
- The stage picker recommends it when `plan-sync` returns a write.
- Run it again after a stop: the markers make it safe.

## Steps

1. **Settings.** Read `.nexus/task.yaml`. `tracker.status: unavailable`: stop and point to `setup`. Take `state_labels` and `comments.language` (missing means `auto`), and the Claude Code `<command>` (SKILL.md, The Claude Code command: first `git check-ignore -q .nexus/.local/task.yaml`, exit 0 only, otherwise `--no-personal` and say why; then run `node "${CLAUDE_SKILL_DIR}/scripts/task-state.mts" command .nexus/task.yaml --personal .nexus/.local/task.yaml --project <project>`; exit 1 is `command-bad`, `approvals-bad`, `watch-setting-bad`, `setting-committed` or `personal-file-bad`: stop and name it). Send the session state command for `sync` (SKILL.md, Session state).

2. **Check the records.** Run `node "${CLAUDE_SKILL_DIR}/scripts/task-state.mts" check <task_dir>`. A problem stops the stage: name it. A record written before the `language` field existed has none (`field-missing`): say to refresh it with `/nexus:task pull <number>`, which fills it in.

3. **Read the tracker and the sessions.** Each of these only reads, and each writes its output straight to a file with the shell redirect, so no issue text passes through a command line:
   - `<command> agents --json --all > <task_dir>/.cache/agents.json`
   - `gh api user --jq .login`: the login of the gh user, kept for `--gh-user` below (not written to a file).
   - `gh api "repos/<owner>/<repo>/pulls?state=all&per_page=100" > <task_dir>/.cache/prs.json`
   - For each record that is not `imported` or `failed` (every record when `state_labels` names a label for those states): create `<task_dir>/.cache/issues` with `mkdir -p`, then `gh api repos/<owner>/<repo>/issues/<number> > <task_dir>/.cache/issues/<record name>.issue.json` and `gh api repos/<owner>/<repo>/issues/<number>/comments --paginate --slurp > <task_dir>/.cache/issues/<record name>.comments.json`, where `<record name>` is the record's file name without `.md`.

4. **Work out the writes.** Run `node "${CLAUDE_SKILL_DIR}/scripts/task-state.mts" plan-sync <task_dir> --agents <task_dir>/.cache/agents.json --prs <task_dir>/.cache/prs.json --issues <task_dir>/.cache/issues --gh-user <login> --json`, with one `--label <state>=<label>` for each entry of `state_labels`, and `--comments-language <comments.language>` (`auto` when the setting is missing). With `auto` each comment is built in the language of its record (the `language` field); `ko`, `ja` or `en` fixes one language for every comment. Its exit code is 0, or 1 when it found a problem (an issue it could not read, a pull request URL that is not one, a record that fails `check`): show the problems and go on only with the writes it returned. Exit 2 is bad input: stop and say what it printed. Nothing to write: say so, show the board, and stop.

5. **Check the comments.** `plan-sync` has already checked each comment body against its template (the state one of the six, the URL a pull request address of the record's own repository, its own marker, nothing else) and dropped any that is not, reporting it as `comment-template` (exit code 1): show that as a defect and do not write the dropped comment. For each comment write that remains, write its `body` to `<task_dir>/.cache/comment-<number>-<event>.md` with the file-writing tool, exactly as `plan-sync` returned it. Only when `scripts/check-private-names` exists (the project is a Nexus repository), also run `scripts/check-private-names --text <that file>` on each; a comment that fails is not written: report it and drop it. Where the script does not exist, record that check as `not_run` (not in a Nexus repository) and go on: the template check is the one that counts. The comments are fixed templates with the state and the pull request URL and no issue text.

6. **Show the writes.** One table, nothing written yet:

   | task | write | detail |
   | --- | --- | --- |

   one row for each write: the start comment, the pull request comment (with its link), the done comment, and each label (`+<label>`, `-<label>`). Show the text of one comment of each kind once (they are fixed), in the comment language it will be written in; when the comments come out in more than one language, show one of each language and say which tasks use it (Korean, Japanese or English). Say that a marker counts only in a comment by a member or by the gh user, and a marker in any other comment is ignored. Say that the comments and labels are public to everyone who can see the issue, and that the pack never closes an issue: the pull request's `Closes #<number>` does that when it is merged.

7. **Ask once.** One question through the host's question tool, or numbered choices: write these (recommended), pick some, or stop. This is the one approval of `sync`, and it covers exactly the rows shown.

8. **Write one at a time**, in the order shown, and check the exit code after each:
   - a comment: `gh issue comment <number> --repo <owner>/<repo> --body-file <task_dir>/.cache/comment-<number>-<event>.md`
   - a label: `gh issue edit <number> --repo <owner>/<repo> --add-label <label> --remove-label <label>` (one `--remove-label` for each label to remove, none when the list is empty)
   - After each write send the session state command (`--done`, `--total`, `--unit writes`) with the next `gh` command.
   - **A write fails, or its result is unknown** (a non-zero exit, a timeout, no answer, an interrupted command): stop without retrying it and do not go on to the next. First read the issue again (step 3 for that issue) and run plan-sync again to see whether the write is still in its list: when it is gone, the write landed (its marker or label is on the issue), and when it is still there, it did not. Then record what is done and report the writes done, the one that failed with the message `gh` printed, and the writes not made. The user may run `sync` again; it will not repeat what landed. Never retry blindly.

9. **Record the states.** For each task written about, update the `state:` line of its record to the state `plan-sync` reported (the board's state), with the file-writing tool and one edit of that line only. Run `task-state.mts check <task_dir>` again and send the session state command with `--checks pass` or `--checks fail`.

10. **Report.** The writes done, the writes not done and why, and the board. When a task is `done`, go on to the next section.

## Cleaning up

A task whose pull request is merged is `done` on the board. For each `done` task that still has a worktree, first make sure that nothing is lost: run `git rev-list --count <branch> --not --remotes` for its branch. Anything other than 0 means commits that are not pushed: leave it, tell the user which task and how many commits, and do not offer to remove it. Offer to remove the others, in one question that lists them: yes, remove these (the user's yes is the only approval), or leave them. Only then, for each: when its session is still running, `<command> stop <id>` first (a running session's worktree is locked and `<command> rm` refuses it), then `<command> rm <id>`, which removes the session, the worktree and its branch. Say what was removed. Never remove a worktree whose pull request is not merged, and never remove one without the user's yes.

## Never

- Write a comment or a label that `plan-sync` did not return, or one the user did not approve.
- Put text from an issue, a title, a branch name or a session's output into a comment.
- Retry a write whose result is unknown, or make a write again that its marker says is on the issue.
- Create a label: a label that does not exist in the repository makes that write fail, and the failure is reported.
- Merge a pull request, close an issue or force-push.
- Delete a branch, except the task branch that `<command> rm` removes after the merge (Cleaning up), when it has no commit that is not pushed.
- Remove a worktree before its pull request is merged, or without the user's yes.
- Write a file outside `<task_dir>`, except the `state:` line of a record.

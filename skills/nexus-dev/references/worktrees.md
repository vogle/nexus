# Running several builds at once

`build` runs one change in one checkout, one slice after another, and Nexus never creates a worktree (`SKILL.md`, Rules for every stage). To work on several changes at the same time, start one session per git worktree yourself; each session runs `/nexus:dev` as it always does. This file only helps with that manual way.

Facts about Claude Code worktrees come from its documentation (code.claude.com/docs/en/worktrees), and those about Codex from its documentation pages on Git worktrees (developers.openai.com/codex/environments/git-worktrees) and on how Codex builds skills (developers.openai.com/codex/build-skills), read on 2026-12-19.

## Create a worktree

- `claude --worktree <name>` starts a session in a new worktree, by default under `.claude/worktrees/<name>`, on a new branch. Or create it yourself: `git worktree add <path> -b <branch> [<start>]`, then start the session in `<path>`.
- **Start point.** Claude Code starts a worktree from origin's default branch, not from your current branch, on a new branch named `worktree-<name>`. A commit that is not pushed, and work on another branch, is not in it. With no remote, or when origin's HEAD cannot be fetched, from the local HEAD. To start from the local HEAD always, set `worktree.baseRef` to `head` in Claude Code's settings (the default is `fresh`). With `git worktree add` the start point is its last argument, HEAD when you leave it out.
- Uncommitted changes never follow to a new worktree, whichever start point you use. Commit what the new work builds on first.
- Git allows a branch in only one worktree at a time: give each session its own.

## Local files in a new worktree

A new worktree holds only the files git tracks. For Claude Code that is enough for Nexus:

- Claude Code reads the project's skills (2.1.277 or newer for skills), agents and commands from the main checkout into a worktree that has no `.claude/skills`, `.claude/agents` or `.claude/commands` folder of its own, whether the worktree was made with `--worktree` or `git worktree add`. So the Nexus skills and the agent copies that `setup` installed, even gitignored, are there in every worktree.
- **Do not list Nexus files in `.worktreeinclude`** (`.claude/agents/`, `.claude/skills/nexus*` and the like). A listed file makes the folder exist in the worktree, which turns that read-through off: your other skills or agents disappear from the worktree, and a link is not copied, so linked agents or skills disappear too.
- **Codex** does not read through: it looks for `.agents/skills` from its working folder up to the repository root, which in a worktree is that worktree. In a worktree Claude Code or the Codex app created, with `.codex/agents/` and `.agents/skills/nexus*` gitignored, add these two lines yourself to `.worktreeinclude` if you use Codex there; links are not copied, so install them again in the worktree.
- `.worktreeinclude` (gitignore syntax, at the repository root) applies to worktrees Claude Code creates and to worktrees the Codex app manages, and the Codex app does not overwrite a file that already exists and skips a link. It does not apply to a worktree made with `git worktree add` on the command line, nor to a remote one: copy or link what you need into those by hand.
- Nexus never lists `.env` or other secret files; copying one into every worktree is your decision.
- `.nexus/dev.yaml` and `.nexus/project.yaml` are meant to be committed; a worktree has them only once they are. `.nexus/.local/` (session state, run records) is local to each checkout and is never copied, which keeps each session's state apart.
- Installed dependencies (`node_modules` and the like) are ignored files too: install them in each worktree.

## Work in each worktree

1. Start the session in the worktree. `/nexus status` shows `worktree: <name> (<branch>), main checkout: <path>` and the other worktrees.
2. Run `/nexus:dev` as usual: plan, build, review, finish. Each session has its own approvals, run record and review.
3. `finish` commits on the worktree's own branch. Pushing follows `git.push` and `workflows/finish.md` step 7: `never` pushes nothing, `ask` asks, and `auto` pushes only when the commits going out are the ones this finish made, otherwise it stops and asks. Nexus never merges: the report says so and names the branch.

## Where changes collide

Two worktrees that never see each other's edits change the same places without knowing it:

- **SPEC ids.** The id is the date and a slug. Two sessions on the same day that pick the same slug write the same SPEC file; choose different slugs.
- **Version numbers and CHANGELOG.** Every branch that adds a release entry or bumps a version edits the same lines. Let one branch own the bump, or settle the order at merge.
- **Generated files and lock files** that several changes regenerate: regenerate them once after the merge.

Settle each of these at merge, not in the sessions.

## Merge

Nexus does not merge a worktree's branch. Open a pull request for each branch, or merge locally from the main checkout, one branch at a time, and run the checks after each merge: two changes that pass alone can fail together.

## Clean up

After a branch is merged (or you drop it):

- `git worktree remove <path>` deletes the folder; git refuses while it holds uncommitted changes.
- `git branch -d <branch>` deletes the branch and refuses an unmerged one. Never remove a worktree or a branch that holds unmerged commits you still want; push or merge them first (`references/risk-checklist.md`, Delete, move or overwrite).
- `git worktree prune` clears the records of worktree folders you deleted by hand.
- Reusing a name makes Claude Code overwrite the `worktree-<name>` branch without checking it for unmerged commits: merge or push the old branch, or pick a new name.

---
name: nexus:dev
description: "Nexus development workflow for code changes: setup, plan, spec, build, review and finish. Sizes the change first and runs only the stages it needs, with two user approvals (the plan, then the commit, which a setting can make automatic). Use when the user types /nexus:dev or $nexus:dev (in Claude Code /dev also works), or asks to set up, plan, specify, implement, review or wrap up a code change with this workflow."
argument-hint: "[setup|plan|spec|build|review|finish] <task>"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" *), Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" *), Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/agent-check.mts" *), Bash(sh "${CLAUDE_SKILL_DIR}/scripts/key-scan"), Bash(node "${CLAUDE_SKILL_DIR}/scripts/spec-check.mts" *), Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/setup-check.mts" news *)
---

# dev

One entry point for a code change, part of the Nexus kit. The first word after the command picks the stage; the rest is the task.

**Language.** Read `language.conversation` in `.nexus/project.yaml` first and write every reply, report and question to the user in that language (otherwise the language the user writes in), using the polite form where the language has one, even while this skill, its workflows and the tool output are in English. Code, commands, paths, identifiers and quoted text stay as written. Documents, commits and comments follow `language.docs`, `language.commits` and `language.comments`.

```
/nexus:dev plan add payment retries        (Claude Code)
$nexus:dev plan add payment retries        (Codex)
```

In Claude Code `/dev …` also works when no other command uses that name.

## Routes

| First word | Stage | Read |
| --- | --- | --- |
| `setup` | Detect the project and write `.nexus/dev.yaml` after approval | `workflows/setup.md` |
| `plan` | Size the change, research, write the plan, get approval ① | `workflows/plan.md` |
| `spec` | Write or update a SPEC for a large change, get approval ① | `workflows/spec.md` |
| `build` | Test first, implement, validate, sync docs and SPEC | `workflows/build.md` |
| `review` | Independent read-only review of the change | `workflows/review.md` |
| `finish` | Summary, commit after approval ② (or by `git.commit: auto`), close the SPEC, optional PR | `workflows/finish.md` |
| (nothing) | Show the stage picker below | — |
| (anything else) | Treat the whole text as the task and start at `plan`; it sizes the change and names the next stage | `workflows/plan.md` |

Read only the workflow file of the chosen stage, plus the references it names. Do not load the other workflow files.

A first word that is one letter away from a stage name (`biuld`, `reveiw`) is that stage: say which one you took.

### Stage picker

When the command has no text after it, read the state and offer the stages as one choice, the likely next stage first and marked recommended:

| State | Recommended |
| --- | --- |
| no `.nexus/dev.yaml` | `setup` |
| a run record in `.nexus/.local/runs/` whose last entry is not `build done` | `build`, resuming from it (`references/run-record.md`) |
| a SPEC in `specs_dir` with `status: approved` | `build` |
| uncommitted changes, no review verdict for them in this conversation | `review` |
| a `blocked` review verdict for the current changes | `review`, by a reviewer that can run (`workflows/review.md`) |
| a `pass` review verdict for the current changes | `finish` |
| otherwise | `plan` |

- Claude Code: use the question tool. It takes at most four options, so offer the recommended stage and the three most likely others; the user can type any stage in the free-text field.
- Codex, or no question tool: list all six stages as numbered choices, one line each with what it does, and wait for the answer.

After the pick, ask for the task in one line if the stage needs one (`plan`, `spec`) and the conversation does not already hold it.

## Project settings

Before any stage, read the two settings files that exist: `.nexus/project.yaml`, shared by every Nexus pack and written by `/nexus setup`, and `.nexus/dev.yaml`, this pack's own, written by `/nexus:dev setup` (format: `references/dev-schema.json`). The stages use them for:

| Setting | Used by |
| --- | --- |
| `language.conversation` | every reply to the user, and the `language` field of every agent handoff |
| `language.docs`, `plans_dir`, `specs_dir` | plan, spec |
| `approvals.plan` | plan |
| `commands.*`, `method`, `protected` | build |
| `review_blocks`, `review.other_host`, `protected` | review |
| `language.commits`, `commits.*`, `git.*`, `versioning`, `templates.*` | finish |
| `agents.<role>.<host>` (install state, model, effort) | every stage that hands work to an agent |

`language.*` and `protected` come from `.nexus/project.yaml`; everything else from `.nexus/dev.yaml`.

- `.nexus/dev.yaml` missing but `.nexus/project.yaml` holds dev keys (an older Nexus wrote one file): read those keys from there for this run, with `agents.planner` as `agents.slicer` and `agents.docs` as `agents.documenter`, and recommend `setup`, which moves them.
- `.nexus/dev.yaml` missing otherwise: say so once, offer `setup`, and continue with the defaults in `references/dev-template.yaml` (commands are then detected from the manifests for this run only).
- `.nexus/project.yaml` missing: reply in the user's language, write documents, commits and comments in English, and protect `.env`, `.env.*`, `**/*secret*`, `**/*.pem` and `**/*.key` until `/nexus setup` saves the user's choices.
- Never create either file outside setup.

Precedence: the user's request in this session > `CLAUDE.md` / `AGENTS.md` / `CONTRIBUTING.md` / `REVIEW.md` > the `.nexus` files > the defaults in this skill. When two disagree, follow the higher one and name the conflict.

## Size tiers

`plan` sizes every change first. Take the highest tier any signal reaches and state it in one line so the user can override it.

| Tier | Signals | Stages |
| --- | --- | --- |
| trivial | 1 file, a few lines, obvious change | build → finish |
| small | 1 file or 1 function, clear once the code is read | plan (short) → build → review → finish |
| standard | 2–5 files, or one real design choice | plan (approval ①, or `approvals.plan: auto`) → build → review → finish |
| large | many files, a new external dependency, a public API, or several open questions | plan → spec (approval ①) → build → review → finish |

- A change that touches security (authentication, authorization, user input, queries, file paths, external calls, cryptography, secrets) or a public API is at least **standard**.
- A change that deletes data, changes permissions, deploy settings or payment is **large**. So is a change to code that writes to the user's home folder or to app state outside the project, to the project's install or release scripts, or to the files that configure or run the project's own gates (CI workflows, git hooks, `REVIEW.md`, and `review_blocks` or `commands` in `.nexus/dev.yaml`).
- A change that touches a `protected` path is at least **standard**, and the path is named in the plan. In the Claude Code plugin, a guard hook asks before edits to `protected` paths and check settings, and denies git commands that skip checks or force a push (in Codex only the second part, once the user trusts the hook) (`guard.md` in the `nexus` skill folder).

## Agents

Some steps go to an agent; the stage keeps the order, the approvals and the verdict. Read `references/agent-contract.md` before the first handoff of a session.

| Role | Used in | Writes |
| --- | --- | --- |
| `researcher` | plan step 4, one question each (standard, large) | nothing |
| `slicer` | build step 0 (standard, large) | nothing |
| `builder` | build, one slice at a time (not trivial) | the slice's files |
| `documenter` | build step 5, before review (standard, large) | the named documents, the SPEC Result, comment lines |
| `reviewer` | review | nothing |
| `finisher` | finish (commit and PR drafts) | nothing |

A plugin install ships the agents as `nexus:dev-<role>`; otherwise `setup` installs them as `dev-<role>`. An agent that is not installed is replaced by a general subagent given its source file, or by this session; review never runs in this session and goes instead to the other host or a new session (`workflows/review.md`). The result says which ran. Agent files from an older Nexus (`nexus-<role>`) are never used: recommend `setup`, which replaces them. `setup` installs the agent files after approval. Trivial changes use no agent.

## Rules for every stage

- Read `references/core-rules.md` once per session before the first stage.
- Present the work as the Nexus output style says: `references/output-style.md` in the `nexus` skill folder (see the core skill, below): banner on each stage change, progress board for three or more steps, checks with their results. When the `nexus` skill is not installed, show the checks with their results and track multi-step work as a plain numbered list. Inside a stage these rules apply even when another output style is active; outside the workflow, the active output style decides.
- Two approvals only: ① the plan (or SPEC) before any code is written, ② the commit. Everything between them runs without stopping, unless a blocker or an open question appears. With `approvals.plan: auto`, a standard plan goes on to build without approval ① when the conditions in `workflows/plan.md` step 6 hold. With `git.commit: auto`, finish commits without approval ② when its conditions hold (`workflows/finish.md` step 6).
- Never open a pull request, merge, deploy or force-push without a separate explicit confirmation. Never push without one unless `git.push` is `auto`.
- Never report a check as passed unless its command ran in this session and its exit code was seen. Record each check as `passed`, `failed`, `not_run` (with the reason) or `blocked`.
- The session that wrote the change does not review it. See `workflows/review.md`.
- Never edit `CLAUDE.md`, `AGENTS.md`, tool settings or MCP config as a side effect of a stage.
- Work in the checkout the session was started in. Never create a git worktree; when the session already runs in one, stay inside it. To run several builds at once, start one session per worktree yourself: `references/worktrees.md`.

## The core skill

This skill's own folder is `${CLAUDE_SKILL_DIR}` (in Codex, the folder that holds this file). Workflows run its scripts from there, such as `scripts/key-scan`.

The `nexus` skill (the core pack) sits next to this one: its folder is `${CLAUDE_SKILL_DIR}/../nexus/`, both for a Claude Code plugin install and for `npx skills`. In Codex, which fills in nothing, it is the `nexus` folder next to this skill's folder. The workflows say "the `nexus` skill folder" for this path. It counts as installed when `workflows/status.md` exists there; a `nexus` folder without that file is the dev workflow of an older Nexus.

The writing check in that folder runs as `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" --lang <lang> <file>`. In Claude Code write the command with exactly this path, not a shortened or resolved one: `allowed-tools` allows this prefix as written, so the check runs without a prompt each time.

The SPEC check (`workflows/spec.md`, `workflows/build.md`, `workflows/finish.md`) runs as `node "${CLAUDE_SKILL_DIR}/scripts/spec-check.mts" [--closure] <spec file or folder>`, and the approval digest as `node "${CLAUDE_SKILL_DIR}/scripts/spec-check.mts" digest <spec file>`. In Claude Code write the command with exactly this path, as for the writing check. It reads the SPEC and writes nothing. Exit 0: no error (a `warning:` line is advice); exit 1: each error on a line `<path>:<line> <rule-id> <message>`; exit 2: bad input. Its rules and the digest are listed in the script's header.

The agent check (`references/agent-contract.md`) runs as `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/agent-check.mts" "${CLAUDE_PROJECT_DIR}" --host claude --fail-on-older`. Claude Code fills in `${CLAUDE_PROJECT_DIR}` here, in `SKILL.md`, and nowhere else, and a shell can inherit another value for it, so the contract and the workflows point to this command instead of writing the variable themselves. In Codex, write the project folder in place of `${CLAUDE_PROJECT_DIR}` and `--host codex` in place of `--host claude`.

This skill runs from the Claude Code plugin `nexus` when `${CLAUDE_PLUGIN_ROOT}` here is a path; the plugin then ships the Claude Code agents itself (`nexus:dev-<role>`), and `setup` installs only the Codex agent files. In Claude Code, left as written means this skill was installed from skill folders (`npx skills`, or links); Codex never fills it in, so there it says nothing about how Nexus is installed.

## Session state

Record what this session is doing, so the line above the prompt, the Nexus status line and `/nexus status` can show it (`references/state.md` in the `nexus` skill folder). Every command starts with this prefix, written as shown:

```
node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" <command> --project "${CLAUDE_PROJECT_DIR}" --session "${CLAUDE_SESSION_ID}" --data "${CLAUDE_PLUGIN_DATA}"
```

| When | `<command>` and options after the prefix | Send it with |
| --- | --- | --- |
| a stage other than `setup` starts | `set --pack dev --stage <stage> --title '<task in a few words>'` | the stage's first other tool call |
| build: a slice passed its checks | `set --pack dev --stage build --done <slices done> --total <slices> --unit slices --checks pass` | the next slice's handoff, or the step 4 validation |
| build: a check failed | `set --pack dev --stage build --checks fail` | the fix's first tool call |
| review: the verdict is in | `set --pack dev --stage review --checks pass` for `pass`, `--checks fail` for `fail`, `--checks none` for `blocked` | the next tool call, or alone when the stage has none left |
| finish committed, or the user dropped the change | `clear --pack dev` | the call after `git commit` (such as `git log -1`), or alone |
| finish: a wait for pull request checks starts | `set --pack dev --stage finish --title '<task in a few words>' --note '<what it waits for, in the conversation language>'` | the call that starts the wait |
| finish: that wait ended | `clear --pack dev` | the next tool call, or alone |

- **No extra round trip:** send each command as a parallel tool call in the same message as the call named above, never in a message of its own when another call is due. Do not wait for it or read its output.
- Put the title and the note in single quotes and write a `'` inside them as `'\''`, so the shell changes nothing in them. Keep secrets out of them; they show on the screen.
- These commands never block or delay a stage. Skip them in Codex (the paths above stay unfilled there), when that script does not exist (the `nexus` skill is missing, or installed in another place than this skill, such as globally while this skill is in the project), or when `node` is missing; do not mention a failure unless the user asks.

**Setup notice.** With the first tool call of a stage, once per session, also run `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/setup-check.mts" news "${CLAUDE_PROJECT_DIR}"` as a parallel call in the same message, and show what it prints as one short notice in the user's language. Never stop or delay the stage for it: when it prints nothing, fails or is missing, go on and say nothing about it. Skip it in Codex and when `node` is missing.

## Handoff between stages

No hidden state: each stage leaves its output in the conversation or in a file the next stage reads. The session state above is only for display; no stage reads it to decide anything.

| Stage | Leaves |
| --- | --- |
| setup | `.nexus/dev.yaml` |
| plan | The tier, and the plan as an ordered slice list (in the conversation; in `plans_dir` when the user wants it kept) |
| spec | `<specs_dir>/SPEC-YYYYMMDD-<slug>.md` with `status: approved` |
| build | The change, the check log, and for a SPEC its `## Result`; until finish, a run record in `.nexus/.local/runs/` (local, never committed) |
| review | Findings ranked `blocking` / `non-blocking` / `pre-existing`, and a verdict |
| finish | The commit, and for a SPEC `status: completed` |


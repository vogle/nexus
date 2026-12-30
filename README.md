# Nexus

English · [한국어](README.ko.md) · [日本語](README.ja.md)

A hub skill and workflow packs for Claude Code, with experimental Codex support. Each pack turns one kind of work into a short series of stages with explicit approvals, and hands the narrow parts to focused agents.

Nexus is built and checked in Claude Code. Codex support is experimental: the skills load there, several parts do not work, and features added since 1.0.0 were not tried in Codex. See [Codex support (experimental)](#codex-support-experimental).

## Packs

| Pack | Command | What it does |
| --- | --- | --- |
| `core` | `/nexus` | Settings every pack shares (purpose, languages, protected paths), the installed packs, and what to run next |
| `dev` | `/nexus:dev` | Code changes: setup, plan, spec, build, review and finish |
| `arch` | `/nexus:arch` | RFP to a requirements register, a design document and a traceability matrix, exported to DOCX and Excel |
| `qa` | `/nexus:qa` | Browser tests of a built web app: a plan from a SPEC or a trace matrix, a run in a real browser with screenshots as evidence, and a reviewed report |
| `idea` | `/nexus:idea` | Idea review and research before you build: premises you confirm, a red team, then sourced evidence for each open question, ending in an idea brief that `arch` can take as its input |
| `ui` | `/nexus:ui` | Screen design that does not look generated: three different HTML sketches, the one you pick refined in small steps with a version history, a `DESIGN.md` you approve, a first screen built with its tokens, and a review with screenshots, a deterministic lint and an independent reviewer |
| `task` | `/nexus:task` | GitHub issues as parallel worktree sessions: pull issues as task records or register a new one from your words with `push` (you see the whole text first), start each one you pick as its own background Claude Code session in its own git worktree (each runs the usual `dev` flow, with its own approvals or, if you choose `autonomous`, with the plan and commit approvals given in advance), see a board of what needs you, watch what the running sessions do (a read-only summary in your terminal, or a pane for each one in tmux or Rex), and write the state and the pull request link back to the issue |
| `image` | `/nexus:image` | Images from an outside engine, brought into the project: Codex's built-in image tool (default, no key), the OpenAI Images API, the Gemini API or the Antigravity CLI (`agy`, which runs only after you acknowledge its terms risk in a personal file kept out of git). It writes each image under `assets/generated` without ever replacing a file (`-v2`, `-v3`), saves a sidecar JSON with the prompt, engine, model and time, looks at each result, and asks for your yes to the number of images and the engine before a paid API engine runs |

In Codex, write `$nexus`, `$nexus:dev`, `$nexus:arch`, `$nexus:qa`, `$nexus:idea`, `$nexus:ui`, `$nexus:task` and `$nexus:image` instead of `/nexus`, `/nexus:dev`, `/nexus:arch`, `/nexus:qa`, `/nexus:idea`, `/nexus:ui`, `/nexus:task` and `/nexus:image`.

## Install

Use one method per tool. Two methods in the same tool load every skill twice; `/nexus status` warns when that happens. Claude Code may also read `.agents/skills/`, so do not pair the Claude Code plugin with skill folders for Codex: with both tools, use the two plugins (or skill folders for both).

| Tool | Commands |
| --- | --- |
| Claude Code (plugin) | `/plugin marketplace add vogle/nexus`, then `/plugin install nexus@vogle`. From a shell: `claude plugin install nexus@vogle --scope project` |
| Codex (plugin) | `codex plugin marketplace add vogle/nexus`, then `codex plugin add nexus@vogle` |
| Either (skill folders) | `npx skills add vogle/nexus --skill nexus nexus:dev nexus:arch nexus:qa nexus:idea nexus:ui nexus:task -a claude-code -a codex` |

- To add the `image` pack with skill folders, name `nexus:image` after `--skill`, for example `npx skills add vogle/nexus --skill nexus nexus:image -a claude-code -a codex`. The two plugins include it.
- The Claude Code plugin applies the Nexus output style (`nexus:Nexus`) to every reply while it is enabled, in place of the style you selected. Restart Claude Code after installing or updating it. To keep your own style in one project, turn the plugin off there for yourself: `claude plugin disable nexus@vogle --scope local` (`--scope project` turns it off for everyone in the repository).
- The Claude Code plugin ships the agents of every pack (the dev agents, `arch-reviewer`, `qa-reviewer`, `idea-researcher`, `idea-reviewer` and `ui-reviewer`). With skill folders, each pack's setup (`/nexus:dev setup`, `/nexus:arch setup`, `/nexus:qa setup`, `/nexus:idea setup`, `/nexus:ui setup`) copies them into the project after you approve; Codex reads them from `.codex/agents/` only in a trusted project. Setup is meant to do the same under the Codex plugin, but that path has not been tried yet.
- Codex lists plugin skills with the plugin name added again (`nexus:nexus:dev`); type `$nexus:dev` to run it.
- `codex plugin add` installs for every project. To turn it off in one trusted project, add this to that project's `.codex/config.toml`:

  ```toml
  [plugins."nexus@vogle"]
  enabled = false
  ```

## Codex support (experimental)

Checked:

- On 2026-12-11, with Codex CLI 0.175, Codex recognized the `nexus` and `dev` skills. On 2026-12-12, `$nexus:dev` ran the `dev` skill.
- In the same check, the `dev-researcher` agent file in `.codex/agents/` ran as a subagent. Codex reads that folder only in a trusted project.
- On 2026-12-28, the plugin installed in Codex CLI 0.180.0 without a warning (eight skills and the guard hook). Nothing was run there.

Does not work in Codex:

- No question before a file edit. The guard hook is meant only to refuse git commands, after you trust it in `/hooks`.
- No agent progress lines, status line or output style.
- `allowed-tools` is ignored, so it does not pre-approve the packs' scripts.
- Read-only agents are not enforced.
- The plugin cannot ship agents, so each pack's setup is written to copy them into the project.
- `/nexus:task run` and `watch` start and read Claude Code sessions only. They cannot start a Codex session.

Not tried:

- Setup under the Codex plugin.
- Whether the model and effort in the agent files apply.
- A whole `dev` change, from plan to finish.
- Running the other packs, and the features added since 1.0.0, such as `task` `push`.

New features are built and tested for Claude Code only. Codex support is reviewed at the end of January 2027: with no sign that anyone uses it, it is removed in a later major version. If you use Nexus in Codex, please open an issue.

Using the Codex CLI from inside Claude Code (the image pack's `codex` engine, and review by the other tool) is a different thing and stays.

## Quick start

```
/nexus setup                         # shared settings, then the packs you pick: .nexus/*.yaml
/nexus:dev plan add payment retries  # start a change
/nexus:arch intake                   # read an RFP into a requirements register
/nexus:qa plan checkout-smoke        # plan a browser test of a built web app
/nexus:idea review <idea>            # judge an idea; you confirm its premises first
/nexus:idea research <id>            # find sources for the open questions of a brief
/nexus:ui direction <id>             # brief, three sketches, refine the pick, a DESIGN.md you approve
/nexus:task pull 12 15               # GitHub issues as task records
/nexus:task push <what>              # register a new GitHub issue; you see the whole text and say yes first
/nexus:task run                      # one background session per task, in its own worktree
                                     # with run.approvals: attended (the default) you approve each session's plan and commit (claude attach <id>); with autonomous, set in .nexus/.local/task.yaml, sessions run to a pull request you review
/nexus:task watch [12 15]            # what the running sessions are doing: summary lines (default, read-only), or a pane for each in tmux or Rex; /nexus:task watch close closes them
/nexus:image make <what>             # make an image with Codex (default); a paid API engine asks first
/nexus report                        # file a bug report or a feature request on vogle/nexus; you confirm the text first
```

One `/nexus setup` covers the shared settings and the packs: it shows whether each installed pack needs setup, asks which ones to set up, and writes their files after one preview and one approval; later steps, such as copying agents, still ask their own questions. `task` requires setup, `dev` is recommended, and the other packs work without it. `/nexus setup dev qa` names the packs, and each pack's own setup (such as `/nexus:dev setup`) still works alone. Once, at the next `/nexus setup` or the first stage of a pack command, Nexus tells you of a newly installed pack, and of settings keys a pack's template gained since the last check, for a pack that already had its settings file.

Run `/nexus:dev` with nothing after it to pick the next stage.

## The dev workflow

`plan` sizes every change first and runs only the stages that size needs:

| Size | Signals | Stages |
| --- | --- | --- |
| trivial | 1 file, a few lines | build → finish |
| small | 1 file or 1 function | plan (short) → build → review → finish |
| standard | 2–5 files, or one real design choice | plan → build → review → finish |
| large | many files, a new dependency, a public API, or several open questions | plan → spec → build → review → finish |

A change that touches security or a public API is at least standard. One that deletes data or changes permissions, deploy settings or payment is large.

Standard and large changes stop for approval twice: the plan (or SPEC) before any code is written, and the commit. A small change shows its plan and goes on unless you object; a trivial one goes straight to build. Every commit waits for your approval and pushing asks separately, unless you set `git.commit` or `git.push` to `auto` in `.nexus/dev.yaml`; pull requests always ask. With `approvals.plan: auto` in the same file, a standard plan goes on to build without waiting when nothing in it needs your call (an open question, a new dependency, a protected or check-settings file, a security or public-API change); a large change still stops for the SPEC.

Agents do the narrow parts; the session running `/nexus:dev` keeps the order, the approvals and the verdict:

| Agent | Does | Writes |
| --- | --- | --- |
| `researcher` | Answers one factual question from the code or official docs, with sources | nothing |
| `slicer` | Splits the approved plan or SPEC into slices: one behavior, its test and its code | nothing |
| `builder` | Builds one slice test-first and runs its check | the slice's files |
| `documenter` | Brings the docs and the SPEC result in line with the change | the named documents |
| `reviewer` | Reviews a change it did not write and ranks the findings | nothing |
| `finisher` | Drafts the commit message and pull request text | nothing |

## Settings

| File | Written by | Holds |
| --- | --- | --- |
| `.nexus/project.yaml` | `/nexus setup` | purpose, languages, protected paths |
| `.nexus/dev.yaml` | `/nexus:dev setup` or `/nexus setup` | test and lint commands, git and commit rules, agent models |

Commit both files. Setup shows a new file in full, and an existing one as a diff, before it writes.

## Good to know

| What | What it does | Details |
| --- | --- | --- |
| A guard hook | Plugin only. Before Claude edits a protected path or a check config (`.nexus/*.yaml`, CI, git hooks, lint and test settings), Claude Code asks you. Git commands that skip hooks (`--no-verify`) or force-push are refused; run them yourself with `! <command>` or in a terminal. In Codex, only the git part is meant to work, after you trust the hook in `/hooks`. | [guard.md](skills/nexus/references/guard.md) |
| Agent progress | Claude Code plugin only, 2.1.287 or later (each subagent's row 2.1.326). Each subagent's row shows name, model, effort, time, tokens, state and current work, with `⚠️` after 3 minutes without a token change (a long test run can cause it). Above the prompt, one line shows the Nexus stage and what it waits for (not where the Nexus status line is installed), and one the agents running now, with or without a stage; with neither there is no line. The running agents line may be missing on an older Claude Code; it was tested on 2.1.358. `[-]` or `ctrl+x ctrl+a` folds both, `ctrl+x ctrl+a` shows them again. Turn `agent_rows`, `stage_line` or `agent_line` off in `/config`. It runs unsandboxed with your permissions; it only reads files and the agent list, and draws. | [register.tsx](hooks/progress/register.tsx) |
| `.nexus/.local/` | Session state and build run records, so an interrupted build can resume. It ignores itself in git; never commit it. | [run-record.md](skills/nexus-dev/references/run-record.md) |
| Review on the other host | Off by default. When you set `review.other_host` to `true` in `.nexus/dev.yaml`, a review that cannot use a subagent runs on the other tool's CLI (`codex` or `claude` on the PATH), and the files it reads, protected ones included, go to that tool's service. | [review.md](skills/nexus-dev/workflows/review.md) |
| Writing rules | `skills/nexus/references/writing/` holds writing rules for Korean, Japanese and English. Agents that write documents and commit messages run `prose-check` and fix its `hard` findings. | [writing/](skills/nexus/references/writing/) |
| Node 22.18+ | The check scripts (`prose-check`, `trace-check`, `report-check`, `brief-check`, `design-check`, `aside-evidence`, `agent-check`, `setup-check`) are TypeScript files (`.mts`) that Node runs directly, which needs Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6). Setup checks `node --version` and says how to upgrade. The hooks and the status line are JavaScript and keep working on older Node. | [nodejs.org](https://nodejs.org/api/typescript.html) |
| RFP files | `arch` reads RFP files on your machine. Their text goes only to the model service your session already uses, and nothing else is uploaded. Excel files are read and written with Node alone (22.18 or newer), and CSV is available on request. | [export.md](skills/nexus-arch/workflows/export.md) |
| Browser tools | `qa` runs a plan in the first of agent-browser, Aside and Playwright that is installed and works (agent-browser first: it enforces the host list itself and works in a visible window for a step you must do). A scenario marked `Kind: debug` checks a bug or console logic: it runs on Chrome DevTools MCP when that is set up, otherwise on agent-browser, and may read page state only with the read-only `js:` expressions the approved plan lists. Each is optional; `/nexus:qa setup` says how to install a missing one, shows how old each is and, after asking, upgrades an older one. The `perf` check uses the Chrome DevTools MCP server for a performance trace and a Lighthouse audit (which covers accessibility, SEO and best practices, not performance); it is read only, never runs a scenario and is not part of the order. Screenshots and logs go to `.nexus/.local/qa`, outside git, because a signed-in browser can show personal data. | [browsers.md](skills/nexus-qa/references/browsers.md) |
| Design checks | `ui` blocks only on deterministic checks: `design-check lint` has Floor rules that always block (gradient text, filler text, text below 4.5:1 contrast), Reflex rules that block unless `DESIGN.md` lists an exception with a reason (the framework's default indigo, three equal cards, glass panels and others, in `references/lint-rules.md`) and Finish rules that never block. Sketches are HTML files, no image is generated and nothing is sent to a design service. Screenshots go to `.nexus/.local/ui`, outside git. | [lint-rules.md](skills/nexus-ui/references/lint-rules.md) |
| Task sessions | `task` starts each task with `--permission-mode` set to the mode in `.nexus/task.yaml` (default `default`; issue text is untrusted input, so a session never starts in your own mode, which may be `auto`), through the command in `run.command` (default `auto`: `claude` with your environment unchanged, so an account set by environment variables is kept; or a bare command name or an absolute path outside the project, such as a wrapper), at most `run.max_sessions` at once (default 2), and each session reads its record as data. `run.command` and `run.approvals` are personal settings kept in `.nexus/.local/task.yaml`, out of git, because a committed file that a pull request can change must not choose what runs on your machine (a non-default value in `.nexus/task.yaml` is refused). `run.approvals` is `attended` (default: you give each session's approvals) or `autonomous` (sessions get the plan and commit approvals in advance, run in permission mode `auto` without asking, and end in a pull request that you review), and only a task whose author has write permission on the repository (read from GitHub at `run`) and whose text asks for nothing outside the task (the model's judgment, so it can miss a case) is autonomous; any other task, an external author's included, is attended, in `default`, and nothing raises a task above what the settings give. A launch only allows reading the task folder (strictly inside `.nexus/.local/`), never writing. Two stages write to GitHub, each after you approve: `push` creates one new issue with the title, body, labels and assignees you were shown (keys of known forms are hidden first, and so are the project and home folders and e-mail addresses unless you ask to keep them; it can miss other keys and passwords and cannot recognize company or customer names, so read the text), and `sync` writes fixed comments with a hidden marker and the state labels you configured. It never merges, closes an issue, force-pushes or deletes a branch. Records go to `.nexus/.local/task`, outside git, because a private repository's issues are private. `watch` only reads the sessions' transcripts and prints a short line for each step in your terminal (nothing is written, and nothing is sent anywhere); when you choose panes in tmux or Rex instead (other terminals such as Orca, Herdr, Warp, iTerm2, Terminal.app and Windows Terminal use the summary), each pane is attached to its session, so what you type there goes straight into that session, which for an `autonomous` task is not held back by a prompt, and `watch close` closes only the panes it opened. `run.watch` (personal, default `off`; `summary` or `panes`; `--watch <value>` for one run) makes `run` show the sessions after it starts them: `summary` opens one read-only pane in tmux or Rex, or shows the state once and the command that keeps following, `panes` opens a pane for each session as above, and a value other than `off` in the committed `.nexus/task.yaml` is refused. | [run.md](skills/nexus-task/workflows/run.md) |
| Image engines | `image` sends the prompt, and only the prompt, to the engine you choose: Codex and OpenAI (`codex`, `openai-api`) or Google (`gemini-api`, `agy`). `openai-api` and `gemini-api` cost money per image and read `OPENAI_API_KEY` or `GEMINI_API_KEY` from your environment; the script refuses to send anything until Claude has shown you the number of images and the engine and you said yes, and it never prints or stores a key. `agy` is off unless `agy.terms_acknowledged: true` is in `.nexus/.local/image.yaml`, which stays out of git, because Google has not said whether a third-party agent may call Antigravity's image tool and an account can be suspended; a value in the committed `.nexus/image.yaml` is ignored. Codex and `agy` start your own hooks and settings when they run. Each image gets a sidecar JSON that stores the prompt, so keep secrets out of prompts. A file that exists is never replaced. | [make.md](skills/nexus-image/workflows/make.md) |
| Reporting a problem | `/nexus report` files a bug report or a feature request on the public repository `vogle/nexus`. It drafts the text, hides your home and project folders, e-mail addresses, keys and the names in `.git/info/private-names`, looks for an open issue about the same error (and offers a comment on it instead of a new issue), shows you the whole text and posts it with `gh`, under your GitHub account, only after you confirm. Without `gh` it gives a link that opens the issue form filled in. Other workflows offer it only for a failure Nexus did not plan for (a script crash, a missing Nexus file), never for a failing test. The hiding cannot know a company name or a piece of code in an error line, so read the preview. | [report.md](skills/nexus/workflows/report.md) |
| Research tools | `idea research` searches with your host's own web search first, then Firecrawl if you turned it on in setup (it spends your Firecrawl credits), then Aside only when you say yes for that run. By default (`search.generalize`) queries use the category's general terms and leave out the idea's and your product's name, and you see them before the first search. | [research.md](skills/nexus-idea/workflows/research.md) |
| aislop | `/nexus:dev setup` offers it only when aislop is already installed, with usage stats and the history file turned off. | [setup.md](skills/nexus-dev/workflows/setup.md) |

## Contributing

Agent sources live in `skills/*/references/agents/*.md`. After changing one, run `scripts/render-agents` to regenerate its outputs. Before a commit:

```bash
scripts/render-agents --check          # generated agent files are current
scripts/check-names                    # skill naming rule and packs.json
scripts/run-tests                      # tests for the scripts, in parallel, one line per file; --only <pattern> picks files
scripts/typecheck                      # type check of every .mts and the hook scripts (needs npx)
claude plugin validate .               # plugin and marketplace manifests
claude plugin test .                   # tests of the agent progress mod
```

[`evals/`](evals/README.md) holds cases that check the reviewer and the dev skill with `claude plugin eval`. `AGENTS.md` has the full rules.

## License

Copyright 2026 vogle. Licensed under the [Apache License 2.0](LICENSE).

Parts of the packs are adapted from other projects. [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) lists each source, its license and what changed; the full license texts are in [`licenses/`](licenses/).

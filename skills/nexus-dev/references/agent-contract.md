<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# Agent contract

Read this before a stage hands work to an agent. The workflow stays in the stage file: the order, the approvals and the verdict belong to the parent session (the one running `/nexus:dev`). An agent does one piece of work and returns a result the parent checks.

## Agents

| Role | Stage | Does | Writes | Source |
| --- | --- | --- | --- | --- |
| `researcher` | plan, step 4 | Answers one factual question from the code or official docs, with quotes and sources | nothing | `references/agents/researcher.md` |
| `slicer` | build, step 0 (after approval ①) | Splits the approved plan or SPEC into slices, each with its write set and check | nothing | `references/agents/slicer.md` |
| `builder` | build | Makes one slice test-first and runs its checks | only `scope.write` | `references/agents/builder.md` |
| `documenter` | build, step 5 (before review) | Brings the named documents, the SPEC Result and comment lines in line with the change | only `scope.write`, and comment lines in `comments` | `references/agents/documenter.md` |
| `reviewer` | review | Reviews the change it did not write and returns findings | nothing | `references/agents/reviewer.md` |
| `finisher` | finish | Drafts the commit message and PR text from the templates | nothing | `references/agents/finisher.md` |

Trivial changes use no agent: the handoff costs more than the work.

## Who does the step

Use the first that works, and say in one line which one ran:

1. **The plugin agent** `nexus:dev-<role>` (Claude Code, when Nexus is installed as the plugin `nexus`; the plugin ships it from its `agents/` folder).
2. **The project agent** `dev-<role>` (Claude Code: `.claude/agents/dev-<role>.md`; Codex: `.codex/agents/dev-<role>.toml`, installed by `/nexus:dev setup`).
3. **A general subagent** the host offers, given the body of `references/agents/<role>.md` (everything after its frontmatter) followed by the handoff block.
4. **Review only:** when `review.other_host` is `true` in `.nexus/dev.yaml`, the other host's CLI, run read-only by the parent (Claude Code: `codex exec -s read-only`; Codex: `claude -p --restricted` with only the file-reading tools); otherwise, or when that cannot run, a new session with no part in the change: in Codex the parent runs `codex exec -s read-only` with the same prompt; in Claude Code the user opens one (`workflows/review.md`, Who reviews).
5. **This session**, following the same source file, and the result says `ran in: this session`. Never for review: when 1–4 cannot run, the review is `blocked` (`workflows/review.md`).

Plugin agents always match the plugin's version. When a project agent file's marker line (`<!-- nexus-agent <role> v<n> · ... -->` after the frontmatter in Claude Code, `# nexus-agent <role> v<n> · ...` on the first line in Codex) names an older version than the `version` in the source's frontmatter, say once that `/nexus:dev setup` can update it, and continue.

Unless this is Claude Code with the plugin (it ships the agents itself), the parent runs the agent check once, before the first handoff of a session: the command in `SKILL.md` that ends in `--fail-on-older`, which has the project folder filled in. On exit 1, say in one line which packs have a copy older than the skill's (the table names them) and recommend `/nexus:<pack> setup` for each; then go on. A missing script or `node` skips the check. The agent never runs it.

## Model

Every role has a default model and effort per host, in the `claude` and `codex` lines of its source frontmatter (`references/agents/<role>.md`); the builder's ladder rungs are in its `ladder` line. The tables below are generated from those lines by `scripts/render-agents`; change the frontmatter, not the tables. The installed agent files carry the same values, so an installed agent runs on them with nothing passed.

<!-- render-agents:models begin -->
| Role | Claude Code | Codex | Why |
| --- | --- | --- | --- |
| researcher | sonnet · medium | gpt-6.2-sol · medium | reads widely and must report sources accurately |
| slicer | opus · high | gpt-6.2-sol · high | slicing decides the whole build; sol's larger context fits reading many files |
| builder | sonnet · high | gpt-6.2-sol · medium | many small slices; the parent rechecks each, and harder slices climb the ladder below |
| documenter | sonnet · low | gpt-6.2-sol · low | edits text the change already settled |
| reviewer | opus · high | gpt-6.3-astra · high | a strong reader on another model than the builder's |
| finisher | haiku · low | gpt-6-luna · low | fills templates from facts it is given |
<!-- render-agents:models end -->

Codex has two coding tiers (sol for everyday work, astra the most capable) where Claude has four, so sol at high effort takes opus's place and astra is kept for review and the top of the builder ladder.

Which values to use, first match wins:

1. `agents.<role>.<host>.model` / `.effort` in `.nexus/dev.yaml`: pass them when you start the agent (Claude Code: the agent call's `model` and `effort`; Codex: the model and reasoning effort of the spawn request). Each overrides one value; the other keeps its default.
2. Otherwise pass nothing to an installed agent; its file holds the defaults.
3. When the step runs as a general subagent from the source file (fallback 2), pass the source's `claude` or `codex` values, since no agent file carries them.

### Builder ladder

A builder slice runs on one of three rungs:

<!-- render-agents:ladder begin -->
| Rung | Claude Code | Codex | Override |
| --- | --- | --- | --- |
| default | sonnet · high | gpt-6.2-sol · medium | `agents.builder.<host>.model` / `.effort` |
| hard | opus · high | gpt-6.2-sol · high | `agents.builder.<host>.hard` (`model`, `effort`) |
| escalate | fable · high | gpt-6.3-astra · high | `agents.builder.<host>.escalate` (`model`, `effort`) |
<!-- render-agents:ladder end -->

- A slice marked `hard` (by `slicer`, or by the parent for a small change) starts on `hard`; every other slice starts on `default`.
- When an attempt returns `blocked` with `Blocked by: check`, hand the slice once more on the next rung up. Each rung is tried once per slice. Scope, base, decision and refused blocks never climb: they need the user, not a stronger model.
- A rung whose model and effort equal the rung below is skipped. When there is no rung left, the block goes to the user as any other block does.
- The default rung is the agent file's own model and effort, so nothing is passed for it unless the project overrides it; the `hard` and `escalate` rungs are always passed when the builder starts.

In Claude Code the agent call takes an alias (`sonnet`, `opus`, `haiku`, `fable`), not a full model ID; a full ID works only in the agent file. When the host refuses a model or effort, say so once and start the agent without that value, so the host's own default applies.

## Handoff block

Give the agent this block and nothing else. It assumes no conversation context.

```
task: <one paragraph: what to do>
scope:
  write: [<paths or globs the agent may change>]      # empty for read-only roles
  read: [<paths it should read>]
  forbidden: [<paths it must not touch, protected included>]
base: <git rev-parse HEAD>
refs: [<files to read first, relative to the skill folder>]
language: <language.conversation from .nexus/project.yaml, or the language the user writes in when it is unset>
<role fields>: <as the source file's Input section lists>
```

The parent always fills `language`, so an agent never has to guess it.

Write `scope` from the plan, the SPEC's scope section, or the slicer's slice. A `protected` path goes in `write` only after the user allowed it in this session.

## Result

The agent's first line is fixed:

```
RESULT <role> <ok|blocked|not_run> <target>
```

Then the sections its source file names. `blocked` comes with the reason and, when a decision is needed, a `Questions` section with options and a suggested default.

The prose of the result (its explanatory text), and any short final message the agent leaves when it stops, is written in `language`. The `RESULT <role> <ok|blocked|not_run> <target>` line, the section headings the source file names, commands, exit codes, paths, identifiers, code and quotes stay as written.

## Parent checks

- **An agent's `ok` is not evidence.** Check `Files written` against `git status --short`, check that every written path is inside `scope.write`, and run the slice's test or the named check again yourself before you go on.
- **Read-only is checked, not trusted.** Read-only roles keep the shell to run checks, so in Claude Code they could still write through it, and in Codex nothing in the agent file stops a write. Take the change fingerprint (below) before and after a read-only agent; when it moved, discard the agent's result and tell the user which files changed.
- **Wait for the result.** An agent started in the background is done only when its completion notice arrives. Do not read its output file, guess its result or start the step that depends on it before then; while it runs, end a turn with the progress board.
- **Relay, do not paste.** Tell the user what an agent found in their language and in the Nexus output style; never paste its `RESULT` block or the handoff block as the reply. The one exception is the review package a user carries to a new session (`workflows/review.md`).
- **Questions go to the user from the parent.** Agents never ask the user. When an answer changes the approved plan, or a part of the SPEC that `workflows/spec.md` (Changes after approval) lists, get approval ① again.
- **One level.** Agents never start other agents. Start them only from the parent.
- **One writer at a time.** Never run two writing agents (builder, documenter) at once. Read-only agents may run side by side; `researcher` is meant to, one question each. Take the change fingerprint before and after the whole batch.
- **No worktrees.** Agents work in the folder the parent works in and never create or enter a git worktree. If the session already runs inside a worktree, everything stays inside it.
- **No commits.** Agents never commit, push, or open a pull request. The parent commits in `finish` after approval ②, or without it when `git.commit` is `auto` (`workflows/finish.md` step 6).

## Change fingerprint

Review records, and finish compares, one hash of the working tree:

```
{ git rev-parse HEAD; git status --porcelain=v1 -uall; git diff HEAD --binary; git ls-files --others --exclude-standard -z | xargs -0 git hash-object --; } | git hash-object --stdin
```

The same hash means the same HEAD, the same tracked changes and the same untracked files.

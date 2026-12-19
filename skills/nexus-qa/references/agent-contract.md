<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# Agent contract

Read this before the `review` stage hands work to an agent. The workflow stays in the stage file: the order, the approval and the verdict belong to the parent session (the one running `/nexus:qa`). The agent does one piece of work and returns a result the parent checks.

## Agents

| Role | Stage | Does | Writes | Source |
| --- | --- | --- | --- | --- |
| `reviewer` | review | Reviews the report, which it did not write, against the plan and the evidence files, and returns ranked findings. It opens no browser | nothing | `references/agents/reviewer.md` |

The other stages use no agent: the run needs the user's answers and the browser in the parent session, and the other stages cost more to hand over than to do.

## Who does the step

Use the first that works, and say in one line which one ran:

1. **The plugin agent** `nexus:qa-reviewer` (Claude Code, when Nexus is installed as the plugin `nexus`; the plugin ships it from its `agents/` folder).
2. **The project agent** `qa-reviewer` (Claude Code: `.claude/agents/qa-reviewer.md`; Codex: `.codex/agents/qa-reviewer.toml`, installed by `/nexus:qa setup`).
3. **A general subagent** the host offers, given the body of `references/agents/reviewer.md` (everything after its frontmatter) followed by the handoff block.
4. **A new session** with no part in running the tests: in Codex the parent runs `codex exec -s read-only` with the same prompt; in Claude Code the user opens one (`workflows/review.md`).
5. **Never for review: this session.** The session that ran the tests never reviews the report. When 1 to 4 cannot run, the review is `blocked` (`workflows/review.md`).

Plugin agents always match the plugin's version. When a project agent file's marker line (`<!-- nexus-agent <role> v<n> · ... -->` after the frontmatter in Claude Code, `# nexus-agent <role> v<n> · ...` on the first line in Codex) names an older version than the `version` in the source's frontmatter, say once that `/nexus:qa setup` can update it, and continue.

Unless this is Claude Code with the plugin (it ships the agents itself), the parent runs the agent check once, before the first handoff of a session: the command in `SKILL.md` that ends in `--fail-on-older`, which has the project folder filled in. On exit 1, say in one line which packs have a copy older than the skill's (the table names them) and recommend `/nexus:<pack> setup` for each; then go on. A missing script or `node` skips the check. The agent never runs it.

## Model

The role has a default model and effort per host, in the `claude` and `codex` lines of its source frontmatter (`references/agents/reviewer.md`). The table below is generated from those lines by `scripts/render-agents`; change the frontmatter, not the table. The installed agent file carries the same values, so an installed agent runs on them with nothing passed.

<!-- render-agents:models begin -->
| Role | Claude Code | Codex | Why |
| --- | --- | --- | --- |
| reviewer | opus · high | gpt-6.3-astra · high | a strong reader on another model than the session that ran the tests |
<!-- render-agents:models end -->

Which values to use, first match wins:

1. `agents.reviewer.<host>.model` / `.effort` in `.nexus/qa.yaml`: pass them when you start the agent (Claude Code: the agent call's `model` and `effort`; Codex: the model and reasoning effort of the spawn request). Each overrides one value; the other keeps its default.
2. Otherwise pass nothing to an installed agent; its file holds the defaults.
3. When the step runs as a general subagent from the source file (fallback 3), pass the source's `claude` or `codex` values, since no agent file carries them.

In Claude Code the agent call takes an alias (`sonnet`, `opus`, `haiku`, `fable`), not a full model ID; a full ID works only in the agent file. When the host refuses a model or effort, say so once and start the agent without that value, so the host's own default applies.

## Handoff block

Give the agent this block and nothing else. It assumes no conversation context.

```
task: <one paragraph: review this test's report against its plan and evidence; the test id>
scope:
  write: []
  read: [<the plan, the report, the evidence folder and .nexus/qa.yaml>]
  forbidden: [<protected paths>]
plan: <qa_dir>/<id>/plan.md
report: <qa_dir>/<id>/report.md
evidence_dir: <evidence_dir>/<id>
report_check: <the command, its exit code and its output, or not_run with the reason>
prose_check: <the command, its exit code, language.docs and the lines the run wrote, or not_run with the reason>
commands: [<the report-check and prose-check commands, exactly as the parent ran them>]
language_docs: <language.docs>
protected: [<protected paths>]
fingerprint: <the change fingerprint, below>
evidence_fingerprint: <the evidence fingerprint, below>
refs: [<files to read first, relative to the skill folder>]
language: <language.conversation from .nexus/project.yaml, or the language the user writes in when it is unset>
```

The parent always fills `language`, so an agent never has to guess it.

The plan, the report and the evidence stay on this machine: the handoff names paths and never pastes their text.

## Result

The agent's first line is fixed:

```
RESULT <role> <ok|blocked|not_run> <target>
```

Then the sections its source file names. `blocked` comes with the reason and, when a decision is needed, a `Questions` section with options and a suggested default.

The prose of the result (its explanatory text), and any short final message the agent leaves when it stops, is written in `language`. The `RESULT <role> <ok|blocked|not_run> <target>` line, the section headings the source file names, commands, exit codes, paths, identifiers, code and quotes stay as written.

## Parent checks

- **An agent's `ok` is not evidence.** Read the lines behind each blocking finding, open the screenshot it names, and rerun the report check yourself, before you write the verdict.
- **Read-only is checked, not trusted.** The role keeps the shell to run the checks, so in Claude Code it could still write through it, and in Codex nothing in the agent file stops a write. Take the change fingerprint and the evidence fingerprint (below) before and after the agent; when either moved, discard the agent's result and tell the user which files changed.
- **Wait for the result.** An agent started in the background is done only when its completion notice arrives. Do not read its output file, guess its result or write the verdict before then; while it runs, end a turn with the progress board.
- **Relay, do not paste.** Tell the user what the agent found in their language and in the Nexus output style; never paste its `RESULT` block or the handoff block as the reply. The one exception is the review package a user carries to a new session (`workflows/review.md`).
- **Questions go to the user from the parent.** Agents never ask the user.
- **One level.** Agents never start other agents. Start them only from the parent.
- **No commits.** Agents never commit, push, or open a pull request.

## Change fingerprint

Review records, and compares after the agent, one hash of the working tree:

```
{ git rev-parse HEAD; git status --porcelain=v1 -uall; git diff HEAD --binary; git ls-files --others --exclude-standard -z | xargs -0 git hash-object --; } | git hash-object --stdin
```

The same hash means the same HEAD, the same tracked changes and the same untracked files. In a folder that is not a git repository, hash the files instead: `shasum -a 256` over the plan and the report, and `shasum -a 256` over its output.

## Evidence fingerprint

The evidence folder is ignored by git, so the change fingerprint does not see it. Record and compare one more hash:

```
find "<evidence_dir>/<id>" -type f -exec shasum -a 256 {} + | sort | shasum -a 256
```

The same hash means the same files with the same contents. A folder that does not exist hashes as empty; say so in the handoff.

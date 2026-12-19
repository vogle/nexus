<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# Agent contract

Read this before the `research` stage hands work to an agent. The workflow stays in the stage file: the order, the approvals and the verdict belong to the parent session (the one running `/nexus:idea`). An agent does one piece of work and returns a result the parent checks.

## Agents

| Role | Stage | Does | Writes | Source |
| --- | --- | --- | --- | --- |
| `researcher` | research, the search step | Answers one open question from the web within a budget and returns evidence rows, or a DATA GAP line | nothing | `references/agents/researcher.md` |
| `reviewer` | research, the review step | Reviews the evidence and the brief, which it did not research, and returns ranked findings and the designer's questions | nothing | `references/agents/reviewer.md` |

`review` uses no agent: it needs the user's answers in the parent session and the premises are confirmed there. The parent session writes the evidence file and the brief; agents only return text.

## Who does the step

Use the first that works, and say in one line which one ran:

1. **The plugin agent** `nexus:idea-researcher` or `nexus:idea-reviewer` (Claude Code, when Nexus is installed as the plugin `nexus`; the plugin ships them from its `agents/` folder).
2. **The project agent** `idea-researcher` or `idea-reviewer` (Claude Code: `.claude/agents/<name>.md`; Codex: `.codex/agents/<name>.toml`, installed by `/nexus:idea setup`).
3. **A general subagent** the host offers, given the body of the role's source file (everything after its frontmatter) followed by the handoff block.
4. **Researcher only: the parent itself**, one question after another, when the host has no way to start an agent. The researcher's rules still hold.
5. **Reviewer, a new session** with no part in the research: in Codex the parent runs `codex exec -s read-only` with the same prompt; in Claude Code the user opens one (`workflows/research.md`).
6. **Never for review: this session.** The session that did the research never reviews it. When 1, 2, 3 and 5 cannot run, the review is `blocked` (`workflows/research.md`).

Plugin agents always match the plugin's version. When a project agent file's marker line (`<!-- nexus-agent <role> v<n> · ... -->` after the frontmatter in Claude Code, `# nexus-agent <role> v<n> · ...` on the first line in Codex) names an older version than the `version` in the source's frontmatter, say once that `/nexus:idea setup` can update it, and continue.

Unless this is Claude Code with the plugin (it ships the agents itself), the parent runs the agent check once, before the first handoff of a session: the command in `SKILL.md` that ends in `--fail-on-older`, which has the project folder filled in. On exit 1, say in one line which packs have a copy older than the skill's (the table names them) and recommend `/nexus:<pack> setup` for each; then go on. A missing script or `node` skips the check. The agent never runs it.

## Model

Each role has a default model and effort per host, in the `claude` and `codex` lines of its source frontmatter (`references/agents/<role>.md`). The table below is generated from those lines by `scripts/render-agents`; change the frontmatter, not the table. The installed agent file carries the same values, so an installed agent runs on them with nothing passed.

<!-- render-agents:models begin -->
| Role | Claude Code | Codex | Why |
| --- | --- | --- | --- |
| researcher | sonnet · medium | gpt-6.2-sol · medium | reads many pages and must report each source and its limits accurately |
| reviewer | opus · high | gpt-6.3-astra · high | a strong reader on another model than the session that did the research |
<!-- render-agents:models end -->

Which values to use, first match wins:

1. `agents.<role>.<host>.model` / `.effort` in `.nexus/idea.yaml`: pass them when you start the agent (Claude Code: the agent call's `model` and `effort`; Codex: the model and reasoning effort of the spawn request). Each overrides one value; the other keeps its default.
2. Otherwise pass nothing to an installed agent; its file holds the defaults.
3. When the step runs as a general subagent from the source file (fallback 3), pass the source's `claude` or `codex` values, since no agent file carries them.

In Claude Code the agent call takes an alias (`sonnet`, `opus`, `haiku`, `fable`), not a full model ID; a full ID works only in the agent file. When the host refuses a model or effort, say so once and start the agent without that value, so the host's own default applies.

## Handoff blocks

Give an agent its block and nothing else. It assumes no conversation context.

The researcher's block, one per open question:

```
task: <one paragraph: find evidence for this open question; the question id and its text; with generalize true, written in general terms, without the idea's or the product's name>
context: <the premises and the target user the question depends on; with generalize true, in general terms and with no name of the idea or the product>
generalize: <true|false>
tools: [<the tools it may use, in order; aside only with the user's yes for this run>]
budget: <tool calls for this question>
queries: [<the queries the user approved for this question>]
today: <YYYY-MM-DD>
stale_months: <number>
scope:
  write: []
  read: [<refs only>]
  forbidden: [<protected paths>]
refs: [<files to read first, relative to the skill folder>]
language: <language.conversation from .nexus/project.yaml, or the language the user writes in when it is unset>
```

The reviewer's block:

```
task: <one paragraph: review this idea brief and its evidence; the idea id>
scope:
  write: []
  read: [<the brief, the evidence table and .nexus/idea.yaml>]
  forbidden: [<protected paths>]
brief: <ideas_dir>/<id>/brief.md
evidence: <ideas_dir>/<id>/evidence.md
brief_check: <the command, its exit code and its output, or not_run with the reason>
prose_check: <the command, its exit code, language.docs and the lines the research wrote, or not_run with the reason>
commands: [<the brief-check and prose-check commands, exactly as the parent ran them>]
url_budget: <cited pages it may open, default 10, 0 for none>
language_docs: <language.docs>
protected: [<protected paths>]
stale_months: <number>
fingerprint: <the change fingerprint, below>
refs: [<files to read first, relative to the skill folder>]
language: <language.conversation from .nexus/project.yaml, or the language the user writes in when it is unset>
```

The parent always fills `language`, so an agent never has to guess it.

The brief and the evidence stay on this machine: a handoff names paths and never pastes their text. The one exception is the researcher's `context`, which holds the premises in general terms because the agent searches the web with it; it never holds anything the user did not approve to be searched.

## Result

An agent's first line is fixed:

```
RESULT <role> <ok|blocked|not_run> <target>
```

Then the sections its source file names. `blocked` comes with the reason and, when a decision is needed, a `Questions` section with options and a suggested default.

The prose of the result (its explanatory text), and any short final message the agent leaves when it stops, is written in `language`. The `RESULT <role> <ok|blocked|not_run> <target>` line, the section headings the source file names, commands, exit codes, paths, identifiers, code and quotes stay as written.

## Parent checks

- **An agent's `ok` is not evidence.** Read the page behind each row you keep, and the lines behind each blocking finding, and rerun the brief check yourself, before you write the verdict.
- **Researchers' rows are checked before they join the table.** Reject a row with no source, with a tier that does not fit the source, with a date that is the date of the page and not of the data, or with a confidence above what its sources support; send the question back once with the reason, then record a DATA GAP.
- **Read-only is checked, not trusted.** The reviewer keeps the shell to run the checks, so in Claude Code it could still write through it, and in Codex nothing in the agent file stops a write. Take the change fingerprint (below) before and after each agent run, one hash around a whole parallel batch of researchers; when it moved, discard the result and tell the user which files changed.
- **Wait for the result.** An agent started in the background is done only when its completion notice arrives. Do not read its output file, guess its result or write the verdict before then; while it runs, end a turn with the progress board.
- **Relay, do not paste.** Tell the user what the agent found in their language and in the Nexus output style; never paste its `RESULT` block or a handoff block as the reply. The one exception is the review package a user carries to a new session (`workflows/research.md`).
- **Questions go to the user from the parent.** Agents never ask the user.
- **One level.** Agents never start other agents. Start them only from the parent.
- **No commits.** Agents never commit, push, or open a pull request.

## Change fingerprint

The parent records, and compares after each agent run, one hash of the working tree:

```
{ git rev-parse HEAD; git status --porcelain=v1 -uall; git diff HEAD --binary; git ls-files --others --exclude-standard -z | xargs -0 git hash-object --; } | git hash-object --stdin
```

The same hash means the same HEAD, the same tracked changes and the same untracked files. In a folder that is not a git repository, hash the files instead: `shasum -a 256` over the brief and the evidence table, and `shasum -a 256` over its output.

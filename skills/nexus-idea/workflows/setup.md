# setup

Find out which research tools this machine has, ask whether the ones that cost something or touch the user's browser may be used, save the answers with the idea pack's other settings in `.nexus/idea.yaml`, and offer to install the two agents. Show the file before it is written and write it only after the user approves. The settings every Nexus pack shares (purpose, language, protected paths) stay in `.nexus/project.yaml`, which `/nexus setup` writes.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:idea setup` (Claude Code) or `$nexus:idea setup` (Codex).
- Another stage found no `.nexus/idea.yaml` and the user chose to set it up.
- Run it again after adding a research tool, or to change a limit.

## Research tools

| Tool | Detected by | Used by |
| --- | --- | --- |
| `web` | the host's own search and fetch tools among the tools of this session (in Claude Code `WebSearch` and `WebFetch`; in Codex its web search) | research, first in the default order |
| `firecrawl` | a Firecrawl MCP server: its tools in the host (`mcp__firecrawl__*`), or its entry in a config file (`.mcp.json`, `.claude.json`, `.codex/config.toml`, read for the server's name only: never read its `args` or `env`, which can hold an API key) | research, second, and only when `research.firecrawl` is `true`: it spends the user's credits |
| `aside` | `command -v aside` | research, last, and only with the user's yes for that run |

## Steps

1. **Read the current file.** If `.nexus/idea.yaml` exists, load it. Its values are `saved` and are not asked again unless the user marks one wrong. A file that fails `references/idea-schema.json` is shown with the errors; ask whether to fix it in this run.

2. **Detect.** Look for the search and fetch tools among the tools of this session. For Firecrawl, look for `mcp__firecrawl__*` tools, or read only the server's name in the config files named above, never its `args` or `env`. Never run `claude mcp list` or `claude mcp get` for this: they health-check and start every approved server. Run `command -v aside`. Detection only looks; it never starts a server, never opens a page and never runs a search. Record for each tool where it was found: `host tool`, the config file, the path `command -v` printed with the home folder written as `~`, or `not found`; and today's date (`date +%F`). Node version: run `node --version`. Below 22.18, or when `node` is not found, tell the user once that the check scripts (`.mts`) need Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. The hooks and the status line keep working on older Node. Then go on with setup.

3. **Ask what cannot be read.** At most four questions, through the host's question tool when it has one, otherwise as numbered choices. Ask nothing about a value that is already `saved`.
   - **Firecrawl.** Only when it was found. Ask in plain words: "May research use Firecrawl? It spends your Firecrawl credits for each search and page it reads, up to the budget for each question." Offer: keep it off (recommended, `false`), turn it on (`true`). When it was not found, keep `research.firecrawl: false`, say that it is off because the server is not set up, and show how to add one (the next section).
   - **Aside.** Only when it was found. Ask: "May research offer Aside? Aside drives your own browser profile, which may be signed in, so it is offered in a run and used only when you say yes for that run." Offer: offer it with a yes each run (recommended, `ask`), never (`never`).
   - **Limits.** Keep or change `ideas_dir` (default `docs/idea`: a relative path inside the project, never an absolute one and never one that holds `..`), `research.budget` (tool calls for each open question, default 15), `research.stale_months` (default 18) and `search.generalize` (default on). When the user turns `search.generalize` off, say that every query may then carry the idea's own words to outside services, and that research still shows the queries and asks before the first search.
   - **Order.** Keep the default `research.tools` order (`web`, `firecrawl`, `aside`) or change it. A tool that is not found, or is off, stays in the list: research skips it and says so.

4. **Build the file.** Start from `references/idea-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected` for each research tool under `research.<tool>`, `user` for an answer, `default` for a template value), `from` for detected values (`command -v aside`), and `at` (today). Keep the template's comments. Add `agents` only through step 8.

5. **Check it** against `references/idea-schema.json` before showing it: required keys present, enum values allowed, `research.budget` and `research.stale_months` whole numbers in range, `ideas_dir` relative, no unknown keys. When a validator is available (`uvx check-jsonschema --schemafile references/idea-schema.json <file>`, which reads YAML), run it; otherwise check by reading and say so.

6. **Preview and approve.** A new file: show it in full. An existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Say in one line which tools were found and which were not, then ask: write it (recommended), change an answer, or stop.

7. **Write** `.nexus/idea.yaml` with the file-writing tool only after the user approves, read it back, and report what the read shows.

8. **Agents (optional).** The two roles are `researcher` and `reviewer` (`references/agent-contract.md`). For the host you run in, skip a role when `agents.<role>.<host>.install` is `declined`.

   **Plugin install** (`SKILL.md` → The core skill: `${CLAUDE_PLUGIN_ROOT}` is a path): the plugin already ships the Claude Code agents as `nexus:idea-researcher` and `nexus:idea-reviewer`, so skip the Claude Code rows below and leave `agents.<role>.claude.install` unset; when `.nexus/idea.yaml` already says `installed`, show removing that value as a diff. When a project copy `.claude/agents/idea-researcher.md` or `.claude/agents/idea-reviewer.md` exists with the `nexus-agent` marker line, offer to delete it, only after the user's yes: the plugin agent is used first and the copy only confuses. The Codex rows still apply.

   Compare each generated file with the installed one:

   | Host | Generated file in the skill | Installed file |
   | --- | --- | --- |
   | Claude Code | `references/agents/claude/idea-<role>.md` | `.claude/agents/idea-<role>.md` |
   | Codex | `references/agents/codex/idea-<role>.toml` | `.codex/agents/idea-<role>.toml` |

   Show the state of each (`missing`, `up to date`, `older version`, `edited`) and ask: install both (recommended), choose, or leave them. An `edited` file is shown as a diff and replaced only when the user says so. In Codex, say before asking that a Codex agent file cannot enforce read-only (the agent inherits the session's sandbox), so the instructions alone keep the agents read-only.

   Copy each file byte for byte only after the user's yes, and read it back. Then show the default model and effort for this host (the table in `references/agent-contract.md` → Model) and ask once: keep the defaults (recommended), or change them. Record `agents.<role>.<host>.install` (`installed` or `declined`) in `.nexus/idea.yaml`, and `model` and `effort` only for values the user changed, shown as a diff first and written after approval. Never edit an installed agent file to change a model; the setting overrides it when the agent starts. Claude Code loads a new agent file at the next start or after `/agents`; say so.

9. **Report.** One table with each research tool, where it was found or `not found`, and whether research may use it. Then:
   - the file is meant to be committed;
   - `/nexus setup` sets up several packs in one go;
   - when the Node check found an old version, repeat the upgrade advice in one line;
   - what a query can reveal: research sends queries to outside services, and the next section says how `search.generalize` limits it;
   - when a Codex agent was installed: Codex reads `.codex/agents/` only in a trusted project, so in an untrusted one no `idea-researcher` or `idea-reviewer` appears and research uses its fallbacks; tell the user to trust the project when Codex asks;
   - when `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there and never edit them yourself.

## When a tool is missing

Write the file anyway, with the default order and the answers the user gave. Nothing stops: research skips a tool that is missing or off and says so, and the next `setup` finds it once it is installed. A run with no search tool at all cannot find evidence: it says so, and every open question stays open for the user.

| Missing | What changes | How to add it |
| --- | --- | --- |
| `web` | no built-in search; research uses the next tool in the order, if the user allowed one | use a host that has web search and fetch tools |
| `firecrawl` | the second tool is skipped | add a Firecrawl MCP server to the host with the Firecrawl documentation's install command, and put its key in the host's own secret store, never in a project file |
| `aside` | the third tool is skipped | install Aside and its command line from the Aside website, then run `aside --update` |

Install and config commands are shown for the user to run; setup does not run them.

## Never

- Write any file other than `.nexus/idea.yaml` and, after the user's yes, `.claude/agents/idea-researcher.md`, `.claude/agents/idea-reviewer.md`, `.codex/agents/idea-researcher.toml`, `.codex/agents/idea-reviewer.toml` and, under a plugin install, the removal of the project copies of the Claude Code agents (step 8).
- Edit `.nexus/project.yaml`, `CLAUDE.md`, `AGENTS.md`, `.gitignore`, `.codex/config.toml` or any `settings*.json`.
- Run a search, a fetch, an install or a start command during setup, open a page, or start a server or a browser.
- Edit or add to the host's MCP config, or run `claude mcp add`: the command is shown for the user to run.
- Install or upgrade Node. The version check only reads; the user upgrades it.
- Turn Firecrawl on without the user's yes, or put an API key, a token, a password, a user name or an absolute home path into the file.

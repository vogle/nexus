# setup

Find out which browser tools this machine has and how old they are, ask for the places the app can be tested (the targets), save both with the qa pack's other settings in `.nexus/qa.yaml`, and offer to install the review agent. Show the file before it is written and write it only after the user approves. The settings every Nexus pack shares (purpose, language, protected paths) stay in `.nexus/project.yaml`, which `/nexus setup` writes.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:qa setup` (Claude Code) or `$nexus:qa setup` (Codex).
- Another stage found no `.nexus/qa.yaml` and the user chose to set it up.
- Run it again after installing a browser tool, or when a target is added or changes.

## Browser tools

| Tool | Detected by | Used by |
| --- | --- | --- |
| `aside` | `command -v aside` | run, second in the default order |
| `agent-browser` | `command -v agent-browser` | run, first in the default order; the only one that can run the `a11y` and `vitals` checks |
| `playwright` | a Playwright MCP tool in the host (a `browser_navigate` tool), or `@playwright/test` in the project's `package.json` | run, third |
| Chrome DevTools MCP | its tools in the host (`mcp__chrome-devtools__*`), or its entry in a config file (`references/browsers.md`, chrome-devtools, Server flags) | the `perf` check and the debugging of a failure; not in `browser.order` |

`references/browsers.md` says how each one is used.

## Steps

1. **Read the current file.** If `.nexus/qa.yaml` exists, load it. Its values are `saved` and are not asked again unless the user marks one wrong. A file that fails `references/qa-schema.json` is shown with the errors; ask whether to fix it in this run.

2. **Detect.** Run `command -v aside` and `command -v agent-browser`, one at a time. For Playwright, look for a Playwright MCP tool among the tools of this session, and read `package.json` in the project root for `@playwright/test` (a read, nothing run). For Chrome DevTools MCP, look for `mcp__chrome-devtools__*` tools among the tools of this session, or read the server's entry in the config files that `references/browsers.md` (chrome-devtools, Server flags) lists, `args` only. Never run `claude mcp list` or `claude mcp get` for this: they health-check and start every approved server. Detection only looks; it never starts a browser and never opens a page. The next step is the only one that may change a tool, and only after the user's yes. Record for each tool where it was found: the path `command -v` printed with the home folder written as `~`, `host tool`, `package.json`, or `not found`; and today's date (`date +%F`). Node version: run `node --version`. Below 22.18, or when `node` is not found, tell the user once that the check scripts (`.mts`) need Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. The hooks and the status line keep working on older Node. Then go on with setup.

3. **Versions.** For each browser tool found, read how old it is, and offer an upgrade when it is older than the latest. Nothing here changes a tool before the user's yes.
   - **Installed.** `aside --version` and `agent-browser --version`; read the version number from the output. A Playwright or Chrome DevTools MCP server the host runs from a command that ends in `@latest` (`npx -y chrome-devtools-mcp@latest`) always starts the newest release: say so and do nothing. A server pinned to a version (`@1.16.0`) is reported with that version and how to change it: edit the server's command in the host's MCP config; setup never edits it. `@playwright/test` is the project's own dependency: report its version from `package.json` and never update it here.
   - **Latest.** `npm view agent-browser version`. When `npm` is missing or there is no network, say `latest not checked: <reason>` and go on. Aside has no read-only check: `aside update` looks for a newer release itself, so ask once whether to run it.
   - **`browser.update`.** `ask` (the default) offers upgrades; `off` only reports the versions, with no question. There is no automatic mode.
   - **Older than the latest.** Ask: upgrade now (recommended), or continue with the installed version. Run `agent-browser upgrade` (it detects npm, Homebrew or Cargo itself) or `aside update -y` only after the user's yes, show its result line, and read the version again.
   - **It cannot run** (no permission, no network, an install method it does not know, or npm blocking the install script): do not retry. Show the exact command for the user to run, in Claude Code after `!` (`! agent-browser upgrade`; for npm's allow-scripts warning `npm install -g --allow-scripts=agent-browser agent-browser@latest`), and continue with the installed version.
   - **Record** the versions the tools printed, after any upgrade, as `browser.versions` (a string for each tool that printed one, such as `aside: "2.26.1208.708"`), with `decisions` provenance (`detected`, `from`: the command, `at`).

4. **Ask what cannot be read.** At most four questions, through the host's question tool when it has one, otherwise as numbered choices. Ask nothing about a value that is already `saved`.
   - **Targets.** For each place to test: a name (`local`, `staging`; a slug of lower-case letters, digits and hyphens), the base URL, whether it is a production site, and the hosts a run may visit (default: the host of the URL, and for a local target also `localhost` and `127.0.0.1`). Say that the list must hold every host the app needs, not only the page's own: its API, CDN, font and sign-in hosts too, because `agent-browser` blocks every other network request and a scenario that fails on a blocked request is noted as such. Offer `local` at `http://localhost:3000` as the first target when the project looks like a web app (a `package.json` with a dev script, or an app folder), and ask for the port when the user knows it. A target marked production makes the run ask before every step, so ask the question in plain words: "Is this a live site real people use?" Ask for `start`, the command that starts the app, only for a local target and only when the user wants one; it is stored, never run by setup.
   - `browser.order` and `browser.update`: keep the default order (`agent-browser`, `aside`, `playwright`) or change it, and keep `ask` for upgrades or choose `off`. A tool that was not found stays in the list: the run skips a missing tool and says so. Chrome DevTools MCP is never in the order. Say why `agent-browser` is first: it enforces the host list itself (`AGENT_BROWSER_ALLOWED_DOMAINS`) and works in a visible window for a step the user must do. On a saved file with the earlier default order (`aside`, `agent-browser`, `playwright`), show the new default as a diff and ask whether to switch; never change it without the answer.
   - `qa_dir` and `evidence_dir`: keep `saved` or the defaults (`docs/qa`, `.nexus/.local/qa`). A relative path inside the project, never an absolute one and never one that holds `..`. When the user picks an `evidence_dir` that git would track, say that screenshots of a signed-in browser can show personal data, and suggest an ignored folder.
   - `viewports` and `checks`: keep `desktop` (1280x800), `mobile` (390x844) and `console`, `network`, or change them. Offer `a11y` and `vitals` only when `agent-browser` was found, and say they run with that tool only. Offer `perf` (a performance trace and a Lighthouse audit after a scenario) and say that it needs Chrome DevTools MCP. When the user wants `perf` and Chrome DevTools MCP was not found, show the command below for the user to run, and keep `perf` in `checks`: a run then says `perf: not collected (no DevTools MCP)`.

5. **Build the file.** Start from `references/qa-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected` for each browser tool under `browser.<tool>`, `user` for an answer, `default` for a template value), `from` for detected values (`command -v aside`), and `at` (today). Keep the template's comments. Add `agents` only through step 10.

6. **Check it** against `references/qa-schema.json` before showing it: required keys present, enum values allowed, paths relative, no unknown keys, each target with `url`, `production` and `hosts`, and the host of each `url` in its `hosts`. When a validator is available (`uvx check-jsonschema --schemafile references/qa-schema.json <file>`, which reads YAML), run it; otherwise check by reading and say so.

7. **Preview and approve.** A new file: show it in full. An existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Say in one line which tools were found and which were not, then ask: write it (recommended), change an answer, or stop.

8. **Write** `.nexus/qa.yaml` with the file-writing tool only after the user approves, read it back, and report what the read shows.

9. **Evidence folder and git.** When `evidence_dir` is inside the project, check with `git check-ignore -q <evidence_dir>` whether git ignores it (exit 0 means yes). When it does not, say that `.nexus/.local/` is Nexus's folder for local files and belongs in the project's `.gitignore`, and offer that line for the user to add; never edit `.gitignore` yourself.

10. **Agents (optional).** The one role is `reviewer` (`references/agent-contract.md`). For the host you run in, skip it when `agents.reviewer.<host>.install` is `declined`.

   **Plugin install** (`SKILL.md` → The core skill: `${CLAUDE_PLUGIN_ROOT}` is a path): the plugin already ships the Claude Code agent as `nexus:qa-reviewer`, so skip the Claude Code row below and leave `agents.reviewer.claude.install` unset; when `.nexus/qa.yaml` already says `installed`, show removing that value as a diff. When a project copy `.claude/agents/qa-reviewer.md` exists with the `nexus-agent` marker line, offer to delete it, only after the user's yes: the plugin agent is used first and the copy only confuses. The Codex row still applies.

   Compare the generated file with the installed one:

   | Host | Generated file in the skill | Installed file |
   | --- | --- | --- |
   | Claude Code | `references/agents/claude/qa-reviewer.md` | `.claude/agents/qa-reviewer.md` |
   | Codex | `references/agents/codex/qa-reviewer.toml` | `.codex/agents/qa-reviewer.toml` |

   Show the state (`missing`, `up to date`, `older version`, `edited`) and ask: install (recommended), or leave it. An `edited` file is shown as a diff and replaced only when the user says so. In Codex, say before asking that a Codex agent file cannot enforce read-only (the agent inherits the session's sandbox), so the instructions alone keep the reviewer read-only.

   Copy the file byte for byte only after the user's yes, and read it back. Then show the default model and effort for this host (the table in `references/agent-contract.md` → Model) and ask once: keep the defaults (recommended), or change them. Record `agents.reviewer.<host>.install` (`installed` or `declined`) in `.nexus/qa.yaml`, and `model` and `effort` only for values the user changed, shown as a diff first and written after approval. Never edit an installed agent file to change a model; the setting overrides it when the agent starts. Claude Code loads a new agent file at the next start or after `/agents`; say so.

11. **Report.** One table with each browser tool, where it was found or `not found`, its version, and what it can do (`references/browsers.md`). Then:
    - the file is meant to be committed; the evidence folder is not;
    - `/nexus setup` sets up several packs in one go;
    - when a tool is missing, the next section applies;
    - when the Node check found an old version, repeat the upgrade advice in one line;
    - when a Codex agent was installed: Codex reads `.codex/agents/` only in a trusted project, so in an untrusted one no `qa-reviewer` appears and `review` uses its fallback; tell the user to trust the project when Codex asks;
    - when `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there and never edit them yourself.

## When no browser tool is found

Say so in the report, and write the file anyway, with the default `browser.order` and the targets the user gave. Nothing stops: `run` will find no tool and say so, and the next `setup` finds the tool once it is installed. Show the install paths for the user to run; setup does not run them.

| Missing | What changes | Install |
| --- | --- | --- |
| `aside` | Aside is skipped | install Aside and its command line from the Aside website, then run `aside --update` |
| `agent-browser` | it is skipped, and the `a11y` and `vitals` checks cannot run | install it from its project page, then run `agent-browser --help` to see that it starts |
| `playwright` | it is skipped | add a Playwright MCP server to the host, or `npm install -D @playwright/test` and `npx playwright install` in the project |

Install commands are shown for the user to run; setup does not run them. When none of the three works, a run cannot execute a scenario: it writes the report with every scenario `blocked`.

## Chrome DevTools MCP

It is optional and never replaces the three browser tools. When it is missing and the user wants `perf`, show this command for the user to run, never run it, never edit the MCP config, and say what each flag is for:

`claude mcp add chrome-devtools --scope user -- npx -y chrome-devtools-mcp@latest --isolated --no-usage-statistics --no-performance-crux`

- `--isolated` uses a temporary browser profile, so the server touches none of the user's own browser data.
- `--no-usage-statistics` turns off the usage statistics that the server sends to Google by default.
- `--no-performance-crux` stops the server from sending the URLs of a trace to the CrUX API, which it does by default.

When the server is already configured, read its entry's `args` the way `references/browsers.md` (chrome-devtools, Server flags) says and, when a flag above is missing, say which one and why it matters: without `--no-performance-crux` a run records no trace unless the user says yes for that run, and without `--no-usage-statistics` it asks before going on. These flags are from the server's documentation (`references/browsers.md`, Checked with).

## Never

- Write any file other than `.nexus/qa.yaml` and, after the user's yes, `.claude/agents/qa-reviewer.md`, `.codex/agents/qa-reviewer.toml` and, under a plugin install, the removal of the project copy `.claude/agents/qa-reviewer.md` (step 10).
- Edit `.nexus/project.yaml`, `CLAUDE.md`, `AGENTS.md`, `.gitignore`, `.codex/config.toml` or any `settings*.json`.
- Run an install or start command during setup, open a page, or start a browser. The one command that changes a tool is `agent-browser upgrade` or `aside update -y`, run in step 3 after the user's yes.
- Edit or add to the host's MCP config, or run `claude mcp add`: the command is shown for the user to run.
- Install or upgrade Node. The version check only reads; the user upgrades it.
- Put secrets, tokens, passwords, user names or absolute home paths into the file. A target's `url` holds no credentials (`https://user:pass@host` is refused).

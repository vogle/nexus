# setup

Find out how the project is built (framework, Tailwind, shadcn), which design tokens and `DESIGN.md` it already has, which browser tools this machine has and how to start the dev server; save the answers in `.nexus/ui.yaml`; and offer to install the review agent. Show the file before it is written and write it only after the user approves. The settings every Nexus pack shares (purpose, language, protected paths) stay in `.nexus/project.yaml`, which `/nexus setup` writes.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:ui setup` (Claude Code) or `$nexus:ui setup` (Codex).
- Another stage found no `.nexus/ui.yaml` and the user chose to set it up.
- Run it again after a framework change, after installing a browser tool, or when the dev server changes.

## What setup looks for

Everything here is read, never run. Detection starts no browser, opens no page and installs nothing.

| What | Detected by | Used by |
| --- | --- | --- |
| Framework | `package.json` dependencies: `next`, `react`, `vue`, `svelte`, `astro`; an `index.html` with no framework is `html`; anything else is `other` | build |
| Tailwind and its version | `tailwindcss` in `package.json` (the major of its range), `@import "tailwindcss"` in a CSS file (version 4), `tailwind.config.*` (version 3), else `none` | build |
| shadcn | `components.json` in the project root; its `tailwind.css` entry names the CSS file that holds the theme variables | build, `stack.tokens_file` |
| Tokens in use | CSS custom properties (`--name: value`) in the stylesheets, `@theme` blocks, `theme.extend` in the Tailwind config, the theme variables of shadcn | direction (current state), build |
| `DESIGN.md` | the `design_file` path; when it exists, run `design-check doc` on it and report the result | direction, build |
| `agent-browser` | `command -v agent-browser` | direction, review; first in the default order; the only one with the `a11y` check |
| `aside` | `command -v aside`, and the `nexus-qa` skill folder next to this one | direction, review; second in the default order. When the qa pack is not installed, Aside is skipped for screenshots (its writer ships there), so report it as found but unusable |
| `playwright` | a Playwright MCP tool in the host (a `browser_navigate` tool), or `@playwright/test` in the project's `package.json` | direction, review; third |
| Dev server | the `dev` or `start` script of `package.json`, and the port that framework uses (`next` 3000, `vite` and SvelteKit 5173, `astro` 4321) | direction, build, review |

`references/browsers.md` says how each browser tool is used.

## Steps

1. **Read the current file.** If `.nexus/ui.yaml` exists, load it. Its values are `saved` and are not asked again unless the user marks one wrong; `taste` is never edited here. A file that fails `references/ui-schema.json` is shown with the errors; ask whether to fix it in this run.

2. **Detect.** Read `package.json`, `components.json` and the stylesheets (the table above). Run `command -v agent-browser` and `command -v aside`, one at a time. For Playwright, look for a Playwright MCP tool among the tools of this session and for `@playwright/test` in `package.json`. Record for each browser tool where it was found: the path `command -v` printed with the home folder written as `~`, `host tool`, `package.json`, or `not found`; and today's date (`date +%F`). Node version: run `node --version`. Below 22.18, or when `node` is not found, tell the user once that the check script (`.mts`) needs Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. The hooks and the status line keep working on older Node. Then go on with setup.

3. **Versions.** For each browser tool found, read how old it is, and offer an upgrade when it is older than the latest. Nothing here changes a tool before the user's yes.
   - **Installed.** `agent-browser --version` and `aside --version`; read the version number from the output. `@playwright/test` is the project's own dependency: report its version and never update it here. A Playwright MCP server the host starts with `@latest` always runs the newest release: say so and do nothing; one pinned to a version is reported with that version, and the user edits its command in the host's MCP config, which setup never edits.
   - **Latest.** `npm view agent-browser version`. When `npm` is missing or there is no network, say `latest not checked: <reason>` and go on. Aside has no read-only check: `aside update` looks for a newer release itself, so ask once whether to run it.
   - **`browser.update`.** `ask` (the default) offers upgrades; `off` only reports the versions, with no question. There is no automatic mode.
   - **Older than the latest.** Ask: upgrade now (recommended), or continue with the installed version. Run `agent-browser upgrade` or `aside update -y` only after the user's yes, show its result line, and read the version again.
   - **It cannot run** (no permission, no network, an install method it does not know): do not retry. Show the exact command for the user to run, in Claude Code after `!` (`! agent-browser upgrade`), and continue with the installed version.
   - **Record** the versions the tools printed, after any upgrade, as `browser.versions`, with `decisions` provenance (`detected`, `from`: the command, `at`).

4. **Ask what cannot be read.** At most four questions, through the host's question tool when it has one, otherwise as numbered choices. Ask nothing about a value that is already `saved`.
   - **The stack**, shown as one line from the detection ("React 19, Tailwind 4, shadcn"): right, or what is wrong. Say that only React with Tailwind and shadcn gets components from `build`; every other stack gets the tokens as CSS custom properties.
   - **The dev server:** the address (`dev_server.url`, offered from the detected port) and, when the user wants one stored, the command that starts it (`dev_server.command`; stored, never run by setup). Ask which other hosts a stage may visit (`hosts`): a staging site, a reference site; say that `localhost` and `127.0.0.1` are always allowed and that the list must hold every host the page needs, not only its own, because `agent-browser` blocks every other network request (the page's API, CDN and font hosts too).
   - **Sketch fonts** (`sketch.font_hosts`): show the default (Google Fonts, `fonts.googleapis.com` and `fonts.gstatic.com`) and say that opening a sketch then sends a request to Google. Offer to keep it (the default) or to turn web fonts off with an empty list, so sketches use system font stacks and nothing leaves the machine. Fold this into the hosts question rather than asking a fifth one.
   - `browser.order` and `browser.update`: keep the default order (`agent-browser`, `aside`, `playwright`) or change it, and keep `ask` for upgrades or choose `off`. A tool that was not found stays in the list: a stage skips a missing tool and says so. Say why `agent-browser` is first: it enforces the host list itself (`AGENT_BROWSER_ALLOWED_DOMAINS`).
   - `ui_dir`, `design_file`, `evidence_dir`, `viewports` and `checks`: keep `saved` or the defaults (`docs/ui`, `DESIGN.md`, `.nexus/.local/ui`, 375, 768, 1280 and 1920, `console` and `a11y`). A relative path inside the project, never an absolute one and never one that holds `..`. `a11y` is on by default: say that it runs with `agent-browser` only, that with another tool or none the review records it as `not_run` with the tool named, and let the user turn it off. When the user picks an `evidence_dir` that git would track, say that screenshots of a signed-in browser can show personal data, and suggest an ignored folder.

5. **Build the file.** Start from `references/ui-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected` for the stack and each browser tool, `user` for an answer, `default` for a template value), `from` for detected values (`package.json`, `command -v aside`), and `at` (today). Keep the template's comments. Leave `taste` as it is. Add `agents` only through step 10.

6. **Check it** against `references/ui-schema.json` before showing it: required keys present, enum values allowed, paths relative, no unknown keys, the host of `dev_server.url` in `hosts` or one of `localhost` and `127.0.0.1`. When a validator is available (`uvx check-jsonschema --schemafile references/ui-schema.json <file>`, which reads YAML), run it; otherwise check by reading and say so.

7. **Preview and approve.** A new file: show it in full. An existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Say in one line what was found (the stack, the tokens, whether a `DESIGN.md` exists and what `design-check doc` said) and which browser tools were found, then ask: write it (recommended), change an answer, or stop.

8. **Write** `.nexus/ui.yaml` with the file-writing tool only after the user approves, read it back, and report what the read shows.

9. **Evidence folder and git.** When `evidence_dir` is inside the project, check with `git check-ignore -q <evidence_dir>` whether git ignores it (exit 0 means yes). When it does not, say that `.nexus/.local/` is Nexus's folder for local files and belongs in the project's `.gitignore`, and offer that line for the user to add; never edit `.gitignore` yourself.

10. **Agents (optional).** The one role is `reviewer` (`references/agent-contract.md`). For the host you run in, skip it when `agents.reviewer.<host>.install` is `declined`.

    **Plugin install** (`SKILL.md` → The core skill: `${CLAUDE_PLUGIN_ROOT}` is a path): the plugin already ships the Claude Code agent as `nexus:ui-reviewer`, so skip the Claude Code row below and leave `agents.reviewer.claude.install` unset; when `.nexus/ui.yaml` already says `installed`, show removing that value as a diff. When a project copy `.claude/agents/ui-reviewer.md` exists with the `nexus-agent` marker line, offer to delete it, only after the user's yes: the plugin agent is used first and the copy only confuses. The Codex row still applies.

    Compare the generated file with the installed one:

    | Host | Generated file in the skill | Installed file |
    | --- | --- | --- |
    | Claude Code | `references/agents/claude/ui-reviewer.md` | `.claude/agents/ui-reviewer.md` |
    | Codex | `references/agents/codex/ui-reviewer.toml` | `.codex/agents/ui-reviewer.toml` |

    Show the state (`missing`, `up to date`, `older version`, `edited`) and ask: install (recommended), or leave it. An `edited` file is shown as a diff and replaced only when the user says so. In Codex, say before asking that a Codex agent file cannot enforce read-only (the agent inherits the session's sandbox), so the instructions alone keep the reviewer read-only.

    Copy the file byte for byte only after the user's yes, and read it back. Then show the default model and effort for this host (the table in `references/agent-contract.md` → Model) and ask once: keep the defaults (recommended), or change them. Record `agents.reviewer.<host>.install` (`installed` or `declined`) in `.nexus/ui.yaml`, and `model` and `effort` only for values the user changed, shown as a diff first and written after approval. Never edit an installed agent file to change a model; the setting overrides it when the agent starts. Claude Code loads a new agent file at the next start or after `/agents`; say so.

11. **Report.** One table with each browser tool, where it was found or `not found`, its version, and what it can do (`references/browsers.md`). Then:
    - the file is meant to be committed; the evidence folder is not;
    - `/nexus setup` sets up several packs in one go;
    - when a tool is missing, the next section applies;
    - when the Node check found an old version, repeat the upgrade advice in one line;
    - when a Codex agent was installed: Codex reads `.codex/agents/` only in a trusted project, so in an untrusted one no `ui-reviewer` appears and `review` uses its fallback; tell the user to trust the project when Codex asks;
    - when `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there and never edit them yourself.

## When no browser tool is found

Say so in the report, and write the file anyway, with the default `browser.order` and the answers the user gave. Nothing stops: the stages will find no tool, mark their screenshots `not_run` (direction hands over the sketch paths instead, review runs the code checks and the reviewer on the code), and the next `setup` finds the tool once it is installed. Show the install paths for the user to run; setup does not run them.

| Missing | What changes | Install |
| --- | --- | --- |
| `agent-browser` | it is skipped, and the `a11y` check cannot run | install it from its project page, then run `agent-browser --help` to see that it starts |
| `aside` | Aside is skipped | install Aside and its command line from the Aside website, then run `aside --update` |
| `playwright` | it is skipped | add a Playwright MCP server to the host, or `npm install -D @playwright/test` and `npx playwright install` in the project |

## Never

- Write any file other than `.nexus/ui.yaml` and, after the user's yes, `.claude/agents/ui-reviewer.md`, `.codex/agents/ui-reviewer.toml` and, under a plugin install, the removal of the project copy `.claude/agents/ui-reviewer.md` (step 10).
- Edit `.nexus/project.yaml`, `CLAUDE.md`, `AGENTS.md`, `.gitignore`, `.codex/config.toml`, a stylesheet, a `DESIGN.md` or any `settings*.json`.
- Run an install or start command during setup, start the dev server, open a page, or start a browser. The one command that changes a tool is `agent-browser upgrade` or `aside update -y`, run in step 3 after the user's yes.
- Edit or add to the host's MCP config.
- Install or upgrade Node. The version check only reads; the user upgrades it.
- Put secrets, tokens, passwords, user names or absolute home paths into the file. The `dev_server.url` holds no credentials (`https://user:pass@host` is refused).

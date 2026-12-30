---
name: nexus
description: "Nexus hub: the settings every Nexus pack shares (purpose, languages, protected paths, the Nexus output style), which Nexus packs are installed, and what to run next. Use when the user types /nexus or $nexus, asks which Nexus packs or workflows the project has, wants to set the project's purpose, languages or protected paths, or wants to report a bug in Nexus or ask for a feature."
argument-hint: "[setup [<pack>...]|status|report]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/state.mjs" *), Bash(node "${CLAUDE_SKILL_DIR}/scripts/agent-check.mts" *), Bash(node "${CLAUDE_SKILL_DIR}/scripts/report.mts" *), Bash(node "${CLAUDE_SKILL_DIR}/scripts/setup-check.mts" *)
---

# nexus

The entry point every Nexus pack shares. Work itself happens in the pack skills (`/nexus:dev` for code changes); this skill keeps what they have in common.

**Language.** Read `language.conversation` in `.nexus/project.yaml` first and write every reply, report and question to the user in that language (otherwise the language the user writes in), using the polite form where the language has one, even while this skill, its workflows and the tool output are in English. Code, commands, paths, identifiers and quoted text stay as written. Documents, commits and comments follow `language.docs`, `language.commits` and `language.comments`.

```
/nexus setup        (Claude Code)
$nexus setup        (Codex)
/nexus report       (Claude Code)
$nexus report       (Codex)
```

## Routes

| First word | Does | Read |
| --- | --- | --- |
| `setup` | Detect and confirm the shared settings, write `.nexus/project.yaml` after approval, offer the Nexus output style (skill folders only) and status line (under the plugin only on request), then set up the picked packs (`setup dev qa` names them) with one preview and one approval | `workflows/setup.md` |
| `status` or nothing | Show the installed packs, their settings files, name clashes, work in progress, and what to run next | `workflows/status.md` |
| `report` | File a bug report or a feature request on `vogle/nexus`: draft it, hide private paths, names and keys, look for an open issue about the same error, show the whole text and post it only after the user's yes | `workflows/report.md` |
| (anything else) | Run `status`, then name the pack skill that fits the request | `workflows/status.md` |

Read only the workflow file of the chosen route, plus the references it names; `setup` also reads the `workflows/setup.md` of each picked pack.

## Shared settings

`.nexus/project.yaml` (format: `references/project-schema.json`) holds what every pack reads:

| Setting | Used for |
| --- | --- |
| `purpose` | what the project is for, in the user's words |
| `language.conversation`, `.docs`, `.commits`, `.comments` | the language of replies, documents, commit and PR text, code comments |
| `protected` | paths no Nexus skill changes or commits without asking; in the Claude Code plugin, the guard hook also asks before an edit to them (`references/guard.md`) |
| `output_style` | whether the Nexus output style is installed in Claude Code (skill folders only; the Claude Code plugin applies it itself) |
| `attribution` | whether setup set Claude Code's commit and pull request attribution (`set`), or the user kept the default (`declined`); Claude Code only |

Only `/nexus setup` writes this file, with one exception: `/nexus:dev setup` moves dev keys out of it once when it finds the layout of an older Nexus. Each pack keeps its own settings in `.nexus/<pack>.yaml` and writes only that file, apart from local files under `.nexus/.local/` (session state, run records) that are never committed. `/nexus setup` writes a pack's file only by following that pack's setup workflow, after one approval. The packs and their files are listed in `references/packs.md`.

Precedence: the user's request in this session > `CLAUDE.md` / `AGENTS.md` / `CONTRIBUTING.md` / `REVIEW.md` > the `.nexus` files > the defaults in the skills.

## Session state

Packs record what they are doing in this session with `scripts/state.mjs` (`references/state.md`); the Nexus status line and `status` read it. In this skill's workflows, `<state> <command>` means `node "${CLAUDE_SKILL_DIR}/scripts/state.mjs" <command> --project "${CLAUDE_PROJECT_DIR}"`, followed by `--data "${CLAUDE_PLUGIN_DATA}"` for `install-statusline`, and this session's id is `${CLAUDE_SESSION_ID}`, which can be stale after a resume or fork: `state.mjs` then uses the live id itself, and `list` marks that session's row `this_session: true` (`references/state.md`). Codex leaves these unfilled: skip the state parts there.

## How Nexus is installed

This skill runs from the Claude Code plugin `nexus` when `${CLAUDE_PLUGIN_ROOT}` here is a path, and, in Claude Code, from skill folders (`npx skills`, or links) when it is left as written. Codex never fills it in, so in Codex it says nothing; `workflows/status.md` step 1 tells a Codex plugin from skill folders by where this skill was loaded from. Under the plugin, every pack in `references/packs.md` whose entry skill has a folder in the plugin's `skills/` is installed, and the plugin's data folder is `${CLAUDE_PLUGIN_DATA}`.

## Report

`/nexus report` files a bug report or a feature request on the public repository `vogle/nexus`. In this skill's workflows, `<report>` means `node "${CLAUDE_SKILL_DIR}/scripts/report.mts"`. Its modes (`redact`, `fingerprint`, `duplicates`, `link`; the usage is in the script's header) only read the files they are given and print: the script writes nothing, makes no network call and posts nothing. `duplicates` compares the marker of an open issue's body itself and prints only the number and URL of a match, so the title and the body of an issue of `vogle/nexus` never reach the conversation. The posting is `gh` in `workflows/report.md`, after the user's yes. The draft format is `references/issue-format.md`. Any workflow of any pack offers `/nexus report` only for a failure Nexus did not plan for (a script crash, a usage error from a Nexus script, a missing Nexus file), never for a planned result such as a failing test.

## Presentation

Follow `references/output-style.md`. Every Nexus pack reads the same file from this skill's folder.

The writing rules for Korean, Japanese and English are in `references/writing/` (`ko.md`, `ja.md`, `en.md`). `scripts/prose-check.mts --lang <ko|ja|en> [--json] [file...]` checks a text against them (stdin when no file is given); exit 1 means a `hard` finding or a `count` pattern past its threshold, 2 a bad call.

## Installed agent copies

On a skill-folder install each pack's setup copies its generated agent files into the project (`.claude/agents/`, `.codex/agents/`), and the copies fall behind when the skill updates. `scripts/agent-check.mts <project> [--host <claude|codex>] [--json] [--fail-on-older]` compares each generated file of every pack folder next to this skill with the project's copy and prints its state: `missing`, `up to date`, `older version`, `newer version`, `edited`, `no marker` or `unreadable`. A host whose agent folder does not exist in the project is skipped and named at the end of the count line; `--host` limits the check to one host. It writes nothing and exits 0 whatever the states (1 with `--fail-on-older` when a copy is `older version`, 2 for a bad call).

In this skill's workflows, `<agent-check>` means `node "${CLAUDE_SKILL_DIR}/scripts/agent-check.mts" "${CLAUDE_PROJECT_DIR}"` (in Codex, the project folder in place of `${CLAUDE_PROJECT_DIR}`). Claude Code fills in `${CLAUDE_PROJECT_DIR}` in `SKILL.md` only, and a shell can inherit another value for it, so a workflow never writes the variable itself. `workflows/status.md` runs it, and each pack's `references/agent-contract.md` has the parent run the check in the pack's own `SKILL.md` once before the first handoff of a session.

## Setup check

`scripts/setup-check.mts status <project> [--json]` prints one line for each pack of `references/packs.md`: whether it is installed, its setup need, and whether its settings file is `missing`, `saved`, lacks keys of the pack's template (`new-keys`) or is `unreadable`. It writes nothing and exits 0, or 2 when the project path is not a folder or the catalog cannot be read. Its `news` mode is what the pack skills run with the first tool call of a stage, and what `workflows/setup.md` runs once before it sets up packs.

In this skill's workflows, `<setup-check>` means `node "${CLAUDE_SKILL_DIR}/scripts/setup-check.mts" status "${CLAUDE_PROJECT_DIR}"`. As with `<agent-check>`, a workflow never writes the variable itself. `workflows/status.md` and `workflows/setup.md` run it.

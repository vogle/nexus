<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# setup

Create or update `.nexus/dev.yaml`, the settings the other dev stages read. Detect what the project already shows, confirm it with the user, ask only what cannot be read, and write nothing before the user approves the preview. The settings every Nexus pack shares (purpose, language, protected paths, the output style) are in `.nexus/project.yaml`, which `/nexus setup` writes.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:dev setup` (Claude Code) or `$nexus:dev setup` (Codex).
- Another stage found no `.nexus/dev.yaml` and the user chose to set it up.
- Run it again whenever a command or the git flow changes.

## Steps

0. **Shared settings.** If `.nexus/project.yaml` is missing, say so. The `nexus` skill is installed when `workflows/status.md` exists in the `nexus` skill folder (`SKILL.md` → The core skill); a `nexus` folder without that file is the dev workflow of an older Nexus, so treat `nexus` as not installed. When it is installed, offer: run `/nexus setup` first (recommended), or go on with the defaults. When it is not, show `npx skills add vogle/nexus --skill nexus -a claude-code -a codex` and go on with the defaults (`SKILL.md` → Project settings).

1. **Read the current file.** If `.nexus/dev.yaml` exists, load it. Its values are the starting point and are shown as `saved`, never asked again unless the user marks them wrong.
   **Older layout.** If `.nexus/project.yaml` holds dev keys (`commands`, `method`, `git`, `commits`, `specs_dir`, `plans_dir`, `versioning`, `agents`, `templates`, `review_blocks`; an older Nexus wrote everything to one file), move them out before anything else:
   - rename the roles `agents.planner` → `agents.slicer` and `agents.docs` → `agents.documenter`, and the matching `decisions` keys (`agents.planner.…` → `agents.slicer.…`);
   - `.nexus/dev.yaml` missing: the keys and their `decisions` entries become its content;
   - `.nexus/dev.yaml` present: show each key whose value differs from the one in `.nexus/dev.yaml`, side by side, and ask which to keep (the `.nexus/dev.yaml` value is recommended); keys it lacks are added;
   - remove the moved keys and their `decisions` entries from `.nexus/project.yaml`, and leave every other key there.
   Show both files as diffs and write them only after approval; then continue with step 2 using the result as `saved`. If the user declines, stop: a later `/nexus setup` cannot run while the dev keys stay in `.nexus/project.yaml`. This move is the only time this stage writes `.nexus/project.yaml`.

2. **Detect.** Read, do not run anything that changes the tree:
   - manifests: `package.json` (scripts, `packageManager`, lock file → npm / pnpm / yarn / bun), `Cargo.toml`, `pyproject.toml`, `go.mod`, `build.gradle*`, `pom.xml`, `Makefile`, `justfile`;
   - CI: `.github/workflows/*.yml` and similar; a command CI runs is the preferred candidate;
   - git: `git symbolic-ref refs/remotes/origin/HEAD` or the current branch for `default_branch`; `git log -20 --format=%s` for the commit style; `git tag --sort=-v:refname | head` for the versioning scheme;
   - instruction files: `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` (they may name commands and rules);
   - settings left by another agent kit: when the project has a folder listed in `references/imports.md`, read that file and take the values it maps;
   - an existing specs folder (`docs/specs`, `specs`, or one named in `references/imports.md`);
   - Node version: run `node --version`. Below 22.18, or when `node` is not found, tell the user once that the check scripts (`.mts`) need Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. The hooks and the status line keep working on older Node. Then go on with setup.
   - aislop, the code check: found when `command -v aislop` succeeds or `aislop` is in `dependencies` or `devDependencies` in `package.json`. Only whether it was found, and whether it is on `PATH` or only in `package.json`, is recorded.
   Record for each value where it came from, as `file:line` when there is a line (`from: package.json:12 scripts.test`). A command comes from the project's own declaration first (a CI step, a manifest script, a Makefile or justfile target, an instruction file); a tool's usual default only when its config file or lockfile is present; otherwise it stays `null`.

3. **Confirm in one table.** Show every setting with its value and source (`saved`, `detected`, `default`):

   | Setting | Value | Source |
   | --- | --- | --- |
   | test | `pnpm test` | detected: package.json |
   | ... | | |

   Ask one question: all correct (recommended), or change some. In the question, list the settings one per line as the output style's Questions section shows (`references/output-style.md` in the `nexus` skill folder), not in one sentence. Ask follow-ups only for the rows the user names. Do not ask about rows that are only defaults unless the user names them.

4. **Ask what cannot be read.** At most two rounds of three questions or fewer, through the host's question tool when it has one, otherwise as numbered choices in the conversation. When step 2 found aislop, one of those questions offers to add `AISLOP_NO_TELEMETRY=1 AISLOP_NO_HISTORY=1 DO_NOT_TRACK=1 aislop scan --changes --json` to `commands.lint`: as `<lint> && AISLOP_NO_TELEMETRY=1 AISLOP_NO_HISTORY=1 DO_NOT_TRACK=1 aislop scan --changes --json` when `commands.lint` is set, alone when it is `null`. When aislop is found only in `package.json` (not on `PATH`), write `npx --no-install aislop` in place of `aislop`: `AISLOP_NO_TELEMETRY=1 AISLOP_NO_HISTORY=1 DO_NOT_TRACK=1 npx --no-install aislop scan --changes --json`, which never downloads it. Say that with those settings the run sends no usage data, makes no update check and writes nothing in the repository or under `~/.aislop`. Write it only after approval (step 7 shows it in the diff); when the user agrees, record `decisions.commands.lint` as `source: user`, and when they decline, leave `commands.lint` as it was. When aislop is not found, say nothing about it; only if the user asks about checks for AI-written code, say once that aislop exists, and that setup does not install it. Leave the safety default `review_blocks` as in the template unless the user asks to change it. Leave `review.other_host` `false` unless the user asks. When they turn it on, say that it runs only when neither the reviewer agent nor a general subagent can, and that the review package and every file the reviewer reads then go to the other host's service: the reviewer can read any file in the checkout, protected ones included, and a read-only run does not stop that. When the user brings an entry that finish proposed (finish step 8), add it as given, or for a merge replace the entry it overlaps with the new wording, and record `decisions.review_blocks` as `source: user`. Ask `approvals.plan`, `git.commit` and `git.push` unless they are saved, with `ask` recommended; say in one line what `auto` gives up (for `approvals.plan`, build starts without your look at a standard plan; for the git settings, no last look at the message and the file list, and a pushed commit is hard to take back).

5. **Build the file.** Start from `references/dev-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected`, `user`, `default`), `from` for detected values, and `at` (today, from `date +%F`). Keep the template's comments.

6. **Check it** against `references/dev-schema.json` before showing it: required keys present, enum values allowed, paths relative, no unknown keys. If a validator is available (`npx --yes ajv-cli validate`, `uvx check-jsonschema`), run it; otherwise check by reading and say so.

7. **Preview and approve.** New file: show it in full. Existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Ask: write it (recommended), change an answer, or stop.

8. **Write** `.nexus/dev.yaml` after approval, read it back, and report what the read shows.

9. **Agents (optional).** The roles are in `references/agent-contract.md`. For the host you run in, skip every role whose `agents.<role>.<host>.install` is `declined`.
    **Plugin install** (`SKILL.md` → The core skill: this skill runs from the plugin): the plugin already ships the Claude Code agents as `nexus:dev-<role>`, so skip the Claude Code row below and leave `agents.<role>.claude.install` unset (the plugin's agents need no record); when `.nexus/dev.yaml` already says `installed` for a role, show removing that value as a diff with the rest of step 9. If project copies of the six agents exist (`.claude/agents/dev-<role>.md` for the roles in `references/agent-contract.md`, each with the `nexus-agent` marker line; leave any other `dev-*.md` alone), list them and offer to delete them (the plugin agents are used first; the copies only confuse), deleting only after the user's yes. The Codex row still applies. Compare each generated file with the installed one:

    | Host | Generated file in the skill | Installed file |
    | --- | --- | --- |
    | Claude Code | `references/agents/claude/dev-<role>.md` | `.claude/agents/dev-<role>.md` |
    | Codex | `references/agents/codex/dev-<role>.toml` | `.codex/agents/dev-<role>.toml` |

    Show one table: role, what it does, state (`missing`, `up to date`, `older version`, `edited`). Offer the missing and older ones in one question: install all (recommended), pick some, or none. An `edited` file is shown as a diff and replaced only when the user says so. In Codex, say before asking that a Codex agent file cannot enforce read-only (the agent inherits the session's sandbox), so the read-only roles are kept read-only by their instructions only.
    On yes, copy each file byte for byte and read it back. Then show each installed role's default model and effort for this host (the table in `references/agent-contract.md` → Model) and ask once for all of them: keep the defaults (recommended), or change some roles. Record `agents.<role>.<host>.install` (`installed` or `declined`) in `.nexus/dev.yaml`, and `model` / `effort` only for values the user changed, shown as a diff first. Never edit the installed agent file to change a model; the settings file overrides it when the agent starts. Claude Code loads new agent files at the next start or after `/agents`; say so.
    Agent files from an older Nexus (`.claude/agents/nexus-<role>.md`, `.codex/agents/nexus-<role>.toml`, with roles `planner` and `docs` now named `slicer` and `documenter`) are replaced by the `dev-<role>` files: list them and offer to delete them once their replacements are installed.

10. **Templates (optional).** Look for commit and pull request templates in the order `finish` uses (`templates.*`, `.nexus/templates/`, the repository's own). Report what was found. When none exists for commits or pull requests, offer to copy `references/templates/commit.example.md` / `pr.example.md` to `.nexus/templates/commit.md` / `pr.md` for the user to edit; those files are the user's from then on and setup never overwrites them. Record a path in `templates` only when the user keeps a template somewhere else.

11. **Report.** One table of the saved values, then:
   - the file is meant to be committed (finish can include it in the next commit);
   - `/nexus setup` sets up several packs in one go;
   - if `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there, and never edit them yourself;
   - commands that were not found are `null`; build will report those levels as `not_run`;
   - when the Node check found an old version, repeat the upgrade advice in one line;
   - when Codex agents are installed: Codex reads `.codex/agents/` only in a trusted project, so in an untrusted one no `dev-*` agent appears and the stages use their fallback; tell the user to trust the project when Codex asks (`codex exec` takes `--trust`);
   - in Claude Code a personal skill installed in `~/.claude/skills/nexus-dev/` runs instead of this one: name it when it exists and its `SKILL.md` differs from this skill's (the same file there is a global install of this skill, not a clash).

## Never

- Write any file other than `.nexus/dev.yaml` and, each after its own approval: `.nexus/project.yaml` (only the older-layout move in step 1), `.claude/agents/dev-*.md` or `.codex/agents/dev-*.toml`, the removal of the older `nexus-*` agent files, and under a plugin install the removal of the project copies `.claude/agents/dev-<role>.md` (step 9), and `.nexus/templates/*.md` when they do not exist yet (step 10).
- Edit `.codex/config.toml`, any `settings*.json`, `CLAUDE.md` or `AGENTS.md`.
- Run install, build or test commands during setup; detection only reads.
- Install or upgrade Node. The version check only reads; the user upgrades it.
- Put secrets, tokens or absolute home paths into the file.

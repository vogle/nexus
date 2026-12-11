<!-- Interview and plan-then-apply flow adapted from MoAI-ADK v4 (skills/moai/workflows/project.md, references/internal/interview.md; Apache-2.0). See THIRD_PARTY_NOTICES. -->

# setup

Create or update `.nexus/project.yaml`, the settings the other stages read. Detect what the project already shows, confirm it with the user, ask only what cannot be read, and write nothing before the user approves the preview.

## When

- `/nexus setup` (Claude Code) or `$nexus setup` (Codex).
- Another stage found no `.nexus/project.yaml` and the user chose to set it up.
- Run it again whenever a command, the git flow or a language changes.

## Steps

1. **Read the current file.** If `.nexus/project.yaml` exists, load it. Its values are the starting point and are shown as `saved`, never asked again unless the user marks them wrong.

2. **Detect.** Read, do not run anything that changes the tree:
   - manifests: `package.json` (scripts, `packageManager`, lock file → npm / pnpm / yarn / bun), `Cargo.toml`, `pyproject.toml`, `go.mod`, `build.gradle*`, `pom.xml`, `Makefile`, `justfile`;
   - CI: `.github/workflows/*.yml` and similar; a command CI runs is the preferred candidate;
   - git: `git symbolic-ref refs/remotes/origin/HEAD` or the current branch for `default_branch`; `git log -20 --format=%s` for the commit style; `git tag --sort=-v:refname | head` for the versioning scheme;
   - instruction files: `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` (they may name commands, languages and rules);
   - settings left by another agent kit: when the project has a folder listed in `references/imports.md`, read that file and take the values it maps;
   - an existing specs folder (`docs/specs`, `specs`, or one named in `references/imports.md`).
   Record for each value where it came from (`from: package.json scripts.test`).

3. **Confirm in one table.** Show every setting with its value and source (`saved`, `detected`, `default`):

   | Setting | Value | Source |
   | --- | --- | --- |
   | test | `pnpm test` | detected: package.json |
   | ... | | |

   Ask one question: all correct (recommended), or change some. Ask follow-ups only for the rows the user names. Do not ask about rows that are only defaults unless the user names them.

4. **Ask what cannot be read.** At most two rounds of three questions or fewer, through the host's question tool when it has one, otherwise as numbered choices in the conversation:
   - `purpose`, when not saved: the user types it in their own words. Offer "Type it myself" and "Decide later"; never draft it from the README.
   - `language`, when not saved: conversation, docs, commits, comments. Suggest the detected or conversation language first.
   Leave the safety defaults (`review_blocks`, `protected`) as in the template unless the user asks to change them.

5. **Build the file.** Start from `references/project-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected`, `user`, `default`), `from` for detected values, and `at` (today, from `date +%F`). Keep the template's comments.

6. **Check it** against `references/project-schema.json` before showing it: required keys present, enum values allowed, paths relative, no unknown keys. If a validator is available (`npx --yes ajv-cli validate`, `uvx check-jsonschema`), run it; otherwise check by reading and say so.

7. **Preview and approve.** New file: show it in full. Existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Ask: write it (recommended), change an answer, or stop.

8. **Write** `.nexus/project.yaml` after approval, read it back, and report what the read shows.

9. **Output style (Claude Code only, optional).** Skip this step in Codex, and when `output_style` is `declined` in the saved file. Otherwise compare `references/output-style.md` with `.claude/output-styles/Nexus.md`:
   - missing: offer to install it. Explain in one line that it applies the Nexus banner, progress board and voice to every reply in Claude Code, not only inside `/nexus`.
   - present and identical: say it is up to date and ask nothing.
   - present and different: show the diff and ask: update it (recommended when the user has not edited it), keep theirs, or stop.
   On yes, copy the file byte for byte to `.claude/output-styles/Nexus.md` and read it back. Never edit any `settings*.json`: tell the user to run `/output-style Nexus` (it saves the choice to `.claude/settings.local.json`) and to restart Claude Code if the style does not appear. If another output style is selected now (`outputStyle` in `.claude/settings.json`, `.claude/settings.local.json` or `~/.claude/settings.json`), name it so the user can decide. Record the answer as `output_style: installed` or `declined` in `.nexus/project.yaml` (show it as a one-line diff before writing).

10. **Agents (optional).** The roles are in `references/agent-contract.md`. For the host you run in, skip every role whose `agents.<role>.<host>.install` is `declined`. Compare each generated file with the installed one:

    | Host | Generated file in the skill | Installed file |
    | --- | --- | --- |
    | Claude Code | `references/agents/claude/nexus-<role>.md` | `.claude/agents/nexus-<role>.md` |
    | Codex | `references/agents/codex/nexus-<role>.toml` | `.codex/agents/nexus-<role>.toml` |

    Show one table: role, what it does, state (`missing`, `up to date`, `older version`, `edited`). Offer the missing and older ones in one question: install all (recommended), pick some, or none. An `edited` file is shown as a diff and replaced only when the user says so. In Codex, say before asking that a Codex agent file cannot enforce read-only (the agent inherits the session's sandbox), so the read-only roles are kept read-only by their instructions only.
    On yes, copy each file byte for byte and read it back. Then show each installed role's default model and effort for this host (the table in `references/agent-contract.md` → Model) and ask once for all of them: keep the defaults (recommended), or change some roles. Record `agents.<role>.<host>.install` (`installed` or `declined`) in `.nexus/project.yaml`, and `model` / `effort` only for values the user changed, shown as a diff first. Never edit the installed agent file to change a model; the project file overrides it when the agent starts. Claude Code loads new agent files at the next start or after `/agents`; say so.

11. **Templates (optional).** Look for commit and pull request templates in the order `finish` uses (`templates.*`, `.nexus/templates/`, the repository's own). Report what was found. When none exists for commits or pull requests, offer to copy `references/templates/commit.example.md` / `pr.example.md` to `.nexus/templates/commit.md` / `pr.md` for the user to edit; those files are the user's from then on and setup never overwrites them. Record a path in `templates` only when the user keeps a template somewhere else.

12. **Report.** One table of the saved values, then:
   - the file is meant to be committed (finish can include it in the next commit);
   - if `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there, and never edit them yourself;
   - commands that were not found are `null`; build will report those levels as `not_run`.

## Never

- Write any file other than `.nexus/project.yaml` and, each after its own approval: `.claude/output-styles/Nexus.md` (step 9), `.claude/agents/nexus-*.md` or `.codex/agents/nexus-*.toml` (step 10), and `.nexus/templates/*.md` when they do not exist yet (step 11).
- Edit `.codex/config.toml`, any `settings*.json`, `CLAUDE.md` or `AGENTS.md`.
- Run install, build or test commands during setup; detection only reads.
- Put secrets, tokens or absolute home paths into the file.

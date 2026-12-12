<!-- Interview and plan-then-apply flow adapted from MoAI-ADK v4 (skills/moai/workflows/project.md, references/internal/interview.md; Apache-2.0). See THIRD_PARTY_NOTICES. -->

# setup

Create or update `.nexus/project.yaml`, the settings every Nexus pack shares. Detect what the project already shows, confirm it with the user, ask only what cannot be read, and write nothing before the user approves the preview. Each pack's own settings are set by that pack's setup (`/nexus:dev setup` for `.nexus/dev.yaml`).

## When

- `/nexus setup` (Claude Code) or `$nexus setup` (Codex).
- A pack skill found no `.nexus/project.yaml` and the user chose to set it up.
- Run it again whenever a language or the protected paths change.

## Steps

1. **Read the current file.** If `.nexus/project.yaml` exists, load it. Its values are the starting point and are shown as `saved`, never asked again unless the user marks them wrong. If it also holds keys of a pack's file (an older Nexus wrote everything to one file; the keys are listed in `workflows/status.md` step 2):
   - the `nexus:dev` skill (folder `nexus-dev`) is installed: stop and tell the user to run `/nexus:dev setup` first, which moves them to `.nexus/dev.yaml`;
   - it is not: offer to install it (show the line from `references/packs.md`) and stop, or to drop those keys from `.nexus/project.yaml` because no installed pack reads them (show the removal as a diff; drop them only after approval), or to stop.

2. **Detect.** Read, do not run anything that changes the tree:
   - the language the user writes in this conversation;
   - instruction files: `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` (they may name languages and paths that must not be touched);
   - settings left by another agent kit: when the project has a folder listed in `references/imports.md`, read that file and take the values it maps.
   Record for each value where it came from (`from: AGENTS.md`).

3. **Confirm in one table.** Show every setting with its value and source (`saved`, `detected`, `default`). Ask one question: all correct (recommended), or change some. In the question, list the settings one per line as `references/output-style.md` → Questions shows, not in one sentence. Ask follow-ups only for the rows the user names.

4. **Ask what cannot be read.** One round of at most two questions, through the host's question tool when it has one, otherwise as numbered choices:
   - `purpose`, when not saved: the user types it in their own words. Offer "Type it myself" and "Decide later"; never draft it from the README.
   - `language`, when not saved: conversation, docs, commits, comments. Suggest the detected or conversation language first.
   Leave `protected` as in the template unless the user asks to change it.

5. **Build and check the file.** Start from `references/project-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected`, `user`, `default`), `from` for detected values, and `at` (today, from `date +%F`). Keep the template's comments. Check it against `references/project-schema.json`: required keys present, enum values allowed, no unknown keys. If a validator is available (`npx --yes ajv-cli validate`, `uvx check-jsonschema`), run it; otherwise check by reading and say so.

6. **Preview and approve.** New file: show it in full. Existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Ask: write it (recommended), change an answer, or stop.

7. **Write** `.nexus/project.yaml` after approval, read it back, and report what the read shows.

8. **Output style (Claude Code only, optional).** Skip this step in Codex, and when `output_style` is `declined`. Under the Claude Code plugin (`SKILL.md` → How Nexus is installed), skip it too: the plugin applies its style `nexus:Nexus` to every reply already. Say so in one line, and if `.claude/output-styles/Nexus.md` exists, say the copy is no longer needed and the user may delete it; do not delete it. With skill folders, Nexus does not need it either: every Nexus pack skill already follows `references/output-style.md` while it runs, in both hosts. Installed and selected, it applies the same banner, board and voice to every reply in the project, outside Nexus skills too, in place of the output style selected now. Compare `references/output-style.md` with `.claude/output-styles/Nexus.md`:
   - missing: say in two lines that Nexus does not need it and what installing it changes, name the output style selected now (`outputStyle` in `.claude/settings.local.json`, `.claude/settings.json` or `~/.claude/settings.json`, the first one found), and ask: no (recommended), or install it.
   - present and identical: say it is up to date and ask nothing.
   - present and different: show the diff and ask: update it (recommended when the user has not edited it), keep theirs, or stop.
   On install, copy the file byte for byte to `.claude/output-styles/Nexus.md` and read it back. Never edit any `settings*.json`. Claude Code lists style files only when a session starts, so tell the user to restart it (`claude --continue` resumes this conversation) and then run `/output-style Nexus`, which saves the choice to `.claude/settings.local.json`. Record the answer as `output_style: installed` or `declined` (show it as a one-line diff before writing).

9. **Status line (Claude Code only, optional).** Skip this step in Codex, and when `node` is not found (`command -v node`; say why). The Nexus status line keeps the status line in use now and adds one line under it, only while a Nexus pack is working in this session (`references/state.md`):

   | Icons | Looks like | Needs |
   | --- | --- | --- |
   | `emoji` | `🧭 DEV · BUILD · Add payment retries · 2/5 slices · ✅` | nothing; works in any terminal |
   | `nerd` | `󰆌 DEV · BUILD · Add payment retries · 2/5 slices · 󰄬` (check in green, 󰅖 red, 󰔟 yellow) | a Nerd Font in the terminal; matches a status line that already uses one |

   Run `<state> install-statusline --dry-run` (`<state>` as `SKILL.md` defines it) and read its `action`:
   - `already-installed`: say so and which `icons` it uses. Ask nothing more, except under a plugin install (`SKILL.md` → How Nexus is installed): when the installed command's `S=` path is not inside the plugin data folder that `SKILL.md` names, it was installed from skill folders and will not follow plugin updates: offer to reinstall it (`<state> uninstall-statusline`, then `<state> install-statusline --icons <the same set>`). When the user asks to remove it, run `<state> uninstall-statusline --dry-run`, show the result, and on yes run it without `--dry-run`. When the user asks for the other icons, run `<state> install-statusline --icons <set>` (`icons-changed`).
   - `install`: show the status line it would wrap (`wraps`, set in `wraps_from`, or none), not the whole new command. When the result has `settings_target`, `.claude/settings.local.json` (or the `.claude` folder) is a symlink: name the file that will really change. When `outside_project` is true, the script refuses to write there unless it gets `--allow-outside`: ask whether that file is the user's own (a dotfile setup), and add `--allow-outside` to the install command only on yes. Say that the setting is personal (`.claude/settings.local.json`, not committed); that it wins over the project and user status lines but runs their command unchanged first; that the added line costs a few milliseconds per refresh and needs only `sh` (no Node, no Python); that it keeps the wrapped setting inside itself, so removing it restores the original; and that if the `nexus` skill disappears the wrapped status line shows alone. Then ask one question with three choices, the `suggested_icons` set first and marked recommended (it is `nerd` when the wrapped status line already draws Nerd Font glyphs): add it with `nerd` icons, add it with `emoji` icons, or no. Show both lines of the table above so the user sees the difference.
   On yes, run `<state> install-statusline --icons <set>` and read `.claude/settings.local.json` back. If `git check-ignore -q .claude/settings.local.json` fails, say the file is not ignored by git and offer the `.gitignore` line; do not edit `.gitignore`. Tell the user the Nexus line appears once a pack stage runs (`/nexus:dev plan …`). When the script exits 1 (a settings file is not valid JSON), it wrote nothing: show its message.

10. **Report.** One table of the saved values, then:
   - the file is meant to be committed;
   - if `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there, and never edit them yourself;
   - the next step from `workflows/status.md` step 5 (usually the setup of each installed pack, such as `/nexus:dev setup`).

## Never

- Write any file other than `.nexus/project.yaml` and, each after its own approval, `.claude/output-styles/Nexus.md` (step 8) and what `state.mjs install-statusline` or `uninstall-statusline` writes (step 9: only the `statusLine` key of `.claude/settings.local.json`).
- Write a pack's settings file (`.nexus/<pack>.yaml`); that pack's setup owns it.
- Edit `.codex/config.toml`, `CLAUDE.md`, `AGENTS.md`, or any `settings*.json` other than through `state.mjs` in step 9.
- Put secrets, tokens or absolute home paths into the file.

<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# setup

Create or update `.nexus/project.yaml`, the settings every Nexus pack shares. Detect what the project already shows, confirm it with the user, ask only what cannot be read, and write nothing before the user approves the preview. Each pack's own settings are set by that pack's setup (`/nexus:dev setup` for `.nexus/dev.yaml`); this workflow also runs those setups for several packs at once (**Packs** below).

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus setup` (Claude Code) or `$nexus setup` (Codex).
- `/nexus setup dev qa` sets up those packs after the shared settings.
- A pack skill found no `.nexus/project.yaml` and the user chose to set it up.
- Run it again whenever a language or the protected paths change.

## Steps

1. **Read the current file.** If `.nexus/project.yaml` exists, load it. Its values are the starting point and are shown as `saved`, never asked again unless the user marks them wrong. If it also holds keys of a pack's file (an older Nexus wrote everything to one file; the keys are listed in `workflows/status.md` step 2):
   - the `nexus:dev` skill (folder `nexus-dev`) is installed: stop and tell the user to run `/nexus:dev setup` first, which moves them to `.nexus/dev.yaml`;
   - it is not: offer to install it (show the line from `references/packs.md`) and stop, or to drop those keys from `.nexus/project.yaml` because no installed pack reads them (show the removal as a diff; drop them only after approval), or to stop.

2. **Detect.** Read, do not run anything that changes the tree:
   - the language the user writes in this conversation;
   - instruction files: `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` (they may name languages and paths that must not be touched);
   - settings left by another agent kit: when the project has a folder listed in `references/imports.md`, read that file and take the values it maps;
   - Node version: run `node --version`. Below 22.18, or when `node` is not found, tell the user once that the check scripts (`.mts`) need Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. The hooks and the status line keep working on older Node. Then go on with setup.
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

9. **Status line (Claude Code only, optional).** Skip this step in Codex, and when `node` is not found (`command -v node`; say why).

   **Under the Claude Code plugin** (`SKILL.md` → How Nexus is installed), offer it only when the user asks for it: the plugin already draws the Nexus stage and the running agents above the prompt (a recent Claude Code; `ctrl+x ctrl+a` folds and shows them). Say so in one line and run `<state> install-statusline --dry-run`. When the user did not ask for the status line and the `action` is not `already-installed`, end the step there. Otherwise go on below, and say that the stage line above the prompt stays hidden while the Nexus status line is installed.

   The Nexus status line keeps the status line in use now and adds one line under it, only while a Nexus pack is working in this session (`references/state.md`):

   | Icons | Looks like | Needs |
   | --- | --- | --- |
   | `emoji` | `🧭 DEV · BUILD · Add payment retries · 2/5 slices · ✅` | nothing; works in any terminal |
   | `nerd` | `󰆌 DEV · BUILD · Add payment retries · 2/5 slices · 󰄬` (check in green, 󰅖 red, 󰔟 yellow) | a Nerd Font in the terminal; matches a status line that already uses one |

   Run `<state> install-statusline --dry-run` (`<state>` as `SKILL.md` defines it) and read its `action`:
   - `already-installed`: say so and which `icons` it uses. Ask nothing more, except under a plugin install (`SKILL.md` → How Nexus is installed): when the installed command's `S=` path is not inside the plugin data folder that `SKILL.md` names, it was installed from skill folders and will not follow plugin updates: offer to reinstall it (`<state> uninstall-statusline`, then `<state> install-statusline --icons <the same set>`). When the user asks to remove it, run `<state> uninstall-statusline --dry-run`, show the result, and on yes run it without `--dry-run`. When the user asks for the other icons, run `<state> install-statusline --icons <set>` (`icons-changed`).
   - `install`: show the status line it would wrap (`wraps`, set in `wraps_from`, or none), not the whole new command. When the result has `settings_target`, `.claude/settings.local.json` (or the `.claude` folder) is a symlink: name the file that will really change. When `outside_project` is true, the script refuses to write there unless it gets `--allow-outside`: ask whether that file is the user's own (a dotfile setup), and add `--allow-outside` to the install command only on yes. Say that the setting is personal (`.claude/settings.local.json`, not committed); that it wins over the project and user status lines but runs their command unchanged first; that the added line costs a few milliseconds per refresh and needs only `sh` (no Node, no Python); that it keeps the wrapped setting inside itself, so removing it restores the original; and that if the `nexus` skill disappears the wrapped status line shows alone. Then ask one question with three choices, the `suggested_icons` set first and marked recommended (it is `nerd` when the wrapped status line already draws Nerd Font glyphs): add it with `nerd` icons, add it with `emoji` icons, or no. Show both lines of the table above so the user sees the difference.
   On yes, run `<state> install-statusline --icons <set>` and read `.claude/settings.local.json` back. If `git check-ignore -q .claude/settings.local.json` fails, say the file is not ignored by git and offer the `.gitignore` line; do not edit `.gitignore`. Tell the user the Nexus line appears once a pack stage runs (`/nexus:dev plan …`). When the script exits 1 (a settings file is not valid JSON), it wrote nothing: show its message.

10. **Commit attribution (Claude Code only, optional).** Skip this step in Codex, when `node` is not found, and when `attribution` is `declined`. Claude Code adds its own text to commits (a `Co-Authored-By` trailer) and to pull request bodies, and a claude.ai session link in cloud and Remote Control sessions; its `attribution` setting changes or hides them. Run `<state> attribution` and read `current` (the `attribution` value in the local, project and user settings, `null` where unset) and `legacy` (the deprecated `includeCoAuthoredBy` in the same files):
   - `attribution` set in any file, or `legacy` `false` in any: say which file sets what, ask nothing, and record nothing. When the user asks to change it, go on as below. With `legacy` `false`, say that custom text for only one of the two brings Claude Code's default back for the other.
   - neither: say in one line that commits and pull requests carry Claude Code's text by default, then ask one question: keep it (recommended), hide it (the commit text, the pull request text and the session link), or use other text. For other text, ask for the commit text, the pull request text or both; a text the user leaves out keeps Claude Code's default, and an empty one hides it. For hide and for other text, then ask where: only for me (`.claude/settings.local.json`, not committed) or for the whole team (`.claude/settings.json`, committed).
   Run the command with `--dry-run` first: `--mode off`, or `--mode custom` with `--commit '<text>'`, `--pr '<text>'` or both (only the texts the user gave; write a `'` inside as `'\''`), and `--scope local` or `--scope project`. Show the change as a diff of that key, and on yes run it without `--dry-run`, then read the file back. `settings_target` and `outside_project` mean what they mean in step 9, and `--allow-outside` is added only on the same yes. When the script exits 1 (one of the three settings files is not valid JSON), it wrote nothing: show its message. A user who later wants the default back runs it with `--mode default`. Record `attribution: set` after a write, or `attribution: declined` when the user keeps the default (one-line diff before writing). Hiding the text changes only what Claude Code adds; it says nothing about who wrote the change, and a project's own rules on disclosing AI help still apply.

11. **Packs.** Set up the packs as **Packs** below says. It comes after the optional steps because steps 8 and 10 still write `.nexus/project.yaml`: the shared settings are then finished before any pack's setup reads them.

12. **Report.** One table of the saved values, then:
   - the file is meant to be committed;
   - if `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there, and never edit them yourself;
   - when the Node check found an old version, repeat the upgrade advice in one line;
   - when packs were set up: one table of the files written and not written, and for each pack the notes of its setup's Report step;
   - the next step from `workflows/status.md` step 5: `/nexus setup` only while `.nexus/project.yaml` is missing or an installed `recommended` pack is `missing`, otherwise the pack skill that fits. List each installed `required` pack other than `core` that is `missing` with the note that it needs its setup before its first use (`/nexus setup <pack>`); that alone is no reason to recommend `/nexus setup`. List each `optional` pack without settings as working with its defaults.

## Packs

Step 11: set up several packs with one question, one preview and one approval. `<setup-check>` is defined in `SKILL.md` → Setup check.

Once `.nexus/project.yaml` exists, and before step 1, run the `<setup-check>` command once with `news` in place of `status`, and show what it prints as one short notice. It records what it has seen in `.nexus/.local/seen.json` and creates that folder with a `.gitignore` that keeps it out of git, which a pack's personal file needs (`git check-ignore`). When it prints nothing or fails, go on and say nothing about it.

1. **Table.** Run `<setup-check>` and show one table: pack, installed, need, settings state, and what was detected when known. The state is `missing`, `saved`, `new-keys` with the key names, `unreadable` with the reason, or `-` for a pack that is not installed. Detected means something this session already saw that bears on a pack, such as a web app for `qa` and `ui` or a GitHub remote for `task`; leave it empty otherwise and run nothing to fill it. For `new-keys`, say in the table's note that the pack works without those keys (its defaults apply) and that some keys are names the user chooses, so skipping is fine. `unreadable` means that the narrow reader of `setup-check.mts` could not read the file (for example one with an anchor or an alias): the file may still be valid YAML and the pack may still work, and `/nexus:<pack> setup` (`/nexus setup` for `core`) reads the file itself and shows what it finds.
   The script looks only at the folders next to this skill. With skill folders, a pack it shows as `no` may be installed elsewhere: check as `workflows/status.md` step 1b does, count a pack found there as installed, and take `missing` or `saved` from whether its settings file exists. When the script cannot run (`node` missing or older than 22.18) or exits 2, build the table that way from `references/packs.md` and say that new keys were not checked.

2. **Pick.** `core` is the shared settings above and is never offered.
   - Names after the command (`/nexus setup dev qa`) pick the packs; ask no question. `core` as a name means the shared settings only. A name that is unknown or not installed: name it, skip it and go on with the others.
   - Without names, when no installed pack but `core` is `missing` or `new-keys`: say that every pack is set up, name any `unreadable` file with its reason, and ask nothing about packs.
   - Otherwise ask one question, laid out as `references/output-style.md` → Questions says: which installed packs to set up now. The host's question tool takes at most four options, so never offer one option per pack. Offer:
     - the installed packs that are `missing` and `required` or `recommended`, named in the description (recommended);
     - all installed packs that are `missing` or `new-keys`;
     - none for now.

     The user can also type pack names as free text. When the first option would name no pack, leave it out and recommend none for now. Never preselect a pack only for `new-keys`. With no pack picked, skip steps 3 to 6.

3. **Prepare** each picked pack, in the order of the catalog (`references/packs.md`). At its turn read its `workflows/setup.md` in the folder where step 1 found that pack (the `nexus-<pack>` folder next to this one, or the project or global skill folder), and do not load the others. In that file, `references/`, `scripts/`, `SKILL.md` and `${CLAUDE_SKILL_DIR}` are those of the pack's own skill folder. How Nexus is installed (the plugin or skill folders) is what the core skill's `SKILL.md` → How Nexus is installed says for this session, never what an unfilled `${CLAUDE_PLUGIN_ROOT}` in a pack file read this way suggests; so under the plugin, offer no Claude Code agent copy. Follow it for reading the current file, detection, questions, building and checking its files, and write none of the pack's settings files yet: its preview and its write wait for step 4. The pack's own limits on questions stay. Never invent a setting: what a pack's file holds comes from that pack's `workflows/setup.md`, template and schema. The `agy` terms acknowledgement of the `image` pack is asked as its own explicit yes, as the image setup has it; the approval of step 4 never gives it.

4. **Preview and approve once.** When the files of every picked pack are built and checked, show all of them in one preview: a new file in full, an existing file as its changed lines (a diff). A personal file such as `.nexus/.local/task.yaml` is shown too and named as personal (never committed). A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Above that question, list on one line each every value in the preview that widens what runs without asking, sends data to another service, or opens something on the user's screen. Name each of these when it is present:
   - `run.approvals: autonomous`;
   - a `run.permission_mode` more open than `default` (`acceptEdits` or `auto`);
   - a `run.command` other than `auto`;
   - `run.watch` set to `summary` or `panes`;
   - `review.other_host: true`;
   - `git.commit` or `git.push` set to `auto`;
   - `approvals.plan` set to `auto`;
   - `research.firecrawl: true` or `search.generalize: false`;
   - an `engine` other than `codex`;
   - `agy.terms_acknowledged: true` (this one still needs its own explicit yes, step 3);
   - a host other than `localhost` and `127.0.0.1` in the `qa` pack's `targets.*.hosts` or the `ui` pack's `hosts`;
   - an `evidence_dir` or `task_dir` that git does not ignore;
   - any value a pack's setup moves from a committed file into a personal file.

   These are examples: name a value of the same kind that is not among them too. Say that there is none, in one line, only after reading every previewed file for such values. Then ask one approval: write these files (recommended), change an answer, or stop. Without the approval, write no pack settings file. After a change, rebuild that pack's files, check them again and show the whole preview again.

5. **Write.** After the approval, write each file with the file-writing tool and read it back, in the same catalog order and under the conditions of that pack's write step (such as git ignoring a personal file, or a check command it runs on the written file). A file that such a condition holds back is reported as not written, with the reason. When a write or a read-back fails, stop: report which files were written and which were not, run no later step, and never retry silently.

6. **The rest of each setup.** Then run the steps that come after the write in each pack's setup (agents, evidence or task folder and git checks, templates), pack by pack, each with its own question exactly as that setup has it; the approval of step 4 covers none of them. Its Report step goes into step 12.

## Never

- Write any file other than `.nexus/project.yaml`, what `setup-check.mts news` records (**Packs**: `.nexus/.local/seen.json` and that folder's `.gitignore`) and, each after its own approval, `.claude/output-styles/Nexus.md` (step 8), what `state.mjs install-statusline` or `uninstall-statusline` writes (step 9: only the `statusLine` key of `.claude/settings.local.json`), what `state.mjs attribution` writes (step 10: only the `attribution` key of `.claude/settings.local.json` or `.claude/settings.json`), and what the `workflows/setup.md` of a picked pack writes, as that file says (**Packs**).
- Write a pack's settings file (`.nexus/<pack>.yaml`, or its personal file under `.nexus/.local/`) other than by following that pack's `workflows/setup.md` (Packs), after the one approval; that pack's setup owns what the file holds.
- Edit `.codex/config.toml`, `CLAUDE.md`, `AGENTS.md`, or any `settings*.json` other than through `state.mjs` in steps 9 and 10.
- Install or upgrade Node. The version check only reads; the user upgrades it.
- Put secrets, tokens or absolute home paths into the file.

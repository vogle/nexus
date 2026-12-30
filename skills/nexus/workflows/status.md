# status

Show what Nexus has in this project and what to run next. Reads only; writes nothing.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## Steps

1. **How Nexus is installed.** Read `SKILL.md` → How Nexus is installed: the Claude Code plugin, or skill folders. Also note when `.claude/settings.json`, `.claude/settings.local.json` or `~/.claude/settings.json` enables a plugin `nexus@<marketplace>` in `enabledPlugins` (the plugin then loads even when this skill runs from a skill folder), and whether project skill folders `.claude/skills/nexus*` or `.agents/skills/nexus*` exist. Show one line, such as `installed as: Claude Code plugin nexus@vogle` or `installed as: skill folders (npx skills)`. Codex never fills in `${CLAUDE_PLUGIN_ROOT}`: in Codex, look at where this skill's own `SKILL.md` was loaded from. Under the Codex plugins cache (`$CODEX_HOME/plugins/`, by default `~/.codex/plugins/`) it is `installed as: Codex plugin`; under `.agents/skills/` or `~/.agents/skills/` it is skill folders. When Codex runs it from the plugin and `.agents/skills/nexus*` or `~/.agents/skills/nexus*` folders also exist, or runs it from a folder while `$CODEX_HOME/config.toml` enables a plugin `nexus@<marketplace>`, warn as in **Twice** below.
   **Twice**: in Claude Code, when Nexus is installed as the plugin (this skill runs from it, or a settings file above enables it) and the project or `~/.claude/skills/` also has `nexus` or `nexus-<pack>` skill folders (in Codex, the same with the Codex plugin and `.agents/skills/` or `~/.agents/skills/`), warn that the host shows the skills twice, name those folders, and recommend removing them (`npx skills remove …`, or deleting the links); never remove them yourself.

1b. **Packs.** Run `<setup-check>` (`SKILL.md` → Setup check): for each pack of `references/packs.md` it says whether it is installed, its setup need and its settings state, and writes nothing. It looks only at the folders next to this skill, so find where each pack is installed as before: under a plugin install every pack whose entry skill is in the plugin is installed; otherwise check whether its entry skill's install folder exists (the name with `:` replaced by `-`, so `nexus` and `nexus-dev`) in the project (`.agents/skills/`, `.claude/skills/`) or globally (`~/.agents/skills/`, `~/.claude/skills/`). A pack the script shows as `no` but that is found there is installed, and its settings state is `saved` or `missing` by whether its file exists in `.nexus/`. When the script or `node` is missing, or it exits 2, check the files in `.nexus/` the same way and report that new keys were not checked. A `dev` folder with no `nexus-dev` beside it is the dev workflow of an older Nexus, and so is a `nexus` folder without `workflows/status.md`: show it as `older Nexus` and recommend installing `nexus` and `nexus:dev` (the install lines in `references/packs.md` for this host: the plugin lines when Nexus is installed as a plugin, otherwise the `npx skills` line).

1c. **Agent copies.** Run `<agent-check>` (`SKILL.md` → Installed agent copies); it prints the state of each agent file the packs ship against the project's copy and writes nothing. Under a plugin install the plugin ships the Claude Code agents, so run `<agent-check> --host codex` instead; the Codex agents are never in the plugin. For each pack with an `older version` or `edited` row, show the rows and recommend `/nexus:<pack> setup`: it shows the state of each file and replaces a copy only after approval, an `edited` one only when the user says so. A host whose agent folder (`.claude/agents/` or `.codex/agents/`) does not exist in the project is skipped and named at the end of the count line (`skipped: codex (no .codex/agents)`), not listed. A `missing` row, which means the folder exists but the file does not, is not a fault (the agents are optional and setup offers them), and a `newer version`, `no marker` or `unreadable` row is shown but not acted on. Skip this step when the script or `node` is missing.
   Under a plugin install, also look for Claude Code copies: when `.claude/agents/<pack>-<role>.md` files with a `nexus-agent` marker line exist in the project (the roles are in each pack's `references/agent-contract.md`), list them and say the plugin agents are used first and the copies only confuse; `/nexus:<pack> setup` offers to delete them. Do not run the Claude Code rows of the script there.

1d. **Worktree.** In a git repository, run `git rev-parse --path-format=absolute --git-dir --git-common-dir`, which prints two absolute paths. When they differ, this is a linked worktree: show one line, `worktree: <name> (<branch>), main checkout: <path>` (the name is the folder's name, the branch `git branch --show-current`, or `detached at <short sha>` when it is empty, the main checkout the first entry of `git worktree list --porcelain`), then each other entry of `git worktree list` with its branch, one per line. When they are the same, this is the main checkout: show nothing. Writes nothing. A user who runs several builds at once is pointed to `nexus-dev/references/worktrees.md`; skip this step outside git.

2. **Older layout.** If `.nexus/project.yaml` holds keys that belong to a pack's file (`commands`, `method`, `git`, `commits`, `specs_dir`, `plans_dir`, `versioning`, `agents`, `templates`, `review_blocks`), an older Nexus wrote everything to one file: `/nexus:dev setup` moves those keys to `.nexus/dev.yaml`.

3. **Name clashes.** In Claude Code a personal skill with the same name runs instead of the project's. For each entry skill installed in the project, check its install folder (the name with `:` replaced by `-`) under `~/.claude/skills/` and `~/.agents/skills/`, for example `~/.claude/skills/nexus-dev/`. Name any whose `SKILL.md` differs from the project's; the same file is a global install of the same skill, not a clash. Never change them.

4. **Show one table**: pack, installed (`plugin`, `project`, `global` or `no`), setup need (`required`, `recommended` or `optional`), settings (the state from step 1b: `saved`, `missing`, `new-keys` with the key names, `unreadable` with the reason, or `-`), and a note (older Nexus, older layout, name clash, older agent copies). A pack with `new-keys` works without those keys: its defaults apply. An installed `required` pack other than `core` that is `missing` gets the note that it needs its setup before its first use (`/nexus setup <pack>`). `unreadable` means that the narrow reader of `setup-check.mts` could not read the file (for example one with an anchor or an alias): the file may still be valid YAML and the pack may still work, and `/nexus:<pack> setup` (`/nexus setup` for `core`) reads the file itself and shows what it finds.

   **Work in progress** (Claude Code): run `<state> list` (`<state>` as `SKILL.md` defines it). For each line under 12 hours old (`age_minutes` below 720), show pack, stage, title, progress, checks and age, and mark the row with `this_session: true`, or, when no row has it, the one whose `session` is this session's id (`SKILL.md` → Session state), as `this session`. Skip this part in Codex, or when the script or `node` is missing.

5. **Next step**, the first that applies, marked recommended:
   - older layout: `/nexus:dev setup` (it moves the keys, then `/nexus setup` confirms the shared ones);
   - no `.nexus/project.yaml`: `/nexus setup`;
   - an installed `recommended` pack without its settings file: `/nexus setup` (one question, one preview and one approval for several packs); `/<entry skill> setup` redoes one pack;
   - a pack whose agent copies are `older version` or `edited` (step 1c): `/nexus:<pack> setup`;
   - otherwise: the installed pack skill that fits the user's request, or its stage picker (`/nexus:dev`).

   An installed `required` pack other than `core` without its settings file is no reason for `/nexus setup` by itself: the table's note says that it needs its setup before its first use.

   An `optional` pack without its settings file is never a next step: list it as working with its defaults.

   For a pack that is not installed and fits the request, show the install lines from `references/packs.md` for this host (a plugin install already holds every pack).

## Never

- Write, move or delete any file.
- Install, update or remove a skill yourself; show the command for the user to run.

# status

Show what Nexus has in this project and what to run next. Reads only; writes nothing.

## Steps

1. **How Nexus is installed.** Read `SKILL.md` → How Nexus is installed: the Claude Code plugin, or skill folders. Also note when `.claude/settings.json`, `.claude/settings.local.json` or `~/.claude/settings.json` enables a plugin `nexus@<marketplace>` in `enabledPlugins` (the plugin then loads even when this skill runs from a skill folder), and whether project skill folders `.claude/skills/nexus*` or `.agents/skills/nexus*` exist. Show one line, such as `installed as: Claude Code plugin nexus@vogle` or `installed as: skill folders (npx skills)`. Codex never fills in `${CLAUDE_PLUGIN_ROOT}`: in Codex, look at where this skill's own `SKILL.md` was loaded from. Under the Codex plugins cache (`$CODEX_HOME/plugins/`, by default `~/.codex/plugins/`) it is `installed as: Codex plugin`; under `.agents/skills/` or `~/.agents/skills/` it is skill folders. When Codex runs it from the plugin and `.agents/skills/nexus*` or `~/.agents/skills/nexus*` folders also exist, or runs it from a folder while `$CODEX_HOME/config.toml` enables a plugin `nexus@<marketplace>`, warn as in **Twice** below.
   **Twice**: in Claude Code, when Nexus is installed as the plugin (this skill runs from it, or a settings file above enables it) and the project or `~/.claude/skills/` also has `nexus` or `nexus-<pack>` skill folders (in Codex, the same with the Codex plugin and `.agents/skills/` or `~/.agents/skills/`), warn that the host shows the skills twice, name those folders, and recommend removing them (`npx skills remove …`, or deleting the links); never remove them yourself.

1b. **Packs.** For each pack in `references/packs.md`, check whether its settings file exists in `.nexus/` and whether it is installed: under a plugin install every pack whose entry skill is in the plugin is installed; otherwise check whether its entry skill's install folder exists (the name with `:` replaced by `-`, so `nexus` and `nexus-dev`) in the project (`.agents/skills/`, `.claude/skills/`) or globally (`~/.agents/skills/`, `~/.claude/skills/`), and whether its settings file exists in `.nexus/`. A `dev` folder with no `nexus-dev` beside it is the dev workflow of an older Nexus, and so is a `nexus` folder without `workflows/status.md`: show it as `older Nexus` and recommend installing `nexus` and `nexus:dev` (the install lines in `references/packs.md` for this host: the plugin lines when Nexus is installed as a plugin, otherwise the `npx skills` line).

2. **Older layout.** If `.nexus/project.yaml` holds keys that belong to a pack's file (`commands`, `method`, `git`, `commits`, `specs_dir`, `plans_dir`, `versioning`, `agents`, `templates`, `review_blocks`), an older Nexus wrote everything to one file: `/nexus:dev setup` moves those keys to `.nexus/dev.yaml`.

3. **Name clashes.** In Claude Code a personal skill with the same name runs instead of the project's. For each entry skill installed in the project, check its install folder (the name with `:` replaced by `-`) under `~/.claude/skills/` and `~/.agents/skills/`, for example `~/.claude/skills/nexus-dev/`. Name any whose `SKILL.md` differs from the project's; the same file is a global install of the same skill, not a clash. Never change them.

4. **Show one table**: pack, installed (`plugin`, `project`, `global` or `no`), settings (`saved` / `missing`), and a note (older Nexus, older layout, name clash).

   **Work in progress** (Claude Code): run `<state> list` (`<state>` as `SKILL.md` defines it). For each line under 12 hours old (`age_minutes` below 720), show pack, stage, title, progress, checks and age, and mark the row with `this_session: true`, or, when no row has it, the one whose `session` is this session's id (`SKILL.md` → Session state), as `this session`. Skip this part in Codex, or when the script or `node` is missing.

5. **Next step**, the first that applies, marked recommended:
   - older layout: `/nexus:dev setup` (it moves the keys, then `/nexus setup` confirms the shared ones);
   - no `.nexus/project.yaml`: `/nexus setup`;
   - an installed pack without its settings file: `/<entry skill> setup`;
   - otherwise: the installed pack skill that fits the user's request, or its stage picker (`/nexus:dev`).

   For a pack that is not installed and fits the request, show the install lines from `references/packs.md` for this host (a plugin install already holds every pack).

## Never

- Write, move or delete any file.
- Install, update or remove a skill yourself; show the command for the user to run.

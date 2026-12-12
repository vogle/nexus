# status

Show what Nexus has in this project and what to run next. Reads only; writes nothing.

## Steps

1. **Packs.** For each pack in `references/packs.md`, check whether its entry skill folder exists in the project (`.agents/skills/`, `.claude/skills/`) or globally (`~/.agents/skills/`, `~/.claude/skills/`), and whether its settings file exists in `.nexus/`. A `nexus` folder without `workflows/status.md` is the dev workflow of an older Nexus: show it as `older Nexus` and recommend installing both `nexus` and `dev` (the line in `references/packs.md`).

2. **Older layout.** If `.nexus/project.yaml` holds keys that belong to a pack's file (`commands`, `method`, `git`, `commits`, `specs_dir`, `plans_dir`, `versioning`, `agents`, `templates`, `review_blocks`), an older Nexus wrote everything to one file: `/dev setup` moves those keys to `.nexus/dev.yaml`.

3. **Name clashes.** In Claude Code a personal skill with the same name runs instead of the project's. For each entry skill installed in the project, check `~/.claude/skills/<name>/` and `~/.agents/skills/<name>/`. Name any whose `SKILL.md` differs from the project's; the same file is a global install of the same skill, not a clash. Never change them.

4. **Show one table**: pack, installed (`project`, `global` or `no`), settings (`saved` / `missing`), and a note (older Nexus, older layout, name clash).

   **Work in progress** (Claude Code): run `<state> list` (`<state>` as `SKILL.md` defines it). For each line under 12 hours old (`age_minutes` below 720), show pack, stage, title, progress, checks and age, and mark the one whose `session` is this session's id (`SKILL.md` → Session state) as `this session`. Skip this part in Codex, or when the script or `node` is missing.

5. **Next step**, the first that applies, marked recommended:
   - older layout: `/dev setup` (it moves the keys, then `/nexus setup` confirms the shared ones);
   - no `.nexus/project.yaml`: `/nexus setup`;
   - an installed pack without its settings file: `/<entry skill> setup`;
   - otherwise: the installed pack skill that fits the user's request, or its stage picker (`/dev`).

   For a pack that is not installed and fits the request, show its install line from `references/packs.md`.

## Never

- Write, move or delete any file.
- Install, update or remove a skill yourself; show the command for the user to run.

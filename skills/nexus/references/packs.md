# Nexus packs

The packs `/nexus` knows about. Under the Claude Code plugin `nexus` every pack the plugin holds is installed. Otherwise a pack is installed when its entry skill's install folder (the name with `:` replaced by `-`, so `nexus-dev` for `nexus:dev`) exists in the project (`.agents/skills/`, `.claude/skills/`) or globally (`~/.agents/skills/`, `~/.claude/skills/`). Each pack keeps its settings in its own file under `.nexus/`; only `/nexus setup` writes `.nexus/project.yaml` (and `/nexus:dev setup` once, to move dev keys out of an older layout). The core skill is the `nexus` folder that has `workflows/status.md`.

| Pack | Entry skill | Settings | What it does |
| --- | --- | --- | --- |
| `core` | `nexus` | `.nexus/project.yaml` | Shared settings, installed packs, what to run next |
| `dev` | `nexus:dev` | `.nexus/dev.yaml` | Code changes: setup, plan, spec, build, review, finish |

Every pack records what it is doing in the session with this skill's `scripts/state.mjs` (`references/state.md`), so the status line and `/nexus status` show it without changes here.

Install a pack (both hosts):

```
npx skills add vogle/nexus --skill nexus nexus:dev -a claude-code -a codex
```

To install one pack, name only its entry skill after `--skill`.

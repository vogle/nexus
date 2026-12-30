# Nexus packs

The packs `/nexus` knows about. Under the Claude Code plugin or the Codex plugin `nexus` every pack the plugin holds is installed. Otherwise a pack is installed when its entry skill's install folder (the name with `:` replaced by `-`, so `nexus-dev` for `nexus:dev`) exists in the project (`.agents/skills/`, `.claude/skills/`) or globally (`~/.agents/skills/`, `~/.claude/skills/`). Each pack keeps its settings in its own file under `.nexus/`; only `/nexus setup` writes `.nexus/project.yaml` (and `/nexus:dev setup` once, to move dev keys out of an older layout). The core skill is the `nexus` folder that has `workflows/status.md`.

The Setup column says how much a pack needs its setup: `required`, `recommended` or `optional` (the same value as `setup` in the repository's `packs.json`). `scripts/setup-check.mts status <project>` of this skill shows it next to what the project's settings files hold.

| Pack | Entry skill | Settings | Setup | What it does |
| --- | --- | --- | --- | --- |
| `core` | `nexus` | `.nexus/project.yaml` | `required` | Shared settings, installed packs, what to run next; `/nexus report` files a bug report or a feature request on `vogle/nexus` after you confirm it |
| `dev` | `nexus:dev` | `.nexus/dev.yaml` | `recommended` | Code changes: setup, plan, spec, build, review, finish |
| `arch` | `nexus:arch` | `.nexus/arch.yaml` | `optional` | RFP to design: setup, intake, design, review, export |
| `qa` | `nexus:qa` | `.nexus/qa.yaml` | `optional` | Browser tests of a built web app: setup, plan, run, review |
| `idea` | `nexus:idea` | `.nexus/idea.yaml` | `optional` | Idea review: setup, review, research; ends in an idea brief for `arch` |
| `ui` | `nexus:ui` | `.nexus/ui.yaml` | `optional` | Screen design that does not look generated: setup, direction, build, review; ends in a `DESIGN.md` and a reviewed first screen |
| `task` | `nexus:task` | `.nexus/task.yaml` | `required` | GitHub issues as parallel worktree sessions: setup, pull, push, run, sync, watch; each session runs the `dev` flow on one issue |
| `image` | `nexus:image` | `.nexus/image.yaml` | `optional` | Images from an outside engine: setup, make; each image is saved with a sidecar record of the prompt and engine, and no file is ever replaced |

Every pack records what it is doing in the session with this skill's `scripts/state.mjs` (`references/state.md`), so the status line and `/nexus status` show it without changes here.

Install Nexus one way per host: in Claude Code the plugin or skill folders, in Codex the Codex plugin or skill folders, never both for one host (the skills would show twice):

```
/plugin marketplace add vogle/nexus        # Claude Code plugin: every pack, agents included
/plugin install nexus@vogle

codex plugin marketplace add vogle/nexus   # Codex plugin: every pack; $nexus:dev setup offers the Codex agents
codex plugin add nexus@vogle

npx skills add vogle/nexus --skill nexus nexus:dev -a claude-code -a codex   # skill folders, both hosts
```

With `npx skills`, install one pack by naming only its entry skill (and `nexus`) after `--skill`. Codex lists plugin skills with the plugin name added again (`nexus:nexus:dev`); `$nexus:dev` still runs it.

# Imports from other agent kits

Read during `setup` step 2 only when the project has one of the folders below. Each row maps a setting another kit left in the project to a `.nexus/project.yaml` value. Record the source as `detected` with `from: <file> <key>`. Values already saved in `.nexus/project.yaml` win over these.

## MoAI-ADK (`.moai/config/sections/`)

| File | Key | Setting | Mapping |
| --- | --- | --- | --- |
| `language.yaml` | `language.conversation_language` | `language.conversation` | as is (`ko`, `en`, …) |
| `language.yaml` | `language.documentation` | `language.docs` | as is |
| `language.yaml` | `language.git_commit_messages` | `language.commits` | as is |
| `language.yaml` | `language.code_comments` | `language.comments` | as is |
| `quality.yaml` | `constitution.development_mode` | `method` | `tdd` → `tdd`; `ddd` → `preserve-then-change` |
| `git-strategy.yaml` | `git_strategy.<mode>.commit_style.format` | `commits.style` | `conventional` → `conventional`; anything else → `detect` |
| `git-strategy.yaml` | `git_strategy.<mode>.commit_style.scope_required` | `commits.scope_required` | as is |
| `git-strategy.yaml` | `git_strategy.<mode>.branch_creation.auto_enabled` | `git.branch_per_change` | `true` → `always`; `false` with `prompt_always: true` → `ask`; otherwise `never` |
| `git-strategy.yaml` | `git_strategy.<mode>.automation.auto_push` | `git.push` | always `ask` (Nexus never pushes without confirmation); `false` is shown as the source |
| `git-strategy.yaml` | `git_strategy.<mode>.automation.auto_pr` | `git.pr` | always `ask`; `false` is shown as the source |
| `git-strategy.yaml` | `git_strategy.<mode>.main_branch` | `git.default_branch` | as is, when set |
| `git-convention.yaml` | `git_convention.convention` | `commits.style` | `auto` → `detect`; `conventional-commits` → `conventional` |

`<mode>` is the value of `git_strategy.mode` (`manual`, `personal` or `team`).

SPEC folder: `.moai/specs/` holds MoAI SPECs in MoAI's own format. Do not set `specs_dir` to it; keep Nexus SPECs in their own folder (default `docs/specs`) so the two formats never mix, and mention the MoAI folder in the report.

Ignore every other MoAI setting (model routing, LSP and ast-grep gates, harness, worktrees, status line, token budgets): Nexus has no equivalent.

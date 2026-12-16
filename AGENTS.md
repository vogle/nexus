# Working in this repository

## Keep internal project names out of public-facing text

This repository is public. Text that ships or that others read must not name the internal projects Nexus is used on.

- **Applies to**: every tracked file, since the marketplace installs the whole repository and anyone can read it (the design notes in `docs/`, code comments, skill and agent text, plugin files such as `hooks/`, `evals/`, `.claude-plugin/` and `packs.json`, the READMEs and notices, script output and docstrings), and commit messages, pull request titles and bodies, release notes, and issue text. Older commits still hold some names; that was accepted when the repository went public.
- **Instead of a name**, describe the project by what it is: "a web app project", "a content project", "the first pilot project", "a test project".
- **The list of names** is kept out of the repository, in `.git/info/private-names` (one name per line, `#` for comments). Never copy the list into a tracked file.
- **Checks**:
  - The `pre-commit` hook runs `scripts/check-private-names --staged` on every added line.
  - The `commit-msg` hook runs `scripts/check-private-names --message`.
  - Before opening a pull request, run `scripts/check-private-names --text <body file>` on its title and body.
  - When a check fails, reword the text. Do not bypass the hook.

## Checks before a commit

```bash
scripts/render-agents --check          # generated agent files and contract tables are current
scripts/check-names                    # skill naming rule (nexus, nexus:<pack>), packs.json, core catalog
scripts/run-tests                      # every test file in parallel (node:test and the remaining Python); `scripts/run-tests --only <name>` runs the files whose name holds <name>
scripts/typecheck                      # tsc type check of every .mts and the JSDoc'd .mjs (tsconfig.json, typescript@5, @types/node@22)
claude plugin validate .               # the plugin and marketplace manifests (.claude-plugin/)
```

After changing an agent source (`skills/*/references/agents/*.md`), run `scripts/render-agents` to regenerate its outputs (the skill's `claude/` and `codex/` files and the plugin's root `agents/`).

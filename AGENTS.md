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
scripts/run-tests                      # every test file in parallel (node:test); `scripts/run-tests --only <name>` runs the files whose name holds <name>
scripts/typecheck                      # tsc type check of every .mts and the JSDoc'd .mjs (tsconfig.json, typescript@5, @types/node@22)
claude plugin validate .               # the plugin and marketplace manifests (.claude-plugin/)
claude plugin test .                   # the tests of the agent progress mod (hooks/progress/)
```

After changing an agent source (`skills/*/references/agents/*.md`), run `scripts/render-agents` to regenerate its outputs (the skill's `claude/` and `codex/` files and the plugin's root `agents/`).

## Releasing

Users get the plugin from the `stable` branch, not from `main`: the plugin entry in `.claude-plugin/marketplace.json` points at `https://github.com/vogle/nexus.git` with `ref: stable` (the `url` source type, which both Claude Code and Codex read). A push to `main` releases nothing.

Changes reach `main` through pull requests: the workflow `checks` (`.github/workflows/checks.yml`) runs the checks above on every pull request, and a ruleset on `main` requires it to pass before a merge (the repository admin may bypass it in an emergency). Merge with rebase, to keep the history linear.

To release, after the change is merged into `main` and tried, first confirm that the `checks` run of `main`'s latest commit passed, and do not release when it did not:

```bash
gh run list --repo vogle/nexus --branch main --workflow checks --limit 1 --json headSha,conclusion
```

The `headSha` must be `git rev-parse origin/main` and the `conclusion` `success`. Then:

```bash
git push origin main:stable                     # users get this version at their next marketplace refresh
git tag -a vX.Y.Z -m "Nexus X.Y.Z" && git push origin vX.Y.Z
```

**Ask before every release.** Whenever a change lands on `main` (a merged pull request or a direct push), ask the user whether to release it, and push to `stable` only after a yes. The question names:
- the version in `plugin.json`;
- the commits `git log --oneline origin/stable..origin/main`;
- whether the version changed since `stable`.

A yes in an earlier change does not carry over. `git.push: auto` in `.nexus/dev.yaml` pushes the change's own branch (`branch_per_change: always`), never `main` directly and never `stable`.

Bump `.claude-plugin/plugin.json` `version` for every release: an installed plugin updates only when the version changes. Give `.codex-plugin/plugin.json`, the manifest Codex reads, the same version; a test fails when the two differ. `npx skills` reads the default branch (`main`), so skill-folder installs are not held back by `stable`.

Change the version only when releasing, never in a feature or fix commit. Between releases, add each change to a `## Unreleased` section at the top of `CHANGELOG.md`. At release, pick the next version once from what that section holds (a new feature: minor; fixes only: patch; a breaking change: major), rename the section to `## X.Y.Z — <date>`, and set `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` to it, so each release is one step after the last one.

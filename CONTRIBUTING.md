# Contributing to Nexus

Thank you for helping. Nexus is a Claude Code plugin, with experimental Codex support, made of skills, agents and hooks; most changes are Markdown workflows and small TypeScript scripts run by Node.

## Before you start

- **Bugs and feature requests:** open an issue with one of the forms, or run `/nexus report` in Claude Code, which drafts the issue for you and asks before it posts.
- **Security problems:** do not open an issue. See [SECURITY.md](SECURITY.md).
- **Larger changes:** open an issue first, so we can agree on the approach. Changes to a pack's public behaviour go through a SPEC in `docs/specs/` before they are built.

## Making a change

1. Fork the repository and work on a branch from `main`.
2. Write the test first, then the change. Tests use `node:test` and live in `tests/`.
3. Keep source text (skills, workflows, comments, commit messages) in English. Write it plainly: short sentences, one term for one thing.
4. Do not name internal or client projects in any tracked file, commit message or pull request; describe them by what they are instead.

## Checks before a pull request

```bash
scripts/render-agents --check   # generated agent files are current
scripts/check-names             # skill naming rule and pack catalog
scripts/run-tests               # every test file (node:test)
scripts/typecheck               # TypeScript type check
claude plugin validate .        # plugin and marketplace manifests
claude plugin test .            # agent progress mod (hooks/progress/)
```

After changing an agent source (`skills/*/references/agents/*.md`), run `scripts/render-agents` to regenerate its outputs. You need Node 22.18 or newer.

## Commits and versions

- Commit messages use `<type>: <description>`, with the types `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf` and `ci`.
- Do not change the version in `.claude-plugin/plugin.json` or `.codex-plugin/plugin.json`; the two must stay equal, and a test fails when they differ. Add your change under `## Unreleased` at the top of `CHANGELOG.md`; the version is set when a release is made.

## Pull requests

Fill in the pull request template: what changed and why, the checks you ran and their results, and the issue it closes. A maintainer reviews every pull request; releases are made from the `stable` branch after a change is merged into `main`.

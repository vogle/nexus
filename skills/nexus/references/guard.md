# Guard

A hook that the Nexus plugin ships (`hooks/hooks.json`, script `scripts/guard.mjs` in this skill's folder). This page describes it in Claude Code; Codex runs only a part of it (On Codex, below). It runs before each file edit and each shell command Claude makes, in every project where the plugin is enabled. It catches mistakes; it is not a sandbox, and the written rules of each pack still apply.

## What it asks

Claude Code shows its permission prompt, with the reason, before an `Edit`, `Write`, `MultiEdit` or `NotebookEdit` call on:

- a path that matches a `protected` pattern in `.nexus/project.yaml` (the five defaults `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key` when the file or the key is missing). Patterns read like `.gitignore`: a pattern with a `/` at the start or inside is anchored at the project root, one without matches the name at any depth, a trailing `/` means a folder and everything in it, `**` crosses folders, and `[abc]` is a set;
- a file that configures or runs the project's checks: `.nexus/*.yaml`, `REVIEW.md`, `.github/workflows/`, `.githooks/`, `.husky/`, `.git/hooks/`, `.git/config`, and at any depth `.gitlab-ci.yml`, `.pre-commit-config.yaml`, `lefthook.yml`, `.eslintrc*`, `eslint.config.*`, `.prettierrc*`, `prettier.config.*`, `.stylelintrc*`, `tsconfig*.json`, `biome.json`, `ruff.toml`, `.ruff.toml`, `.flake8`, `mypy.ini`, `pytest.ini`, `jest.config.*`, `vitest.config.*`, `.golangci.yml`, `clippy.toml`, `.rubocop.yml`, `.swiftlint.yml`. Files that mix check settings with dependencies (`package.json`, `pyproject.toml`) are left out, so ordinary dependency edits do not ask.

Matching ignores case, since macOS and Windows file systems usually do. A path is checked both as written and after following symbolic links, also a link whose target does not exist yet. It is checked against each root that holds it: the folder Claude Code was started in, and, when Claude moved into a worktree or nested repository inside that folder, the nearest folder holding `.git` above the working folder (with its own `.nexus/project.yaml`). A path outside the folder Claude Code was started in gets no decision, also in a worktree created elsewhere.

The default `.env.*` also matches `.env.example`, and `**/*secret*` matches names like `secretary.ts`: those edits ask too. Narrow `protected` in `.nexus/project.yaml` when that gets in the way.

## What it denies

A shell command that runs git in a way that skips the project's checks or rewrites remote history:

- `--no-verify` on any git command (also abbreviated, as git accepts `--no-verif`), or `git commit -n`;
- setting or unsetting `core.hooksPath`: `git -c core.hooksPath=…`, `--config-env`, `git config core.hooksPath <value>`, `--unset`, or the `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_PARAMETERS` environment variables set in front of the command or with `export`;
- a forced push: `--force`, `-f`, `--force-with-lease`, `--force-if-includes`, `--mirror` (also abbreviated), or a refspec that starts with `+`.

It looks at every simple command in a line: after `&&`, `||`, `;`, `|`, `&`, a new line, `(`, `$(…)` or a backtick; after shell words such as `if`, `then`, `do`, `{` and `!`; after wrappers such as `sudo -u <user>`, `env -i`, `exec -a <name>`, `nice`, `timeout 10` and `xargs`; and inside `sh -c '…'`, `bash -c "…"` and `eval "…"`. Quoted text stays one word, so a commit message that mentions `--no-verify` passes; the value of an option such as `-m` (also `-am <message>`) is never read as an option, and nothing after `--` is, though a `+` refspec there still counts as a forced push, and so does a `core.hooksPath` key and value given to `git config` there. Redirections (`2>/dev/null`, `> out.txt`) are dropped, so reading a setting into a file passes.

## On Codex

The Nexus plugin registers the same hook in Codex, but it does less there (Codex's hooks documentation, read 2026-12-28):

- Codex skips a plugin's hooks until you review and trust them: open `/hooks` in the Codex CLI. After a plugin update that changes the script, it asks for a new review.
- Once trusted, the hook denies the git commands above.
- It does not ask before file edits. Codex reports an edit as `apply_patch`, which the script does not read, and Codex does not support a hook that answers "ask". For edits, the written rules (`protected`, core rule 18 of the dev pack) are the only guard.

## When you mean it

Run the command yourself, outside Claude's tool calls: type `! <command>` in the Claude Code prompt, or use a terminal. If the hook also stops the `!` form in your version of Claude Code, use a terminal.

## What it does not do

- It does not follow git aliases (`git -c alias.p=push p -f`), `git submodule foreach`, `find -exec` or commands built at run time (`$cmd`, scripts on disk). It reads a heredoc body as commands, so an apostrophe in an unquoted heredoc can hide the lines after it.
- It makes no decision on input it cannot read (bad JSON, an unknown tool, a path outside the project, a `.nexus/project.yaml` it cannot read, Node missing). The call then goes through Claude Code's normal permission flow.
- It reads only `.nexus/project.yaml` and file metadata, writes nothing, and needs nothing beyond Node.
- Skill-folder installs (`npx skills`, or links) have no hook. There, the written rules (`protected`, core rule 18 of the dev pack) are the only guard.
- To turn it off, use Claude Code's own hook settings (`disableAllHooks`), turn the hook off in `/hooks` in Codex, or disable the plugin.

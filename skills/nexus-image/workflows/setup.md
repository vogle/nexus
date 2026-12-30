# setup

Find out which engines this machine can use (Codex, `agy`, and whether the two API keys are set), ask which engine `make` should use by default and where the images go, explain the risk of the `agy` engine, and save the answers in `.nexus/image.yaml` (committed) and, only after an explicit yes, the personal file `.nexus/.local/image.yaml` (the `agy` acknowledgement, which stays out of git). Show each file before it is written and write it only after the user approves. The settings every Nexus pack shares (purpose, language, protected paths) stay in `.nexus/project.yaml`, which `/nexus setup` writes.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:image setup` (Claude Code) or `$nexus:image setup` (Codex).
- `make` found no `.nexus/image.yaml` and the user chose to set it up.
- Run it again after installing or signing in to an engine, after setting an API key, or when the folder or the default engine changes.

## Steps

1. **Read the current files.** If `.nexus/image.yaml` or the personal file `.nexus/.local/image.yaml` exists, load it. Their values are `saved` and are not asked again unless the user marks one wrong. A file that fails its schema (`references/image-schema.json`, `references/image-local-schema.json`) is shown with the errors; ask whether to fix it in this run. An `agy` key in `.nexus/image.yaml` is not a setting (the committed file never holds it, and the script ignores it): show it, say so, and offer to remove it as part of the diff.

2. **Detect.** Run these one at a time; each only reads, and none generates an image. A test image costs plan usage or money, so setup never makes one: the first `make` is the test.
   - `node --version`. Below 22.18, or when `node` is not found, tell the user once that the script (`.mts`) needs Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. Then go on with setup.
   - `command -v codex`, then `codex login status` when it was found. It prints whether the user is signed in and starts no model. Not found, or not signed in: `codex` is unavailable, and the report says which.
   - `command -v agy`. Found: `agy` can start; whether the user is signed in shows only when it runs, and it does not run here.
   - The two keys: whether `OPENAI_API_KEY` and `GEMINI_API_KEY` are set in the environment of this session, with `test -n "$OPENAI_API_KEY"` and `test -n "$GEMINI_API_KEY"` (exit 0 is set). Never print, copy or store a key, and never ask for one in the conversation; a key is set in the shell profile or the environment that starts the session. A key that is not set makes that engine unavailable for now.
   - `git check-ignore -q .nexus/.local/` (exit 0 means git ignores the folder), for step 4.
   Record for each where it was found (the command and today's date, `date +%F`).

3. **Ask what cannot be read.** At most three questions, through the host's question tool when it has one, otherwise as numbered choices. Ask nothing about a value that is already `saved`.
   - **Default engine** (`engine`): `codex` (recommended: no key, the ChatGPT plan's usage, Codex's own image model). `openai-api` and `gemini-api` are paid per image and need their key (newest OpenAI models, and the Gemini image model); say that `make` asks for a yes to the number of images and the engine before every run of those two. `agy` only through step 4. Offer an engine the detection found unusable too, marked as such, because the user may fix it later; the default does not stop a request from naming another engine.
   - **Output folder** (`output_dir`): keep `assets/generated` or give another, relative to the project, never absolute, never with `..`, never in `.git` or `.nexus` (the script refuses those too). Check it against `protected` in `.nexus/project.yaml` and refuse a protected folder. Say that the images and their sidecars go there uncommitted and that a name that is taken gets `-v2`, `-v3`, so nothing is replaced.
   - **The agy engine**: ask it only when the user chose `agy` above or asked about it. It is step 4.

4. **The agy engine.** The Antigravity CLI is the one engine with an open question: Google has not said whether a third-party agent may call its image tool, so using it from this pack may break the terms of service of the user's Google account, and an account can be suspended. This pack does not judge that. So `agy` is off by default and is never switched on by a committed file.
   - Explain this in plain words, without pressure, and say what turns it on: the line `agy.terms_acknowledged: true` in the personal file `.nexus/.local/image.yaml`, which stays out of git, so no pull request can switch it on for someone else.
   - Ask for an explicit yes or no; no is the default and a skipped question is a no. Do not ask again in this run, and not on the next run unless the user raises it or the personal file is missing and the user asks for `agy`.
   - Only when the user says yes: first run `git check-ignore -q .nexus/.local/image.yaml` (exit 0 only). When git does not ignore it, say that `.nexus/.local/` belongs in the project's `.gitignore`, offer that line for the user to add, never edit `.gitignore` yourself, and write no personal file until the check passes (the script refuses a personal file that git does not ignore, one that git tracks, and one that is a link). Then add the personal file to the preview of step 7.
   - The yes is for this machine and this user, and the value is `true`. It is never in `.nexus/image.yaml`, in any form: the committed file is what a pull request can change.

5. **Build the files.** Start from `references/image-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected` for what the engine checks found, `user` for an answer, `default` for a template value), `from` for detected values (`command -v codex`), and `at` (today). Keep the template's comments. When the user said yes in step 4, start the personal file from `references/image-local-template.yaml` and set its one value to `true`.

6. **Check them** against `references/image-schema.json` (and `references/image-local-schema.json`) before showing them: required keys present, enum values allowed, `output_dir` relative with no `..`, no unknown keys, no `agy` key in the committed file. When a validator is available (`uvx check-jsonschema --schemafile references/image-schema.json <file>`, which reads YAML), run it; otherwise check by reading and say so.

7. **Preview and approve.** Show each file: a new file in full, an existing file as only the changed lines (a diff). A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Say in one line what was found (the engines that can run, the keys that are set), then ask: write it (recommended), change an answer, or stop.

8. **Write.** Write `.nexus/image.yaml` with the file-writing tool only after the user approves, read it back, and report what the read shows. The personal file is written the same way, after the same approval, only when step 4 ended in a yes and its check passed, and read back.

9. **Report.** One table with each engine, what the detection found (`ready`, `not found`, `not signed in`, `key not set`), the default engine and the folder. Then:
   - `.nexus/image.yaml` is meant to be committed; the personal file `.nexus/.local/image.yaml` is not, and a value of the acknowledgement in the committed file is never read;
   - `/nexus setup` sets up several packs in one go;
   - the images and their sidecars are written uncommitted: `nexus:dev` commits them with the change they belong to;
   - when an engine is not ready, the next section applies;
   - when the Node check found an old version, repeat the upgrade advice in one line;
   - the next stage is `make`;
   - when `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there and never edit them yourself.

## When an engine is not ready

Say so in the report, and write the settings anyway, with the default engine the user chose, so the answers are not lost. `make` stops at the script's error line (`engine-unavailable`, `key-missing`) and points back here. Show what to do; setup never runs an install, a sign-in or a command that sets a key:

| Missing | What to do |
| --- | --- |
| `codex` | install the Codex CLI, then run `codex login` and choose the ChatGPT sign-in |
| `codex` not signed in | run `codex login`, then `codex login status` |
| `agy` | install the Antigravity CLI and sign in with the Google account, then run `agy --help` to see that it starts |
| `OPENAI_API_KEY` / `GEMINI_API_KEY` | create a key in the provider's console and set it in the environment that starts this session (the shell profile); never in a file of the project |

## Never

- Write any file other than `.nexus/image.yaml` and, after the user's explicit yes and the git check, `.nexus/.local/image.yaml`.
- Write `agy.terms_acknowledged` anywhere but the personal file, or to `.nexus/image.yaml` in any form, or turn it on without the user's own yes in this run.
- Edit `.nexus/project.yaml`, `CLAUDE.md`, `AGENTS.md`, `.gitignore`, `.codex/config.toml`, `~/.codex`, `~/.gemini` or any `settings*.json`.
- Run `codex exec`, `agy -p`, the script or an API call during setup, or any other command that generates an image.
- Print, copy, store or ask for a key.

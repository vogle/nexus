# setup

Find out which file format tools this machine has, save the result with the arch pack's other settings in `.nexus/arch.yaml`, and offer to install the review agent. Show the file before it is written and write it only after the user approves. The settings every Nexus pack shares (purpose, language, protected paths) stay in `.nexus/project.yaml`, which `/nexus setup` writes.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:arch setup` (Claude Code) or `$nexus:arch setup` (Codex).
- Another stage found no `.nexus/arch.yaml` and the user chose to set it up.
- Run it again after installing a tool, or on another machine: the tools found are saved with the date they were looked for.

## Tools and the formats they cover

| Tool | Covers | Used by |
| --- | --- | --- |
| `pandoc` | DOCX in (RFP text) and DOCX out (`design.docx`) | intake, export |
| `pdftotext` | PDF text, when Claude cannot read a PDF itself | intake |
| `textutil` | DOCX text on macOS, where it ships with the system | intake |

Claude reads a PDF directly, so a missing `pdftotext` costs nothing unless the host cannot open the file. CSV needs no tool, and neither does XLSX: `scripts/xlsx.mts` reads and writes it with Node alone. An older `.nexus/arch.yaml` that still lists `tools.uv` stays valid; the key is ignored, and setup shows its removal as a diff the next time it writes the file.

## Steps

1. **Read the current file.** If `.nexus/arch.yaml` exists, load it. Its values are `saved` and are not asked again unless the user marks one wrong. A file that fails `references/arch-schema.json` is shown with the errors; ask whether to fix it in this run.

2. **Detect.** For each tool in the table above run `command -v pandoc`, `command -v pdftotext` and `command -v textutil`, one at a time. Detection only looks; it never runs the tools to convert anything, and never installs or updates one. Record for each: the path `command -v` printed, with the home folder written as `~` so the file holds no personal path, or `null` when nothing was printed; and today's date (`date +%F`) as `checked`. Node version: run `node --version`. Below 22.18, or when `node` is not found, tell the user once that the check scripts and the XLSX script (`.mts`) need Node 22.18 or newer (type stripping is on by default from 22.18 and 23.6, nodejs.org/api/typescript.html), and how to upgrade: the package manager, nvm, or nodejs.org. The hooks and the status line keep working on older Node. Then go on with setup.

3. **Ask what cannot be read.** At most two questions, through the host's question tool when it has one, otherwise as numbered choices:
   - `docs_dir`: where the register, design and matrix go. Keep `saved` or `docs/arch`; a relative path inside the project, never an absolute one and never one that holds `..`.
   - `reference_docx`: a DOCX whose styles `design.docx` should take. Offer it only when `pandoc` was found; `null` when the user has none.
   Ask nothing about a value that is already `saved`.

4. **Build the file.** Start from `references/arch-template.yaml`, fill the confirmed values, and fill `decisions` with `source` (`detected` for the three tools, `user` for an answer, `default` for a template value), `from` for detected values (`command -v pandoc`), and `at` (today). Keep the template's comments. Add `agents` only through step 8.

5. **Check it** against `references/arch-schema.json` before showing it: required keys present, enum values allowed, paths relative, no unknown keys, no fourth tool (a leftover `tools.uv` from an older file is allowed and ignored). When a validator is available (`uvx check-jsonschema --schemafile references/arch-schema.json <file>`, which reads YAML), run it; otherwise check by reading and say so.

6. **Preview and approve.** A new file: show it in full. An existing file: show only the changed lines as a diff. A value the user edited by hand is never replaced silently: show the conflict and ask which to keep. Say in one line which tools were found and which were not, then ask: write it (recommended), change an answer, or stop.

7. **Write** `.nexus/arch.yaml` with the file-writing tool only after the user approves, read it back, and report what the read shows.

8. **Agents (optional).** The one role is `reviewer` (`references/agent-contract.md`). For the host you run in, skip it when `agents.reviewer.<host>.install` is `declined`.

   **Plugin install** (`SKILL.md` → The core skill: `${CLAUDE_PLUGIN_ROOT}` is a path): the plugin already ships the Claude Code agent as `nexus:arch-reviewer`, so skip the Claude Code row below and leave `agents.reviewer.claude.install` unset; when `.nexus/arch.yaml` already says `installed`, show removing that value as a diff. When a project copy `.claude/agents/arch-reviewer.md` exists with the `nexus-agent` marker line, offer to delete it, only after the user's yes: the plugin agent is used first and the copy only confuses. The Codex row still applies.

   Compare the generated file with the installed one:

   | Host | Generated file in the skill | Installed file |
   | --- | --- | --- |
   | Claude Code | `references/agents/claude/arch-reviewer.md` | `.claude/agents/arch-reviewer.md` |
   | Codex | `references/agents/codex/arch-reviewer.toml` | `.codex/agents/arch-reviewer.toml` |

   Show the state (`missing`, `up to date`, `older version`, `edited`) and ask: install (recommended), or leave it. An `edited` file is shown as a diff and replaced only when the user says so. In Codex, say before asking that a Codex agent file cannot enforce read-only (the agent inherits the session's sandbox), so the instructions alone keep the reviewer read-only.

   Copy the file byte for byte only after the user's yes, and read it back. Then show the default model and effort for this host (the table in `references/agent-contract.md` → Model) and ask once: keep the defaults (recommended), or change them. Record `agents.reviewer.<host>.install` (`installed` or `declined`) in `.nexus/arch.yaml`, and `model` and `effort` only for values the user changed, shown as a diff first and written after approval. Never edit an installed agent file to change a model; the setting overrides it when the agent starts. Claude Code loads a new agent file at the next start or after `/agents`; say so.

9. **Report.** One table with each tool, its path or `not found`, and the formats it covers. Then:
   - the file is meant to be committed;
   - `/nexus setup` sets up several packs in one go;
   - when a tool is missing, the next section applies;
   - when the Node check found an old version, repeat the upgrade advice in one line;
   - when a Codex agent was installed: Codex reads `.codex/agents/` only in a trusted project, so in an untrusted one no `arch-reviewer` appears and `review` uses its fallback; tell the user to trust the project when Codex asks;
   - when `CLAUDE.md` or `AGENTS.md` contradicts a saved value, name the conflict; those files win, so offer a sentence the user can paste there and never edit them yourself.

## When a tool is missing

Name each missing tool in the report with the formats it covers (table above) and how to install it; write the file anyway, with `path: null` for that tool. Nothing stops: the stages use the tools they have and say which format they could not handle.

| Missing | What changes | Install |
| --- | --- | --- |
| `pandoc` | DOCX files cannot be read through `pandoc` (`textutil` on macOS still can) and `design.docx` is not made | `brew install pandoc`, `apt install pandoc`, or the installer at pandoc.org |
| `pdftotext` | no change while Claude reads PDFs itself; a PDF Claude cannot open cannot be read | `brew install poppler`, `apt install poppler-utils` |
| `textutil` | none on Linux or Windows, where it does not exist; `pandoc` reads DOCX there | ships with macOS only; install `pandoc` elsewhere |

Install commands are shown for the user to run; setup does not run them.

## Never

- Write any file other than `.nexus/arch.yaml` and, after the user's yes, `.claude/agents/arch-reviewer.md`, `.codex/agents/arch-reviewer.toml` and, under a plugin install, the removal of the project copy `.claude/agents/arch-reviewer.md` (step 8).
- Edit `.nexus/project.yaml`, `CLAUDE.md`, `AGENTS.md`, `.codex/config.toml` or any `settings*.json`.
- Run an install, update or conversion command during setup; detection only reads.
- Install or upgrade Node. The version check only reads; the user upgrades it.
- Put secrets, tokens or absolute home paths into the file.

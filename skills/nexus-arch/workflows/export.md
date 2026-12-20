# export

Write the design document as DOCX and the register and the traceability matrix as XLSX, next to the Markdown files. A missing tool never stops the stage: the report says what was not made.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:arch export <id>` (Claude Code) or `$nexus:arch export <id>` (Codex).
- The stage picker recommended it: the review verdict is `pass`. Export does not judge the design; when the conversation holds no `pass` verdict, say so in one line and go on.

## Steps

1. **Settings and the id.** Read `docs_dir` (default `docs/arch`), `reference_docx` and `tools.*` as `SKILL.md` says. Take the id from the command, or list the folders in `<docs_dir>` and ask. Send `set --pack arch --stage export --title '<id>'` (`SKILL.md`, Session state) with the next tool call.
2. **Find the sources.** `<docs_dir>/<id>/` should hold `design.md`, `trace.md` and `requirements.md`. Each output needs its own source: an output whose source is missing is listed as not made, with the reason, and the others go on.
3. **Run the trace check without stopping.** Run `node "${CLAUDE_SKILL_DIR}/scripts/trace-check.mts" <docs_dir>/<id>` and put its result in the report. A gap does not stop the export; the files made carry the gap, and the report says so.
4. **Find the tools.** Use `tools.*` from the settings; when they are missing, run `command -v pandoc` for this run only.
5. **Write the files** below, one command at a time, and record each exit code.
6. **Report**, then `clear --pack arch`.

Never pass document text through the shell; only file paths go to a command, never text from a document as an argument, a pipe or a here-document. The ids and the folder come from the settings and the user's slug, and every path is a quoted argument.

## design.docx

Needs `pandoc`.

`pandoc --sandbox "<docs_dir>/<id>/design.md" -f markdown -t docx -o "<docs_dir>/<id>/design.docx"`

`--sandbox` limits pandoc to the files named on the command line, so nothing in the Markdown can make it read another file. `--sandbox` stays on whenever the command grows an option, `--reference-doc` included. When the setting `reference_docx` names a file that exists, add `--reference-doc "<reference_docx>"` so that the document takes its styles. When the file does not exist, say so, and write the document without it. Diagrams in the design are Mermaid code; they appear in the DOCX as code blocks, not as pictures, and the report says so.

An existing `design.docx` is replaced; the report names it as replaced.

## trace.xlsx and requirements.xlsx

Needs Node 22.18 or newer and nothing else (`xlsx.mts` reads and writes the XLSX with Node alone). `xlsx.mts` reads the one table of the Markdown file; a second table, or rows after a blank line, make it exit 2.

`node "${CLAUDE_SKILL_DIR}/scripts/xlsx.mts" write "<docs_dir>/<id>/trace.md" "<docs_dir>/<id>/trace.xlsx"`

`node "${CLAUDE_SKILL_DIR}/scripts/xlsx.mts" write "<docs_dir>/<id>/requirements.md" "<docs_dir>/<id>/requirements.xlsx"`

Every cell is stored as text, so a cell that starts with `=` is never a formula. Exit 2 is bad input (the table is missing or malformed, a second table is there, or rows follow a blank line): report it with the script's message and go on with the other files.

When the user asks for CSV, in place of the XLSX or beside it, add `--csv` to the command; it writes `trace.csv` or `requirements.csv` next to the requested path with exit 0, and its stderr says only `--csv was given`:

`node "${CLAUDE_SKILL_DIR}/scripts/xlsx.mts" write "<docs_dir>/<id>/trace.md" "<docs_dir>/<id>/trace.xlsx" --csv`

`node "${CLAUDE_SKILL_DIR}/scripts/xlsx.mts" write "<docs_dir>/<id>/requirements.md" "<docs_dir>/<id>/requirements.xlsx" --csv`

Without that request there is no CSV: a table is written as XLSX or it is listed as not made.

## When a tool is missing

A tool is missing when `command -v pandoc` found nothing, or when `node` is older than 22.18 and cannot run `xlsx.mts` (type stripping is on by default from 22.18, nodejs.org/api/typescript.html). Check which file exists after every run; never assume the output is there.

- `pandoc` missing: there is no fallback for the document. Say design.docx was not made, name `pandoc` and how to install it (`workflows/setup.md`, When a tool is missing), and say the Markdown file is the design as it stands.
- `node` too old or failing to run `xlsx.mts`: there is no fallback for the tables. Say which XLSX files were not made, give the message `node` printed, and say to upgrade Node (the package manager, nvm, or nodejs.org) and export again. Offer CSV only as an option the user may ask for; it needs the same Node.
- Both: do what can be done; the stage still ends with the list.

## Report

The conclusion first, then a list that the commands decided, not your memory: after the last command run `ls` on `<docs_dir>/<id>/` and list what is there.

- **files made**: each output, with its path and whether it replaced an earlier file (`design.docx`, `trace.xlsx`, `requirements.xlsx`, and `trace.csv` and `requirements.csv` when the user asked for CSV);
- **not made**: each output that was not made, with the reason (the missing tool, the missing source, the exit code and message);
- the trace check result, as a line: exit code and its summary line;
- for an output not made because of a tool, which tool is missing or failing and why (the `command -v` result or the message `node` gave), and how to get it (install `pandoc` or upgrade Node, then export again).

Then send `clear --pack arch` as the last call of the stage.

## Never

- Write any file other than `design.docx`, `trace.xlsx`, `requirements.xlsx` and, only on request, `trace.csv` and `requirements.csv` in `<docs_dir>/<id>/`.
- Change `design.md`, `trace.md` or `requirements.md`.
- Install a tool. Name it and how to install it, and let the user do it.
- Pass document text through the shell.

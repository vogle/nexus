# export

Write the design document as DOCX and the register and the traceability matrix as XLSX, next to the Markdown files. A missing tool never stops the stage: a table falls back to CSV, and the report says what was not made.

## When

- `/nexus:arch export <id>` (Claude Code) or `$nexus:arch export <id>` (Codex).
- The stage picker recommended it: the review verdict is `pass`. Export does not judge the design; when the conversation holds no `pass` verdict, say so in one line and go on.

## Steps

1. **Settings and the id.** Read `docs_dir` (default `docs/arch`), `reference_docx` and `tools.*` as `SKILL.md` says. Take the id from the command, or list the folders in `<docs_dir>` and ask. Send `set --pack arch --stage export --title '<id>'` (`SKILL.md`, Session state) with the next tool call.
2. **Find the sources.** `<docs_dir>/<id>/` should hold `design.md`, `trace.md` and `requirements.md`. Each output needs its own source: an output whose source is missing is listed as not made, with the reason, and the others go on.
3. **Run the trace check without stopping.** Run `node "${CLAUDE_SKILL_DIR}/scripts/trace-check.mts" <docs_dir>/<id>` and put its result in the report. A gap does not stop the export; the files made carry the gap, and the report says so.
4. **Find the tools.** Use `tools.*` from the settings; when they are missing, run `command -v pandoc` and `command -v uv` for this run only.
5. **Write the files** below, one command at a time, and record each exit code.
6. **Report**, then `clear --pack arch`.

Never pass document text through the shell; only file paths go to a command, never text from a document as an argument, a pipe or a here-document. The ids and the folder come from the settings and the user's slug, and every path is a quoted argument.

## design.docx

Needs `pandoc`.

`pandoc --sandbox "<docs_dir>/<id>/design.md" -f markdown -t docx -o "<docs_dir>/<id>/design.docx"`

`--sandbox` limits pandoc to the files named on the command line, so nothing in the Markdown can make it read another file. `--sandbox` stays on whenever the command grows an option, `--reference-doc` included. When the setting `reference_docx` names a file that exists, add `--reference-doc "<reference_docx>"` so that the document takes its styles. When the file does not exist, say so, and write the document without it. Diagrams in the design are Mermaid code; they appear in the DOCX as code blocks, not as pictures, and the report says so.

An existing `design.docx` is replaced; the report names it as replaced.

## trace.xlsx and requirements.xlsx

Needs `uv` (it fetches openpyxl for the run). `xlsx.py` reads the one table of the Markdown file; a second table, or rows after a blank line, make it exit 2.

`uv run --no-project --with openpyxl python -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write "<docs_dir>/<id>/trace.md" "<docs_dir>/<id>/trace.xlsx"`

`uv run --no-project --with openpyxl python -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write "<docs_dir>/<id>/requirements.md" "<docs_dir>/<id>/requirements.xlsx"`

Every cell is stored as text, so a cell that starts with `=` is never a formula. Exit 2 is bad input (the table is missing or malformed, a second table is there, or rows follow a blank line): report it with the script's message and go on with the other files.

## When a tool is missing

The tool is missing when `command -v` found nothing, when `uv` cannot run (no network for its first fetch counts), or when `xlsx.py` ran but could not import openpyxl: it then writes CSV by itself, says why on stderr and exits 0. Check which file exists after every run; never assume the `.xlsx` is there.

- `uv` missing or failing: write each table as CSV with the standard library only, which needs no `uv`:

  `python3 -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write "<docs_dir>/<id>/trace.md" "<docs_dir>/<id>/trace.xlsx" --csv`

  `python3 -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write "<docs_dir>/<id>/requirements.md" "<docs_dir>/<id>/requirements.xlsx" --csv`

  The script writes `trace.csv` and `requirements.csv` next to the requested paths, with exit 0. With `--csv` its stderr says only `--csv was given`, which is not a reason: report which tool is missing or failing (`uv` not found, `uv` failed to run with its message, openpyxl not importable), never the script's `--csv was given`.
- `pandoc` missing: there is no fallback for the document. Say design.docx was not made, name `pandoc` and how to install it (`workflows/setup.md`, When a tool is missing), and say the Markdown file is the design as it stands.
- Both missing: do both; the stage still ends with the CSV files and the list.

## Report

The conclusion first, then a list that the commands decided, not your memory: after the last command run `ls` on `<docs_dir>/<id>/` and list what is there.

- **files made**: each output, with its path and whether it replaced an earlier file (`design.docx`, `trace.xlsx`, `requirements.xlsx`, or `trace.csv` and `requirements.csv` in their place);
- **not made**: each output that was not made, with the reason (the missing tool, the missing source, the exit code and message);
- the trace check result, as a line: exit code and its summary line;
- for a CSV written in place of an XLSX, which tool is missing or failing and why (the `command -v` result or the message `uv` gave), and how to get the XLSX (install `uv`, then export again).

Then send `clear --pack arch` as the last call of the stage.

## Never

- Write any file other than `design.docx`, `trace.xlsx`, `requirements.xlsx`, `trace.csv` and `requirements.csv` in `<docs_dir>/<id>/`.
- Change `design.md`, `trace.md` or `requirements.md`.
- Install a tool. Name it and how to install it, and let the user do it.
- Pass document text through the shell.

# Formats

The files the qa pack writes, in the form `scripts/report-check.mts` reads. `plan` and `run` write these forms exactly; `review` and the check read them. A file that departs from a form is bad input for the check (exit code 2) when its structure is broken, and a gap (exit code 1) when a value is wrong.

## Folder layout

```
<qa_dir>/<id>/
  plan.md           the test plan (plan)
  report.md         the results (run)
<evidence_dir>/<id>/
  Q-1-expected.png  the evidence files (run)
  Q-2-fail.png
  Q-2-console.txt
```

- `<qa_dir>` is the `qa_dir` setting, `docs/qa` by default. It is tracked by git.
- `<evidence_dir>` is the `evidence_dir` setting, `.nexus/.local/qa` by default. It stays out of git, because a screenshot of a signed-in browser can hold personal data. The report names evidence files by file name only.
- `<id>` is a short slug the user gives at plan time, such as `checkout-smoke`: `[a-z0-9][a-z0-9-]{0,63}`. It names the two folders and nothing else.
- The check runs on the qa folder:
  - `node "${CLAUDE_SKILL_DIR}/scripts/report-check.mts" plan <qa_dir>/<id>` checks the plan.
  - `node "${CLAUDE_SKILL_DIR}/scripts/report-check.mts" report <qa_dir>/<id> --evidence <evidence_dir>/<id>` checks the report against the plan and looks for the evidence files.
  - Add `--json` for one JSON object instead of lines.

## Front matter

Both files start with a front matter block: a `---` line, `key: value` lines, and a closing `---` line. A file without it, with an unclosed block, with a line that is not `key: value`, or with a key twice is bad input.

`plan.md`:

```markdown
---
id: checkout-smoke
target: local
source: docs/specs/SPEC-20261201-checkout.md
approved: 2026-12-15, by user
---
```

- `id`: the slug of the folder.
- `target`: the target the plan is mostly for, a name from `.nexus/qa.yaml`.
- `source`: where the scenarios come from: a SPEC path, an arch `trace.md` path, `user` (the user's description) or `exploratory`.
- `approved: <YYYY-MM-DD>, by user` is the user's approval of the plan. `plan` writes it only after the user's answer, and `run` refuses a plan without it. The whole line must match `^approved: \d{4}-\d{2}-\d{2}, by user$`: the key in lower case, single spaces, a real date and nothing else on the line. Any other form (`Approved:`, two spaces, a trailing space or period) is a `front-matter` gap and never counts as approved. Before approval the key is absent or empty. A later change to the plan removes the value, and the user approves again. In `plan` mode an unapproved plan is a note, not a gap.

`report.md`:

```markdown
---
plan: plan.md
run: 2026-12-15
tools: agent-browser (aside skipped: not running)
---
```

- `plan`: always `plan.md`.
- `run`: the date of the run, `YYYY-MM-DD`.
- `tools`: the browser tools used, and why any earlier tool in `browser.order` was skipped.

## The plan: plan.md

After the front matter come a title and the scenarios. Text outside the scenarios, and fenced code, is ignored.

```markdown
### Q-2 Guest places an order

Traces: AC-3
Target: local
Viewport: mobile
Risk: 4 writes data

Steps:
1. Open `/cart` with one item in it.
2. Click "Checkout".
3. Fill the guest form with the test address.
4. Click "Place order".

Expected: The order page shows an order number and the cart is empty.
```

A scenario is a level-3 heading `### Q-<n> <name>`, where `<n>` is a number from 1 with no leading zero and the name is not empty. Ids are unique in the file. A level-3 heading that looks like a scenario heading but is not in this form, such as `### q-1 Name`, `### Q 1 Name`, `### Q1 Name` or `### Q-x Name` (it starts with `q`, optional blanks, then a dash or a digit, in any case), is a `bad-heading` gap and not a scenario. Its body runs to the next heading of level 1 to 3 and holds these lines, each once and in this order. `Kind:` is the only optional line. The labels are read in any case.

- `Traces:` the ids the scenario checks, separated by commas: `AC-1` from a SPEC, `REQ-2` or `SFR-001` from an arch register. An id is letters and digits, a dash, then letters and digits. A scenario with no requirement behind it says `Traces: exploratory`, alone.
- `Target:` one target name, such as `local`.
- `Viewport:` `desktop`, `mobile` or `<width>x<height>` such as `1024x768`. The names come from `viewports` in `.nexus/qa.yaml`.
- `Kind:` optional: `flow` or `debug`. `flow` is an end-to-end user flow and is the default when the line is absent. `debug` is a check of a bug or of console logic. The line sits between `Viewport:` and `Risk:`. A value other than the two is a `bad-field-value` gap, a second `Kind:` line is `repeated-field`, and a `Kind:` out of its place is `field-order`.
- `Risk:` `none`, or entries `<step> <kind>` separated by commas, such as `4 writes data, 4 pays`. The kinds are `writes data`, `sends message`, `pays`, `deletes` and `logs in`. Each step must be a step of the scenario. `run` asks before each marked step.
- `Steps:` the label alone on its line, then a numbered list (`1.` or `1)`) that runs 1, 2, 3 and so on. An indented line continues the step above it. A `debug` step may hold a read-only script to run in the page, written only as an inline code span, `` `js: <expression>` ``. The check accepts such a step like any other and does not read the script; the `run` workflow decides how a script is used. A fenced code block in the steps is a `bad-script-form` gap when its info string starts with `js` or `javascript` (as in `js title="x"` or `{.js}`), or when its first line starts with `js:`. Write the expression inline as `js: ...` instead. Only the backticked inline `js:` form is ever run; the check does not judge any other fence, and no other fence is ever executed. A `js:` span in a scenario that is not `Kind: debug` is a `script-outside-debug` gap. Other fenced blocks, such as sample data, are fine.
- `Expected:` the expected result, as one text that may run over the next lines.

## The report: report.md

After the front matter come a title, the results table, and, when a scenario failed, the failure sections and the bug candidates.

```markdown
| scenario | result | tool | viewport | evidence | note |
| --- | --- | --- | --- | --- | --- |
| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |
| Q-2 | fail | agent-browser | mobile | Q-2-fail.png, Q-2-console.txt | retried once after a timeout |
| Q-3 | blocked | | | | the sign-in needs the user to type the password |
| Q-4 | pass | agent-browser | desktop | | no evidence: exploratory pass, nothing looked wrong |
```

The table follows these rules:

- The file holds one Markdown pipe table, written with no blank line inside it. Text outside it is ignored. A second table, or rows after a blank line that ends the table, is bad input (exit code 2).
- Every row starts and ends with `|`. A `|` inside a cell is written `\|`. Outside fenced code, any line that starts with `|` but does not end with an unescaped `|` is bad input (exit code 2, with the file and line), inside the table or outside it. This holds for `plan.md` too.
- The header names are matched without regard to case or spacing. They must be exactly the columns above, in this order, and the separator line (`| --- | --- |`) must follow the header.
- A row with another number of cells than the header is bad input.
- One row for each scenario of the plan, and no other row.

The columns:

- `scenario`: the id of a plan scenario, such as `Q-1`.
- `result`: `pass`, `fail`, `blocked` (the run could not do the step, for a reason outside the app) or `not_run`.
- `tool`: the browser tool that ran the scenario. Required for `pass` and `fail`.
- `viewport`: the viewport it ran at. Not checked.
- `evidence`: file names separated by commas, or empty. A name is `[A-Za-z0-9][A-Za-z0-9._-]{0,99}`, has no `..`, and ends in `.png`, `.jpg`, `.jpeg`, `.webp`, `.txt`, `.json` or `.log`. A name is used once in a cell.
- `note`: free text, with the rules below.

What each result needs:

- `pass`: a tool, and evidence, or a note that starts `no evidence: <reason>`.
- `fail`: a tool, evidence, a failure section and a bug candidate line.
- `blocked` and `not_run`: a note that gives the reason.

### Failure sections

Each `fail` row has a section under a `## Failures` heading, as a level-3 heading `### Q-<n> <name>`, once. A heading there that looks like this one but is not in this form is a `bad-heading` gap. Its body holds these lines, each once, in any order:

```markdown
### Q-2 Guest places an order

Steps to reproduce:
1. Open `/cart` with one item in it.
2. Click "Place order".

Expected: The order page shows an order number.
Actual: The button does nothing and the console shows a 500.
Evidence: Q-2-fail.png, Q-2-console.txt
Severity: major
```

- `Steps to reproduce:` a numbered list that runs 1, 2, 3 and so on, starting on the line after the label.
- `Expected:` and `Actual:` text, which may run over the next lines.
- `Evidence:` file names that are all in the evidence cell of the row. It may name a part of the cell.
- `Severity:` one of `critical`, `major` or `minor`.

### Bug candidates

Each `fail` row has exactly one line under a `## Bug candidates` heading: `- Q-<n> [<trace ids>] <what is wrong>`. The line starts with `- Q-<n> ` (a `*` bullet works too). The ids in the brackets are exactly the `Traces:` ids of the scenario in the plan, separated by commas and in any order, or `[exploratory]` for an exploratory scenario, and some text follows the brackets. `nexus:dev plan` takes the line as its task. A line in another form or with other ids is `bad-bug-candidate`, a second line for one scenario is `repeated-bug-candidate`, and a line for a scenario that did not fail is `stray-bug-candidate`.

## Evidence files

- A screenshot is `Q-<n>-expected.png` at the expected result and `Q-<n>-fail.png` at a failure. Console errors and failed requests are `Q-<n>-console.txt` and `Q-<n>-network.txt`. These names are a habit; the check applies the name rule above and nothing more.
- With `--evidence <dir>`, each name the report lists must be a regular file in that folder. A missing file, a folder, or a symlink is a gap. A file that no row names is not.
- Aside cannot write files outside its session, so the `aside repl` script prints each file as a line `EVIDENCE <name> <base64>` and `scripts/aside-evidence.mts` writes the files:

  ```
  aside repl --agent claude-code --title "<title>" --json --file <script.js> | node "${CLAUDE_SKILL_DIR}/scripts/aside-evidence.mts" <evidence_dir>/<id>
  node "${CLAUDE_SKILL_DIR}/scripts/aside-evidence.mts" <evidence_dir>/<id> <json file>
  ```

  It reads the JSON that `aside repl --json` prints, checks every `EVIDENCE` line first, and writes nothing unless all of them are valid. It refuses an unsafe name, a name used twice, a file that already exists, a decoded file over 20 MiB, decoded files over 100 MiB together, an input over 150 MiB, bad base64, and a folder (or a parent below the working folder) that is a symlink. It prints the other lines of the output unchanged, then `wrote <name> (<bytes> bytes)` for each file. Exit code 0 is a clean run. Exit code 1 means the REPL run reported an error (`run.error` is any truthy value or any object; `null`, `false`, `0` and `""` are no error): the evidence is still written, the output is printed, and the error goes to stderr. A script that threw may leave `run.content` out; with an error set that is still exit code 1, and only the error is printed. Exit code 2 is bad input: bad JSON, no `run` object, no `run.content` when there is no error, or any rule above.

## What the check reports

Each gap is `<file>:<line>: <kind>: <message>`, then any `note:` lines and one summary line such as `report-check: 4 scenarios (2 pass, 1 fail, 1 blocked, 0 not_run), 0 gaps`. Exit code 0 means no gap, 1 means a gap, 2 means bad input. In `report` mode the gaps of `plan.md` come first, then those of `report.md`, each by line. The kinds:

- `front-matter`: a front matter value that is missing or in another form (`id`, `target`, `source`, `approved`, `plan`, `run`, `tools`).
- `bad-heading`: a level-3 heading that looks like a scenario heading (it starts with `q`, optional blanks, then a dash or a digit, in any case) but is not `### Q-<n> <name>`. It applies to the plan and to the `## Failures` section of the report.
- `duplicate-id`: a scenario id, or a failure section, used twice.
- `no-scenarios`: the plan has no scenario.
- `missing-field`: a field line, or a line of a failure section, that is not there. The line is the heading of the scenario or section.
- `repeated-field`: a field line given more than once.
- `field-order`: the field lines of a scenario are not in the order above.
- `empty-field`: a field line with nothing after it.
- `bad-field-value`: a value in another form (`Traces`, `Target`, `Viewport`, `Kind`, `Risk`, `Severity`).
- `bad-steps`: steps that are not a numbered list from 1, text in the list that is not a numbered item, or a list that starts on the label line.
- `risk-step`: a `Risk:` entry for a step the scenario does not have.
- `bad-script-form`: a fenced code block in the steps whose info string starts with `js` or `javascript`, or whose first line starts with `js:`. The line is the opening fence.
- `script-outside-debug`: a `js:` code span in a scenario that is not `Kind: debug`.
- `unapproved`: `report` mode only, the plan has no approval.
- `missing-row`: a plan scenario with no row in the table. The line is the table header.
- `unknown-scenario`: a row for a scenario that is not in the plan.
- `repeated-row`: a second row for one scenario.
- `bad-result`: a result that is not one of the four.
- `missing-tool`: a `pass` or `fail` row with no tool.
- `bad-evidence-name`: an evidence cell with a name that breaks the name rule, an empty item, or a name twice.
- `pass-no-evidence`: a `pass` with neither evidence nor `no evidence: <reason>`.
- `missing-note`: a `blocked` or `not_run` row with no note.
- `fail-no-evidence`: a `fail` row with no evidence.
- `missing-failure-section`: a `fail` row with no failure section.
- `stray-failure`: a failure section for a scenario whose row is not a `fail`.
- `failure-evidence`: an `Evidence:` name that is not in the evidence cell of its row.
- `missing-bug-candidate`: a `fail` row with no bug candidate line.
- `stray-bug-candidate`: a bug candidate line for a scenario whose row is not a `fail`.
- `bad-bug-candidate`: a bug candidate line that is not `- Q-<n> [<ids>] <text>`, or whose ids are not the `Traces:` ids of its scenario.
- `repeated-bug-candidate`: a second bug candidate line for one `fail` row.
- `evidence-missing`: with `--evidence`, a named file that is not in the folder, or is not a regular file.
- `evidence-symlink`: with `--evidence`, a named file that is a symlink.

The check does not open the evidence files and does not judge what a screenshot shows. A file over 5 MiB is bad input.

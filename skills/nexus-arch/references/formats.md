# Formats

The files the arch pack writes, in the form `scripts/trace-check.mts` reads. `intake`, `design` and `export` write these forms exactly; `review` and the check read them. A file that departs from a form is bad input for the check (exit code 2), not a gap.

## Folder layout

```
<docs_dir>/<id>/
  requirements.md   the register (intake)
  design.md         the design document (design)
  trace.md          the traceability matrix (design)
```

- `<docs_dir>` is the `docs_dir` setting, `docs/arch` by default.
- `<id>` is a short slug the user gives at intake, such as `city-library-portal`. It names the folder and nothing else.
- Export writes `design.docx`, `trace.xlsx` and `requirements.xlsx` next to these files.
- The check runs on the folder: `node "${CLAUDE_SKILL_DIR}/scripts/trace-check.mts" <docs_dir>/<id>`.

## Tables

Both tables follow the same rules:

- The file holds one Markdown pipe table, written with no blank line inside it. Text outside it, such as the front matter, is ignored. A second table, or rows after a blank line that ends the table, is bad input (exit code 2): the check does not guess which table is the register.
- Every row starts and ends with `|`. A `|` inside a cell is written `\|`. Outside fenced code, any line that starts with `|` but does not end with an unescaped `|` is bad input (exit code 2, with the file and line), inside the table or outside it.
- The header names are matched without regard to case or spacing. They must be exactly the columns below, in this order, and the separator line (`| --- | --- |`) must follow the header.
- A row with another number of cells than the header is bad input.
- Put one requirement in one row. Do not wrap a row over several lines.

## The register: requirements.md

One row for every requirement of the RFP, including the evaluation-only and bidder instruction items.

The file starts with a front matter block that `intake` writes, above the table:

```markdown
---
kind: kr-public
approved: 2026-12-14, by user
---
```

- `kind:` is the RFP kind the user confirmed at intake: `kr-public`, `na-public`, `jp-enterprise` or `private` (see `rfp-kinds.md`).
- `approved: <YYYY-MM-DD>, by user` is the approval of the register. `intake` writes it only after the user's answer, in exactly this form with the day's date, and `design` refuses a register without it. Before approval the block holds `kind:` only. A later change to the register removes the line, and the user approves again.
- The check does not read the front matter: as text outside the table it is ignored.

```markdown
| id | generated | source file | page or section | category | priority | statement | design requirement | reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
```

- `id`: the RFP's own id, kept as written. When the RFP gives none, a generated `R-<n>` (see `rfp-kinds.md` for what each kind keeps). Not empty, and unique in the file.
- `generated`: `yes` when the intake made the id up, `no` when it is the RFP's own. Only `yes` or `no`.
- `source file`: the RFP file the requirement was read from, as the user named it.
- `page or section`: the page, the section number, or both, as the RFP shows them (`p.12, 3.1.1`). Use the section heading's own words when the file has no pages.
- `category`: the category as the RFP gives it, in the RFP's language. Empty when it gives none.
- `priority`: the priority as written (`Must`, `필수`, `必須`, `30 points`). Empty when it gives none; never infer one.
- `statement`: the requirement as written in the RFP, in its language. Do not paraphrase, translate or merge two requirements into one row.
- `design requirement`: `yes` when the design has to answer the item, `no` for evaluation-only items and bidder instruction items. Only `yes` or `no`.
- `reason`: required when `design requirement` is `no`, empty otherwise. Say why, starting with the kind of item: `evaluation-only: ...` or `bidder instruction: ...`.

An evaluation-only item is a criterion or score used to choose the bidder. A bidder instruction item says how to write, package or submit the proposal. Neither is answered by the design. A mandatory criterion that restates a requirement stays `no`, and its reason names the requirement it restates, which carries the trace.

## The matrix: trace.md

One row for every register row whose `design requirement` is `yes`, and for no other row.

```markdown
| requirement id | source | statement summary | priority | design elements | verification method | acceptance | status |
| --- | --- | --- | --- | --- | --- | --- | --- |
```

- `requirement id`: an `id` of the register, for a `yes` row.
- `source`: the source file and the page or section, as one text.
- `statement summary`: a short summary of the statement, in `language.docs`.
- `priority`: as in the register.
- `design elements`: the elements that answer the requirement, as ids such as `D-1, D-3` separated by commas, semicolons or spaces. When the design does not answer it, write `not covered: <reason>`; the reason is required.
- `verification method`: one or more of the four methods below, separated by commas. It may be empty only on a `not covered:` row.
- `acceptance`: how the requirement is accepted, in one sentence a tester could act on. Not checked by the script.
- `status`: free text, such as `designed` or `open`. Not checked by the script.

## Verification methods

The four methods, and no others, as the vocabulary of a verification matrix in systems engineering:

- `Analysis`: confirm by calculation, modeling or review of data, without running the system.
- `Demonstration`: confirm by operating the system and watching the result, with no measuring.
- `Inspection`: confirm by examining the design, the code, a document or the delivered item.
- `Test`: confirm by running the system under set conditions and measuring the result against the limit.

## Design elements: design.md

A design element is a level-3 heading `### D-<n> <name>`, where `<n>` is a number and the name is not empty. Ids are unique in the file. Its body runs to the next heading of level 1 to 3 and holds one of two lines:

```markdown
### D-1 Catalog search service

Answers catalog searches from a search index rebuilt every night.

Traces: SFR-001, PER-001
```

- `Traces: <ids>`: the register ids the element answers, separated by commas or semicolons. Each must be a register row whose `design requirement` is `yes`.
- `added: <reason>`: the reason the element exists although no requirement asks for it. Use it for an element that only the design needs, and say why.

An element with neither line is a gap. `Traces:` and `added:` are read in any case. Headings inside fenced code are not elements, and a `### D-` heading of another form is bad input. Other headings and text are free.

The matrix and the elements must name each other: when a matrix row lists `D-1`, `D-1` traces that requirement, and the other way round. The check compares ids only.

## What the check reports

Each gap is `<file>:<line> <kind> <message>`, then one summary line. Exit code 0 means no gap, 1 means a gap, 2 means bad input. The kinds:

- `duplicate-id`: an id is used twice in the register, in `design.md` or in the matrix.
- `missing-reason`: a register row marked `no` with an empty `reason`.
- `uncovered`: a design requirement with no matrix row, or a row with an empty `design elements` cell.
- `empty-reason`: `not covered:` or `added:` with no reason after it.
- `unknown-requirement`: a matrix row or a `Traces:` id that is not in the register.
- `not-design-requirement`: a matrix row or a `Traces:` id for a register row marked `no`.
- `unknown-element`: a matrix row names an element that `design.md` does not have.
- `untraced-element`: an element with neither a `Traces:` id nor an `added:` reason.
- `mismatch`: the matrix and `design.md` disagree about which element answers which requirement.
- `bad-method`: a `verification method` outside the four, or empty on a covered row.

# design

Write the design document and the traceability matrix from the approved requirements register, check that every design requirement is answered, and list the slices `nexus:dev` can take on. The register is the input; this stage never changes it.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

- `/nexus:arch design <id>` (Claude Code) or `$nexus:arch design <id>` (Codex).
- The stage picker recommended it: the register is approved and there is no `design.md` yet.
- Run it again to revise a design after the register was re-approved.

## Steps

1. **Settings and the id.** Read `docs_dir` (default `docs/arch`), `language.docs` and `protected` as `SKILL.md` says, and `references/core-rules.md` once per session. Take the id from the command, or when it is missing list the folders in `<docs_dir>` that hold a `requirements.md` and ask which one. Send `set --pack arch --stage design --title '<id>'` (`SKILL.md`, Session state) with the next tool call.
2. **Refuse without an approved register.** Do this before anything is written.
3. **Read** `<docs_dir>/<id>/requirements.md`, `references/design-template.md` and `references/formats.md`. The rows with `design requirement` `yes` are what the design answers; the rows with `no` are context only. When `design.md` or `trace.md` already exists, say so and ask: revise it, keeping the ids of the elements that stay (recommended), or write it again from the register.
4. **Write the design** and the matrix.
5. **Check the trace.**
6. **Check the writing.**
7. **Report.**

## Refuse without an approved register

The register is approved when its front matter holds the approval marker that `intake` writes: the file starts with a line `---`, the block closes with a second `---`, and inside it is exactly one line

`approved: <YYYY-MM-DD>, by user`

where `<YYYY-MM-DD>` is a real date, matched as `\d{4}-\d{2}-\d{2}`. Read the first lines of the file and check them.

Refuse, in `language.conversation`, when any of these holds:

- the register file does not exist;
- no front matter: the file does not start with `---`;
- no `approved:` line in the front matter;
- an empty value after `approved:`;
- a value that is not a date, or not followed by `, by user`.

When it refuses, the stage writes nothing: no `design.md`, no `trace.md`, no change to the register. Say which condition failed and send the user to `/nexus:arch intake <id>` (`$nexus:arch intake <id>` in Codex), where `workflows/intake.md` shows the register again and records the approval. Do not offer to write the marker here, and never write it: only `intake`, after the user's answer, does.

## Write the design

Write `<docs_dir>/<id>/design.md` and `<docs_dir>/<id>/trace.md` with the file-writing tool. Never write them through the shell.

Never edit `requirements.md` in this stage: the user approved it as it stands, and a change to it needs a new approval in `intake`.

**design.md** follows `references/design-template.md`: the sections in that order, the headings and text in `language.docs`, and the element headings, the `Traces:` and `added:` labels, the ids and the diagram code exactly as the template shows them.

- Take the facts from the register and the RFP's own text; a fact you could not confirm goes under Risks and open questions, never into a section as a statement. Ask the user only for a choice the register cannot settle and that shapes the whole design, in one round of at most three questions.
- One element `### D-<n> <name>` for each part of the system, with exactly one of `Traces: <ids>` or `added: <reason>` on a line of its own.
- Every register row whose `design requirement` is `yes` gets at least one element that names it in `Traces:`, or a `not covered: <reason>` cell in the matrix. Never invent a trace, an element or a requirement id to close a gap.
- Items the user settled at approval (a project management item, a future-phase item) are followed as the register has them.
- End with the section `SPEC candidates`: the slices that can be built and checked on their own, each with its requirement ids and its elements, so that every design requirement is in at least one slice.

**trace.md** holds the one table of `references/formats.md`, with the columns `requirement id`, `source`, `statement summary`, `priority`, `design elements`, `verification method`, `acceptance` and `status`, and one row for every register row marked `yes` and for no other row.

- `design elements`: the ids that answer the requirement, such as `D-1, D-3`, or `not covered: <reason>`.
- `verification method`: one or more of `Analysis`, `Demonstration`, `Inspection` and `Test`, and no other word. Choose the method a tester could use: measuring under set conditions is `Test`, watching the system work is `Demonstration`, reading a document or the design is `Inspection`, calculating or modelling is `Analysis`.
- `acceptance`: one sentence a tester could act on. `status`: `designed`, or `not covered`.
- The matrix and the elements name each other: when a row lists `D-1`, element `D-1` traces that requirement, and the other way round.
- A `|` inside a cell is written `\|`; one requirement stays on one line.

## Check the trace

Run `node "${CLAUDE_SKILL_DIR}/scripts/trace-check.mts" <docs_dir>/<id>` and record the exit code. Send `set --pack arch --stage design --checks pass` for exit 0 and `set --pack arch --stage design --checks fail` for any other exit, with the next tool call.

- exit 0: no gap. The check passed.
- exit 1: gaps. Each line names the file, the line, the kind and the message. Fix the design or the matrix with the file-writing tool, and run it again. A requirement the design cannot answer gets `not covered: <reason>` in its matrix row; an element that only the design needs gets `added: <reason>`. Never edit the register, and never add a requirement id, a trace or a reason that is not true in order to get exit 0.
- exit 2: bad input. A file departs from the form in `references/formats.md`; fix the form and run it again.
- After three rounds that still end in a gap, stop and report the remaining gaps and the options. Do not go on to the writing check.

## Check the writing

Run `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" --lang <language.docs> <file>` on `design.md` and on `trace.md`, when `language.docs` is `ko`, `ja` or `en`. Do not check `requirements.md` or any text quoted from the RFP; the register stays in the RFP's language.

- The lines this stage wrote are every line of a file new in this run, and the lines that differ from the saved version when a design is revised. A finding on another line is not this stage's to fix.
- Rewrite every `hard` finding on a line this stage wrote, with the file-writing tool, and run the check again. Record each run with its exit code.
- The check is `failed` only when a `hard` finding on a line this stage wrote is still there after the rewrite. `count` and `judgment` findings are advice: list them, and never let them fail the check. Exit 0 is `passed`; exit 1 without such a finding is `passed` with the findings listed.
- Exit 2, a missing `node` or script, or another `language.docs` is `not_run` with the reason; go on, and never round it up to passed.
- A rewrite can change the elements or the matrix: run the trace check again after it.

## Report

The conclusion first: the files written, and whether the trace check passed. Then:

- counts from the check's last line: design requirements, elements, gaps, and how many are `not covered` or `added`, each with its reason;
- the check log: each command with its exit code, or `not_run` with the reason;
- the SPEC candidates, as the design lists them, with the requirement ids each covers. `nexus:dev`'s `spec` stage takes one of them as its input and copies the ids into the SPEC, so the trace continues;
- open questions from the Risks and open questions section.

Next stage: `review`, by an agent that did not write the design.

## Never

- Write any file other than `<docs_dir>/<id>/design.md` and `<docs_dir>/<id>/trace.md`.
- Edit or change the register; a change to it goes through `intake` and a new approval.
- Run when the register is not approved.
- Pass document text through the shell.

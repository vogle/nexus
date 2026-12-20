# spec

Write the contract for a large change: what it shall do, how each result is checked, and which paths it may touch. Approval of the SPEC is approval ①.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## When

Tier large, or when the user asks for a SPEC. For other tiers the plan is the design and no SPEC is written.

## Steps

1. When an open SPEC already covers the outcome (plan step 2), change that one (Changes after approval) instead of starting another. Otherwise copy `references/spec-template.md` to `<specs_dir>/SPEC-<yyyymmdd>-<slug>.md` (`specs_dir` from `.nexus/dev.yaml`, default `docs/specs`), without its `Modified from MoAI-ADK` notice line. Write the body in `language.docs`; keep the headings, REQ/AC ids and the GEARS keywords (`When`, `While`, `Where`, `IF`, `THEN`, `shall`) in English.
2. Fill **Intent**: the problem and the outcome in a few sentences. When behavior must not change, end it with `kind: refactor`.
3. Write **Requirements** in GEARS form, one per line:
   - `- REQ-<n>: [Where <feature>] [While <state>] [When <event>] <subject> shall <behavior>`
   - Exactly one `shall` per line. A second behavior gets its own REQ.
   - Every `When` requirement has a failure path: `- REQ-<m> (REQ-<n>): IF <condition>, THEN <subject> shall <behavior>`, or ends with `· failure: none — <reason>`.
4. Write **Acceptance** criteria: `- AC-<n> (REQ-<a>, REQ-<b>): <result>` followed by an indented `verify: <command>` (a withdrawn AC has `withdrawn: <reason>` in its place, see Changes after approval). A criterion nobody can check is not acceptance; rewrite it until a command can decide it. Apply `references/check-completeness.md` item 5 (mutant probe) to each criterion.
5. Write **Scope**: `write` paths, `read-only` paths, and `forbidden` paths. Build may change only the `write` paths.
6. Write **Risks** by walking the "Before the change" part of `references/risk-checklist.md`. When the change deletes, moves, overwrites or migrates data or files, or changes a public interface, permissions or deployment, name its rollback and every irreversible effect, or leave a `[NEEDS CLARIFICATION]` for them.
7. Write **Decisions** (choice, options, reason, and how to undo it) and **Non-goals**.
8. Mark every missing answer as `[NEEDS CLARIFICATION: <question>]`. Ask the user those questions together.
9. Check the SPEC before showing it. First run the SPEC check (`SKILL.md`, The core skill): `node "${CLAUDE_SKILL_DIR}/scripts/spec-check.mts" <spec file>`. Fix every error it prints and run it again until it exits 0. It covers: one `shall` per REQ, a failure path for every `When` REQ, every AC naming existing REQs and holding a `verify:` or `withdrawn:` line, a Scope whose `write` paths stay inside the repository, the required sections, a valid `status`, and no `[NEEDS CLARIFICATION` outside a draft. A `warning:` line is advice: `size` (more than 12 requirements or 400 lines) means propose splitting the SPEC, and `needs-clarification` means the questions of step 8 are still open. Then check by eye what the script cannot read:
   - **Risks** names a rollback and the irreversible effects when the change deletes, moves, overwrites or migrates data or files, or changes a public interface, permissions or deployment;
   - every acceptance criterion can be decided by its command (step 4).
10. **Approval ①.** Show the SPEC. When the user approves, set the frontmatter `status: approved` and bind the approval to the content: run `node "${CLAUDE_SKILL_DIR}/scripts/spec-check.mts" digest <spec file>` and write `approved: <YYYY-MM-DD>, by user (<basis>); digest: <hex>`, where `<basis>` is the user's words and `<hex>` is the 64 digits it printed. Run the check once more: it must exit 0 with no `approval-stale` and no `approval-unbound` line.

## Approval digest

The digest binds approval ① to what was approved. `build` recomputes it before slicing, and the check reports `approval-stale` when it no longer matches. It is the SHA-256 (hex, lower case) of the text `nexus-spec-digest-v1`, then, in this order, for each of four groups a line `<name> <count>` and the group's lines, each followed by a line end:

| Group | Its lines |
| --- | --- |
| `requirements` | every requirement of `## Requirements`: its requirement item (`- REQ-<n>`, or a `*`, `+` or `1.` item) and the lines that run on: the indented lines and the unindented lines right after it, up to a blank line or a heading |
| `acceptance` | the acceptance criteria of `## Acceptance`, each its item and the lines that run on (indented, or unindented up to a blank line or a heading), without its `verify:` line (and what runs on after it); a `withdrawn:` line is part of it |
| `forbidden` | the `forbidden:` entry of `## Scope` (`- forbidden: ...`), with its nested lines |
| `decisions` | every line of `## Decisions` |

Each line is normalized first: line ends become `\n`, trailing whitespace is removed, and blank lines (those that are empty after that) are left out. Nothing else is changed, so the case, the inner spacing and the indentation count.

Left out, so they may change without changing the digest: the front matter (`status`, `completed`, the `approved` line itself), Intent, the `write:` and `read-only:` entries, the `verify:` commands, Risks, Non-goals, Plan, Result, and any other section. Plan, Risks, Result and the status change while building, as they should. The digest cannot notice a change of Intent, Non-goals or a `write:` path: such a change still needs approval ① again (Changes after approval), and the user decides.

A SPEC approved before the digest existed has none: the check only warns (`approval-unbound`), and the next approval ① records one. A SPEC whose status is `completed` is a record and is kept as written: the check reads its sentences as they are and reports a second `shall` or a missing failure path as a warning, never as an error.

## Input from an arch design

When the task names a `nexus:arch` design (`<docs_dir>/<id>/design.md`, `docs_dir` from `.nexus/arch.yaml`, default `docs/arch`) or one candidate of its `SPEC candidates` section, read that candidate and write the SPEC from it. When the task names only the design, ask which candidate. The steps above still apply; these points change:

- **Intent** cites the design document and the candidate (`design.md`, `S2`).
- **Requirements** take the candidate's requirement ids and design elements. Each REQ line ends with the source requirement ids in brackets, for example `[SFR-001, SFR-002]`, so the trace continues from the register to the SPEC. Read each id's statement in the register (`<docs_dir>/<id>/requirements.md`); `trace.md` only holds a summary of it. Never invent an id.
- **Acceptance** carries the verification method of the arch matrix (`trace.md`): `Analysis`, `Demonstration`, `Inspection` or `Test`. Only an automatable check becomes an AC with a `verify:` command, and a `verify:` line is still a command. The other methods stay in the arch matrix: list each as `- Matrix: REQ-<n> [<ids>] — <method>, checked in the arch matrix` after the ACs. It is not an AC, so it has no `verify:` line.
- **Scope** comes from the files the candidate's design elements name. When the design names none, Scope is decided in the SPEC as usual.
- Approvals are unchanged: this SPEC needs approval ① like any other.

## Output

An approved SPEC file. Next stage: `build`.

## Changes after approval

If build finds the SPEC wrong or incomplete, it stops and comes back here. Change the SPEC and list what changed. A change to Intent, Requirements, Acceptance, Scope, Non-goals or Decisions needs approval ① again before build continues; a change to Plan, Risks or Result does not, but is listed in the build report. A change to a requirement, an acceptance criterion, a `forbidden:` entry or a Decisions line also shows as `approval-stale` in the check (Approval digest). On approval ① again, add `; re-approved <YYYY-MM-DD> (<what changed>), by user (<basis>)` to the `approved` line before the `digest:` and replace the old digest hex with the new digest from `spec-check.mts digest`.

To withdraw an AC (the user agrees it no longer applies), keep its line in **Acceptance**, replace its `verify:` line with `withdrawn: <reason>`, and get approval ① again. Build then runs no command for it, and its Result line is `- AC-<n>: withdrawn — <reason>, approved by the user <YYYY-MM-DD>`.

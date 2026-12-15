# spec

Write the contract for a large change: what it shall do, how each result is checked, and which paths it may touch. Approval of the SPEC is approval ①.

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
9. Check the SPEC yourself before showing it:
   - every REQ has one `shall`;
   - every `When` REQ has a failure path;
   - every AC names its REQs and has a `verify:` line, or a `withdrawn:` line after a withdrawal (Changes after approval);
   - **Risks** names a rollback and the irreversible effects when the change deletes, moves, overwrites or migrates data or files, or changes a public interface, permissions or deployment;
   - no `[NEEDS CLARIFICATION]` is left;
   - more than 12 requirements or 400 lines: propose splitting the SPEC.
10. **Approval ①.** Show the SPEC. When the user approves, set the frontmatter `status: approved` and `approved: <YYYY-MM-DD>, by user`.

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

If build finds the SPEC wrong or incomplete, it stops and comes back here. Change the SPEC and list what changed. A change to Intent, Requirements, Acceptance, Scope, Non-goals or Decisions needs approval ① again before build continues; a change to Plan, Risks or Result does not, but is listed in the build report.

To withdraw an AC (the user agrees it no longer applies), keep its line in **Acceptance**, replace its `verify:` line with `withdrawn: <reason>`, and get approval ① again. Build then runs no command for it, and its Result line is `- AC-<n>: withdrawn — <reason>, approved by the user <YYYY-MM-DD>`.

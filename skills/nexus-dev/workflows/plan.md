# plan

Size the change, find what already exists, and get the plan approved before any code is written.

Reply to the user in `language.conversation` (SKILL.md, Language).

Offer `/nexus report` (once, in one line) only when a Nexus script or step fails in a way Nexus did not plan for: a Nexus script that crashes, a call that the workflow itself wrote wrong, or a file the plugin ships that is missing. A Nexus script that refuses bad input from the user's files or from another tool, or a missing `.nexus` settings file, is a planned result. Never offer it for a planned result such as a failing test, a review `fail` or a refused value.

## Input

The task as the user wrote it, the repository, `.nexus/project.yaml` (`purpose`, `language.docs`, `protected`) and `.nexus/dev.yaml` (`plans_dir`, `approvals.plan`).

## Steps

1. **Restate.** Write the task back in one or two sentences, with the done-condition as a testable sentence ("done when X gives Y"). List your assumptions. If the request is unclear or two requirements conflict, ask instead of picking a reading.
2. **Read the code.** Find the files, callers and tests the change touches. Trace the existing path before proposing a new one. Look in `specs_dir` and `plans_dir` for an open SPEC or plan (not `completed`) that covers the same outcome; when there is one, update it instead of starting a second.
3. **Size.** Apply the tier table in `SKILL.md`. State the tier and the signal that set it in one line, for example `tier: standard — touches 3 files and the session cookie (security)`.
4. **Research and reuse** (standard and large). Look for the cheapest source first: not needed at all, existing code, the standard library, a platform feature, an installed dependency, a proven library, then new code. For an unfamiliar feature, compare at least two public implementations and note why you chose one.
   - Write each fact the plan depends on and you have not confirmed as a question with an id (`Q1: does <library> <version> support X?`). Hand each to `researcher`, one question per agent, several at once (agent contract: who does the step, model, handoff block), with `web: allowed` unless the user said otherwise, and `language` = `language.conversation`. Ask yourself in this session when there is only one short question.
   - A new dependency: look up its exact name and version in its registry (for example `npm view <name>@<version> version`, `pip index versions <name>`, `cargo search <name>`) and cite the output. A name you cannot find is not used; compare a name that looks like a popular package letter by letter.
   - Use only answers that carry sources. Show what stayed `Unconfirmed` or in `Conflicts` as an assumption or an open question; never as a fact.
5. **Plan.** Write an ordered list of thin vertical slices. Each slice names the files it changes and the check that proves it (a test name or a command). When behavior must not change (a restructure, a rename, a dead-code sweep), say `kind: refactor`; build then uses the `refactor` method for its slices. A dead-code sweep names the tests that go with the code it removes.
   - small: three to five lines are enough.
   - standard: add the one design choice, the options considered, and the reason for the pick.
   - large: stop here and go to `spec` instead of writing a full plan; the SPEC is the plan.
6. **Approval ①** (standard). Show the tier, the plan and the open questions. Do not write implementation code until the user approves. For small, show the plan and continue unless the user objects.
   - `approvals.plan` in `.nexus/dev.yaml` (default `ask`) decides whether standard waits. With `ask`, wait as above.
   - With `auto`, when every condition below holds, show the tier, the plan and the line `approval ①: auto (approvals.plan)`, then go on to build without waiting:
     - the tier is standard;
     - no open question is left, including research answers that stayed `Unconfirmed` or in `Conflicts`;
     - the plan adds no dependency;
     - no file the plan names matches a `protected` pattern or is a file that configures or runs checks (the list in `guard.md`, "What it asks", in the `nexus` skill folder);
     - no security or public-API signal of the size tiers is present;
     - the user has not asked in this session to approve the plan first.
   - When a condition fails, name it in one line and ask for approval ① as with `ask`.
   - With `auto`, the small and trivial tiers, the SPEC approval of a large change and every "approval ① again" (build step 0, `workflows/spec.md` (Changes after approval), `references/run-record.md` (Resuming)) stay as they are.

## Input from a QA report

When the task names a bug candidate of a `nexus:qa` report (`<qa_dir>/<id>/report.md`, `qa_dir` from `.nexus/qa.yaml`, default `docs/qa`), a line such as `- Q-<n> [<ids>] <what is wrong>` under `## Bug candidates`, that bug is the task. When the task names only the report, ask which candidate. The steps above still apply; these points change:

- Keep the scenario id and its trace ids (`Q-2 [AC-3]`) in the restated task, the plan and the SPEC, so the trace continues from the requirement to the fix.
- Read the failure's section in the report (steps to reproduce, expected, actual) and the evidence files it names (`evidence_dir` from `.nexus/qa.yaml`, default `.nexus/.local/qa`). Evidence can show personal data: never copy it into a plan, a test or a commit.
- The done-condition is the scenario's `Expected:` from the QA plan. Name the QA rerun, `/nexus:qa run <id> Q-<n>`, as the fix's check next to the slice's test. It needs a browser and the user's yes, so build reports it as `not_run` until the user runs it.

## Output

- The tier and the next stage: `build` (trivial, small, standard) or `spec` (large). For standard and large, build starts by handing the approved plan or SPEC to the slicer agent, which splits the slices to builder size and gives each its test, write and read sets, check and `hard` mark; keep the plan at the level of slices and decisions.
- The approved slice list. Keep it in the conversation; write it to `<plans_dir>/<yyyymmdd>-<slug>.md` (default `docs/plans`), in `language.docs`, only when the user asks or the work will span sessions.

## Stop when

- A question only the user can answer is open.
- A fact the plan depends on stays unconfirmed after research: show it as an open question.
- The change turns out to be large: say so and move to `spec`.

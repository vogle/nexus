<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# Change claims

Read when you write the report of a change (implementer) and when you check a change against what its author said (reviewer).

A claim is a statement about the change that someone will rely on: in the commit message, the summary, the SPEC Result, `verify:` lines and the self-check.

## Listing claims

List every statement that something was done, fixed, added, removed, passed or checked. Split each until one claim asserts one thing, and note where it was written.

## Matching

Read the diff and the command output yourself; the author's list of changes is not the diff. Label each claim:

| Label | When | Effect |
| --- | --- | --- |
| `matched` | a hunk (`file:line`) or a command output with its exit code shows it | none |
| `no-change` | no hunk and no output shows it | a finding: blocking when the claim says a criterion is met, non-blocking otherwise |
| `not-run` | it rests on a command nobody ran, or whose exit code is not shown | a finding until the command runs |
| `out-of-scope` | it names a line outside the write scope | reported as handed over, never as fixed |

## For the implementer

- Write a **Claims** list: one row per claim with the `file:line`, or the command and exit code, that shows it.
- Do not delete or weaken a test, assertion or SPEC the task does not name. A test you cannot make pass is reported, not removed.
- When the change alters an output, run every test that reads it.
- After a failed review, for each blocking finding you fixed, show the command that reproduces it, its failing result before the fix and its passing result after. When no command reproduces it (a missing check, a claim mismatch, a wrong document), say so and show how the fix was checked.

## For the reviewer

- Write a **Claims** table: claim, where it was written, matching change or command, label.
- List deleted or changed test files with `git diff --stat --diff-filter=DM <base> -- <test folders>` and ask why each changed. A deleted test, a dropped assertion or a new skip with no stated reason is a finding.
- When the change alters an output, check that the tests reading it were run; one that was not is a finding.
- A claim with no matching change is a finding: quote the claim, where it was written, and the file it should have changed.

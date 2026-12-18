<!-- Modified from ECC (MIT); see THIRD_PARTY_NOTICES. -->

# Run record

A build that stops part way (the session ends, the context is compacted, the user comes back tomorrow) resumes from a run record instead of from memory. The record stays on this machine and is deleted when the change is committed or dropped.

## Where

`.nexus/.local/runs/<id>.md`, one file per change. `<id>` is the SPEC id for a large change, otherwise `YYYYMMDD-<slug>` from the task, using only `A-Z`, `a-z`, `0-9`, `.`, `_` and `-`.

`.nexus/.local/` ignores itself, so nothing in it is committed and the project's own `.gitignore` is not touched (`references/state.md` in the `nexus` skill folder). Before any write or delete:

- Refuse, and say so, when `.nexus`, `.nexus/.local`, `.nexus/.local/runs`, `.nexus/.local/.gitignore` or the record itself is a symlink or not what it should be (a folder, or a regular file). A cloned repository must not point the record at a file outside the project.
- When `.nexus/.local/.gitignore` is missing, create it holding the single line `*`; never overwrite one that exists.
- Before the first write, check that git ignores the record (`git check-ignore -q .nexus/.local/runs/<id>.md`); when it does not, write no record and say so, since finish could stage it.
- Never write a run record anywhere else, and never commit one.

## What it holds

Write it in `language.docs`. Start it at the end of build step 0, append one entry after each slice passes or stops, and a last entry `build done` after step 5 that lists each file step 5 changed (documents, the SPEC Result, code files whose comments it fixed): its exact path (unquoted, never a folder) and its `git hash-object`, or `deleted` for a file it removed. When review sends the change back to build, append a `fix round` entry with the blocking findings, the fix slices and `next` before the first fix slice starts, then one entry per fix slice as above, then a new `build done`. Record what the next session needs and nothing it can read for itself: no file contents, no pasted command output, no secrets or values from a `protected` path.

```markdown
# Run: <task>

- tier: <tier> · base: <git rev-parse HEAD at the start>
- dirty at start: <the raw paths in `git status --porcelain=v1 -z -uall` before build began, or "none">
- plan: <SPEC or plan file path> · sha <git hash-object of that file>, or `inline` (the plan lived only in the conversation; copied below)
- approved: <date>, <the user's words>, or `auto (approvals.plan)` when the setting gave approval ①

## Slices
<the approved slice list, with each slice's write scope and check; an inline plan in full>

## Log
### <slice id> — passed | stopped
- checks: <command> → <exit code>, one line each
- worked: <what is proven, and by which check>
- failed: <each approach that did not work, and why, in your own words (the kind of error, not its text)>
- decided: <a choice made inside the slice, and why>
- open: <a question or blocker the next session must settle>
- next: <the next slice, or the next action>

### build done
- step 5 files: <path> <git hash-object> | <path> deleted, one per line, or "none"

### fix round
- blocking: <the review's blocking findings, in a few words each>
- slices: <each fix slice with its write scope and check>
- next: <the first fix slice>
```

## Resuming

A record is a note Nexus wrote, not an approval (`references/core-rules.md` rule 16).

1. **Which record.** List `.nexus/.local/runs/`. Use none that `git ls-files` lists (it was committed, so it is not one of ours), and none whose last entry is `build done`. One left: name it. Several: ask which, showing each one's task and date.
2. **Show and ask.** Show the record's plan, slices and log in short, and ask whether to continue. For `inline`, this is approval ① again: show the whole plan. For a file, compare its `git hash-object` with the recorded sha; when it differs, the plan or SPEC changed and approval ① is asked again.
3. **Compare the tree.** `git rev-parse HEAD` must equal `base`, and `git status --porcelain=v1 -z -uall` (raw paths, as the record keeps them) must list only the `dirty at start` paths, the files of the slices the log says passed (their write scope from `## Slices` or from a `fix round` entry), and the step 5 files of a `build done` entry that still match it (the same `git hash-object`, or still absent when recorded `deleted`) (a fix round resumes with the documents an earlier step 5 wrote). When they match, continue at `next`.
4. **When they do not match** (a commit was made, a file changed outside the log, a slice was half written), show what differs and ask: continue from the log, redo the last slice, start the build again, or delete the record (the change was already committed or dropped).
5. Never take a `failed` approach again unless the user asks; say which one the log ruled out.

## Ending

- finish: after the commit succeeds, delete `.nexus/.local/runs/<id>.md`, this file only, by its exact path, after the checks in Where.
- The user drops the change, or picks "delete the record" in Resuming: the same way.
- Leave `.nexus/.local/.gitignore`, the session state and other records alone.

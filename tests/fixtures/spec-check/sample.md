---
id: SPEC-20260101-sample
title: Sample SPEC for the spec check
status: implemented      # draft → approved → implemented → completed
approved: 2026-01-01, by user ("go ahead"); digest: 36a8b647e4f77a994c461e868f042c4be83b0524c5f08fa8c4a283eade4b55d6
completed:               # <YYYY-MM-DD>, <commit subject>
---

# Sample SPEC for the spec check

## Intent

The tool lists items and reads its settings. This sample carries one example of every form the check reads. 한국어 문장도 한 줄 넣어 둔다.

## Requirements

- REQ-1: When the user runs `tool --list`, the tool shall print one line per item.
- REQ-2 (REQ-1): IF the list is empty, THEN the tool shall print `none` and exit 0.
- REQ-3: When the tool starts, it shall read `.toolrc`. · failure: none — a missing file means the defaults apply.
- REQ-4: Where the output is a terminal, the tool shall highlight the word `shall` in its help text.
- REQ-5: While a lock file exists, the tool shall refuse to write.

## Acceptance

- AC-1 (REQ-1, REQ-2): the list prints one line per item, and an empty list prints `none`.
  verify: `node --test tests/list.test.mts`
- AC-2 (REQ-3, REQ-5): the defaults apply without a settings file, and a lock file stops a write.
  verify: `node --test tests/rc.test.mts && node --test tests/lock.test.mts`
- AC-3 (REQ-4): the help text highlights the word.
  withdrawn: the test runner has no terminal, approved by the user 2026-01-02

## Scope

- write: `src/tool.mts` (new), `tests/tool.test.mts`
- read-only: `docs/`
- forbidden: `.env`, `**/*.pem`

## Risks

- A wrong default could hide a missing file. Mitigation: the settings test.
- Rollback: revert the commit.
- Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Settings file | `.toolrc` / flags only | `.toolrc`: one place to look | delete the file |

## Non-goals

- Writing a settings file.

## Plan

1. The list command, test first (AC-1).
2. The settings and the lock (AC-2).

## Result

- AC-1: met — `node --test tests/list.test.mts` exit 0
- AC-2: met — `node --test tests/rc.test.mts && node --test tests/lock.test.mts` exit 0
- AC-3: withdrawn — the test runner has no terminal, approved by the user 2026-01-02

---
id: SPEC-YYYYMMDD-slug
title: <title>
status: draft            # draft → approved → implemented → completed
approved:                # <YYYY-MM-DD>, by user (<basis>); digest: <hex>, set on approval ①
completed:               # <YYYY-MM-DD>, <commit subject>
---

<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. This line is not part of the template: leave it out of a SPEC. -->

# <title>

## Intent

<The problem and the outcome, in a few sentences.>

## Requirements

<!-- One shall per line. Every When requirement has an IF…THEN failure path, or ends with "· failure: none — <reason>". Run `spec-check.mts` on the SPEC before showing it; on approval ① record the digest that `spec-check.mts digest <file>` prints in the `approved` line (workflows/spec.md, Approval digest). -->

- REQ-1: When <event>, the <subject> shall <behavior>.
- REQ-2 (REQ-1): IF <condition>, THEN the <subject> shall <behavior>.
- REQ-3: While <state>, the <subject> shall <behavior>.

## Acceptance

- AC-1 (REQ-1): <observable result>
  verify: `<command>`
- AC-2 (REQ-2): <observable result>
  verify: `<command>`

## Scope

- write: <paths build may change>
- read-only: <paths build may read but not change>
- forbidden: <paths nobody touches in this change>

## Risks

<!-- From references/risk-checklist.md, "Before the change". A change that deletes, moves, overwrites or migrates data or files, or changes a public interface, permissions or deployment names its rollback and every irreversible effect. -->

- <what could go wrong, and how it would be noticed>
- Rollback: <how to undo the change>
- Irreversible: <effects that cannot be undone, or "none">

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| | | | |

## Non-goals

- <what this change deliberately does not do>

## Plan

1. <thin vertical slice, with the check that proves it>

## Result

<!-- Written by build (sync). One line per AC: met, not met, or withdrawn with the reason and the user's approval. -->

- AC-1: met — `<command>` exit 0
- AC-2: withdrawn — <reason>, approved by the user <YYYY-MM-DD>

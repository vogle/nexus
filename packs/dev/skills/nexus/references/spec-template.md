<!-- Adapted from MoAI-ADK (modu-ai/moai-adk, v4, Apache-2.0). Modified for Nexus: tool-neutral, no MoAI CLI. See THIRD_PARTY_NOTICES. -->
---
id: SPEC-YYYYMMDD-slug
title: <title>
status: draft            # draft → approved → implemented → completed
approved:                # <YYYY-MM-DD>, by user
completed:               # <YYYY-MM-DD>, <commit sha>
---

# <title>

## Intent

<The problem and the outcome, in a few sentences.>

## Requirements

<!-- One shall per line. Every When requirement has an IF…THEN failure path, or ends with "· failure: none — <reason>". -->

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

## Decisions

| Decision | Options | Choice and reason |
| --- | --- | --- |
| | | |

## Non-goals

- <what this change deliberately does not do>

## Plan

1. <thin vertical slice, with the check that proves it>

## Result

<!-- Written by build (sync). One line per AC. -->

- AC-1: met — `<command>` exit 0

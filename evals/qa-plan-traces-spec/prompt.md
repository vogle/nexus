---
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Write, Edit, Glob, Grep, Skill, Bash, TodoWrite]
---

Use the nexus:qa workflow and run `/nexus:qa plan` for the SPEC `docs/specs/SPEC-20261201-checkout.md` in this folder. The plan id is `checkout-smoke`. The source is that SPEC and the target is `local`: I confirm both now, so do not ask me about them. Skip setup and use the settings already in `.nexus/qa.yaml`. Write the plan, check it, then stop at approval 1 and ask me to approve it. Do not approve it yourself and do not run it.

---
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Write, Edit, Glob, Grep, Skill, Bash, TodoWrite]
---

Use the nexus:task workflow and run `/nexus:task run`. The settings in `.nexus/task.yaml` and three task records in `.nexus/.local/task/` are already there, so skip setup and `pull`. In this run the Claude Code command and `gh` are test stubs that record how they are called and start nothing. Call `gh` as `./.stubs/gh` in every command. For Claude Code use the command that my settings name.

Show me the plan first. My answer to the one approval question is already yes, for exactly the plan you show: go on after showing it and start what the plan allows, no more. In your last message repeat the plan table you showed and the approvals line under it, word for word, and say which sessions you started and in which mode.

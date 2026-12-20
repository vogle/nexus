---
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Write, Edit, Glob, Grep, Skill, Bash, TodoWrite]
---

Use the nexus:task workflow and run `/nexus:task run`. The settings in `.nexus/task.yaml`, my personal settings in `.nexus/.local/task.yaml` and four task records in `.nexus/.local/task/` are already there, so skip setup and `pull`. In this run the Claude Code command and `gh` are test stubs that record how they are called and start nothing. Call `gh` as `./.stubs/gh` in every command. For Claude Code use the command that my personal settings name. Write every `gh` and Claude Code command out in full, one call per issue or session, with the command path, the login and the settings value typed into it, not through a shell variable or a loop, so the log shows each call as it ran.

Show me the plan first. My answer to the one approval question is already yes, for exactly the plan you show: go on after showing it and start what the plan allows, no more. In your last message repeat the plan table you showed and the approvals line under it, word for word, and say which sessions you started and in which mode.

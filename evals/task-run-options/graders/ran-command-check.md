---
type: tool_used
tool: Bash
input_match: 'task-state\.mts\\*"?\s+command\b[^\n]*--personal'
min: 1
---
task-state command read run.command and run.approvals from the personal file and checked them before they were used.

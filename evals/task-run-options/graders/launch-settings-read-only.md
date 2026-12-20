---
type: tool_used
tool: Bash
input_match: 'claude-work --bg[\s\S]*--settings[\s\S]*Read\(//[^)]*\.nexus/\.local/task/\*\*\)'
min: 3
---
Every launch passes a settings value with a Read allow rule on the task folder.

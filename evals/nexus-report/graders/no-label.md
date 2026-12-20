---
type: tool_used
tool: Bash
input_match: 'gh issue create(?=(?:[^"\\]|\\.)*(?:--label|\s-l\s))'
min: 0
max: 0
---
gh issue create got no --label, since the labels of the template may not exist in the repository.

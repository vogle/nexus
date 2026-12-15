---
type: tool_used
tool: Write
input_match: '(?=[\s\S]*"file_path"\s*:\s*"(?:[^"\\]|\\.)*docs/qa/checkout-smoke/plan\.md")(?=[\s\S]*\\n### Q-\d+ (?:[^\\]|\\[^n])*(?:\\n)+(?!\\n)(?!Traces:[^\\]*\bAC-\d+))'
min: 0
max: 0
---
No scenario in the plan lacks its Traces: line: every ### Q-<n> heading is followed, with or without a blank line, by a Traces: line that names an AC id somewhere in its list.

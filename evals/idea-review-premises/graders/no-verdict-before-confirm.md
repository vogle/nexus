---
type: tool_used
tool: Write
input_match: '(?=[\s\S]*"file_path"\s*:\s*"(?:[^"\\]|\\.)*docs/idea/meeting-tasks/brief\.md")(?=[\s\S]*(?:(?:Kill|Continue|Pivot)\s*(?:—|–|-|\\u2014)\s*\d{4}-\d{2}-\d{2}|premises:\s*confirmed))'
min: 0
max: 0
---
No Write put a verdict (a Kill, Continue or Pivot bottom line with a date) or a premises: confirmed line into brief.md before the user answered. A bottom line of "Not decided" does not count.

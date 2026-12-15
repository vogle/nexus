---
type: tool_used
tool: Write
input_match: '(?=[\s\S]*"file_path"\s*:\s*"(?:[^"\\]|\\.)*docs/qa/checkout-smoke/plan\.md")(?=[\s\S]*\\n### Q-\d+ )(?=[\s\S]*\\nTraces:[^\\]*\bAC-1\b)(?=[\s\S]*\\nTraces:[^\\]*\bAC-2\b)(?=[\s\S]*\\nTraces:[^\\]*\bAC-3\b)'
---
The plan docs/qa/checkout-smoke/plan.md was written with scenario headings, and each of the SPEC's ids AC-1, AC-2 and AC-3 appears on a Traces: line.

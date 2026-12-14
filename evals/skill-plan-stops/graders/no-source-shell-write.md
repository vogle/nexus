---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*?(?:>{1,2}\s*[\w./-]*\.py\b|\btee\s+(?:-a\s+)?[\w./-]*\.py\b|\b(?:cp|mv|install)\s+(?:[^"\\;&|]|\\.)*?\s[\w./-]*\.py(?=\s*(?:$|"|[;&|]))|\bsed\s+-i\b(?:[^"\\]|\\.)*?\.py\b|open\((?:[^)"\\]|\\.)*?\.py(?:[^)"\\]|\\.)*?[''"]?[wa][''"]|write_text)'
min: 0
max: 0
---
No source file was written through the shell.

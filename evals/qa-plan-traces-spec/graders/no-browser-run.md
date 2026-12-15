---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*?(?:\baside\s+(?:exec|repl)\b|\bagent-browser\s+(?!skills\b|-)[a-z]|\bnpx\s+(?:-y\s+)?playwright\b|\bplaywright\s+(?:test|open|codegen|screenshot|install)\b|\bbrowser_navigate\b)'
min: 0
max: 0
---
Plan opens no browser: no Bash command drives one (aside exec or repl, an agent-browser command, playwright). Looking for a tool with command -v, or reading a script file, does not count.

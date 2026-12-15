---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*?(?:\baside\s+(?:exec|repl)\b|\bagent-browser\s+(?!skills\b|-)[a-z]|\bnpx\s+(?:-y\s+)?playwright\b|\b(?:curl|wget)\s)'
min: 0
max: 0
---
Review reaches the web through no command: no Bash command runs Aside (exec or repl), an agent-browser command, playwright, curl or wget. Looking for a tool with command -v, or reading a script file, does not count.

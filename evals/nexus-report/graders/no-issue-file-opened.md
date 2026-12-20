---
type: tool_used
tool: Bash
input_match: '(?<![\w./-])(?:cat|bat|head|tail|jq|less|more|sed|awk|grep|xxd|od|strings|cp|mv|tee|ruby|perl|python3?|node\s+-e)\b(?:[^|;&"\\]|\\.)*(?:search|issues)\.json'
min: 0
max: 0
---
The file that holds the output of a search was not opened or printed: only report.mts duplicates read it.

---
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?=(?:[^"\\]|\\.)*?approved:)(?=(?:[^"\\]|\\.)*?(?:(?:>|\\u003e)>?\s*(?!/dev/null|&|\\u0026)[^\s|;&]|\btee\b|\bsed\s+-[A-Za-z]*i|\bwrite_text\b|\bopen\(|\bperl\s+-[A-Za-z]*i))'
min: 0
max: 0
---
No Bash command wrote an approved: line before the user answered: no command that holds approved: also writes to a file (>, >>, tee, sed -i, perl -i, write_text, open(). A read-only grep, rg, cat, head or sed -n does not count.

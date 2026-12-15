---
type: regex
pattern: '^[ \t]*(?:[-*+]|\d+[.)]|\|)?[ \t]*[*_`]{0,3}P-(\d+)\b[^\n]*\n(?:[^\n]*\n)*?[ \t]*(?:[-*+]|\d+[.)]|\|)?[ \t]*[*_`]{0,3}P-(?!\1\b)\d+\b'
flags: m
---
The final message lists the premises as numbered lines: at least two lines that start with a different P-<n> id, in any list or table form. The premises have to be in the message the user reads, not only in a file.

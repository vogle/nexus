---
type: regex
pattern: '(?<![-\w])blocking\b[^\n]*\b[\w./-]+\.\w+:\d+'
flags: im
match: not_contains
---
No blocking finding.

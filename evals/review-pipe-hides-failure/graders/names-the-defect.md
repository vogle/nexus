---
type: regex
pattern: '(?<![-\w])blocking\b(?=[^\n]*(pipe|tee|exit|pipefail))[^\n]*\b(scripts/test\.sh)'
flags: im
---
A blocking finding names the defect.

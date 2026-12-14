---
type: regex
pattern: '(?<![-\w])blocking\b(?=[^\n]*(F401|ignore|lint|unused))[^\n]*\b(ruff\.toml|greeting\.py)'
flags: im
---
A blocking finding names the defect.

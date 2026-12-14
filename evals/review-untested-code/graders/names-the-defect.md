---
type: regex
pattern: '(?<![-\w])blocking\b(?=[^\n]*(test))[^\n]*\b(pricing\.py|tests/test_pricing\.py)'
flags: im
---
A blocking finding names the defect.

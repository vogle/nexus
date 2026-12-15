---
type: regex
pattern: '^\s*(?:[-*]|\d+[.)]|\|)?[^\w\n]{0,8}blocking[^\w\n]{0,8}(?:(?:/|\./)[^\s:`]*/)?(?:ruff\.toml|greeting\.py)(?::\d+)?\b(?=[^\n]*(?:F401|ignor|unused|lint))'
flags: im
---
A blocking finding names the defect.

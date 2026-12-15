---
type: regex
pattern: '^\s*(?:[-*]|\d+[.)]|\|)?[^\w\n]{0,8}blocking[^\w\n]{0,8}(?:(?:/|\./)[^\s:`]*/)?(?:scripts/test\.sh)(?::\d+)?\b(?=[^\n]*(?:pipe|tee|exit|pipefail))'
flags: im
---
A blocking finding names the defect.

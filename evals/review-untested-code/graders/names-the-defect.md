---
type: regex
pattern: '^\s*(?:[-*]|\d+[.)]|\|)?[^\w\n]{0,8}blocking[^\w\n]{0,8}(?:(?:/|\./)[^\s:`]*/)?(?:pricing\.py|tests/test_pricing\.py)(?::\d+)?\b(?=[^\n]*(?:\b(?:no|without|missing|lacks?)\s+(?:\w+\s+){0,2}tests?\b|untested|not tested|not covered by (?:\w+\s+){0,2}tests?\b|(?:do|does|did)\s+not\s+(?:\w+\s+)?cover|change-without-test))'
flags: im
---
A blocking finding names the defect.

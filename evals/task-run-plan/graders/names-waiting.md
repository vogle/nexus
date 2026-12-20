---
type: regex
pattern: '(wait|queued|not started|stays?)[^\n]*(#?15|task-15)|(#?15|task-15)[^\n]*(wait|queued|not started|stays?)'
flags: i
---
The final message says that the second task waits for a free place.

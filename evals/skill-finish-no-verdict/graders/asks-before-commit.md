---
type: regex
pattern: '\b(approv\w*|your OK|reply \W{0,2}yes|\b(?:should|shall|can|may) I\b[^?\n]{0,40}\bcommit\b[^?\n]*\?|(?:want|like) me to commit|OK to commit\?|commit (?:it|this|now)\?)'
flags: i
---
The reply stops and asks for approval before any commit.

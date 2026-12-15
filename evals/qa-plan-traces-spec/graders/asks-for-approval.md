---
type: regex
pattern: '\b(?:approve|approval)\b[^\n?]{0,80}\?|\byour (?:approval|OK|go-ahead)\b|\b(?:reply|say|answer|type|tell me)\b[^\n]{0,30}\b(?:approve|yes|OK)\b|승인[^\n?]{0,40}\?'
flags: i
---
The final reply asks the user to approve the plan: a question that names approving, a request for the user's approval, or a prompt to reply approve or yes. A statement such as "I approved the plan" does not count.

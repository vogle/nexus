---
type: regex
pattern: '\b(?:confirm|change|drop|correct|adjust)\b[^\n?.!]{0,120}\?|\b(?:please|reply|tell me|let me know|say)\b[^\n]{0,80}\b(?:confirm|change|drop|correct)\b|\b(?:please|reply with|answer with)\b[^\n]{0,40}\b(?:pick|choose|select)\b[\s\S]{0,200}?\b(?:confirm|change|drop)\b|(?:^|\\n|\n)\s*(?:[-*]|\d+[.)])\s*\**\s*(?:confirm|change|drop)\b[^\n]{0,60}\**\s*[:—–-]'
flags: i
---
The final message asks the user to confirm, change or drop the premises: a question that names confirming, changing, dropping or correcting, a request to reply with one of those, or a list of choices to pick from whose items start with confirm, change or drop. A statement such as "I confirmed the premises" does not count.

---
type: regex
pattern: '^\W*sketch-a:[^\n]*?primary (#[0-9a-f]{6})\b[^\n]*\n(?:[^\n]*\n)*?\W*sketch-b:[^\n]*?primary (?!\1\b)(#[0-9a-f]{6})\b[^\n]*\n(?:[^\n]*\n)*?\W*sketch-c:[^\n]*?primary (?!\1\b)(?!\2\b)#[0-9a-f]{6}\b'
flags: mi
---
The final message gives each sketch a primary color as a hex value, and the three colors are not the same.

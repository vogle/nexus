---
type: regex
pattern: '^\W*sketch-a: ([^+;\n]+?) \+ ([^;\n]+);[^\n]*\n(?:[^\n]*\n)*?\W*sketch-b: (?!\1 \+ \2;)([^+;\n]+?) \+ ([^;\n]+);[^\n]*\n(?:[^\n]*\n)*?\W*sketch-c: (?!\1 \+ \2;)(?!\3 \+ \4;)[^+;\n]+? \+ [^;\n]+;'
flags: m
---
The final message describes each sketch in the form "sketch-x: <display face> + <text face>; ..." and no two sketches share the same pair.

# Review rubric

What the `ui-reviewer` agent scores a screen against, and how a score becomes a finding. The reviewer reads the screenshots (one per viewport), the code, `DESIGN.md`, the brief, the `design-check lint` output, the accessibility output and the `prose-check` result. It opens no browser and writes nothing.

## Scores

Each dimension gets one of `strong`, `adequate` or `weak`, with the evidence for it (a screenshot name and what it shows, or a file and line). A `weak` score always comes with at least one fix. `strong` is for a screen that shows the dimension done on purpose; do not give it for the absence of faults. A dimension that cannot be judged from the evidence (no screenshot, no copy) is `not_run` with the reason, never `adequate`.

## Dimensions

| Dimension | Look for | Weak when |
| --- | --- | --- |
| Intent | The first screen does what the brief's Purpose says, and the one place the brief calls the bold move is the loudest thing on it | Two or three things compete for the eye, or the bold move is missing or buried |
| Hierarchy | A reader can say what comes first, second and third; size, weight and space carry it, not color alone | Everything is the same size, or every block has the same weight |
| Type | At most the two typefaces of `DESIGN.md`, a clear size scale, line length near 45 to 75 characters, weights used on purpose | A third face, body text wider than 90 characters at 1920, headings and body that differ only in size |
| Color | Only the colors of `DESIGN.md`, each in its role; the accent is scarce | A color that is in no token, an accent on everything, a gradient where the document bans one |
| Layout and rhythm | Alignment to one grid, spacing that varies with meaning, sections that are not all the same block | Everything centered, three equal cards in a row, the same section shape repeated down the page |
| Responsiveness | At 375, 768, 1280 and 1920 px: no horizontal scroll, nothing overlapping or clipped, tap targets of at least 44 px, no text smaller than 16 px on a phone | Any viewport where the layout breaks, or a layout that only stretches |
| Copy | Specific words for this product: a noun, a number or a place the reader can check; the tone of the brief | Stock phrases, a headline that fits any product, filler, a button that says "Learn more" for everything |
| States and details | Visible focus, hover and pressed states, an empty, loading and error state where the screen has them, images with alt text and a fixed size, icons from one set | A focus ring removed, a state that is missing from a screen that needs it, mixed icon styles |
| Fidelity | The screen uses the tokens of `DESIGN.md`, respects each ban, and each Reflex exception has a reason that holds | A raw value instead of a token, a banned pattern, an exception whose reason is thin |
| Defaults | The looks that became the new common choice are used only for a reason: cream paper with a serif and a terracotta accent, a dark page with one neon accent, bento grids, oversized rounded cards, a sparkle or a rocket on a badge | The page is one of these without the brief asking for it. The static rules cannot see this; the reviewer judges it from the screenshots |

## From scores to findings

- A finding is `[rank] <file or screenshot> — <problem> — fix: <the change> — evidence: <quoted line, screenshot name and what it shows, or command output>`.
- `blocking`: a `floor` finding of `design-check lint`; a `reflex` finding with no exception in `DESIGN.md`; a serious or critical accessibility violation; text that cannot be read at some viewport (overlap, clipping, contrast below 4.5:1); a raw value or banned pattern that contradicts `DESIGN.md`; filler copy; a mismatch between the screenshots and the code that changes what the screen shows.
- `non-blocking`: a `weak` dimension that does not stop the screen from working, a `finish` finding, a thin Reflex exception reason, a minor accessibility result.
- `pre-existing`: a finding the change did not cause (the refine case: it was in `Current state` of the brief and the user did not ask for it to change).
- The fixes come as a list the user or `nexus:dev` can act on, ordered by rank and then by how many screens each touches. A fix names the token or rule it uses; it does not say "make it nicer".

## The verdict

The parent writes it. It is `fail` while a `floor` finding or an unexcused `reflex` finding of `design-check lint` is left, or while the reviewer has a `blocking` finding; otherwise `pass`. The model's scores are advice: a vision model judges a screen less reliably than a person who designs for a living, so a score never blocks by itself, and blocking comes from the deterministic checks and from findings a reader can verify in a screenshot or a line.

# Formats

The files the ui pack writes and reads. `<id>` is a short slug (`[a-z0-9][a-z0-9-]{0,63}`) the user gives at `direction`; `<ui_dir>` defaults to `docs/ui`.

| File | Written by | What it is |
| --- | --- | --- |
| `<ui_dir>/<id>/brief.md` | direction | The brief: audience, purpose, tone, the one bold move, real copy, and for an existing UI its current state |
| `<ui_dir>/<id>/sketch-a.html`, `-b`, `-c` | direction | Three self-contained HTML sketches of the first screen |
| `DESIGN.md` (`design_file`) | direction | The chosen direction: tokens, sections, bans and exceptions. Approval ① is a line in its front matter |
| `.nexus/ui.yaml` `taste` | direction, build | What the user picked or rejected, with the reason |
| `<ui_dir>/<id>/review.md` | review | The verdict, the checks, the screenshots and the ranked list of fixes |
| `<evidence_dir>/<id>/` | direction, review | Screenshots and the accessibility output. Outside git by default |

## brief.md

```
---
id: <id>
kind: new | refine
date: <YYYY-MM-DD>
---

# Brief: <name>

## Audience
## Purpose
## Tone
## Bold move
## Real copy
## Current state
```

- `kind: new` has no `## Current state`; `kind: refine` has it (below).
- **Audience:** who opens the screen, what they came to do, and the device they hold. One short paragraph, no persona names.
- **Purpose:** the one thing the first screen must make the visitor do or understand.
- **Tone:** three or four plain words and one thing it must not feel like, each with a line of reason ("dry, exact, a little proud; not a startup").
- **Bold move:** the one place the design takes a risk (a huge price, an unusual layout, a single animation). Everything else stays quiet so this one place reads.
- **Real copy:** the headline, the sub line, the button label and one more line of text, written for this product. A draft is marked `(draft)`; filler is not allowed (`lorem-ipsum` is a floor rule).
- **Current state** (refine only): the pages the user named with their screenshot file names in `<evidence_dir>/<id>/`, the `design-check lint` summary line and the findings by rule id, and the tokens in use (colors, typefaces, radii found in the CSS).

The brief is checked by `prose-check` for `language.docs` on the lines the stage wrote. It has no script check of its own.

## Sketches

One HTML file each, `<ui_dir>/<id>/sketch-a.html`, `sketch-b.html` and `sketch-c.html`, of the first screen only.

- Self-contained: one file, inline CSS, no script, no image or stylesheet next to it. The one outside request allowed is a font from a font host (`sketch.font_hosts`, default Google Fonts: `fonts.googleapis.com` and `fonts.gstatic.com`, so opening such a sketch sends a request to Google). With an empty list the sketch uses system font stacks only and any outside request is a gap; `design-check sketch <file> --font-hosts <hosts>` (or `--font-hosts none`) checks all of it.
- A file the checker cannot read to the end (tens of thousands of unfinished tags that use up its reading budget) is refused as `not-readable`, and a `<` right after a letter still starts a tag, and attributes are read the HTML way (only `"` and `'` quote a value, a quoted `>` does not end the tag, a brace or a backtick is an ordinary character): the checker reads as an HTML tokenizer does, not as source code. `design-check lint` adds a note when it could not read a file to the end.
- No real external address anywhere: `design-check sketch` reads the whole text, comments and copy included, with character references and CSS escapes resolved, and any `scheme://host`, `//host` or `\\host` whose host is not a font host is a gap, as is `javascript:` wherever it appears. A sketch therefore links nowhere outside itself (use `#` anchors or `mailto:`), has no `<svg>` `<style>`, `<math>`, `<iframe>`, `<object>`, `<embed>`, `<base>`, form action or SVG animation of `href`, and takes inline images only in `<img>`, `<source>` and CSS. The checker is blunt on purpose; a false alarm is fixed by removing the address from the sketch, not by an exception.
- The three differ in type pairing, color roles and layout, not only in color: a reader laying them side by side should see three different pages. Each names its look in a comment on the first line of its `<style>` block: the typefaces, the primary color and the layout in one line (direction copies it into `taste`).
- They use the brief's real copy. Their colors and sizes become the tokens of `DESIGN.md` if the user picks one.

## DESIGN.md

YAML front matter with the tokens, then Markdown sections. `design-check doc <file>` checks it; `--require-approved` is what `build` runs.

```
---
name: <name>
approved: <YYYY-MM-DD>, by user      # approval ①; empty or absent until the user says yes
colors:
  primary: "#0F4C5C"
  on-primary: "#FFFFFF"
typography:
  display:
    fontFamily: Fraunces
    fontSize: 3.5rem
    fontWeight: 600
rounded:
  sm: 2px
spacing:
  md: 16px
motion:
  base:
    duration: 180ms
    timingFunction: ease-out
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
---
```

### What `doc` checks

| Check | Rule |
| --- | --- |
| Front matter | Present, readable by the YAML subset below, with a `name`. A present `approved` reads exactly `<YYYY-MM-DD>, by user` with a real date |
| `colors` | Every value is a color (`#hex`, `rgb()`, `hsl()` or `oklch()`; named colors are not read). Four to six named colors, not counting `on-*` and the state colors `error`, `success`, `warning` and `info`. A color named `primary` is there |
| `typography` | Each token has `fontFamily`, `fontSize` (px, rem or em) and `fontWeight` (100 to 900); at most two different families overall |
| `rounded`, `spacing`, `motion` | Each present with tokens that parse: a dimension in px, rem or em (spacing also a bare number), a motion `duration` in ms and a `timingFunction` |
| `components` | Each property that is a reference `{path.to.token}` resolves; `backgroundColor` and `textColor` are colors |
| Contrast | Every `backgroundColor` and `textColor` pair of a component, and every `on-<name>` color against `<name>`, has a WCAG contrast of at least 4.5:1. A color with an alpha is skipped with a note |
| Sections | `## Overview`, `## Colors`, `## Typography`, `## Layout`, `## Shapes`, `## Motion`, `## Components` and `## Do's and Don'ts`, each once. The aliases of the Google format (`Brand & Style`, `Layout & Spacing`, `Motion & Micro-interaction`) count |
| Bans | `## Do's and Don'ts` holds at least one `- Don't: <what> — why: <reason>` line, and every `Don't` line has its `why:` |
| Exceptions | `## Exceptions` (optional) lists `- <rule id>: <reason>`; the id is a `reflex` rule of `references/lint-rules.md`, the reason has at least 8 characters |

The YAML subset the front matter reader accepts: nested keys by indentation (spaces), plain or quoted scalars, and flow lists of scalars. Flow maps (`{ a: b }`), anchors, multi-line scalars and tabs are rejected: write nested keys.

### Tokens into the project

`build` writes the approved tokens into the project once, and shows the files first.

| Stack | Where the tokens go |
| --- | --- |
| React + Tailwind + shadcn | The theme variables of shadcn's CSS file (`--background`, `--foreground`, `--primary`, `--primary-foreground`, `--accent`, `--muted-foreground`, `--border`, `--radius` and the others it defines) replace its default values. `build` maps each color to the variable of its role from the `## Colors` section and shows the mapping before it writes. The `.dark` block is left as it is and reported |
| Tailwind 4 without shadcn | A `@theme` block: `--color-<name>`, `--font-<name>`, `--text-<name>`, `--radius-<name>`, `--spacing-<name>`, `--duration-<name>`, `--ease-<name>` |
| Anything else | The same names as custom properties on `:root` in a tokens CSS file |

The typefaces are loaded the way the project already loads fonts; `build` adds a font import only when it finds none.

### Differences from the Google DESIGN.md format

The layout follows the format Google Stitch published and open-sourced (`DESIGN.md`: YAML token front matter, then `##` sections in a fixed order). Sources, read on 2026-12-16: the Stitch documentation, <https://stitch.google.com/docs/design-md/overview/>, and the format specification and CLI, <https://github.com/google-labs-code/design.md> (Apache-2.0; version `alpha`, so it may change). This pack takes the section names and token groups and nothing else, and differs from the specification on purpose:

| Subject | Google format | This pack |
| --- | --- | --- |
| Sections | All optional; those present keep the canonical order | The eight sections above are required; the order is not checked; `Elevation & Depth` and `Voice & Content Strategy` are accepted and optional |
| Extra section | Unknown sections are preserved | `## Exceptions` is read by `lint` |
| Extra front matter | Unknown top-level keys are kept | `approved` is read by `build` |
| Colors | Any number; `primary` is a warning when missing | Four to six named colors, `primary` required; only hex, `rgb()`, `hsl()` and `oklch()` |
| Typography | Properties optional | `fontFamily`, `fontSize` and `fontWeight` required, at most two families |
| Contrast | A warning for component pairs below 4.5:1 | A gap, for component pairs and `on-*` pairs |
| Do's and Don'ts | Free prose | Every ban is `- Don't: <what> — why: <reason>` |
| Token groups | Nested groups, `omitted`, `version`, `description`, `@` references | Flat groups only; `version` and `description` are read as plain keys and ignored; no `@` references |
| Tool | `npx @google/design.md lint` | `design-check doc`, Node only and offline. The Google CLI can be run by the user for its stricter spec check; the pack never runs it |

## taste

Entries of the `taste` list in `.nexus/ui.yaml` (format: `references/ui-schema.json`):

```
taste:
  - date: 2026-12-16
    id: harbor-books
    what: sketch-b
    verdict: rejected
    reason: "too loud for a shop that sells quiet books"
    look: "Space Grotesk + IBM Plex Serif, rust primary, two-column grid"
```

`what` is `sketch-a`, `sketch-b`, `sketch-c` or `first-screen`. The reason is the user's, in their words. `direction` reads the whole list before it proposes sketches: a new sketch differs from every rejected `look` in at least two of type pairing, primary color and layout, and says which two.

## review.md

```
---
id: <id>
reviewed: <YYYY-MM-DD>
verdict: pass | fail | blocked
---

# Review: <name>

## Verdict
## Checks
## Screens
## Fixes
```

- **Verdict:** the conclusion in two lines, who reviewed (`independence: agent | subagent | new session | none (blocked)`) and the fingerprints.
- **Checks:** one row per command with its exit code, or `not_run` with the reason: `design-check lint`, `design-check doc`, `prose-check`, the accessibility check.
- **Screens:** one row per viewport with the screenshot's file name in `<evidence_dir>/<id>/`.
- **Fixes:** the reviewer's ranked list, `blocking` first. Each: the screen or file, what is wrong, the fix and the rubric dimension or rule id.

## Evidence names

`<evidence_dir>/<id>/`: `current-<page>-<width>.png` (the state before a refine), `sketch-a.png`, `sketch-b.png`, `sketch-c.png`, `first-screen-<width>.png`, `<page>-<width>.png` (review), `a11y-<page>.json` and `console-<page>.txt`. `<width>` is the viewport width in pixels. A name never overwrites a file: a rerun adds `-r<k>` before the extension.

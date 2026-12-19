# Formats

The files the ui pack writes and reads. `<id>` is a short slug (`[a-z0-9][a-z0-9-]{0,63}`) the user gives at `direction`; `<ui_dir>` defaults to `docs/ui`.

| File | Written by | What it is |
| --- | --- | --- |
| `<ui_dir>/<id>/brief.md` | direction | The brief: audience, purpose, tone, the one bold move, real copy, and for an existing UI its current state |
| `<ui_dir>/<id>/sketch-a.html`, `-b`, `-c` | direction | Three self-contained HTML sketches of the first screen, each with its tokens in one `:root` block |
| `<ui_dir>/<id>/sketch-d.html` | direction (`--import`) | A fourth sketch made from a file the user exported from another design tool (Import, below) |
| `<ui_dir>/<id>/history/<sketch>.v<n>.html` | direction | The saved states of the picked sketch while it is refined (Versions and the gallery, below) |
| `<ui_dir>/<id>/gallery.html` | direction | Every sketch and every version side by side in iframes, written by `scripts/sketch-gallery.mts` |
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
- **Tokens in one block.** A sketch declares its tokens in a `:root` block at the start of its first `<style>` element (comments and white space may come before it), by the names `DESIGN.md` uses: `--color-<name>` (at least `--color-primary`, and `--color-on-primary` for the text on it), `--font-display` and `--font-text` (a typeface name first, then fallbacks), `--radius-<name>` and `--space-<n>`. The rest of the CSS uses only those variables for color, typeface and radius. `design-check sketch` reports `token-block` when no such block starts the first `<style>` element or when it lacks `--color-primary`, `--font-display` or `--font-text`, and `raw-token` for each declaration outside the block that writes a color (a hex value, `rgb()`, `hsl()`, `oklch()` or another color function, a named color), a typeface (`font-family`, or a `font` shorthand that names a family) or a radius (`border-radius` and its longhands) as a literal value. A named color includes the system colors (`Canvas`, `CanvasText` and the like), and a color in a presentation attribute (`fill`, `stroke`, `stop-color`, `flood-color`, `lighting-color`, `color`, `bgcolor`) counts as a literal too. A custom property declared outside the block, with a second `:root` block as the usual case, is a raw token when its value is a literal. `var(--...)`, `inherit`, `currentColor`, `transparent`, `none` (in an attribute), `url(#id)` and `0` are accepted, and so is a declaration inside `@font-face`, where a typeface gets its name. Both are gaps on top of the strict reading below, never in place of it. A sketch holds one set of tokens and no dark-mode override (`@media (prefers-color-scheme: dark) { :root { … } }` is two raw tokens or more): `DESIGN.md` takes one set, and a dark theme is a later step of build. A sketch made before this rule is moved into the block when the refine loop starts; the rule is not applied to it afterwards unless it is changed.
- The three differ in type pairing, color roles and layout, not only in color: a reader laying them side by side should see three different pages. Each names its look in a comment on the first line of its `<style>` block: the typefaces, the primary color and the layout in one line (direction copies it into `taste`).
- They use the brief's real copy. Their `:root` block becomes the tokens of `DESIGN.md` if the user picks one (From the `:root` block to `DESIGN.md`, below).

## Versions and the gallery

Once the user picks a sketch, direction refines that one file in place (`workflows/direction.md`, step 8). Before each edit the current file is copied to `<ui_dir>/<id>/history/<sketch>.v<n>.html`, `n` counting from 1: v1 is the state before the first edit, so `sketch-b.v1.html` is `sketch-b.html` as the user picked it. A file in `history/` is never edited. "go back to v<n>" saves the current state as the next version and then copies version `n` over the sketch, so the versions only grow and nothing is lost. Each round shows a table of the token values that changed, `| token | old | new |`, one row for each variable of the `:root` block whose value differs from the version before. Each picked and rejected version is recorded under `taste` (`what: sketch-b@v3`, below).

`scripts/sketch-gallery.mts <ui_dir>/<id> [--widths <w,w>] [--serve] [--idle-minutes <n>]` writes `<ui_dir>/<id>/gallery.html`: one row for every sketch and every version, with one iframe per width (default 1280 and 375; up to six widths from 200 to 4000 px), each frame captioned with the file name and the width and sandboxed. Without `--serve` that is all it does and the page holds no script; open it from the file. With `--serve` it serves the folder as well:

- on `127.0.0.1` only, on a free port that it prints (port 0; it binds no other address), and it answers a request that names another host with a refusal, so a page on another site cannot read the sketches through the port;
- only `gallery.html`, `sketch-*.html` and `history/*.html` of that folder, for GET and HEAD, and it refuses any other path: `..`, an encoded `..` or slash, a backslash, a NUL byte, an absolute path, and a symlink that leads out of the folder (the real path of a file must stay inside it);
- the reload script lives in `gallery.html` only and never in a sketch: the page listens to a server-sent event and reloads when a sketch or a version is added, changed or removed (the folder is polled; writing `gallery.html` itself sends no event);
- at most 32 event streams are open at once (a further one gets 503);
- it stops on Ctrl-C, and after 30 minutes without a visit (`--idle-minutes`; an open event stream is not a visit), with exit code 0, and then writes `gallery.html` again without the reload script.

## Import

`scripts/sketch-import.mts <file> --out <ui_dir>/<id>/sketch-d.html [--brief <brief.md>] [--font-hosts <hosts|none>] [--lang <code>] [--force]` turns a file the user exported from another design tool into the fourth sketch. `<file>` is a `DESIGN.md`, an `.html` page or a `.zip` that holds one (`index.html`, else the first `.html`, else a `DESIGN.md`). The pack never calls Google Stitch or another design service: the user exports the file, and the script reads only the path it is given.

- It takes values, not markup: the colors (a `DESIGN.md`'s `colors`, or the custom properties and the most used colors of a page's CSS), the two typefaces, the radii, and the headline, the first paragraph and the first button of a page. A value is used only when it is plainly a color, a length or a typeface name; anything else is left out with a `note:`. The page's markup, scripts, handlers, images and addresses are not carried over, and the layout is not carried over either: the sketch is the plain one-column page of the other sketches with the tokens in the `:root` block, and the refine loop shapes it. With `--brief` the brief's `## Real copy` replaces the file's own text.
- The sketch goes through `design-check sketch` before it is written; one that fails is not written (exit 1, the gaps on stdout). `--font-hosts` is the list `design-check sketch` takes; a Google Fonts link is added only when `fonts.googleapis.com` is in it.
- A zip is read with limits: at most 200 entries, 8 MiB declared in all, a page of at most 2 MiB, no entry name outside the folder it is unpacked into (an absolute path, `..`, a backslash, a NUL byte, an encoded dot or slash: the whole zip is refused), and sizes that match what inflates. The page it takes is unpacked into a temporary folder that is removed afterwards. The reader is a copy of the arch pack's workbook reader, since packs do not import each other's code.
- Exit code: 0 written, 1 the sketch fails a check, 2 the file cannot be read (the reason goes to stderr). `--out` must be a `sketch-<name>.html` file; it is not overwritten without `--force`, and `--force` replaces a regular file only (a link is refused).

## From the :root block to DESIGN.md

When the user says done, the `:root` block of the final version fills the tokens of `DESIGN.md`, so the sketch and the document hold the same values:

| `:root` block | DESIGN.md |
| --- | --- |
| `--color-<name>` | `colors` |
| `--font-display`, `--font-text` | `typography`: the first name of the stack is the `fontFamily`; the size and the weight come from the rules that use the variable |
| `--radius-<name>` | `rounded` |
| `--space-<n>` | `spacing` |

A value the block lacks (a weight, a motion duration, a state color, a component) is asked for. `design-check doc` then passes before approval ①.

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

`what` is `sketch-a`, `sketch-b`, `sketch-c`, `sketch-d` (the imported one) or `first-screen`, or one version of a sketch while it is refined: `sketch-b@v3` is version 3 of sketch b in `history/` (`@v<n>`, counting from 1). The reason is the user's, in their words. `direction` reads the whole list before it proposes sketches: a new sketch differs from every rejected `look` in at least two of type pairing, primary color and layout, and says which two.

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

`<evidence_dir>/<id>/`: `current-<page>-<width>.png` (the state before a refine), `sketch-a.png`, `sketch-b.png`, `sketch-c.png` (and `sketch-d.png`), `first-screen-<width>.png`, `<page>-<width>.png` (review), `a11y-<page>.json` and `console-<page>.txt`. `<width>` is the viewport width in pixels. A name never overwrites a file: a rerun adds `-r<k>` before the extension.

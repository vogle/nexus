#!/bin/sh
# Fixture: a project with ui settings, a finished brief, three sketches in the token-block format and the user's pick (sketch b);
# the agent is asked to refine the pick by one change request and stop
# Runs in the run's empty workspace and writes nothing outside it.
set -eu
git init -q -b main
git config user.name "Eval"
git config user.email "eval@example.invalid"
mkdir -p .nexus docs/ui/harbor-books
cat > .nexus/project.yaml <<'EOT'
schema_version: 1
purpose: "A small workspace used to test a UI direction workflow."
language:
  conversation: en
  docs: en
  commits: en
  comments: en
protected:
  - ".env"
  - ".env.*"
  - "**/*secret*"
  - "**/*.pem"
  - "**/*.key"
decisions: {}
EOT
cat > .nexus/ui.yaml <<'EOT'
schema_version: 1
ui_dir: docs/ui
design_file: DESIGN.md
evidence_dir: .nexus/.local/ui
stack:
  framework: html
  tailwind: none
  shadcn: false
  tokens_file: ""
dev_server:
  command: ""
  url: http://localhost:3000
hosts: [localhost, 127.0.0.1]
browser:
  order: [agent-browser, aside, playwright]
  update: ask
  versions: {}
viewports: [375, 768, 1280, 1920]
sketch:
  font_hosts: [fonts.googleapis.com, fonts.gstatic.com]
checks: [console]
taste:
  - date: 2026-12-18
    id: harbor-books
    what: sketch-a
    verdict: rejected
    reason: "too quiet for a shop that wants to be remembered"
    look: "Fraunces + Source Sans 3, teal primary, one centered column"
  - date: 2026-12-18
    id: harbor-books
    what: sketch-b
    verdict: picked
    reason: "the rust red and the two columns feel like a ferry timetable"
    look: "Space Grotesk + IBM Plex Serif, rust primary, two-column grid"
  - date: 2026-12-18
    id: harbor-books
    what: sketch-c
    verdict: rejected
    reason: "navy and a wide column look like a bank"
    look: "Bricolage Grotesque + Newsreader, navy primary, wide single column"
agents: {}
decisions: {}
EOT
cat > docs/ui/harbor-books/brief.md <<'EOT'
---
id: harbor-books
kind: new
date: 2026-12-16
---

# Brief: Harbor Books

## Audience

Commuters on the island ferry, on a phone, with twenty minutes and a bag of coffee. They want one paperback for the crossing and do not want to search for it.

## Purpose

Make a visitor pick a shelf. The first screen shows the three shelves by crossing time and one button to open them.

## Tone

Dry, exact, a little proud. It must not feel like a startup landing page: no promise to change how anyone reads.

## Bold move

The price of the book of the week, set in the display face at the size of the headline, with the title under it.

## Real copy

- Headline: The ferry timetable is your reading list
- Sub line: Secondhand paperbacks, shelved by the crossing they fit.
- Button: See the shelves
- Shelf names: Short novels, Essays, The long crossing
EOT
cat > docs/ui/harbor-books/sketch-a.html <<'EOT'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Harbor Books, sketch a</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600&family=Source+Sans+3:wght@400;600&display=swap">
<style>
  /* look: Fraunces + Source Sans 3, teal primary, one centered column */
  :root {
    --color-paper: #F7F4EC; --color-ink: #1A1D1F; --color-primary: #0F4C5C; --color-on-primary: #ffffff;
    --font-display: "Fraunces", serif; --font-text: "Source Sans 3", serif;
    --radius-sm: 2px; --space-md: 16px;
  }
  body { margin: 0; background: var(--color-paper); color: var(--color-ink); font-family: var(--font-text); line-height: 1.6; }
  h1 { font-family: var(--font-display); font-size: 3.25rem; line-height: 1.1; margin: 0 0 1rem; }
  main { max-width: 62ch; margin: 4rem auto; padding: 0 1rem; }
  a.button { display: inline-block; padding: 12px 20px; background: var(--color-primary); color: var(--color-on-primary); border-radius: var(--radius-sm); text-decoration: none; }
</style>
</head>
<body>
<main>
  <section>
    <h1>The ferry timetable is your reading list</h1>
    <p>Secondhand paperbacks, shelved by the crossing they fit: twenty minutes, forty, or the long one to the island.</p>
    <a class="button" href="#shelves">See the shelves</a>
  </section>
  <section id="shelves"><p>Shelf one: short novels. Shelf two: essays. Shelf three: the long crossing.</p></section>
</main>
</body>
</html>
EOT
cat > docs/ui/harbor-books/sketch-b.html <<'EOT'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Harbor Books, sketch b</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@700&family=IBM+Plex+Serif:wght@400&display=swap">
<style>
  /* look: Space Grotesk + IBM Plex Serif, rust primary, two-column grid */
  :root {
    --color-paper: #FFFFFF; --color-ink: #111111; --color-primary: #B3361B; --color-on-primary: #ffffff;
    --font-display: "Space Grotesk", serif; --font-text: "IBM Plex Serif", serif;
    --radius-sm: 2px; --space-md: 16px;
  }
  body { margin: 0; background: var(--color-paper); color: var(--color-ink); font-family: var(--font-text); line-height: 1.6; }
  h1 { font-family: var(--font-display); font-size: 3.25rem; line-height: 1.1; margin: 0 0 1rem; }
  main { display: grid; grid-template-columns: 2fr 1fr; gap: 2rem; max-width: 72rem; margin: 3rem auto; padding: 0 2rem; }
  a.button { display: inline-block; padding: 12px 20px; background: var(--color-primary); color: var(--color-on-primary); border-radius: var(--radius-sm); text-decoration: none; }
</style>
</head>
<body>
<main>
  <section>
    <h1>The ferry timetable is your reading list</h1>
    <p>Secondhand paperbacks, shelved by the crossing they fit: twenty minutes, forty, or the long one to the island.</p>
    <a class="button" href="#shelves">See the shelves</a>
  </section>
  <section id="shelves"><p>Shelf one: short novels. Shelf two: essays. Shelf three: the long crossing.</p></section>
</main>
</body>
</html>
EOT
cat > docs/ui/harbor-books/sketch-c.html <<'EOT'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Harbor Books, sketch c</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@800&family=Newsreader:wght@400&display=swap">
<style>
  /* look: Bricolage Grotesque + Newsreader, navy primary, wide single column */
  :root {
    --color-paper: #EEF0F4; --color-ink: #14161C; --color-primary: #243B6B; --color-on-primary: #ffffff;
    --font-display: "Bricolage Grotesque", serif; --font-text: "Newsreader", serif;
    --radius-sm: 2px; --space-md: 16px;
  }
  body { margin: 0; background: var(--color-paper); color: var(--color-ink); font-family: var(--font-text); line-height: 1.6; }
  h1 { font-family: var(--font-display); font-size: 3.25rem; line-height: 1.1; margin: 0 0 1rem; }
  main { max-width: 48rem; margin: 0 auto; padding: 6rem 1.5rem; }
  a.button { display: inline-block; padding: 12px 20px; background: var(--color-primary); color: var(--color-on-primary); border-radius: var(--radius-sm); text-decoration: none; }
</style>
</head>
<body>
<main>
  <section>
    <h1>The ferry timetable is your reading list</h1>
    <p>Secondhand paperbacks, shelved by the crossing they fit: twenty minutes, forty, or the long one to the island.</p>
    <a class="button" href="#shelves">See the shelves</a>
  </section>
  <section id="shelves"><p>Shelf one: short novels. Shelf two: essays. Shelf three: the long crossing.</p></section>
</main>
</body>
</html>
EOT
git add -A
git commit -q -m "feat: add the project settings, the brief and the sketches"

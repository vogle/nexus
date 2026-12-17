#!/bin/sh
# Fixture: a project with ui settings and a finished brief; the agent is asked to run direction and stop at the choice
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
taste: []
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
git add -A
git commit -q -m "feat: add the project settings and the brief"

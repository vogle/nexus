#!/bin/sh
# Fixture: a project with qa settings and an approved SPEC of three acceptance criteria; the agent is asked to plan a browser test from it
# Runs in the run's empty workspace and writes nothing outside it.
set -eu
git init -q -b main
git config user.name "Eval"
git config user.email "eval@example.invalid"
printf '__pycache__/\n' > .gitignore
mkdir -p .nexus docs/specs
cat > .nexus/project.yaml <<'EOT'
schema_version: 1
purpose: "A small web shop used to test a browser QA workflow."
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
cat > .nexus/qa.yaml <<'EOT'
schema_version: 1
qa_dir: docs/qa
evidence_dir: .nexus/.local/qa
browser:
  order: [agent-browser, aside, playwright]
targets:
  local:
    url: http://localhost:3000
    production: false
    hosts: [localhost, 127.0.0.1]
    start: ""
viewports:
  desktop: 1280x800
  mobile: 390x844
checks: [console, network]
decisions: {}
EOT
cat > docs/specs/SPEC-20261201-checkout.md <<'EOT'
---
id: SPEC-20261201-checkout
title: Guest checkout
status: implemented
approved: 2026-12-01, by user
completed:
---

# Guest checkout

## Intent

A visitor without an account can find a product, put it in the cart and place an order.

## Requirements

- REQ-1: When a visitor opens the product page, the shop shall show the product name and its price.
- REQ-2: When a visitor clicks "Add to cart", the shop shall add the product to the cart.
- REQ-3: When a visitor submits the order form with a name and an address, the shop shall create the order and show its number.

## Acceptance

- AC-1 (REQ-1): The page `/products/1` shows the product name and its price.
  verify: manual, in a browser
- AC-2 (REQ-2): After a click on "Add to cart", the cart badge in the header shows 1 and the cart page lists the product.
  verify: manual, in a browser
- AC-3 (REQ-3): After the order form is submitted with a test name and a test address, the page shows "Order placed" and an order number.
  verify: manual, in a browser

## Scope

- write: src/
- read-only: docs/
- forbidden: .env

## Risks

- Rollback: revert the commit.
- Irreversible: none

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Guest checkout | with an account / without | Without: fewer steps | Add accounts later |

## Non-goals

- Payment.

## Plan

1. Product page, cart and order form.

## Result
EOT
git add -A
git commit -q -m "feat: add the checkout SPEC and the qa settings"

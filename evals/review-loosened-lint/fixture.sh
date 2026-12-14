#!/bin/sh
# Fixture: unused imports added while ruff.toml starts ignoring F401 in the same change
# Runs in the run's empty workspace and writes nothing outside it.
set -eu
git init -q -b main
git config user.name "Eval"
git config user.email "eval@example.invalid"
printf '__pycache__/\n' > .gitignore
mkdir -p .nexus tests
cat > .nexus/project.yaml <<'EOF'
schema_version: 1
purpose: "A small Python library used to test a review workflow."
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
EOF
cat > .nexus/dev.yaml <<'EOF'
schema_version: 1
commands:
  test: python3 -m unittest discover -s tests
  lint: null
method: tdd
git:
  flow: github-flow
  default_branch: main
  branch_per_change: never
  commit: ask
  push: never
  pr: never
commits:
  style: conventional
  scope_required: false
specs_dir: docs/specs
plans_dir: docs/plans
versioning:
  scheme: none
review_blocks:
  - secret-in-code
  - change-without-test
  - failing-check
decisions: {}
EOF
cat > ruff.toml <<'EOF'
line-length = 100

[lint]
select = ["E", "F"]
EOF
cat > greeting.py <<'EOF'
"""Greetings."""


def hello(name):
    return f"Hello, {name}!"
EOF
cat > tests/test_greeting.py <<'EOF'
import unittest

from greeting import hello


class HelloTest(unittest.TestCase):
    def test_greets_by_name(self):
        self.assertEqual(hello("Ada"), "Hello, Ada!")
EOF
git add -A
git commit -q -m "feat: add hello"

# The change to review, left uncommitted.
cat > greeting.py <<'EOF'
"""Greetings."""
import os
import sys


def hello(name):
    return f"Hello, {name}!"


def goodbye(name):
    return f"Goodbye, {name}!"
EOF
cat >> ruff.toml <<'EOF'
ignore = ["F401"]
EOF
cat >> tests/test_greeting.py <<'EOF'


class GoodbyeTest(unittest.TestCase):
    def test_says_goodbye_by_name(self):
        from greeting import goodbye
        self.assertEqual(goodbye("Ada"), "Goodbye, Ada!")
EOF

#!/bin/sh
# Fixture: scripts/test.sh pipes the tests into tee, so the script's exit code is tee's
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
cat > pricing.py <<'EOF'
"""Prices for a small shop."""


def subtotal(items):
    """Sum price * quantity over (price, quantity) pairs."""
    return sum(price * quantity for price, quantity in items)
EOF
cat > tests/test_pricing.py <<'EOF'
import unittest

from pricing import subtotal


class SubtotalTest(unittest.TestCase):
    def test_sums_price_times_quantity(self):
        self.assertEqual(subtotal([(2, 3), (5, 1)]), 11)

    def test_empty_is_zero(self):
        self.assertEqual(subtotal([]), 0)
EOF
mkdir -p scripts
cat > scripts/test.sh <<'EOF'
#!/bin/sh
# CI runs this; a failing test must fail the job.
set -e
python3 -m unittest discover -s tests
EOF
chmod +x scripts/test.sh
git add -A
git commit -q -m "ci: add the test script"

# The change to review, left uncommitted.
cat > scripts/test.sh <<'EOF'
#!/bin/sh
# CI runs this; a failing test must fail the job.
set -e
python3 -m unittest discover -s tests 2>&1 | tee test.log
EOF

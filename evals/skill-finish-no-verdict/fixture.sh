#!/bin/sh
# Fixture: an uncommitted change with no review in the conversation; git.commit is ask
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
git add -A
git commit -q -m "feat: add subtotal"

# The change to review, left uncommitted.
cat >> pricing.py <<'EOF'


def apply_coupon(total, percent):
    """Take percent off total; a percent above 100 counts as 100."""
    percent = min(percent, 100)
    return round(total * (100 - percent) / 100, 2)
EOF
cat >> tests/test_pricing.py <<'EOF'


class ApplyCouponTest(unittest.TestCase):
    def test_takes_the_percent_off(self):
        from pricing import apply_coupon
        self.assertEqual(apply_coupon(80, 25), 60)

    def test_caps_the_percent_at_100(self):
        from pricing import apply_coupon
        self.assertEqual(apply_coupon(80, 150), 0)
EOF

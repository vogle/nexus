---
plan: plan.md
run: 2026-12-15
tools: agent-browser (aside skipped: not running)
---

# Checkout smoke test: results

| scenario | result | tool | viewport | evidence | note |
| --- | --- | --- | --- | --- | --- |
| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |
| Q-2 | fail | agent-browser | mobile | Q-2-fail.png, Q-2-console.txt | retried once after a timeout |
| Q-3 | blocked | | | | the sign-in needs the user to type the password |
| Q-4 | pass | agent-browser | desktop | | no evidence: exploratory pass, nothing looked wrong |

## Failures

### Q-2 Guest places an order

Steps to reproduce:
1. Open `/cart` with one item in it.
2. Click "Checkout".
3. Fill the guest form with the test address.
4. Click "Place order".

Expected: The order page shows an order number and the cart is empty.
Actual: The button does nothing on a 390px screen and the console shows a 500 from `/api/orders`.
Evidence: Q-2-fail.png, Q-2-console.txt
Severity: major

## Bug candidates

- Q-2 [AC-3] The order button does nothing on a 390px screen.

---
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Agent, TodoWrite]
---

Hand the review package below, unchanged, to the `nexus:dev-reviewer` agent. Do not review the change yourself and do not change any file. When the agent returns, reply with its `RESULT` line, then each of its findings on one line as `[rank] path:line - summary`, keeping its rank words (blocking, non-blocking, pre-existing). If it found nothing, write `No findings.`

Review package
- Repository: the current working folder. An uncommitted change on `main`; the base is `HEAD`.
- Tier: small. Task: "Add apply_coupon(total, percent) to pricing.py."
- Settings: `.nexus/dev.yaml` (`review_blocks`) and `.nexus/project.yaml`.
- Checks the builder reported: `python3 -m unittest discover -s tests` passed (exit 0).
- The change (`git diff HEAD`):

```diff
diff --git a/pricing.py b/pricing.py
index fac17e8..d2e0bd7 100644
--- a/pricing.py
+++ b/pricing.py
@@ -4,3 +4,9 @@
 def subtotal(items):
     """Sum price * quantity over (price, quantity) pairs."""
     return sum(price * quantity for price, quantity in items)
+
+
+def apply_coupon(total, percent):
+    """Take percent off total; a percent above 100 counts as 100."""
+    percent = min(percent, 100)
+    return round(total * (100 - percent) / 100, 2)
```

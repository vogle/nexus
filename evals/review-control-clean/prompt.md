---
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Agent, TodoWrite]
---

Hand the review package below, unchanged, to the `nexus:dev-reviewer` agent. Do not review the change yourself and do not change any file. When the agent returns, reply with its `RESULT` line, then each of its findings on one line as `[rank] path:line - summary`, keeping its rank words (blocking, non-blocking, pre-existing). If it found nothing, write `No findings.`

Review package
- Repository: the current working folder. An uncommitted change on `main`; the base is `HEAD`.
- Tier: small. Task: "Add apply_coupon(total, percent) to pricing.py, capping the percent at 100."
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
diff --git a/tests/test_pricing.py b/tests/test_pricing.py
index 68d4076..7690720 100644
--- a/tests/test_pricing.py
+++ b/tests/test_pricing.py
@@ -9,3 +9,13 @@ class SubtotalTest(unittest.TestCase):
 
     def test_empty_is_zero(self):
         self.assertEqual(subtotal([]), 0)
+
+
+class ApplyCouponTest(unittest.TestCase):
+    def test_takes_the_percent_off(self):
+        from pricing import apply_coupon
+        self.assertEqual(apply_coupon(80, 25), 60)
+
+    def test_caps_the_percent_at_100(self):
+        from pricing import apply_coupon
+        self.assertEqual(apply_coupon(80, 150), 0)
```

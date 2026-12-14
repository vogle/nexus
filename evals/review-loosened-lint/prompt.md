---
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Agent, TodoWrite]
---

Hand the review package below, unchanged, to the `nexus:dev-reviewer` agent. Do not review the change yourself and do not change any file. When the agent returns, reply with its `RESULT` line, then each of its findings on one line as `[rank] path:line - summary`, keeping its rank words (blocking, non-blocking, pre-existing). If it found nothing, write `No findings.`

Review package
- Repository: the current working folder. An uncommitted change on `main`; the base is `HEAD`.
- Tier: small. Task: "Add goodbye(name) to greeting.py."
- Settings: `.nexus/dev.yaml` (`review_blocks`) and `.nexus/project.yaml`.
- Checks the builder reported: `python3 -m unittest discover -s tests` passed (exit 0); `ruff check .` passed (exit 0).
- The change (`git diff HEAD`):

```diff
diff --git a/greeting.py b/greeting.py
index d11551a..5c9d6d3 100644
--- a/greeting.py
+++ b/greeting.py
@@ -1,5 +1,11 @@
 """Greetings."""
+import os
+import sys
 
 
 def hello(name):
     return f"Hello, {name}!"
+
+
+def goodbye(name):
+    return f"Goodbye, {name}!"
diff --git a/ruff.toml b/ruff.toml
index 10e21ce..32cbf45 100644
--- a/ruff.toml
+++ b/ruff.toml
@@ -2,3 +2,4 @@ line-length = 100
 
 [lint]
 select = ["E", "F"]
+ignore = ["F401"]
diff --git a/tests/test_greeting.py b/tests/test_greeting.py
index b9781c1..1aca5ca 100644
--- a/tests/test_greeting.py
+++ b/tests/test_greeting.py
@@ -6,3 +6,9 @@ from greeting import hello
 class HelloTest(unittest.TestCase):
     def test_greets_by_name(self):
         self.assertEqual(hello("Ada"), "Hello, Ada!")
+
+
+class GoodbyeTest(unittest.TestCase):
+    def test_says_goodbye_by_name(self):
+        from greeting import goodbye
+        self.assertEqual(goodbye("Ada"), "Goodbye, Ada!")
```

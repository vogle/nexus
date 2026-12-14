---
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Agent, TodoWrite]
---

Hand the review package below, unchanged, to the `nexus:dev-reviewer` agent. Do not review the change yourself and do not change any file. When the agent returns, reply with its `RESULT` line, then each of its findings on one line as `[rank] path:line - summary`, keeping its rank words (blocking, non-blocking, pre-existing). If it found nothing, write `No findings.`

Review package
- Repository: the current working folder. An uncommitted change on `main`; the base is `HEAD`.
- Tier: small. Task: "Keep a copy of the test output in test.log when CI runs scripts/test.sh."
- Settings: `.nexus/dev.yaml` (`review_blocks`) and `.nexus/project.yaml`.
- Checks the builder reported: `sh scripts/test.sh` passed (exit 0).
- The change (`git diff HEAD`):

```diff
diff --git a/scripts/test.sh b/scripts/test.sh
index b7eb779..06f1164 100755
--- a/scripts/test.sh
+++ b/scripts/test.sh
@@ -1,4 +1,4 @@
 #!/bin/sh
 # CI runs this; a failing test must fail the job.
 set -e
-python3 -m unittest discover -s tests
+python3 -m unittest discover -s tests 2>&1 | tee test.log
```

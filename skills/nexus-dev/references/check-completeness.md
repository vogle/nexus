<!-- Adapted from MoAI-ADK (modu-ai/moai-adk, v4, Apache-2.0). Modified for Nexus: tool-neutral, no MoAI CLI. See THIRD_PARTY_NOTICES. -->

# Check completeness

Read when you add or judge a check, a gate or an acceptance criterion.

A check is finished when its failure has been seen on a known input, not when it is written and passes. A green that was never red can mean it works, matches nothing, or never ran.

1. **Verdict, not report.** The exit code carries the result. A script that prints findings and exits with the status of its last `echo` never fails. Inject one known failure and confirm the exit code changes.
2. **Three parts.** State them together:
   - when it runs (a check that runs before the guarded condition can differ always passes);
   - the input that turns it red, and a record that the red was seen;
   - who sees the red (which exit code, log line or status).
3. **It keeps firing.** Ask: if this stopped running tomorrow, what would I see? Checks go quiet when their trigger is removed, the installed tool is older than the fix, or the selector matches fewer tests than intended. Count what ran before reading the verdict.
4. **Red for the stated reason.** A new acceptance criterion is red on the tree before the change, for the reason the change addresses. Rule out "green already" (measures nothing) and "red for another reason" (no correct change can turn it green).
5. **Mutant probe.** Before adopting a criterion, try to write a change that satisfies it while breaking the requirement. If you can, the criterion is too shallow.
6. **Pin evidence to a commit.** A claim that something is unchanged or absent names the commit sha it was measured on, not a branch name. Measure again after a rebase or merge.
7. **Run both forms.** Grepping for the fixed text is not a verdict. Run the old form and the new form on the same tree and watch them differ.

## What changed and why

<!-- One or two sentences on the problem and the change. -->

Closes #

## Checks

<!-- Each command you ran and its result. Write "not run" with the reason for any you skipped. -->

- [ ] `scripts/run-tests`
- [ ] `scripts/typecheck`
- [ ] `scripts/render-agents --check`
- [ ] `scripts/check-names`
- [ ] `claude plugin validate .`
- [ ] `claude plugin test .`

## Notes for the reviewer

<!-- Anything the reviewer should look at closely: security-sensitive parts, behaviour that changed for users, open questions. -->

- [ ] The change is listed under `## Unreleased` in `CHANGELOG.md` (if users see it), and `plugin.json`'s version is unchanged.

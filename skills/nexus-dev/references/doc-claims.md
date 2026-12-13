<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->

# Doc claims

Read when a change writes or alters a document for users of the software: a README, an install or usage guide, release notes, a compatibility table. The documenter labels the claims it wrote; the reviewer checks the labels.

Every checkable statement in such a document needs evidence you can name. Only `verified` claims stay in the document. When you check a document you did not write, judge the claims; a fix is a separate, stated change.

1. **Scope.** Only documents for users. Design notes, plans, SPECs and issue text are out of scope.
2. **Evidence first.** For each piece of evidence: what it is, where it came from, its version or commit, and when it was produced. An undated item cannot support a claim about the current state. Never copy a secret into the report; name where it is so it can be removed.
3. **Split the claims.** Take every statement about platforms, versions, install and usage steps, defaults, limits, counts and availability. Split a sentence until each claim says one thing ("installs with one command on macOS and Linux" is three claims). Leave out statements of taste ("fast", "easy") and say so.
4. **Label each claim once**, with the first label that applies:

| Label | When |
| --- | --- |
| `needs-human` | Settling it needs a command run, a private system, a UI or a maintainer's call. Name the exact command or file. |
| `stale-suspected` | It was true once, but current evidence differs on a version, date, count or name. Name the field and both values. |
| `verified` | Named evidence supports it directly. |
| `unsupported` | None of the above. Give one reason: `missing-evidence`, `contradicted` (the evidence says the opposite) or `insufficient-coverage` (the evidence covers less than the claim, such as one platform of three). |

5. **Report** what was read (documents and evidence with versions and dates, statements left out, evidence that was missing), one row per claim with its label and `path:line`, and what the check does not prove.

Background knowledge is not evidence, and the absence of a contradiction is not support.

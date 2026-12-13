# finish

Wrap up the change: summarize it, commit it after approval ②, and close the SPEC. A pull request only when asked.

## Before you start

- Review verdict is `pass` (trivial changes have no review; check the build log instead).
- No check in the build log is `failed`. A `not_run` item is listed in the summary with its reason.
- Large: the SPEC has `status: implemented`, and every line of its `## Result` is `met` or `withdrawn`. Otherwise go back to `build`.
- The change fingerprint (`references/agent-contract.md`) equals the one in the review verdict. When it differs, the change moved after the review: name what moved (`git status --short`, `git diff`) and review again; a change of only docs the review asked for may be reviewed on that diff alone.

## Steps

1. **Summary.** Three to six lines for someone who did not watch the work: what changed, why, how it was checked, what was not checked.
2. **Branch.** By `git.branch_per_change`: `ask` (default) offers a new branch when you are on `git.default_branch`; `always` creates one before committing; `never` commits on the current branch.
3. **Templates.** Find each template in this order and use the first that exists: the path in `templates.commit` / `templates.pr`; `.nexus/templates/commit.md` / `pr.md`; the repository's own (`git config commit.template` for commits; `.github/pull_request_template.md`, `.github/PULL_REQUEST_TEMPLATE/*.md` or `docs/pull_request_template.md` for pull requests; with several, ask which). None found: `none`, and the default format applies.
4. **Draft.** Hand the drafting to `finisher` (agent contract: who does the step, model from `agents.finisher`) with `task` (`commit`, or `commit+pr` when a pull request is planned), `base`, the template paths, `language` = `language.commits`, `commits`, and `summary_inputs` (plan or SPEC, check log, review verdict and findings, issue or SPEC ids). When this session drafts, follow `references/agents/finisher.md`. Without a template, `commits.style` decides: `detect` follows `git log -20 --format=%s`; `conventional` (default) writes `<type>(<scope>): <subject>` with a scope when `commits.scope_required` is true, then the why, then `Refs: SPEC-YYYYMMDD-<slug>` for large changes. One commit per logical change: pass on the finisher's split suggestion.
5. **Approval ②.** Show the summary, the file list (`git status --short`, with each file that will be left out marked, see below), the drafted message, and the finisher's `Unfilled` and `Notes`. The user may edit the message. Commit only after the user confirms, with exactly the approved message (`git commit -F -` reading it from standard input). Stage the listed files by name; do not use `git add -A` unless the user asks. Leave out a file that matches `protected` or is named like key material (`.env`, `.env.*`, `*.pem`, `*.key`), unless the user names it in the answer to approval ② (for example a `.env.example` meant to be shared).
6. **Close the SPEC** (large). Set `status: completed` and add `completed: <YYYY-MM-DD>, <commit sha>`. Include this edit in the same commit when possible.
7. **Push and pull request.** Skip both when `git.push` is `never`. Otherwise, after the commit, offer to push; offer a pull request only when `git.pr` is `ask` and the user asked (`/nexus:dev finish pr`) or accepts the offer. Use the finisher's `PR title` and `PR body` (draft them now if step 4 did not), in `language.commits`. Show them before sending.

   Pushing and opening the pull request need their own confirmation, even after approval ②.

When `versioning.scheme` is not `none` and the user asks for a release, propose the next version by that scheme; never tag without a separate confirmation.

## Output

The commit sha, and for a SPEC `status: completed`. For `finish pr`: the PR title and body, and the PR link if the user confirmed the push.

## Never

- Push, force-push, merge or deploy without a separate confirmation.
- Amend or rewrite a commit that is already pushed.
- Skip hooks (`--no-verify`) unless the user asks.

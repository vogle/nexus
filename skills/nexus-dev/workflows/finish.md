# finish

Wrap up the change: summarize it, commit it after approval ② (or without it when `git.commit` is `auto`), and close the SPEC. A pull request only when asked.

## Before you start

- Review verdict is `pass` (trivial changes have no review; check the build log instead).
- No check in the build log is `failed`. A `not_run` item is listed in the summary with its reason.
- Large: the SPEC has `status: implemented`, and every line of its `## Result` is `met` or `withdrawn`. Otherwise go back to `build`.
- The change fingerprint (`references/agent-contract.md`) equals the one in the review verdict. When it differs, the change moved after the review: name what moved (`git status --short`, `git diff`) and review again; a change of only docs the review asked for may be reviewed on that diff alone.

## Steps

1. **Summary.** Three to six lines for someone who did not watch the work: what changed, why, how it was checked, what was not checked.
2. **Branch.** By `git.branch_per_change`: `ask` (default) offers a new branch when you are on `git.default_branch`; `always` creates one before committing; `never` commits on the current branch. `git.commit: auto` does not answer this question: with `ask`, finish still asks on the default branch.
3. **Templates.** Find each template in this order and use the first that exists: the path in `templates.commit` / `templates.pr`; `.nexus/templates/commit.md` / `pr.md`; the repository's own (`git config commit.template` for commits; `.github/pull_request_template.md`, `.github/PULL_REQUEST_TEMPLATE/*.md` or `docs/pull_request_template.md` for pull requests; with several, ask which). None found: `none`, and the default format applies.
4. **Draft.** Hand the drafting to `finisher` (agent contract: who does the step, model from `agents.finisher`) with `task` (`commit`, or `commit+pr` when a pull request is planned), `base`, the template paths, `language` = `language.commits`, `commits`, and `summary_inputs` (plan or SPEC, check log, review verdict and findings, issue or SPEC ids). When this session drafts, follow `references/agents/finisher.md`. Without a template, `commits.style` decides: `detect` follows `git log -20 --format=%s`; `conventional` (default) writes `<type>(<scope>): <subject>` with a scope when `commits.scope_required` is true, then the why, then `Refs: SPEC-YYYYMMDD-<slug>` for large changes. One commit per logical change: pass on the finisher's split suggestion.
5. **Close the SPEC** (large). Once the message is final (approval ② answered, or the `auto` conditions of step 6 hold), just before `git commit`, set `status: completed` and add `completed: <YYYY-MM-DD>, <commit subject>` (a commit cannot hold its own sha; `git log --grep` finds it), and commit this edit with the change. It is the only edit allowed after the fingerprint check. When the commit is declined or fails, put back `status: implemented` and remove the `completed:` line.
6. **Approval ②.** Show the summary, the file list (`git status --short`, with each file that will be left out marked, see below), the drafted message, and the finisher's `Unfilled` and `Notes`. The user may edit the message. Commit only after the user confirms, with exactly the approved message (`git commit -F -` reading it from standard input). Stage the listed files by name; do not use `git add -A` unless the user asks. Leave out a file that matches `protected` or is named like key material (`.env`, `.env.*`, `*.pem`, `*.key`), unless the user names it in the answer to approval ② (for example a `.env.example` meant to be shared).

   **Key scan.** After staging, before `git commit`, run `sh <this skill's folder>/scripts/key-scan` (`SKILL.md`, The core skill). It reads the added lines of the staged change with colour and external diff tools turned off. Exit 0: nothing found. Exit 1: it prints each hit as `path:line:` with the value cut short; show them at approval ② and let the user decide. Any other exit, or a missing script: the scan did not run; say so and ask.

   **`git.commit: auto`.** Commit without asking when all of these hold: the review verdict is `pass` (trivial: the build log has at least one `passed` check and no `failed` one), the fingerprint matches (Before you start), no changed file is left out, the key scan exited 0, the finisher's `Unfilled` is empty, and its `Notes` suggest no split. Use the drafted message as it is, stage and commit as above, then show the summary, the file list, the message, the finisher's `Notes` and the commit sha as a report. When any condition fails, name it and ask for approval ② as above. A request in this session to be asked overrides the setting.
7. **Push and pull request.** Skip both when `git.push` is `never`. `ask`: after the commit, offer to push. `auto`: push without asking only after a commit in this finish succeeded (a new sha), and only when the commits going out are the ones this finish made (`git rev-list @{u}..HEAD`; for a branch with no upstream, the range from `<remote>/<git.default_branch>`). Push to the branch's configured remote (`git push`), or with no upstream to the only remote (`git push -u <remote> <branch>`). Never with force. When another commit would go out, no remote or several remotes are possible, or the remote rejects the push, stop and ask; never pull, rebase or force to get past it. Then offer a pull request only when `git.pr` is `ask` and the user asked (`/nexus:dev finish pr`) or accepts the offer. Use the finisher's `PR title` and `PR body` (draft them now if step 4 did not), in `language.commits`. Show them before sending.

   Opening a pull request needs its own confirmation, even after approval ②; so does pushing, unless `git.push` is `auto`.

8. **Lessons.** When the same kind of blocking finding came up twice in this change's reviews, or the user says it keeps coming back (`references/core-rules.md` rule 15), propose one line that would catch it next time: a `review_blocks` entry or a `REVIEW.md` line. Same kind means the same cause or the same `review_blocks` id, found again in another place, or in the same place after a fix was made and its check passed; a finding reported again because its fix was not made yet does not count. First search the current `review_blocks` and `REVIEW.md` for an entry that already covers it, then pick one: add it, merge it into the entry it overlaps, or drop it (already covered, or too specific to recur). Show an add or a merge as a diff, and a drop as one line with the reason. Never write it: `/nexus:dev setup` saves a `review_blocks` entry, and the user edits `REVIEW.md`. It never holds up the commit or the push: show it after step 7, whatever step 7 did, also under `git.commit: auto`.
9. **Run record.** After the commit succeeds, delete this change's run record, `.nexus/.local/runs/<id>.md`, by its exact path (`references/run-record.md`, Ending). When the user drops the change instead, ask, then delete it the same way.

When `versioning.scheme` is not `none` and the user asks for a release, propose the next version by that scheme; never tag without a separate confirmation.

## Output

The commit sha, for a SPEC `status: completed`, and the step 8 proposal when there is one. For `finish pr`: the PR title and body, and the PR link if the branch was pushed.

## Never

- Push without a separate confirmation, unless `git.push` is `auto`.
- Force-push, merge or deploy without a separate confirmation.
- Amend or rewrite a commit that is already pushed.
- Skip hooks (`--no-verify`) unless the user asks.

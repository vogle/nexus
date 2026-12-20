# report

File a bug report or a feature request on `vogle/nexus`, the public repository of Nexus, after the user has seen the whole text. Nexus drafts it, hides what must not be public, looks for an open issue about the same error, shows the result and posts it only on the user's yes.

Reply to the user in `language.conversation` (SKILL.md, Language).

`/nexus report` can start from the user's request, or from a Nexus failure that another workflow offered it for. This workflow never offers `/nexus report` for its own failure; it gives the fallback link (step 8) and stops.

`<report>` is defined in `SKILL.md` (Report). `<project>` below is the absolute project folder: the output of `git rev-parse --show-toplevel`, or the current folder outside git. The format of the draft files, the sections and the marker is in `references/issue-format.md`; the two issue forms are in `.github/ISSUE_TEMPLATE/` of the repository.

## Steps

1. **Kind.** The two kinds are a bug report and a feature request. When the request says which one, take it. When the user did not say, ask one question with the two kinds as the choices, and nothing else. A user who has no failure at hand and no wish yet gets no draft: say so and stop.

2. **Facts.** Collect what the draft needs, from the session and from commands that only read, and never invent a value: one you cannot read is written as `unknown`.
   - Bug report. The Nexus version (`version` in the plugin manifest of this install, `.claude-plugin/plugin.json` beside the plugin's `skills/` folder; `unknown` with skill folders). The pack and the stage or step that failed. The failing command and its exit code. The error lines: at most 20 lines, the ones that name the error, not the whole output. The environment: the OS (`uname -sr`), Node (`node --version`), the host tool with its version (`claude --version` or `codex --version`) and whether Nexus is installed as the plugin or as skill folders. Then ask the user, in one message, what they expected and what they saw happen (what they did, in their words). Take in no issue text from a tracker and no file of the user's project: the error lines and the environment are all of it.
   - For a feature request, use the user's own words for the problem (what is hard or missing), the wished behavior (what they would like instead) and the pack it concerns. Ask for a missing piece in one message. Write no claim the user did not make: no reason, no example, no priority that is not theirs.

3. **Draft.** Write the title and the body into `.nexus/.local/report/` as the three files of `references/issue-format.md` (the folder git ignores; never commit it). Check first with `git check-ignore -q .nexus/.local/report/x`: when git does not ignore it, or `git` cannot run, write the files to a folder made with `mktemp -d` outside the repository instead, and say so, since the draft holds paths and names before step 4. The title file holds one line: join a longer title into one line before step 4. A bug body has the sections of the bug form in order, with `unknown` or `_No response_` where there is no value. A feature body has the three sections of the feature form. Keep the draft short: the user's words, not a retelling.

4. **Redact.** Run `<report> redact <file> --project <project>` on the title file and on the body file before anything is shown, and keep the output as the redacted copies. The script replaces the project folder with `<project>` and the home folder with `~`, hides e-mail addresses and the keys and tokens `key-scan` knows, and replaces the names in the project's `.git/info/private-names`. It prints what it replaced as a count on stderr: keep the line for the preview. From here on only the redacted copies are used; the unredacted draft is never shown, posted or quoted.

5. **Duplicates.** A bug only; a feature request is not fingerprinted and skips this step.
   1. Write the facts file (`version`, `pack`, `stage`, `script`, `error` lines, the format in `references/issue-format.md`) and run `<report> fingerprint <facts file> --marker`. Put the marker line it prints, `<!-- nexus-report:fp:<hex> -->`, as the last line of the Additional context section of the redacted body.
   2. Search the open issues of the repository, read-only: `gh search issues --repo vogle/nexus --state open --match body --json number,title,url,body <hex>`. A hit counts only when the marker is in its body. When the search finds nothing, or `gh` cannot run it, read the open issues once and look for the marker in each body: `gh issue list --repo vogle/nexus --state open --limit 200 --json number,title,url,body`. Neither call writes anything.
   3. With a match, show its number, title and URL and offer a comment with the new details on that issue instead of a new issue, as one question with three choices: add to it, file a new issue, or stop. A comment holds the sections of the bug body without Additional context, under the line `Another report of this error.`, redacted like the rest. When the user picks the comment, the text to preview and post is that comment, posted in step 7 with `gh issue comment`.
   4. With no match, or when `gh` is missing or not logged in (the search could not run), say so in one line and go on with a new issue.

6. **Preview.** Show the whole title and body (or the whole comment) exactly as they will be written, in a quote block or code block, not shortened, together with the redaction count line. Say in the same message that `vogle/nexus` is a public repository, that the text will be posted under the user's GitHub account (the login `gh auth status` shows, when `gh` works), and that the redaction only knows paths, e-mail addresses, keys and the private names, not a company name or a piece of code, so they should read it. Then ask once, with three choices: post it, edit it, or stop. On edit, take the user's changes into the files, redact again (step 4) on the changed text, since the user may have typed a path or a name, show the whole text again and ask once more; nothing that was not shown is posted. Stop writes nothing and posts nothing.

7. **Post.** Post only after the user's yes to the text just shown, and only the text that was shown:
   - New issue: `gh issue create --repo vogle/nexus --title "$(cat <redacted title file>)" --body-file <redacted body file>`. The title comes from its file through a command substitution, so a character in it is never read as shell syntax.
   - Comment: `gh issue comment <number> --repo vogle/nexus --body-file <redacted comment file>`.
   Report the issue URL that `gh` prints, and nothing else. A failure of this command goes to step 8: do not run `gh issue create` again, even if the output looks cut short, since the issue may exist; tell the user to look at the issue list when it is unclear.

8. **Link.** When `gh` is missing, not logged in, or the post fails, the workflow posts nothing itself. Run `<report> link <redacted body file> --title-file <redacted title file> --kind <bug|feature>` and give the user the link it prints (`https://github.com/vogle/nexus/issues/new?template=...`), which opens the issue form with the title and the sections filled in; the user reviews and sends it from the browser. When the link would be longer than 8000 characters, `link` exits 1 and prints the short link instead (the template and the title): give that link, then the redacted body to paste into the form. For a comment on a duplicate there is no form: give the issue URL and the comment text to paste. Say which of the three reasons it was.

## Sources

The link rests on GitHub's documentation, read on 2026-12-20: the `id` of an issue form field is the canonical name of the field in URL query prefills (<https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-githubs-form-schema>), query parameters fill the fields of an issue form, and a URL beyond the server limit returns `414 URI Too Long` (<https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue>). The 8000 characters is the limit of this workflow, not GitHub's.

## Never

- Post, comment or open the browser to post without the user's yes to the text just shown, or post text that is not the text shown.
- Show or post the unredacted draft, or skip step 4 because the draft looks clean.
- Put issue text (from a tracker, a task record or `gh`) or the content of a user's file into a draft, or more than 20 error lines.
- Pass `--label` when creating the issue, or create a label: the labels `bug` and `enhancement` of the forms may not exist in the repository.
- Run `gh issue create` twice for one draft, or retry a post by itself.
- Write anything outside `.nexus/.local/report/`, edit `.nexus/` settings or commit.
- Offer `/nexus report` for a failure of this workflow.

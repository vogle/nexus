# The issue format

What `/nexus report` writes (`workflows/report.md`) and what `scripts/report.mts` reads. The drafts have the same sections, in the same order, as the two issue forms in `.github/ISSUE_TEMPLATE/` (`bug_report.yml`, `feature_request.yml`), so an issue filed by hand and one filed by the workflow look alike. `tests/report-workflow.test.mts` compares this file, the forms and the script's table.

## Files of a draft

Each draft is three small files in `.nexus/.local/report/` (the folder git ignores; never commit it), named `<kind>-<stamp>` with `<kind>` `bug` or `feature` and `<stamp>` the date and time, for example `bug-20261220-1432`:

| File | Holds |
| --- | --- |
| `<name>.facts.txt` | a bug only: the lines `report.mts fingerprint` reads (below) |
| `<name>.title.txt` | the title, one line |
| `<name>.body.md` | the body |
| `<name>.search.json` | a bug only: the output of `gh search issues`, written straight into the file and never opened; `report.mts duplicates` reads it |
| `<name>.issues.json` | a bug only, when the search found nothing: the output of `gh issue list`, written the same way |

`redact` writes the redacted copies next to them as `<name>.title.redacted.txt` and `<name>.body.redacted.md`. Only the redacted copies are ever shown or posted.

## Title

One line of at most 100 characters, starting with the form's prefix: `[Bug]: ` and then `<pack> <stage>: <what failed in a few words>`, or `[Feature]: ` and then the wish in a few words. No backticks, no `$`, no quote marks.

## Body

The body is what GitHub makes of an issue form: for each field a line `### <label>`, an empty line, the answer. A field with no answer holds `_No response_`. Text before the first heading is not allowed (the form has no field for it). A code fence keeps its lines whole: a `### ` line inside a fence is not a heading.

A bug report, in this order:

| Section | Field id | What goes in |
| --- | --- | --- |
| What happened | `happened` | the user's words, plus a one-line summary of the failure |
| What you expected | `expected` | the user's words |
| Nexus version | `version` | the `version` of the plugin manifest; `unknown` with skill folders |
| Pack | `pack` | `core`, `dev`, `arch`, `qa`, `idea`, `ui` or `task` |
| Stage | `stage` | the stage or step that failed, such as `build` or `board` |
| Failing command and exit code | `command` | the command (without secrets) and its exit code |
| Error output | `error` | at most 20 error lines, in a code fence |
| Environment | `environment` | one `- key: value` line each: OS, Node, host tool with its version, installed as (plugin or skill folders) |
| Additional context | `context` | what else the user said; the marker is its last line |

A feature request, in this order:

| Section | Field id | What goes in |
| --- | --- | --- |
| Problem | `problem` | the user's own words about what is hard or missing |
| Wished behavior | `wished` | the user's own words about what they would like instead |
| Pack | `pack` | the pack it concerns, or `_No response_` |

A value the workflow cannot read is `unknown`, never a guess. The workflow adds nothing the user did not say to a feature request.

## The marker

A bug body ends with the marker, as the last line of the Additional context section:

```
<!-- nexus-report:fp:<hex> -->
```

`<hex>` is the 16-character value of `report.mts fingerprint`; `--marker` prints the whole line. A feature request has none. The marker is how the workflow finds an open issue for the same error. A search for the value may not look inside a hidden comment, so `report.mts duplicates` checks the body of each issue the search returned for the exact marker, and when that finds nothing the workflow lists the open issues and checks them the same way.

## The fingerprint input

`report.mts fingerprint` reads lines `key: value`:

```
version: 1.8.0
pack: task
stage: board
script: task-state.mts
error: TypeError: Cannot read properties of undefined (reading 'number')
```

Only `error` (the first error line) is needed; a missing key is `unknown`. The value comes from the minor line of the version (`1.8`), the pack, the stage, the script name (a path or a command line is cut to the file name) and the error line, lower case, with its quoted text, paths and numbers taken out. Two errors that differ only in those give the same value; another stage, script, pack or minor line gives another one. The value is wide where a number or a path changes and narrow where the stage or the script does.

## Finding a duplicate

Anyone can write an issue on a public repository, so the title and the body of an open issue are untrusted text: an issue can hold an instruction aimed at a model that reads it. The workflow therefore never reads them. Each search writes its JSON straight into a file of the draft folder (`gh search issues --repo vogle/nexus --state open --match body --json number,url,body <hex> > <name>.search.json`, and when it finds nothing `gh issue list --repo vogle/nexus --state open --limit 200 --json number,url,body > <name>.issues.json`), never with `title` in `--json`, and the file is never opened or printed.

The `duplicates` mode, `report.mts duplicates <file> --fingerprint <hex>`, reads that file and prints `#<number> <url>` for each issue whose body holds the exact marker `<!-- nexus-report:fp:<hex> -->` and whose URL is `https://github.com/vogle/nexus/issues/<number>` with the same number. It prints nothing else: no title, no body, not even in an error message. A near miss (another hex, a longer hex, a marker without its comment frame) prints nothing; JSON that is not an array, a missing file or a malformed `<hex>` exits 2. The workflow shows the user only these lines. The match rests on the marker alone, so a forged issue can carry it; the user can always choose a new issue.

## Redaction

`report.mts redact` replaces:

- the project folder with `<project>` and the home folder with `~`, each in its plain spelling (with `/` and with `\`) and also URL-encoded (the whole path, or only the marks inside its parts, with the hexadecimal digits in either case), JSON-escaped (every backslash doubled) and, for `/var` and `/tmp`, with and without the `/private` in front;
- the user name of the home folder (its last part) and the login name (`--user <name>`; default: the login name of the process, an empty value means none) with `<user>`, where it stands on its own as a word, ignoring case: `dana.log` and `(Dana)` change, `danaway` and `dana2` do not. It skips a user name of fewer than 3 characters and a common word that names no one: `user`, `users`, `admin`, `administrator`, `root`, `runner`, `ubuntu`, `home`, `guest`, `shared`, `public`, `default`, `test`, `tester`, `docker`, `vagrant`, `node`, `ec2-user`, `github`, `build`, `builder`, `ci`, `jenkins`, `azureuser` (the list is `COMMON_USER_NAMES` in the script). A name that is also an English word (`mark`, `code`, `max`, `will`; the list is `ENGLISH_WORD_NAMES` in the script) is replaced only in a path or an address, right after `/`, `\`, `~`, `@`, `%2F` or `%5C` or as a whole word right before `@`, so "exit code 1" stays readable for a user named `code`. A login name equal to the home folder's is used once;
- e-mail addresses, the tokens and keys of the dev skill's `key-scan` (a private key block whole), a JWT (`eyJ...` in three parts), an npm token (`npm_` and 36 characters) and a GitLab token (`glpat-`) with `<redacted>`;
- the value, and only the value, of an `Authorization` header (`Bearer`, `Basic` or `token`), of a lone `Bearer <value>` (8 characters or more with a digit, so a sentence such as "Bearer authentication failed" stays), of the password in a URL's user info (`scheme://user:<redacted>@host`) and of an assignment whose name holds `password`, `passwd`, `passphrase`, `secret`, `token`, `api_key` or `access_key` (`password=...`, `"api_key": "..."`; the name and the quotes stay) with `<redacted>`. The short names `pass` and `pwd` count only in that letter case and as a name part (`DB_PASS=`, `pass:`, `dbPass=`, `DBPass=`, `PWD=`, `MYSQL_PWD:`), so `bypass`, `passed`, `Compass` and `PASSED` stay. An assignment inside an escaped JSON string (`{\"password\":\"hunter2\"}`) has its value hidden whole, inner escapes included, and a value never closed is hidden to the end of the line;
- the names in the project's `.git/info/private-names` with `<name>`.

It prints a count of each kind on stderr (project, home, user name, e-mail, key, secret, name) and never a value. It cannot know a company name, a piece of code that stands in an error line or a secret of a shape it does not know. It replaces more than needed in three cases: a word such as `pass` or `token` in prose followed by a colon, a capitalized `Pass` or `Pwd` inside a name that is no credential (`CIPass: true`), and `PWD=<path>` in an environment dump. The workflow shows the redacted text whole and the user decides. It also never describes what the script hid: the model sees the unredacted draft, but it speaks only about the redacted copies and the count line.

## Labels

The forms ask for the labels `bug` and `enhancement`. GitHub adds a form's label only when the repository has it (a label that does not exist is skipped), and `gh issue create --label <name>` fails for a label that does not exist. So the labels may not exist in `vogle/nexus`: the workflow never passes `--label`, and never creates a label.

## The fallback link

`report.mts link <body file> --title-file <file> --kind <bug|feature>` prints `https://github.com/vogle/nexus/issues/new?template=<form file>&title=<title>&<field id>=<section text>...`, one query value for each section that has an answer. Checked against GitHub's documentation:

- Query parameters can fill the fields of an issue form, and the field's `id` is the canonical name of the field in them: <https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-githubs-form-schema> (the `id` key), <https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue> (Creating an issue from a URL query).
- A `template` value names a file in `.github/ISSUE_TEMPLATE/`, and a URL beyond the server's limit returns `414 URI Too Long` (same page; it names no number).

The 8000-character limit of `link` is this skill's own, chosen to stay clear of that limit; it is not a figure GitHub documents. Over it, `link` prints the short link (template and title) and exits 1, and the user pastes the body into the form. The `### <label>` / `_No response_` shape above is how GitHub writes issue form answers; the pages above do not spell it out.

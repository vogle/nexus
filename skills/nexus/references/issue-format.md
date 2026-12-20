# The issue format

What `/nexus report` writes (`workflows/report.md`) and what `scripts/report.mts` reads. The drafts have the same sections, in the same order, as the two issue forms in `.github/ISSUE_TEMPLATE/` (`bug_report.yml`, `feature_request.yml`), so an issue filed by hand and one filed by the workflow look alike. `tests/report-workflow.test.mts` compares this file, the forms and the script's table.

## Files of a draft

Each draft is three small files in `.nexus/.local/report/` (the folder git ignores; never commit it), named `<kind>-<stamp>` with `<kind>` `bug` or `feature` and `<stamp>` the date and time, for example `bug-20261220-1432`:

| File | Holds |
| --- | --- |
| `<name>.facts.txt` | a bug only: the lines `report.mts fingerprint` reads (below) |
| `<name>.title.txt` | the title, one line |
| `<name>.body.md` | the body |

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

`<hex>` is the 16-character value of `report.mts fingerprint`; `--marker` prints the whole line. A feature request has none. The marker is how the workflow finds an open issue for the same error. A search for the value may not look inside a hidden comment, so the workflow checks the body of each hit, and when the search finds nothing it reads the open issues itself.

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

## Redaction

`report.mts redact` replaces the project folder with `<project>`, the home folder with `~`, e-mail addresses, the tokens and keys of the dev skill's `key-scan` (a private key block whole) with `<redacted>`, and the names in the project's `.git/info/private-names` with `<name>`. It cannot know a company name or a piece of code that stands in an error line, so the workflow shows the redacted text whole and the user decides.

## Labels

The forms ask for the labels `bug` and `enhancement`. GitHub adds a form's label only when the repository has it (a label that does not exist is skipped), and `gh issue create --label <name>` fails for a label that does not exist. So the labels may not exist in `vogle/nexus`: the workflow never passes `--label`, and never creates a label.

## The fallback link

`report.mts link <body file> --title-file <file> --kind <bug|feature>` prints `https://github.com/vogle/nexus/issues/new?template=<form file>&title=<title>&<field id>=<section text>...`, one query value for each section that has an answer. Checked against GitHub's documentation:

- Query parameters can fill the fields of an issue form, and the field's `id` is the canonical name of the field in them: <https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-githubs-form-schema> (the `id` key), <https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue> (Creating an issue from a URL query).
- A `template` value names a file in `.github/ISSUE_TEMPLATE/`, and a URL beyond the server's limit returns `414 URI Too Long` (same page; it names no number).

The 8000-character limit of `link` is this skill's own, chosen to stay clear of that limit; it is not a figure GitHub documents. Over it, `link` prints the short link (template and title) and exits 1, and the user pastes the body into the form. The `### <label>` / `_No response_` shape above is how GitHub writes issue form answers; the pages above do not spell it out.

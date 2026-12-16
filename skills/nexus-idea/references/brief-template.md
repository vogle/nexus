# Brief template

The files the idea pack writes, in the form `scripts/brief-check.mts` reads. `review` and `research` write these forms exactly; `research` and the reviewer agent read them. A file that departs from a form is bad input for the check (exit code 2) when its structure is broken, and a gap (exit code 1) when a value is wrong.

## Folder layout

```
<ideas_dir>/<id>/
  brief.md          the idea brief (review writes the draft, research completes it)
  evidence.md       the evidence table (research adds rows)
```

- `<ideas_dir>` is the `ideas_dir` setting, `docs/idea` by default. It is tracked by git.
- `<id>` is a short slug the user gives at review time, such as `team-standup-bot`: `[a-z0-9][a-z0-9-]{0,63}`. It names the folder and is the `id` of the brief.
- The check runs on the folder:
  - `node "${CLAUDE_SKILL_DIR}/scripts/brief-check.mts" <ideas_dir>/<id>` checks the brief and the table together.
  - Add `--json` for one JSON object instead of lines.
  - Add `--stale-months N` (default 18, the `research.stale_months` setting) and `--today YYYY-MM-DD` (default: today) to change when a fact counts as stale.

## Front matter

`brief.md` starts with a front matter block: a `---` line, `key: value` lines, and a closing `---` line. A file without it, with an unclosed block, with a line that is not `key: value`, or with a key twice is bad input.

```markdown
---
id: team-standup-bot
status: researched
premises: confirmed 2026-12-15, by user
approved: 2026-12-16, by user
---
```

- `id`: the slug of the folder.
- `status`: `reviewed` after `review`, `researched` after `research`. `research` sets it when it completes the brief: a `researched` brief has no `open` question.
- `premises`: the user's confirmation of the premises, written only after the user's answer. The whole line must match `^premises: confirmed \d{4}-\d{2}-\d{2}, by user$`. It is empty or absent until the user confirms. `research` refuses a brief without it, and a `researched` brief without it is a `premises-unconfirmed` gap. In status `reviewed` it is a note.
- `approved`: the user's approval of the finished brief, written only after the user's answer. The whole line must match `^approved: \d{4}-\d{2}-\d{2}, by user$`. It is empty or absent until the user approves. `arch` takes only an approved brief. Any later change to the brief removes the value, and the user approves again. A brief that is not approved is a note, not a gap.
- A set value in another form (`Approved:`, two spaces, a trailing space or period, a date that does not exist) is a `front-matter` gap and never counts as confirmed or approved.

## The brief: brief.md

After the front matter come a title and eleven sections, as level-2 headings, written exactly so, each once, in this order. Each needs some text.

```markdown
# Team standup bot

## Bottom line

Continue — 2026-12-16. Test: 5 of 10 team leads we contact agree to a paid two-week pilot by 2027-01-31; fewer than 2 means Kill.

## Problem
...
## Target user and wedge
...
## Status quo
...
## Premises

- P-1 (user): Remote teams skip standups when meetings run long.
- P-2 (proposal: the user named team leads, so the budget sits with them): Team leads would pay for it.

## Evidence for

- About 4 in 10 small remote-first companies run a daily standup [E-1] [E-2]

## Counter-evidence

- Community posts say free tools already cover standups [E-6] (contested)

## Judgements

- It is likely that some of the first ten contacts would try a paid pilot [E-4]

## Open questions

- Q-1: How many remote teams of 5 to 20 people run a daily standup? — answered [E-1] [E-2] [E-3]
- Q-2: What do team leads pay for meeting tools today? — DATA GAP: no source found after three rephrasings; closest proxy: list prices of two meeting tools [E-5]
- Q-3: Would our first ten contacts try it? — for the user: ask five team leads whether they would try a two-week pilot

## Riskiest assumption and test
...
## For the design
...
```

The sections are `Bottom line`, `Problem`, `Target user and wedge`, `Status quo`, `Premises`, `Evidence for`, `Counter-evidence`, `Judgements`, `Open questions`, `Riskiest assumption and test` and `For the design`. Text before the first section, and fenced code, is ignored.

- A heading that looks like a section heading but is not written exactly (another case, a trailing colon, a typo, another level, such as `## Bottom Line` or `### Premises`) is a `bad-heading` gap. It still opens that section when the section has no heading of its own, so its text is checked too. A level-2 heading that is none of the eleven is an `extra-section` gap. Level-3 headings inside a section are fine.
- What each section holds:
  - `Bottom line`: the verdict and the test that could prove it wrong (below).
  - `Problem`: who has it, how often, what it costs them now.
  - `Target user and wedge`: the one narrowest group that would use it first, and why they come first.
  - `Status quo`: what the target user does today, including doing nothing. The status quo is the real competitor.
  - `Premises`: the numbered beliefs the idea rests on, each marked as the user's words or as a proposal with its reason.
  - `Evidence for`, `Counter-evidence`: findings that support or weaken the idea, each citing its rows. A contested finding goes under `Counter-evidence`, marked `(contested)`.
  - `Judgements`: what the writer concludes from the evidence, in the probability terms below.
  - `Open questions`: what is still not known, as `Q-<n>` lines.
  - `Riskiest assumption and test`: the premise that sinks the idea if it is wrong, and the cheapest test of it.
  - `For the design`: what a designer needs from the brief: the first user, the first flow, what is out of scope.
- Facts, assumptions and judgements stay in separate places: facts and findings are rows of the evidence table cited from `Evidence for` and `Counter-evidence`, assumptions are premises or rows of kind `assumption`, judgements are in `Judgements`.

### Bottom line

The first line of the section reads `<verdict> — <YYYY-MM-DD>. Test: <text>`:

- The verdict is `Kill`, `Continue` or `Pivot`. The separator is a space, an em dash and a space. The date is the day the verdict was made.
- The test is the result that would prove the verdict wrong, with a number and a date where it can have them.
- While the status is `reviewed` and the verdict waits for research, the line may read `Not decided — <YYYY-MM-DD>. Needs: <text>`, naming the open questions the verdict needs, such as `Needs: research on Q-1, Q-2`. A `Q-<n>` named there must be a question of the brief. A `researched` brief has a verdict, not `Not decided`.
- A line in another form is a `bad-bottom-line` gap. More text may follow the first line.

### Premises

Each premise is a bullet, with ids unique in the brief:

- `- P-<n> (user): <text>` for what the user said.
- `- P-<n> (proposal: <reason>): <text>` for what the agent filled in, with the reason in the brackets (the reason has no `)`).
- A bullet in another form is a `bad-premise` gap, a section with no premise is a `no-premises` gap, and an id used twice is a `duplicate-id` gap.

### Open questions

Each question is a bullet `- Q-<n>: <question> — <status>`, on one line (a long line may wrap onto the next line). The status is one of:

- `answered [E-<n>] [E-<n>]`: the rows that answer it, each made for this question (the `question` cell is this `Q-<n>`).
- `DATA GAP: <why>; closest proxy: <text>`: no source was found after three rephrasings. The line says why, and names the nearest thing that was found, which may cite rows.
- `for the user: <what to ask or do>`: only the user can answer it.
- `open`: not looked at yet. Only while the status is `reviewed`.

A line in another form is a `bad-question` gap, an `open` question in a `researched` brief is an `open-question` gap, an `answered` question that cites a row made for another question is an `answer-mismatch` gap.

### Citations

- A finding in the brief cites its rows as `[E-<n>]`, one id in each bracket. A bracket that looks like a citation but is not in this form (`[E1]`, `[e-1]`, `[E-01]`, `[E-1, E-2]`) is a `bad-citation` gap. An id that is not a row of `evidence.md` is an `unknown-evidence` gap.
- In status `researched` every bullet of `Evidence for`, `Counter-evidence` and `Judgements` cites at least one row, or it is an `uncited-claim` gap.
- Notes, not gaps: a `fact` row that nothing cites; a `contested` row that `Counter-evidence` does not cite.

### Judgements

A judgement that states a likelihood uses one of seven terms, and no other likelihood word. The terms and the odds they stand for are the scale of US intelligence community directive 203, which is public:

| term | odds |
| --- | --- |
| `almost no chance` | 1 to 5 percent |
| `very unlikely` | 5 to 20 percent |
| `unlikely` | 20 to 45 percent |
| `roughly even chance` | 45 to 55 percent |
| `likely` | 55 to 80 percent |
| `very likely` | 80 to 95 percent |
| `almost certain` | 95 to 99 percent |

Write "It is likely that ..." and cite the rows the judgement rests on. A word such as probably, maybe, might, perhaps, possibly, could well or most likely in `Judgements` is a note: pick a term, or say what is not known. A judgement is the writer's reading and is never `established`; only a fact row has a confidence.

## The evidence table: evidence.md

One row for each finding, added by `research`. The table is empty (the header only) after `review`.

```markdown
| id | claim | kind | source | tier | date | confidence | question |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E-1 | About 41% of remote-first companies with 5 to 20 staff run a daily standup | fact | https://survey.example.org/remote-work-2026 | 1 | 2026-03 | established | Q-1 |
| E-2 | About 41% of remote-first companies with 5 to 20 staff run a daily standup | fact | https://association.example.net/members-2026 | 2 | 2026-06 | established | Q-1 |
| E-3 | About 15,600 such teams run a daily standup | estimate | Estimate: 38,000 companies × 41% = about 15,600 teams | | 2026-12 | emerging | Q-1 |
| E-4 | The user says the team leads they know pay for meeting tools from team budgets | fact | user | | 2026-12-15 | likely | P-2 |
| E-7 | No data found on how many team leads control their own tool budget | assumption | not found | | 2026-12 | speculative | Q-2 |
```

The table follows these rules:

- The file holds one Markdown pipe table, written with no blank line inside it. Text outside it is ignored. A second table, or rows after a blank line that ends the table, is bad input (exit code 2).
- Every row starts and ends with `|`. A `|` inside a cell is written `\|`. Outside fenced code, any line that starts with `|` but does not end with an unescaped `|` is bad input (exit code 2, with the file and line), inside the table or outside it. This holds for `brief.md` too.
- The header names are matched without regard to case or spacing. They must be exactly the columns above, in this order, and the separator line (`| --- | --- |`) must follow the header.
- A row with another number of cells than the header is bad input.

The columns:

- `id`: `E-<n>`, `<n>` from 1 with no leading zero, unique in the table. A bad one is a `bad-evidence-id` gap, a repeated one a `duplicate-id` gap.
- `claim`: the finding in one sentence, in the source's own numbers. An empty one is an `empty-claim` gap.
- `kind`: `fact` (a source states it), `estimate` (the writer computed it), `assumption` (taken as true, not shown) or `opinion` (someone's view). Another value is a `bad-kind` gap.
- `source`: where it comes from. One of:
  - an `http` or `https` URL, with no login in it;
  - `user`, for what the user said;
  - `not found`, for a search that found nothing: allowed for an `assumption`, and for a row of a question marked `DATA GAP`;
  - `Estimate: <arithmetic>`, for an `estimate`: a number, an operator (`×`, `*`, `/`, `+` or `=`; `x` between digits or blanks; `-` between blanks) and another number, so the reader can redo the sum. Words may stand between them. A date (`2026-03`) or a year range (`2024-2026`) is one number, not arithmetic.
  A source in another form is a `bad-source` gap. A `fact` needs a URL or `user`, or it is a `fact-no-source` gap. An `estimate` whose source has no arithmetic is an `estimate-no-arithmetic` gap.
- `tier`: how close the source is to the data, for a URL only (empty for `user`, `Estimate:` and `not found`):
  - `1` primary: the owner of the data, such as official statistics, a filing, a company's own prices or documents, the original study;
  - `2` curated secondary: an edited outlet, an analyst or trade body report, a reference work that cites its sources;
  - `3` community: forums, social posts, reviews, blogs, a vendor's marketing about its own market.
  A URL with no tier, a tier on another source, or a tier that is not 1 to 3 is a `bad-tier` gap.
- `date`: the date of the data, not of the search: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. A date in another form, or after today, is a `bad-date` gap.
- `confidence`: how far the finding can be trusted, one of five labels (below). Another value is a `bad-confidence` gap.
- `question`: the `Q-<n>` it answers, or the `P-<n>` it bears on. One that the brief does not have is an `unknown-question` gap, and one in another form is a `bad-question` gap.

### Confidence

| label | use it when |
| --- | --- |
| `established` | A fact that at least two sources of tier 1 or 2 state in the same way, on two different sites. |
| `likely` | One good source (tier 1 or 2), or a user's statement, and nothing against it. |
| `emerging` | New or thin: tier 3 sources only, or one source on something that is changing. |
| `contested` | Sources of similar standing disagree, or a credible source disputes it. |
| `speculative` | No source says it: reasoning, an estimate or an assumption. |

The check enforces these rules:

- A tier 3 row is `emerging`, `contested` or `speculative`. A tier 3 row marked `established` or `likely` is a `tier-confidence` gap.
- Only a `fact` can be `established`: an estimate, an assumption and an opinion never are, and neither is a `user` row. An `established` fact has a URL of tier 1 or 2, and among the fact rows of its question there are tier 1 or 2 URLs on at least two different sites (the host in lower case, ignoring a trailing dot and a leading `www.`). Otherwise it is an `established-support` gap. Two pages of one site are one site, and one source quoted twice counts once.
- Rows that corroborate each other state the same claim, in the same figure, and answer the same question: in the example above E-1 and E-2 give the same 41% from two sites. Two different claims about one question do not corroborate each other, however many sites state them. The script counts sites; the reviewer agent compares the claims.
- A `fact` row dated more than `--stale-months` months before today is a `stale` gap, unless it is `contested` or `speculative`. The date of a year or a month counts as its last day. Find newer data, or lower the label.

The reviewer agent checks what the script cannot: that the source says what the claim says, and that a label fits what was found.

### Data gaps

A question with no answer after three rephrasings of the search is not left empty and is not filled with a guess. Its line in `Open questions` becomes `DATA GAP: <why>; closest proxy: <text>`, the table may hold a row with source `not found` for it, and the brief says what the proxy is and how far it can stand in. A data gap is an honest answer; the check counts it as one.

## What the check reports

Each gap is `<file>:<line>: <kind>: <message>`, then any `note:` lines and one summary line such as `brief-check: 2 premises, 3 questions (1 answered, 1 data gap, 1 for the user, 0 open), 8 evidence rows, 0 gaps`. Exit code 0 means no gap, 1 means a gap, 2 means bad input (a file that cannot be read, is over 5 MiB, has broken front matter, or breaks the table rules). In the gaps, `brief.md` comes first, then `evidence.md`, each by line. The kinds:

- `front-matter`: a front matter value that is missing or in another form (`id`, `status`, `premises`, `approved`).
- `premises-unconfirmed`: status `researched` and `premises` empty or absent.
- `bad-heading`: a heading that looks like a section heading but is not written exactly.
- `missing-section`: a section that is not there.
- `section-order`: a section that comes after one that follows it.
- `duplicate-section`: a section given twice.
- `extra-section`: a level-2 heading that is not one of the eleven.
- `empty-section`: a section with no text.
- `bad-bottom-line`: a bottom line in another form, or `Not decided` in a `researched` brief.
- `no-premises`: no premise in `Premises`.
- `bad-premise`: a bullet in `Premises` that is not in the form.
- `bad-question`: a bullet in `Open questions` that is not in the form, or an evidence row whose `question` is not `Q-<n>` or `P-<n>`.
- `duplicate-id`: a premise, question or evidence id used twice.
- `unknown-question`: a `Q-<n>` or `P-<n>` (in an evidence row, or in `Needs:`) that the brief does not have.
- `unknown-evidence`: a `[E-<n>]` that `evidence.md` does not have.
- `bad-citation`: a bracket that looks like a citation but is not `[E-<n>]`.
- `uncited-claim`: status `researched`, a bullet of `Evidence for`, `Counter-evidence` or `Judgements` with no citation.
- `open-question`: a question with status `open` in a `researched` brief.
- `answer-mismatch`: an `answered` question that cites a row made for another question.
- `bad-evidence-id`: an evidence id that is not `E-<n>`.
- `empty-claim`: a row with no claim.
- `bad-kind`: a kind that is not `fact`, `estimate`, `assumption` or `opinion`.
- `bad-source`: a source in another form, or `not found` where it is not allowed.
- `fact-no-source`: a fact with no URL and not `user`.
- `estimate-no-arithmetic`: an `Estimate:` source with no arithmetic.
- `bad-tier`: a URL with no tier 1 to 3, a tier on another source, or a tier that is not 1 to 3.
- `bad-date`: a date in another form, or after today.
- `bad-confidence`: a confidence that is not one of the five.
- `tier-confidence`: a tier 3 row that is `established` or `likely`.
- `established-support`: an `established` row without a tier 1 or 2 URL, or without two such sites for its question.
- `stale`: a fact older than the stale months that is not `contested` or `speculative`.

The check does not open the URLs and does not judge whether a claim is true. A file over 5 MiB is bad input.

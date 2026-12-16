<!-- Modified from humanizer (MIT); see THIRD_PARTY_NOTICES. -->

# English writing rules

## Purpose

English text that Nexus writes (replies, documents, SPEC and commit text) should read like a person who knows the subject and respects the reader, not like a chatbot. This file lists the patterns that give a text away, how to rewrite each, and when to leave it alone.

The classes follow how sure we are that a match is a defect:

- `hard`: a match is a defect almost every time. Rewrite it.
- `count`: the form is normal English, but a pile of it is not. Rewrite only when a document passes the stated count.
- `judgment`: a match proves nothing. A reader weighs it in context; the script prints it and never fails on it.

The machine-checkable patterns live in `patterns.json` (key `en`), and every id there appears in this file. The pattern categories and the word and phrase lists were selected from the public humanizer rule set, credited at the top of this file. That covers the chat-residue phrases (`en-chatbot-praise`, `en-chatbot-closing`, `en-chatbot-opener`, `en-model-disclaimer`), the vocabulary list of `en-ai-vocab`, the phrases of `en-significance` and `en-staged-opener`, the hype words of `en-hype`, the verbs of `en-serves-as`, the lead-ins `Additionally`, `Moreover` and `Furthermore` of `en-transition`, and the categories behind `en-not-just`, `en-em-dash` and `en-triad`. The thresholds, the exact regular expressions, the wording, the example sentences and the rewrites are ours, and the lists are kept short on purpose. A list that tries to catch everything starts to delete normal writing.

Most of these tells come from default choices: a sentence that announces its point instead of making it, a rhythm applied out of habit, an ordinary detail dressed up. The fix is the same each time: say the specific thing.

## How to use

1. Write the text first for the reader, in plain words. Do not write to dodge the list.
2. Run `node skills/nexus/scripts/prose-check.mts --lang en <file>` on prose you wrote.
3. Rewrite every `hard` finding. Each one has a rewrite below.
4. For a `count` finding, look at the pattern's count in this file. Past the count, rewrite the extra uses and keep the first one or two. Deleting all of them is the wrong fix.
5. Read `judgment` findings as advice only. Change one when the sentence reads worse than a direct statement, never because it matched.
6. Rewrite for meaning. Do not change numbers, names, dates or quotations, and do not add a claim that the source did not make.

The check skips fenced code (the fence may be indented, as in a list item), inline code, URLs, file paths and text in quotation marks ("…", curly quotes, corner brackets), so a document may quote or discuss a pattern. A quotation is skipped only when it opens and closes on one line, and an ASCII single quote is not treated as a quotation mark, because it is also the apostrophe.

## hard

Few and certain. These are leftovers from a chat window, or a model talking about itself. A person writing a commit message or a design note has no use for them.

### `en-chatbot-praise`

Praise for the question, at the start of a sentence, before the answer. It carries no information and reads like a script. The pattern needs the exclamation mark and a sentence start, so "that is a great question for the review" is not matched. Start with the answer.

- Great question! The cache survives a restart. → The cache survives a restart.

### `en-chatbot-closing`

A closing line hoping the answer helped. A text that has said what it has to say does not need it. Finish on the last useful fact. The phrase has to end its sentence ("I hope this helps.", "Hope that helps!"), so "We hope this helps the cache warm up faster" is not matched.

- The timeout is 30 seconds. I hope this helps. → The timeout is 30 seconds.

### `en-chatbot-opener`

`Certainly!` at the start of a sentence, as a reply to a request. Do the task; do not announce that you will. The plain adverb inside a sentence ("the lock is certainly held") is normal and is not matched, and neither is `Absolutely` or `Of course`, which people use all the time.

- Certainly! Here is the summary of the change. → The change moves the retry loop into `RetryPolicy`.

### `en-model-disclaimer`

The model talking about its own training: a cutoff date, a "my knowledge" disclaimer, or "as an AI language model". The "as of my last training" form needs a following "update", "cutoff" or a comma, so a person's "as of my last training session" is not matched. When something is uncertain, name what to check; when it is not, state it.

- As of my last training update, the API was stable. → The API was stable in v2.3; check the changelog for newer versions.

## count

Normal forms. The number is per document (per file the script reads); a finding fails the check when its count is above the number given.

### `en-ai-vocab`

A short list of words that turn up in model output much more than in human writing: the verb delve, tapestry, testament (in "a testament to"), pivotal, the verb showcase, underscore as a verb ("underscores the"), meticulous, intricate and intricacies, vibrant, interplay, garner, bolster. Count: more than 2. One of them is ordinary; a cluster is the tell. Words that are common in technical text on purpose are left off the list (robust, crucial, key, landscape, highlight, enhance), as are the noun uses (an underscore in a name, a showcase page). Replace the word with the plain one, or with the fact it was dressing.

- The team delved into the intricate flow and showcased a meticulous design. → The team read through the flow and kept the design simple. (And say what the design is.)

### `en-significance`

Phrases that say a detail matters instead of showing why: lasting or enduring legacy, setting the stage for, an ever-evolving landscape, an indelible mark, the future looks bright, exciting times ahead, plays a crucial or vital role, marking a significant moment. Count: more than 1. Keep the fact, drop the dressing, and let the paragraph stop where the facts stop.

- This release is setting the stage for a bright future. → The next release adds the batch API.

### `en-worth-noting`

"It's worth noting", "it is worth mentioning", "it is important to note". Count: more than 2. The sentence after it is either worth saying, in which case say it, or not. Starting a few paragraphs with the same lead-in reads like a template.

- It's worth noting that the cap is configurable. → The cap is configurable.

### `en-staged-opener`

A run-up before the point: let's dive in, let's unpack, let's break this down, here's what you need to know, without further ado, buckle up, here's the catch. Count: more than 1. Delete the run-up and start with the point.

- Let's unpack what the scheduler does on a restart. → The scheduler resumes pending jobs after a restart.

### `en-not-just`

"Not just X, but Y", "not merely X, it's Y", "isn't simply X, but Y". Count: more than 1. The first half names something nobody claimed, so the second half sounds bigger. State the point. Keep a contrast when the first half corrects something the reader really believes. "Not only X but also Y" is ordinary English and is not matched.

- It's not just a cache, but a contract. → The cache also fixes the response format for clients.

### `en-hype`

Sales language: groundbreaking, game-changing, revolutionary, cutting-edge, breathtaking, unparalleled, best-in-class, world-class, nestled. Count: more than 2. Replace the adjective with the fact that earned it. Words like seamless and state-of-the-art are left off on purpose: they are ordinary in technical text.

- A groundbreaking approach. → A request now takes 40 ms instead of 120 ms.

### `en-summary-opener`

A sentence that opens with "In conclusion,", "In summary,", "To sum up,", "To summarize,", "Ultimately," or "Overall,". Count: more than 2. A short document does not need to announce its own ending; a long one may do it once.

- In conclusion, the change is a success. → Error rate fell from 0.4% to 0.1%.

### `en-transition`

A sentence that opens with "Additionally,", "Moreover," or "Furthermore,". Count: more than 3. The order of the sentences should carry the logic. Keep the connector where the argument really turns.

- Additionally, the cache is warm. Moreover, the logs are clean. → The cache is warm and the logs are clean.

## judgment

A match proves nothing. These appear often in machine text and also in good human text. The script prints them and never fails on them.

### `en-em-dash`

The em dash. Many editors use it, so one is nothing. A text that uses it as the connector between every pair of clauses has skipped the choice of how those clauses relate. A pair of commas, a colon, parentheses or a new sentence usually reads cleaner. If the user's own writing uses dashes freely, match them.

- The rollout — delayed twice — finished on Friday. → The rollout, delayed twice, finished on Friday.

### `en-triad`

Three abstract nouns in a row ("flexibility, simplicity, and reliability"). A real list of three is fine. The tell is the triad used for rhythm, where the third item adds nothing. Ask whether each item is a different idea.

- The tool brings flexibility, simplicity, and reliability. → The tool starts in two seconds and needs no config file. (when the three were filler)

### `en-serves-as`

"Serves as", "stands as", "functions as", "operates as" in place of "is". Plain "is" is shorter. In a design note, "serves as" is often exact (a role the thing plays) and then it stays.

- The module serves as the entry point. → The module is the entry point.

### `en-let-me-know`

"Let me know". It is older than chatbots and is normal in email and review comments. It is listed only so a reader notices a document that ends every section with it. It is never `hard`.

- Let me know if the build fails. → fine as written, once.

## Exceptions

Do not rewrite, and the script does not check:

- **Quotations.** Text inside quotation marks on one line, including a pattern that someone said or wrote. A quoted sentence is evidence, not our prose.
- **Code and paths.** Fenced code, inline code, URLs, file paths, command lines and log output. `delve` the debugger is a program name.
- **Proper names and titles.** Product names, titles of works, official terms, legal text. A company called Pivotal stays.
- **A passage about the phrase itself.** A document that explains why "delve" is overused may write it, in backticks or quotation marks. The same holds for a review comment on a pattern.
- **Informal text.** Chat messages, quick comments and notes are often human already, with fragments and shorthand. A lone match is not a reason to rewrite them. The exception is chat residue (the `hard` class), which is wrong anywhere.
- **Salutations and sign-offs.** "Let me know", "Thanks", "Best" and the like are ordinary in a message.
- **Emoji and icons.** Not flagged. Nexus uses its banner, board and check icons on purpose, and no pattern may match them.
- **Genre.** A release note may need a summary opener, and a design note may need "serves as" for a role. Keep the form when it carries the meaning.
- **Text written before 2023.** A match in an old document says nothing about how it was made.

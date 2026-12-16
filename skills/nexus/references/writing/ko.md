<!-- Modified from MoAI-Cowork (Apache-2.0); see THIRD_PARTY_NOTICES. -->
<!-- Modified from im-not-ai (MIT); see THIRD_PARTY_NOTICES. -->

# Korean writing rules

## Purpose

Korean text that Nexus writes (replies, documents, SPEC and commit text) should read like a person who writes Korean for a living, not like a machine or a translation from English. This file lists the patterns that give a text away, how to rewrite each, and when to leave it alone.

The classes follow how sure we are that a match is a defect:

- `hard`: a match is a defect almost every time. Rewrite it.
- `count`: the form is normal Korean, but a pile of it is not. Rewrite only when a document passes the stated count.
- `judgment`: a match proves nothing. A reader weighs it in context; the script prints it and never fails on it.

The machine-checkable patterns live in `patterns.json` (key `ko`), and every id there appears in this file. The pattern categories, several thresholds (the count of 2 for `~를 통해`, 3 for stacked particles, and so on) and the pattern forms were adapted from two public Korean writing rule sets, credited at the top of this file. The forms include the double-passive stems (되어, 보여, 쓰여, 잊혀 plus 지다), the list of stacked particles, the list of sentence-opening connectors and the stock phrases of the summary and importance groups. The wording, the example sentences and the rewrites are ours.

## How to use

1. Write the text first for the reader, in plain words. Do not write to dodge the list.
2. Run `node skills/nexus/scripts/prose-check.mts --lang ko <file>` on prose you wrote.
3. Rewrite every `hard` finding. Each one has a rewrite below.
4. For a `count` finding, look at the pattern's count in this file. Past the count, rewrite the extra uses and keep the first one or two. Deleting all of them is the wrong fix.
5. Read `judgment` findings as advice only. Change one when the sentence reads worse than a direct statement, never because it matched.
6. Rewrite for meaning. Do not change numbers, names, dates or quotations, and do not add a claim that the source did not make.

The check skips fenced code (the fence may be indented, as in a list item), inline code, URLs, file paths and text in quotation marks (“…”, ‘…’, 「…」, 『…』 and ASCII '…'), so a document may quote or discuss a pattern. A quotation is skipped only when it opens and closes on one line, so a stray mark cannot hide the rest of a paragraph.

## hard

Few and certain. The source measurements showed that blanket rules delete normal Korean, so only forms that have no good use stay here.

### `ko-double-passive`

A passive made passive twice: 되다, 보이다, 쓰이다, 잊히다 already are passive, and adding 지다 stacks a second one. The plain passive or an active verb is shorter and correct. Plain `되다` is normal and is not matched.

- 배포 일정이 공지되어진다. → 배포 일정이 공지된다. (or the active: 운영팀이 배포 일정을 공지한다.)
- 결과가 화면에 보여진다. → 결과가 화면에 보인다. (or: 화면에 결과를 보여 준다.)
- 쓰여진 문서 → 쓰인 문서 (or: 작성한 문서)

### `ko-chatbot-closing`

A closing line a chat assistant adds out of habit, hoping the answer helped. A document or a reply that has said what it has to say does not need it. The pattern needs the closing to end the sentence (바랍니다, 좋겠습니다, 합니다), so `캐시가 도움이 되었으면 지연이 줄었어야 한다` or `도움이 되기를 바라는 마음으로` is not matched.

- 이 답변이 도움이 되셨길 바랍니다. → (delete the line; end on the last useful fact)

### `ko-chatbot-praise`

Praising the question before answering it. It adds nothing and reads like a script. Start with the answer.

- 좋은 질문입니다. 캐시는 재시작 후에도 남습니다. → 캐시는 재시작 후에도 남습니다.

### `ko-chatbot-invite`

The stock invitation to ask again. Say how to reach someone only when there is a real channel, and name it.

- 궁금한 점이 있으시면 언제든지 말씀해 주세요. → 막히는 부분은 팀 채널에 남겨 주세요. (or delete)

### `ko-eseo-isseo-abstract`

`~에 있어서` after an abstract noun that a determiner points at (이/그/다른/해당/모든 plus 점, 측면, 분야 or 관점) is the "in terms of" calque. Use 에서, 에는 or a verb. The pattern is narrow on purpose, because 있어서 is also the ordinary "being there, so": 서버가 장애 지점에 있어서 재시작했다 is not matched (지점 is not 점), and neither are 과정, 경우 or 문제, which came up in normal sentences (리뷰 과정에 있어서 아직 병합하지 않았다). `에 있어서는 안` and `에 있어서도 못` are not matched either. Every `~에 있어서`, this one included, is also printed as the `judgment` hint `ko-eseo-isseo`.

- 이 점에 있어서 차이가 크다. → 이 점에서 차이가 크다.
- 그 분야에 있어서 우리는 뒤처져 있다. → 그 분야에서 우리는 뒤처져 있다.

## count

Normal forms. The number is per document (per file the script reads); a finding fails the check when its count is above the number given.

### `ko-reul-tonghae`

`~를 통해`, `~을 통하여`, `~을 통한`. Count: more than 2. Native writers use it about twice as often as translators do, so one or two are fine. A text that uses it for every means or route reads like English "through" repeated.

- 캐시를 통해 속도를 높였다. 큐를 통해 요청을 나누었다. 이를 통해 장애를 줄였다. → 캐시로 속도를 높였다. 요청은 큐에 나누어 담았다. 그 결과 장애가 줄었다.

### `ko-e-daehae`

`~에 대해`, `~에 대하여`, `~에 대한`. Count: more than 5. Common in explanations. A string of them usually means the object particle was avoided.

- 성능에 대해 설명한다. 비용에 대해 정리한다. → 성능을 설명한다. 비용을 정리한다.

### `ko-hype`

Hype adjectives with `적`: 혁신적, 획기적, 압도적, 파격적, 독보적. Count: more than 2. Replace the adjective with the fact that earned it. Words such as 강력한 or 치명적 are left out on purpose: they are ordinary in technical text (강력한 타입, 치명적 오류).

- 획기적인 성능을 보인다. → 같은 요청을 처리하는 시간이 120ms에서 40ms로 줄었다.

### `ko-sentence-conj`

A sentence that opens with 또한, 따라서, 나아가, 아울러, 게다가 or 더욱이. Count: more than 4. The sentences should carry the order by themselves. Keep the connector where the logic really turns.

- 또한 처리량이 늘었다. 따라서 장애 대응도 쉬워졌다. 나아가 비용도 줄었다. → 처리량이 늘었고 장애 대응도 쉬워졌다. 비용도 줄었다.

### `ko-conclusion`

Summary openers: 결론적으로, 요약하면, 정리하면, 종합하면, 요컨대. Count: more than 2. A short document does not need to announce its own conclusion; a long one may do it once.

- 결론적으로 이번 변경은 성공적이다. → 이번 변경으로 오류율이 0.4%에서 0.1%로 내려갔다.

### `ko-rago-halsu`

`~라고 할 수 있다`, `~라고 볼 수 있다`. Count: more than 2. A hedge that states nothing. Say it, or say what makes it uncertain.

- 의미 있는 변화라고 할 수 있다. → 의미 있는 변화다. (or: 한 달 더 지켜봐야 알 수 있다.)

### `ko-halsu-itda`

`~할 수 있다` in every sentence. Count: more than 8. It is normal in feature lists and manuals, so the number is high. When the text says what the system does, use the plain verb.

- 값을 바꿀 수 있다. 설정을 읽을 수 있다. → 값을 바꾼다. 설정을 읽는다. (keep `수 있다` where it is really about permission or possibility)

### `ko-double-particle`

Stacked particles such as `~에서의`, `~에로의`, `~으로의`, `~로부터의`, `~에의`. Count: more than 3. One is often fine (서울에서의 생활); a text full of them is built on English "of / in / from". Break it into a clause.

- 모바일에서의 결제를 지원한다. → 모바일에서도 결제할 수 있다.
- 해외로부터의 요청 → 해외에서 온 요청

### `ko-significance`

Stock importance phrases: 시사하는 바가 크다, 주목할 만하다. Count: more than 1. Say what the result means, with the number or the decision it changes.

- 이 결과가 시사하는 바가 크다. → 이 결과로 다음 분기의 서버 증설을 미룬다.

### `ko-essence`

Empty intensifiers: 본질적으로, 핵심적으로. Count: more than 2. Usually delete the word; the sentence keeps its meaning.

- 본질적으로 같은 문제다. → 같은 문제다.

## judgment

A match proves nothing. These are here because they appear often in machine text, and also in good human text. The script prints them and never fails on them.

### `ko-pronoun`

그/그녀/그들 used like English he/she/they. Native Korean prose often drops the subject or names the person, but 그는 is normal, and people write it more than machines do in native text. Reword only in translated text or when three or more pile up in a short span.

- 그녀는 이를 확인했다. 그녀는 승인했다. → 이를 확인하고 승인했다. (or: 민지는 이를 확인하고 승인했다.)

### `ko-geosida`

`~것이다`, `~것입니다`. It is the plain way to give a reason or a conclusion, and native text uses it more than machine text does. Never rewrite it only because it matched. Look only when three or more sentences in a row end this way.

- 내일이면 배포가 끝날 것이다. → fine as written.

### `ko-contrast`

`A가 아니라 B`. A real contrast is fine. The tell is the empty one, repeated: the rejected half is something nobody said. A useful test: if the claim still stands after the rejected half is deleted, the contrast was decoration. The source measurements found this the strongest signal in machine Korean when it appears three or more times in one text, so read the document again at that point. The bare sentence 그건 문제가 아니라는 점이 중요하다 is not this pattern.

- 문제가 아니라 설계가 원인이다. → 원인은 설계다. (when no one blamed the problem)

### `ko-eseo-isseo`

Every `~에 있어서`, including the ones `ko-eseo-isseo-abstract` also reports. Read it: if it means "because it is at that place", leave it; if it means "regarding" (배포 과정에 있어서 가장 중요한 것은 롤백이다), rewrite it with 에서 or a verb (배포할 때 가장 중요한 것은 롤백이다).

- 서버에 있어서 지웠다. → fine as written.

## Exceptions

Do not rewrite, and the script does not check:

- **Quotations.** Text inside quotation marks or corner brackets on one line, including a pattern that someone said or wrote. A quoted sentence is evidence, not our prose.
- **Code and paths.** Fenced code, inline code, URLs, file paths, command lines and log output.
- **Proper names and titles.** Product names, titles of works, official terms, legal text. A name that contains `혁신적` stays.
- **A passage about the phrase itself.** A document that explains why `되어진다` is wrong may write it, in backticks or quotation marks. The same holds for a review comment on a pattern.
- **Translation-only rules.** The pronoun and `~에 대해` hints are for text translated from another language. Do not apply them to Korean that was written in Korean.
- **Emoji and icons.** Not flagged. Nexus uses its banner, board and check icons on purpose, and no Korean pattern may match them.
- **Genre.** A contract, a policy or a legal notice may need `A가 아니라 B` to rule a reading out, and a manual may need `~할 수 있다` often. Keep the form when it carries the meaning.

## Polite register

Reply in the register the user writes in. In chat, use 해요체 (정리했어요, 확인해 주세요) unless the user writes 합니다체 or 해체, and match that. In a document keep one register from start to end: 합니다체 or 한다체, chosen once and not mixed inside a paragraph. A quoted line keeps its own register. Do not move between 해요체 and 합니다체 only for variety.

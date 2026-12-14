# Japanese writing rules

## Purpose

Japanese text that Nexus writes (replies, documents, SPEC and commit text) should read like a person who writes Japanese for the reader, not like a machine or a translation from English. This file lists the patterns that give a text away, how to rewrite each, and when to leave it alone.

The classes follow how sure we are that a match is a defect:

- `hard`: a match is a defect almost every time. Rewrite it.
- `count`: the form is normal Japanese, but a pile of it is not. Rewrite only when a document passes the stated count.
- `judgment`: a match proves nothing. A reader weighs it in context; the script prints it and never fails on it.

The machine-checkable patterns live in `patterns.json` (key `ja`), and every id there appears in this file.

How much this file can be trusted is lower than for Korean or English. The list is short, and each item was reported as a sign of wordy or machine-written Japanese in public material, mainly the rules and examples of the textlint presets named at the end. The evidence is thin: no measured comparison of human and machine Japanese was available when it was written. So the list is cautious. Only one pattern is `hard`, most are `count` with generous numbers, and some forms that people often call AI-like are left out because no source backs them (see "Left out on purpose"). For a deeper check, use the textlint presets described at the end.

## How to use

1. Write the text first for the reader, in plain words. Do not write to dodge the list.
2. Run `node skills/nexus/scripts/prose-check.mjs --lang ja <file>` on prose you wrote.
3. Rewrite every `hard` finding. It has a rewrite below.
4. For a `count` finding, look at the pattern's count in this file. Past the count, rewrite the extra uses and keep the first one or two. Deleting all of them is the wrong fix.
5. Read `judgment` findings as advice only. Change one when the sentence reads worse than a direct statement, never because it matched.
6. Rewrite for meaning. Do not change numbers, names, dates or quotations, and do not add a claim that the source did not make.

The check skips fenced code (the fence may be indented, as in a list item), inline code, URLs, file paths and text in quotation marks (including 「」, 『』 and ASCII '…'), so a document may quote or discuss a pattern. A quotation is skipped only when it opens and closes on one line.

## hard

Few and certain. Only a closing line that talks about "this answer" is here: a person writing a document or a commit message does not call their own text an answer and hope it helped.

### `ja-chatbot-closing`

`この回答が…お役に立てれば幸いです` or `この返信が…参考になれば嬉しいです`, the closing a chat assistant adds out of habit. The pattern needs the closing to end the sentence (幸いです, 嬉しいです, 幸いでございます), so `この回答が参考になればと思い、手順を追記しました` is not matched. The plain business closing `お役に立てれば幸いです` is ordinary in email and is not matched here (see `ja-closing-plain`). End on the last useful fact.

- この回答がお役に立てれば幸いです。 → (delete the line)

## count

Normal forms. The number is per document (per file the script reads); a finding fails the check when its count is above the number given.

### `ja-vague-quantity`

`さまざまな`, `様々な`, `数多くの`. Count: more than 4. A stock way to say "many kinds of" without saying which. One or two are fine; a text built on them has avoided naming the things. Name two or three of them.

- さまざまな環境で動作します。 → Linux、macOS、Windows で動作します。

### `ja-koto-ga-dekiru`

`〜することができます` and `〜ことができる`. Count: more than 6. The textlint ja-technical-writing preset treats the が in `することができる` as redundant, and a plain verb is shorter: `変更できます` or `変更します`. It is normal in manuals and feature lists, so the number is high. Keep it where the sentence is really about permission or possibility.

- 設定を変更することができます。 → 設定を変更できます。
- ログを出力することができます。 → ログを出力します。

### `ja-to-ieru`

`〜と言えるでしょう`, `〜と言えます`, `〜と言える`. Count: more than 2. A hedge that states nothing. Say the claim, or say what makes it uncertain.

- これは大きな前進と言えるでしょう。 → エラー率が0.4%から0.1%に下がった。
- 移行は簡単と言えます。 → 移行は設定ファイルを1つ書き換えるだけで済みます。

### `ja-dewanaideshouka`

`〜ではないでしょうか`, a rhetorical question that offers a claim as if it were a thought. Count: more than 2. State it, or give the evidence that makes it likely.

- 運用が楽になるのではないでしょうか。 → 手作業の確認が週5時間から1時間に減ります。

### `ja-hype`

Hype words: `革命的`, `ゲームチェンジャー`, `パラダイムシフト`, `可能性を解き放つ`. Count: more than 2. Replace the word with the fact that earned it. A quoted word, or the name of a product, stays.

- 革命的な変更です。 → 同じ要求を処理する時間が120ミリ秒から40ミリ秒に縮みました。

### `ja-opener`

Stock openers: `結論として`, `結論から言うと`, `言うまでもなく`. Count: more than 2. A short document does not need to announce its own conclusion, and if something goes without saying, there is no need to say it. Keep one where the logic really turns.

- 言うまでもなく、安定性が重要です。 → 安定性を優先します。理由は、停止が1回でも決済の遅延になるからです。

## judgment

A match proves nothing. These appear in good Japanese too. The script prints them and never fails on them.

### `ja-closing-plain`

`お役に立てれば幸いです`, `お役に立てれば嬉しいです`. A normal closing in a business message, and also something a chat assistant adds. Look at it only when every reply and every section ends this way. When a real channel exists, name it instead.

- お役に立てれば幸いです。 → 不明な点は #payments チャンネルに書いてください。(or leave it out)

### `ja-cjk-space`

A space between Japanese and a half-width letter or digit (`これは API を使う`). The default of the spacing preset and of JTF style is no space there: `これはAPIを使う`. A project that has its own convention keeps it; keep one convention across a document. It is `judgment` because many Japanese projects do put the space.

- これは API を使う手順です。 → これはAPIを使う手順です。

## Left out on purpose

These are often called signs of machine Japanese, but no source was found that backs them, so they are not in `patterns.json` and the script does not flag them:

- `〜することが重要です`
- `いかがでしたか`
- an overuse of `〜において`

A reader may still find them stiff or empty. Judge them by the sentence, not by a list. Add one only when a source or a measurement supports it.

## Exceptions

Do not rewrite, and the script does not check:

- **Quotations.** Text inside 「」, 『』 or quotation marks on one line, including a pattern that someone said or wrote. A quoted sentence is evidence, not our prose.
- **Code and paths.** Fenced code, inline code, URLs, file paths, command lines and log output.
- **Proper names and titles.** Product names, titles of works, official terms, legal text. A name that contains `革命的` stays.
- **A passage about the phrase itself.** A document that explains why `この回答が…` is out of place may write it, in backticks or quotation marks. The same holds for a review comment on a pattern.
- **Emoji and icons.** Not flagged. Nexus uses its banner, board and check icons on purpose, and no Japanese pattern may match them.
- **Genre.** A manual may need `〜ことができます` often, a contract may need to rule a reading out, and an email may close with `お役に立てれば幸いです`. Keep the form when it carries the meaning.

## Register and spacing

Reply in the register the user writes in. In a document, keep です・ます throughout the body, chosen once and not mixed with だ・である inside a paragraph. A quoted line keeps its own register. Headings, bullet lists and commit subjects may use a noun phrase or the plain form; keep that consistent across the document too.

For spacing, the default is no space between full-width and half-width characters (JTF style, which is also the default of the ja-spacing preset): `Node.js を` becomes `Node.jsを`. A project that sets another rule keeps it.

## Optional deeper check: textlint presets

This file's check is small on purpose. For a deeper check of Japanese prose, a project can use three textlint presets. Each is open source under the MIT license:

- `@textlint-ja/textlint-rule-preset-ai-writing`: rules aimed at machine-written Japanese.
- `textlint-rule-preset-ja-technical-writing`: rules for technical documents (sentence length, wordy forms, particle repeats).
- `textlint-rule-preset-ja-spacing`: rules for the space between Japanese and half-width characters.

They need Node and textlint, which a Japanese project may already have. Install them in the project, add them to its `.textlintrc`, and run them with `npx textlint <file>`. Nexus does not install them and does not add them to any project; the choice and the setup stay with the project. Their rule text is not copied into this file, and their findings follow the project's own configuration, not the classes above.

---
id: SPEC-20261214-writing-rules
title: 언어별 글쓰기 규칙과 문장 검사, dev의 선택 aislop 검사
status: completed        # draft → approved → implemented → completed
approved: 2026-12-14, by user ("승인 (Recommended)"); re-approved 2026-12-14 after review 1 (REQ-10 command), by user ("승인 (Recommended)")
completed: 2026-12-14, "feat: add writing rules and a prose check for ko, ja and en"
---

# 언어별 글쓰기 규칙과 문장 검사, dev의 선택 aislop 검사

## Intent

Nexus가 쓰는 한국어·일본어·영어 문장(답변, 문서, SPEC, 커밋·PR 글)이 기계가 쓴 글이나 번역문처럼 읽힐 때가 있다. 지금 출력 스타일에는 "번역투를 다시 써라" 한 줄뿐이다. 무엇이 그런 문장인지 목록이 없고 검사도 없다.

이 변경은 세 가지를 더한다.
- core에 언어별 글쓰기 규칙(`ko`, `ja`, `en`)을 둔다. 고칠 패턴과 고쳐 쓴 예를 짝으로 적는다.
- 그 규칙 중 기계로 찾을 수 있는 것만 검사하는 스크립트 `prose-check`를 둔다. 문서와 커밋 글을 쓰는 에이전트가 쓰기 전에 돌린다.
- dev 팩에서 코드용 검사 도구 aislop을 선택해서 쓸 수 있게 한다. setup이 설치된 것을 찾았을 때만 lint에 넣자고 제안한다.

이후 만들 `arch`, `qa`, `idea` 팩도 이 규칙과 검사를 그대로 쓴다.

조사 근거(2026-12-14):
- 영어: humanizer(MIT, `blader/humanizer`)의 패턴 26개. 탐지 스크립트는 없다.
- 한국어: moai-cowork `korean-humanize`(Apache-2.0, 분류 체계는 `epoko77-ai/im-not-ai` MIT에서 출발). 이 저장소의 측정에서 일부 규칙이 정상 한국어를 지웠다(`~를 통해`, `~것이다`, 대명사). 고정 목록을 그대로 금지하면 안 된다.
- 일본어: 믿을 만한 출처가 있는 표지는 적다. textlint 규칙 묶음(`preset-ai-writing`, `ja-technical-writing`, `ja-spacing`, 모두 MIT)이 있다.
- aislop: 코드만 본다(12개 언어, 문장은 보지 않는 것으로 보임). `scan`은 익명 사용 통계를 기본으로 보내고, `--json` 없이 돌리면 `.aislop/history.jsonl`을 쓴다. 약 116MB, Node 20 이상.

## Requirements

- REQ-1: The core skill shall hold one writing-rules file per language, `skills/nexus/references/writing/ko.md`, `ja.md` and `en.md`, each listing patterns with an id, a class (`hard`: fix every time; `count`: fix only past a stated count per document; `judgment`: a reader decides), an example and its rewrite, and the exceptions (quotations, code, proper names, a passage that discusses the phrase).
- REQ-2: The rules files shall be written in this repository's own words and examples; an idea, a pattern category or a short fixed phrase taken from humanizer, moai-cowork or im-not-ai shall be credited in `THIRD_PARTY_NOTICES` with its license, and each rules file that adapts one shall carry the `Modified from …; see THIRD_PARTY_NOTICES` line.
- REQ-3: The machine-checkable patterns shall live in one data file, `skills/nexus/references/writing/patterns.json`, keyed by language, each with the id, class, a regular expression and, for `count`, its threshold; a pattern in it shall have its id in the matching rules file.
- REQ-4: When run as `node skills/nexus/scripts/prose-check.mjs --lang <ko|ja|en> [--json] <file…>` (or with text on stdin), the script shall report each match as `<path>:<line> <id> <class> <matched text>` and exit 1 when any `hard` pattern matches or a `count` pattern passes its threshold, and 0 otherwise.
- REQ-5: The script shall skip fenced code blocks, inline code, URLs, file paths, and text inside quotation marks, so a document that quotes or discusses a pattern does not fail.
- REQ-6: IF an argument is unknown, the language is not `ko`, `ja` or `en`, or a file cannot be read, THEN the script shall print the reason and exit 2, writing nothing.
- REQ-7: The script shall need only Node, read only the files it is given and `patterns.json`, make no network call and write nothing.
- REQ-8: The output style shall tell every reply to follow the rules file of the conversation language, with the few `hard` patterns of that language named inline, and shall say the Nexus banner, board and check icons are not emoji decoration in this sense.
- REQ-9: When `documenter` or `finisher` (and the parent, for small changes) writes or drafts prose in a language the project sets (`language.docs`, `language.commits`), it shall run `prose-check` on that text for that language and rewrite every `hard` finding before handing it on; the check and its exit code shall be listed with the other checks. · failure: IF the script or `node` is missing, THEN it shall report `prose-check` as `not_run` with the reason and go on.
- REQ-10: When `/nexus:dev setup` finds aislop installed (`command -v aislop`, or `aislop` in the project's `package.json` dependencies), it shall offer to add `AISLOP_NO_TELEMETRY=1 AISLOP_NO_HISTORY=1 DO_NOT_TRACK=1 aislop scan --changes --json` to `commands.lint` (with `npx --no-install aislop` in place of `aislop` when it is found only in `package.json`), explaining that with those settings the run sends no usage data, makes no update check and writes nothing in the repository or under `~/.aislop`, *(changed after review 1: `DO_NOT_TRACK=1` and the `npx --no-install` form added)* and write it only after approval, recording `decisions.commands.lint` as `source: user`. · failure: IF aislop is not found, THEN setup shall not mention it, except to say once that it exists when the user asks about AI-written code checks.
- REQ-11: The Japanese rules file shall name the textlint presets `@textlint-ja/textlint-rule-preset-ai-writing`, `textlint-rule-preset-ja-technical-writing` and `textlint-rule-preset-ja-spacing` as an optional deeper check, with their license, and Nexus shall not install them.

## Acceptance

- AC-1 (REQ-1, REQ-3): every id in `patterns.json` appears in its language's rules file, and every rules file has the three classes and an exceptions section.
  verify: `python3 -m unittest tests.test_prose_check`
- AC-2 (REQ-4): for each language, an AI-heavy fixture exits 1 and lists the expected ids; a natural fixture written by the author exits 0.
  verify: `python3 -m unittest tests.test_prose_check`
- AC-3 (REQ-5): the known false positives exit 0: 「그건 문제가 아니라는 점이 중요하다」, one or two `~를 통해` in a paragraph, a plain `~것이다`, the word `delve` inside backticks, a code block, and a sentence that quotes a pattern.
  verify: `python3 -m unittest tests.test_prose_check`
- AC-4 (REQ-6, REQ-7): an unknown flag, `--lang fr` and a missing file each exit 2 and write nothing; the test runs with no network.
  verify: `python3 -m unittest tests.test_prose_check`
- AC-5 (REQ-2): `THIRD_PARTY_NOTICES` has entries for humanizer (MIT), moai-cowork (Apache-2.0) and im-not-ai (MIT), and `tests/test_notices.py` covers the new files.
  verify: `python3 -m unittest tests.test_notices`
- AC-6 (REQ-8, REQ-9, REQ-10, REQ-11): the output style, the documenter and finisher sources, the dev build and setup workflows and `ja.md` say what the requirements say; the generated agent files are current.
  verify: `scripts/render-agents --check && scripts/check-names`
- AC-7 (REQ-9): this SPEC's own Result and the commit message of this change pass `prose-check` for their languages.
  verify: `node skills/nexus/scripts/prose-check.mjs --lang ko docs/specs/SPEC-20261214-writing-rules.md`
- AC-8: the whole suite and the plugin manifest still pass.
  verify: `scripts/run-tests && claude plugin validate .`

## Scope

- write: `skills/nexus/references/writing/` (new), `skills/nexus/scripts/prose-check.mjs` (new), `skills/nexus/references/output-style.md`, `skills/nexus/SKILL.md`, `skills/nexus-dev/references/agents/documenter.md`, `skills/nexus-dev/references/agents/finisher.md`, their generated files (`skills/nexus-dev/claude/`, `skills/nexus-dev/codex/`, `agents/`), `skills/nexus-dev/workflows/build.md`, `skills/nexus-dev/workflows/finish.md`, `skills/nexus-dev/workflows/setup.md`, `tests/test_prose_check.py` (new), `tests/fixtures/prose/` (new), `tests/test_notices.py`, `THIRD_PARTY_NOTICES`, `licenses/`, `README.md`, `README.ko.md`, `README.ja.md`, this SPEC
- read-only: `skills/nexus-dev/references/dev-schema.json`, `skills/nexus-dev/references/dev-template.yaml`, `.nexus/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`, `skills/nexus/scripts/guard.mjs`, `skills/nexus/scripts/state.mjs`

## Risks

- **False positives:** a fixed list can flag normal writing. The moai-cowork measurements show this for Korean. Mitigation: only a few patterns are `hard`, frequent ones are `count`, quoted text and code are skipped, and AC-3 holds the known cases. It would show as a `hard` finding on a natural fixture.
- **Over-correction:** an agent that rewrites every flagged line can make text worse. Mitigation: REQ-9 asks to fix `hard` findings only; `count` and `judgment` stay advice.
- **License:** copying list text verbatim from humanizer or moai-cowork would carry their notices; humanizer's lists come partly from Wikipedia (CC BY-SA, unchecked). Mitigation: own words and examples (REQ-2), notices for what is adapted.
- **aislop privacy and size:** without the two variables, `scan` sends usage stats and writes a history file. Mitigation: the offered command always sets both, and setup offers it only when aislop is already installed, so Nexus never downloads 116 MB.
- **Japanese quality:** the author is not a native speaker. Mitigation: the Japanese `hard` list stays short and sourced; textlint is the deeper check (REQ-11).
- Rollback: revert the commit. Nothing outside the repository changes, and a project that took the aislop lint line removes it from `commands.lint`.
- Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Where the rules live | inside `output-style.md` / separate files | Separate files per language. The output style loads on every reply, so it keeps only the `hard` items; details load when writing a document. | Merge back |
| Checker language | Python / Node | Node, like the other plugin scripts (`state.mjs`, `guard.mjs`); users need nothing new. Tests stay in Python like `test_state.py`. | Rewrite the script |
| Pattern data | inside the script / `patterns.json` | A data file, so a pattern change is a data change with a test, not a code change. | Inline it |
| Who runs the check | every reply / document and commit writers | Document and commit writers (REQ-9). Checking every chat reply would need a hook and cost time each turn. | Add a hook later |
| aislop | always / opt-in when installed / not at all | Opt-in when installed, with telemetry and history off. The user asked for the code side too; downloading 116 MB on demand is too heavy. | Remove the setup offer |
| Japanese depth | own long list / short list + textlint | Short sourced list plus textlint as the optional deeper check; few reliable sources exist for Japanese tells. | Extend the list |

## Non-goals

- A hook that checks every chat reply.
- Installing aislop or textlint, or running them in CI.
- Rewriting existing documents in this repository to pass the check (only new and changed text in this change).
- Detecting AI-written text to accuse anyone; the check is for our own writing.

## Plan

1. `patterns.json` and `prose-check.mjs` with tests first: classes, thresholds, skips, exit codes (AC-2 to AC-4).
2. `ko.md` with its patterns and fixtures (AC-1 to AC-3 for ko).
3. `en.md` with its patterns and fixtures.
4. `ja.md` with its short list, fixtures and the textlint section.
5. Output style and `SKILL.md` pointers (AC-6).
6. documenter, finisher, build and finish wiring, then `render-agents` (AC-6).
7. dev setup aislop offer (AC-6).
8. `THIRD_PARTY_NOTICES`, `licenses/`, notices test, READMEs (AC-5).
9. Full checks, then prose-check this SPEC's Result and the commit message (AC-7, AC-8).

## Result

- AC-1: met — `python3 -m unittest tests.test_prose_check` exit 0
- AC-2: met — `python3 -m unittest tests.test_prose_check` exit 0
- AC-3: met — `python3 -m unittest tests.test_prose_check` exit 0
- AC-4: met — `python3 -m unittest tests.test_prose_check` exit 0
- AC-5: met — `python3 -m unittest tests.test_notices` exit 0
- AC-6: met — `scripts/render-agents --check` exit 0, `scripts/check-names` exit 0
- AC-7: met — `node skills/nexus/scripts/prose-check.mjs --lang ko docs/specs/SPEC-20261214-writing-rules.md` exit 0, 커밋 메시지 초안 `prose-check --lang en` exit 0 (finish 전에 초안으로 검사했다)
- AC-8: met — `scripts/run-tests` exit 0, `claude plugin validate .` exit 0

빌드 중 정한 것:
- 규칙 수는 언어마다 다르다. 한국어는 hard 5, count 10, judgment 4이고, 영어는 4/8/4, 일본어는 1/6/2다.
- 한국어의 겹조사와 `~에 있어서`는 정상 문장을 잡던 범위를 좁혔다.
- 일본어는 출처가 없는 표현을 표시하지 않는다.
- documenter와 finisher에 Checks 절을 더했다.
- build는 손대지 않은 줄에서 나온 prose-check exit 1을 이미 있던 문제로 본다.

리뷰 1: fail (blocking 3). 고친 것:
- documenter는 파일을 고치기 전에 복사본을 두고, 복사본과 다른 줄을 자기가 바꾼 줄로 본다. 새로 만든 파일은 모든 줄이다. `git diff`는 커밋 전 파일을 보지 못했다.
- prose-check가 실패로 치는 것은 이번 변경이 쓴 줄에 남은 hard 항목뿐이다. count와 judgment는 조언으로 남긴다. hard 항목이 남은 초안은 자동 커밋하지 않고 승인을 묻는다.
- 출처에서 거의 그대로 가져온 예시를 새로 썼다. 패턴 범주와 단어 목록을 humanizer, korean-humanize에서 골랐다는 것을 규칙 파일과 notices에 그대로 적었다.
- 정상 문장을 잡던 hard 패턴 넷을 좁혔다(`~에 있어서`, 세 언어의 챗봇 맺음말).
- 들여 쓴 코드 블록, 한국어·일본어의 작은따옴표를 건너뛰고, 따옴표는 한 줄 안에서만 건너뛰게 하고, 따옴표 검사를 선형으로 바꿨다. 64KB가 넘는 표준 입력에서 죽던 문제도 고쳤다.
- REQ-10을 바꿨다(사용자 재승인): `DO_NOT_TRACK=1`로 업데이트 확인도 끄고, `package.json`에만 있으면 `npx --no-install aislop`을 쓴다.

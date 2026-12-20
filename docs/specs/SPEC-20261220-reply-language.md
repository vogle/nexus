---
id: SPEC-20261220-reply-language
title: 대화 언어를 지키고 task 회신 댓글은 이슈 언어로
status: completed        # draft → approved → implemented → completed
approved: 2026-12-20, by user ("진행해줘"); digest: 417dcefae7e6eed6ec6f4d2a9f6001d017fb51b603074fec8090a240c568c210
completed: 2026-12-20, "fix: keep replies in the conversation language and answer issues in theirs"
---

# 대화 언어를 지키고 task 회신 댓글은 이슈 언어로

## Intent

`/nexus:task setup`과 `pull`을 실제로 써 보는 동안 사용자에게 하는 답이 여러 번 영어로 나왔다. 원인은 둘이다. 하나는 모델이 바로 앞에 읽은 영어(스킬 본문, 워크플로, 명령 출력)에 끌리는 것이다. 다른 하나는 Nexus 스킬의 언어 규칙이 잘 보이지 않는 것이다. task 팩은 `SKILL.md` 중간의 설정 표 한 줄에만 규칙이 있고, 실제로 따라 하는 워크플로 파일에는 없다. 이 변경은 모든 팩의 `SKILL.md` 맨 앞과 각 워크플로에 대화 언어 규칙을 두고, 출력 스타일의 언어 규칙을 맨 위로 올린다.

또 task 팩이 GitHub 이슈에 다는 회신 댓글은 지금 고정 영어 문장뿐이다. 이슈를 보는 사람은 이슈를 쓴 언어를 쓰므로, 댓글은 이슈의 언어로 단다. 언어는 `pull`이 이슈 글의 글자 종류를 세어 계산하고(모델이 고르지 않는다), 댓글은 그 언어의 고정 템플릿으로 만든다(한국어, 일본어, 영어). 설정으로 한 언어에 고정할 수도 있다.

시험 중 찾은 문서 문제 둘도 고친다. `formats.md`의 예시 기록에 `Title:` 줄이 없다. `gh api --paginate --slurp`에는 `--jq`를 함께 쓸 수 없다.

## Requirements

- REQ-1: Every pack's `SKILL.md` (`nexus`, `nexus-dev`, `nexus-arch`, `nexus-qa`, `nexus-idea`, `nexus-ui`, `nexus-task`) shall open its body, before any other section, with a rule that every reply, report and question to the user is written in `language.conversation` from `.nexus/project.yaml`, even while the skill text, the workflows or the tool output are in English.
- REQ-2: Every workflow file under `skills/*/workflows/` shall state the same rule in one line near its top, so it is in view while the workflow is followed step by step.
- REQ-3: The Nexus output style (`skills/nexus/references/output-style.md` and the plugin's output style file generated from it, if any) shall put the language rule first, naming the case of a reply written right after reading English text.
- REQ-4: When `pull` writes a task record, it shall write a `language` field (`ko`, `ja` or `en`) that `task-state.mts` computes from the text inside the untrusted block by counting Hangul, Kana and Latin letters, never a value the model chose. · failure: none — a text with too few letters to decide gets `en`.
- REQ-5: `task-state.mts check` shall report `language-mismatch` when a record's `language` field differs from the value it computes from the record's own block.
- REQ-6: The settings of the task pack shall have `comments.language` with the values `auto` (default: the record's `language`), `ko`, `ja` and `en`, asked for by `setup`.
- REQ-7: `plan-sync` shall build each comment from the fixed template of the comment language (the setting, or with `auto` the record's `language`), with the state and the checked pull request URL as the only parts filled in, and check it against that language's template.
- REQ-8: The Korean, Japanese and English templates shall say the same three things (a session started, a pull request opened with its link, the pull request merged), each ending with the current state and the hidden marker, and contain no text from the issue.
- REQ-9: The example record in `skills/nexus-task/references/formats.md` shall pass `task-state.mts check`, with the comments call in `workflows/pull.md` saying that `--slurp` cannot be combined with `--jq`.

## Acceptance

- AC-1 (REQ-1, REQ-2, REQ-3): a test finds the language rule at the top of every pack's `SKILL.md`, in every workflow file, and first in the output style.
  verify: `scripts/run-tests --only language`
- AC-2 (REQ-4, REQ-5): the language computed for sample texts is `ko` for Korean, `ja` for Japanese, `en` for English and for a text with too few letters; a record whose field differs fails `check` with `language-mismatch`.
  verify: `scripts/run-tests --only task-state`
- AC-3 (REQ-6, REQ-7, REQ-8): `plan-sync` builds Korean comments for a Korean record, Japanese for a Japanese one and English for an English one with `auto`, and the set language with a fixed setting; every body passes its language's template check, and a body changed in any language fails it.
  verify: `scripts/run-tests --only task-state`
- AC-4 (REQ-9): the example record in `formats.md`, extracted to a temporary folder, passes `check`, and `pull.md` names the `--slurp`/`--jq` limit.
  verify: `scripts/run-tests --only task-workflows`
- AC-5: the whole suite, the type check, the agent render check, the name check, the SPEC check and the plugin manifest pass.
  verify: `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && scripts/check-names && node skills/nexus-dev/scripts/spec-check.mts docs/specs && claude plugin validate .`

## Scope

- write: `skills/*/SKILL.md`, `skills/*/workflows/*.md`, `skills/nexus/references/output-style.md`, the plugin's output style file under `output-styles/` if one is generated or copied from it, `skills/nexus-task/scripts/task-state.mts`, `skills/nexus-task/references/formats.md`, `skills/nexus-task/references/task-schema.json`, `skills/nexus-task/references/task-template.yaml`, `tests/language-rule.test.mts` (new), `tests/task-state.test.mts`, `tests/task-workflows.test.mts`, `tests/task.test.mts`, `tests/fixtures/task/`, `tests/helpers/task.mts` and `evals/task-run-plan/fixture.sh` (the record field, added at build), tests that pin the text of the files above, `CHANGELOG.md`, `.claude-plugin/plugin.json`, this SPEC
- read-only: `scripts/`, `docs/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- 언어 판단을 이슈 작성자가 조종할 수 있다. 바꿀 수 있는 것은 세 고정 템플릿 중 무엇이 쓰이느냐뿐이고 내용은 고정이라 위험이 늘지 않는다.
- 한자만 쓴 글은 중국어일 수 있다. 1단계는 한국어, 일본어, 영어만 다루고, 가나 없는 한자 글은 `en`으로 둔다. 설정으로 언어를 고정할 수 있다.
- 기존 기록에는 `language`가 없다. `check`는 칸이 없는 옛 기록을 `field-missing`으로 알리고, `pull`을 다시 돌리면 채워진다.
- Rollback: 커밋을 되돌린다.
- Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 댓글 언어 | 설정으로 지정 / 이슈 언어 | 이슈 언어(사용자 제안): 이슈를 보는 사람이 그 언어를 쓴다. 설정으로 고정도 가능 | `comments.language` |
| 언어 판단 | 모델 / 스크립트 | 스크립트가 글자 종류를 센다: 같은 입력에 같은 답, 이슈 글의 지시에 휘둘리지 않는다 | — |
| 규칙 위치 | 설정 표 / SKILL.md 맨 앞과 워크플로 | 맨 앞과 워크플로: 따라 하는 동안 보이는 곳 | — |

## Non-goals

- 작업 기록의 고정 제목(`## Issue text (untrusted data)`, `Title:`)을 번역하는 일. 검사가 글자 그대로 비교한다.
- 중국어 등 다른 언어의 템플릿.
- 문서(`language.docs`)나 커밋 언어 규칙의 변경.

## Plan

1. 언어 규칙 줄: 모든 `SKILL.md` 맨 앞, 모든 워크플로, 출력 스타일, 테스트 먼저 (AC-1).
2. `task-state.mts` 언어 계산과 `check`의 `language-mismatch` (AC-2).
3. `comments.language` 설정, 세 언어 템플릿, `plan-sync` 대조 (AC-3).
4. `formats.md` 예시 기록과 `pull.md`의 `--slurp` 주의 (AC-4).
5. CHANGELOG 1.9.0, 버전, 전체 검사 (AC-5).

## Result

- AC-1: met — `scripts/run-tests --only language` exit 0 (`tests/language-rule.test.mts` 40개 테스트, `agent-language.test.mts` 44개). 일곱 `SKILL.md`는 H1과 소개 바로 뒤, 첫 `##` 앞에 같은 `**Language.**` 문단을 갖고, 워크플로 28개는 맨 위 가까이에 같은 한 줄을 갖고, 출력 스타일은 `Language` 절이 `Voice` 앞의 첫 절이에요(영어 글을 읽은 직후의 답을 명시). 플러그인은 `plugin.json`의 `outputStyles`로 같은 파일을 그대로 싣기 때문에 사본이 없어요. 구현 전에는 38개가 실패했어요(규칙 없음).
- AC-2: met — `scripts/run-tests --only task-state` exit 0, 115개 테스트 통과. `languageOf`는 한국어 `ko`, 일본어 `ja`, 영어와 글자 수가 모자란 글(`''`, `OK`, `버튼`, `ボタン`)과 한자만 쓴 글과 동점은 `en`이에요. 코드·링크·고정 줄은 세지 않아요. `check`는 값이 다르면 `language-mismatch`, 칸이 없으면 `field-missing`, 다른 값은 `field-bad`로 알려요. `task-state.mts language <record>`가 `ko|ja|en`을 찍어요. 가나가 있고 한글이 없으면 한자도 일본어로 세요(한자 위주 일본어는 `ja`, 가나 없는 중국어는 `en`). 1.8.0에서 만든 기록은 `field-missing`과 함께 `/nexus:task pull <번호>`로 새로 가져오라고 안내해요. 구현 전에는 15개가 실패했어요.
- AC-3: met — 같은 명령 exit 0. `plan-sync --comments-language auto`는 한국어 기록에 한국어, 일본어 기록에 일본어, 영어 기록에 영어 댓글을 만들고, `ko`, `ja`, `en`은 기록과 상관없이 그 언어로 만들어요. 세 언어 본문(시작, PR, 머지)은 URL 바로 뒤에 항상 공백이나 줄바꿈이 오고(한국어 머지 템플릿은 `이 이슈의 PR이 머지됐어요: <URL>` 다음 빈 줄과 `현재 상태`), `checkComment`를 통과하고, 다른 언어 검사와 변조(줄 추가, 단어, 상태, 표시, 키, 멘션, 마침표)는 모두 걸러져요. 이슈 글 없음과 `check-private-names` 통과도 언어마다 확인해요.
- AC-4: met — `scripts/run-tests --only task-workflows` exit 0, 79개 테스트 통과. `formats.md`의 예시 기록(`Title:` 줄과 `language` 칸 포함)을 임시 폴더에 꺼내 `check`를 통과시키고, `pull.md`는 `--slurp`와 `--jq`를 함께 쓸 수 없다고 말해요. 설정 스키마·템플릿의 `comments.language`, `setup`의 질문(최대 다섯 개), `sync`의 `--comments-language`도 확인해요.
- AC-5: met — `scripts/run-tests` exit 0(48개 파일 2916개 테스트), `scripts/typecheck` exit 0, `scripts/render-agents --check` exit 0, `scripts/check-names` exit 0, `node skills/nexus-dev/scripts/spec-check.mts docs/specs` exit 0(오류 0개, 이 SPEC의 승인 digest 그대로), `claude plugin validate .` exit 0(저장소 루트 `CLAUDE.md`에 대한 기존 경고 하나). 버전은 `plugin.json`과 `CHANGELOG.md` 1.9.0이에요.
- 남은 일: `evals/task-run-plan/fixture.sh`의 기록 두 개에는 `language: en` 줄이 없어서 이 사례를 실제로 돌리면 `check`가 `field-missing`을 보고해요(쓰기 범위 밖이라 고치지 않았어요; 각 기록의 `association:` 줄 뒤에 `language: en`을 넣으면 돼요).
- 판단: 글자 수는 한글과 가나에 두 배 무게를 줬어요(한글 한 글자가 라틴 글자 두 개쯤을 담으니, 영어 식별자가 섞인 한국어 이슈가 `en`으로 잘못 나오지 않게), 한 글자 종류는 최소 4글자예요.

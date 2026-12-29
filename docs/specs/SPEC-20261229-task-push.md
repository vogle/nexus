---
id: SPEC-20261229-task-push
title: task 팩에 새 이슈를 등록하는 push 단계 더하기
status: completed
approved: 2026-12-29, by user ("진행해줘"); digest: a701edc8ee0d285f9af301a74eccbb2f3f7da20c8ed0808e8c21c8d23246843e
completed: 2026-12-29
---

# task 팩에 새 이슈를 등록하는 push 단계 더하기

## Intent

`/nexus:task`는 이미 있는 이슈를 가져와(`pull`) 세션을 시작하고(`run`) 결과를 이슈에 적지만(`sync`), 새 이슈는 등록하지 못해요. 그래서 할 일이 떠오르면 GitHub에서 이슈를 직접 만들고 번호를 찾아 `pull`을 다시 불러야 해요(이슈 #3).

`push` 단계를 더해요. 사용자의 말로 제목과 본문을 쓰고, 등록될 글 전체를 보여 주고, 한 번 물은 뒤 등록해요. 등록한 이슈는 바로 작업 기록이 되어 `run`으로 시작할 수 있어요.

```
/nexus:task push 장바구니 합계에 할인 코드가 반영되지 않아. 라벨은 bug
  → 초안 → 미리보기 → 등록할까요? → #42 등록, 기록 저장 → 다음: /nexus:task run 42
```

이슈 등록은 공개될 수 있고 되돌리기 어려운 쓰기예요. 그래서 보여 준 글만, 사용자의 승인 뒤에, 한 번만 등록해요.

## Requirements

- REQ-1: When the user runs `push` with a description, the workflow shall draft one issue (title, body, and only the labels and assignees the user named) as files under `<task_dir>/.cache/push/`, adding no claim the user did not make.
- REQ-2 (REQ-1): IF the description is missing or too thin to write a title and a body, THEN the workflow shall ask for the missing piece in one question and write nothing until it is answered.
- REQ-3: Where the project holds issue templates in `.github/ISSUE_TEMPLATE/`, the workflow shall write the body with the sections of the template that fits the request.
- REQ-4: The workflow shall write the draft in the language the user asks for, otherwise in the one the project's rules or a fixed `comments.language` name, otherwise in `language.conversation`.
- REQ-5: The script `task-draft.mts check` shall accept a draft only when its title is one line of 1 to 256 characters, its body is at most 65,536 characters, neither holds a control, zero-width or bidirectional character other than the body's line ends and tabs, every label is one of the repository's labels and safe inside single quotes, and every assignee is `@me` or has the form of a GitHub login.
- REQ-6: The script `task-draft.mts check` shall print, for an accepted draft, one digest that changes when the repository, the title, the body, a label or an assignee changes.
- REQ-7 (REQ-1): IF the draft fails a check, holds a key or token, or holds a name of the project's private-names list, THEN the workflow shall name the finding by kind, without repeating a key, and register nothing until the draft is fixed.
- REQ-8: The workflow shall show the whole title, body, labels, assignees, repository, its visibility, the GitHub account and every `@name` that would be notified, and ask one question with register, edit and stop as its choices.
- REQ-9: When the user chooses to register, the workflow shall create the issue with one `gh issue create` call from the draft files, only while the digest equals the one of the shown draft.
- REQ-10 (REQ-9): IF the call fails or its result is unknown, THEN the workflow shall look for the issue among the newest ones of the `gh` user before it reports, and never run the call again by itself.
- REQ-11: When the issue is registered, the workflow shall read it back from GitHub and write its task record by steps 5 to 7 of `pull`, with `state: imported`, and name `run <number>` as the next command without starting it. · failure: none — a record that cannot be written is reported with the issue's URL, and `pull <number>` makes it later.
- REQ-12: The task pack shall name `push` as a stage wherever it lists its stages, and as the second place that writes to the tracker.

## Acceptance

- AC-1 (REQ-5): A valid draft exits 0. Each of these exits 1 with its own rule name: an empty title, a title of two lines, a title of 257 characters, a body of 65,537 characters, a zero-width or bidirectional character in the title and in the body, a label the repository does not have, a label with `'` or `,`, an assignee with a space; a title of 256 characters and a body of 65,536 pass. A missing or linked draft file exits 2.
  verify: `scripts/run-tests --only task-draft`
- AC-2 (REQ-6): The same draft gives the same digest twice, and changing one character of the title, the body, a label, an assignee or the repository gives another one.
  verify: `scripts/run-tests --only task-draft`
- AC-3 (REQ-5, REQ-7): The script prints no text of the body and no label it refused beyond its rule and position, makes no network call, starts no process and writes no file.
  verify: `scripts/run-tests --only task-draft`
- AC-4 (REQ-1, REQ-2, REQ-3, REQ-4): A test reads `workflows/push.md` and finds the draft folder, the one question for a missing description, the template rule and the language order.
  verify: `scripts/run-tests --only task-push`
- AC-5 (REQ-7, REQ-8): The same test finds the three checks before the preview (the script, the redaction of the `nexus` skill, the private names), every item of the preview, and the three choices; removing any of them from a copy fails it.
  verify: `scripts/run-tests --only task-push`
- AC-6 (REQ-9, REQ-10): `gh issue create` stands once in the workflow, after the question and the digest comparison, takes the title and the body from files, and the failure path looks the issue up and forbids a second call.
  verify: `scripts/run-tests --only task-push`
- AC-7 (REQ-11): The workflow points to steps 5 to 7 of `pull` for the record, and a record written that way for a newly created issue passes `task-state.mts check` with `imported`.
  verify: `scripts/run-tests --only task-push`
- AC-8 (REQ-12): `SKILL.md` (description, argument hint, routes, picker, approvals and tracker rules), `packs.md`, `packs.json` and the task rows of the three READMEs name `push`, and no text says that only `sync` writes to the tracker.
  verify: `scripts/run-tests --only task && scripts/check-names`

## Scope

- write: `skills/nexus-task/SKILL.md`, `skills/nexus-task/workflows/**`, `skills/nexus-task/scripts/task-draft.mts`, `skills/nexus-task/references/formats.md`, `skills/nexus-task/references/task-schema.json` (descriptions only), `skills/nexus/references/packs.md`, `packs.json`, `tests/task*.test.mts`, `tests/helpers/task.mts`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `CHANGELOG.md`, `.github/pull_request_template.md` (one line: `claude plugin test .`)
- read-only: `skills/nexus-task/scripts/task-state.mts`, `skills/nexus/scripts/report.mts`, `skills/nexus/workflows/report.md`
- forbidden: `skills/nexus/scripts/guard.mjs`, the `version` of `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`, `.nexus/**`, `CLAUDE.md`, `AGENTS.md`, `~/.claude/**`

## Risks

- 공개: 공개 저장소에 올린 글은 지워도 알림 메일과 사본이 남아요. 그래서 등록될 글 전체와 저장소의 공개 여부를 보여 주고 물어요.
- 비밀 값: 가림 처리는 프로젝트와 홈 폴더 경로, 메일 주소, 알려진 형식의 키, 비공개 이름만 알아요. 그래서 다른 형식의 키는 세션이 글을 읽어 찾고, 회사 이름이나 코드 조각까지 살펴보라고 미리보기에서 말해요.
- 두 번 등록: 응답이 끊기면 등록됐는지 알 수 없어요. 다시 부르지 않고 먼저 찾아봐요(REQ-10). 못 찾으면 사용자에게 목록 확인을 부탁해요.
- 알림: 본문의 `@이름`과 담당자에게 알림이 가요. 미리보기에 따로 적어요.
- 라벨과 담당자 권한: 저장소 권한이 없으면 GitHub이 거절하거나 빼고 만들 수 있어요. 다시 읽은 이슈와 비교해 빠진 것을 알려요.
- 셸: 라벨과 담당자는 명령줄에 들어가요. 그래서 스크립트가 통과시킨 값만 작은따옴표 안에 넣고, 제목과 본문은 파일로 넘겨요.
- 이 저장소의 규칙: 이슈 글도 내부 프로젝트 이름 검사를 통과해야 해요. 검사 스크립트가 있는 저장소에서만 돌아요.
- Rollback: 이 변경의 커밋을 되돌려요. 설정과 기록의 형식은 바뀌지 않아요.
- Irreversible: 기능을 넣는 것 자체에는 없어요. 쓸 때 등록된 이슈는 닫을 수 있지만, 완전히 지우려면 저장소 관리자 권한이 필요하고 이미 나간 알림은 되돌릴 수 없어요. 시험은 실제 저장소에 이슈를 만들지 않아요.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 트래커 | GitHub만 / ClickUp과 Backlog도 | GitHub만. 팩이 아직 GitHub만 알아요. 초안, 미리보기, 기록은 트래커와 상관없게 쓰고 GitHub 명령은 `formats.md`의 Tracker commands에 모아, #4가 그 자리만 바꾸게 해요 | #4에서 더해요 |
| 기록 만들기 | 초안으로 바로 쓰기 / 등록한 이슈를 다시 읽기 | 다시 읽기. 번호, 작성자, 권한 관계를 GitHub이 정하고, `pull`의 정리와 검사를 그대로 써요 | — |
| 초안 검사 | 세션이 눈으로 / 스크립트 | 새 스크립트 `task-draft.mts`. 길이, 숨은 문자, 따옴표는 규칙으로 정해지고, 보여 준 글과 등록하는 글이 같은지도 지문으로 확인해요. `task-state.mts`는 이미 1,265줄이라 나눠요 | 파일을 지워요 |
| 가림 처리 | 새로 만들기 / core의 `report.mts redact` 쓰기 | core 것 쓰기. 같은 규칙을 두 곳에 두지 않아요. `nexus` 스킬이 없으면 `not_run`이라고 미리보기에 적어요 | — |
| 가려진 값 되살리기 | 못 함 / 키가 아니면 사용자가 되살림 | 키와 토큰은 못 되살려요. 경로, 이름, 메일은 사용자가 직접 말하면 되살려요. 자기 저장소의 이슈에는 필요할 수 있어요 | 모두 막아요 |
| 없는 라벨 | 만들기 / 멈추기 | 멈추고 있는 라벨을 보여 줘요. `sync`도 라벨을 만들지 않아요 | — |
| 등록 뒤 | 바로 `run` / 다음 명령만 알리기 | 다음 명령만 알려요. 세션 시작은 따로 승인받는 일이에요 | — |

## Non-goals

- 한 번에 이슈 여러 개를 등록하지 않아요.
- 비슷한 이슈가 이미 있는지 찾지 않아요. 목록은 `pull`이 보여 줘요.
- 등록한 이슈를 고치거나 닫거나 지우지 않아요.
- 라벨, 마일스톤, 프로젝트를 만들지 않고, 마일스톤과 프로젝트에 넣지도 않아요.
- `dev`나 `arch`가 스스로 이슈를 등록하지 않아요(이슈 #3에서 정한 것).
- 버전을 올리지 않아요(릴리스 때만).

## Plan

1. `task-draft.mts`와 시험(REQ-5, REQ-6). 확인: AC-1, AC-2, AC-3.
2. `workflows/push.md`와 `formats.md`의 명령, 초안 형식(REQ-1, REQ-2, REQ-3, REQ-4, REQ-7, REQ-8, REQ-9, REQ-10, REQ-11). 확인: AC-4, AC-5, AC-6, AC-7.
3. `SKILL.md`, 팩 목록, README, 설계 문서, CHANGELOG, PR 템플릿(REQ-12). 확인: AC-8.
4. 전체 검사와 독립 리뷰. 실제 등록은 사용자가 고른 저장소에서 승인한 뒤에만 해 봐요.

## Result

- AC-1: met — `scripts/run-tests --only task-draft` exit 0
- AC-2: met — `scripts/run-tests --only task-draft` exit 0
- AC-3: met — `scripts/run-tests --only task-draft` exit 0
- AC-4: met — `scripts/run-tests --only task-push` exit 0
- AC-5: met — `scripts/run-tests --only task-push` exit 0
- AC-6: met — `scripts/run-tests --only task-push` exit 0
- AC-7: met — `scripts/run-tests --only task-push` exit 0
- AC-8: met — `scripts/run-tests --only task && scripts/check-names` exit 0

해 보지 않은 것:

- GitHub에 실제로 등록해 보지 않았어요. 가짜 `gh`로만 시험했어요.

build 중에 정한 것:

- `"`가 든 라벨도 거부해요.
- 제목 파일이 `\r\n`으로 끝나면 거부해요.
- `name_company` 형태의 관리형 로그인은 담당자로 받아요.
- `push`는 추천 단계가 되지 않아요.
- 초안에는 글쓰기 검사를 돌리지 않아요.
- `report.mts redact`와 `task-draft.mts check`는 `allowed-tools`에 있어요.
- 첫 단어가 `pull`과 `push` 둘 다에서 한 글자 차이면 사용자에게 물어요.

남은 것:

- `task-state.mts`는 작성자 로그인에 밑줄이 있는 기록을 거부해요. `pull`에 원래 있던 문제라 별도 변경으로 다뤄요.

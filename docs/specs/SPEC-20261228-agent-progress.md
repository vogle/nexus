---
id: SPEC-20261228-agent-progress
title: 에이전트 진행 상황을 메인 세션 화면에 보여 주기 (mod)
status: completed
approved: 2026-12-28, by user ("승인, build 진행해서 최종 완료까지 해줘"); re-approved 2026-12-28 (REQ-12, REQ-13, AC-10, AC-11, Scope: the mod in its own hooks file and a Codex manifest, because Codex drops a hooks file with `modules`), by user ("승인, 그 배치로 SPEC 고치고 계속 진행해줘"); digest: 6d194b7da714121c25266e48618200a7d726a60d819660527b445f2e75ebde4b
completed: 2026-12-28, feat(core): show agent progress in the main session
---

# 에이전트 진행 상황을 메인 세션 화면에 보여 주기 (mod)

## Intent

Nexus는 조사, 구현, 리뷰를 서브에이전트에 맡겨요. 그동안 메인 세션에는 에이전트 이름과 짧은 설명만 보여서, 어떤 모델이 얼마나 돌았는지, 멈춘 것은 아닌지 알기 어려워요.

Claude Code의 mod(화면을 바꾸는 공식 확장)를 Nexus 플러그인에 넣어 두 곳에 보여 줘요. 시제품을 실제 화면에서 써 보고 정한 모양이에요.

- **에이전트 줄**(입력창 아래): 이름, 모델·effort, 경과 시간, 토큰, 상태 표시, 현재 작업.
- **단계 줄**(입력창 위): 팩, 단계, 제목, 진행 막대, 검사 결과.

```
💠 DEV BUILD 재시도 큐  🟪🟪🟪🟪⬜⬜⬜⬜⬜⬜  2/5 slices  ✅

dev-builder    · sonnet 5.6·high · 3m12s · 48k · 테스트 작성 중
dev-slicer     · opus 5.6·high · 6m40s · 31k · ⚠️ 4분째 변화 없음 · 파일 구조 확인
```

값은 Claude Code가 이미 가진 것과 Nexus의 상태 파일에서만 가져와요. 에이전트가 따로 보고하지 않으니 토큰이 더 들지 않아요. 화면 표시만 하고, 도구·프롬프트·권한에는 손대지 않아요.

## Requirements

- REQ-1: While the option `agent_rows` is on, the mod shall draw each subagent's row as its name without the `nexus:` prefix, short model name and effort, elapsed time, tokens, state mark and current label, in that order, leaving out a value Claude Code does not give.
- REQ-2: The mod shall remove control characters, escape sequences' escape bytes and line breaks from every text it did not write itself before it draws it.
- REQ-3: While an agent is `running` and its token count has not changed for 3 minutes or more, the mod shall show `⚠️` with the whole minutes since the last change on its row.
- REQ-4: The mod shall mark a waiting, failed, stopped or completed agent with an icon and a word, and hold the elapsed time of an ended one at the time it was first seen ended.
- REQ-5: While the option `stage_line` is on and this session's state file is unexpired and written on the current branch, the mod shall draw one line above the prompt with the pack, stage, title, ten-square bar, progress text and check mark.
- REQ-6 (REQ-5): IF the state file is missing, malformed, expired or of another branch, THEN the mod shall draw no stage line and report no error.
- REQ-7: While the project's `.claude/settings.local.json` holds the Nexus status line, the mod shall draw no stage line.
- REQ-8: When the state file changes, the mod shall show the new values within 5 seconds. · failure: none — an unreadable file is REQ-6.
- REQ-9: The mod shall write its own words in `language.conversation` of `.nexus/project.yaml` when that is `ko`, `ja` or `en`, and in English otherwise.
- REQ-10: The mod shall hook only `session.start` and the two drawing sites `AgentRow` and `AbovePrompt`, and call no engine function that writes a file, starts a process, uses the network, calls a model or changes a tool call.
- REQ-11: The plugin manifest shall declare `agent_rows` and `stage_line` as boolean options that are on by default.
- REQ-12: The plugin shall name the mod only in `hooks/claude.json`, which the Claude Code manifest points to, with `hooks/hooks.json` left unchanged.
- REQ-13: The plugin shall ship a Codex manifest, `.codex-plugin/plugin.json`, that names the skills and `hooks/hooks.json` only and carries the same version as the Claude Code manifest.

## Acceptance

- AC-1 (REQ-1): A row given `nexus:dev-builder`, `claude-sonnet-5-6`, `high`, 192 s, 48,200 tokens and a label reads `dev-builder · sonnet 5.6·high · 3m12s · 48k · <label>` without its colors and padding; with no model and effort those parts are absent; with `agent_rows` off the engine's own row is passed on unchanged.
  verify: `claude plugin test . && scripts/run-tests --only progress-format`
- AC-2 (REQ-2): A label and a title holding ESC, C1 controls and line breaks are drawn on one line with none of those characters.
  verify: `scripts/run-tests --only progress-format`
- AC-3 (REQ-3): At 2 min 59 s without a token change there is no mark, at 3 min the mark says 3 minutes, a new token count removes it, and a `waiting` agent never gets it.
  verify: `claude plugin test . && scripts/run-tests --only progress-format`
- AC-4 (REQ-4): Each of the four states shows its own icon and word, and a failed agent's time is the same 30 seconds later.
  verify: `claude plugin test . && scripts/run-tests --only progress-format`
- AC-5 (REQ-5, REQ-8): With a valid state file at `2/5 slices` the line holds four filled squares and `2/5 slices`; after the file changes to `3/5` and the clock moves 5 seconds it holds six; with `stage_line` off nothing is drawn.
  verify: `claude plugin test .`
- AC-6 (REQ-6): Each of the four cases (missing, malformed, expired, other branch) draws no line and no hook fails; in a git worktree, where `.git` is a file, the branch is read from the folder it names.
  verify: `claude plugin test .`
- AC-7 (REQ-7): With a `settings.local.json` that `state.mjs install-statusline` wrote no line is drawn, and with one that holds another status line it is.
  verify: `claude plugin test . && scripts/run-tests --only progress-format`
- AC-8 (REQ-9): `ko`, `ja` and `en` give three different quiet marks; a missing file and `fr` give the English one.
  verify: `claude plugin test . && scripts/run-tests --only progress-format`
- AC-9 (REQ-10): The hooks and calls that `claude plugin validate` lists for the module equal a fixed allowlist; adding a `tool.call` hook or `$.fs.write` to a copy fails the test.
  verify: `scripts/run-tests --only progress-mod`
- AC-10 (REQ-11, REQ-12): `.claude-plugin/plugin.json` declares both options with `default: true` and points to `hooks/claude.json`, that file names one existing module and an empty `hooks` object, and `hooks/hooks.json` holds only `description` and `hooks` and passes the existing guard test.
  verify: `scripts/run-tests --only progress-mod && scripts/run-tests --only guard && claude plugin validate .`
- AC-11 (REQ-13): The Codex manifest names `./skills` and `./hooks/hooks.json`, no file it names holds a `modules` key, and a test fails when the versions of the two manifests differ.
  verify: `scripts/run-tests --only progress-mod`

## Scope

- write: `hooks/claude.json`, `hooks/progress/**`, `.claude-plugin/plugin.json` (only `userConfig` and `hooks`), `.codex-plugin/plugin.json`, `tests/progress-*.test.mts`, `tests/progress*.test.tsx`, `.github/workflows/checks.yml` (one step: `claude plugin test`), `.gitignore` (the types folder Claude Code writes), `skills/nexus/references/state.md`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `AGENTS.md` (one line in "Checks before a commit", and the second manifest in "Releasing"), `CHANGELOG.md`
- read-only: `hooks/hooks.json`, `skills/nexus/scripts/**`, `tests/helpers/**`, `tests/guard.test.mts`
- forbidden: `skills/nexus/scripts/guard.mjs`, the `version` of `.claude-plugin/plugin.json`, `.nexus/**`, `CLAUDE.md`, `~/.claude/**`

## Risks

- 신뢰: mod는 사용자 권한으로 도는 코드이고 격리되지 않아요. 그래서 하는 일을 REQ-10으로 묶고 허용 목록 테스트로 지켜요. README에도 무엇을 읽는지 적어요.
- 적용 범위: 플러그인을 켠 모든 프로젝트에서, Nexus가 아닌 서브에이전트의 줄도 바뀌어요. 원하지 않으면 `/config`에서 꺼요.
- Codex: Codex 0.180.0은 `hooks/hooks.json`에 `modules`가 있으면 파일 전체를 버려서 가드 훅이 꺼져요(2026-12-28, 격리된 설정으로 설치해 확인). 그래서 파일을 나눠요(REQ-12, REQ-13).
- 버전이 두 곳: 매니페스트가 두 개라 릴리스 때 함께 올려야 해요. 다르면 AC-11 테스트가 실패해요.
- 구버전: mod는 2.1.287, 에이전트 줄은 2.1.326부터예요. 임시 복사본으로 2.1.200과 2.1.286을 실행해 보니 `hooks/claude.json`과 `userConfig`가 있어도 `hooks/hooks.json`의 명령 훅이 실행됐어요(2026-12-28). 2.1.287~2.1.325는 시험하지 않았어요.
- 다른 mod: 같은 에이전트 줄을 그리는 mod가 있으면 한쪽만 보일 수 있어요.
- 옵션 질문: `userConfig`는 플러그인을 켤 때 묻는 값이에요. 기본값이 있어서 `claude plugin update`로 올릴 때는 묻지 않았어요(2026-12-28, 2.1.358). 대화 화면의 `/plugin`에서 올릴 때는 확인하지 않았어요.
- 검사 출력: mod가 있으면 `claude plugin validate .`가 저장소의 다른 스크립트까지 타입 검사해 경고를 1,400여 개 내요. 종료 코드는 0이에요. 출력이 바뀔 수 있어서 AC-9는 모듈의 `hooks`와 `calls` 줄만 읽어요.
- 오해: `⚠️`는 긴 테스트를 돌릴 때도 떠요. 멈췄다고 단정하지 않고 "변화 없음"이라고 써요.
- 공개 API 변화: mod API가 바뀌면 줄이 기본 모양으로 돌아가요. 작업에는 영향이 없어요.
- Rollback: `hooks/claude.json`, `hooks/progress/`, 매니페스트의 `hooks`와 `userConfig`, `.codex-plugin/`을 지우는 커밋 하나예요. 사용자는 업데이트 전에도 `/config`에서 끌 수 있어요.
- Irreversible: 없어요. 저장하는 데이터가 없어요.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 표시 방법 | `subagentStatusLine` / 상태 줄 / mod | mod. `subagentStatusLine`은 Claude Code가 곧 없앤다고 알리는 설정이고, 상태 줄은 에이전트 값을 받지 못해요 | `hooks/claude.json`을 지워요 |
| 배포 | 별도 플러그인 / Nexus에 포함 | Nexus에 포함. 설치가 하나로 끝나고 상태 파일 형식과 함께 바뀌어요 | 별도 플러그인으로 옮겨요 |
| mod를 적는 파일 | `hooks/hooks.json`에 함께 / 매니페스트 안 / 별도 파일과 Codex 매니페스트 | 별도 파일. 함께 적으면 Codex가 가드까지 버리고, 매니페스트 안에 적으면 Claude Code가 읽지 않아요 | Codex가 `modules`를 받아들이면 합쳐요 |
| 기본값 | 켜기 / 끄기 | 켜기. 화면 표시만 하고, 꺼 두면 있는 줄 모르기 쉬워요 | `default`를 `false`로 바꿔요 |
| 단계 줄과 상태 줄의 중복 | 둘 다 / 단계 줄 숨기기 / 상태 줄 없애기 | Nexus 상태 줄을 설치한 프로젝트에서는 단계 줄을 숨겨요. 같은 내용이 두 번 나오지 않고, 이미 설치한 설정을 바꾸지 않아요 | REQ-7을 빼요 |
| 적용할 에이전트 | Nexus 것만 / 전부 | 전부. 시제품에서 본 모양이고, 줄마다 모양이 다르면 읽기 어려워요 | 이름으로 걸러요 |
| 변화 없음 기준 | 설정 / 고정 3분 | 고정 3분. 설정을 늘리지 않아요 | 상수를 바꿔요 |
| 끄는 설정의 위치 | `.nexus` 파일 / 플러그인 옵션 | 플러그인 옵션. `/config`에서 바로 바꾸고, 커밋된 파일이 남의 화면을 정하지 않아요 | — |

## Non-goals

- Codex, 그리고 `npx skills`로 설치한 스킬에는 넣지 않아요. mod는 Claude Code 플러그인에서만 돌아요.
- 별도 백그라운드 세션(`nexus:task run`)은 다루지 않아요. 그쪽은 `run.watch`가 맡아요.
- 비용(달러)을 보여 주지 않아요.
- 멈춘 에이전트를 알리거나 끝내지 않아요.
- `NO_COLOR`와 아이콘 모음(nerd/emoji) 선택은 넣지 않아요.
- 버전을 올리지 않아요(릴리스 때만).

## Plan

1. `format.mts`: 줄 만들기, 글 정리, 상태 표시, 세 언어, 상태 파일 읽기(REQ-1, REQ-2, REQ-3, REQ-4, REQ-9). 확인: AC-1, AC-2, AC-3, AC-4, AC-8.
2. `register.tsx`와 `hooks/claude.json`: 에이전트 줄, 단계 줄, 5초 갱신, 숨기는 조건(REQ-5, REQ-6, REQ-7, REQ-8). 확인: AC-5, AC-6, AC-7.
3. `plugin.json` 옵션과 허용 목록 테스트, CI 단계(REQ-10, REQ-11). 확인: AC-9, AC-10.
4. 파일 나누기와 Codex 매니페스트(REQ-12, REQ-13). 확인: AC-10, AC-11.
5. 문서와 CHANGELOG `## Unreleased`. 확인: 전체 검사, 실제 화면은 사용자가 봐요.

## Result

<!-- Written by build (sync). -->

- AC-1: met — `claude plugin test . && scripts/run-tests --only progress-format` exit 0
- AC-2: met — `scripts/run-tests --only progress-format` exit 0
- AC-3: met — `claude plugin test . && scripts/run-tests --only progress-format` exit 0
- AC-4: met — `claude plugin test . && scripts/run-tests --only progress-format` exit 0
- AC-5: met — `claude plugin test .` exit 0
- AC-6: met — `claude plugin test .` exit 0
- AC-7: met — `claude plugin test . && scripts/run-tests --only progress-format` exit 0
- AC-8: met — `claude plugin test . && scripts/run-tests --only progress-format` exit 0
- AC-9: met — `scripts/run-tests --only progress-mod` exit 0
- AC-10: met — `scripts/run-tests --only progress-mod && scripts/run-tests --only guard && claude plugin validate .` exit 0
- AC-11: met — `scripts/run-tests --only progress-mod` exit 0

시험 수: `claude plugin test .` 26개, `progress-format` 30개, `progress-mod` 12개, `guard` 35개. 실제 코드를 격리한 Codex 0.180.0에도 설치했어요(가드 훅 2개, 스킬 8개, 경고 없음).

해 보지 않은 것: 실제 화면의 `⚠️` 표시, GitHub Actions 실행, 대화 화면의 `/plugin`에서 업데이트하기, Claude Code 2.1.287~2.1.325.

리뷰: 1차 통과(막는 지적 없음). 막지 않는 지적 5건을 고쳤어요. 멈췄다가 다시 도는 에이전트는 변화 없음 시간을 새로 세고, 유니코드 서식 문자도 지우고, AC-6 시험은 훅이 살아 있는지까지 확인하고, CI의 mod 단계는 Claude Code 2.1.358로 고정하고, 브랜치를 읽지 못할 때의 동작을 `state.md`에 적었어요. 2차에서 막는 지적 1건(토큰이 늘면 표시가 사라지는지 보는 시험이 힘을 잃음)이 나와 시험을 고쳤고, 서식 문자가 든 브랜치 이름도 맞게 비교해요.

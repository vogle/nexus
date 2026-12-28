---
id: SPEC-20261228-running-line
title: 단계가 없어도 도는 일을 입력창 위에 보여 주기 (mod)
status: completed
approved: 2026-12-28, by user ("승인, build 진행해서 최종 완료까지 해줘"); digest: 067e920660d66b7a4d024e2a7f5b7f1795f5421ded733b450dc617389afdd651
completed: 2026-12-28, feat(core): show running agents above the prompt without a stage
---

# 단계가 없어도 도는 일을 입력창 위에 보여 주기 (mod)

## Intent

1.12.0의 진행 표시 mod는 Nexus 단계가 기록된 동안에만 입력창 위에 줄을 그려요. 그래서 팩 단계 밖에서 에이전트를 돌리거나 커밋 뒤에 PR 검사를 기다리는 동안에는 아무것도 보이지 않아요. Nexus 상태 줄을 설치한 프로젝트에서는 단계 줄도 숨겨져서, 기능이 없는 것처럼 보여요.

입력창 위에 **에이전트 줄**을 하나 더 그리고, 단계 줄 끝에 **메모**(무엇을 기다리는지)를 보여 줘요. 플러그인으로 설치한 사용자에게는 같은 내용의 상태 줄을 더는 먼저 권하지 않아요.

```
💠 DEV BUILD 재시도 큐  🟪🟪🟪🟪⬜⬜⬜⬜⬜⬜  2/5 slices  ✅
🚀 에이전트 1개 · dev-builder 3m11s · 테스트 작성 중

💠 DEV FINISH 재시도 큐  ✅  PR 검사 기다리는 중
🚀 에이전트 2개 · dev-reviewer 40s · dev-researcher 12s
```

도는 에이전트도 단계도 없으면 아무것도 그리지 않아요. 표시만 하는 mod라는 약속(SPEC-20261228-agent-progress, REQ-10)은 그대로예요.

## Requirements

- REQ-1: While the option `agent_line` is on and at least one agent of the session is `pending`, `running` or `waiting`, the mod shall draw one line above the prompt with the number of those agents and, newest first, the short name and elapsed time of up to three of them.
- REQ-2: While exactly one such agent exists, the mod shall add its current label at the end of the line.
- REQ-3: While more than three such agents exist, the mod shall end the line with `+<n>` for the ones it does not name.
- REQ-4: The mod shall draw the agent line without regard to the stage line, also when no stage is recorded and when the Nexus status line is installed.
- REQ-5: When an agent starts or ends, the mod shall show the new line within 5 seconds.
- REQ-6 (REQ-5): IF the agent list cannot be read, THEN the mod shall draw no agent line, keep drawing the stage line and report no error.
- REQ-7: The mod shall draw the state file's note at the end of the stage line, and nothing in its place when the note is empty.
- REQ-8: The mod shall clean every agent name, label and note as REQ-2 of SPEC-20261228-agent-progress says, and write its own words in `language.conversation`.
- REQ-9: The mod shall add `$.agent.list` as its only new engine call and no new hook.
- REQ-10: The plugin manifest shall declare `agent_line` as a boolean option that is on by default.
- REQ-11: The `dev` pack's session state table shall tell the session to record a note while it waits for pull request checks after a commit, and to clear the state when the wait ends.
- REQ-12: Where Nexus runs as a Claude Code plugin, the setup workflow shall offer the status line only when the user asks for it, and name the line above the prompt instead.

## Acceptance

- AC-1 (REQ-1, REQ-2): One running `nexus:dev-builder` started 191 s ago gives `🚀 에이전트 1개 · dev-builder 3m11s · <label>` in Korean; two give both names, the newer first, and no label; `completed`, `failed`, `killed` and `idle` agents are neither counted nor named; with `agent_line` off nothing is drawn.
  verify: `claude plugin test . && scripts/run-tests --only progress-format`
- AC-2 (REQ-3): Three agents give no `+`, and five give three names and `+2`.
  verify: `scripts/run-tests --only progress-format`
- AC-3 (REQ-4): The agent line is drawn with no state file, and with a `settings.local.json` that holds the Nexus status line, where the stage line is not; with a valid state file both are drawn, the stage line first.
  verify: `claude plugin test .`
- AC-4 (REQ-5): After an agent is added to the list and the clock moves 5 seconds the line counts it; after it ends and 5 more seconds pass the line is gone.
  verify: `claude plugin test .`
- AC-5 (REQ-6): With an agent list that rejects, the stage line is still drawn, no agent line is, and no hook fails.
  verify: `claude plugin test .`
- AC-6 (REQ-7): A state file with the note `PR 검사 기다리는 중` draws it last on the stage line; an empty note leaves the line exactly as 1.12.0 draws it.
  verify: `claude plugin test . && scripts/run-tests --only progress-format`
- AC-7 (REQ-8): A name, a label and a note holding ESC, C1 controls and line breaks are drawn on one line without them; `ko`, `ja` and `en` give three different count words.
  verify: `scripts/run-tests --only progress-format`
- AC-8 (REQ-9, REQ-10): The hooks and calls `claude plugin validate` lists equal the 1.12.0 allowlist plus `$.agent.list`, and the manifest declares `agent_line` with `default: true`.
  verify: `scripts/run-tests --only progress-mod && claude plugin validate .`
- AC-9 (REQ-11, REQ-12): A test reads `skills/nexus-dev/SKILL.md` and finds the row with `--note` for the wait and its `clear`; it reads step 9 of `skills/nexus/workflows/setup.md` and finds the plugin-install rule that offers the status line only on request. Removing either text from a copy fails the test.
  verify: `scripts/run-tests --only progress-docs`

## Scope

- write: `hooks/progress/**`, `.claude-plugin/plugin.json` (only `userConfig`), `tests/progress*.test.mts`, `tests/progress*.test.tsx`, `skills/nexus-dev/SKILL.md` (Session state), `skills/nexus/workflows/setup.md` (step 9), `skills/nexus/references/state.md`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `CHANGELOG.md`
- read-only: `hooks/hooks.json`, `hooks/claude.json`, `skills/nexus/scripts/**`, `tests/helpers/**`
- forbidden: `skills/nexus/scripts/guard.mjs`, the `version` of `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`, `.nexus/**`, `CLAUDE.md`, `AGENTS.md`, `~/.claude/**`

## Risks

- 겹침: 입력창 아래의 에이전트 줄과 이름, 시간이 겹쳐요. 위 줄은 "지금 무엇이 도는지"만 한 줄로 줄이고, 모델과 토큰은 아래 줄에만 둬요. 거슬리면 `agent_line`을 꺼요.
- 접힘: 사용자가 `[-]`를 누르거나 `ctrl+x ctrl+a`를 치면 두 줄이 모두 접혀요. Claude Code의 기능이라 mod가 막지 않아요. README에 다시 펴는 키를 적어요.
- 높이: 줄이 한 줄 늘어 대화가 그만큼 밀려요. 에이전트가 시작하고 끝날 때 화면이 한 줄 움직여요.
- 메모가 남음: 세션이 기다리다 끊기면 메모가 최대 12시간 남아요. 단계 줄과 같은 만료를 따라요.
- 구버전: `$.agent.list`가 어느 버전부터 있는지는 확인하지 못했어요. 없거나 거절하면 에이전트 줄만 빠져요(REQ-6). 목록의 `idle`, `waiting` 상태는 2.1.289에 들어와서, 그 전 버전에서는 쉬는 팀원을 도는 것으로 셀 수 있어요(시험하지 않았어요).
- 남는 줄: 터미널 창을 따로 쓰는 팀원은 창이 닫혀도 Claude Code가 `running`으로 알려 줘서 줄에 남을 수 있어요.
- 5초마다 에이전트 목록을 한 번 더 읽어요. 목록은 Claude Code가 메모리에 가진 값이라 모델 호출이나 토큰은 없어요.
- 공개 저장소의 매니페스트에 옵션이 하나 늘어요(공개 인터페이스). 기본값이 있어요.
- Rollback: 이 변경의 커밋을 되돌려요. 사용자는 업데이트 전에도 `/config`에서 `agent_line`을 끌 수 있어요.
- Irreversible: 없어요. 저장하는 데이터가 없어요.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 할 일이 없을 때 | 숨기기 / `대기 중` 한 줄을 늘 보이기 | 숨기기. 늘 같은 줄은 곧 보지 않게 되고 화면만 차지해요. 줄이 있으면 무언가 돌고 있다는 뜻이 돼요 | `대기 중` 줄을 그려요 |
| 보여 주는 자리 | 입력창 위 / 대화 옆 창(`Pane`) | 입력창 위. 창은 터미널이 넓어야 저절로 열리고 대화 폭을 줄여요 | `Pane`을 따로 만들어요 |
| 백그라운드 명령 | 명령을 직접 읽기 / 메모로 적기 | 메모. Claude Code에는 도는 명령의 목록을 주는 호출이 없어요. 직접 읽으려면 도구 호출이나 대화 내용을 들여다봐야 해서 "표시만 한다"는 약속이 깨져요 | 목록 호출이 생기면 읽어요 |
| 상태 줄 | 없애기 / 요청할 때만 / 지금처럼 권하기 | 플러그인 설치에서는 요청할 때만. 입력창 위 줄이 같은 내용을 보여 주고, 설치하면 단계 줄이 숨겨져요. `npx skills` 설치에는 mod가 없으니 지금처럼 권해요 | step 9의 규칙을 되돌려요 |
| 옵션 | `stage_line`에 합치기 / `agent_line` 따로 | 따로. 단계만 보고 싶은 사람이 에이전트 줄만 끌 수 있어요 | 옵션을 합쳐요 |

## Non-goals

- 백그라운드 명령과 PR 검사의 상태를 mod가 직접 확인하지 않아요. 세션이 적은 메모만 보여 줘요.
- 단계 밖에서 메인 세션이 혼자 일하는 동안에는 그리지 않아요. Claude Code의 진행 표시(`✻ …`)가 이미 보여 줘요.
- 이미 설치된 Nexus 상태 줄을 지우거나 바꾸지 않아요.
- 접힌 줄을 mod가 다시 펴지 않아요.
- `dev` 밖의 팩에는 메모 규칙을 넣지 않아요.
- Codex에는 넣지 않아요. 버전도 올리지 않아요(릴리스 때만).

## Plan

1. `format.mts`: 에이전트 줄 만들기, 메모 읽기, 세 언어(REQ-1, REQ-2, REQ-3, REQ-7, REQ-8). 확인: AC-1, AC-2, AC-6, AC-7.
2. `register.tsx`와 옵션, 허용 목록: 목록 읽기, 두 줄 그리기(REQ-4, REQ-5, REQ-6, REQ-9, REQ-10). 확인: AC-3, AC-4, AC-5, AC-8.
3. `nexus-dev/SKILL.md`와 `setup.md` step 9(REQ-11, REQ-12). 확인: AC-9.
4. 문서와 CHANGELOG `## Unreleased`. 확인: 전체 검사, 실제 화면은 사용자가 봐요.

## Result

<!-- Written by build (sync). -->

- AC-1: met — `claude plugin test . && scripts/run-tests --only progress-format` exit 0
- AC-2: met — `scripts/run-tests --only progress-format` exit 0
- AC-3: met — `claude plugin test .` exit 0
- AC-4: met — `claude plugin test .` exit 0
- AC-5: met — `claude plugin test .` exit 0
- AC-6: met — `claude plugin test . && scripts/run-tests --only progress-format` exit 0
- AC-7: met — `scripts/run-tests --only progress-format` exit 0
- AC-8: met — `scripts/run-tests --only progress-mod && claude plugin validate .` exit 0
- AC-9: met — `scripts/run-tests --only progress-docs` exit 0

시험 수: 전체 3,511개(63개 파일), `claude plugin test .` 39개.

실제 화면(Claude Code 2.1.358, 임시 폴더의 시험용 세션): 단계 없이 에이전트 줄이 나왔고, 단계와 메모를 넣으면 두 줄이 되고, 에이전트가 끝나면 그 줄만, 단계를 지우면 나머지도 사라졌어요. 접힌 줄이 `ctrl+x ctrl+a`로 다시 열리는 것은 1.12.0을 쓰는 세션에서 봤어요.

해 보지 않은 것: 2.1.358보다 오래된 Claude Code, 창을 따로 쓰는 팀원, `dev` 세션이 PR 검사를 기다리며 스스로 메모를 적는 것.

리뷰: 막는 지적 없음. 막지 않는 지적 4건 중 3건을 고쳤어요(setup의 요청 경로, 지원 버전 표현, 남는 줄의 한계). `skills/nexus/SKILL.md`의 setup 설명은 쓰기 범위 밖이라, 사용자의 확인을 받고 README의 버전 표현과 함께 같은 PR의 다음 커밋에서 고쳤어요.

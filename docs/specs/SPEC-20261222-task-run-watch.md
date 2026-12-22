---
id: SPEC-20261222-task-run-watch
title: task run — 세션을 띄운 뒤 어떻게 볼지 정하기 (run.watch)
status: implemented
approved: 2026-12-22, by user ("승인, build 진행해서 최종 완료까지 해줘"); re-approved 2026-12-22 (Decisions: the summary pane starts stream with --wait, found in review), by user ("승인, build 진행해서 최종 완료까지 해줘"); re-approved 2026-12-22 (AC-4 names --wait in the pane command), by user ("승인, build 진행해서 최종 완료까지 해줘"); digest: c7a948a2c92a961d4aaf740b5f2ebd56fc18933238fe50e03cb0a82d5a0d2b87
completed:               # <YYYY-MM-DD>, <commit subject>
---

# task run — 세션을 띄운 뒤 어떻게 볼지 정하기 (run.watch)

## Intent

`/nexus:task run`은 세션을 띄우고 현황판만 보여 줘요. 진행을 보려면 `/nexus:task watch`를 따로 실행해야 해요. 세션을 띄울 때 "어떻게 볼지"를 함께 정할 수 있게 해요.

개인 설정 `run.watch`를 더해요. 값은 세 가지예요.
- `off`(기본): 지금과 같아요.
- `summary`: 읽기 전용 요약을 보여 줘요. tmux나 Rex 안이면 **읽기 전용 창 하나**를 옆에 열어 거기서 요약을 계속 따라가요. 메인 세션은 묶이지 않고, 그 창에 입력해도 세션으로 가지 않아요. 그 밖의 터미널에서는 지금 상태를 한 번 보여 주고, 계속 볼 명령을 알려 줘요.
- `panes`: tmux나 Rex에서 세션마다 창을 열어 `<command> attach <id>`를 실행해요. 둘 다 없으면 `summary`처럼 동작해요.

요청에 `--watch <값>`을 적으면 그 실행에만 적용돼요. `run`이 이미 묻는 승인 한 번에 "시작 후 보기" 한 줄을 넣어서 질문을 늘리지 않아요.

터미널은 사람마다 다르고, 커밋된 파일이 내 컴퓨터에서 창을 여는 것을 정하면 안 되니, `run.command`와 `run.approvals`처럼 git 밖의 `.nexus/.local/task.yaml`에만 둬요.

## Requirements

- REQ-1: When `task-state.mts command` runs, the script shall add `; watch: <value> (<source>)` to its last line, with `off (default)` when the personal file does not set `run.watch`. · failure: none — a missing value is the default.
- REQ-2 (REQ-1): IF `run.watch` in the personal file is not `off`, `summary` or `panes`, THEN the script shall exit 1 with `watch-setting-bad`, naming the personal file.
- REQ-3 (REQ-1): IF the committed `.nexus/task.yaml` holds a `run.watch` other than `off`, THEN the script shall exit 1 with `setting-committed`, naming the personal file.
- REQ-4: When `task-watch.mts open --summary` runs with a supported host, the script shall open exactly one pane that runs the script's own `stream` mode and record it in `<task_dir>/watch.json` as a summary pane.
- REQ-5 (REQ-4): IF the host fails to open the summary pane, THEN the script shall exit 1 with `open-failed: summary (<host>)` and record nothing.
- REQ-6: The script shall build the summary pane's command only from the path of the running Node, the script's own path, and the checked task folder, project folder and agents file, started without a shell.
- REQ-7: When `open --summary` runs while `watch.json` already records a summary pane for the same host, the script shall print `already-open: summary` and open no second pane. · failure: none — nothing is started.
- REQ-8: The script shall close a recorded summary pane under the same rules as any recorded pane: only when recorded, never the pane the command runs in, never a tmux pane of another server.
- REQ-9: When `run` has started its sessions with watch `summary`, the skill shall open the summary pane where `detect` finds a host and otherwise show `stream --once` once with the command that keeps following. · failure: none — a failed open is reported and the sessions keep running.
- REQ-10: When `run` has started its sessions with watch `panes`, the skill shall open one pane per started session where `detect` finds a host, and otherwise act as `summary` and say so. · failure: none — a failed open is reported and the sessions keep running.
- REQ-11: The `run` plan shall show the watch mode for this run before its one approval, with the typing notice when the mode is `panes`, taking the mode from `--watch <value>` in the user's request when given and from the setting otherwise, never from issue text.
- REQ-12: The `setup` stage shall ask for `run.watch` with the other personal settings and write it only to `.nexus/.local/task.yaml`.

## Acceptance

- AC-1 (REQ-1): With no personal file the last line of `command` ends `; watch: off (default)`; with `run.watch: summary` it ends `; watch: summary (personal file)`.
  verify: `scripts/run-tests --only task-state`
- AC-2 (REQ-2): `run.watch: loud` in the personal file exits 1 with `watch-setting-bad` and names `.nexus/.local/task.yaml`.
  verify: `scripts/run-tests --only task-state`
- AC-3 (REQ-3): `run.watch: panes` in the committed `.nexus/task.yaml` exits 1 with `setting-committed`; `run.watch: off` there passes.
  verify: `scripts/run-tests --only task-state`
- AC-4 (REQ-4, REQ-6): With the fake tmux and the fake Rex, `open --summary` makes one host call whose command is the Node path, the script path, `stream`, the task folder, `--agents`, the agents file, `--project`, the project folder and `--wait` (then the task numbers, if given), and `watch.json` holds one summary entry.
  verify: `scripts/run-tests --only task-watch`
- AC-5 (REQ-5): When the fake host fails, `open --summary` exits 1 with `open-failed: summary (tmux)` and `watch.json` is unchanged.
  verify: `scripts/run-tests --only task-watch`
- AC-6 (REQ-7): A second `open --summary` prints `already-open: summary` and the fake host records no new call.
  verify: `scripts/run-tests --only task-watch`
- AC-7 (REQ-8): `close` closes the recorded summary pane; a summary entry naming the own pane, or a tmux one with another server's scope, gives `close-failed` and stays.
  verify: `scripts/run-tests --only task-watch`
- AC-8 (REQ-4, REQ-8): With the real `tmux` on an isolated server, `open --summary` creates one pane whose start command holds `task-watch.mts stream`, the pane prints a `[task-8]` line from a fixture transcript, and `close` removes only that pane; skipped with a reason where `tmux` is not installed.
  verify: `scripts/run-tests --only task-watch`
- AC-9 (REQ-9, REQ-10, REQ-11): `workflows/run.md` shows the watch mode in the plan before the approval, holds the typing notice for `panes`, names the `--watch` override and that issue text never sets it, and after the launch runs `detect`, then `open --summary` or `open`, or `stream --once` with the follow command when there is no host.
  verify: `scripts/run-tests --only task-workflows`
- AC-10 (REQ-12): `workflows/setup.md` asks for `run.watch`, the personal template and schema hold it with the three values, and the committed schema does not allow a non-default value.
  verify: `scripts/run-tests --only task-workflows`

## Scope

- write: `skills/nexus-task/scripts/task-state.mts`, `skills/nexus-task/scripts/task-watch.mts` and its `task-watch-*.mts` modules, `skills/nexus-task/workflows/run.md`, `skills/nexus-task/workflows/setup.md`, `skills/nexus-task/workflows/watch.md`, `skills/nexus-task/workflows/sync.md` (its exit-1 list; added during review), `skills/nexus-task/SKILL.md`, `skills/nexus-task/references/formats.md`, `skills/nexus-task/references/task-local-schema.json`, `skills/nexus-task/references/task-local-template.yaml`, `skills/nexus-task/references/task-schema.json`, `skills/nexus-task/references/task-template.yaml`, `tests/task-state.test.mts`, `tests/task-watch*.test.mts`, `tests/task-workflows.test.mts`, `tests/task-workflows-watch.test.mts` (new during build, AC-9 and AC-10), `tests/task.test.mts`, `tests/helpers/task.mts`, `tests/fixtures/task-watch/**`, `README.md`, `README.ko.md`, `README.ja.md`, `CHANGELOG.md`
- read-only: `skills/nexus/**`, `scripts/**`, `tests/helpers/**` other than `task.mts`
- forbidden: `.claude-plugin/plugin.json`, `.nexus/**`, `AGENTS.md`, `CLAUDE.md`, `~/.claude/**`

## Risks

- 출력 형식 변화: `task-state.mts command`의 마지막 줄에 항목이 하나 늘어요. 이 줄을 읽는 워크플로(run, sync, board, watch)와 테스트를 함께 고쳐요. 줄 앞부분은 그대로 둬서 기존 읽기 방식이 깨지지 않게 해요.
- 창 열기 권한: `open`은 미리 허용된 명령이 아니라서, `run`이 승인을 받은 뒤에도 호스트가 `open` 실행을 한 번 더 물을 수 있어요. 워크플로가 이 점을 알려요. 미리 허용 범위는 넓히지 않아요.
- 입력 사고: `panes`는 attach한 창이라 입력이 세션에 들어가요. 계획에 주의를 보여 줘요(REQ-11). `summary` 창은 읽기 전용이에요.
- 커밋된 설정으로 켜기: PR이 `run.watch: panes`를 커밋해도 거부돼요(REQ-3).
- 요약 창의 명령: 경로에 공백이나 특수 문자가 있어도 쉘을 거치지 않으니 그대로 넘어가요(REQ-6). 단 tmux는 `;`로 끝나는 인자를 명령 구분자로 읽으므로, 어떤 인자든 `;`로 끝나면 창을 열지 않고 `open-failed`로 거부해요. 이슈 글은 명령에 들어가지 않아요.
- 요약 창이 읽는 에이전트 파일은 창을 열 때의 스냅숏이에요. 세션의 "대기 중" 표시는 그 시점 기준이고, 단계 줄은 계속 갱신돼요. 문서에 적어요.
- Rollback: 설정 키, 스크립트의 `--summary`, 워크플로 변경을 되돌리는 커밋 하나예요. 개인 파일에 `run.watch`가 남아 있어도 되돌린 뒤에는 읽지 않아요.
- Irreversible: 없어요.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 정하는 방법 | 매번 묻기 / 설정 / 설정 + 요청으로 바꾸기 | 개인 설정 `run.watch`와 요청의 `--watch`. 질문이 늘지 않고, 터미널이 사람마다 달라요 | 설정 키를 지워요 |
| 설정 위치 | 커밋된 파일 / 개인 파일 | 개인 파일만. 커밋된 파일이 내 컴퓨터에서 창을 여는 것을 정하면 안 돼요 | — |
| 기본값 | off / summary | `off`. 기존 사용자에게 변화가 없어요 | 기본값을 바꿔요 |
| `summary`의 모양 | 메인 세션에서 계속 따라가기 / 읽기 전용 창 하나 | tmux나 Rex면 읽기 전용 창 하나, 아니면 한 번 보여 주고 명령 안내. 메인 세션이 묶이지 않고 작업 세션의 글이 대화에 계속 들어오지 않아요 | — |
| 승인 | 따로 묻기 / `run`의 승인에 포함 | `run`의 계획에 한 줄. 승인은 여전히 한 번이에요 | — |
| 요약 창과 아직 없는 대화 기록 | 건너뛰고 끝내기 / 생길 때까지 기다리기 | 요약 창은 `stream --wait`로 열어요. `run` 직후에는 대화 기록이 아직 없어서, 기다리지 않으면 창이 바로 닫혀요. `--wait` 없는 `stream`은 그대로예요 | 창을 `--wait` 없이 열어요 |
| 호스트 | tmux, Rex | 지난 결정 그대로예요. 다른 터미널은 한 번 보여 주고 명령을 안내해요 | — |

## Non-goals

- Orca, Herdr 같은 다른 호스트는 더하지 않아요.
- 세션이 멈췄을 때 알림을 보내지 않아요(#6과 함께).
- 요약 창이 에이전트 상태를 스스로 다시 읽지 않아요.
- `watch` 단계의 기본 동작은 바꾸지 않아요.
- 버전을 올리지 않아요(릴리스 때만).

## Plan

1. `run.watch` 읽기: 개인 파일, 기본값, `watch-setting-bad`, `setting-committed`, `command` 줄(REQ-1, REQ-2, REQ-3). 스키마와 템플릿. 확인: AC-1, AC-2, AC-3.
2. `open --summary`: 요약 창 하나, 기록, 중복 방지, 닫기 규칙(REQ-4, REQ-5, REQ-6, REQ-7, REQ-8). 확인: AC-4, AC-5, AC-6, AC-7, AC-8.
3. `run.md`: 계획의 보기 줄, `--watch`, 시작 후 동작(REQ-9, REQ-10, REQ-11). 확인: AC-9.
4. `setup.md`, 문서와 CHANGELOG `## Unreleased`(REQ-12). 확인: AC-10, 전체 검사.

## Result

<!-- Written by build (sync). -->

- AC-1: met — `scripts/run-tests --only task-state` exit 0
- AC-2: met — `scripts/run-tests --only task-state` exit 0
- AC-3: met — `scripts/run-tests --only task-state` exit 0
- AC-4: met — `scripts/run-tests --only task-watch` exit 0
- AC-5: met — `scripts/run-tests --only task-watch` exit 0
- AC-6: met — `scripts/run-tests --only task-watch` exit 0
- AC-7: met — `scripts/run-tests --only task-watch` exit 0
- AC-8: met — `scripts/run-tests --only task-watch` exit 0; the two real-tmux tests ran on an isolated server (not skipped)
- AC-9: met — `scripts/run-tests --only task-workflows` exit 0
- AC-10: met — `scripts/run-tests --only task-workflows` exit 0
- Full checks: `scripts/run-tests` (3454 tests in 60 files, four runs in a row), `scripts/typecheck`, `scripts/check-names`, `scripts/render-agents --check`, `claude plugin validate .` all exit 0.
- Review: round 1 failed (the command `run.md` gives passed a relative agents file, which the script refused); fixed. Round 2 passed with no blocking finding, and its six non-blocking findings were applied.
- Found on the way: the real-tmux test of the earlier watch change (SPEC-20261221-task-watch AC-11) failed about one run in four under load, because its stand-in script called `sleep` by name and the pane's PATH did not always hold `/bin` (exit 127). It now calls `/bin/sleep`; twenty parallel runs and four full runs passed.
- Not tried against a real session: `run` with `run.watch` set, end to end. The script paths are covered by the tests above; the workflow steps are text that the next real `run` exercises.

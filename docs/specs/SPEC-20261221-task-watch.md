---
id: SPEC-20261221-task-watch
title: task watch — 돌고 있는 작업 세션을 한눈에 보기
status: implemented
approved: 2026-12-21, by user ("승인, 그대로 진행해서 최종 완료까지 해줘"); re-approved 2026-12-21 (hosts cut to tmux and Rex, Orca and hc left for a later change; REQ-4, REQ-10, AC-4, AC-5, AC-9, AC-11), by user ("요약 모드 + tmux + Rex로 진행해줘"); digest: 432eb75d2b546221b45dd31ef338aeb6cd730e85bcc5e4bd9a703b042baf53d7
completed:               # <YYYY-MM-DD>, <commit subject>
---

# task watch — 돌고 있는 작업 세션을 한눈에 보기

## Intent

`/nexus:task run`이 띄운 백그라운드 세션은 지금 하나씩 `claude attach <id>`로 열어야만 볼 수 있어요(이슈 #14). 새 단계 `/nexus:task watch [번호…]`를 더해서 돌고 있는 세션을 한눈에 보게 해요.

방식은 두 가지예요.
- **요약 모드(`stream`, 기본):** 세션들의 대화 기록 파일을 따라가며, 세션 이름을 앞에 붙여 한 줄씩 지금 터미널에 출력해요. 읽기 전용이라 입력이 세션으로 가지 않고, 어느 터미널에서나 돌아가요.
- **창 모드(`panes`):** 사용자가 쓰는 도구가 지원하면 세션마다 창을 하나 열고 `<command> attach <id>`를 실행해요. 지원 도구는 tmux와 Rex예요. 연 창은 기록해 두었다가 그것만 닫아요.

2026-12-21에 이 맥에서 확인한 것: tmux 3.7, Rex 1.0.1(`rex split … -- <cmd>`, `rex api call block.close`). Orca와 Herdr Core(`hc`)는 리뷰 두 번에서 문제가 여럿 나왔고 실제 도구로 확인하지 못해서 이번에는 빼고, 실제로 열어 보며 확인한 뒤 다음 변경에서 다뤄요. 맥 터미널, 윈도우 터미널, Warp, iTerm2도 넣지 않아요. 이 도구들에서는 요약 모드를 써요.

## Requirements

- REQ-1: When `task-watch.mts stream` runs, the script shall follow the transcript file of each chosen running task session and print one line per step, prefixed with the task name, without writing to any session or file. · failure: none — a session whose transcript is missing is covered by REQ-2.
- REQ-2 (REQ-1): IF a chosen task has no running session or its transcript file does not exist, THEN the script shall print one `skipped: task-<number> (<reason>)` line and continue with the other tasks.
- REQ-3: The script shall print at most 200 characters of a step on one line, with control characters removed, so that text from an issue or a tool cannot move the cursor or draw over other lines.
- REQ-4: When `task-watch.mts detect` runs, the script shall print the host it would use (`tmux`, `rex` or `stream`) and the evidence it used, without starting a server or an application, choosing `stream` whenever no supported host is found. · failure: none — `stream` is the fallback.
- REQ-5: When `task-watch.mts open` runs with a supported host, the script shall open one pane or terminal per chosen running session that runs `<command> attach <id>` and record each opened pane in `<task_dir>/watch.json`.
- REQ-6 (REQ-5): IF the host's command fails for a session, THEN the script shall report `open-failed: task-<number> (<host>)`, keep the panes already opened and recorded, and exit 1.
- REQ-7: When `task-watch.mts close` runs, the script shall close only the panes recorded in `<task_dir>/watch.json` and remove each closed entry from that file.
- REQ-8 (REQ-7): IF a recorded pane no longer exists or the host refuses to close it, THEN the script shall report it as `gone` or `close-failed`, remove a `gone` entry, and leave every pane that is not recorded untouched.
- REQ-9: The script shall refuse, with `id-bad` or `command-bad` and exit 1, a session id or a command that does not match its fixed pattern before it is placed in any host command.
- REQ-13: The script shall start every host program through `execFile` with an argument array, never through a shell.
- REQ-10: When `task-watch.mts close` meets a recorded pane that is the pane the command runs in, or a tmux pane recorded for another tmux server, the script shall refuse it with `close-failed` and keep the entry. · failure: none — refusing is the outcome.
- REQ-11: When the `watch` stage opens panes, the skill shall tell the user that typing into an attached pane goes straight into that session and name the tasks that run with `run.approvals: autonomous`. · failure: none — the notice is text shown before the panes open; `stream` needs none.
- REQ-12: The `watch` stage shall read the command and the approvals mode through `task-state.mts command` as the other stages do, without writing to the tracker, a task record or a session.

## Acceptance

- AC-1 (REQ-1, REQ-3): With two fixture transcripts, `stream --once` prints each step on one line prefixed `[task-8]` or `[task-9]`, a 500-character step is cut to 200, and a step holding an escape sequence prints without the escape byte.
  verify: `scripts/run-tests --only task-watch`
- AC-2 (REQ-2): A task with no session and a task whose transcript is missing each give one `skipped:` line, and the third task's lines still print with exit 0.
  verify: `scripts/run-tests --only task-watch`
- AC-3 (REQ-1): The fixture transcripts and every file under the test's task folder are byte-for-byte unchanged after `stream --once`.
  verify: `scripts/run-tests --only task-watch`
- AC-4 (REQ-4): `detect` prints `tmux` with `TMUX` set and a fake `tmux` on `PATH`, `rex` with a fake `rex` whose `whoami` answers (called with `--autostart=false`), and `stream` with an empty `PATH`.
  verify: `scripts/run-tests --only task-watch`
- AC-5 (REQ-5, REQ-13): For each of the two hosts, with a fake host program that records its arguments, `open` starts one pane per running session whose command is exactly `<command> attach <id>`, and `watch.json` lists each one with host, task and pane id.
  verify: `scripts/run-tests --only task-watch`
- AC-6 (REQ-6): When the fake host fails on the second session, the script exits 1 with `open-failed: task-9 (tmux)` and `watch.json` still lists the first pane.
  verify: `scripts/run-tests --only task-watch`
- AC-7 (REQ-7, REQ-8): `close` calls the fake host only for the recorded pane ids; a pane the fake reports as missing is reported `gone` and removed; a pane id not in `watch.json` is never passed to the host.
  verify: `scripts/run-tests --only task-watch`
- AC-8 (REQ-9, REQ-13): A session id holding `;`, a space, `$(` or a quote exits 1 with `id-bad` and the fake host records no call; a command refused by the `task-state.mts command` rules exits 1 with `command-bad`; the script's source holds no `shell: true` and no `exec(` call (REQ-13).
  verify: `scripts/run-tests --only task-watch`
- AC-9 (REQ-10): A `watch.json` entry naming the own pane (`$TMUX_PANE`, the `rex whoami` block) or a tmux entry with another server's scope gives `close-failed`, the fake host records no close call for it, and the entry stays.
  verify: `scripts/run-tests --only task-watch`
- AC-10 (REQ-11, REQ-12): `workflows/watch.md` holds the typing notice with the autonomous task names, reads the command through `task-state.mts command`, and names no `gh` write; `SKILL.md` routes `watch` to it.
  verify: `scripts/run-tests --only task-workflows`
- AC-11 (REQ-5, REQ-7): With the real `tmux` on an isolated server (`tmux -L <name>`), `open` creates one pane running the given command and `close` kills only that pane while a second pane of the test stays; the test is skipped with a reason where `tmux` is not installed.
  verify: `scripts/run-tests --only task-watch`

## Scope

- write: `skills/nexus-task/scripts/task-watch.mts` and modules beside it (`task-watch-*.mts`), `skills/nexus-task/workflows/watch.md`, `skills/nexus-task/SKILL.md`, `skills/nexus-task/references/formats.md`, `tests/task-watch.test.mts`, `tests/task-watch-detect.test.mts`, `tests/task-watch-panes.test.mts` (the test file split in three during build), `tests/task-workflows.test.mts`, `tests/fixtures/task-watch/**`, `tests/helpers/task.mts` (the route list; added during build), `skills/nexus/references/packs.md`, `packs.json` (description only), `README.md`, `README.ko.md`, `README.ja.md`, `CHANGELOG.md`
- read-only: `skills/nexus-task/scripts/task-state.mts`, `skills/nexus-task/workflows/run.md`, `skills/nexus/**`, `scripts/**`, `tests/helpers/**`
- forbidden: `.claude-plugin/plugin.json`, `.nexus/**`, `AGENTS.md`, `CLAUDE.md`, `~/.claude/**` (the transcripts are read, never written)

## Risks

- 입력 사고: attach한 창에 친 글은 그 세션에 바로 들어가요. `autonomous` 세션은 묻지 않고 실행하니 위험해요. 기본을 읽기 전용 요약 모드로 두고, 창을 열기 전에 알려요(REQ-11).
- 남의 창 닫기: 사용자의 다른 창을 닫으면 안 돼요. 기록 파일에 있는 것만 닫고(REQ-7, REQ-8), 자기 창과 다른 tmux 서버의 창은 거부해요(REQ-10).
- 명령 주입: tmux와 Rex 모두 명령을 인자 배열로 받아 쉘 없이 실행해요(Rex는 `--shell=none`). 그래도 세션 id와 명령은 고정 패턴을 통과한 것만 쓰고(REQ-9), 이슈 글이나 브랜치 이름은 명령에 넣지 않아요.
- 화면 깨짐: 대화 기록에는 이슈 글과 도구 출력이 섞여 있어요. 한 줄 200자로 자르고 제어 문자를 지워요(REQ-3).
- 개인정보: 요약 모드는 대화 기록의 일부를 사용자의 터미널에만 출력해요. 파일이나 외부 서비스로 보내지 않아요.
- 도구 변화: 두 도구의 명령이 바뀌면 `open-failed`로 드러나고, 요약 모드는 계속 돌아가요. 대화 기록 형식이 바뀌면 모르는 줄은 건너뛰어요.
- Rex: 메인 세션이 어느 창인지 알 수 없어서(2026-12-21 확인) 보이는 탭의 창 옆에 열어요. 워크플로가 이 점을 알려요.
- Rollback: 새 스크립트, 워크플로, 테스트와 `SKILL.md`의 경로 줄을 되돌리는 커밋 하나예요. 다른 단계는 이 단계에 의존하지 않아요.
- Irreversible: 없어요. 세션, 기록, 트래커를 바꾸지 않아요(REQ-12). 닫은 창은 `watch`를 다시 실행하면 열려요.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 기본 방식 | 창 / 요약 | 요약(`stream`). 어디서나 되고 읽기 전용이며 자동 테스트가 돼요 | 워크플로의 기본값을 바꿔요 |
| 지원 도구 | 여덟 가지 전부 / 네 가지 / 두 가지 | tmux와 Rex. tmux는 따로 떨어진 서버로 진짜 테스트가 되고, Rex는 이 맥에서 실제로 확인했어요. Orca와 `hc`는 실제 확인 뒤 다음 변경에서, 맥 터미널, 윈도우 터미널, Warp, iTerm2는 닫기나 자동 테스트가 안 돼서 뺐어요 | 어댑터를 더해요 |
| 구조 | 도구별 분기 / 어댑터 | 도구마다 `detect`, `open`, `close`만 구현하는 어댑터. Orca와 `hc`를 나중에 더하기 쉬워요 | — |
| 상태 판단 | 화면 긁기 / `claude agents --json` | `claude agents --json`과 작업 기록. 화면 긁기는 창 크기에 따라 깨져요 | — |
| 기록 위치 | 메모리 / 파일 | `<task_dir>/watch.json`. git 밖이고, 다른 세션에서도 닫을 수 있어요 | 파일을 지워요 |
| 묻지 않고 실행 | 스크립트 전체 / 읽기 전용 모드만 | `stream`과 `detect`만 미리 허용해요. `open`과 `close`는 프로그램을 띄우고 닫으니 호스트가 매번 물어요 | — |
| 알림 | 포함 / 제외 | 제외. #6(메인 세션에서 답하기)과 함께 다뤄요 | — |

## Non-goals

- 메인 세션에서 작업 세션의 질문에 답하지 않아요(#6).
- Orca나 Herdr로 세션을 처음부터 띄우지 않아요(#5). 이미 뜬 세션에 붙기만 해요.
- 세션이 멈추거나 끝났을 때 알림을 보내지 않아요.
- Orca, Herdr Core(`hc`), 맥 터미널, 윈도우 터미널, Warp, iTerm2 어댑터는 만들지 않아요.
- 버전을 올리지 않아요(릴리스 때만).

## Plan

1. `stream`: 대화 기록 읽기, 한 줄 요약, 자르기와 제어 문자 제거, `skipped`(REQ-1, REQ-2, REQ-3). 확인: AC-1, AC-2, AC-3.
2. 어댑터 틀과 `detect`, id·명령 검사(REQ-4, REQ-9). 확인: AC-4, AC-8.
3. tmux와 Rex 어댑터의 `open`, `close`, `watch.json`(REQ-5, REQ-6, REQ-7, REQ-8). 확인: AC-5, AC-6, AC-7.
4. 자기 창과 다른 서버의 창 거부, 진짜 tmux 테스트(REQ-10). 확인: AC-9, AC-11.
5. `workflows/watch.md`, `SKILL.md` 경로, 문서와 CHANGELOG `## Unreleased`(REQ-11, REQ-12). 확인: AC-10, 전체 검사.

## Result

<!-- Written by build (sync). -->

- AC-1: met — `scripts/run-tests --only task-watch` exit 0
- AC-2: met — `scripts/run-tests --only task-watch` exit 0
- AC-3: met — `scripts/run-tests --only task-watch` exit 0
- AC-4: met — `scripts/run-tests --only task-watch` exit 0
- AC-5: met — `scripts/run-tests --only task-watch` exit 0
- AC-6: met — `scripts/run-tests --only task-watch` exit 0
- AC-7: met — `scripts/run-tests --only task-watch` exit 0
- AC-8: met — `scripts/run-tests --only task-watch` exit 0
- AC-9: met — `scripts/run-tests --only task-watch` exit 0
- AC-10: met — `scripts/run-tests --only task-workflows` exit 0
- AC-11: met — `scripts/run-tests --only task-watch` exit 0; the real tmux 3.7 test ran on an isolated server (not skipped)
- Full checks: `scripts/run-tests` (3385 tests in 56 files), `scripts/typecheck`, `scripts/check-names`, `scripts/render-agents --check`, `claude plugin validate .` all exit 0.
- Review: three rounds. Rounds 1 and 2 failed (the whole script was pre-allowed; `detect` could wake a host's server) and were fixed; after the hosts were cut to tmux and Rex, round 3 passed with no blocking finding, and its non-blocking findings were applied except the narrow three-way race in taking over a stale lock.
- Rex was checked by hand on 2026-12-21 (Rex 1.0.1): `detect` answered `rex`, `open --host rex` opened one pane that ran `<command> attach <id>` without a shell, and `close` closed that pane and emptied `watch.json`.
- Left for a later change: Orca and Herdr Core hosts (kept on a local branch), after each is tried against the real tool.

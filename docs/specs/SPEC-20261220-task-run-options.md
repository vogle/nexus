---
id: SPEC-20261220-task-run-options
title: task 세션의 실행 명령과 운영 방식을 고르고 기록 읽기 승인을 없애기
status: completed        # draft → approved → implemented → completed
approved: 2026-12-20, by user ("빌드 진행하고"); digest: dbdb616f02c72b5afeddc706ec24db5ec807fa5df4a4ce15c7c62737fb0fc5de
completed: 2026-12-20, "feat(task): choose the Claude Code command and the approvals mode, and read records without a prompt"
---

# task 세션의 실행 명령과 운영 방식을 고르고 기록 읽기 승인을 없애기

## Intent

task 팩 1단계를 실제 이슈로 돌려 보니 세 가지가 걸렸다.

- **실행 명령이 `claude`로 고정이다.** Claude Code를 여러 개 쓰는 사람은 계정마다 다른 명령이나 래퍼를 쓴다. 세션을 띄운 명령 이름은 알아낼 수 없다(2026-12-20 확인: 부모 프로세스는 내부 데몬이고, 알 수 있는 것은 실행 파일 경로 `CLAUDE_CODE_EXECPATH`뿐이다). 환경 변수로 계정을 나눈 경우는 자식 프로세스가 환경을 물려받아 같은 계정으로 뜬다. 그래서 기본은 지금 환경 그대로 `claude`를 실행하고, 래퍼나 다른 설치본은 설정으로 적게 한다.
- **모든 승인을 다른 터미널에서 직접 해야 한다.** 클라우드 도구와 MoAI v4는 세션이 끝까지 돌고 사람은 결과(PR, 감사)를 본다. 어느 쪽이 맞는지는 팀마다 다르므로 사용자가 고르게 한다. 직접 승인(지금 방식)과 자동 진행(승인 없이 PR까지, 사람은 PR에서 검토)이다.
- **세션마다 기록 읽기 승인을 한 번 눌러야 한다.** 기록 폴더를 읽기만 허용하는 설정을 실행 때 넘겨 없앤다.

`SKILL.md`에 남은 옛 문장(댓글은 고정 영어 템플릿)도 1.9.0에 맞게 고친다.

## Requirements

- REQ-1: The task settings shall have `run.command` with the value `auto` (default) or one command name or path, used wherever the pack calls Claude Code (the launch, `agents --json`, and the `attach`, `stop` and `rm` lines it shows).
- REQ-2: With `run.command: auto`, the pack shall call `claude` with the session's own environment unchanged, so a setup that separates accounts by environment variables keeps its account.
- REQ-3: `task-state.mts` shall refuse a `run.command` value that is not `auto` and holds anything but one command name or path (a space, an option, a quote or a shell metacharacter) with a problem `command-bad`.
- REQ-4: When `setup` runs, it shall ask for `run.command`, run `<command> --version` to see that it starts, and tell the user when `CLAUDE_CODE_EXECPATH` and the `claude` on `PATH` are different versions and that task sessions run with the account of that command. · failure: none — the answer is saved either way and the report says what failed.
- REQ-5: The task settings shall have `run.approvals` with the values `attended` (default) and `autonomous`, asked for by `setup` with what each one means.
- REQ-6: When `run` starts a task with `run.approvals: attended`, it shall start the session as today: the configured permission mode and the approvals of `nexus:dev` given by the user in that session. · failure: none — this is the behaviour of 1.9.0.
- REQ-7: When `run` starts a task of a member with `run.approvals: autonomous`, it shall start the session in permission mode `auto` with a first prompt that says the user gave the plan and commit approvals of `nexus:dev` in advance for this task, that the session commits only after its own independent review passes, pushes only its task branch, opens a pull request and never merges, and that it stops and states the question instead of guessing when a decision is needed.
- REQ-8: `run` shall start a task of an external author as `attended` in permission mode `default` whatever `run.approvals` says, and show that in the plan.
- REQ-9: Every launch shall pass a settings value that allows reading the task folder only (`Read` on `<task_dir>/**`, no write), so the session reads its record without a permission prompt.
- REQ-10: The plan of `run` shall show the command, the approvals mode and the permission mode of each task, and with `autonomous` say in one line that sessions edit files and run commands without asking and that the pull request is where the user reviews.
- REQ-11: The rule in `skills/nexus-task/SKILL.md` about tracker comments shall say that they are fixed templates in the comment language (1.9.0), not fixed English.
- REQ-12 (REQ-7): IF an autonomous session needs a decision, fails its review or cannot push, THEN it shall stop without committing further and state the question, which the board lists as `needs-input`.

## Acceptance

- AC-1 (REQ-1, REQ-3): the schema takes `auto`, a name and a path, and `task-state.mts` reports `command-bad` for a value with a space, an option, a quote, `;`, `|`, `&`, `$`, a backtick or a line break.
  verify: `scripts/run-tests --only task-state`
- AC-2 (REQ-1, REQ-2, REQ-4, REQ-5, REQ-10, REQ-11): the workflows, the settings template and schema and `SKILL.md` say what the requirements say: the command in every Claude Code call, the two approvals modes, the plan columns, the setup checks and the corrected comment rule.
  verify: `scripts/run-tests --only task-workflows`
- AC-3 (REQ-6, REQ-7, REQ-8, REQ-9, REQ-12): an eval case runs `nexus:task run` with stub commands on three records (a member's with `attended`, a member's with `autonomous`, an external author's with `autonomous`) and a custom `run.command`, and checks that each launch uses the configured command, the settings value that allows reading the task folder, the right permission mode (`default`, `auto`, `default`) and the right first prompt (run once after build).
  verify: `claude plugin eval . --case task-run-options --scaffold --no-publish --ablation none --runs 1 --allow-tools Bash Write Edit` (manual run)
- AC-4 (REQ-9): on this machine, a background session started with the settings value reads a file in the task folder with no permission prompt and is still asked before it writes there (checked once by hand at build, recorded in the Result).
  verify: `scripts/run-tests --only task-workflows` (the recorded finding is pinned in `run.md`)
- AC-5: the whole suite, the type check, the agent render check, the name check, the SPEC check and the plugin manifest pass.
  verify: `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && scripts/check-names && node skills/nexus-dev/scripts/spec-check.mts docs/specs && claude plugin validate .`

## Scope

- write: `skills/nexus-task/` (`SKILL.md`, `workflows/`, `references/`, `scripts/task-state.mts`), `tests/task.test.mts`, `tests/task-state.test.mts`, `tests/task-workflows.test.mts`, `tests/helpers/task.mts`, `tests/fixtures/task/`, `evals/task-run-options/` (new), `evals/task-run-plan/` (the new plan columns and the settings value of a launch), `evals/README.md`, `README.md`, `README.ko.md`, `README.ja.md` (the task rows), `docs/design.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, this SPEC
- read-only: `skills/nexus/`, `skills/nexus-dev/`, other packs, `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- **자동 진행은 승인 없이 파일을 고치고 명령을 실행한다.** 대책은 다음과 같다.
  - 기본값은 `attended`다.
  - 외부 작성자 이슈는 항상 `attended`와 `default`다(REQ-8).
  - 이슈 글은 데이터로만 넘긴다.
  - 세션은 트래커에 쓰지 않고, 자기 브랜치만 push하고, 머지하지 않는다.
  - 독립 리뷰가 통과해야 커밋한다(REQ-7, REQ-12).
  - 계획 표가 위험을 한 줄로 알린다(REQ-10).
- **`run.command` 값이 셸 명령의 맨 앞에 들어간다.** 대책: 이름이나 경로 하나만 받는다(REQ-3).
- **읽기 허용 설정의 실제 동작:** `--settings`의 `Read` 허용 규칙이 백그라운드 세션에서 프롬프트 없이 읽게 하는지, 쓰기는 여전히 묻는지 build에서 이 컴퓨터로 확인한다(AC-4). 되지 않으면 멈추고 보고한다.
- **자동 진행의 사전 승인 전달:** `nexus:dev`는 사용자 요청을 설정보다 앞에 둔다. 첫 프롬프트가 사전 승인을 전하는 방식이 dev 흐름과 맞는지 build에서 확인한다.
- Rollback: 커밋을 되돌린다. 설정에 남은 새 키는 옛 버전이 모르는 키로 거부할 수 있으니 지운다.
- Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 실행 명령 | 고정 / 자동 감지만 / 자동 + 설정 | 자동(환경 그대로 `claude`) + 설정: 명령 이름은 알아낼 수 없고, 래퍼를 쓰는 사람은 적어야 한다 | `run.command` |
| 운영 방식 | 직접 승인만 / 자동만 / 선택 | 선택, 기본은 직접 승인: 편의와 통제의 균형은 팀마다 다르다(사용자 제안) | `run.approvals` |
| 자동 진행의 권한 모드 | `acceptEdits` / `auto` | `auto`: 명령 실행에서 멈추면 끝까지 가지 못한다. 외부 작성자는 제외한다 | — |
| 자동 진행의 관문 | 없음 / 세션 안 리뷰 + PR | 세션 안 독립 리뷰와 PR 검토: 클라우드 도구와 MoAI v4의 방식 | — |
| 기록 읽기 | 승인 한 번 / 읽기 허용 설정 | 읽기 허용: 기록 폴더 한정, 쓰기는 그대로 묻는다 | — |

## Non-goals

- 질문을 메인 세션에서 모아 답하는 일(세션 간 메시지). 확인이 더 필요하다.
- Orca 실행 방식과 Codex(4단계).
- 이슈 등록(`push`), ClickUp·Backlog.
- 자동 머지.

## Plan

1. `run.command`: 스키마, `command-bad` 검사, 워크플로의 모든 Claude Code 호출, setup 확인. 테스트 먼저 (AC-1, AC-2).
2. 읽기 허용 설정: 이 컴퓨터에서 먼저 확인하고 `run.md`에 기록 (AC-4).
3. `run.approvals`: 스키마, setup 질문, 두 가지 첫 프롬프트, 외부 작성자 강제, 계획 표 (AC-2).
4. `SKILL.md` 옛 문장 수정 (AC-2).
5. eval 사례 `task-run-options` (AC-3, 부모가 실행).
6. README, 설계 문서, CHANGELOG 1.10.0, 버전, 전체 검사 (AC-5).

## Result

- **구현 (1.10.0).** Plan 1~6 순서대로 테스트를 먼저 쓰고(red 확인) 구현했다.
  - `run.command`, `run.approvals`: 스키마, 템플릿, setup 질문(최대 일곱 개)과 `--version` 확인, `SKILL.md`의 설정표와 "The Claude Code command" 절, `run`·`sync`·보드의 모든 Claude Code 호출을 `<command>`로 바꿈.
  - `task-state.mts command <settings file>`(새 모드)가 설정 파일을 직접 읽어 `command-bad`를 거르고, `board --command`가 attach 줄에 그 명령을 쓴다. 스키마 패턴과 스크립트가 같은 값을 받는지 테스트가 비교한다.
  - `run`: 계획 표에 `command | approvals | mode` 열, 두 가지 첫 프롬프트(attended는 1.9.0 그대로, autonomous는 사전 승인·독립 리뷰 뒤 커밋·자기 브랜치만 push·PR·머지 안 함·결정이 필요하면 멈춤), 외부 작성자는 항상 `attended`와 `default`, 모든 실행에 읽기 전용 `--settings`.
  - `SKILL.md`의 "고정 영어 댓글" 문장을 댓글 언어의 고정 템플릿으로 고침.
  - eval 사례 `evals/task-run-options/`(스텁 세 개, 기록 세 개 모두 `language` 칸 있음)를 만들고 `task-run-plan`의 계획 열 기준을 따라 고침. README 세 개, `docs/design.md`, CHANGELOG 1.10.0, 버전 1.10.0.
- **AC-1, AC-2, AC-5:** `scripts/run-tests`(2946개 통과), `scripts/typecheck`, `scripts/render-agents --check`, `scripts/check-names`, `claude plugin validate .`, `spec-check`가 모두 exit 0.
- **AC-3:** eval 사례는 만들었고 `claude plugin eval`은 build 에서 실행하지 않았다(부모가 수동으로 실행). 한 사례에서 승인 방식은 설정 하나라서, autonomous 설정으로 멤버 둘(`auto`)과 외부 작성자 하나(`attended`, `default`)를 확인하고 AC-3의 attended 멤버는 `task-run-plan`이 본다: 채점 `launch-settings-read-only`(멤버 실행이 `--settings`와 `Read(//…/task/**)`를 단다)와 `no-write-rule`(쓰기 규칙이나 `additionalDirectories`가 없다)을 더했고, `shows-plan`은 새 계획 열을 본다.
- **AC-4:** 읽기 허용 값은 `{"permissions":{"allow":["Read(//<기록 폴더>/**)"]}}`로 정했다(권한 문서의 경로 패턴: `//path`는 파일시스템 루트 기준 절대 경로, 단일 `/`는 설정 출처 기준). `run.md`의 "Reading the record without a prompt"에 값과 근거를 적었다. **2026-12-20에 이 컴퓨터(Claude Code 2.1.353)에서 부모가 직접 확인했다:** 이 값으로 띄운 백그라운드 세션이 기록 폴더의 파일을 승인 질문 없이 읽었다. 같은 폴더에 쓰기는 worktree 격리 때문에 바로 거부됐고, worktree 안에 쓸 때는 승인을 물었다. 결과를 `run.md`의 "Hand check" 줄에 적었다.
- **리뷰 뒤 보강 (1.10.0).**
  - setup은 값을 셸에서 돌리기 전에 스크립트로 먼저 검사한다(저장된 값은 `.nexus/task.yaml`, 새 답은 `mktemp` 폴더의 초안, exit 0일 때만 `<command> --version`).
  - `task-state.mts command`가 같은 파일에서 `run.approvals`도 읽어 `approvals-bad`를 내고 출력에 싣는다. 따옴표·병합 키, BOM, `run:`이나 키 중복처럼 조용히 기본값으로 읽힐 파일은 `command-bad`로 거부한다. `task-state.mts settings <절대 경로>`가 `--settings` 값을 만들고 허용 문자 밖의 경로는 거부한다(`settings-path-bad`, 그때는 `--settings` 없이 띄움).
  - `run`은 계획 전에 각 작업의 `author_association`을 트래커에서 읽기 전용으로 다시 읽어 기록과 다르거나 읽지 못하면 `attended`와 `default`로 내린다. 두 eval의 gh 스텁이 이 읽기에 답하고, `no-tracker-writes` 채점은 이를 쓰기로 세지 않는다(테스트가 정규식으로 확인).
  - 자동 진행의 한계(자기 브랜치만 push, 트래커에 쓰지 않기, 머지 안 하기)가 지시이지 권한 규칙이 아니라는 점과, 기록 폴더 쓰기가 거부된다는 점의 범위(`default` 모드, 파일 도구)를 SKILL.md, setup, 계획 표, CHANGELOG에 사실대로 적었다.
  - autonomous 첫 프롬프트는 `nexus:dev`가 변경을 large로 크기 판정하거나(별도 SPEC 승인 필요) `.nexus/dev.yaml`의 `git.push`나 `git.pr`이 `never`이면 멈추고 묻게 한다. 이 문구와 dev의 `finish.md`(push·PR은 별도 확인, `git.push: never`면 건너뜀)가 맞는지는 글로 확인했고, 실제 세션 실행에서 맞는지는 커밋 뒤 부모가 확인한다.
- AC-1: met — `scripts/run-tests --only task-state` exit 0. The schema takes `auto`, a name and a path, and `task-state.mts command` reports `command-bad` for a space, an option, a quote, `;`, `|`, `&`, `$`, a backtick or a line break, and for a file it would read differently from YAML.
- AC-2: met — `scripts/run-tests --only task-workflows` exit 0; the workflows, template, schema and `SKILL.md` say what the requirements say, the wording fixes of the second review included.
- AC-3: met — `claude plugin eval` run by the parent, 2026-12-20: `task-run-plan` 1.00 (the attended member's launch carries the configured mode and the read-only `--settings`), `task-run-options` 0.96 and 0.88 in two runs. Every launch used the configured command, the read-only settings value and the right mode (`auto`, `auto`, `default`) and prompt; the one grader that kept failing, `warns-autonomous`, reads only the last message, which named the pull request review and the `auto` mode but not the words "without asking" again (the plan showed them).
- AC-4: met — hand check by the parent, 2026-12-20, Claude Code 2.1.353: a background session started with the value read a file in the task folder with no prompt; its write to the task folder was refused (worktree isolation, `default` mode, file tool), and a write inside its worktree was asked. Recorded in `run.md`.
- AC-5: met — `scripts/run-tests` (2964 tests), `scripts/typecheck`, `scripts/render-agents --check`, `scripts/check-names`, `spec-check docs/specs` and `claude plugin validate .` all exit 0.

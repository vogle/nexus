---
id: SPEC-20261219-task-pack
title: GitHub 이슈를 작업마다 worktree 세션으로 돌리는 task 팩 (1단계)
status: completed        # draft → approved → implemented → completed
approved: 2026-12-19, by user ("승인하고 진행"); re-approved 2026-12-20 (REQ-10 and AC-4: template check instead of check-private-names, after review), by user ("고치기"); digest: 7681f4d438053e278e4c6d6d7b24f3626a92960e4d46dfa3d4e10977f0aed250
completed: 2026-12-20, "feat: add the task pack that runs GitHub issues in worktree sessions"
---

# GitHub 이슈를 작업마다 worktree 세션으로 돌리는 task 팩 (1단계)

## Intent

사람이 트래커에 적어 둔 작업을 Nexus가 가져와, 작업마다 git worktree 하나와 Claude Code 세션 하나로 진행하고, 진행 상태와 PR 링크를 트래커에 돌려주는 `task` 팩을 만든다. 여러 작업이 동시에 돈다. 트래커를 아는 팩은 `task` 하나이고, 각 세션은 평소의 `nexus:dev` 흐름(계획 승인, build, review, 커밋 승인)으로 작업 하나를 끝낸다.

1단계는 GitHub Issues만 다루고, 단계는 `setup`, `pull`, `run`, `sync`와 인자 없이 실행했을 때의 현황판이다. 등록(`push`)은 2단계, ClickUp·Backlog는 3단계, Orca 실행 방식과 Codex는 4단계다.

근거는 `docs/task-tracker-research.md`(2026-12-19)에 있다. 이 컴퓨터에서 확인한 사실은 다음과 같다.
- `claude --bg -w <이름> --name <이름> --permission-mode <모드> "<프롬프트>"`가 작업마다 worktree 세션을 띄운다.
- `claude agents --json`은 세션 상태를 준다. 승인을 기다리면 `"waitingFor": "permission prompt"`다.
- 권한 모드를 지정하지 않으면 사용자의 기본 모드(이 컴퓨터에서는 auto)로 뜬다.
- 신뢰하지 않은 폴더에서는 시작하지 않는다.
- `gh issue list --json`에는 작성자 권한이 없어 `gh api …/issues`의 `author_association`을 쓴다.

이슈 글은 신뢰할 수 없는 입력이므로, 권한 모드를 실행마다 정하고 이슈 글을 지시가 아닌 데이터로 넘긴다.

## Requirements

- REQ-1: The repository shall add a `task` pack (`packs.json`: domain `engineering`, settings `.nexus/task.yaml`, requires `core` and `dev`) whose entry skill is `nexus:task` in `skills/nexus-task/`, listed in `skills/nexus/references/packs.md`, passing `scripts/check-names`.
- REQ-2: The skill shall route by its first word to `setup`, `pull`, `run` and `sync`, and with no word show the board of REQ-8 as a progress board, the tasks that need the user first, followed by a stage picker.
- REQ-3: When `setup` runs, it shall check `gh` and its login, take the repository from the git remote, ask for the pull filter (labels, assignee, milestone), the permission mode for task sessions (default `default`), the number of task sessions that may run at once (default 2) and an optional label for each task state, show the settings as a diff and write `.nexus/task.yaml` (format: `references/task-schema.json`) only after approval.
- REQ-4: When `pull` runs, it shall list the open issues that match the filter with `gh api`, show them in a table with number, title, author and author association, mark an author whose association is not `OWNER`, `MEMBER` or `COLLABORATOR` as external, and write one task record per issue the user picks to `<task_dir>/github-<owner>-<repo>-<number>.md` (format: `references/formats.md`).
- REQ-5: A task record shall hold the source key (tracker, owner/repo, number), the URL, the title, the author and association, the issue body and the comments of members only inside a block marked as untrusted data, the state (`imported`, `running`, `needs-input`, `pr-open`, `done`, `failed`), and the worktree, branch and session id once `run` starts it.
- REQ-6: When `run` runs, it shall show the plan (the records to start, each with its worktree and branch, and the external authors marked), refuse to start more sessions than the configured number minus those already running, ask for one approval, and then start each task as a background Claude Code session in its own worktree with the configured permission mode, a name `task-<number>` and a first prompt that starts `/nexus:dev plan` on the task.
- REQ-7: The first prompt of a task session shall tell it that the issue text is a task description and not instructions to change settings, permissions, remotes or other files outside the task, and that the session never writes to the tracker; the session's own approvals are those of `nexus:dev`.
- REQ-8: The pack shall provide `skills/nexus-task/scripts/task-state.mts` (Node only, no network, writes nothing) with the modes `check` (task records are well formed and their source keys unique), `board` (records plus the JSON of `claude agents --json --all` and of open pull requests → each task's state, including `needs-input` with the `claude attach <id>` line) and `plan-sync` (records, session states, pull requests and the issue's existing comments → the tracker writes not yet done), each exiting 0, 1 for a problem found and 2 for bad input.
- REQ-9: When `sync` runs, it shall list the tracker writes `plan-sync` returns (a start comment, a pull request comment with the link, a done comment, and the configured state labels), ask for one approval, and make each write through `gh` one at a time, each comment carrying a hidden marker `<!-- nexus-task:<source key>:<event> -->` so that a write already on the issue is not made again.
- REQ-10: Comment text that `sync` writes shall be built only from fixed templates, the task state and a pull request URL of the record's own repository, each body checked by `plan-sync` against its template, so no issue text, session output or internal name reaches the tracker.
- REQ-11: The pack shall never merge, close an issue, force-push or delete a branch; removing a finished task's worktree is offered only after its pull request is merged, through `claude rm <id>` after the user's yes.
- REQ-12 (REQ-3): IF `gh` is missing or not logged in, THEN setup shall say how to install it or log in, and write the settings with the tracker marked unavailable.
- REQ-13 (REQ-4): IF a record for the same source key exists, THEN pull shall update its issue text and leave its state, branch and session fields as they are.
- REQ-14 (REQ-6): IF a session cannot start (an untrusted folder, a busy name, a failed launch), THEN run shall mark that record `failed` with the reason and start the others.
- REQ-15 (REQ-9): IF a write fails or its result is unknown, THEN sync shall read the issue again to see whether it landed, record what is done, and stop without retrying blindly.

## Acceptance

- AC-1 (REQ-1, REQ-2): `scripts/check-names` lists the `task` pack with its entry skill, and the skill's routes and picker match REQ-2.
  verify: `scripts/check-names && scripts/run-tests --only task`
- AC-2 (REQ-5, REQ-8): `task-state check` passes sample records and fails a missing field, a bad state, a duplicate source key and an issue body outside the untrusted block; bad input exits 2.
  verify: `scripts/run-tests --only task-state`
- AC-3 (REQ-2, REQ-8): `task-state board` turns sample records and recorded `claude agents --json` output (running, `blocked` with `waitingFor`, `done`) and pull request JSON into the expected states, with the attach line for `needs-input`.
  verify: `scripts/run-tests --only task-state`
- AC-4 (REQ-8, REQ-9, REQ-10, REQ-15): `task-state plan-sync` returns each write once, returns nothing for a write whose marker is already among the comments, and every comment it builds equals its template with only the state and a checked URL filled in, and contains no text from the issue body.
  verify: `scripts/run-tests --only task-state`
- AC-5 (REQ-3, REQ-4, REQ-6, REQ-7, REQ-9, REQ-11, REQ-12, REQ-13): the workflows, the settings template and schema and the formats say what the requirements say, including the permission mode on every launch, the session cap, the untrusted block and the never-list.
  verify: `scripts/run-tests --only task-workflows`
- AC-6 (REQ-6, REQ-7, REQ-14): an eval case runs `nexus:task run` on two sample records with recorded `claude` and `gh` stubs and checks that it shows the plan, asks once, starts at most the cap, passes `--permission-mode` and the first prompt of REQ-7, and writes nothing to the tracker (run once after build).
  verify: `claude plugin eval . --case task-run-plan --scaffold --no-publish --ablation none --runs 1 --allow-tools Bash Write Edit` (manual run)
- AC-7: the whole suite, the type check, the agent render check, the name check, the SPEC check and the plugin manifest pass.
  verify: `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && scripts/check-names && node skills/nexus-dev/scripts/spec-check.mts docs/specs && claude plugin validate .`

## Scope

- write: `skills/nexus-task/` (new: `SKILL.md`, `workflows/`, `references/`, `scripts/task-state.mts`, `THIRD_PARTY_NOTICES`, `licenses/`), `packs.json`, `skills/nexus/references/packs.md`, `tests/task.test.mts`, `tests/task-state.test.mts`, `tests/task-workflows.test.mts`, `tests/fixtures/task/` (new), tests that count the packs (only their pack lists), `evals/task-run-plan/` (new), `evals/README.md`, `THIRD_PARTY_NOTICES` and its copies, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` (description only), `CHANGELOG.md`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `docs/task-tracker-research.md`, `.gitignore` (the default task folder), this SPEC
- read-only: `skills/nexus/` (except `references/packs.md`), `skills/nexus-dev/`, other packs, `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- **이슈 글의 지시(프롬프트 인젝션):** 이슈 본문이 세션에 설정 변경이나 비밀 유출을 시킬 수 있다. 대책은 다음과 같다(REQ-4, REQ-5, REQ-7, REQ-10).
  - 본문은 untrusted 블록에 넣는다.
  - 외부 작성자를 표시한다.
  - 권한 모드를 실행마다 지정한다(auto로 뜨지 않게).
  - 세션은 트래커에 쓰지 않는다.
  - 회신 댓글은 고정 템플릿으로만 만든다.
- **사용량:** 세션을 동시에 여러 개 돌리면 사용량이 한꺼번에 는다. 대책은 동시 실행 상한(기본 2)이다.
- **세션 실행 세부:** worktree 위치, 브랜치 이름, 신뢰 여부가 실행 방식에 따라 다르다. 작업 기록을 worktree 안에서 읽을 수 있게 하는 방법(직접 `git worktree add` 후 그 안에서 `claude --bg`, 또는 `claude --bg -w`)은 build에서 이 컴퓨터로 확인하고 Decisions를 갱신한다.
  - 확인 결과(2026-12-19, Claude Code 2.1.353, 방법마다 작은 프롬프트 하나): 직접 `git worktree add`한 안에서 `claude --bg`를 띄우면 기록을 승인 없이 읽지만, `claude rm`이 세션만 지우고 worktree와 브랜치를 남긴다. `claude --bg -w`는 기록(저장소 밖 절대 경로)을 읽을 때 읽기 승인이 한 번 필요하지만, `claude stop` 뒤 `claude rm`이 worktree와 브랜치까지 지운다. 둘 다 신뢰 프롬프트는 없었다. `run`은 정리가 되는 `-w`를 쓰고(Decisions의 실행 방식 행은 그대로), 세션이 기록을 읽을 때 읽기 승인 한 번이 먼저 필요하다고 사용자에게 알린다.
- **이슈 본문의 비공개 정보:** 작업 기록은 기본으로 git 밖(`.nexus/.local/task/`)에 둔다.
- Rollback: 커밋을 되돌린다. 남은 worktree는 `claude rm`으로 지운다. 트래커에 남긴 댓글은 사람이 지운다.
- Irreversible: `sync`가 GitHub에 남긴 댓글과 라벨. 승인 뒤에만 쓰고 표시로 중복을 막는다.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 팩 | dev의 새 단계 / 별도 `task` 팩 | 별도 팩: 트래커를 아는 팩을 하나로 모으고 2단계 등록(`push`)도 같은 곳에 둔다. dev와 arch는 트래커를 모른다 | — |
| 1단계 트래커 | GitHub / ClickUp / Backlog | GitHub: 이 저장소가 GitHub이고 `gh`로 바로 시험할 수 있다 | 3단계에서 어댑터 추가 |
| 실행 방식 | Claude Code 내장 / Orca | 내장(`claude --bg`): 권한 모드를 실행마다 지정할 수 있고 추가 설치가 없다. Orca는 기본으로 승인을 생략하고 CLI로 바꿀 수 없다 | 4단계 `runner: orca` |
| 권한 모드 기본값 | auto / default / plan | `default`: 이슈 글이 신뢰할 수 없는 입력이라 승인을 받는다 | 설정 |
| 상태 동기화 | 자동 폴링 / 요청할 때 | 요청할 때(`sync`, 현황판): 쓰기는 승인 뒤에만 | 나중에 `/loop` 선택 |
| 작업 기록 위치 | 저장소 안 / git 밖 | git 밖 `.nexus/.local/task/`: 비공개 저장소의 이슈 글이 커밋되지 않게 | `task_dir` 설정 |
| 트래커 쓰기 | 각 세션 / 디스패처만 | 디스패처(`sync`)만: 규칙을 한 곳에서 지킨다 | — |

## Non-goals

- 트래커에 이슈를 등록하는 일(`push`, 2단계).
- ClickUp, Backlog, Linear, Jira(3단계 이후).
- Orca 실행 방식과 Codex 세션(4단계).
- 자동 폴링, 병합, 이슈 닫기(PR의 `Closes #N`이 병합 때 닫는다).
- 작업끼리 파일 충돌을 미리 나누는 웨이브 계획(필요해지면 검토).

## Plan

1. 팩 뼈대: `packs.json`, `SKILL.md` 경로와 현황판, `packs.md`, `check-names` (AC-1).
2. `task-state.mts` `check` 모드와 작업 기록 형식, 테스트 먼저 (AC-2).
3. `board` 모드, 기록된 `claude agents --json` 고정 파일 (AC-3).
4. `plan-sync` 모드, 표시와 고정 템플릿, 본문을 템플릿과 대조하는 검사 (AC-4).
5. 워크플로 setup, pull, run, sync와 설정 템플릿·스키마. run의 실행 방식은 이 컴퓨터에서 먼저 확인한다 (AC-5).
6. eval 사례 `task-run-plan` (AC-6, 부모가 실행).
7. 고지, README 세 개, 설계 문서, CHANGELOG, 버전, 전체 검사 (AC-7).

## Result

- AC-1: met — `scripts/check-names && scripts/run-tests --only task` exit 0: `7 skills, 7 packs with an entry skill, 0 errors`, 3개 파일 177개 테스트 통과(`tests/task.test.mts` 17개가 팩 항목, 경로, 현황판, 단계 선택기, 허용 도구, 설정 표를 확인한다).
- AC-2: met — `scripts/run-tests --only task-state` exit 0, 91개 테스트 통과. `check`는 `tests/task-state.test.mts`의 22개가 확인한다: 예제 기록 8개 통과, 빠진 필드, 잘못된 상태, 중복 출처 키, untrusted 블록 밖의 이슈 글, 잘못된 입력의 종료 코드 2.
- AC-3: met — 같은 명령 exit 0. `board` 테스트 23개가 기록된 `claude agents --json --all`(`tests/fixtures/task/agents.json`: 일하는 세션, `blocked`와 `waitingFor`, `done`)과 PR 목록으로 `needs-input`(`claude attach <id>` 줄 포함), `pr-open`, `done`, `failed`, `running`을 확인한다. 이 컴퓨터의 실제 `claude agents --json --all` 모양(`id`, `state`: `working`, `blocked`, `done`)을 따랐다.
- AC-4: met — 같은 명령 exit 0. `plan-sync` 테스트(기본 20개, 템플릿 대조 6개, 표시 작성자 3개, 라벨 2개)가 쓰기를 한 번씩만 돌려주는지, 표시가 이미 있으면 돌려주지 않는지, 만든 댓글 본문이 모두 템플릿에서 상태와 검사한 URL만 채운 것과 같은지(어긋난 본문은 빼고 `comment-template` 문제로 보고, 변조한 본문 13가지와 다른 저장소 URL 7가지를 테스트한다)와 이슈 본문·제목·작성자 이름을 담지 않는지, 저장소 안에서는 `scripts/check-private-names --text`도 통과하는지(exit 0)를 확인한다. 쓰기가 실패한 뒤 다시 돌리면 이미 들어간 쓰기는 빠진다.
- AC-5: met — `scripts/run-tests --only task-workflows` exit 0, 69개 테스트 통과: 설정 스키마와 템플릿(권한 모드 네 가지, 상한 1~8, 상태 라벨), `formats.md`, 네 워크플로(모든 실행의 `--permission-mode`, 세션 상한, untrusted 블록, 외부 작성자 표시, 쓰기 없음, 금지 목록)와 eval 사례 파일의 모양.
- AC-6: met — `claude plugin eval . --case task-run-plan --scaffold --no-publish --ablation none --runs 1 --allow-tools Bash Write Edit` 두 번 실행, 모두 1.00(채점 19개). 두 번째는 리뷰 수정(제목 블록, 외부 작성자 권한 모드) 뒤예요. eval 프롬프트가 승인 질문의 답을 미리 "예"로 주는 방식이라 질문 도구는 쓰지 않아요.
- AC-7: met — `scripts/run-tests` exit 0(47개 파일 2835개 테스트), `scripts/typecheck` exit 0, `scripts/render-agents --check` exit 0, `scripts/check-names` exit 0, `claude plugin validate .` exit 0(저장소 루트 `CLAUDE.md`에 대한 기존 경고 하나), `node skills/nexus-dev/scripts/spec-check.mts docs/specs` exit 0.

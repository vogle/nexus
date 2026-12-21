---
id: SPEC-20261221-windows-support
title: 사용자 기능을 Windows에서 동작하게 하고 Windows CI를 필수 검사로 올리기
status: implemented     # draft → approved → implemented → completed
approved: 2026-12-20, by user ("승인하고 진행"); digest: 7e6724db5a09c3ac5a2469c86360f7fd96944731a003969502901b3c655b9dd5
completed: 2026-12-21, "fix: make the user-facing scripts and their tests work on Windows"
---

# 사용자 기능을 Windows에서 동작하게 하고 Windows CI를 필수 검사로 올리기

## Intent

CI에 Windows 작업(`windows`, PR #12)을 더했더니 테스트 파일 50개 중 22개가 실패했다(첫 실행, 2026-12-20). 사용자가 정한 범위는 "사용자 기능만 Windows에서 동작하면 된다"이다(2026-12-20).

- **사용자 기능:** 스킬이 부르는 스크립트(`skills/*/scripts/*.mts`, `.mjs`), hook(`hooks/`, `skills/nexus/scripts/guard.mjs`), 상태줄, `key-scan`. Windows용 Claude Code처럼 Git Bash 아래에서 Node로 돈다.
- **개발 도구:** `scripts/`의 저장소 도구(`run-tests`, `typecheck`, `render-agents`, `check-names`, `check-private-names`)와 eval. macOS와 Linux에서만 돈다.

실패는 세 종류로 보인다. 테스트가 POSIX를 가정한 것(심볼릭 링크, 파일 권한, `/` 경로 비교, sh 래퍼 실행), 사용자 스크립트의 실제 Windows 버그(경로 구분자, CRLF, 경로를 URL 없이 import 하는 것 등), 개발 도구를 부르는 테스트다. 첫 실행 기록을 근거로 하나씩 가른다.

## Requirements

- REQ-1: The CI job `windows` shall run every test of a user-facing script on `windows-latest` under Git Bash, started with `node scripts/run-tests.mts`.
- REQ-2: A user-facing script shall give on Windows the same results as on Linux for the same input, path separators in printed paths aside.
- REQ-3: A test shall be skipped on Windows only when it checks a development tool of `scripts/`, or a POSIX feature the script does not use on Windows (a symbolic link the test makes, a file mode), with its reason named in the test.
- REQ-4: Where a user-facing script prints a path, a test shall compare it in a way that holds on both systems, without skipping the test.
- REQ-5: When the task pack builds the read rule of a launch (`task-state.mts settings`) on Windows, it shall use the path form that Claude Code's permission rules document for Windows, or give no rule and leave the read prompt when that form cannot be confirmed. · failure: none — without a rule the session asks once, as before 1.10.0
- REQ-6: After the `windows` job passes, the ruleset on `main` shall require it as well as `checks`.

## Acceptance

- AC-1 (REQ-1, REQ-2, REQ-3, REQ-4): the `windows` job of the pull request passes, and every skip on Windows names its reason.
  verify: `gh pr checks <pr> --repo vogle/nexus` shows `windows` passing (CI)
- AC-2 (REQ-2, REQ-4): the full suite still passes on macOS and Linux.
  verify: `scripts/run-tests` (local) and the `checks` job (CI)
- AC-3 (REQ-3): a test lists every Windows skip and fails when one has no reason or names a user-facing script outside the allowed kinds.
  verify: `scripts/run-tests --only windows`
- AC-4 (REQ-5): `task-state.mts settings` on Windows gives the documented form or no rule, with the source recorded in `run.md`.
  verify: `scripts/run-tests --only task-state` (CI, windows job)
- AC-5 (REQ-6): the ruleset on `main` requires `checks` and `windows`.
  verify: `gh api repos/vogle/nexus/rulesets/30072694 --jq '.rules[] | select(.type=="required_status_checks")'`

## Scope

- write: `skills/*/scripts/`, `skills/nexus/scripts/`, `hooks/`, `tests/`, `skills/nexus-task/workflows/run.md` (the Windows read rule), `.github/workflows/checks.yml`, `docs/design.md`, `CHANGELOG.md` (`## Unreleased`), this SPEC
- read-only: `scripts/` (the repository tools stay as they are), `skills/*/workflows/` except `run.md`, `evals/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `.claude-plugin/plugin.json` (the version changes only at release)

## Risks

- **고치다 macOS·Linux 동작이 바뀔 수 있다.** 경로와 줄바꿈 처리를 바꿀 때 기존 테스트가 그대로 통과해야 한다(AC-2).
- **건너뛰기가 버그를 숨길 수 있다.** 건너뛰기마다 이유를 적고, 허용된 종류만 테스트로 고정한다(REQ-3, AC-3).
- **Windows의 권한 규칙 경로 형식을 모를 수 있다.** 문서로 확인하지 못하면 규칙을 주지 않고 읽기 승인을 한 번 받는다(REQ-5).
- Rollback: 커밋을 되돌린다. Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Windows 범위 | 전부 / 사용자 기능만 | 사용자 기능만(사용자 결정, 2026-12-20) | — |
| 셸 | PowerShell / Git Bash | Git Bash: Windows용 Claude Code가 쓰는 셸 | — |
| 필수 검사 | 바로 / 통과 뒤 | 통과 뒤 필수로(REQ-6) | ruleset |

## Non-goals

- `scripts/`의 개발 도구를 Windows에서 돌리기, eval을 Windows에서 돌리기.
- PowerShell이나 cmd에서 플러그인 돌리기.

## Plan

1. 첫 실행 기록의 실패를 파일별로 세 종류(POSIX 가정 테스트, 사용자 스크립트 버그, 개발 도구 테스트)로 가른 표를 만든다.
2. 사용자 스크립트 버그를 테스트로 먼저 고정하고 고친다 (AC-1, AC-2).
3. POSIX 가정 테스트는 경로 비교를 양쪽에서 맞게 고치고, 어쩔 수 없는 것만 이유와 함께 건너뛴다. 건너뛰기 목록 테스트 (AC-3).
4. Windows의 읽기 규칙 경로 형식을 문서로 확인한다 (AC-4).
5. CI가 Windows에서 통과하면 `main` ruleset에 `windows`를 필수로 더한다 (AC-5).
6. 설계 문서, CHANGELOG `## Unreleased`.

## Result

- AC-1: met — CI run 50710453153 (eefdd3e): `windows` and `checks` both pass. 18 skips on Windows, each with its reason in the test (`tests/windows.test.mts` lists them).
- AC-2: met — `node scripts/run-tests.mts` on macOS: 3175 tests in 51 files, exit 0; `checks` (Linux) passes in the same run.
- AC-3: met — `node scripts/run-tests.mts --only windows` exit 0: every `windowsSkip` call has an allowed kind and a reason that names what it skips.
- AC-4: met — `task-state.mts settings` gives `Read(//c/...)` for a drive path (Windows form of code.claude.com/docs/en/permissions, "How path patterns match", read 2026-12-20) and no rule for a path with no drive letter; recorded in `skills/nexus-task/workflows/run.md`; `--only task-state` passes on macOS and in the `windows` job. Not tried by hand on a Windows machine.
- AC-5: met — the ruleset `protect main` (30072694) requires `checks` and `windows`, set by the parent on 2026-12-21 after both passed on e5d54f3 (`gh api repos/vogle/nexus/rulesets/30072694` lists both contexts).
- Real bugs found by the first run and fixed: `design-lint.mts` token file names with `\`; `state.mjs` and `sketch-import.mts` wrote through a dangling link on Windows; `state.mjs` rename onto a state file that another session replaces; the Windows path forms of `task-state.mts` (`settings`, `run.command`). Everything else was a test that assumed POSIX or a test of a development tool.
- **리뷰 뒤 보강 (리뷰 🟢 pass).** N1: `.claude` 폴더 링크 테스트는 Windows에서 junction으로 돌아서, 프로젝트 밖 쓰기를 막는 검사가 Windows에서도 시험된다. N2: SIGINT 건너뛰기 이유를 바로잡았다(테스트의 `child.kill`만 처리기를 건너뛰고 콘솔의 Ctrl-C는 처리기를 거친다). N3: 상태 파일 rename 재시도는 Windows에서만 한다. N4: `settingsRule`은 `.`·`..` 조각이 든 경로에 규칙을 만들지 않는다. 그 뒤 Linux CI가 갤러리 서버의 경합을 잡았다: 주소를 먼저 찍고 SIGINT 처리기를 나중에 걸어서, 주소를 보자마자 보낸 SIGINT가 처리기 없이 프로세스를 끝낼 수 있었다. 처리기를 먼저 건다(e5d54f3). builder가 PR 브랜치에서 자기 문서 커밋 하나를 force push로 고쳐 썼다(금지 지시 위반, 다른 커밋 영향 없음).

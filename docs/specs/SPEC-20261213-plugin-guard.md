---
id: SPEC-20261213-plugin-guard
title: 플러그인 hook으로 보호 경로·검사 설정 편집을 묻고 검사 우회를 막기
status: completed        # draft → approved → implemented → completed
approved: 2026-12-13, by user ("셋 다 승인, G4까지 계속 진행해줘")
completed: 2026-12-13, "feat: add a plugin guard hook for protected paths and check bypasses"
---

# 플러그인 hook으로 보호 경로·검사 설정 편집을 묻고 검사 우회를 막기

## Intent

`docs/plans/20261213-upstream-additions.md`의 G1이다. 지금 보호 경로(`protected`)와 검사 설정 파일은 문서 규칙으로만 지킨다. 그래서 에이전트가 규칙을 놓치면 막을 수 없다. Claude Code 플러그인에 PreToolUse hook 하나를 넣는다.
- 보호 경로와 검사 설정 파일 편집은 Claude Code 권한 창으로 사용자에게 묻는다.
- `--no-verify`, `core.hooksPath` 변경, force push는 거부한다.

hook이 없는 Codex와 스킬 폴더 설치에서는 지금의 문서 규칙이 그대로 막는다.

## Requirements

- REQ-1: The plugin shall register one PreToolUse hook for `Edit|Write|MultiEdit|NotebookEdit` and one for `Bash` in `hooks/hooks.json`, both running `node "${CLAUDE_PLUGIN_ROOT}/skills/nexus/scripts/guard.mjs"`.
- REQ-2: When a file tool's path resolves inside the project and matches a `protected` pattern of `.nexus/project.yaml` (the five defaults when the file or the key is missing), the guard shall return `permissionDecision: "ask"` with a reason that names the path and the pattern. · failure: none — REQ-6 covers input it cannot read.
- REQ-3: When a file tool's path is a gate file (the list in `skills/nexus/references/guard.md`: `.nexus/*.yaml`, `REVIEW.md`, CI workflows, git hook folders and hook managers, and lint, format, type-check and test-runner settings), the guard shall return `ask` with a reason that says the file configures the project's checks. · failure: none — REQ-6.
- REQ-4: When a Bash command runs git with `--no-verify` (or `commit -n`), sets or unsets `core.hooksPath` (`-c core.hooksPath=…`, `git config … core.hooksPath`), or pushes with force (`--force`, `-f`, `--force-with-lease`, `--mirror`, or a refspec starting with `+`), the guard shall return `permissionDecision: "deny"` with a reason that says the user can run it themselves with `!`. · failure: none — REQ-6.
- REQ-5: The guard shall find each git invocation in a compound command (`&&`, `||`, `;`, `|`, a new line, `$(…)`), treat quoted text as one word, and skip global options (`-c`, `-C`, `--git-dir`, `--work-tree`) before the subcommand.
- REQ-6: IF the input is not valid JSON, the tool is not one of these, the path is outside the project, or the settings cannot be read, THEN the guard shall print nothing and exit 0, so the call goes through the normal permission flow.
- REQ-7: The guard shall finish in under one second, read no file other than `.nexus/project.yaml`, write nothing, and need nothing beyond Node.
- REQ-8: The hub skill shall describe the guard in `skills/nexus/references/guard.md` (what it asks, what it denies, that it is Claude Code plugin only, how to run a denied command yourself), and both skills shall point to it.

## Acceptance

- AC-1 (REQ-1): the hook file registers both matchers with the guard command, and the plugin manifest validates.
  verify: `python3 -m unittest tests.test_guard.HooksFileTest && claude plugin validate .`
- AC-2 (REQ-2): a default protected path asks; a custom pattern from a test `project.yaml` asks; a path outside the project and a plain source file get no decision.
  verify: `python3 -m unittest tests.test_guard.ProtectedTest`
- AC-3 (REQ-3): each gate-file group asks; a look-alike name (`src/eslint_helper.js`) does not.
  verify: `python3 -m unittest tests.test_guard.GateFileTest`
- AC-4 (REQ-4, REQ-5): each bypass form is denied, also after `&&`, with `-C <dir>` before the subcommand, and inside `$(…)`; a plain push, the bypass words inside a quoted commit message, `echo` of the words, and `git log` with similar flags are not denied.
  verify: `python3 -m unittest tests.test_guard.BashTest`
- AC-5 (REQ-6, REQ-7): bad JSON, an unknown tool and an unreadable `project.yaml` give exit 0 with no output; each case runs in under one second.
  verify: `python3 -m unittest tests.test_guard.FailOpenTest`
- AC-6 (REQ-8): the guard reference exists and both skills name it.
  verify: `test -f skills/nexus/references/guard.md && grep -q 'references/guard.md' skills/nexus/SKILL.md && grep -q 'guard.md' skills/nexus-dev/SKILL.md`
- AC-7 (REQ-1–REQ-8): generated files, names, all tests.
  verify: `scripts/render-agents --check && scripts/check-names && python3 -m unittest discover -s tests`

## Scope

- write: `hooks/hooks.json` (new), `skills/nexus/scripts/guard.mjs` (new), `skills/nexus/references/guard.md` (new), `skills/nexus/SKILL.md`, `skills/nexus-dev/SKILL.md`, `tests/test_guard.py` (new), `THIRD_PARTY_NOTICES` and its two copies, `.claude-plugin/plugin.json` (version), `docs/plans/20261213-upstream-additions.md`, this SPEC
- read-only: the rest of `skills/`, `scripts/`, `tests/`
- forbidden: `.nexus/`, `CLAUDE.md`, `AGENTS.md`, `.claude/settings*.json`

## Risks

- 플러그인을 켠 모든 프로젝트에 적용된다. 따라서 force push처럼 사용자가 정말 하려는 일도 Claude는 못 한다. 거부 메시지에 `!`로 직접 실행하는 방법을 적는다. 사용자가 직접 실행한 명령은 hook을 거치지 않는다.
- 셸 명령을 완벽히 파싱할 수는 없다. 따옴표 안의 글자는 한 단어로 보고, git 하위 명령의 옵션 자리에서만 찾는다. 남는 오탐은 거부, 미탐은 문서 규칙이 막는다. 우회를 완벽히 막는 장치가 아니라 실수를 막는 장치라고 문서에 적는다.
- `ask`가 bypassPermissions 모드에서도 창을 띄우는지는 문서에 분명하지 않다. 단위 테스트는 결정 JSON까지만 본다. 실제 세션에서 한 번 확인하고 Result에 적는다(못 하면 not_run).
- Node가 없거나 스크립트가 실패하면 hook은 결정을 내지 않는다(exit 2가 아닌 오류는 막지 않는다). 그때는 지금처럼 문서 규칙만 남는다.
- `package.json`, `pyproject.toml`은 검사 설정과 의존성이 섞여 있어 목록에 넣지 않는다. 편집마다 묻게 되기 때문이다.
- 롤백: 커밋 하나를 되돌리면 된다. 되돌릴 수 없는 효과는 없다.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 대상별 동작 | 모두 묻기 / 모두 막기 / 편집은 묻고 우회는 막기 | 편집은 묻고 우회는 막기 (사용자 결정, 계획 승인 때) | 결정을 바꾼다 |
| 스크립트 위치 | nexus-dev / nexus(허브) | 허브: `protected`는 공통 설정이고 `state.mjs`와 같은 곳이다 | 파일을 옮긴다 |
| `/` 없는 패턴 | 루트에서만 / 어느 깊이에서나 | 어느 깊이에서나 (gitignore 방식): `.env`가 하위 폴더에 있어도 묻는다 | 루트 기준으로 바꾼다 |
| ECC 스크립트 | 옮기기 / 아이디어만 | 아이디어만: 1,500줄이고 다른 규칙이 섞여 있다 | — |
| 끄는 설정 | 넣기 / 안 넣기 | 안 넣기: Claude Code의 hook 끄기 설정이 있다 | `project.yaml`에 키를 더한다 |

## Non-goals

- Codex hook, 스킬 폴더 설치용 hook 설치, `.env` 읽기 막기, 다른 위험 명령(`rm -rf`, `git reset --hard`) 막기.

## Plan

1. `tests/test_guard.py`를 먼저 쓰고 실패를 본다 — AC-1~AC-5.
2. `guard.mjs`와 `hooks/hooks.json` — AC-1~AC-5.
3. `guard.md`와 두 스킬의 연결, 고지, 플러그인 버전 — AC-6, AC-7.
4. 실제 세션에서 ask와 deny를 한 번씩 확인한다.

## Result

- AC-1: met — `python3 -m unittest tests.test_guard.HooksFileTest && claude plugin validate .` exit 0
- AC-2: met — `python3 -m unittest tests.test_guard.ProtectedTest` exit 0
- AC-3: met — `python3 -m unittest tests.test_guard.GateFileTest` exit 0
- AC-4: met — `python3 -m unittest tests.test_guard.BashTest` exit 0
- AC-5: met — `python3 -m unittest tests.test_guard.FailOpenTest` exit 0
- AC-6: met — verify exit 0
- AC-7: met — verify exit 0

빌드 기록: 테스트를 먼저 써서 실패를 봤다(파일 없음: 실패 96, 오류 1). 구현 뒤 변형 검사에서 테스트가 놓친 경우 4개를 찾아 테스트를 더했다(`protected: []`, `--config-env`, `sudo`·환경 변수 앞붙이기, 값이 붙은 `config --get`, 큰따옴표 안의 `;`). 그 과정에서 `protected: [".env", …]` 같은 한 줄 목록을 못 읽어 아무것도 보호하지 않던 문제를 고쳤다. Plan 4: 임시 저장소에서 `claude -p --plugin-dir <이 checkout> --permission-mode bypassPermissions`(haiku)로 확인했다. `.env` 쓰기는 ask가 걸려 파일이 만들어지지 않았고(bypass 모드에서도 적용된다), `--no-verify` 커밋은 거부되어 커밋이 생기지 않았으며 Claude가 `!` 안내를 그대로 전했다. 대화형 세션에서 권한 창이 뜨는 모습은 not_run(이 세션에서 띄울 수 없다).

리뷰 1(fail) 뒤: 막는 지적 하나(열 0의 YAML 목록과 주석이 목록을 끊어 보호가 꺼짐)와 non-blocking 지적을 고쳤다. 셸 단어(`if`·`then`·`do`·`{`·`!`), 옵션이 붙은 래퍼(`sudo -u`, `env -i`, `timeout 10`, `nice`), `sh -c`·`bash -c`·`eval` 안쪽, git이 받아 주는 줄인 긴 옵션, `GIT_CONFIG_KEY_<n>`·`GIT_CONFIG_PARAMETERS`, `.git/config` 편집을 잡는다. `-mdone`, `-m"…"`, `-uno`, `-m -n`과 리다이렉트(`2>/dev/null`)는 더 이상 잘못 막지 않는다. 경로는 대소문자를 무시하고 symlink를 따라가며, 작업 폴더에서 가장 가까운 `.git`을 루트로 본다(세션 중에 들어간 worktree). 패턴은 `.gitignore`처럼 읽는다(앞·중간 `/` 고정, 끝 `/` 폴더, `[…]`). 지적마다 실패하는 테스트를 먼저 넣었다(실패 33). 고친 뒤 테스트 24개 통과, 새 분기마다 넣은 변형 23개 가운데 22개를 테스트가 잡았다. 남은 하나(`startsWith("/")`)는 원래 코드와 결과가 같아서 그 조건을 지웠다. alias·`submodule foreach`·`find -exec`는 막지 않는다고 `guard.md`에 적었다.

리뷰 2(fail) 뒤: 막는 지적 하나(작업 폴더를 루트로 삼아, 하위 저장소나 다른 저장소로 `cd`한 뒤 프로젝트의 `.env`·워크플로·`.nexus/*.yaml` 편집에 결정이 없었다)를 고쳤다. 이제 경로를 시작 폴더와 작업 폴더의 저장소 루트, 둘 중 경로를 담은 모든 루트에 대해 확인한다. non-blocking: `GIT_CONFIG_PARAMETERS` 테스트, `export`로 둔 환경 변수, 다음 명령으로 넘어가던 리다이렉트 상태, `exec -a`, 대상이 없는 symlink, `-am -n`·`-- -n` 오탐(하위 명령별 값 글자, `--` 뒤는 읽지 않음)을 고쳤다. 실패하는 테스트를 먼저 넣었다(실패 10). 고친 뒤 `commit -uno --no-verify`를 놓치는 새 문제를 찾아 하위 명령별 값 글자로 고치고 테스트로 고정했다. 테스트 27개 통과, 새 분기의 변형 11개 모두 테스트가 잡는다. heredoc 안의 작은따옴표는 한계로 `guard.md`에 적었다.

리뷰 3(fail) 뒤: `--` 뒤를 읽지 않게 한 탓에 `git push origin -- +topic`(git은 강제 push한다)을 놓치던 문제를 고쳤다. `--` 뒤는 옵션으로 읽지 않지만 `+` refspec은 센다. 두 번째 루트는 시작 폴더 안에 있을 때만 쓴다(REQ-6: 프로젝트 밖 경로는 결정 없음). 바깥 저장소의 기본값이 프로젝트에 끼어들지 않게 시작 폴더에서 멈춘다. 실패하는 테스트 3개를 먼저 넣었고, 테스트 29개 통과, 새 분기의 변형 4개 모두 테스트가 잡는다.

리뷰 4(fail) 뒤: `git config -- core.hooksPath x`처럼 `--` 뒤의 키·값도 git이 받아들이므로 `config`는 `--` 앞뒤를 모두 보고, 읽기·지우기 옵션만 `--` 앞에서 찾는다. 루트 비교 전에 시작 폴더와 작업 폴더 모두 symlink를 풀어 쓴다. 실패하는 테스트 4개를 먼저 넣었고, 테스트 30개 통과, 새 분기의 변형 3개 모두 테스트가 잡는다.

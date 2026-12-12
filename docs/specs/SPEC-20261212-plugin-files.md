<!-- From references/spec-template.md (adapted from MoAI-ADK v4, Apache-2.0). -->
---
id: SPEC-20261212-plugin-files
title: Claude Code 플러그인 파일과 설치 위치에 상관없는 경로
status: completed        # draft → approved → implemented → completed
approved: 2026-12-12, by user ("모든 플랜 다 진행시켜줘 끝까지")
completed: 2026-12-12, commit "feat: ship Nexus as a Claude Code plugin"
---

# Claude Code 플러그인 파일과 설치 위치에 상관없는 경로

## Intent

플러그인 구조 계획(`docs/plans/20261212-plugin-structure.md`)의 2단계다. 1단계에서 스킬을 루트 `skills/`로 모았으니, 이제 저장소를 Claude Code 플러그인 `nexus`로 설치할 수 있게 한다: 플러그인 설명 파일(`.claude-plugin/plugin.json`, `marketplace.json`)과 플러그인이 싣는 에이전트(루트 `agents/`)를 만든다. 스킬 글이 `.claude/skills/nexus/…` 같은 설치 위치를 박아 두지 않고 `${CLAUDE_SKILL_DIR}/../nexus/…`로 core 스킬을 찾게 해서, 플러그인 설치와 `npx skills` 설치에서 같은 글이 동작하게 한다. 단계가 에이전트를 고를 때 플러그인 에이전트(`nexus:dev-<역할>`)를 먼저 쓴다. setup의 변화(상태줄 복사, 에이전트 복사 생략, 설치 방법 표시)는 3단계에서 한다.

## Requirements

- REQ-1: The repository shall have `.claude-plugin/plugin.json` that names the plugin `nexus` and gives its version and description.
- REQ-2: The repository shall have `.claude-plugin/marketplace.json` for a marketplace named `nexus` that lists one plugin `nexus` with source `./`, so that the plugin installs as `nexus@nexus`.
- REQ-3: When `scripts/render-agents` runs, it shall also write each Claude Code agent to the root `agents/<pack>-<role>.md`, with a preamble that names the skill folder as `${CLAUDE_PLUGIN_ROOT}/skills/<skill folder>/`.
- REQ-4 (REQ-3): IF a `.md` file in the root `agents/` matches no agent source, THEN `scripts/render-agents --check` shall report it as orphaned and exit 1.
- REQ-5: The dev entry skill shall run the session state script as `node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" …`, with the same prefix in its `allowed-tools` rule.
- REQ-6: The dev entry skill shall name the core skill's folder once as `${CLAUDE_SKILL_DIR}/../nexus/` and refer to it from its workflows instead of `.claude/skills/nexus/` or `.agents/skills/nexus/` paths.
- REQ-7: While the state script does not exist at that path (the core skill is installed somewhere else, or not at all), the dev entry skill shall skip recording state.
- REQ-8: When a stage hands work to an agent, the agent contract shall try the plugin agent `nexus:dev-<role>` first, then the project agent `dev-<role>`, then a general subagent given the source file, then this session.
- REQ-9: The core state reference (`skills/nexus/references/state.md`) shall describe the `${CLAUDE_SKILL_DIR}`-based command and `allowed-tools` rule.
- REQ-10: The `npx skills` discovery shall still find exactly the skills `nexus` and `nexus:dev`. · failure: none — the plugin files and `agents/` are not skill folders.

## Acceptance

- AC-1 (REQ-1, REQ-2): 두 설명 파일이 플러그인 검사를 통과하고 이름이 맞다.
  verify: `claude plugin validate . && jq -e '.name=="nexus" and (.version|length>0)' .claude-plugin/plugin.json && jq -e '.name=="nexus" and (.plugins|length==1) and .plugins[0].name=="nexus" and .plugins[0].source=="./"' .claude-plugin/marketplace.json`
- AC-2 (REQ-3, REQ-4): 루트 `agents/`에 dev 에이전트 6개가 최신으로 있고 머리말이 플러그인 경로를 쓰며, 원본 없는 파일은 고아로 잡는 테스트가 통과한다.
  verify: `scripts/render-agents --check && test "$(command ls agents | tr '\n' ' ')" = "dev-builder.md dev-documenter.md dev-finisher.md dev-researcher.md dev-reviewer.md dev-slicer.md " && grep -q '${CLAUDE_PLUGIN_ROOT}/skills/nexus-dev/' agents/dev-builder.md && python3 -m unittest tests.test_scripts`
- AC-3 (REQ-5, REQ-6, REQ-9): dev 스킬과 상태 문서에 설치 위치를 박은 경로가 없고, 새 명령과 규칙이 있다.
  verify: `! grep -rn '\.claude/skills/nexus/\|\.agents/skills/nexus/' skills/nexus-dev/SKILL.md skills/nexus-dev/workflows skills/nexus/references/state.md && grep -c 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs"' skills/nexus-dev/SKILL.md | grep -qx 2 && grep -q '${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs' skills/nexus/references/state.md`
- AC-4 (REQ-1, REQ-5, REQ-8): 플러그인으로 띄운 임시 프로젝트에서 `/nexus:dev plan`이 권한 질문 없이 상태를 기록하고, 플러그인 에이전트 `nexus:dev-researcher`가 실행된다.
  verify: 임시 git 프로젝트에서 `claude -p --plugin-dir <repo> --model haiku -- "/nexus:dev plan Add the line Hello to README.md"` 결과의 `permission_denials`가 `[]`이고 `.nexus/.local/state/<session>.json`이 생기며, `claude -p --plugin-dir <repo> --allowedTools Agent -- "Start the subagent nexus:dev-researcher …"` 결과가 `RESULT researcher`로 시작한다.
- AC-5 (REQ-7): 스크립트가 없으면 기록을 건너뛴다는 규칙이 dev 스킬에 있다.
  verify: `grep -q 'does not exist' skills/nexus-dev/SKILL.md && grep -qi 'skip them' skills/nexus-dev/SKILL.md`
- AC-6 (REQ-8): 에이전트 계약의 순서가 플러그인 에이전트부터다.
  verify: `python3 -c "t=open('skills/nexus-dev/references/agent-contract.md').read();assert t.index('nexus:dev-<role>')<t.index('general subagent')"`
- AC-7 (REQ-10): `npx skills`가 여전히 두 스킬만 찾는다.
  verify: `DO_NOT_TRACK=1 npx -y skills add . --list 2>&1 | grep -E '^│ +nexus(:dev)?$' | wc -l | grep -qx ' *2'`
- AC-8 (REQ-3, REQ-4): 전체 테스트와 저장소 검사가 통과한다.
  verify: `python3 -m unittest discover -s tests && scripts/render-agents --check && scripts/check-names`

## Scope

- write: `.claude-plugin/**` (새), `agents/**` (새, 생성물), `scripts/render-agents`, `tests/**`, `skills/nexus-dev/SKILL.md`, `skills/nexus-dev/references/agent-contract.md` (생성 영역 밖), `skills/nexus-dev/workflows/*.md`, `skills/nexus-dev/references/agents/**` (다시 생성), `skills/nexus/references/state.md`, `AGENTS.md` (커밋 전 검사 목록에 `claude plugin validate .` 추가), `Nexus_Design.md` (플러그인 구조 절의 진행 상황), `docs/plans/20261212-plugin-structure.md` (상태 칸), 이 저장소의 git 밖 에이전트 복사본(`.claude/agents/dev-*.md`, `.codex/agents/dev-*.toml`, 다시 생성하면 갱신)
- read-only: `skills/nexus/**` (state.md 말고), `packs.json`, `docs/**` (계획 파일 말고)
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, 이 저장소 밖(첫 파일럿 프로젝트, `~/.claude`, `~/.codex`)

## Decisions

| Decision | Options | Choice and reason |
| --- | --- | --- |
| 플러그인 루트 | 저장소 루트 / 따로 만든 폴더 | 저장소 루트. 1단계에서 표준 구조로 폈고, 비공개 동안은 설치본에 문서가 들어가도 된다(설계 열린 질문 5) |
| 플러그인 버전 | 날짜 / 설계 판 / semver | `0.11.0`. 설계 문서 판과 맞추고, 플러그인 업데이트 판단에 쓰인다 |
| 루트 `agents/`의 머리말 | 프로젝트 설치와 같은 글 / `${CLAUDE_PLUGIN_ROOT}/skills/<폴더>/` | 후자. 플러그인 에이전트 글에서는 `${CLAUDE_PLUGIN_ROOT}`가 치환된다(Q1). 프로젝트 설치용 생성물(스킬 안 `claude/`)은 지금 머리말 그대로 둔다 |
| core 스킬 찾는 법 | 설치 위치마다 경로 나열 / `${CLAUDE_SKILL_DIR}/../nexus/` | 후자. 플러그인 캐시와 `npx skills` 설치 모두 두 스킬이 형제 폴더다. `allowed-tools`의 `..` 규칙이 권한 질문 없이 맞는 것을 시험했다(설계 열린 질문 7) |
| 워크플로 파일의 경로 | 워크플로마다 `${…}` / `SKILL.md`에 한 번 정의 | `SKILL.md`에 한 번. 치환은 `SKILL.md`에서만 일어난다 |
| Codex | 같은 글 / 따로 | 같은 글. Codex는 치환하지 않으므로 "Codex에서는 이 스킬 옆의 `nexus` 폴더"라는 말을 함께 둔다 |
| 이 단계에서 커밋 전 검사 | 그대로 / `claude plugin validate .` 추가 | 추가. 설명 파일이 깨지면 플러그인 설치가 실패한다 |

## Changes after approval

- 2026-12-12: AC-3과 AC-5의 확인 명령만 고쳤다(요구사항은 그대로). AC-3은 개인 스킬 충돌 경로 `~/.claude/skills/nexus-dev/`까지 잡지 않도록 `nexus/`(슬래시까지)로 좁혔고, AC-5는 "Skip them"을 대소문자 없이 찾는다. AC-2의 `ls`는 셸 별칭을 피하려고 `command ls`로 바꿨다.

## Non-goals

- setup의 상태줄 복사, 플러그인 설치 시 에이전트 복사 생략, `/nexus status`의 설치 방법 표시 — 3단계.
- Codex 플러그인 시험 — 4단계.
- 마켓플레이스를 GitHub에 올리기, 첫 파일럿 프로젝트에 설치하기 — 5단계.
- hook, mod.

## Plan

조각은 이 세션이 나눴다(사용자가 "끝까지 진행"을 요청해 조각 나누기 에이전트를 건너뜀).

1. 설명 파일 두 개와 그 검사 — AC-1.
2. `render-agents`가 루트 `agents/`에 플러그인용 에이전트를 쓰고 고아를 잡게, 테스트 — AC-2.
3. dev 스킬과 상태 문서의 경로(`${CLAUDE_SKILL_DIR}/../nexus/`), 건너뛰기 규칙 — AC-3, AC-5.
4. 에이전트 계약의 순서, 임시 프로젝트에서 플러그인으로 실제 실행 — AC-4, AC-6.
5. 문서와 전체 검사 — AC-7, AC-8.

## Result

<!-- Written by build (sync). One line per AC. -->

- AC-1: met — `claude plugin validate .` passed with warnings only (README/LICENSE needed for the public directory, CLAUDE.md not loaded), manifest checks exit 0
- AC-2: met — verify command exit 0
- AC-3: met — verify command exit 0
- AC-4: met — in a scratch project with `claude -p --plugin-dir <repo>`: `/nexus:dev plan …` had `permission_denials: []` and wrote `.nexus/.local/state/<session>.json`; `nexus:dev-researcher` returned `RESULT researcher ok Q1`
- AC-5: met — verify command exit 0
- AC-6: met — verify command exit 0
- AC-7: met — `npx skills add . --list` lists `nexus` and `nexus:dev` only
- AC-8: met — tests, `render-agents --check`, `check-names` exit 0

After review: the dotfile tests now use names the `*.md`/`*.toml` globs match (`.hidden.md`, a folder `sub.md`), so they fail without the filter they guard; two wording fixes. Left for step 3: `/nexus status` pack detection under a plugin install, `render-agents` deleting a hand-written `.md` in `agents/` and skipping subfolders, private-name checks for `agents/` and `.claude-plugin/`.

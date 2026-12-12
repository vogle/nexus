<!-- From references/spec-template.md (adapted from MoAI-ADK v4, Apache-2.0). -->
---
id: SPEC-20261212-plugin-setup
title: 플러그인 설치에 맞춘 setup, status, 상태줄
status: completed        # draft → approved → implemented → completed
approved: 2026-12-12, by user ("모든 플랜 다 진행시켜줘 끝까지")
completed: 2026-12-12, commit "feat: make setup and status plugin-aware"
---

# 플러그인 설치에 맞춘 setup, status, 상태줄

## Intent

플러그인 구조 계획의 3단계다. 2단계로 저장소를 플러그인 `nexus`로 설치할 수 있게 됐지만, setup과 status는 아직 `npx skills` 설치만 안다: 플러그인으로 설치하면 `/nexus status`가 팩을 "설치 안 됨"으로 보고, `/nexus:dev setup`은 플러그인이 이미 싣는 Claude Code 에이전트를 또 복사하며, 상태줄은 업데이트할 때마다 바뀌는 플러그인 경로를 가리키게 된다. 이것을 고치고, 2단계 리뷰에서 넘어온 두 가지(`render-agents`가 루트 `agents/`의 손으로 만든 파일을 지울 수 있는 것, 내부 이름 검사가 플러그인으로 나가는 `agents/`·`.claude-plugin/`을 보지 않는 것)를 함께 고친다.

## Requirements

- REQ-1: When `state.mjs install-statusline` is given `--data <folder>`, it shall copy `statusline.sh` into that folder and point the installed status line command at the copy.
- REQ-2 (REQ-1): IF `--data` is missing or empty, THEN `state.mjs install-statusline` shall point at the script in the skill folder, as it does now.
- REQ-3: When `state.mjs set` is given a non-empty `--data <folder>` that holds a copy of `statusline.sh` different from its own, it shall replace the copy with its own. · failure: none — a copy it cannot write leaves the status line on the old copy, which prints nothing for a newer line format.
- REQ-4: The core and dev skills shall pass `--data "${CLAUDE_PLUGIN_DATA}"` to the state commands that take it, so a plugin install uses the plugin data folder and an `npx skills` install passes an empty value.
- REQ-5: When `/nexus:dev setup` runs from the Claude Code plugin (its `${CLAUDE_PLUGIN_ROOT}` is filled in), it shall skip installing the Claude Code agent files and offer to remove project copies `.claude/agents/dev-*.md`, while still offering the Codex agent files. · failure: none — it only skips or offers; every removal waits for the user's yes.
- REQ-6: When `/nexus status` runs, it shall show how Nexus is installed (Claude Code plugin, `npx skills` folders, or both) and count every pack in the plugin as installed under a plugin install.
- REQ-7 (REQ-6): IF Nexus is installed both as the plugin and as project skill folders, THEN `/nexus status` shall warn that the skills show twice and name the folders to remove.
- REQ-8: When `scripts/render-agents` (without `--check`) removes orphaned files in the root `agents/`, it shall remove only files that carry the `nexus-agent` marker and report the others. · failure: none — a file it may not remove is reported, not removed.
- REQ-9: When `scripts/render-agents --check` runs, it shall report a `.md` file in a subfolder of the root `agents/` as orphaned. · failure: none — it only reports; the exit code is 1 as for any orphan.
- REQ-10: When `scripts/check-private-names --staged` runs, it shall also check added lines under `agents/` and `.claude-plugin/`. · failure: none — exit codes unchanged.

## Acceptance

- AC-1 (REQ-1, REQ-2, REQ-3): 상태 스크립트 테스트가 `--data`가 있을 때 복사본을 만들고 그 경로를 가리키는지, 없거나 비었을 때 지금처럼 스킬 안 스크립트를 가리키는지, `set --data`가 다른 복사본을 바꾸고 같은 복사본은 그대로 두는지 확인하고 통과한다.
  verify: `python3 -m unittest tests.test_state`
- AC-2 (REQ-4): 두 스킬의 상태 명령에 `--data "${CLAUDE_PLUGIN_DATA}"`가 들어 있다.
  verify: `grep -q -- '--data "${CLAUDE_PLUGIN_DATA}"' skills/nexus-dev/SKILL.md && grep -q -- '--data "${CLAUDE_PLUGIN_DATA}"' skills/nexus/SKILL.md`
- AC-3 (REQ-5): dev setup의 에이전트 단계가 플러그인 설치를 알아보고 Claude Code 복사를 건너뛴다고 적혀 있다.
  verify: `grep -q 'CLAUDE_PLUGIN_ROOT' skills/nexus-dev/SKILL.md && grep -qi 'plugin' skills/nexus-dev/workflows/setup.md && grep -q '.claude/agents/dev-' skills/nexus-dev/workflows/setup.md`
- AC-4 (REQ-6, REQ-7): status 단계가 설치 방법과 이중 설치 경고를 다룬다.
  verify: `grep -qi 'installed as' skills/nexus/workflows/status.md && grep -qi 'twice' skills/nexus/workflows/status.md && grep -q 'CLAUDE_PLUGIN_ROOT' skills/nexus/SKILL.md`
- AC-5 (REQ-8, REQ-9): `render-agents` 테스트가 표시 없는 손 파일을 지우지 않고, 하위 폴더의 `.md`를 고아로 잡는 것을 확인하고 통과한다.
  verify: `python3 -m unittest tests.test_scripts`
- AC-6 (REQ-10): `agents/`와 `.claude-plugin/` 아래 추가한 줄의 내부 이름을 잡는 테스트가 통과한다.
  verify: `python3 -m unittest tests.test_scripts`
- AC-7 (REQ-1, REQ-4, REQ-6): 플러그인으로 띄운 임시 프로젝트에서 `/nexus status`가 플러그인 설치로 보고 dev 팩을 설치됨으로 보여 주며, `install-statusline --data <임시 폴더> --dry-run`이 그 폴더의 복사본을 가리킨다.
  verify: 임시 git 프로젝트에서 `claude -p --plugin-dir <repo> -- "/nexus status"` 결과에 플러그인 설치와 dev 팩이 나오고, `node skills/nexus/scripts/state.mjs install-statusline --project <임시> --data <임시>/data --dry-run`의 명령에 `<임시>/data/statusline.sh`가 들어 있다.
- AC-8: 전체 테스트와 저장소 검사가 통과한다.
  verify: `python3 -m unittest discover -s tests && scripts/render-agents --check && scripts/check-names && claude plugin validate .`

## Scope

- write: `skills/nexus/scripts/state.mjs`, `skills/nexus/SKILL.md`, `skills/nexus/workflows/setup.md`, `skills/nexus/workflows/status.md`, `skills/nexus/references/packs.md`, `skills/nexus/references/state.md`, `skills/nexus-dev/SKILL.md`, `skills/nexus-dev/workflows/setup.md`, `scripts/render-agents`, `scripts/check-private-names`, `tests/**`, `AGENTS.md` (적용 범위 줄), `Nexus_Design.md`, `docs/plans/20261212-plugin-structure.md`, `docs/specs/SPEC-20261212-plugin-setup.md`
- read-only: 나머지 저장소
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, 이 저장소 밖(첫 파일럿 프로젝트, `~/.claude`, `~/.codex`)

## Decisions

| Decision | Options | Choice and reason |
| --- | --- | --- |
| 플러그인인지 아는 법 | 설정 파일을 읽음 / 스킬 글의 `${CLAUDE_PLUGIN_ROOT}`가 채워졌는지 | 후자. 플러그인 스킬에서만 채워지므로 가장 확실하다. status는 `.claude/settings.json`의 `enabledPlugins`도 함께 본다(다른 세션에서 켠 경우) |
| 상태줄 복사 위치 | `.nexus/.local/` / `${CLAUDE_PLUGIN_DATA}` | 후자(설계 결정). 작업 트리 밖이고 업데이트해도 남는다 |
| `--data` 값이 비었을 때 | 오류 / 지금처럼 | 지금처럼. `npx skills` 설치에서는 셸이 `${CLAUDE_PLUGIN_DATA}`를 빈 값으로 바꾼다 |
| 프로젝트 에이전트 복사본 | 그대로 / 지우기 제안 | 지우기 제안(승인 뒤). 플러그인 에이전트가 먼저 쓰이므로 남겨도 해는 없지만 헷갈린다 |
| 손으로 만든 `agents/` 파일 | 지움 / 표시 있는 것만 지움 | 표시(`nexus-agent`) 있는 것만. 생성물만 정리한다 |

## Non-goals

- Codex 플러그인 시험 — 4단계.
- 첫 파일럿 프로젝트 옮기기, 실제 플러그인 설치(`~/.claude`에 쓰는 일) — 5단계.
- hook, mod.

## Plan

조각은 이 세션이 나눴다(사용자가 "끝까지 진행"을 요청).

1. `state.mjs`의 `--data`(설치, 기록 시 복사본 맞추기)와 테스트 — AC-1.
2. `render-agents` 정리 규칙과 `check-private-names` 경로, 테스트 — AC-5, AC-6.
3. 스킬 글: 두 SKILL의 `--data`, dev setup 에이전트 단계, status 설치 방법·이중 설치, 팩 목록 — AC-2, AC-3, AC-4.
4. 실행 시험과 문서 — AC-7, AC-8.

## Result

<!-- Written by build (sync). One line per AC. -->

- AC-1: met — `python3 -m unittest tests.test_state` exit 0 (install with/without `--data`, dry run, `set --data` refresh, symlinked copy)
- AC-2: met — verify command exit 0
- AC-3: met — verify command exit 0
- AC-4: met — verify command exit 0
- AC-5: met — `python3 -m unittest tests.test_scripts` exit 0 (unmarked file survives, subfolder `.md` is an orphan)
- AC-6: met — same run (staged names under `agents/` and `.claude-plugin/` caught)
- AC-7: met — `/nexus status` from `claude -p --plugin-dir` reported "Installed as: Claude Code plugin nexus" with both packs `plugin`; `install-statusline --data <tmp>/data --dry-run` pointed at `<tmp>/data/statusline.sh` and copied nothing
- AC-8: met — tests, `render-agents --check`, `check-names`, `claude plugin validate .` exit 0

Decided during build: an already-installed status line is not moved by a later `--data`; setup step 9 offers to reinstall it when, under a plugin, it does not point inside `${CLAUDE_PLUGIN_DATA}`.

After review (no blocking findings): setup step 9 removes only the six marked project agent copies and the matching `installed` records, and its Never list allows that removal; status also reads `~/.claude/settings.json` and global skill folders for the double-install warning and checks settings files for every install; the reinstall advice names the plugin data folder from `SKILL.md`; `state.md` says plainly that the data folder is shared by every project; a test covers a copy that cannot be replaced.

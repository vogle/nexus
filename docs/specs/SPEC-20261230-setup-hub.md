---
id: SPEC-20261230-setup-hub
title: 한 번에 끝내는 setup과 새 팩 알림
status: completed
approved: 2026-12-30, by user ("진행해줘"); digest: 967cf8f70fe3a728c0f42cacc6c647ac5126aba7f24848c3c7fd70bb434f4b26
completed: 2026-12-30, feat(core): set up every pack from /nexus setup and tell of new packs
---

# 한 번에 끝내는 setup과 새 팩 알림

## Intent

setup이 팩마다 따로 있어서 전부 하려면 명령 8번, 승인 8번이 필요해요. 다음에 무엇을 해야 하는지는 `/nexus`를 직접 실행해야만 보이고, 어느 팩이 setup 없이도 동작하는지는 어디에도 적혀 있지 않아요. 플러그인을 올려 새 팩이나 새 설정 항목이 생겨도 알려 주는 것이 없어요.

이 변경 뒤에는 `/nexus setup` 한 번으로 공통 설정과 고른 팩들의 설정을 끝까지 진행하고, 파일 미리보기와 승인은 한 번만 받아요. 팩마다 setup이 꼭 필요한지(`required`, `recommended`, `optional`)를 보여 주고, 새 팩과 새 설정 항목은 Nexus 명령을 처음 실행할 때 한 번 알려요. 팩별 setup(`/nexus:<pack> setup`)은 지금처럼 혼자서도 동작해요.

## Requirements

- REQ-1: When `setup-check.mts status <project>` runs, the script shall print one line for each pack of the core catalog with the pack, whether it is installed, its setup need, and its settings state (`missing`, `saved`, or `new-keys` with the key names the pack's template has and the file lacks), and exit 0.
- REQ-2 (REQ-1): IF the project path is not a folder or the core catalog cannot be read, THEN the script shall exit 2 with one line naming the reason and print no pack line.
- REQ-3: The check `scripts/check-names` shall fail when a pack in `packs.json` has no `setup` value of `required`, `recommended` or `optional`, or when that value differs from the pack's row in the core catalog (`skills/nexus/references/packs.md`).
- REQ-4: When `/nexus setup` has confirmed the shared settings, the setup workflow shall show the `status` table and ask one question about which installed packs to set up now, with the packs that are `missing` and `required` or `recommended` as the recommended answer.
- REQ-5 (REQ-4): IF no installed pack is `missing` or `new-keys`, THEN the setup workflow shall say that every pack is set up and ask nothing about packs.
- REQ-6: When packs are picked, by the answer or by names after the command (`/nexus setup dev qa`), the setup workflow shall follow each picked pack's own `workflows/setup.md` for reading, detection, questions, building and checking its files, in catalog order, and write none of them yet.
- REQ-7 (REQ-6): IF a named pack is unknown or not installed, THEN the setup workflow shall name it, skip it and go on with the others.
- REQ-8: When the files of every picked pack are built and checked, the setup workflow shall show them in one preview (a new file in full, an existing file as its changed lines) and ask for one approval.
- REQ-9 (REQ-8): IF the user does not approve, THEN the setup workflow shall write no pack settings file.
- REQ-10: When the user approves the preview, the setup workflow shall write each file, read it back, and then run each pack's steps that come after its write (agents, folders and git checks), each with its own question as that pack's setup has it.
- REQ-11 (REQ-10): IF a write or a read-back fails, THEN the setup workflow shall stop and report which files were written and which were not.
- REQ-12: The setup workflow shall ask for the `agy` terms acknowledgement of the `image` pack as its own explicit yes, which the one approval of the preview never gives.
- REQ-13: When `setup-check.mts news <project>` runs with a record in `.nexus/.local/seen.json`, the script shall print the packs installed since the record and the settings keys that became `new-keys` since the record, update the record, and exit 0.
- REQ-14: When `setup-check.mts news <project>` runs with no record, the script shall write the record from the present state and print nothing · failure: none — REQ-15 covers a record that cannot be written.
- REQ-15 (REQ-13): IF `.nexus` does not exist, or `.nexus/.local` or the record is a symbolic link, lies outside the project or cannot be written, THEN the script shall print nothing, write nothing and exit 0.
- REQ-16: Each pack skill shall run `setup-check.mts news` once with the first tool call of a stage and show what it prints as one short notice, without stopping or delaying the stage when the script fails or is missing.

## Acceptance

- AC-1 (REQ-1, REQ-2): fixture 프로젝트에서 `status`가 팩마다 한 줄을 내고, 설정 파일이 없으면 `missing`, 템플릿의 키가 모두 있으면 `saved`, 하나를 지우면 그 키 이름과 함께 `new-keys`를 내요. 폴더가 아닌 경로와 읽을 수 없는 카탈로그는 exit 2이고 팩 줄이 없어요.
  verify: `scripts/run-tests --only setup-check`
- AC-2 (REQ-3): `packs.json`의 `setup` 값을 지우거나 카탈로그와 다르게 바꾼 사본에서 `check-names`가 실패하고, 저장소 자체에서는 통과해요.
  verify: `scripts/run-tests --only setup-check && scripts/check-names`
- AC-3 (REQ-4, REQ-5, REQ-6, REQ-7): `skills/nexus/workflows/setup.md`에 표를 보여 주고 한 번 묻는 단계, 설정할 팩이 없을 때 묻지 않는 문장, 팩의 `setup.md`를 카탈로그 순서로 따르되 아직 쓰지 않는다는 문장, 모르는 팩을 건너뛰는 문장이 있어요. 각 규칙을 뒤집은 사본에서는 테스트가 실패해요.
  verify: `scripts/run-tests --only setup-hub`
- AC-4 (REQ-8, REQ-9, REQ-10, REQ-11, REQ-12): 같은 파일에 미리보기 한 번과 승인 한 번, 승인이 없으면 쓰지 않는다는 문장, 쓰고 다시 읽은 뒤 팩의 뒷단계를 그 팩의 질문대로 진행한다는 문장, 실패 때 쓴 파일과 쓰지 않은 파일을 보고한다는 문장, `agy` 동의를 따로 묻는다는 문장이 있어요. 각 규칙을 뒤집은 사본에서는 테스트가 실패해요.
  verify: `scripts/run-tests --only setup-hub`
- AC-5 (REQ-13, REQ-14, REQ-15): 기록이 없으면 `news`가 아무것도 출력하지 않고 기록을 만들어요. 팩 폴더를 하나 더하거나 템플릿에 키를 더한 뒤에는 그 팩과 키를 한 번 출력하고, 다시 실행하면 출력하지 않아요. `.nexus`가 없거나 `.nexus/.local`이 링크이면 출력도 쓰기도 없이 exit 0이에요.
  verify: `scripts/run-tests --only setup-check`
- AC-6 (REQ-16): 팩 스킬 7개의 `SKILL.md`마다 `news`를 stage의 첫 도구 호출과 함께 한 번 실행하고 실패해도 stage를 멈추지 않는다는 문장이 있고, `allowed-tools`에 그 명령이 있어요.
  verify: `scripts/run-tests --only setup-hub`
- AC-7 (REQ-1, REQ-3, REQ-16): 전체 검사가 통과해요.
  verify: `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && claude plugin validate .`

## Scope

- write: `skills/nexus/scripts/setup-check.mts`, `skills/nexus/workflows/setup.md`, `skills/nexus/workflows/status.md`, `skills/nexus/SKILL.md`, `skills/nexus/references/packs.md`, `skills/nexus-*/SKILL.md`, `skills/nexus-*/workflows/setup.md`, `packs.json`, `scripts/check-names`, `scripts/check-names.mts`, `tests/setup-check.test.mts`, `tests/setup-hub.test.mts`, `tests/helpers/`, `tests/fixtures/`, 이 변경으로 깨지는 기존 테스트 파일(`tests/*.test.mts`), `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `CHANGELOG.md`, `docs/specs/SPEC-20261230-setup-hub.md`
- read-only: 저장소의 나머지
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `.nexus/**`, `CLAUDE.md`, `AGENTS.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `skills/*/references/agents/**`, `agents/**`

## Risks

- 허브가 팩의 `setup.md`를 건너뛰고 스스로 설정을 지어내면 팩의 검사(스키마, git 확인)를 빠뜨려요. 허브는 팩의 파일을 그대로 따르게 하고, 그 문장을 테스트로 고정해요.
- 승인 한 번에 위험한 선택이 묻히면 안 돼요. `agy` 동의는 따로 묻고(REQ-12), `task`의 `autonomous` 같은 값은 질문에서 이미 사용자가 고른 것이 미리보기에 그대로 보여요.
- `news`가 매 stage에서 돌기 때문에 느리거나 실패하면 모든 팩이 영향을 받아요. 그래서 실패해도 아무것도 출력하지 않고 exit 0으로 끝나며(REQ-15), 스킬은 결과를 기다리지 않아요(REQ-16).
- `new-keys`는 템플릿과 파일의 키만 비교해요. 사용자가 일부러 뺀 선택 항목도 `new-keys`로 보일 수 있어요. 알림은 기록 뒤에 새로 생긴 키만 말하므로 같은 키를 반복해서 알리지 않아요.
- 실제 세션에서 흐름이 자연스러운지는 명령으로 판정할 수 없어요. 릴리스 전에 시험용 프로젝트에서 `/nexus setup`을 한 번 돌려 봐요(AC가 아니에요).
- Codex에서는 시험하지 않아요(2026-12-29 결정).
- Rollback: 커밋을 되돌려요. `.nexus/.local/seen.json`은 git 밖의 기록이라 남아도 아무 일도 하지 않아요.
- Irreversible: none

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 승인 횟수 | 팩마다 승인, 모아서 한 번 | 모아서 한 번. 사용자가 고른 방향이고, 미리보기에 파일이 모두 보여요 | 워크플로 문장을 팩마다 승인으로 되돌려요 |
| 설정 파일 구조 | 하나로 합치기, 팩별 유지 | 팩별 유지. 기존 파일을 옮기지 않아도 돼요 | 해당 없음 |
| 팩별 setup | 없애기, 유지 | 유지. 팩 하나만 다시 설정할 때 써요 | 해당 없음 |
| 알림 방식 | 세션 시작 hook, Nexus 명령의 첫 호출 | 첫 호출. hook은 Nexus를 쓰지 않는 세션에도 비용이 붙어요 | 스킬의 한 줄을 지워요 |
| 알림 기준 | 플러그인 버전, 설치된 팩과 키 | 팩과 키. 스킬 폴더로 설치하면 플러그인 버전을 읽을 수 없어요 | 해당 없음 |
| 필요도의 기본값 | | `core`와 `task`는 `required`, `dev`는 `recommended`, 나머지는 `optional` | `packs.json`과 카탈로그의 값을 바꿔요 |
| 설치 여부 판단 | 세션이 폴더를 읽기, 스크립트가 옆 폴더 보기 | 스크립트가 자기 옆의 `nexus-<pack>` 폴더에 `SKILL.md`가 있는지 봐요. 플러그인과 스킬 폴더 설치에서 같게 동작해요 | 해당 없음 |

## Non-goals

- 팩의 설정 항목이나 질문 자체를 바꾸지 않아요.
- 승인 없이 설정 파일을 쓰지 않아요.
- 다른 도구(MoAI 등)의 설정을 가져오지 않아요.
- Codex용 문장, 테스트, 확인을 더하지 않아요.
- 버전을 올리지 않아요. 릴리스는 따로 해요.

## Plan

1. `setup-check.mts status`와 그 테스트, `packs.json`과 카탈로그의 `setup` 값, `check-names` 규칙.
2. `setup-check.mts news`와 그 테스트.
3. 핵심 `setup.md`의 허브 단계와 `status.md`의 표, `SKILL.md`의 인자 안내, `tests/setup-hub.test.mts`.
4. 팩 스킬 7개의 `news` 한 줄과 `allowed-tools`, 팩 `setup.md`의 끝 안내.
5. README 3종, `docs/design.md`, `CHANGELOG.md`.

## Result

- AC-1: met — `scripts/run-tests --only setup-check` exit 0 (129 tests)
- AC-2: met — `scripts/run-tests --only setup-check` exit 0 (129 tests), `scripts/check-names` exit 0
- AC-3: met — `scripts/run-tests --only setup-hub` exit 0 (110 tests)
- AC-4: met — `scripts/run-tests --only setup-hub` exit 0 (110 tests)
- AC-5: met — `scripts/run-tests --only setup-check` exit 0 (129 tests)
- AC-6: met — `scripts/run-tests --only setup-hub` exit 0 (110 tests)
- AC-7: met — `scripts/run-tests` exit 0 (3858 tests in 67 files), `scripts/typecheck` exit 0, `scripts/render-agents --check` exit 0, `claude plugin validate .` exit 0 (with warnings)

REQ-13의 문구와 다른 점: 설정 파일이 없던 팩(기록이 `null`)에 파일이 생기면 빠진 키를 알리지 않고 조용히 기록해요. 방금 setup을 마친 사용자에게 잘못된 안내가 되기 때문이에요(1차 리뷰 지적). 템플릿에 키가 늘어난 경우의 알림은 REQ-13대로예요.

리뷰: 독립 리뷰를 두 번 했고 차단 지적은 없어요. 비차단 지적은 1차 13건, 2차 9건이에요. YAML 읽기의 좁은 경우와 긴 공백 정규식은 고치지 않고 `docs/design.md`에 적었고, 나머지는 고쳤어요.

Not run:

- 시험용 프로젝트에서의 실제 `/nexus setup` 세션
- Codex
- Node 22.18과 Windows에서의 `setup-check.mts` 실행

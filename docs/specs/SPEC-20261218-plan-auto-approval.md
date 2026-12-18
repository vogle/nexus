---
id: SPEC-20261218-plan-auto-approval
title: 조건이 맞으면 계획 승인 ①을 기다리지 않기 (approvals.plan)
status: completed        # draft → approved → implemented → completed
approved: 2026-12-18, by user ("진행해줘"); re-approved 2026-12-18 after build validation (tests/ui.test.mts added to Scope), by user ("A. 버전 고정 빼기")
completed: 2026-12-18, "feat(dev): let plan approve standard changes by setting"
---

# 조건이 맞으면 계획 승인 ①을 기다리지 않기 (approvals.plan)

## Intent

standard 변경은 plan 단계의 승인 ①에서 항상 멈춘다. 그래서 `git.commit: auto`와 `git.push: auto`를 켜 두어도 요청 하나가 끝까지 이어지지 않는다. `.nexus/dev.yaml`에 `approvals.plan: ask | auto`를 둔다. `auto`이고 사람이 판단할 거리가 계획에 없으면 plan은 계획을 보여 주기만 하고 build로 넘어간다. 판단할 거리는 열린 질문, 확인되지 않은 가정, 새 의존성, 보호 경로나 검사 설정 파일, 보안이나 공개 API다. 이 중 하나라도 있으면 지금처럼 멈추고 걸린 조건을 말한다. large 변경은 SPEC 승인이라 계속 묻는다. 기본값은 `ask`라서, 설정하지 않은 프로젝트의 동작은 지금과 같다.

이 저장소의 `.nexus/dev.yaml`도 worktree에서 작업하고 PR로 합치는 방식에 맞춰 `approvals.plan: auto`, `git.pr: ask`, `git.flow: github-flow`로 바꾼다.

## Requirements

- REQ-1: `.nexus/dev.yaml` shall accept `approvals.plan: ask | auto` (default `ask`), described in `dev-schema.json` and `dev-template.yaml`.
- REQ-2: When plan reaches approval ① for a standard change and `approvals.plan` is `auto` and every condition of REQ-3 holds, the plan stage shall show the tier, the plan and the line `approval ①: auto (approvals.plan)` and go on to build without waiting.
- REQ-3: The auto conditions shall be: the tier is standard; no open question is left, including research answers that stayed `Unconfirmed` or in `Conflicts`; the plan adds no dependency; no file the plan names matches a `protected` pattern or is a file that configures or runs checks (the list in `guard.md`, "What it asks"); no security or public-API signal of the size tiers is present; and the user has not asked in this session to approve the plan first.
- REQ-4 (REQ-2): IF any condition of REQ-3 fails, THEN the plan stage shall name the failing condition in one line and ask for approval ① as it does today.
- REQ-5: Where `approvals.plan` is `auto`, the small and trivial tiers, the SPEC approval of a large change, and every "approval ① again" (build step 0, `workflows/spec.md` Changes after approval, run-record resume) shall stay as they are today. · failure: none — no behavior changes there.
- REQ-6: When approval ① is given by the setting, the run record's `approved:` line shall say `auto (approvals.plan)` in place of the user's words. · failure: none — a record field only.
- REQ-7: The setup stage shall ask `approvals.plan` together with `git.commit` and `git.push` unless it is saved, with `ask` recommended, and say in one line what `auto` gives up.
- REQ-8: `SKILL.md` (approval rule, size table, settings table), `docs/design.md` and the three READMEs shall describe the setting in the same terms.
- REQ-9: This repository's `.nexus/dev.yaml` shall set `approvals.plan: auto`, `git.pr: ask` and `git.flow: github-flow`, each recorded in `decisions` as `source: user`.

## Acceptance

- AC-1 (REQ-1): the schema allows `approvals.plan` with `ask` and `auto`, and the template sets `ask`.
  verify: `scripts/run-tests --only dev-settings`
- AC-2 (REQ-2, REQ-3, REQ-4): plan.md approval ① names the setting, the `approval ①: auto` line, each condition and the one-line reason when one fails.
  verify: `scripts/run-tests --only dev-approvals`
- AC-3 (REQ-5, REQ-6): plan.md says large, small, trivial and "approval ① again" are unchanged, and run-record.md names `auto (approvals.plan)`.
  verify: `scripts/run-tests --only dev-approvals`
- AC-4 (REQ-7, REQ-8): setup.md, SKILL.md, design.md and the three READMEs name `approvals.plan`.
  verify: `scripts/run-tests --only dev-approvals`
- AC-5 (REQ-9): this repository's settings hold the three values.
  verify: `grep -q '^  plan: auto' .nexus/dev.yaml && grep -q '^  pr: ask' .nexus/dev.yaml && grep -q '^  flow: github-flow' .nexus/dev.yaml`
- AC-6 (REQ-1–REQ-9): generated files, names, every test, types, the plugin manifest.
  verify: `scripts/render-agents --check && scripts/check-names && scripts/run-tests && scripts/typecheck && claude plugin validate .`

## Scope

- write: `skills/nexus-dev/references/dev-schema.json`, `skills/nexus-dev/references/dev-template.yaml`, `skills/nexus-dev/workflows/plan.md`, `skills/nexus-dev/workflows/setup.md`, `skills/nexus-dev/references/run-record.md`, `skills/nexus-dev/SKILL.md`, `docs/design.md`, `README.md`, `README.ko.md`, `README.ja.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json` (version 1.5.0), `tests/dev-settings.test.mts`, `tests/dev-approvals.test.mts` (new), `tests/ui.test.mts` (drop the pin to version 1.4.1; added after build validation), `.nexus/dev.yaml`, this SPEC
- read-only: the rest of `skills/`, `scripts/`, `tests/`, `evals/`
- forbidden: `CLAUDE.md`, `AGENTS.md`, `hooks/`, `skills/nexus/scripts/guard.mjs`, `.nexus/project.yaml`

## Risks

- 계획을 사람이 보기 전에 코드가 바뀌기 시작한다. 조건은 사람이 판단할 거리가 있으면 멈추도록 잡았지만, 조건 판단은 plan을 실행하는 모델이 한다. 판단을 잘못하면 승인 없이 build로 간다. 계획은 항상 보여 주므로 사용자가 보고 멈출 수 있고, review가 계획 밖의 변경(`out-of-scope`)을 막는다.
- `auto`를 켠 프로젝트에서 사용자가 계획을 놓칠 수 있다. 넘어갈 때 `approval ①: auto (approvals.plan)` 줄을 남겨, 승인 없이 넘어갔다는 것이 보이게 한다.
- 기본값이 `ask`라서 설정하지 않은 프로젝트와 eval `skill-plan-stops`(설정 없음)의 동작은 바뀌지 않는다.
- 공개 설정 스키마에 키가 하나 늘어난다. 키를 빼면 `additionalProperties: false` 때문에 그 키를 쓴 프로젝트의 설정이 스키마에 맞지 않게 된다. 그래서 키는 남기고 값만 `ask`로 돌리는 것을 되돌리는 방법으로 삼는다.
- Rollback: 커밋 하나를 되돌리거나, `approvals.plan: ask`로 바꾼다.
- Irreversible: 없음.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 키 위치 | `git.*` 아래 / 최상위 `approvals.plan` | 최상위 `approvals`: git 설정이 아니고, 나중에 다른 승인도 같은 곳에 둘 수 있다 | 키 이름을 바꾸고 schema_version을 올린다 |
| large도 자동으로 | 포함 / 제외 | 제외: SPEC은 요구와 범위를 사람이 정하는 문서다 (사용자 결정, 2026-12-17) | 조건에서 tier 줄을 바꾼다 |
| "다시 승인 ①" | 같은 조건으로 자동 / 지금처럼 물음 | 지금처럼: 계획이 바뀌었다는 뜻이라 사람이 봐야 한다. 범위도 좁게 유지한다 | 조건을 그 단계에도 적용한다 |
| 검사 설정 파일 판단 | 목록을 새로 둔다 / guard.md 목록을 쓴다 | guard.md 목록: 두 목록이 어긋나지 않는다 | 목록을 plan.md로 옮긴다 |
| 가드 완화 | 승인된 범위의 설정 파일은 묻지 않음 / 그대로 | 그대로: 범위는 Claude가 쓰는 run record에 있어 가드가 약해진다 (사용자 결정, 2026-12-17) | 별도 변경으로 다룬다 |
| 이 저장소 값 | `ask` / `auto` | `auto`, `git.pr: ask`, `git.flow: github-flow`: worktree에서 작업하고 PR로 합치는 방식 (사용자 결정, 2026-12-17) | 값을 되돌린다 |

## Non-goals

- 가드 훅 변경, finish의 worktree 머지(PR로 합치므로 빼기로 했다, 2026-12-17), 같은 checkout에서 builder 병렬 실행.
- `ask`일 때 "승인 없이 끝까지" 같은 세션 요청을 승인으로 보는 규칙. 지금도 사용자 요청이 스킬 기본값보다 우선한다.
- 새 eval 케이스. 기존 `skill-plan-stops`가 기본값 `ask`의 동작을 계속 지킨다.

## Plan

1. 설정 키: 테스트(먼저 실패) → schema, template — AC-1.
2. plan.md approval ①과 run-record.md: 테스트(먼저 실패) → 본문 — AC-2, AC-3.
3. setup.md, SKILL.md, design.md, README 세 개: 테스트(먼저 실패) → 본문 — AC-4.
4. 이 저장소의 `.nexus/dev.yaml`, CHANGELOG, plugin 버전 — AC-5, AC-6.

## Result

- AC-1: met — `scripts/run-tests --only dev-settings` exit 0
- AC-2: met — `scripts/run-tests --only dev-approvals` exit 0
- AC-3: met — `scripts/run-tests --only dev-approvals` exit 0
- AC-4: met — `scripts/run-tests --only dev-approvals` exit 0
- AC-5: met — verify exit 0
- AC-6: met — verify exit 0 (2317 tests in 38 files)

빌드 메모:

- 조각 7개를 builder가 테스트 먼저 만들었다. 새 테스트는 모두 먼저 실패하는 것을 확인했다. S1(설정 키)과 S2(plan.md 승인 조건)는 hard(파일 형식, 승인 게이트)라 opus에서 시작했다.
- 새 테스트는 `tests/dev-approvals.test.mts`(15개)와 `tests/dev-settings.test.mts`의 approvals 테스트 4개다.
- 전체 검사에서 `tests/ui.test.mts:613`이 플러그인 버전을 1.4.1로, CHANGELOG 첫 머리글을 1.4.1로 고정하고 있어 1.5.0에서 실패했다. 사용자가 범위에 이 파일을 넣고 버전 고정만 빼기로 다시 승인했다(A안). 1.4.1·1.4.0 항목의 내용 검사는 남겼다. `tests/workflow.test.mts`의 REQ-10 테스트는 버전 머리글이 CHANGELOG에 있는지만 확인하고, 그 머리글이 맨 위에 있는지는 확인하지 않는다(리뷰 NB-1). 맨 위 확인은 다음 변경에서 그 테스트에 더한다.
- slicer의 열린 질문 다섯 개는 승인된 범위 안이라 제안값으로 진행했다. 문서도 builder가 썼다(검증이 문서 정리보다 먼저라서). SKILL.md description은 그대로 두었다. `.nexus/dev.yaml`의 예전 `decisions.git` 메모와 `branch_per_change: never`도 그대로 두었다.
- 남은 불일치(범위 밖, 보고만): README.ko.md와 README.ja.md에는 원래부터 `git.commit`/`git.push` `auto` 문장이 없어 "모든 커밋은 승인을 기다린다"고 적혀 있다. `tests/ui.test.mts`의 describe 제목은 아직 "plugin version"을 말한다.

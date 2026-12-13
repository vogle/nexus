---
id: SPEC-20261213-risk-checks
title: 큰 변경의 위험 체크리스트와 SPEC 재승인 범위
status: completed        # draft → approved → implemented → completed
approved: 2026-12-13, by user ("승인"); amendment 1 approved 2026-12-13 ("고쳐서 진행"); amendment 1b approved 2026-12-13 ("승인")
completed: 2026-12-13, commit "feat: check risky changes against a checklist in spec, build and review"
---

# 큰 변경의 위험 체크리스트와 SPEC 재승인 범위

## Intent

`docs/plans/20261213-upstream-gaps.md`의 D단계다. 데이터 삭제·덮어쓰기, 마이그레이션, 공개 인터페이스, 배포를 바꾸는 변경은 지금 "large로 분류"될 뿐 위험을 확인하는 항목이 없다. MoAI-ADK의 destructive-ops와 ECC의 change-impact를 고쳐 써서 체크리스트 하나로 만들고, SPEC 작성(`## Risks`)과, 실행될 때 삭제·이동·덮어쓰기를 하는 코드의 build와 리뷰에서 쓰게 한다. drift 종류 두 개를 더하고, 승인된 SPEC을 고칠 때 무엇이 재승인을 받아야 하는지 정하며, `REVIEW.md`를 리뷰 지시 파일로 읽는다.

## Requirements

- REQ-1: The dev skill shall provide `references/risk-checklist.md` with a "Before the change" part (code, data, interfaces, tests, docs, release with rollback and irreversible effects) and a "Delete, move or overwrite" part (eight guards).
- REQ-2: The SPEC template shall have a `## Risks` section and a Decisions table with an `Undo` column.
- REQ-3: When `spec` writes a SPEC, it shall fill `## Risks` from the "Before the change" part of the checklist. · failure: none — REQ-4 covers the case that needs more.
- REQ-4 (REQ-3): IF the change deletes, moves, overwrites or migrates data or files, or changes a public interface, permissions or deployment, THEN `spec` shall name the rollback and every irreversible effect in `## Risks`, or leave a `[NEEDS CLARIFICATION]` for it.
- REQ-5: When the changed code deletes, moves or overwrites files, records or branches when it runs, the reviewer shall check it against the "Delete, move or overwrite" part, using the build log for the mutation evidence. · failure: none — it only adds findings.
- REQ-6: When build classifies drift, it shall also report `spec_oracle_conflict` and `broken_reference`, each with its ground and proposed action. · failure: none — reporting only.
- REQ-7: When an approved SPEC changes, `spec` shall ask for approval ① again for changes to Intent, Requirements, Acceptance, Scope, Non-goals or Decisions, and not for Plan, Risks or Result. · failure: none — it only adds a question.
- REQ-8: The review package and the reviewer's instructions at `base` shall include `REVIEW.md` when the repository has one.
- REQ-9: `THIRD_PARTY_NOTICES` shall list `risk-checklist.md` under the Adapted text of MoAI-ADK and of ECC, and the file shall carry both Notice lines.
- REQ-10: When a builder slice's code deletes, moves or overwrites files, records or branches when it runs, the builder shall read the "Delete, move or overwrite" part and write a test for each guard that applies. · failure: none — a guard it cannot test is reported in the slice result.
- REQ-11: The precedence of instruction files in the dev skill and in the hub skill shall include `REVIEW.md` next to `CONTRIBUTING.md`.

## Acceptance

- AC-1 (REQ-1): the checklist has both parts.
  verify: `grep -q '^## Before the change' skills/nexus-dev/references/risk-checklist.md && grep -q '^## Delete, move or overwrite' skills/nexus-dev/references/risk-checklist.md`
- AC-2 (REQ-2): the template has the Risks section and the Undo column.
  verify: `grep -q '^## Risks' skills/nexus-dev/references/spec-template.md && grep -q '| Undo |' skills/nexus-dev/references/spec-template.md`
- AC-3 (REQ-3, REQ-4): the spec workflow fills Risks from the checklist and requires rollback and irreversible effects.
  verify: `grep -q 'references/risk-checklist.md' skills/nexus-dev/workflows/spec.md && grep -q 'irreversible' skills/nexus-dev/workflows/spec.md`
- AC-4 (REQ-5): the review workflow and the reviewer read the delete part for such diffs.
  verify: `grep -q 'risk-checklist.md' skills/nexus-dev/workflows/review.md && grep -q 'risk-checklist.md' skills/nexus-dev/references/agents/reviewer.md`
- AC-5 (REQ-6): build names both new drift kinds.
  verify: `grep -q 'spec_oracle_conflict' skills/nexus-dev/workflows/build.md && grep -q 'broken_reference' skills/nexus-dev/workflows/build.md`
- AC-6 (REQ-7): the spec workflow lists what needs approval ① again.
  verify: `grep -q 'Intent, Requirements, Acceptance, Scope, Non-goals or Decisions' skills/nexus-dev/workflows/spec.md`
- AC-7 (REQ-8): `REVIEW.md` is in the review package and the reviewer's instructions.
  verify: `grep -q 'REVIEW.md' skills/nexus-dev/workflows/review.md && grep -q 'REVIEW.md' skills/nexus-dev/references/agents/reviewer.md`
- AC-8 (REQ-9): the notices list the checklist under both sources (a test names it under each) and the file carries both notices.
  verify: `python3 -m unittest tests.test_notices`
- AC-10 (REQ-10): the builder reads the delete part for such slices.
  verify: `grep -q 'risk-checklist.md' skills/nexus-dev/references/agents/builder.md`
- AC-11 (REQ-11): the precedence line names `REVIEW.md`.
  verify: `grep -q 'CONTRIBUTING.md. / .REVIEW.md' skills/nexus-dev/SKILL.md && grep -q 'CONTRIBUTING.md. / .REVIEW.md' skills/nexus/SKILL.md`
- AC-9 (REQ-1–REQ-11): the generated files, names and all tests are current.
  verify: `scripts/render-agents --check && scripts/check-names && python3 -m unittest discover -s tests`

## Scope

- write: `skills/nexus-dev/references/risk-checklist.md` (new), `skills/nexus-dev/references/spec-template.md`, `skills/nexus-dev/workflows/spec.md`, `skills/nexus-dev/workflows/build.md`, `skills/nexus-dev/workflows/review.md`, `skills/nexus-dev/references/agents/reviewer.md` and its generated files (`references/agents/claude/`, `references/agents/codex/`, `agents/`), `THIRD_PARTY_NOTICES` and its copies in `skills/nexus/` and `skills/nexus-dev/`, `skills/nexus-dev/references/agents/builder.md` and its generated files, `skills/nexus-dev/references/agent-contract.md`, `skills/nexus-dev/SKILL.md`, `skills/nexus/SKILL.md`, `tests/test_notices.py`, `.claude-plugin/plugin.json`, `docs/plans/20261213-upstream-gaps.md`, this SPEC
- read-only: the rest of `skills/`, `scripts/`, `tests/`
- forbidden: `.nexus/`, `CLAUDE.md`, `AGENTS.md`

## Risks

- 규칙 문장끼리 부딪힐 수 있다(B+C 리뷰에서 그런 지적이 17개 나왔다). 독립 리뷰로 찾는다.
- 리뷰어가 매번 체크리스트를 읽으면 부담이 는다. 바뀐 코드가 실행될 때 삭제·이동·덮어쓰기를 하는 경우에만 읽게 한다.
- 롤백: 커밋 하나를 되돌리면 된다. 되돌릴 수 없는 효과는 없다.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 체크리스트 위치 | 참고 파일 하나 / 각 파일에 직접 | 참고 파일 하나: spec과 리뷰어가 같은 목록을 읽는다 | 각 파일로 옮겨 적는다 |
| drift 종류 | MoAI 4개 모두 / 2개만 | 2개: `done_but_stale_evidence`와 `explicit_link_unreviewed`는 Nexus에 없는 이슈 링크와 기록에 기댄다 | 나머지 2개를 더한다 |
| 재승인 범위 | MoAI 그대로 / Scope와 Non-goals도 | 더 엄격하게: 범위가 넓어지는 수정은 승인을 받는다 | 목록에서 뺀다 |

## Non-goals

- boundary-checks(출처가 하나 더 붙는다), observe 모드, lenses, 도구로 SPEC 형식 검사.

## Plan

1. `risk-checklist.md`를 쓰고 `THIRD_PARTY_NOTICES`(사본 포함)에 두 출처로 올린다 — AC-1, AC-8.
2. SPEC 템플릿과 `spec.md`(Risks, 재승인 범위) — AC-2, AC-3, AC-6.
3. `build.md` drift 두 종류 — AC-5.
4. `review.md`와 `reviewer.md`(체크리스트, `REVIEW.md`), reviewer 버전 8, 생성 파일, 플러그인 0.15.0 — AC-4, AC-7, AC-9.
5. `builder.md`에서 가드 테스트(builder 버전 10) — AC-10.
6. 두 스킬의 지시 파일 우선순위에 `REVIEW.md` — AC-11.

## Amendments

- 1 (2026-12-13, after review): REQ-5 narrowed to code that deletes, moves or overwrites when it runs, and the reviewer uses the build log for mutation evidence; REQ-7 adds Intent; REQ-10 (builder) and REQ-11 (`REVIEW.md` precedence) added with AC-10 and AC-11; AC-8 test strengthened; Scope adds `builder.md`, `agent-contract.md`, `SKILL.md`, `tests/test_notices.py`. Approved by the user.
- 1b (2026-12-13, after the second review): REQ-4 uses the one trigger phrase ("deletes, moves, overwrites or migrates data or files, or changes a public interface, permissions or deployment"; "migrates" is new); Intent names build and the run-time trigger; REQ-11 and AC-11 cover the hub skill too, and Scope adds `skills/nexus/SKILL.md`. Approved by the user (approval ① again).

## Result

- AC-1: met — verify exit 0
- AC-2: met — verify exit 0
- AC-3: met — verify exit 0
- AC-4: met — verify exit 0
- AC-5: met — verify exit 0
- AC-6: met — verify exit 0
- AC-7: met — verify exit 0
- AC-8: met — verify exit 0
- AC-9: met — verify exit 0
- AC-10: met — verify exit 0
- AC-11: met — verify exit 0

빌드 기록: 바꾸기 전(HEAD 0ad86e5 내용) AC-1~AC-7, AC-10, AC-11의 verify는 실패했고, AC-8과 AC-9는 이미 통과했다(AC-8은 그 뒤 출처 테스트를 보강했다). 바꾼 뒤 AC 11개 모두 exit 0이다. AC-8 mutant probe: 임시 복사본에서 ECC 출처(고지 파일 세 곳의 Adapted text 항목, 체크리스트의 출처 줄)를 모두 지우면 exit 1. Amendment 1은 리뷰 지적을 반영한 것이다. 같은 리뷰의 SPEC 밖 지적(재승인 문장 2곳, `broken_reference` 처리, 체크리스트 8번 항목, branch or worktree)도 함께 고쳤다. 위험 조건 문구 통일은 REQ-4도 바꿔서 1b로 기록했다. Risks는 MoAI처럼 승인 뒤 재승인 없이 바꿀 수 있게 두었다.

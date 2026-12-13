# MoAI·ECC 출처 대조 후속 — 진행 계획

2026-12-13 · 대조 기준: MoAI-ADK `f497bd1`(v4), ECC `4adeee6`(v2.2.3)

## 대조 결과 요약

- 첫 커밋(776b2e6) 이후 고치면서 빠진 내용은 없다. 바뀐 것은 이름, 경로, 설정 위치, 버전뿐이다(파일마다 `git log -p`로 확인).
- 빠진 것은 모두 처음 가져올 때 고르지 않았거나 줄여 쓴 것이다.
- 원문 문장(5단어 연속 일치) 기준으로 원본 중 남은 비율은 규칙 파일 4–35%, 에이전트 7–24%, 출력 스타일 31%, 워크플로와 agent-contract 0–1%(문장을 새로 쓰고 규칙만 가져옴).
- 규칙 단위로는 MoAI 376개 중 277개(74%), ECC 64개 중 48개(75%)가 그대로 또는 바뀐 채로 남았다. 일부러 뺀 것(CLI, 카드 장부, lane, worktree, trailer, audit 단계)은 MoAI 45개, ECC 1개다.

## 결정

- 출처 표시: 원문 문장이 남은 파일(원래 표시가 있던 16개 원본)에만 파일마다 한 줄. 아이디어만 가져온 워크플로는 `THIRD_PARTY_NOTICES`에만 적는다. Apache-2.0 §4(b), 그리고 MoAI(`boundary-checks.md:20`)와 ECC(`commands/prp-*.md`)가 같은 방식으로 표시한다.
- 같은 세션 리뷰: MoAI처럼 막는다. 독립 리뷰어(에이전트, 서브에이전트, 새 세션)가 없으면 리뷰 결과는 blocked이고 커밋하지 않으며, 새 세션 리뷰를 안내한다.
- 리뷰어 검사 범위: `.nexus/dev.yaml`의 `commands.*`는 지금 폴더에서 돌리고 리뷰 전후 fingerprint로 소스가 바뀌지 않았는지 확인한다. 그 밖에 파일을 쓰는 검사는 `not_run`. worktree는 쓰지 않는다(추적되지 않는 설정, 의존성, 커밋 안 한 변경이 빠진다).

## 단계

변경마다 `/nexus:dev`의 build → review → finish를 거쳐 따로 커밋한다. 에이전트 원본을 바꾸면 에이전트와 플러그인 버전을 올린다.

| 단계 | 내용 | 확인 방법 | 상태 |
| --- | --- | --- | --- |
| A | **출처 표시 복구** (standard): 16개 원본에 짧은 한 줄(`<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->`), 생성 파일 반영, `skills/nexus/`·`skills/nexus-dev/`에 고지 파일과 라이선스 사본(`npx skills` 설치에도 따라가게), 고지 파일의 틀린 곳 수정(`commands/prp-implement.md`, verification-loop 역할, spec-template 출처, spec.md 원본, review 독립성 표현), ECC 아이디어 출처 추가, 빠지면 실패하는 테스트 | 단위 테스트, `render-agents --check`, 임시 폴더에 `npx skills` 설치 | 완료 (a095f2e) |
| B | **버그와 안전** (standard): SPEC 상태 통일(AC `withdrawn`은 사용자 승인, `implemented`·`completed`는 모든 AC가 met 또는 withdrawn일 때만), finish에서 비밀 파일과 `protected` 경로를 이름으로 지정받지 않으면 스테이징하지 않기, 같은 세션 리뷰 막기(`review.md`·`agent-contract.md`·`SKILL.md` 일치), 리뷰어가 설정된 검사 명령을 돌리고 fingerprint로 확인, `out-of-scope` 라벨 | 문서 간 일치 확인, `render-agents --check`, 리뷰 | 완료 (0ad86e5, C와 같은 파일을 고쳐서 한 커밋으로 합침) |
| C | **빠진 규칙 보충** (standard): 버그 수정은 재현 테스트부터, 재리뷰 때 지적마다 고치기 전 실패·고친 뒤 통과 증거, 백그라운드 에이전트 완료 알림 기다리기와 포그라운드 검사, flaky 테스트 판단, `set -o pipefail`, SPEC `verify:` 명령 읽고 실행, 에이전트 결과를 사용자 언어로 전달 | 같음 | 완료 (0ad86e5) |
| D | **큰 변경 위험 관리** (large, SPEC부터): SPEC `## Risks`(영향 범위, 롤백, 되돌릴 수 없는 효과)와 Decisions Undo 열, destructive-ops·change-impact 체크리스트(계획과 리뷰 관점), drift 종류 추가(`spec_oracle_conflict`, `broken_reference`), SPEC 수정의 재승인 기준, `REVIEW.md` 읽기 | SPEC의 AC (`docs/specs/SPEC-20261213-risk-checks.md`) | 완료 (SPEC completed) |

## 하지 않거나 미루는 것

- 나중 팩: web, react, rust, database 등 스택별 항목 44개(`docs/pack-plan.md`).
- 가치가 낮거나 설계와 맞지 않음: LSP 규칙, `@cc:` 주석, observe 모드, lenses, decide, 부모 SPEC, 커버리지 80% 강제, TDD 단계별 체크포인트 커밋(승인 ②와 충돌), `git pull --rebase`, boundary-checks(출처가 하나 더 붙음).

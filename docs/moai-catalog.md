# MoAI-ADK에서 가져올 항목

[modu-ai/moai-adk](https://github.com/modu-ai/moai-adk)에서 Nexus 팩으로 옮길 만한 항목을 정리한 목록이다. 원하는 항목의 체크박스를 고르면 `docs/pack-plan.md`에 반영한다.

## 기준 브랜치

- **`v4` 브랜치를 기준으로 본다.** 브랜치 436개 중 가장 최근에 커밋됐다(2026-12-07, `f497bd1`).
- **`v4`는 Rust로 새로 쓴 버전이다.** `main`과 공통 조상이 없는 별도 이력이다. `main`(Go)의 마지막 커밋은 2026-11-13이다.
- **라이선스는 Apache-2.0이다** (`main`과 `v4` 모두). 글을 가져와 고쳐 써도 된다. 대신 Nexus 저장소에 라이선스 사본을 두고, 원본 출처와 고친 사실을 `THIRD_PARTY_NOTICES`에 적는다. 설계 문서에 적었던 "GPL v3"는 옛 정보였다.

## 옮길 때 바꿔야 할 점

MoAI 워크플로는 전용 CLI(`moai spec`, `moai card`, `moai trailers` 등)와 묶여 있다. Nexus 팩에는 CLI를 넣지 않으므로 다음과 같이 바꾼다.

| MoAI | Nexus로 옮길 때 |
| --- | --- |
| `moai spec new`가 SPEC 파일 생성 | 스킬 폴더 안의 SPEC 템플릿을 복사해 쓴다 |
| `moai spec check`가 형식 검사 | 스킬 본문의 점검 목록으로 직접 확인한다 |
| `approval_digest`로 승인 기록 | 사용자가 승인한 날짜와 내용을 SPEC 앞부분에 적는다 |
| 카드·레인·리더(여러 창이 나눠 일하는 체계) | 뺀다. 한 세션이 단계를 차례로 진행한다 |
| `Moai-Spec` 커밋 트레일러 | 뺀다. 필요하면 커밋 본문에 SPEC 경로를 적는다 |
| 기본 에이전트 5개(plan·research·impl·audit·docs) | 스킬로 바꾼다. "하위 에이전트를 띄울 수 있으면 맡기고, 없으면 이 세션에서 한다"고 도구 중립적으로 쓴다 |

## 표기

- ⭐ 추천
- 🔀 이미 고른 ECC 항목과 겹친다. 합치는 방법을 함께 적었다.
- 줄 수는 `v4` 원본 기준이다.

## 1. 워크플로 (plan → spec → run → sync → audit)

MoAI의 핵심이다. 순서는 **PLAN**(SPEC 작성·승인) → **RUN**(테스트 먼저 구현) → **VERIFY**(인수 조건 검증) → **SYNC**(결과·문서 정리) → **AUDIT**(구현한 사람이 아닌 쪽이 검토) → 머지다.

**작은 변경에는 SPEC을 쓰지 않는다.** SPEC은 삭제, 권한, 보안, 배포 설정을 건드리는 위험한 변경에만 쓴다. 나머지는 짧은 계획만으로 진행한다.

| 선택 | 항목 | 원본 | 하는 일 | 제안 |
| --- | --- | --- | --- | --- |
| [ ] ⭐ | **spec** | `workflows/plan.md` 57L, `internal/sdd.md` 20L, `templates/spec/minimal.md`·`full.md` | 요구사항을 SPEC으로 쓴다: GEARS 형식(요구사항 한 줄에 `shall` 하나, `When` 요구사항마다 실패 경로 `IF…THEN`), 인수 조건(AC)마다 검증 명령, 범위(write / read-only / forbidden), 결정 표, `[NEEDS CLARIFICATION]` 표시, 사용자 승인 | `dev/spec` 신규. 템플릿 2개를 스킬 폴더에 넣는다 |
| [ ] ⭐ 🔀 | **plan** | `workflows/plan.md`의 사실·가정 분리, 위험도 분류 | 위험도를 먼저 나누고, SPEC이 필요한 변경인지 정한다 | ECC `planner`·`plan`·`change-impact`로 만드는 `dev/plan`에 합친다 |
| [ ] ⭐ | **run** (구현) | `workflows/run.md` 72L, `agents/impl.md` 86L, `internal/tdd-results.md` 17L | 승인된 SPEC 범위만 바꾼다. 테스트를 먼저 쓰고 기대한 이유로 실패하는지 본다. 기존 코드는 동작을 고정하는 테스트를 먼저 커밋한다. 모든 AC의 검증 명령을 실행하고, 결과를 passed / failed / not_run / blocked로 적는다 | `dev/run` 신규 |
| [ ] ⭐ | **sync** | `workflows/sync.md` 58L, `agents/docs.md` 69L | SPEC의 `## Result`에 AC별 증거를 적는다. SPEC과 구현의 차이를 누락, 요구 변경, 문서 불일치 등으로 나눠 보고한다. 문서를 코드에 맞춘다 | `dev/sync` 신규 |
| [ ] ⭐ 🔀 | **audit** | `workflows/audit.md` 80L, `references/audit.md` 71L, `agents/audit.md` 90L | 읽기 전용으로 검토한다. 구현한 세션은 검토하지 않는다. 지적마다 파일·줄·증거·차단 여부를 적고, 차단 항목을 먼저 쓴다 | `dev/pr-review`에 합친다. SPEC이 있으면 AC 기준으로 검토하는 단계를 더한다 |
| [ ] | **research** | `workflows/read.md` 49L, `agents/research.md` 68L | 질문 하나를 공식 문서나 코드로 답한다. 인용과 출처를 남기고 사실·추론·미확인을 나눈다 | `dev/research` 신규 |
| [ ] | **interview** | `internal/interview.md` 77L, `internal/questions.md` 18L | 프로젝트 정보를 사용자에게 묻는 질문 목록과 묻는 방식 | 보류. `project` 경로가 CLI와 강하게 묶여 있다 |

## 2. 품질 규칙 (CLI 의존 없음)

워크플로 스킬이 참고하는 짧은 규칙 파일들이다. 대부분 CLI 명령이 없어서 거의 그대로 옮길 수 있다. 각 스킬의 `references/` 폴더에 넣는다.

| 선택 | 항목 | 줄 수 | 내용 | 넣을 곳 |
| --- | --- | --- | --- | --- |
| [ ] ⭐ | core-rules | 51L | 작업 원칙 25개: 추측 대신 가정을 적기, 요청한 것만 고치기, 완료 조건을 테스트 가능한 문장으로 쓰기, 세 번 실패하면 보고, 증거 기반 보고 | 모든 워크플로 스킬 공통 |
| [ ] ⭐ | test-design | 13L | 실패하는 테스트 먼저, 경계값 N과 N+1, 시계·네트워크·HOME 의존 금지, 기대값은 원본 상수에서 가져오기 | `dev/run` |
| [ ] ⭐ | check-completeness | 18L | 검사는 실패하는 걸 한 번 봐야 완성이다. 출력만 하고 종료 코드로 실패하지 않는 검사를 잡아낸다 | `dev/run`, `dev/pr-review` |
| [ ] ⭐ | self-check | 32L | 검토를 요청하기 전 스스로 확인할 항목 | `dev/run` |
| [ ] ⭐ | change-claims | 41L | 변경 보고서에 쓰는 주장과 그 증거 | `dev/run`, `dev/pr-review` |
| [ ] | boundary-checks | 20L | 따로 만든 두 부분(생산자·소비자)이 만나는 곳의 검사 | `dev/run` |
| [ ] 🔀 | security-checklist | 39L | 인증, 입력, 비밀값, 외부 요청을 다루는 변경의 점검 목록 | ECC `security-review`로 만드는 `web/security`에 합친다 |
| [ ] | destructive-ops | 14L | 파일·브랜치·기록을 지우거나 덮어쓰는 변경의 점검 | `dev/pr-review` |
| [ ] | doc-claims | 21L | README, 릴리스 노트처럼 사용자가 읽는 문서의 주장 검증 | `dev/sync` |
| [ ] | decide | 22L | 질문을 하기 전에 분류하는 표: 읽어서 답할 수 있는 것, 사용자에게 물을 것, 직접 정할 것 | `dev/spec`. 리더·레인 부분은 뺀다 |
| [ ] | lenses | 10L | 분석 관점 4가지: 상태 기계, CI 지연 3구간, 다시 만든다면 남길 것, 리팩터링 위험 | `dev/plan` |
| [ ] | git-safety | 18L | 커밋·푸시·머지·브랜치 전환 전 점검 | `dev/change-summary` |
| [ ] | versioning | 97L | 버전 규칙과 릴리스 때 할 일 | 보류 |

## 3. 언어별 검증 명령

`references/languages/` 아래 11개 파일(27~40줄)이다. 잠금 파일을 보고 패키지 매니저를 고르는 방법, lint·타입 검사·테스트의 기본 명령, 흔한 함정(예: `vitest`가 감시 모드로 멈춤, `npx`가 몰래 설치함)을 담았다. 이미 고른 언어 팩의 `standards`나 `testing` 스킬에 합친다.

| 선택 | 파일 | 합칠 팩 |
| --- | --- | --- |
| [ ] ⭐ | javascript-typescript | `typescript` |
| [ ] ⭐ | rust | `rust` |
| [ ] ⭐ | java-kotlin | `java`, `kotlin` |
| [ ] | python | `python` |
| [ ] | go | `go` |
| [ ] | swift | `swift` |
| [ ] | c-cpp, csharp, php, ruby, lua | 해당 팩 없음. 고르면 팩을 새로 만든다 |

## 4. 번들 팩 스킬

`templates/bundle-packs/.claude/skills/` 아래 스킬들이다. 대부분 Claude Code 표현이 적다(`cc` 수치는 Claude 전용 표현이 나온 횟수).

| 선택 | 스킬 | 줄 수 | 내용 | 제안 |
| --- | --- | --- | --- | --- |
| [ ] ⭐ | moai-ref-llm-security | 289L, cc:1 | 프롬프트 인젝션 방어, OWASP LLM Top 10 | `web/llm-security` 신규. ECC 선택 목록에 없던 영역이다 |
| [ ] ⭐ | moai-ref-supply-chain | 345L, cc:0 | SBOM, 의존성 고정, 공급망 보안 | `web/supply-chain` 신규 |
| [ ] | moai-ref-secops | 159L + 모듈 450L | CI/CD, 컨테이너, API 운영 보안 | `web/secops` 신규, 또는 보류 |
| [ ] 🔀 | moai-ref-owasp-checklist | 162L, cc:0 | OWASP Top 10 점검 목록 | ECC로 만드는 `web/owasp-audit`에 합친다 |
| [ ] 🔀 | moai-ref-api-patterns | 198L, cc:0 | REST·GraphQL 설계, 오류 응답 형식 | ECC로 만드는 `web/api-design`에 합친다 |
| [ ] 🔀 | moai-ref-react-patterns | 195L, cc:0 | React·Next.js 컴포넌트와 상태 관리 | ECC로 만드는 `react/standards`에 합친다 |
| [ ] ⭐ | moai-ref-ui-polish | 208L + 참고 427L | UI 마감 디테일 (모서리 반경, 간격, 빈 상태 등) | `web/ui-polish` 신규 |
| [ ] | moai-ref-seo | 207L, cc:0 | canonical URL, 크롤링, 메타데이터 | `web/seo` 신규. 블로그 프로젝트에도 쓴다 |
| [ ] 🔀 | moai-ref-git-workflow | 217L, cc:1 | 브랜치 전략, Conventional Commits, PR 템플릿 | ECC로 만드는 `dev/change-summary`에 합친다 |
| [ ] 🔀 | moai-domain-database | 297L, cc:1 | PostgreSQL·MongoDB·Redis·Oracle·클라우드 DB | Oracle 부분(PL/SQL, 파티셔닝, 계층 쿼리)을 `database/oracle`의 출발점으로 쓴다 |
| [ ] | moai-workflow-docs-claim-check | 224L + 참고 356L | 공개 문서의 주장을 코드와 대조하는 읽기 전용 검사 | `dev/sync`에 합친다 |
| [ ] | moai-domain-humanize | 234L + 모듈 1240L | AI 문체 제거, 한국어 윤문 | `blog` 팩 후보 (콘텐츠 영역) |
| [ ] | moai-domain-svg-infographic | 391L + 스크립트 | 편집 가능한 SVG 인포그래픽 | `blog`·`video` 팩 후보. 스크립트가 있어 원칙 3(팩에 바이너리 금지)과 맞는지 확인이 필요하다 |
| [ ] | moai-domain-design-dna | 204L + 참고 359L | 참고 디자인에서 디자인 규칙 추출 | 보류 |
| [ ] | moai-domain-backend, moai-domain-frontend | 182L, 187L | 범용 백엔드·프론트엔드 안내 | 제외. ECC 항목과 겹치고 내용이 얕다 |

## 가져오지 않는 항목

- **MoAI 운영 체계**: `agent`, `leader`, `loop`, `update`, `improve`, `project` 경로와 `next-flow`, `landing-release`, `team-messages`, `build-slots`, `code-atlas`, `commit-trailers`, `routes.json`, `chains`. 모두 `moai` CLI의 카드·레인·랜딩 체계에 묶여 있다.
- **Claude Code 전용 스킬**: `moai-foundation-cc`(6,829줄, Claude Code 작성 키트), `moai-ref-cross-model-audit`(Claude 전용 표현 40회), `moai-html-report`(Claude 아티팩트 렌더러), `moai-harness-learner`, `moai-meta-harness`(폐기 예정 표시), `moai-workflow-loop`.
- **추가 에이전트**: `e2e-tester`, `manager-git`, `manager-design`, `manager-todo`, `super-advisor`. 필요한 내용은 위 스킬들이 이미 다룬다.

## 결정 (2026-12-09)

- **워크플로**: 1번의 ⭐ 항목(plan, spec, run, sync, audit)과 2번의 ⭐ 품질 규칙 5개를 가져온다. ECC `orch-pipeline`과 합쳐 `dev` 팩의 진입 스킬 하나로 만든다(v0.8부터 이름 `dev`). 단계 이름은 plan · spec · build · review · finish다. MoAI의 run과 sync는 `build`에, audit은 `review`에 들어간다. 구성은 `docs/pack-plan.md`의 `dev` 절에 있다.
- **MoAI CLI**: 가져오지 않는다. SPEC 형식 검사는 점검 목록으로 대신하고, 필요해지면 `nexus tool spec check`로 검사 부분만 옮긴다(`docs/design.md` 로드맵 「이후」).
- **설치 방식**: MoAI처럼 진입 스킬 하나에 단계 문서를 나눠 두는 구조를 쓴다. 플러그인은 쓰지 않는다.
- **3번(언어별 검증 명령)과 4번(번들 팩 스킬)**: 아직 고르지 않았다. 해당 팩을 옮길 때 정한다.

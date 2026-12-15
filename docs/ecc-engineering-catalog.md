# ECC 엔지니어링 항목 카탈로그

ECC에서 Nexus로 옮길 엔지니어링 항목을 고르기 위한 목록이다. 옮길 항목은 `[ ]`를 `[x]`로 바꾼다.

- 출처: [affaan-m/ECC](https://github.com/affaan-m/ECC) `main` 4adeee6 (2026-11-19), MIT 라이선스
- 범위: ECC 전체(스킬 328, 에이전트 72, 명령 99, 규칙 폴더 22) 중 엔지니어링 관련 항목. 제외한 항목은 맨 아래에 정리했다.
- 줄 수는 원본 파일 기준이다. Nexus로 옮길 때는 한 스킬당 200줄 안쪽으로 줄인다.

**표시**

| 표시 | 뜻 |
| --- | --- |
| 종류 S | 스킬 (`SKILL.md`, 그대로 옮기기 쉬움) |
| 종류 A | 에이전트 (Claude Code 서브에이전트 형식, 스킬로 변환 필요) |
| 종류 C | 명령 (Claude Code 슬래시 명령 형식, 스킬로 변환 필요) |
| 종류 R | 규칙 폴더 |
| ⭐ | 추천 (`dev` 팩 MVP 또는 실제 쓰는 스택: TypeScript·React, Rust, Java·Spring) |
| 🌐 | 전역(`~/.claude`)에 1월 버전이 이미 있음. 나중에 전역에서 빼고 Nexus로 옮길 대상 |
| ⚠ | Claude Code 전용 표현이 많음. Codex에서도 쓰려면 많이 고쳐야 함 |
| 🔧 | 브라우저를 쓰는 항목. 옮길 때 「브라우저 테스트 기준」(Playwright·agent-browser·Chrome DevTools MCP)에 맞춰 다시 쓴다 |

## 브라우저 테스트 기준

브라우저 테스트는 세 도구의 역할을 나눠 쓴다. 🔧 표시 항목은 옮길 때 이 기준으로 다시 쓴다.

| 도구 | 역할 | 쓰는 기능 |
| --- | --- | --- |
| [Playwright](https://playwright.dev) | CI에서 도는 E2E 테스트 코드. 핵심 사용자 흐름만 고정해 매번 실행한다 | 테스트 러너, 단언문, Chromium·Firefox·WebKit, 병렬·재시도, trace viewer |
| [agent-browser](https://github.com/vercel-labs/agent-browser) CLI | **기본 도구.** 화면 빠른 확인, 콘솔·네트워크 문제 조사, 새 흐름 탐색 | `open`, `snapshot`, `click`, `fill`, `screenshot`, `console`, `errors`, `network requests`·`request`(응답 본문 포함), `network route`(가로채기), `har`, `vitals`(Core Web Vitals), `record`(영상) |
| [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) | **성능·메모리 정밀 분석에만** 쓴다 | `lighthouse_audit`, `performance_start_trace`·`performance_analyze_insight`(LCP 원인 분석 등), `take_heapsnapshot`(메모리 누수) |

- **조사 순서**
  1. CI 실패: Playwright trace를 먼저 본다.
  2. 원인이 안 보이면 로컬에서 agent-browser로 재현하고 콘솔·네트워크를 조사한다.
  3. Lighthouse 점수, LCP가 느린 이유, 메모리 누수처럼 성능·메모리 문제일 때만 Chrome DevTools MCP로 넘어간다.
- **도구 호환**: Playwright와 agent-browser는 CLI라 Claude Code와 Codex에서 똑같이 쓴다. Chrome DevTools MCP는 두 도구 모두에 MCP로 등록해야 한다.
- **공식 스킬은 복사하지 않는다.** agent-browser는 `agent-browser skills get core`(사용법)와 `dogfood`(탐색형 테스트)를, Chrome DevTools MCP는 `chrome-devtools`, `a11y-debugging`, `debug-optimize-lcp`, `memory-leak-debugging` 등을 도구 버전에 맞춰 함께 배포한다. Nexus 스킬은 무엇을 확인할지만 정하고, 도구 사용법은 공식 스킬에 맡긴다.
- **설치**
  - Playwright: 각 프로젝트의 개발 의존성으로 설치한다.
  - agent-browser: Homebrew 등으로 CLI를 설치한다(현재 0.34.0 설치됨).
  - Chrome DevTools MCP: Claude Code는 `/plugin marketplace add ChromeDevTools/chrome-devtools-mcp` 후 `/plugin install chrome-devtools-mcp@chrome-devtools-plugins`, Codex는 `codex plugin marketplace add ChromeDevTools/chrome-devtools-mcp` 후 `codex plugin add chrome-devtools-mcp@chrome-devtools-plugins`.

## 선택 현황

- **선택 기준**: ⭐ 추천 항목 전체와 추가 요청 항목(Postgres, Oracle, Redis, MySQL, Python, Go, Vue, Kotlin, Swift, 웹·API 설계, i18n-sync, browser-qa, benchmark, vite-patterns, nextjs-turbopack)
- **Oracle**: ECC에 해당 항목이 없어 직접 작성한다.
- **워크플로 추가 선택**: `orch-pipeline`, `orch-change-feature`, `orch-fix-defect`, `prp-implement`, `tdd-workflow`, `verification-loop`를 추가로 골랐다. 별도 스킬로 옮기지 않고 MoAI 워크플로와 합쳐 `dev` 팩의 진입 스킬(v0.8부터 `dev`)(plan · spec · build · review · finish)에 넣는다. 구성은 `docs/pack-plan.md`의 `dev` 절에 있다.
- **Vue·Nuxt, Kotlin·Android, Swift·iOS**: 묶음 단위로 선택했다. 옮길 때 실제로 쓰는 항목만 남긴다(예: Android를 하지 않으면 `android-clean-architecture`, `compose-multiplatform-patterns` 제외).

---

## 1. 개발 작업 흐름 (`dev` 팩 후보)

### 1-1. 코드 리뷰

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | code-review | C | 289 | 로컬 변경 또는 GitHub PR 리뷰 체크리스트 | ⭐ 🌐 ⚠ |
| [x] | code-reviewer | A | 323 | 품질·보안·유지보수성 리뷰 | ⭐ 🌐 |
| [x] | pr-test-analyzer | A | 54 | PR 테스트가 실제 동작과 버그를 막는지 점검 | ⭐ |
| [x] | silent-failure-hunter | A | 59 | 삼켜진 에러, 잘못된 대체값, 누락된 에러 전파 점검 | ⭐ |
| [ ] | review-pr | C | 37 | 여러 리뷰 에이전트로 PR 종합 리뷰 | |
| [ ] | comment-analyzer | A | 54 | 주석의 정확성과 주석 부패 위험 점검 | |
| [ ] | type-design-analyzer | A | 50 | 타입 설계(캡슐화, 불변식 표현) 점검 | |
| [ ] | code-simplifier | A | 56 | 동작을 유지하며 코드를 단순하게 정리 | |
| [ ] | orch-review | C | 119 | diff를 리뷰해 차단 이슈 보고 | |
| [ ] | santa-method | S | 307 | 독립 리뷰어 두 명이 모두 통과해야 하는 교차 검증 | ⚠ |
| [ ] | astra-review | C | 124 | Claude가 쓴 코드를 Codex(GPT)로 교차 리뷰 | ⚠ |

### 1-2. 변경 요약·커밋·PR

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | conventional-commit-review | S | 106 | 스테이징된 변경으로 Conventional Commits 메시지 작성 | ⭐ |
| [ ] | commit-reviewer | A | 117 | 위와 같은 일을 하는 에이전트 버전 | |
| [x] | pr | C | 184 | 현재 브랜치로 PR 생성(템플릿 탐색, 변경 분석, 푸시) | ⭐ ⚠ |
| [ ] | prp-commit | C | 112 | 자연어로 커밋할 파일 지정 | |
| [ ] | git-workflow | S | 716 | 브랜치 전략, 커밋 규칙, 히스토리 정리 | 🌐(규칙 버전) |
| [ ] | github-ops | S | 162 | 이슈 분류, PR 관리, CI, 릴리스 | |

### 1-3. 계획·설계

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | planner | A | 221 | 기능·리팩터링 구현 계획 | ⭐ 🌐 |
| [x] | plan | C | 206 | 요구 재정리, 위험 평가, 단계별 계획. 확인 전 코드 수정 금지 | ⭐ 🌐 ⚠ |
| [x] | change-impact | S | 86 | 변경 전 영향 분석, 구현 후 계획과 실제 diff 비교 | ⭐ |
| [ ] | architect | A | 220 | 시스템 설계, 확장성, 기술 결정 | 🌐 |
| [ ] | code-architect | A | 80 | 기존 코드 패턴을 분석해 기능 아키텍처 설계 | |
| [ ] | code-explorer | A | 78 | 실행 경로를 따라가며 기존 기능 분석 | |
| [ ] | blueprint | S | 97 | 한 줄 목표를 PR 크기 단계로 나눈 계획 | |
| [ ] | intent-driven-development | S | 438 | 모호한 변경을 검증 가능한 인수 조건으로 정리 | |
| [ ] | product-capability | S | 142 | PRD·로드맵을 구현 가능한 기능 계획으로 변환 | |
| [ ] | prp-plan | C | 502 | 코드베이스 분석 기반의 상세 기능 계획 | ⚠ |
| [ ] | prp-prd | C | 447 | 문제 중심 PRD를 대화로 작성 | ⚠ |
| [ ] | plan-prd | C | 162 | 간단한 PRD 작성 후 계획으로 넘김 | ⚠ |
| [x] | prp-implement | C | 385 | 계획을 검증 루프와 함께 실행 | ⚠ → `nexus build` (5단계 검증만) |
| [ ] | feature-dev | C | 49 | 코드베이스 이해 중심의 기능 개발 안내 | |
| [ ] | architecture-decision-records | S | 180 | `docs/adr/`에 아키텍처 결정 기록 | |
| [ ] | context-and-decisions | S | 92 | 도메인 용어집(`CONTEXT.md`)과 결정 기록 관리 | |
| [x] | contract-first | S | 287 | 프론트·백엔드를 하나의 계약(OpenAPI 등) 기준으로 맞춤 | |
| [ ] | hexagonal-architecture | S | 277 | 포트·어댑터 구조 설계와 리팩터링 | |
| [ ] | search-first | S | 183 | 직접 짜기 전에 기존 라이브러리·도구부터 찾기 | ⚠ |
| [ ] | spec-miner | A | 217 | 기존 코드에서 동작 명세 추출 | |

### 1-4. 개발 오케스트레이션 (조사 → 계획 → TDD → 리뷰 → 커밋)

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | orch-pipeline | S | 121 | 아래 orch-* 스킬이 공유하는 단계별 파이프라인 | ⭐ → `dev` 뼈대(크기 분류, 승인 두 곳) |
| [ ] | orch-add-feature | S·C | 45 | 새 기능을 처음부터 끝까지 | |
| [x] | orch-change-feature | S·C | 43 | 기존 기능의 동작 변경 | → `nexus build` (테스트를 새 동작에 먼저 맞춤) |
| [x] | orch-fix-defect | S·C | 43 | 버그를 실패하는 테스트로 재현한 뒤 수정 | → `nexus build` (버그 재현 테스트 먼저) |
| [ ] | orch-refine-code | S·C | 44 | 동작을 유지하는 리팩터링 | |
| [ ] | orch-build-mvp | S·C | 49 | 설계 문서로 MVP 골격 만들기 | |
| [ ] | plan-orchestrate | S | 259 | 계획 문서를 단계로 나눠 실행 명령 생성 | |
| [ ] | story-lifecycle | S | 385 | 파일 기반 에픽 → 스토리 → 스프린트 관리 | |
| [ ] | epic-* (7개) | C | 22~26 | GitHub 이슈 기반 에픽 분해·동기화·리뷰 | |
| [ ] | dev-team | S | 203 | PM·아키텍트·개발자·QA 역할극으로 검토 | |

### 1-5. 테스트·검증

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | tdd-workflow | S | 594 | 실패하는 테스트 → 최소 구현 → 리팩터링 | 🌐 ⚠ → `nexus build` |
| [ ] | tdd-guide | A | 100 | TDD 진행 안내 | 🌐 |
| [x] | verification-loop | S | 150 | 빌드·타입·린트·테스트·보안·diff 6단계 검증 | 🌐 → `nexus build` |
| [ ] | test-coverage | C | 73 | 커버리지 분석과 누락 테스트 생성 | 🌐 |
| [ ] | checkpoint | C | 78 | 검증 후 작업 체크포인트 생성·확인 | 🌐 |
| [ ] | quality-gate | C | 52 | 파일 하나에 대한 포매터 품질 검사 | |
| [x] | e2e-testing | S | 327 | E2E 테스트 코드(Playwright, CI 실행). 실패 조사는 Playwright trace → agent-browser 재현 | ⭐ 🔧 |
| [ ] | e2e-runner | A | 141 | E2E 테스트 작성·실행 | 🌐 🔧 |
| [x] | browser-qa | S | 105 | 배포 후 UI 확인과 콘솔·네트워크 조사(agent-browser) | 🔧 |
| [ ] | click-path-audit | S | 245 | 모든 버튼의 상태 변화를 따라가며 버그 찾기(agent-browser) | 🔧 |
| [ ] | ai-regression-testing | S | 386 | AI로 만든 코드의 회귀 테스트 전략 | |
| [ ] | test-collaboration | S | 170 | 요구사항·위험·버그와 테스트 자산 연결 관리 | |
| [x] | benchmark | S | 95 | Core Web Vitals 기준선과 회귀 감지. 측정은 agent-browser `vitals`, 원인 분석·Lighthouse는 Chrome DevTools MCP | 🔧 |
| [ ] | canary-watch | S | 108 | 배포 후 URL·엔드포인트 상태 감시 | |
| [ ] | production-audit | S | 207 | 출시 전후 운영 준비 상태 점검 | |

### 1-6. 빌드 오류·리팩터링·문서

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [ ] | build-fix | C | 66 | 빌드 시스템을 찾아 빌드·타입 오류를 조금씩 수정 | 🌐 |
| [ ] | build-error-resolver | A | 123 | 빌드·TypeScript 오류 해결 | 🌐 |
| [ ] | refactor-clean | C | 84 | 죽은 코드를 단계별 검증과 함께 제거 | 🌐 |
| [ ] | refactor-cleaner | A | 94 | 죽은 코드·중복 정리 | 🌐 |
| [ ] | performance-optimizer | A | 455 | 성능 병목 분석과 최적화 | |
| [ ] | update-docs | C | 88 | 스크립트·스키마·라우트 기준으로 문서 동기화 | 🌐 |
| [ ] | update-codemaps | C | 76 | 구조를 요약한 코드맵 생성 | 🌐 |
| [ ] | doc-updater | A | 116 | 문서·코드맵 갱신 | 🌐 |
| [ ] | codebase-onboarding | S | 234 | 낯선 코드베이스의 온보딩 가이드 작성 | ⚠ |
| [ ] | code-tour | S | 254 | 파일·줄 단위 코드 투어(`.tour`) 작성 | |
| [ ] | inherit-legacy-style | S | 157 | 레거시 코드의 암묵적 규칙을 찾아 스타일 유지 | ⚠ |
| [ ] | issue-review | S·C | 313 | GitHub 이슈를 코드와 대조해 검토 | |
| [ ] | living-docs-governance | S | 147 | 장기 프로젝트 문서의 역할을 정해 부패 방지 | |
| [ ] | module-governance | S | 130 | 모듈별 에이전트 지침과 인터페이스 책임자 관리 | |
| [ ] | module-regression | S | 99 | 모듈 간 회귀를 `REGRESSION.md`로 관리 | |
| [ ] | brownfield-retrospective | S | 177 | 기존 프로젝트에 개발 프로세스를 소급 적용 | |

---

## 2. 공통 품질·설계

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [ ] | coding-standards | S | 551 | 이름 짓기, 가독성, 불변성, 품질 점검 | 🌐 |
| [ ] | rules/common (10개 파일) | R | — | 공통 코딩 스타일, 리뷰, 개발 흐름, Git, 보안, 테스트 규칙 | 🌐(8개) |
| [x] | security-review | S | 511 | 인증, 입력 처리, 시크릿, API 보안 체크리스트 | ⭐ 🌐 |
| [ ] | security-reviewer | A | 117 | 보안 취약점 탐지와 수정 | 🌐 |
| [x] | error-handling | S | 377 | 타입 있는 에러, 에러 경계, 재시도, 서킷 브레이커 | ⭐ |
| [x] | api-design | S | 524 | REST 이름 규칙, 상태 코드, 페이지네이션, 버전 관리 | |
| [x] | backend-patterns | S | 562 | 백엔드 아키텍처, DB 최적화(Node·Express·Next API) | 🌐 |
| [x] | accessibility | S | 162 | WCAG 2.2 AA 접근성 설계·점검. 빠른 확인은 agent-browser 접근성 트리, Lighthouse 점검은 Chrome DevTools MCP | 🔧 |
| [ ] | safety-guard | S | 65 | `rm -rf`, 강제 푸시 같은 파괴적 명령 차단 | |
| [ ] | documentation-lookup | S | 91 | Context7로 최신 라이브러리 문서 조회 | |
| [ ] | docs-lookup | A | 77 | 위와 같은 일을 하는 에이전트 버전 | |
| [ ] | content-hash-cache-pattern | S | 162 | SHA-256 내용 해시로 처리 결과 캐싱 | |
| [ ] | regex-vs-llm-structured-text | S | 221 | 정형 텍스트를 정규식과 LLM 중 무엇으로 파싱할지 판단 | |
| [x] | i18n-sync | S | 141 | 앱 로케일 JSON 번역·동기화 | |
| [x] | web-perimeter-owasp-2025-audit | S | 259 | OWASP Top 10:2025 기준 외부 노출면 점검 | |
| [ ] | security-bounty-hunter | S | 100 | 원격으로 악용 가능한 취약점 탐색 | |

---

## 3. TypeScript·JavaScript·Node (첫 파일럿 프로젝트, 웹 앱)

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | typescript-patterns | S | 592 | strict 설정, 타입 안전한 TS/JS 패턴 | ⭐ |
| [x] | rules/typescript (5개 파일) | R | — | TS 코딩 스타일·패턴·보안·테스트 규칙 | ⭐ |
| [x] | typescript-reviewer | A | 124 | 타입 안전성, 비동기 정확성, Node·웹 보안 리뷰 | ⭐ |
| [x] | vite-patterns | S | 450 | Vite 설정, 플러그인, HMR, 환경 변수, SSR | |
| [ ] | bun-runtime | S | 94 | Bun 런타임·패키지 매니저·테스트 러너 | |
| [ ] | nestjs-patterns | S | 231 | NestJS 모듈·컨트롤러·DTO 검증 | |
| [ ] | prisma-patterns | S | 401 | Prisma 스키마, 쿼리 최적화, 트랜잭션 | |
| [ ] | mcp-server-patterns | S | 70 | Node/TS SDK로 MCP 서버 만들기 | |

## 4. React·Next.js·프론트엔드 (첫 파일럿 프로젝트, 웹 앱)

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | react-patterns | S | 342 | React 18/19 훅, 서버·클라이언트 컴포넌트 경계, Suspense | ⭐ |
| [x] | react-testing | S | 424 | Testing Library, Vitest/Jest, MSW, axe 접근성 검사 | ⭐ |
| [x] | react-performance | S | 575 | React·Next.js 성능 최적화 | ⭐ |
| [x] | react-reviewer | A | 167 | 훅 정확성, 렌더 성능, 접근성 리뷰 | ⭐ |
| [ ] | react-review | C | 170 | 위 리뷰를 명령으로 실행 | |
| [ ] | react-build-resolver | A | 215 | Vite·webpack·Next.js 빌드 실패 해결 | |
| [ ] | react-build | C | 187 | 위 해결을 명령으로 실행 | |
| [ ] | react-test | C | 265 | React TDD 흐름 | |
| [x] | rules/react (5개 파일) | R | — | React 규칙 | ⭐ |
| [x] | rules/web (7개 파일) | R | — | 웹 공통 규칙(디자인 품질, 성능 포함) | |
| [ ] | frontend-patterns | S | 657 | React·Next.js 상태 관리, 성능, UI | 🌐 |
| [x] | nextjs-turbopack | S | 58 | Next.js 16+ 와 Turbopack | |
| [ ] | frontend-a11y | S | 443 | React·Next.js 접근성 패턴 | |
| [ ] | a11y-architect | A | 149 | 웹·네이티브 WCAG 2.2 설계 | |
| [ ] | frontend-design-direction | S | 172 | 운영 UI의 디자인 방향 설정 | |
| [ ] | design-system | S | 83 | 코드베이스에서 디자인 토큰 추출·일관성 점검 | |
| [ ] | make-interfaces-feel-better | S | 152 | 인터페이스를 다듬는 디자인 엔지니어링 디테일 | |
| [ ] | motion-foundations / motion-patterns / motion-advanced | S | 300 / 435 / 597 | React 애니메이션 토큰·패턴·고급 기법 | |
| [ ] | ui-demo | S | 466 | UI 데모 영상 녹화(agent-browser `record`) | 🔧 |
| [ ] | react-native-patterns | S | 326 | React Native·Expo 패턴 | |
| [ ] | rules/react-native (8개 파일) | R | — | React Native 규칙 | |

## 5. Rust (Nexus 자체)

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | rust-patterns | S | 500 | 소유권, 에러 처리, 트레잇, 동시성 | ⭐ |
| [x] | rust-testing | S | 501 | 단위·통합·비동기·속성 기반 테스트, 커버리지 | ⭐ |
| [x] | rust-reviewer | A | 103 | 소유권, 수명, 에러 처리, unsafe 리뷰 | ⭐ |
| [ ] | rust-build-resolver | A | 157 | cargo 빌드, 빌림 검사기, 의존성 오류 해결 | |
| [ ] | rust-review / rust-build / rust-test | C | 142 / 187 / 308 | 위 항목을 명령으로 실행 | |
| [x] | rules/rust (5개 파일) | R | — | Rust 규칙 | ⭐ |

## 6. Java·Spring (엔터프라이즈 프로젝트)

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | java-coding-standards | S | 384 | 이름 짓기, 불변성, Optional, 스트림, 예외 | ⭐ |
| [x] | springboot-patterns | S | 315 | 계층형 서비스, REST, 데이터 접근, 캐싱, 비동기 | ⭐ |
| [x] | springboot-security | S | 273 | Spring Security 인증·인가, CSRF, 시크릿 | ⭐ |
| [x] | springboot-tdd | S | 159 | JUnit 5, Mockito, MockMvc, Testcontainers | ⭐ |
| [ ] | springboot-verification | S | 232 | 빌드, SpotBugs·PMD·Checkstyle, 테스트 검증 | |
| [x] | jpa-patterns | S | 152 | JPA·Hibernate 엔티티, 관계, 쿼리 최적화 | ⭐ |
| [ ] | mybatis-patterns | S | 414 | MyBatis 매퍼, 동적 SQL 안전성 | |
| [x] | java-reviewer | A | 190 | Spring Boot·Quarkus 코드 리뷰 | ⭐ |
| [ ] | java-build-resolver | A | 275 | Maven·Gradle 빌드·의존성 오류 해결 | |
| [x] | rules/java (5개 파일) | R | — | Java 규칙 | ⭐ |
| [ ] | quarkus-patterns / -security / -tdd / -verification | S | 723 / 468 / 812 / 481 | Quarkus 3.x 전용 | |
| [ ] | tinystruct-patterns | S | 450 | tinystruct 프레임워크 전용 | |

## 7. 데이터베이스·데이터

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | database-migrations | S | 502 | 되돌릴 수 있는 마이그레이션, 무중단 변경 | |
| [x] | postgres-patterns | S | 148 | PostgreSQL 쿼리·스키마·인덱스·보안 | |
| [x] | database-reviewer | A | 100 | PostgreSQL 쿼리·스키마 리뷰 | |
| [x] | mysql-patterns | S | 413 | MySQL·MariaDB 패턴 | |
| [x] | redis-patterns | S | 404 | 캐싱, 분산 락, 속도 제한 | |
| [ ] | clickhouse-io | S | 445 | ClickHouse 분석 쿼리 | 🌐 |
| [x] | Oracle | — | — | ECC에 없음. PL/SQL, 시퀀스, 실행 계획, 페이징 등을 직접 작성 | 신규 작성 |
| [ ] | data-throughput-accelerator | S | 74 | 대용량 수집·백필·ETL 가속 | |

## 8. 인프라·배포

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [ ] | deployment-patterns | S | 428 | CI/CD, Docker, 헬스 체크, 롤백 | |
| [ ] | docker-patterns | S | 559 | Docker·Compose 로컬 개발, 컨테이너 보안 | |
| [ ] | kubernetes-patterns | S | 792 | 워크로드, RBAC, 프로브, 오토스케일 | |
| [ ] | terraform-patterns | S | 483 | Terraform·OpenTofu 구조와 상태 관리 | |
| [ ] | platform-factory | S | 92 | 재현 가능한 OCI 이미지, SBOM | |
| [ ] | flox-environments | S | 495 | Nix 기반 재현 가능한 개발 환경 | |
| [ ] | dashboard-builder | S | 109 | Grafana 등 모니터링 대시보드 | |
| [ ] | latency-critical-systems | S | 75 | 지연에 민감한 시스템 최적화 | |
| [ ] | pm2 | C | 276 | PM2 서비스 명령 생성 | ⚠ |
| [ ] | uncloud | S | 344 | Uncloud 클러스터 운영 | |

## 9. AI·에이전트 엔지니어링 (Nexus 개발에 참고)

| 선택 | 이름 | 종류 | 줄 | 설명 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [x] | skill-host-compat | S·C | 102 | 스킬이 Codex·Cursor에서도 안전한지 frontmatter와 Claude 전용 표현 검사 | ⭐ ⚠ |
| [ ] | agent-harness-construction | S | 100 | 에이전트 도구 정의와 관찰 형식 설계 | |
| [ ] | agentic-engineering | S | 141 | 평가 우선 실행, 작업 분해, 비용 고려 모델 선택 | |
| [ ] | ai-first-engineering | S | 52 | AI가 구현 대부분을 쓰는 팀의 운영 방식 | |
| [ ] | eval-harness | S | 305 | 평가 기반 개발(EDD) | 🌐 ⚠ |
| [ ] | agent-eval | S | 147 | Claude Code·Codex 등 에이전트 성능 비교 | |
| [ ] | cost-aware-llm-pipeline | S | 188 | LLM API 비용 최적화, 모델 라우팅 | |
| [ ] | prompt-caching-strategy | S | 187 | 프롬프트 캐시 적중률 최적화 | |
| [ ] | agent-security-hardening | S | 177 | 외부 입력을 다루는 에이전트 보안 강화 | |
| [ ] | mcp-dependency-review | S | 177 | MCP 설정의 가변 패키지 참조 정적 점검 | |
| [ ] | loop-design-check | S | 143 | 에이전트 루프의 실패 유형 점검 | |
| [ ] | iterative-retrieval | S | 212 | 서브에이전트 컨텍스트를 단계적으로 보강 | ⚠ |
| [ ] | parallel-execution-optimizer | S | 173 | 작업을 병렬 레인으로 나눠 속도 향상 | |
| [ ] | rules-distill | S | 265 | 여러 스킬에서 공통 원칙을 뽑아 규칙으로 정리 | ⚠ |
| [ ] | skill-stocktake | S | 246 | 스킬·명령 품질 점검 | ⚠ |
| [ ] | skill-scout | S | 141 | 새 스킬을 만들기 전에 기존 스킬 탐색 | ⚠ |
| [ ] | skill-comply | S | 75 | 스킬·규칙이 실제로 지켜지는지 시각화 | |
| [ ] | unified-memory | S | 199 | Claude·Codex 등 여러 에이전트가 맥락 공유 | |
| [ ] | agent-architecture-audit | S | 257 | LLM 앱의 12계층 구조 진단 | |
| [ ] | agent-introspection-debugging | S | 154 | 에이전트 실패의 자가 디버깅 | |
| [ ] | rag-pipeline-reviewer | A | 81 | RAG 파이프라인 리뷰 | |
| [ ] | mle-workflow / mle-reviewer | S·A | 348 / 162 | 운영용 머신러닝 엔지니어링 | |

## 10. 기타 언어·프레임워크 (지금 쓰는 스택이 아님)

필요한 언어만 고른다. 각 언어는 대체로 패턴 스킬, 테스트 스킬, 리뷰 에이전트, 빌드 오류 에이전트, 명령, 규칙 폴더로 구성된다.

| 선택 | 언어·프레임워크 | 포함 항목 |
| --- | --- | --- |
| [x] | Python | python-patterns, python-testing, python-reviewer, python-review, rules/python |
| [ ] | FastAPI | fastapi-patterns, fastapi-reviewer, fastapi-review |
| [ ] | Django | django-patterns, django-security, django-tdd, django-verification, django-celery, django-reviewer, django-build-resolver |
| [x] | Go | golang-patterns, golang-testing, go-reviewer, go-build-resolver, go-review, go-build, go-test, rules/golang |
| [x] | Kotlin·Android | kotlin-patterns, kotlin-testing, kotlin-coroutines-flows, kotlin-ktor-patterns, kotlin-exposed-patterns, android-clean-architecture, compose-multiplatform-patterns, kotlin-reviewer, kotlin-build-resolver, kotlin-review·build·test, gradle-build, rules/kotlin |
| [x] | Swift·iOS | swiftui-patterns, swift-concurrency-6-2, swift-actor-persistence, swift-protocol-di-testing, liquid-glass-design, foundation-models-on-device, ios-icon-gen, swift-reviewer, swift-build-resolver, rules/swift |
| [ ] | Dart·Flutter | dart-flutter-patterns, flutter-dart-code-review, flutter-reviewer, dart-build-resolver, flutter-review·build·test, rules/dart |
| [x] | Vue·Nuxt | vue-patterns, ui-to-vue, nuxt4-patterns, vue-reviewer, vue-review, rules/vue, rules/nuxt |
| [ ] | Angular | angular-developer, rules/angular |
| [ ] | C++ | cpp-coding-standards, cpp-testing, cpp-reviewer, cpp-build-resolver, cpp-review·build·test, rules/cpp |
| [ ] | C#·.NET | dotnet-patterns, csharp-testing, csharp-reviewer, rules/csharp |
| [ ] | F# | fsharp-testing, fsharp-reviewer, rules/fsharp |
| [ ] | PHP·Laravel | laravel-patterns, laravel-security, laravel-tdd, laravel-verification, laravel-plugin-discovery, php-reviewer, rules/php |
| [ ] | Ruby·Rails | rails-patterns, rails-security, ruby-reviewer, rules/ruby |
| [ ] | Perl | perl-patterns, perl-security, perl-testing, rules/perl |
| [ ] | Godot | godot-patterns, godot-testing, gdscript-reviewer |
| [ ] | PyTorch | pytorch-patterns, pytorch-build-resolver |
| [ ] | HarmonyOS | harmonyos-app-resolver, rules/arkts |

---

## 제외한 항목

엔지니어링과 관련이 적거나 ECC 자체에 묶인 항목이라 목록에 넣지 않았다.

- **ECC 자체 관리**: configure-ecc, ecc-guide, ecc-recipes, ecc-contribution-review, ecc-tools-cost-audit, agent-sort, auto-update, project-init, harness-audit, workspace-surface-audit, config-gc, config-health, security-scan, cost-tracking, cost-report, token-card, token-budget-advisor, context-budget, skill-health, skill-create
- **학습·세션·자동 루프**: continuous-learning(v1·v2), instinct-*, learn, learn-eval, evolve, promote, prune, projects, sessions, save-session, resume-session, ck, strategic-compact, autonomous-loops, autonomous-agent-harness, agentic-os, continuous-agent-loop, loop-start, loop-status, loop-operator, gan-*, delivery-gate, gateguard, hookify-*, plankton-code-quality, dmux-workflows, devfleet, team-builder, team-agent-orchestration, multi-*, santa-loop, council, council-multi-model, model-route, aside, plan-canvas, ui-canvas, nanoclaw-repl, nasiko-control-plane, terminal-opener, terminal-ops
- **비개발 업무**: 마케팅·콘텐츠·브랜드·SNS, 투자·재무·결제, 물류·조달·제조, 의료(healthcare-*, hipaa-compliance), 법무·계약, 과학 데이터베이스, 영상·미디어 생성
- **특수 도메인 엔지니어링**: 네트워크·홈랩(network-*, homelab-*, cisco-ios-patterns, netmiko-ssh-automation), 블록체인(defi-amm-security, evm-token-decimals, nodejs-keccak256, agent-payment-x402, roundhouse-x402), 예측 시장·Itô, 윈도우 데스크톱(windows-desktop-e2e, generating-python-installer), 리버스 엔지니어링(leanrea), 오픈소스 공개(opensource-*)

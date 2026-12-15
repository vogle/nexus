# 엔지니어링 팩 구성안

`docs/ecc-engineering-catalog.md`에서 선택한 54개 항목을 Nexus 팩으로 나눈 안이다. 팩 16개로 구성된다. `dev` 팩은 MoAI-ADK 워크플로를 합쳐 진입 스킬 하나로 바꿨다(`docs/moai-catalog.md`).

## 나눈 기준

1. **팩은 설치 단위다.** 프로젝트가 쓰는 기술 스택별로 팩을 나눈다. 같은 팩 안에서는 `--only`로 필요한 스킬만 고른다.
2. **한 가지 일은 스킬 하나로 합친다.** ECC에서 같은 일을 하는 스킬(S)·에이전트(A)·명령(C)은 하나의 스킬로 합친다. 예: `code-review` 명령 + `code-reviewer` 에이전트 → `dev`의 `review` 단계.
3. **규칙 폴더는 해당 언어의 `standards` 스킬에 넣는다.** MVP는 공유 파일(`CLAUDE.md`, `AGENTS.md`)에 쓰지 않고 스킬만 설치하기 때문이다(`docs/design.md` 구현 원칙 3).
4. **DB는 팩 하나로 묶는다.** DB마다 스킬이 한두 개뿐이라 `database` 팩 하나에 두고 `--only`로 고른다.
5. **외부 도구 의존은 스킬 단위로 선언한다.** 같은 팩이라도 스킬마다 필요한 도구가 다르다. 예: `web-qa/browser-qa`는 agent-browser만, `web-qa/perf`는 Chrome DevTools MCP도 필요하다.
6. **스킬 하나는 200줄 안쪽으로 줄인다.** 영어로 쓰고, frontmatter는 `name`과 `description`만 남기며(인자를 받는 스킬은 `argument-hint` 허용), Claude Code 전용 표현은 뺀다.
7. **설치 이름은 `<팩>-<스킬>`이다(v0.8).** 예: `react` 팩의 `review` → `react-review`. 길면 매니페스트의 `name`으로 줄인다(예: `ts-standards`, 이때도 팩 이름으로 시작한다). 팩 진입 스킬은 팩 이름 그대로(`dev`), 공통 팩 `core`의 스킬만 `nexus`다. `scripts/check-names`가 검사한다(설계 문서 「이름 규칙」).

## 팩 목록

표의 🌐는 전역(`~/.claude`)에 이미 있는 항목이다. 옮긴 뒤 전역에서 뺄 대상이다.

### `dev` — 개발 워크플로 (domain: engineering)

진입 스킬 `dev` 하나로 설치한다(공통 팩 `nexus`와 함께). `/dev <단계> <요청>`(Codex는 `$dev <단계> <요청>`)으로 부르고, 스킬은 해당 단계 문서만 읽는다.

```
setup (처음 한 번, 설정이 바뀔 때)

plan ──▶ spec ──▶ build ──▶ review ──▶ finish
          (large만)
```

| 단계 | 하는 일 | 원본 | 승인 |
| --- | --- | --- | --- |
| `setup` | 프로젝트 감지 → 확인·질문 → 승인 후 `.nexus/dev.yaml` 작성. 다른 단계가 검증 명령, 개발 방식, git·커밋 규칙, SPEC 폴더, 리뷰 차단 기준을 이 파일에서, 언어와 보호 경로를 `.nexus/project.yaml`(`/nexus setup`)에서 읽음 | MoAI v4 project·interview, MoAI v3 init 설정(`docs/moai-setup-analysis.md`) | 파일 쓰기 전 미리보기 승인 |
| `plan` | 작업 크기 분류(trivial / small / standard / large), 사실·가정 조사, 계획 | ECC orch-pipeline(크기 분류), planner(A)🌐, plan(C)🌐, change-impact(S), MoAI read·plan | standard는 여기서 승인 ① |
| `spec` | GEARS 요구사항, AC마다 검증 명령, 범위(write / read-only / forbidden), 결정 표 | MoAI plan·sdd, SPEC 템플릿 | large는 여기서 승인 ① |
| `build` | 테스트 먼저 → 구현 → 5단계 검증 → AC 검증 명령 실행 → SPEC 결과·문서 정리 | MoAI run·sync, ECC tdd-workflow, PRP prp-implement(검증 단계) | — |
| `review` | 구현하지 않은 쪽이 읽기 전용으로 검토. SPEC 범위 밖 변경, AC 증거 누락, 숨은 실패 확인 | code-review(C)🌐, code-reviewer(A)🌐, pr-test-analyzer(A), silent-failure-hunter(A), MoAI audit | — |
| `finish` | 작업 요약, Conventional Commit 메시지 → 확인 → 커밋, SPEC 완료 처리. `finish pr`이면 PR 제목·본문도 작성(푸시·PR 생성은 다시 확인) | conventional-commit-review(S), pr(C), MoAI spec close, superpowers finishing-a-development-branch(참고) | 커밋 확인 ② |

크기별 경로:

| 크기 | 기준 | 경로 |
| --- | --- | --- |
| trivial | 파일 1개, 몇 줄 | build → finish |
| small | 파일 1개 또는 함수 1개 | plan(짧게) → build → review → finish |
| standard | 파일 2~5개, 정할 것이 하나 | plan → build → review → finish |
| large | 여러 곳에 걸침, 새 외부 의존성, 공개 API, 열린 질문 여럿 | plan → spec → build → review → finish |

- 보안·공개 API를 건드리면 최소 standard, 삭제·권한·배포 설정·결제를 건드리면 large다.
- SPEC 파일 위치는 `docs/specs/SPEC-YYYYMMDD-<slug>.md`다.
- `references/`에 둘 MoAI 품질 규칙: core-rules, test-design, check-completeness, self-check, change-claims.
- MoAI CLI는 가져오지 않는다. SPEC 형식 검사는 점검 목록으로 대신하고, 필요해지면 `nexus tool spec check`를 추가한다(`docs/design.md` 로드맵 「이후」).
- 외부 도구: `gh`(PR 모드, 선택).
- 에이전트(설계 v0.7, 이름은 v0.8): `dev-researcher`(plan, 질문 하나씩 조사), `dev-slicer`(build 시작, 조각 나누기), `dev-builder`(조각마다 구현), `dev-documenter`(build 끝, 문서·SPEC Result 맞추기), `dev-reviewer`(review), `dev-finisher`(finish의 커밋·PR 초안, 사용자 템플릿 적용). 원본은 `references/agents/`, 도구별 파일은 `scripts/render-agents`가 만들고 setup이 승인 후 설치한다.

### `web` — 웹·API 설계와 보안 (domain: engineering)

| 스킬 | ECC 원본 | 외부 도구 |
| --- | --- | --- |
| `api-design` | api-design(S) | — |
| `contract-first` | contract-first(S) | — |
| `backend` | backend-patterns(S)🌐 | — |
| `error-handling` | error-handling(S) | — |
| `security` | security-review(S)🌐 | — |
| `owasp-audit` | web-perimeter-owasp-2025-audit(S) | — |
| `i18n` | i18n-sync(S) | — |
| `frontend` | rules/web (7개 파일) | — |

### `web-qa` — 브라우저 테스트 (domain: engineering)

> v0.8: 이 팩은 만들어진 결과물을 테스트하는 `qa` 팩에 합친다(설계 문서 「팩 구성」). 아래 스킬은 `qa-browser`, `qa-e2e`처럼 `qa-` 이름으로 옮긴다.

| 스킬 | ECC 원본 | 외부 도구 |
| --- | --- | --- |
| `browser-qa` | browser-qa(S) | agent-browser |
| `e2e` | e2e-testing(S) | Playwright(프로젝트 의존성), agent-browser |
| `perf` | benchmark(S) | agent-browser, Chrome DevTools MCP |
| `a11y` | accessibility(S) | agent-browser, Chrome DevTools MCP |

### `typescript` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | typescript-patterns(S), rules/typescript |
| `review` | typescript-reviewer(A) |
| `vite` | vite-patterns(S) |

### `react` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | react-patterns(S), rules/react |
| `testing` | react-testing(S) |
| `performance` | react-performance(S) |
| `review` | react-reviewer(A) |
| `nextjs` | nextjs-turbopack(S) |

### `vue` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | vue-patterns(S), rules/vue |
| `nuxt` | nuxt4-patterns(S), rules/nuxt |
| `review` | vue-reviewer(A), vue-review(C) |
| `from-design` | ui-to-vue(S) |

### `rust` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | rust-patterns(S), rules/rust |
| `testing` | rust-testing(S) |
| `review` | rust-reviewer(A) |

### `java` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | java-coding-standards(S), rules/java |
| `review` | java-reviewer(A) |

### `spring` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `patterns` | springboot-patterns(S) |
| `security` | springboot-security(S) |
| `tdd` | springboot-tdd(S) |
| `jpa` | jpa-patterns(S) |

### `python` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | python-patterns(S), rules/python |
| `testing` | python-testing(S) |
| `review` | python-reviewer(A), python-review(C) |

### `go` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | golang-patterns(S), rules/golang |
| `testing` | golang-testing(S), go-test(C) |
| `review` | go-reviewer(A), go-review(C) |
| `build-fix` | go-build-resolver(A), go-build(C) |

### `kotlin` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | kotlin-patterns(S), rules/kotlin |
| `testing` | kotlin-testing(S), kotlin-test(C) |
| `coroutines` | kotlin-coroutines-flows(S) |
| `review` | kotlin-reviewer(A), kotlin-review(C) |
| `build-fix` | kotlin-build-resolver(A), kotlin-build(C), gradle-build(C) |
| `ktor` | kotlin-ktor-patterns(S) |
| `exposed` | kotlin-exposed-patterns(S) |

### `android` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `architecture` | android-clean-architecture(S) |
| `compose` | compose-multiplatform-patterns(S) |

### `swift` (domain: engineering)

ECC에는 Swift 언어 전반을 다루는 패턴 스킬이 없다. `standards`는 규칙 폴더로 만든다.

| 스킬 | ECC 원본 |
| --- | --- |
| `standards` | rules/swift |
| `concurrency` | swift-concurrency-6-2(S) |
| `persistence` | swift-actor-persistence(S) |
| `testing` | swift-protocol-di-testing(S) |
| `review` | swift-reviewer(A) |
| `build-fix` | swift-build-resolver(A) |

### `ios` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `swiftui` | swiftui-patterns(S) |
| `liquid-glass` | liquid-glass-design(S) |
| `on-device-ai` | foundation-models-on-device(S) |
| `icons` | ios-icon-gen(S) |

### `database` (domain: engineering)

| 스킬 | ECC 원본 |
| --- | --- |
| `migrations` | database-migrations(S) |
| `postgres` | postgres-patterns(S) |
| `postgres-review` | database-reviewer(A) |
| `mysql` | mysql-patterns(S) |
| `redis` | redis-patterns(S) |
| `oracle` | 없음. 직접 작성(PL/SQL, 시퀀스, 실행 계획, 페이징, 락) |

### 팩에 넣지 않는 항목

- **skill-host-compat**: 스킬이 Codex에서도 동작하는지 검사하는 도구다. 팩 스킬이 아니라 Nexus 저장소의 CI 검사(또는 `nexus tool lint-skill`)로 만든다.

## 프로젝트별 설치 예시

| 프로젝트 | 팩 |
| --- | --- |
| 첫 파일럿 프로젝트(웹 앱) | `dev`, `web`, `web-qa`, `typescript`, `react`, `database --only <쓰는 DB>` |
| Nexus | `dev`, `rust` |
| Java 엔터프라이즈 | `dev`, `web --only api-design,contract-first,backend,error-handling,security`, `java`, `spring`, `database --only migrations,oracle` |
| 콘텐츠 프로젝트 | `blog` (콘텐츠), 필요하면 `dev` |

## 옮기는 순서

| 순서 | 팩 | 이유 |
| --- | --- | --- |
| 1 | `dev` (진입 스킬 `dev`, 공통 팩 `core`와 함께) | 1단계 수동 검증 대상(설계 문서). 모든 프로젝트에서 쓰는 워크플로 |
| 2 | `rust` | Nexus CLI를 Rust로 구현하기 전에 필요 |
| 3 | `typescript`, `react`, `web`, `web-qa` | 첫 파일럿 프로젝트(웹 앱) 실사용 |
| 4 | `java`, `spring`, `database` | 엔터프라이즈 프로젝트 실사용 |
| 5 | `python`, `go`, `vue`, `kotlin`, `android`, `swift`, `ios` | 해당 프로젝트를 시작할 때 |

각 팩은 옮긴 뒤 실제 프로젝트에서 한 번 이상 써 보고 다음 팩으로 넘어간다. 2~5번을 모두 옮기면 전역의 ECC 파일(🌐)을 정리한다.

## 설계 문서에 반영할 점

- **스킬 단위 의존성 선언**: `requires_mcp`, `requires_cli`를 팩이 아니라 스킬 항목에 둔다. `--only`로 고른 스킬의 의존성만 검사한다.
- **팩 사이 의존성은 MVP에서 지원하지 않는다**: `spring`은 보통 `java`와 함께 쓰지만, 자동으로 같이 설치하지 않고 설치 예시로 안내한다.

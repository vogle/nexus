# Nexus 에이전트 킷 설계 초안

2026년 12월 12일 · v0.11

## 변경 이력

- **v0.11 (안)** — Claude Code 플러그인 구조안을 정했다. 플러그인 하나 `nexus`에 모든 팩을 담아 명령을 `/nexus:dev`(짧게 `/dev`)로 하고, 저장소를 플러그인 표준 구조(루트 `skills/`, `agents/`)로 편다. `npx skills` 설치는 그대로 지원한다. 구현은 `docs/plans/20261212-plugin-structure.md`의 단계대로 하고, 이 판에서는 설계만 바꿨다. 「Claude Code 플러그인 구조 (v0.11 안)」 절.
- **v0.10** — 팩 공통의 세션 상태 파일과 Nexus 상태줄을 추가했다. 각 팩은 지금 하는 일(팩, 단계, 작업 이름, 진행, 검사 결과)을 core의 `scripts/state.mjs`(Node)로 `.nexus/.local/state/<세션 ID>.json`에 쓰고, core가 그것을 상태줄과 `/nexus status`에 보여 준다. 상태줄은 지금 쓰는 상태줄(MoAI 등)을 감싸서 그 아래에 한 줄만 붙인다. MoAI 상태줄의 "데이터가 없으면 칸을 숨긴다", "세션별 기록" 원칙을 참고했다(코드는 가져오지 않음). 「세션 상태와 상태줄」 절.
- **v0.9** — Codex 지원 범위를 정했다. 설계는 Claude Code 기준으로 하고, Codex는 같은 원본에서 자동으로 나오는 만큼(스킬, `render-agents`가 만드는 에이전트 파일)만 지원한다. Codex 0.175에서 스킬 인식과 `dev-researcher` 에이전트 실행을 확인했고, 프로젝트를 신뢰해야 `.codex/agents/`를 읽는다는 것을 알게 되어 `/dev setup` 보고에 안내를 넣었다. 「Codex 지원 범위」 절. 출력 스타일은 Nexus에 필요 없으므로 `/nexus setup`이 "안 함"을 추천하게 바꿨다.
- **v0.8** — 팩이 늘어날 것에 맞춰 이름과 구조를 정리했다. 이름에서 브랜드 접두어 `nexus-`를 빼고 팩 이름을 네임스페이스로 쓴다: 팩 진입 스킬은 `<팩>`(`/dev`), 그 밖의 스킬은 `<팩>-<스킬>`, 에이전트는 `<팩>-<역할>`(`dev-builder`). 공통 팩 `core`를 만들고 그 스킬 `nexus`가 공통 설정(`.nexus/project.yaml`), 출력 스타일, 설치된 팩 안내를 맡는다. 개발 설정은 `.nexus/dev.yaml`로 나눴다. 에이전트 이름을 하는 일에 맞춰 planner → slicer, docs → documenter로 바꾸고, builder 사다리 첫 단 이름을 `base` → `default`로 바꿨다(작업 시작 커밋 `base`와 겹쳐서). CLI 관련 설계는 「보류: Nexus CLI」 절로 모았다. 이름 검사 `scripts/check-names`와 공개용 글에서 내부 프로젝트 이름을 막는 규칙(`AGENTS.md`, `scripts/check-private-names`)을 추가했다. BMAD v7의 모듈 구조를 참고했다.
- **v0.7** — dev 팩에 에이전트 6개를 도입했다(researcher, planner, builder, docs, reviewer, finisher). 워크플로는 `nexus` 스킬에 그대로 두고, 에이전트는 단계 안의 일 하나를 맡는다. SPEC은 대화의 결정과 승인을 담으므로 메인 세션이 쓰고, planner는 승인된 계획·SPEC을 builder에 넘길 조각과 쓰기 범위로 나눈다. 문서 작업은 리뷰를 거치도록 review 앞에 둔다. finish의 커밋·PR 초안은 finisher가 사용자가 만든 템플릿대로 쓰고, 승인과 커밋은 메인 세션이 한다. 역할마다 도구별 기본 모델·effort를 에이전트 파일에 넣어 두고(Claude는 planner·reviewer opus/high, builder sonnet/high, finisher haiku/low, Codex는 sol 중심에 reviewer만 astra, builder는 `hard` 단위와 막힘에 따라 base → hard → escalate(fable/astra) 사다리로 올림), `.nexus/project.yaml`의 `agents`로 값 하나씩 덮어쓸 수 있다. 에이전트 파일은 `npx skills`가 설치하지 않으므로 setup이 승인 후 복사한다. MoAI v4의 기본 에이전트 구조와 출력 스타일을 고쳐 썼다.
- **v0.6** — 프로젝트 설정을 추가했다. `nexus` 스킬의 `setup` 단계가 프로젝트를 감지하고, 확인과 질문을 거쳐 승인 후 `.nexus/project.yaml`을 쓴다. 다른 단계는 이 파일에서 언어, 검증 명령, 개발 방식, git·커밋 규칙, SPEC 폴더, 리뷰 차단 기준, 보호 경로를 읽는다. MoAI v4 `/moai project`의 인터뷰 방식을 가져왔고, v3의 설정 30개 중 두 도구에 공통으로 쓸 수 있는 항목만 남겼다. 분석은 `docs/moai-setup-analysis.md`에 있다. 저장소는 비공개 `github.com/vogle/nexus`로 정했다. 저장소, 진입 스킬(`/nexus`), 설치 이름 접두어(`nexus-`)를 모두 같은 이름으로 맞춰 출처가 바로 보이게 하는 제품형 구성이다(MoAI, gstack과 같은 방식). 나중에 CLI를 만들면 같은 저장소에 둔다. org 저장소 이름에는 `vogle-` 접두어를 붙이지 않는다.
- **v0.5** — 설치는 `npx skills`로 하고, Nexus는 팩 저장소로 운영한다. `npx skills`가 잠금 파일(커밋, 내용 해시), 복원, 수정 감지, 업데이트, 제거, Claude Code·Codex 동시 설치를 이미 지원하기 때문이다. Rust CLI 개발은 조건부 로드맵으로 옮겼다. 비교는 `docs/install-comparison.md`에 있다.
- **v0.4** — `dev` 팩을 개발 워크플로(plan → spec → build → review → finish)로 정했다. 뼈대는 ECC `orch-pipeline`의 작업 크기 분류이고, 위험한 변경에는 MoAI의 SPEC 형식과 증거 기록을 쓴다. 워크플로는 진입 스킬 `nexus` 하나로 설치하고(`/nexus plan`, `$nexus plan`), 다른 스킬은 `nexus-` 접두어를 붙여 설치한다. Claude Code 플러그인 방식은 쓰지 않는다. MoAI CLI는 가져오지 않는다. MoAI-ADK 라이선스가 Apache-2.0임을 확인해 반영했다.
- **v0.3** — Claude Code와 Codex를 v0.1부터 함께 지원하기로 했다. 팩 ID는 단순 ID로 두고 분류는 `domain` 항목으로 분리했다. 팩 저장소는 비공개로 운영한다. 두 도구에서 함께 쓰는 스킬 작성 규칙을 추가했다. 1단계 검증의 주 도구를 Claude Code로 정했다. 브라우저 테스트는 CI 테스트에 Playwright, 기본 확인·조사에 agent-browser, 성능·메모리 분석에 Chrome DevTools MCP를 쓰도록 나눴고, 팩이 필요로 하는 MCP 서버와 CLI를 매니페스트에 선언하도록 했다.
- **v0.2** — 구현 언어를 Rust로 변경했다. 바이너리와 팩을 분리하는 원칙, 파일 스키마 예시, 버전 규칙, 공유 파일과 로컬 편집 정책을 추가했다. 단계별 완료 기준을 측정 가능하게 바꾸고, 이전 논의의 장기 구상을 「장기 구상」 절에 정리했다.
- **v0.1** — 최초 초안.

## 제품 정의

Nexus는 반복 작업에 필요한 AI 스킬과 템플릿을 팩으로 묶어, 프로젝트마다 필요한 것만 설치할 수 있게 하는 개인용 에이전트 킷이다. SajuCards 저장소에는 개발용 팩을, Vogle Studio의 콘텐츠 저장소에는 블로그·영상용 팩을 설치하는 식으로 사용한다.

첫 목표는 서로 다른 두 저장소에서 동일한 팩을 설치하고 업데이트할 수 있게 만드는 것이다. 실제 작업에서 반복이 확인된 워크플로부터 팩으로 만든다.

장기적으로는 Core, Domain Packs, Platform Adapters로 이루어진 모듈형 에이전트 킷(Modular Agent Kit)을 지향한다. 선택 설치가 핵심 기능이다. 다만 Nexus 개발이 SajuCards 같은 실제 프로젝트보다 시간을 더 쓰지 않도록, 확장은 필요가 확인된 뒤에 한다.

## 기존 도구와의 관계

| 도구 | 하는 일 | Nexus와의 관계 |
| --- | --- | --- |
| [`npx skills`](https://github.com/vercel-labs/skills) (Vercel Labs) | Git 저장소의 스킬을 골라 Claude Code·Codex 등 여러 에이전트에 프로젝트 단위로 설치 | **설치 도구로 쓴다.** 잠금 파일(`skills-lock.json`: 커밋, 내용 해시), `install` 복원, `check` 수정 감지, `update`·`remove`, `--rename`, 비공개 저장소를 지원한다. 비교는 `docs/install-comparison.md`. |
| Claude Code 플러그인 마켓플레이스 | 플러그인(스킬, 에이전트, hook, 출력 스타일 묶음) 설치와 업데이트 | **Claude Code의 주 설치 방법으로 옮긴다(v0.11 안).** Codex CLI도 같은 마켓플레이스로 플러그인을 설치한다. 「Claude Code 플러그인 구조」 절. |
| [MoAI-ADK](https://github.com/modu-ai/moai-adk) | 단일 바이너리로 프로젝트에 에이전트 구성을 설치하고, plan → spec → run → sync → audit 워크플로를 제공 | 배포 방식을 참고하고, 워크플로 스킬을 고쳐 써서 가져온다(`docs/moai-catalog.md`). |

처음에 Nexus CLI를 직접 만들려던 이유는 다음 세 가지였다. 1·2번은 `npx skills`가 이미 지원하고, 3번은 팩 저장소의 태그와 설치 이름 규칙으로 대신한다. 그래서 CLI는 만들지 않고 팩 저장소로 운영한다(v0.5). 대체 방법이 불편해지면 `npx skills`를 감싸는 얇은 래퍼부터 검토한다.

1. 잠금 파일로 같은 구성을 다른 저장소나 새 체크아웃에서 그대로 재현한다.
2. 설치 당시 체크섬으로 사용자가 수정한 파일을 감지하고, 업데이트나 제거 때 덮어쓰지 않는다.
3. 팩 단위로 버전을 관리하고, 업데이트할 버전 범위를 프로젝트마다 정한다.

## 용어

- **팩(pack)**: 함께 배포되는 스킬 묶음이다. 예: `dev`, `blog`.
- **팩 ID**: 슬래시 없는 단순한 이름(`dev`, `blog`, `java`)을 쓴다. 팩 ID는 한 번 정하면 바꾸지 않는다.
- **도메인(domain)**: 팩을 묶어 보기 위한 분류다(예: `engineering`, `content`). 팩 ID에 넣지 않고 매니페스트의 `domain` 항목에 적는다. 분류가 바뀌어도 팩 ID와 설치된 파일은 그대로다.
- **스킬(skill)**: 팩 안에서 골라 설치할 수 있는 최소 단위다. `SKILL.md`와 그 스킬이 쓰는 템플릿·참고 파일을 담은 폴더 하나다. 설치 이름은 「이름 규칙」을 따른다(예: `dev`, `react-review`).
- **어댑터(adapter)**: 팩 원본을 도구별 설치 경로와 형식에 맞추는 부분이다.
- **관리 대상 파일**: Nexus가 설치했고 잠금 파일에 체크섬이 기록된 파일이다.

## 팩 구성

| 팩 | 도메인 | 진입 스킬 | 제공하는 작업 | 순서 |
| --- | --- | --- | --- | --- |
| `core` | `core` | `nexus` | 공통 설정, 설치된 팩, 다음에 할 일 | 완료 (v0.8) |
| `dev` | `engineering` | `dev` | 개발 워크플로: setup → plan → spec → build → review → finish | MVP |
| `blog` | `content` | `blog` | 콘텐츠 브리프, 초안 작성, 발행 전 검토 | MVP |
| `arch` | `engineering` | `arch` | RFP·원시 자료를 설계서로 | 후속 |
| `qa` | `engineering` | `qa` | 만들어진 결과물 테스트 (`docs/pack-plan.md`의 `web-qa`를 합친다) | 후속 |
| `video` | `creative` | `video` | 쇼츠·롱폼 대본, 컷 목록, 자막 초안, 편집 브리프 | 후속 |
| `game` | `creative` | `game` | 게임 기획과 에셋 (코드는 `dev`와 함께 쓴다) | 후속 |
| `picturebook` | `creative` | `picturebook` | 동화책 | 후속 |
| `marketing` | `marketing` | `marketing` | 채널별 캠페인 문안, 소재 가설, 실험 기록 | 후속 |

- 설계(RFP → 설계서)와 디자인(화면)이 영어로 둘 다 design이라 팩 이름에 `design`을 쓰지 않는다. `storybook`은 UI 개발 도구 이름과 겹쳐 쓰지 않는다.
- 웹디자인은 공개된 도구를 쓴다. 반복되는 작업이 확인되면 팩을 검토한다.

엔지니어링 팩(`dev`, `web`, `web-qa`, 언어·프레임워크별 팩, `database` 등 16개)의 구성과 옮기는 순서는 `docs/pack-plan.md`에 정리했다. ECC에서 가져올 항목 목록은 `docs/ecc-engineering-catalog.md`에 있다.

영상 팩은 편집자가 바로 쓸 수 있는 작업 지시서까지 제공한다. 실제 컷 편집과 렌더링 자동화는 반복되는 편집 패턴이 확인된 뒤 검토한다.

템플릿은 그것을 쓰는 스킬 폴더 안에 둔다(예: `skills/brief/templates/brief.md`). 사용자의 콘텐츠 경로에는 설치하지 않는다. 그러면 템플릿도 스킬과 같은 방식으로 설치·업데이트·제거된다.

## 구현 원칙

1. **(보류) Rust 단일 바이너리** — 「보류: Nexus CLI」 절로 옮겼다.
2. **(보류) 바이너리와 팩 분리** — 같은 절.
3. **팩에는 컴파일된 바이너리를 넣지 않는다.** 팩에는 텍스트 파일(`SKILL.md`, 템플릿, 참고 문서)과 플랫폼에 상관없이 도는 스크립트만 둔다. CLI를 만들면 스킬의 보조 기능은 `nexus tool <이름>` 하위 명령으로 넣는다.
4. **팩 원본과 어댑터를 분리한다.** 팩은 도구와 무관한 형식으로 작성하고, 어댑터가 도구별 경로로 설치한다.
5. **Nexus는 자기가 만든 파일만 관리한다.** MVP에서는 `AGENTS.md`, `CLAUDE.md`처럼 여러 주체가 함께 고치는 공유 파일에 쓰지 않는다.
6. **소스 주석, 설명 문자열, 스킬 본문은 영어로 쓴다.** 매니페스트의 `description`, `SKILL.md`, 코드 주석이 대상이다. 설계 문서 같은 내부 문서는 한국어로 쓸 수 있다.
7. **스킬은 Claude Code와 Codex에서 함께 쓸 수 있게 작성한다.**
   - `SKILL.md`의 frontmatter에는 공통 항목인 `name`, `description`만 쓴다. Claude Code 전용 항목(`allowed-tools` 등)은 쓰지 않는다.
   - 예외: 인자를 받는 스킬은 `argument-hint`를 쓸 수 있다(v0.6). Claude Code는 자동완성 메뉴에 힌트로 보여 주고, Codex는 이 키를 무시한다. 단계 이름 자동완성은 두 도구 모두 지원하지 않으므로, 팩 진입 스킬(`dev` 등)은 인자 없이 부르면 단계 목록을 선택지로 보여 준다.
   - 본문에 특정 도구의 기능 이름을 쓰지 않는다. "Bash 도구로 실행한다", "서브에이전트에게 맡긴다" 대신 "다음 명령을 실행한다"처럼 쓴다.
   - 팩 저장소의 CI에서 frontmatter에 `name`, `description`, `argument-hint` 외의 키가 없는지 검사한다.
8. **브라우저 테스트는 세 도구의 역할을 나눠 쓴다.**
   - **Playwright**: CI에서 에이전트 없이 도는 E2E 테스트 코드. 핵심 사용자 흐름만 고정한다. 결과가 일정하고, 실행 비용이 없고, WebKit까지 테스트할 수 있기 때문이다.
   - **agent-browser**: 기본 도구. 화면 빠른 확인, 콘솔·네트워크 문제 조사, 새 흐름 탐색에 쓴다. CLI라 Claude Code와 Codex에서 똑같이 동작한다.
   - **Chrome DevTools MCP**: Lighthouse 감사, 성능 트레이스 분석(LCP 원인 등), 메모리 누수 분석에만 쓴다.
   - 조사 순서: CI 실패는 Playwright trace부터 보고, 로컬에서 agent-browser로 재현한다. 성능·메모리 문제일 때만 Chrome DevTools MCP로 넘어간다.
   - 도구가 함께 배포하는 공식 스킬은 도구 버전에 맞춰 바뀌므로 팩에 복사하지 않는다. Nexus 스킬은 무엇을 확인할지만 정한다.
9. **팩이 필요로 하는 외부 도구는 선언만 하고 설치하지 않는다.** 매니페스트의 스킬 항목에 `requires_mcp`(MCP 서버 이름)와 `requires_cli`(CLI 이름)를 적는다. 같은 팩이라도 스킬마다 필요한 도구가 다르므로 스킬 단위로 선언하고, `--only`로 고른 스킬의 의존성만 검사한다. MCP 설정 파일은 공유 파일이라 Nexus가 쓰지 않는다. 팩 사이 의존성(예: `spring`이 `java`를 필요로 함)은 MVP에서 지원하지 않고 설치 예시로 안내한다. CLI를 만들면 `nexus add`와 `nexus doctor`가 대상 도구에 MCP 서버가 등록돼 있는지, CLI가 `PATH`에 있는지 확인하고, 없으면 설치 방법을 출력한다.

## 이름 규칙 (v0.8)

| 종류 | 형식 | 예 |
| --- | --- | --- |
| 공통 팩의 스킬 | `nexus` (유일한 예외) | `/nexus setup` |
| 팩 진입 스킬 | `<팩>` | `/dev plan`, `/blog` |
| 그 밖의 스킬 | `<팩>-<스킬>` | `react-review` |
| 에이전트 | `<팩>-<역할>` | `dev-builder` |
| 팩 설정 파일 | `.nexus/<팩>.yaml` | `.nexus/dev.yaml` |

- **브랜드 접두어를 붙이지 않는다.** 직접 입력하는 이름이 짧아지고(`/nexus-dev plan` 대신 `/dev plan`), 팩 이름이 네임스페이스 역할을 한다. 출처는 `skills-lock.json`의 `source`와 스킬 설명의 첫 단어 "Nexus"로 알 수 있다. 브랜드 이름은 공통 스킬 `nexus`, 설정 폴더 `.nexus/`, 출력 스타일 `Nexus`에만 남는다.
- **같은 말을 반복하지 않는다** (`dev-dev`, `react-react` ✗).
- **이름은 저장소 전체에서 겹치지 않는다.** 설치하면 모든 스킬이 도구별 폴더 하나(`.agents/skills/<이름>/`)에 모이기 때문이다. `scripts/check-names`가 이름 규칙, 폴더와 `name` 일치(v0.11: 이름의 `:`를 `-`로 바꾼 것이 폴더), 중복, `packs.json`, 공통 팩의 팩 목록을 검사한다. 에이전트 이름은 `scripts/render-agents`가 검사한다.
- **짧은 이름의 위험**: Claude Code는 이름이 같으면 개인 전역 스킬(`~/.claude/skills/`)을 프로젝트 스킬보다 먼저 실행한다(Claude Code 문서 "Resolve skills that share a name"). 그래서 `/nexus status`와 `/dev setup`이 같은 이름의 개인 스킬을 찾아 알린다.
- **참고**: BMAD v7은 모든 스킬에 `bmad-`를 붙이고, 추가 모듈은 모듈 이름을 넣는다(`bmad-creative-agent-director`). Nexus는 이름 길이를 줄이려고 브랜드 접두어를 뺐다. 경로로 이름을 자동으로 만들다 `tech-writer-tech-writer`처럼 반복된 사례(BMAD #1422)가 있어, Nexus는 이름을 frontmatter에 직접 쓰고 검사만 한다.

## 공통 팩 `core` (v0.8)

- `core` 팩의 스킬 `nexus`는 모든 팩이 함께 쓰는 것을 맡는다. `/nexus setup`은 공통 설정 `.nexus/project.yaml`과 출력 스타일을, `/nexus`(또는 `/nexus status`)는 설치된 팩, 설정 파일, 이름 충돌, 다음에 할 일을 보여 준다. 팩 목록은 `skills/nexus/references/packs.md`다. BMAD의 `core-tools` 모듈(`bmad` 에이전트)과 같은 역할이다.
- 다른 팩은 core가 함께 설치돼 있다고 본다(`packs.json`의 `requires: ["core"]`). `npx skills`는 팩 의존성을 처리하지 않으므로, 팩의 setup이 `.nexus/project.yaml`이 없으면 `/nexus setup`을 권하고, `nexus` 스킬이 없으면 설치 명령을 보여 준 뒤 기본값으로 진행한다.
- 출력 스타일 원본은 core에 하나만 둔다. 다른 팩은 `nexus` 스킬 폴더의 파일을 읽는다.
- 설치:

  ```bash
  npx skills add vogle/nexus --skill nexus nexus:dev -a claude-code -a codex   # core + dev
  npx skills add vogle/nexus --list                                            # what the repository offers
  ```

  (v0.11 1단계에서 팩 폴더가 없어져 팩 폴더째 설치하는 줄을 없앴다. 팩을 골라 설치할 때는 `--skill`로 스킬 이름을 고른다.)

## 세션 상태와 상태줄 (v0.10)

팩이 늘어나도 "이 세션이 지금 무엇을 하고 있나"를 한곳에서 보여 주려고, 상태를 저장하는 위치와 형식은 core가 정하고 각 팩은 쓰기만 한다. 상태줄과 `/nexus status`는 어느 팩이 썼는지 몰라도 같은 칸으로 보여 주므로, 새 팩을 추가해도 core를 고치지 않는다.

```
.nexus/.local/state/<session_id>.json   ← 모든 팩이 같은 형식으로 쓴다 (git 무시)
        ↑ 쓰기 (state.mjs set/clear)         ↓ 읽기
  dev · blog · video ...                core: 상태줄(statusline.sh, .line 파일), /nexus status(state.mjs list)
```

- **형식**: `pack`, `stage`, `title`, `progress`(`done`/`total`/`unit`), `checks`(`pass`·`fail`·`running`), `note`, 그리고 스크립트가 넣는 `branch`, `updated_at`. 팩만의 정보는 `note` 한 줄로만 보여 준다. 기준 문서는 `skills/nexus/references/state.md`.
- **세션 맞추기**: 스킬 `SKILL.md`의 `${CLAUDE_SESSION_ID}`는 Claude Code가 지금 세션 ID로 바꿔 준다(2026-12-11 `claude -p`로 확인. 참조 파일 `workflows/*.md`에는 바뀌지 않으므로 ID와 명령은 `SKILL.md`에 둔다). 상태줄 명령도 입력으로 `session_id`를 받으므로 같은 세션이 쓴 파일만 보여 준다. 다른 터미널의 작업이 섞이지 않는다. `/clear`하면 세션 ID가 바뀌어 Nexus 줄이 사라진다.
- **오래된 정보는 숨긴다**: 12시간이 지났거나 기록한 브랜치가 지금 브랜치와 다르면 보여 주지 않는다. 데이터가 없거나 깨졌으면 Nexus 줄을 생략한다(MoAI 상태줄이 상관없는 SPEC을 보여 준 문제를 피하려는 것).
- **쓰는 때 (dev)**: 단계 시작(setup 제외), build의 슬라이스 통과와 검사 결과, review 판정, finish 커밋 뒤 지움. 상태는 표시용이고 어떤 단계도 이것을 읽어 판단하지 않는다(「단계 사이 인계」의 "숨은 상태 없음" 원칙 유지).
- **권한과 경로**: 매번 권한을 묻지 않도록 스킬 frontmatter `allowed-tools`에 그 스크립트 명령만 허용한다(dev는 `node "${CLAUDE_PROJECT_DIR}/.claude/skills/nexus/scripts/state.mjs"`, nexus는 `${CLAUDE_SKILL_DIR}`). 명령에는 항상 `--project "${CLAUDE_PROJECT_DIR}"`를 넘긴다. 스킬 글의 `${CLAUDE_PROJECT_DIR}`는 Claude Code가 세션의 프로젝트 폴더로 바꾸지만, 셸의 같은 이름 환경 변수는 다른 곳에서 물려받은 값일 수 있어서(이 저장소 세션에서 `/Users/allan`으로 확인) 스크립트는 환경 변수를 읽지 않는다. 제목은 작은따옴표로 감싼다(`$`, 백틱 확장 방지). `nexus`를 전역에만 설치했으면 dev는 기록을 건너뛴다. `claude --continue`로 이어 가도 세션 ID는 그대로다(확인).
- **느려지지 않게**: 측정(2026-12-11, 이 Mac)으로 정했다.
  - 상태줄은 갱신할 때마다 돈다. 그래서 Python·Node 없이 `sh`만 쓰고, 새 프로세스도 거의 띄우지 않는다. 기록할 때 상태줄에 쓸 값(만료 시각, 브랜치, 검사 결과, 팩, 단계, 작업 이름, 진행, 메모)을 `.line` 파일에 한 줄씩 미리 만들어 두고, 상태줄은 그 파일을 읽어 만료 시각과 브랜치를 확인한 뒤 색을 입혀 한 줄로 이어 붙인다. 세션 ID는 `sed` 대신 셸 문자열 처리로 꺼내고, 브랜치는 `git`을 실행하지 않고 `.git/HEAD`를 직접 읽으며, `statusline.sh`는 새 셸로 띄우지 않고 같은 셸에서 읽어 실행한다(`.`). 남는 프로세스는 `date` 하나다. 측정: Nexus 부분 약 6 ms(셸 시작과 입력 읽기 11 ms 제외). 원래 상태줄(약 200 ms) 대비 전체 증가분은 대략 10 ms 안팎이다. 프로세스를 띄우는 첫 `sh` 판은 약 34 ms, 첫 Python 판은 약 20 ms였다. 원래 상태줄은 Nexus를 거치지 않고 그대로 실행된다.
  - 기록은 변경 하나에 몇 번뿐이라 Node(시작 35 ms)로 쓴다. `npx skills`로 설치하므로 Node는 반드시 있다. Python은 보장되지 않고, Windows에서는 `python3`이 스토어 바로가기일 수 있다.
  - 진짜 비용은 기록 명령 하나하나가 모델 왕복을 늘리는 것이다. 그래서 dev 스킬은 기록 명령을 그 단계가 어차피 하는 다른 도구 호출과 같은 메시지에 병렬로 보내게 한다. 단계 시작을 hook(`UserPromptSubmit`)으로 모델 없이 기록하는 방법은 써 본 뒤 검토한다.
- **상태줄 (Claude Code)**: 상태줄은 하나만 적용되므로(개인 `.claude/settings.local.json` > 프로젝트 > 사용자), `install-statusline`이 개인 설정의 `statusLine`을 짧은 `sh` 명령으로 바꾼다. 이 명령은 원래 상태줄 명령을 같은 입력으로 그대로 실행하고, 이어서 `statusline.sh`를 실행한다. saju처럼 MoAI 3줄이 있으면 4번째 줄로 붙는다. 원래 설정은 같은 명령 안의 `# nexus-wrap:` 주석에 base64로 넣어 둔다. 원래 설정을 git 무시 파일에 따로 두지 않는 이유는 `git clean`으로 지워지면 되돌릴 수 없고, 작업 트리의 파일이 실행할 명령을 정하게 되기 때문이다(리뷰 지적). `statusline.sh`가 없으면 원래 상태줄만 나온다. `/nexus setup` 9단계가 `--dry-run`으로 보여 주고 승인 후 개인 설정의 `statusLine` 키 하나만 바꾼다. `uninstall-statusline`은 원래 설정으로 되돌린다. 깨진 JSON이면 아무것도 쓰지 않고, 심볼릭 링크인 설정 파일은 링크를 유지한 채 대상 파일을 고친다.
- **Codex**: 세션 ID가 채워지지 않아 기록하지 않는다. 상태줄도 Claude Code 전용이다(「Codex 지원 범위」 규칙 1).
- **모양과 아이콘**: 팩과 단계는 대문자로, 작업 이름은 쓴 그대로 보여 준다. (v0.11) 부분마다 256색을 입힌다: 아이콘과 팩은 굵은 보라, 단계는 굵은 하늘색, 작업 이름은 밝은 회색, 진행은 호박색, 검사 결과는 초록·빨강·노랑, 메모는 흐린 회색, 구분점은 회색. `NO_COLOR`가 있으면 색을 끈다. 그래서 `.line` 파일은 팩, 단계, 작업 이름, 진행, 메모를 따로 담은 여덟 줄이다. 아이콘은 두 세트 중 설치할 때 고른다(`install-statusline --icons emoji|nerd`, 명령 안의 `nexus_icons`).

  | 세트 | 모양 | 장점 | 단점 |
  | --- | --- | --- | --- |
  | `emoji` (기본) | `🧭 DEV · BUILD · Add payment retries · 2/5 slices · ✅` | 어느 터미널에서나 보이고, 복사해도 뜻이 통한다 | 두 칸 폭이라 터미널에 따라 줄 폭 계산이 어긋날 수 있다. 색을 바꿀 수 없고 글자보다 튄다 |
  | `nerd` | `󰆌 DEV · BUILD · Add payment retries · 2/5 slices · 󰄬` | 한 칸 폭이라 줄 폭 계산이 맞는다. 다른 부분과 같은 256색을 입힌다(결과는 초록·빨강·노랑). Nerd Font 상태줄과 모양이 맞는다 | Nerd Font가 없으면 네모로 보인다 |

  Nerd Font 아이콘은 md-compass_outline(U+F018C), md-check(U+F012C), md-close(U+F0156), md-timer_sand(U+F051F)다. 사용자 상태줄이 쓰는 Material Design 세트(md-robot 󰚩, md-memory 󰍛)에 맞췄다. 감쌀 상태줄의 명령이나 그 명령이 가리키는 스크립트에 Nerd Font 글자(사설 영역 문자)가 있으면 `nerd`를 추천하고, 없으면 `emoji`를 추천한다. 아이콘은 `.line` 파일에 넣지 않고 `statusline.sh`가 붙이므로, 세트를 바꿔도 상태를 다시 기록할 필요가 없다.
- **구현**: `skills/nexus/scripts/state.mjs`(Node 표준 모듈만), `statusline.sh`(POSIX sh), 테스트 `tests/test_state.py`(Python unittest가 두 스크립트를 실행해 확인).

## 저장소를 나누는 기준 (v0.8)

- **지금은 저장소 하나에 모든 팩을 둔다.** `npx skills`가 스킬·폴더 단위로 설치하고 잠금 파일에 스킬별 내용 해시를 기록하므로, 한 팩을 고쳐도 다른 팩을 쓰는 프로젝트의 파일은 바뀌지 않는다. `render-agents`, 이름 규칙, 팩 사이 문서 형식을 한곳에서 관리할 수 있다. BMAD(개발·창작·창업 모듈), Anthropic knowledge-work-plugins(역할별 플러그인), wshobson/agents도 저장소 하나에 여러 영역을 둔다.
- **나누는 경우**: 팩에 실행 코드나 도구가 많아질 때(영상 렌더링, 게임 엔진 연동), 공개 범위가 다를 때(범용 팩만 공개), 릴리스 주기나 관리하는 사람이 다를 때. BMAD도 테스트(TEA), 게임(GDS), CLI(bmad-loop)는 별도 저장소로 뒀다.
- **개발팀 포지션은 팩으로 나눈다.** 다른 사람이 다른 시점에 하고 결과를 문서로 넘기는 일(설계자 → `arch`, QA → `qa`)은 팩으로, 한 흐름 안에서 부르는 일꾼(slicer, builder, reviewer)은 에이전트로 둔다. 팩끼리는 문서 형식(설계서 → SPEC)으로 잇는다. `npx skills`가 팩 의존성을 처리하지 못하므로 공통 문서 형식은 원본 한 곳에 두고 스크립트로 각 팩에 복사한다.
- **공개**: 이 저장소는 비공개로 두고, 공개할 때 다듬은 범용 팩만 새 공개 저장소로 옮긴다. 이 저장소의 설계 문서와 이력에는 내부 프로젝트 이름이 있다. 공개될 수 있는 글(주석, 스킬과 에이전트 본문, 커밋, PR)에는 내부 이름을 쓰지 않는다(`AGENTS.md`, `scripts/check-private-names`). 공개 전에 LICENSE 파일을 넣는다(Apache-2.0 권장: 가장 많이 가져온 MoAI-ADK와 같다).

## 프로젝트 설정 (`.nexus/project.yaml`, `.nexus/<팩>.yaml`)

설정 파일은 두 종류이고, 모두 저장소에 커밋한다. 파일마다 쓰는 쪽이 하나다(v0.8).

| 파일 | 쓰는 쪽 | 형식 | 담는 값 |
| --- | --- | --- | --- |
| `.nexus/project.yaml` | `/nexus setup` (core) | `skills/nexus/references/project-schema.json` | 목적, 언어 4가지(대화, 문서, 커밋, 주석), 보호 경로, 출력 스타일 설치 여부, 각 값의 출처 |
| `.nexus/dev.yaml` | `/dev setup` | `skills/nexus-dev/references/dev-schema.json` | 검증 명령(test, build, lint, typecheck, format, integration, run_check), 개발 방식(`tdd` / `preserve-then-change`), git(흐름, 기본 브랜치, 변경별 브랜치, 자동 커밋, 푸시 방식, PR 제안 여부), 커밋 규칙, SPEC·계획 폴더, 버전 방식, 에이전트, 템플릿, 리뷰 차단 기준, 각 값의 출처 |

- **만드는 방법**: 매니페스트, CI, git 기록, 지시 파일, 기존 MoAI 설정을 읽어 값을 감지한다 → 표 하나로 확인받는다 → 목적과 언어처럼 읽을 수 없는 값만 묻는다 → 파일 내용(바꿀 때는 차이)을 보여 주고 승인 후 쓴다.
- **`git`과 `commits`는 dev에 둔다.** 두 번째 팩도 커밋을 하게 되면 공통으로 옮긴다.
- **우선순위**: 이번 요청 > `CLAUDE.md`·`AGENTS.md`·`CONTRIBUTING.md` > `.nexus` 파일 > 스킬 기본값.
- **쓰는 범위**: 각 setup은 자기 파일 하나만 쓴다. `CLAUDE.md`·`AGENTS.md`에 넣을 내용이 있으면 붙여 넣을 문장만 보여 준다. 예외는 Claude Code 출력 스타일(core), 에이전트 파일과 사용자가 원할 때 복사하는 커밋·PR 템플릿 예시(dev), 이전 형식 옮기기(dev)다. 각각 따로 승인을 받는다.
- **이전 형식 옮기기**: v0.7까지는 `.nexus/project.yaml` 한 파일에 모두 썼다. `/dev setup`이 dev 값을 `.nexus/dev.yaml`로 옮기고(역할 이름 `planner` → `slicer`, `docs` → `documenter`), 공통 값은 남긴다. 두 파일의 차이를 보여 주고 승인 후에만 쓴다. `/nexus setup`은 이전 형식을 보면 `/dev setup`을 먼저 하라고 안내한다.
- **출력 스타일 (Claude Code)**: 원본은 core 스킬의 `references/output-style.md` 하나다. 모든 팩 스킬이 단계 안에서 두 도구 모두 이 규칙(단계 배너, 진행 보드, 말투, 확인 결과 표시)을 따른다. `/nexus setup`은 Claude Code에서 별도 승인을 받아 `.claude/output-styles/Nexus.md`로 복사할 수 있고, 그러면 모든 대화에 적용된다. 스타일 선택은 사용자가 `/output-style Nexus`로 하며(`.claude/settings.local.json`에 저장됨), Nexus는 `settings*.json`을 고치지 않는다. (v0.9) 스킬은 실행 중에 이 규칙을 이미 따르므로 Nexus를 쓰는 데 출력 스타일은 필요 없다. 설치하면 스킬 밖의 모든 대화까지 바뀌고, 같은 규칙이 두 번 들어가며, 다른 키트의 스타일(saju의 `MoAI-Easy`)과 부딪힌다. 그래서 setup은 "안 함"을 추천하고, 설치를 고르면 다시 시작한 뒤 `/output-style Nexus`를 쓰라고 안내한다(Claude Code는 스타일 파일 목록을 세션을 시작할 때만 읽는다. saju에서 `Unknown output style "Nexus"`로 확인). 설치 여부는 `output_style: installed | declined`로 기록한다. MoAI v4 `MoAI-Style`을 고쳐 썼다. (v0.12) 사용자 결정으로 Claude Code 플러그인이 같은 파일을 `outputStyles`로 내보내고 `force-for-plugin: true`로 강제한다. 플러그인이 켜진 모든 프로젝트에서 모든 응답이 `nexus:Nexus` 스타일을 따르고 사용자가 고른 스타일보다 우선한다. 플러그인 설치에서는 setup 8단계를 건너뛴다. 스타일은 색 이모지로 색을 낸다(배너 💠, 진행 막대 🟪⬜, 체크 ✅❌⏭️⛔, 리뷰 🔴🟡⚪🟢). 채팅에는 ANSI 색을 쓸 수 없고, 아이콘 옆에는 늘 글자를 둔다.
- **파일이 없을 때**: 각 단계는 한 번 알리고 setup을 권한 뒤 템플릿 기본값으로 진행한다. `.nexus/project.yaml`이 없으면 사용자의 언어로 답하고 문서·커밋은 영어로 쓰며, 기본 보호 경로를 지킨다.
- **전역 기본값**: 1단계에서는 만들지 않는다. 프로젝트마다 같은 값이 반복되면 `~/.nexus/defaults.yaml`을 검토한다.

## 에이전트 (dev 팩, v0.7)

워크플로(단계 순서, 승인 ①②, 판정 기록)는 `dev` 스킬의 `workflows/*.md`에 그대로 둔다. 에이전트는 단계 안의 일 하나를 맡는 일꾼이다. 부모(메인) 세션이 에이전트를 차례로 띄우고, 돌려받은 결과를 직접 확인한 뒤 다음으로 넘어간다. MoAI v4의 기본 에이전트 구조를 고쳐 썼다.

### 구성

| 에이전트 | 단계 | 하는 일 | 쓰기 | 차수 |
| --- | --- | --- | --- | --- |
| `dev-researcher` | plan 4단계 | 질문 하나를 코드나 공식 문서로 조사해 인용·출처·읽은 시각·버전과 함께 돌려준다. 질문마다 하나씩 병렬로 띄운다 | 읽기 전용 | 2차 |
| `dev-slicer` | 승인 ① 뒤, build 전 | 승인된 계획·SPEC과 코드를 읽고 조각, 조각별 쓰기 범위, AC별 확인 명령, 영향받는 테스트, 열린 질문을 돌려준다 | 읽기 전용 | 1차 |
| `dev-builder` | build | 작업 조각 하나를 테스트 먼저 구현한다. 한 번에 하나만 띄운다 | `scope` 안 | 1차 |
| `dev-documenter` | build 5단계, review 전 | SPEC `## Result`, 문서, CHANGELOG, 주석 줄을 이미 한 변경에 맞춘다. 어긋남 분류(누락·수정 필요)는 메인이 한다 | 문서 경로와 지정한 파일의 주석 줄만 | 2차 |
| `dev-reviewer` | review | 독립 리뷰. 발견 사항만 돌려주고 판정은 부모가 기록한다 | 읽기 전용 | 1차 |
| `dev-finisher` | finish | 커밋 메시지와 PR 본문 초안을 템플릿대로 쓴다 | 읽기 전용 | 1차 |

```
plan ───▶ [researcher × N] ──▶ 메인: 계획 (large는 spec에서 메인이 SPEC 작성) ──① 승인
      ──▶ [slicer] 조각 + 쓰기 범위 + 확인 명령
build ──▶ [builder] 조각마다 (scope = slicer의 쓰기 범위) ──▶ 메인: 범위·결과 재확인, 검증 5단계 ──▶ [documenter]
review ─▶ [reviewer] ──▶ 메인: 판정 기록
finish ─▶ [finisher] 초안 ──▶ 메인: 리뷰한 트리인지 확인 ──② 승인 ──▶ 커밋 (push·PR은 별도 확인; v0.16부터 `git.commit`·`git.push`가 `auto`면 조건을 만족할 때 묻지 않음)
```

- SPEC은 메인이 쓴다. 사용자가 대화에서 고른 선택과 승인이 들어가므로 대화 맥락이 없는 에이전트는 쓸 수 없다(MoAI v4도 같다). slicer는 승인 ① 뒤에 승인받은 내용만 쪼갠다. 계획은 plan 단계에서 메인이 세우고, slicer는 그 계획을 builder 단위로 나누는 일만 한다(v0.8에서 planner에서 이름을 바꾼 이유). 쪼개다 열린 질문이 나오면 메인이 사용자에게 묻고, 계획이 바뀌면 다시 승인을 받는다.
- 문서 작업은 finish가 아니라 review 앞에 둔다. 문서도 리뷰를 거쳐 커밋되게 하기 위해서다(MoAI v4의 impl → docs → audit와 같은 순서).
- finish의 승인 ②, 커밋 실행, push·PR 확인은 메인 세션이 한다. 에이전트는 사용자에게 물을 수 없고, 바깥으로 나가는 작업은 별도 확인이 필요하기 때문이다(사용자가 `git.commit`·`git.push`를 `auto`로 고른 경우만 예외). finisher는 초안만 만든다.
- v0.16: `git.commit: auto`와 `git.push: auto`를 고를 수 있다. 기본값은 둘 다 `ask`다. 자동 커밋은 리뷰 `pass`(trivial은 통과한 체크가 있고 실패 없음), fingerprint 일치, 빠지는 파일 없음, 초안의 `Unfilled`와 커밋 분리 제안 없음일 때만 하고, 아니면 승인 ②로 돌아간다. 자동 push는 이번 finish가 만든 커밋만 나갈 때 force 없이 하고, 다른 커밋이 섞이거나 거부되면 멈추고 묻는다. 브랜치 질문(`branch_per_change: ask`)은 자동이 아니다. SPEC 닫기는 커밋 전에 해서 같은 커밋에 넣는다(sha 대신 커밋 제목을 적는다). PR·merge·배포·force push는 계속 별도 확인이다. 위험은 사용자가 고른다.
- trivial 등급은 에이전트를 거치지 않는다. 넘기는 비용이 일보다 크다.
- **worktree는 만들지 않는다.** 모든 단계와 에이전트는 사용자가 세션을 시작한 checkout에서 작업한다. 사용자가 이미 worktree 안에서 시작했으면(Claude Code `-w`, Codex worktree, Conductor·Vibe Kanban 같은 앱) 그 안에서만 작업한다. 에이전트에 `isolation: worktree`를 쓰지 않는다. 새 worktree가 지금 HEAD가 아니라 기본 브랜치에서 갈라지고, 절대 경로로 원래 checkout에 쓰는 문제가 보고되어 있기 때문이다(anthropics/claude-code#56137). superpowers의 `using-git-worktrees`처럼 사용자가 정한 작업 공간을 존중하는 쪽을 택했다.
- **가져오지 않는 것: 카드 장부와 lane.** MoAI v4의 카드 장부(SQLite에 카드·AC·예약·메모 기록)와 lane·leader(여러 세션이 각자 worktree에서 카드를 처리하고 leader가 통합)는 여러 세션이 한 저장소에서 동시에 작업할 때 충돌을 막는 장치다. Nexus는 한 세션이 한 변경을 처리한다. 장부가 하던 일은 slicer의 쓰기 범위, builder의 `blocked`와 질문, GitHub 이슈와 변경별 브랜치가 맡는다. 안전하게 만들려면 CLI, DB, git 훅, 세션 간 메시지가 필요하고 대부분 Claude Code 전용 기능에 묶인다. 한 저장소에서 세션 2개 이상을 자주 동시에 돌리게 되면 Vibe Kanban, Orbit 같은 기존 도구부터 검토한다.

### 계약 (`references/agent-contract.md`)

- **넘기는 것**: `task`, `scope`(쓰기 / 읽기만 / 금지 경로), `base`(현재 HEAD), `refs`(먼저 읽을 참고 문서), 필요하면 `head`, `commands`. 대화 맥락은 넘기지 않는다.
- **돌려받는 것**: 첫 줄은 `RESULT <role> <ok|blocked|not_run> <target>`로 고정한다. 본문에는 바꾼 파일, 실행한 명령과 종료 코드, 주장 목록(`change-claims`), 질문을 담는다.
- **에이전트의 `ok`는 증거가 아니다**: 부모가 `git status`, 범위, 테스트를 다시 확인한다.
- **깊이는 한 단계**: 에이전트는 다른 에이전트를 띄우지 않고 사용자에게 묻지 않는다. 결정이 필요하면 `blocked`와 질문을 돌려주고, 부모가 사용자에게 묻는다.
- **builder 규칙**: 쓰기 전에 HEAD가 `base`와 같은지 확인한다. 커밋, push, 의존성 설치, 설정 파일 수정은 하지 않는다. 범위 밖 파일이 필요하면 고치지 않고 `blocked`로 끝낸다.
- **대체 경로**: 설치된 에이전트 → 원본 지시문을 채운 일반 서브에이전트 → (review만) 새 세션, Codex는 `codex exec -s read-only` → 같은 세션(review는 제외: 독립 리뷰어가 없으면 결과는 blocked이고 finish로 가지 않는다, v0.14). 대체 경로를 쓰면 결과에 밝힌다.

### 원본과 설치

```
skills/nexus-dev/references/
├── agent-contract.md
├── agents/
│   ├── researcher.md  slicer.md  builder.md  documenter.md  reviewer.md  finisher.md   ← 원본 = 대체 템플릿
│   ├── claude/dev-<role>.md                                                ← 생성물
│   └── codex/dev-<role>.toml                                               ← 생성물
└── templates/
    ├── commit.example.md
    └── pr.example.md
scripts/render-agents      ← 원본 → 생성물 (Python 표준 라이브러리만 사용). `--check`로 생성물이 최신인지 확인한다 (CLI를 만들면 흡수)
```

- `<스킬>/agents/`에는 두지 않는다. Codex가 스킬 설정 파일 `agents/openai.yaml`을 읽는 폴더라 헷갈린다.
- 에이전트 이름은 `<팩>-<역할>`이다. `render-agents`가 원본이 들어 있는 스킬을 `packs.json`에서 찾아 그 팩 이름으로 이름을 검사하고 생성 파일 이름을 정한다(v0.11 전에는 `packs/<팩>/…` 폴더 경로로 정했다).
- 원본 frontmatter: `name`, `description`, `readonly`, `reads`, `version`. 본문이 지시문이다.

| 원본 | Claude `.claude/agents/*.md` | Codex `.codex/agents/*.toml` |
| --- | --- | --- |
| `name`, `description` | 그대로 | 그대로 |
| 본문 | 본문 | `developer_instructions` |
| `readonly: true` | `disallowedTools: Write, Edit, NotebookEdit` (강제) | 본문에 "Do not edit files." (지시만) |
| `reads` | 본문 첫 줄 "먼저 읽을 것: `.agents/skills/<스킬>/references/…`" | 같음 |
| `version` | 첫 줄 주석 `<!-- nexus-agent <role> v<n> -->` | 첫 줄 주석 |

- `npx skills`는 에이전트 파일을 설치하지 않는다. setup이 생성물을 승인 후 바이트 그대로 복사한다(Claude Code는 `.claude/agents/`, Codex는 선택해서 `.codex/agents/`). 설치 여부는 `agents.<role>.install`에 기록해 거절한 것은 다시 묻지 않는다.
- 업데이트: setup을 다시 실행하면 설치본과 생성물의 차이를 보여 주고 갱신할지 묻는다. 단계를 시작할 때 설치본의 `version`이 오래됐으면 한 줄로 알린다.
- Codex 사용자 정의 에이전트는 부모의 sandbox와 승인 설정을 물려받는다. 파일로 읽기 전용을 강제할 수 없으므로 researcher, slicer, reviewer, finisher의 Codex 판은 지시로만 막는다.

### 모델 지정

역할마다 도구별 **기본 모델과 effort**를 정해 둔다. 기본값은 모두 원본 frontmatter 한 곳에 있다: `claude`·`codex` 줄(역할 기본값), `why`(이유), `order`(표 순서), builder의 `ladder` 줄(hard·escalate 단). `render-agents`가 이 값을 검사해 생성 파일(Claude Code `model`·`effort`, Codex `model`·`model_reasoning_effort`)에 넣고, 계약 문서의 모델 표와 사다리 표도 표시(`<!-- render-agents:models begin -->` …) 사이에 다시 쓴다. 표를 손으로 고치면 `--check`가 실패한다. 아래 표는 설계 당시 값이고, 기준은 원본 frontmatter다. 그래서 설치만 하면 아무것도 넘기지 않아도 기본값으로 돈다.

| 역할 | Claude Code | Codex | 이유 |
| --- | --- | --- | --- |
| slicer | opus · high | gpt-6.2-sol · high | 나누기가 build 전체를 좌우함. sol의 큰 컨텍스트(500k)가 많이 읽기에 유리 |
| builder | sonnet · high | gpt-6.2-sol · medium | 작은 단위를 여러 번, 부모가 매번 다시 확인. 어려운 단위는 사다리로 올림 |
| reviewer | opus · high | gpt-6.2-astra · high | builder와 다른 모델의 강한 읽는 쪽 |
| finisher | haiku · low | gpt-6-luna · low | 주어진 사실로 템플릿만 채움 |
| researcher (2차) | sonnet · medium | gpt-6.2-sol · medium | 넓게 읽고 출처를 정확히 보고해야 함 |
| documenter (2차) | sonnet · low | gpt-6.2-sol · low | 이미 정해진 내용을 문서에 옮김 |

Codex의 코딩 모델은 sol(일상)과 astra(최강) 두 단계, Claude는 haiku·sonnet·opus·fable 네 단계다. 그래서 Codex는 sol · high가 opus 자리를 맡고, astra는 reviewer와 builder 사다리 꼭대기에만 쓴다. reviewer를 astra로 둔 것은 Codex에서 builder(sol)와 다른 모델이 리뷰하게 하려는 것이다. terra(6.1)는 화면 이해·컴퓨터 조작용이라 쓰지 않는다.

우선순위: ① `.nexus/dev.yaml`의 `agents.<role>.<host>.model`·`effort`(띄울 때 넘김, 값 하나씩 덮어씀) → ② 에이전트 파일의 기본값 → ③ 파일 없이 일반 서브에이전트로 대체할 때는 부모가 원본의 기본값을 넘긴다. 설치한 파일은 고치지 않으므로 복사본은 생성물과 같은 바이트로 남는다.

```yaml
agents:
  builder:
    claude: { install: installed, hard: { effort: max } }   # default sonnet · high, hard opus · max, escalate fable · high
    codex:  { install: declined }
  reviewer:
    claude: { install: installed, effort: max }     # 모델은 기본값(opus), effort만 올림
  finisher:
    claude: { install: installed, model: sonnet }   # effort는 기본값(low)
```

- Claude Code는 호출 때 별칭(`sonnet`·`opus`·`haiku`·`fable`)만 받는다. 전체 모델 ID는 에이전트 파일에서만 된다. 같은 계열 별칭은 부모와 같은 버전을 쓴다(부모가 Opus 5.5면 `opus`도 5.5).
- effort는 두 도구가 공통으로 받는 `low`~`max`만 쓴다. Codex `ultra`는 스스로 작업을 나눠 맡겨서 "에이전트는 에이전트를 띄우지 않는다" 규칙과 맞지 않아 뺐다.
- Codex는 `sol` 같은 계열 별칭을 받지 않고 `gpt-6.2-sol`처럼 버전까지 붙은 이름만 받는다(`codex exec -m sol`은 "not supported"로 거부됨). 그래서 이름이 낡을 수 있다. `render-agents`는 팩 안의 Codex 모델 이름을 이 컴퓨터의 Codex 모델 목록(`$CODEX_HOME/models_cache.json`)과 비교해, 목록에 없거나 같은 계열에 더 새 버전이 있으면 경고만 한다(실패로 치지 않는다. 목록은 컴퓨터마다 다르기 때문). 경고가 나오면 원본의 `codex` 줄(builder는 `ladder` 줄도)을 고치고 `render-agents`를 돌린 뒤(계약 문서 표는 자동으로 바뀐다) setup으로 다시 설치한다(버전이 올라가 `older version`으로 잡힌다).
- 설치 여부(`install`)는 도구별로 기록한다. `/dev setup` 9번은 기본값 표를 보여 주고 "그대로(권장) / 일부 변경"만 묻고, 바꾼 값만 기록한다.

### builder 사다리 (`hard` 단위와 막힘)

builder 단위는 세 단 중 하나에서 돈다.

| 단 | Claude Code | Codex | 언제 | 바꾸는 설정 |
| --- | --- | --- | --- | --- |
| default | sonnet · high | gpt-6.2-sol · medium | 보통 단위 | `agents.builder.<host>.model`·`effort` |
| hard | opus · high | gpt-6.2-sol · high | `hard` 표시 단위 | `agents.builder.<host>.hard` |
| escalate | fable · high | gpt-6.2-astra · high | 위 단에서 확인 실패로 막힘 | `agents.builder.<host>.escalate` |

- slicer(작은 변경은 메인)가 `hard: <이유>`를 붙인 단위는 hard 단에서 시작한다. 이유는 코드를 읽고 확인한 사실이어야 하고 `file:line`을 함께 적는다.

  | 이유 | 단위가 하는 일 |
  | --- | --- |
  | `concurrency` | 락, 비동기 순서, 트랜잭션, 재시도를 바꿈 |
  | `persisted-data` | DB 스키마, 마이그레이션, 파일 형식, 직렬화, 캐시 키를 바꿈 |
  | `security` | 인증, 권한, 신뢰 경계의 입력 검증, 비밀값, 암호화 |
  | `public-contract` | 쓰기 범위 밖 호출부가 쓰는 함수·API·명령 출력의 동작을 바꿈 |
  | `untested-code` | 테스트 없는 코드를 바꿔서 현재 동작부터 고정해야 함 |
  | `hard-to-test` | 첫 테스트에 시간·네트워크·파일시스템 대체나 새 테스트 도구가 필요함 |

  크기, 파일 수, 낯선 언어는 이유가 아니다. 크면 나눈다. 진행 보드에 `hard` 열로 보여 주고 사용자가 더하거나 뺄 수 있다.
- `Blocked by: check`(확인이 세 번 고쳐도 실패)로 막히면 한 단 위에서 한 번 다시 맡긴다. 단마다 한 번씩이다. 앞선 시도의 명령과 이유를 넘기고, 그 수정은 작업 트리에 남겨 둔다. 범위(`scope`)·기준 커밋(`base`)·결정(`decision`)으로 막힌 것은 올리지 않는다. 더 센 모델이 아니라 사용자가 풀 일이기 때문이다.
- 아래 단과 모델·effort가 같은 단은 건너뛴다. 꼭대기(escalate)에서도 막히면 멈추고 사용자에게 묻는다.
- fable은 요금제나 조직 설정에 따라 막힐 수 있다. 막히면 경고하고 도구의 기본 모델로 돈다.

### 커밋·PR 템플릿

- **사용자가 만든다.** Nexus는 예시(`references/templates/*.example.md`)만 준다. setup은 원하면 예시를 `.nexus/templates/`에 복사해 주고, 그 뒤로는 사용자 파일이므로 덮어쓰지 않는다.
- **찾는 순서**: `templates.commit` / `templates.pr`에 적힌 경로 → `.nexus/templates/commit.md`, `pr.md` → 저장소 기본 템플릿(git `commit.template`, `.github/pull_request_template.md`, `.github/PULL_REQUEST_TEMPLATE/`) → `commits.style` 기본 형식.
- **형식**: Markdown이다. `{{이름}}` 자리표시자는 정해진 목록(type, scope, subject, why, changes, checks, not_checked, review, spec, issue, breaking, risk)에서 채운다. `<!-- -->` 주석은 작성 지시로 읽고 결과에서 지운다. 채울 수 없는 자리는 `unfilled`로 보고한다.
- **언어와 우선순위**: 언어는 `language.commits`를 따른다(PR 본문도 같다). 형식은 템플릿이 `commits.style`보다 우선한다.
- **적용**: finisher가 초안을 돌려주면 부모가 그대로 보여 준다. 사용자가 고치거나 승인하면(②) 그 메시지로 `git commit -F`를 실행한다. `git.commit: auto`이고 조건을 만족하면 승인 없이 초안 그대로 커밋하고 보고한다. PR 본문은 `git.pr` 설정과 별도 확인을 거쳐 쓴다.

### 도입 순서

| 차수 | 내용 |
| --- | --- |
| 1차 | 계약, slicer(당시 planner)·builder·reviewer·finisher, 모델 지정, 커밋·PR 템플릿, setup 에이전트 단계, 스키마(`agents`, `templates`), `render-agents` |
| 2차 | researcher, documenter(당시 docs) (완료: 원본·생성 파일, plan 4단계·build 5단계 연결) |
| 3차 | saju에서 써 본 뒤 조각 크기, 모델 기본값, Codex `.toml` 설치 기본값 조정 |

## 도구 어댑터

| 도구 | 저장소 단위 스킬 경로 | 순서 |
| --- | --- | --- |
| Claude Code | `.claude/skills/<설치 이름>/` | v0.1 |
| Codex | `.agents/skills/<설치 이름>/` | v0.1 |
| Gemini CLI, Cursor | 지원 시점에 확인 | 장기 |

- 두 도구 모두 `SKILL.md`(필수 항목 `name`, `description`) 형식을 쓰므로 스킬은 경로 매핑만으로 설치할 수 있을 것으로 본다. Codex 문서 중 일부(create-skill 가이드)는 `.codex/skills`를 안내하므로, 어댑터 구현 전에 실제 동작으로 경로를 확인한다.
- 에이전트, 훅, 규칙, 권한 설정은 도구마다 기능과 형식이 다르다. 단순 복사로 모두 지원된다고 가정하지 않는다. MVP는 스킬만 설치하고, 다른 항목을 추가할 때는 도구별 호환성 표를 먼저 만든다. v0.7에서 dev 팩 에이전트를 추가했다(「에이전트」 절의 변환 표). 에이전트 파일은 `npx skills`가 아니라 setup이 승인 후 복사한다.
- **미지원 항목 정책**: 매니페스트의 `targets`에 없는 도구에는 그 팩을 설치하지 않고 경고를 출력한다.
- **같은 내용을 두 곳에 설치한다**: 두 도구는 자기 경로만 읽는다(Claude Code 문서의 스킬 위치에 `.agents/skills`는 없다). 한 도구만 쓰는 프로젝트는 설치할 때 `-a`로 그 도구만 고른다.
- **(v0.11에서 바뀜) Claude Code 플러그인 방식은 쓰지 않는다**: 아래는 v0.8의 판단이다. v0.11 안은 플러그인을 Claude Code의 주 설치 방법으로 쓴다(「Claude Code 플러그인 구조 (v0.11 안)」). 프로젝트의 `.claude/skills/<폴더>/`에 `.claude-plugin/plugin.json`을 두면 `/nexus:plan` 같은 네임스페이스를 쓸 수 있다. 하지만 저장소 플러그인은 폴더 신뢰 확인을 거쳐야 로드되고, 하위 폴더에서 시작한 세션은 찾지 못한다. Codex 플러그인은 프로젝트 범위 없이 `~/.codex`에 전역으로 켜진다. 두 도구의 동작을 같게 유지하고 프로젝트별 잠금 파일을 지키기 위해 일반 스킬 폴더로 설치한다. 필요해지면 Claude Code 어댑터의 선택 옵션으로 검토한다. (v0.9) 플러그인은 에이전트·출력 스타일·hook을 함께 배포할 수 있어 Claude Code 전용의 추가 설치 경로로 다시 검토한다. Codex 플러그인은 서브에이전트를 담지 못하므로 Codex는 `npx skills`와 setup 복사를 그대로 쓴다(「Codex 지원 범위」 규칙 1). (v0.11 4단계에서 바뀜: Codex도 Codex 플러그인을 기본으로 하고, 에이전트만 setup이 복사한다.)
- **설치 방식 (v0.8에서 확인)**: `npx skills`는 원본을 `.agents/skills/<이름>/`에 한 벌 두고, Claude Code 경로(`.claude/skills/<이름>`)는 그 폴더를 가리키는 심볼릭 링크로 만든다. 처음 설계(도구별 복사)와 다르다. 링크가 문제를 일으키는 환경(Windows 등)을 만나면 그때 복사 방식을 검토한다. 에이전트 파일은 setup이 바이트 그대로 복사한다.

### Codex 지원 범위 (v0.9)

Claude Code가 주 도구, Codex는 두 번째 도구다. Codex를 계속 지원하되 비용이 거의 들지 않는 범위로 묶는다.

1. **설계는 Claude Code 기준으로 한다.** Codex에 없는 기능(플러그인으로 에이전트 배포, hook으로 보호 경로 강제, 출력 스타일 등)이 필요하면 Claude Code에서만 쓰고 Codex에서는 "지원 안 함"으로 둔다. Codex 때문에 Claude Code 기능을 포기하지 않는다.
2. **Codex 전용 작업은 만들지 않는다.** 같은 원본에서 자동으로 나오는 것만 지원한다: 스킬(같은 `SKILL.md`), 에이전트(`render-agents`가 만드는 `.toml`). 손으로 관리하는 Codex 항목은 모델 이름 정도로 둔다.
3. **스킬 글의 Codex 분기는 최소로 둔다.** `$<팩>` 호출 표기, 읽기 전용이 강제되지 않는다는 경고, 신뢰 안내 정도만 둔다.

**확인한 것 (2026-12-11, Codex CLI 0.175)**: saju와 같은 구성(`.agents/skills/`의 `nexus`·`dev`, `.codex/agents/`의 `dev-*` 6개)을 시험 저장소에 두고 `codex exec`로 확인했다.

| 항목 | 결과 |
| --- | --- |
| 스킬 인식 | `nexus`, `dev` 모두 인식 |
| 에이전트 실행 | `dev-researcher`가 하위 에이전트로 실행되어 계약 형식(`RESULT researcher ok Q1`, Answer, Conflicts, Unconfirmed, Files written)으로 맞는 답을 냈다 |
| 조건 | 프로젝트를 신뢰해야 `.codex/agents/`를 읽는다. 신뢰하지 않은 프로젝트에서는 프로젝트 설정이 꺼져 에이전트가 보이지 않는다(`codex exec`는 `--trust`로 신뢰). saju는 신뢰 상태다 |

아직 확인하지 않은 것: `$dev plan`부터 `finish`까지 전체 흐름, `.toml`의 모델·effort가 실제로 적용되는지(열린 질문 3).

## Claude Code 플러그인 구조 (v0.11 안)

명령을 한눈에 Nexus 것으로 보이게 하고(`/nexus:dev`), 에이전트 설치·업데이트 관리를 없애려고 플러그인 구조로 옮긴다. 다른 도구들의 이름 규칙 조사(BMAD `bmad-`, Spec Kit `/speckit.plan`·`speckit-plan`, superpowers·vercel 같은 플러그인의 `소속:이름`, ECC의 접두어 없는 `/plan`)에서 Claude Code 사용자에게 `소속:이름`이 가장 익숙하고, 플러그인 이름이 그 소속이 된다는 것을 확인했다. 아래는 설계이며, 구현은 `docs/plans/20261212-plugin-structure.md`의 단계를 따른다.

### 확인한 사실 (2026-12-12)

| # | 사실 | 근거 |
| --- | --- | --- |
| 1 | 플러그인 `nexus`의 스킬 `dev`는 `/nexus:dev`로, 다른 명령과 겹치지 않으면 `/dev`로도 실행된다. 허브 스킬 `nexus`는 `/nexus:nexus`와 `/nexus` 둘 다 된다 | `claude -p --plugin-dir`로 시험 |
| 2 | 일반 스킬도 `name: nexus:dev`로 쓰면 Claude Code는 `/nexus:dev`와 `/dev`, Codex는 `$nexus:dev`로 실행한다. `npx skills`는 폴더를 `nexus-dev`로 바꿔 설치한다 | 임시 프로젝트에서 시험 |
| 3 | 플러그인 스킬의 글과 `allowed-tools` Bash 규칙에서 `${CLAUDE_PLUGIN_ROOT}`가 치환된다. 이 경로는 플러그인을 업데이트하면 바뀐다. `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_SESSION_ID}`도 플러그인 스킬에서 치환된다 | 공식 문서(skills, plugins-reference) |
| 4 | 플러그인 에이전트 이름은 `<플러그인>:<에이전트>`(`nexus:dev-builder`)이고, 그 이름으로 띄울 수 있으며 model·effort도 넘길 수 있다. frontmatter `name`에는 `:`를 쓸 수 없다. `hooks`·`mcpServers`·`permissionMode`는 플러그인 에이전트에서 무시된다 | 공식 문서(sub-agents) + `nexus:dev-probe` 실행 시험 |
| 5 | 플러그인은 `statusLine`이나 다른 설정 키를 넣을 수 없다. mod(hooks 모듈)로 프롬프트 위 띠(`AbovePrompt`)를 그릴 수는 있지만 다른 UI다 | 공식 문서(manifest-reference, mods) |
| 6 | `npx skills`는 플러그인 구조에서도 `skills/` 아래 스킬을 찾는다 | `npx skills add --list` 시험 |
| 8 | 플러그인 `nexus`에서 폴더 `skills/nexus-dev`, 이름 `nexus:dev`인 스킬은 `/nexus:dev`와 `/dev`로 실행되고, 접두어가 `nexus:nexus:dev`처럼 겹쳐 붙지 않는다(폴더 이름 `/nexus:nexus-dev`로도 실행된다) | `claude -p --plugin-dir`로 시험 |
| 9 | 2단계 구현 뒤, 이 저장소를 `claude --plugin-dir`로 불러온 빈 프로젝트에서 `/nexus:dev plan`이 `${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs`로 권한 질문 없이 상태를 기록하고, 플러그인 에이전트 `nexus:dev-researcher`가 실행된다. `claude plugin validate .`는 통과한다(검사 도구는 스킬을 폴더 이름 기준으로 `nexus:nexus-dev`라고 표시하지만, 실행 이름은 `name` 칸의 `nexus:dev`다) | SPEC-20261212-plugin-files AC-1, AC-4 |
| 10 | 로컬 경로로 추가한 마켓플레이스의 플러그인은 캐시 복사본이 아니라 원본 폴더에서 바로 불러온다(`claude plugin list`의 "Read from"). 그래서 이 저장소를 로컬 마켓플레이스로 쓰는 프로젝트는 이 저장소의 지금 내용을 그대로 쓴다. Codex는 설치할 때 `~/.codex/plugins/cache/vogle/nexus/<판>/`에 복사하므로 판을 올려 다시 설치해야 바뀐다. 데이터 폴더는 `~/.claude/plugins/data/nexus-vogle/`다(5단계 설치 때는 마켓플레이스 이름이 `nexus`여서 `nexus-nexus`였다. 새 이름은 문서의 규칙대로 2026-12-13에 디스크에서 확인했다. 이름이 바뀌면 상태줄을 설치한 프로젝트마다 다시 설치해야 한다) | 공식 문서(plugins/loading, manifest-reference) + 5단계 설치 |
| 7 | Codex CLI는 Claude 형식 `.claude-plugin/marketplace.json`을 `codex plugin marketplace add`로 받고 `codex plugin add nexus@<마켓>`으로 설치한다. Codex 플러그인은 서브에이전트를 담지 못한다 | 임시 `CODEX_HOME`에서 시험(설치까지) + 공식 문서 |

### 구조

- **플러그인 하나 `nexus`에 모든 팩을 담는다.** 팩마다 플러그인을 만들면 명령이 `/nexus-dev:…`처럼 되어 원하는 이름이 나오지 않는다. 팩마다 입구 스킬이 하나라서, 쓰지 않는 팩의 설명이 늘 컨텍스트에 올라가는 부담은 작다. 팩을 골라 설치하고 싶으면 `npx skills --skill`을 쓴다.
- **이름**: 허브 스킬은 `nexus`(`/nexus`), 팩 입구 스킬은 `nexus:<팩>`(`/nexus:dev`, 짧게 `/dev`). 팩의 다른 스킬은 `nexus:<팩>-<스킬>`. 에이전트 frontmatter 이름은 지금처럼 `dev-<역할>`이고, 플러그인으로 설치되면 `nexus:dev-<역할>`이 된다. 콜론은 Agent Skills 표준의 이름 규칙(소문자·숫자·하이픈)에서 벗어나지만, 지금 쓰는 세 도구(Claude Code, Codex, `npx skills`)는 받아 준다. 콜론을 못 받는 곳에서는 하이픈으로 바꾼다(`npx skills`의 설치 폴더 `nexus-dev`, Spec Kit의 `speckit-plan`과 같은 방식).
- **저장소를 플러그인 표준 구조로 편다.**

  ```
  nexus/
  ├── .claude-plugin/
  │   ├── plugin.json         # name: nexus
  │   └── marketplace.json    # one plugin, source "./"
  ├── skills/
  │   ├── nexus/              # hub (core pack)
  │   └── nexus-dev/          # dev pack entry, name: nexus:dev
  ├── agents/                 # Claude Code agents, generated by render-agents
  ├── packs.json              # pack catalog: pack -> skills, settings file, requires
  ├── skills.sh.json          # npx skills discovery: ["./skills"]
  └── scripts/, tests/, docs/ ...
  ```

  (1단계에서 반영) `packs/<팩>/skills/` 대신 루트 `skills/`에 모으는 이유: dev 스킬이 상태 스크립트를 `${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs` 하나로 찾을 수 있다. 플러그인 캐시(`<root>/skills/…`), `npx skills` 설치(`.claude/skills/…`, `.agents/skills/…`), 전역 설치 모두 두 스킬이 형제 폴더이기 때문이다. Codex의 이식형 플러그인도 루트 `skills/`를 기본으로 찾는다. 팩 정보(어떤 스킬, 설정 파일, `requires`)는 `pack.json` 대신 `packs.json` 하나에 둔다.
- **에이전트**: Claude Code용 생성 파일을 루트 `agents/`에도 쓴다(`render-agents`). 원본과 Codex 생성 파일은 지금처럼 스킬의 `references/agents/`에 둔다. 단계가 에이전트를 고르는 순서는 플러그인 에이전트 `nexus:dev-<역할>` → 프로젝트 에이전트 `dev-<역할>` → 일반 서브에이전트 → 이 세션이다. `/dev setup`은 플러그인으로 설치된 Claude Code에서는 에이전트 복사를 건너뛰고, Codex용 `.codex/agents/` 복사만 한다.
- **스크립트 경로**: 스킬 글과 `allowed-tools` 모두 `${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs`를 쓴다. 지금의 `${CLAUDE_PROJECT_DIR}/.claude/skills/nexus/…` 고정 경로가 없어지고, 플러그인 설치와 두 스킬을 같은 곳에 둔 `npx skills` 설치에서는 늘 찾을 수 있다. `npx skills`로 `nexus`는 전역, `nexus:dev`는 프로젝트에 설치하면 두 스킬이 형제 폴더가 아니므로, "그 경로에 스크립트가 없으면 기록을 건너뛴다"는 예외는 남긴다.
- **상태줄**: 플러그인은 `statusLine`을 넣을 수 없으므로 지금처럼 `install-statusline`이 개인 설정에 넣는다. 플러그인 경로(`${CLAUDE_PLUGIN_ROOT}`)는 업데이트할 때마다 바뀌므로, 플러그인으로 설치했을 때는 `statusline.sh`를 플러그인 데이터 폴더(`${CLAUDE_PLUGIN_DATA}`, 업데이트해도 남고 작업 트리 밖에 있다)에 복사하고 상태줄 명령은 그 경로를 가리킨다. 스킬이 `state.mjs set`에 그 폴더를 넘기고, `set`은 복사본이 자기 판과 다르면 바로 다시 복사한다. 그래서 기록하는 쪽(`state.mjs`)과 읽는 쪽(`statusline.sh`)의 판이 어긋나는 시간이 없다. `.line` 형식이 바뀌면 줄 수가 달라져 옛 판은 아무것도 출력하지 않는다(어긋나도 틀린 줄을 보여 주지 않는다). 복사본이 지워지면 상태줄 명령은 감싼 상태줄만 실행하고, 다음 `set`이 다시 만든다. 복사본을 작업 트리(`.nexus/.local/`)에 두지 않는 이유는 「세션 상태와 상태줄」의 판단과 같다: 저장소가 심어 둔 파일이 매번 실행되면 안 된다. `npx skills` 설치는 설치 경로가 바뀌지 않으므로 지금처럼 스킬 안의 스크립트를 가리킨다. mod 띠는 나중에 따로 검토한다.
- **설정 파일**: `.nexus/project.yaml`, `.nexus/dev.yaml`, 세션 상태는 바뀌지 않는다.

### 설치

| 방법 | 명령 | 쓰는 경우 |
| --- | --- | --- |
| Claude Code 플러그인 | `/plugin marketplace add vogle/nexus`, `/plugin install nexus@vogle` (셸: `claude plugin install nexus@vogle --scope project`) | Claude Code의 기본. 에이전트가 함께 오고 `/plugin update` 한 번으로 업데이트된다. `--scope project`는 `.claude/settings.json`에 한 줄만 남긴다. 마켓플레이스 이름은 v0.13에서 `nexus`에서 `vogle`로 바꿨다(`<플러그인>@<마켓플레이스>`가 `nexus@vogle`) |
| Codex 플러그인 | `codex plugin marketplace add vogle/nexus`, `codex plugin add nexus@vogle` | **Codex의 기본(v0.11 4단계에서 결정)**. Codex는 플러그인 스킬을 `nexus:nexus:dev`처럼 플러그인 이름을 한 번 더 붙여 보여 주지만 `$nexus:dev`로 실행된다. 에이전트는 `$nexus:dev setup`이 `.codex/agents/`에 복사하도록 되어 있다(Codex 플러그인에서 setup을 실제로 돌려 보지는 않았다). `codex plugin add`는 사용자 범위로 설치해서 모든 프로젝트에서 켜진다. 신뢰한 프로젝트의 `.codex/config.toml`에 `[plugins."nexus@vogle"] enabled = false`를 두면 그 프로젝트에서 꺼진다(2026-12-12 시험). 사용자 설정에서 끄고 프로젝트에서만 켜는 방식은 시험하지 않았다 |
| `npx skills` | `npx skills add vogle/nexus --skill nexus nexus:dev -a claude-code -a codex` | 팩을 골라 설치하거나, 프로젝트에 스킬 파일을 커밋해 두고 싶을 때 |

- 도구마다 한 방법만 쓴다(Claude Code는 플러그인 또는 스킬 폴더, Codex는 Codex 플러그인 또는 스킬 폴더). Claude Code가 `.agents/skills/`도 읽을 수 있으므로(열린 질문 8) Claude Code 플러그인과 Codex용 스킬 폴더를 함께 두는 조합은 피한다. 같은 도구에서 두 방법이 겹치면 같은 스킬이 두 번 뜨기 때문이다. 두 도구를 쓰는 프로젝트는 Claude Code 플러그인과 Codex 플러그인을 함께 쓸 수 있다. `/nexus status`가 설치 방법을 보여 주고, 두 방법이 겹치면 경고한다.
- 비공개 저장소면 각 컴퓨터에 GitHub 인증이 필요하다.
- 이 저장소에서 직접 써 볼 때는 지금처럼 원본 링크를 쓰거나 `claude --plugin-dir .`로 띄운다. 로컬 마켓플레이스 설치는 캐시에 복사본을 두므로 고친 내용이 바로 반영되지 않는다.

### 바뀌지 않는 것과 남는 일

- `npx skills` 설치와 Codex 지원은 계속된다(「Codex 지원 범위」 규칙 1: 같은 원본에서 나오는 만큼).
- 플러그인 루트를 저장소 루트로 두면 `docs/`와 이 설계 문서도 설치본에 들어간다. 내부 프로젝트 이름이 들어 있으므로, 공개하기 전에는 플러그인으로 내보낼 폴더를 따로 나눈다(열린 질문 5).
- hook(보호 경로 강제, 단계 시작 자동 기록)과 mod 띠는 플러그인으로 옮긴 뒤 검토한다.

## 저장소 구조

> v0.11 1단계(SPEC-20261212-flat-skills-layout)에서 스킬을 루트 `skills/`로 모으고 팩 정보를 `packs.json`으로 합쳤다. 플러그인 파일(`.claude-plugin/`, 루트 `agents/`)은 2단계에서 더한다(「Claude Code 플러그인 구조 (v0.11 안)」).

설치는 `npx skills`가 하고, 이 도구는 `skills.sh.json`의 `paths`(`./skills`)에서 `skills/<스킬>/SKILL.md`를 찾는다. 스킬 폴더 이름은 스킬 이름의 `:`를 `-`로 바꾼 것이다(`nexus:dev` → `skills/nexus-dev`). Rust CLI를 만들게 되면 `Cargo.toml`과 `src/`를 이 저장소에 추가한다.

```
nexus/                   (github.com/vogle/nexus; local folder: vogle-nexus)
├── skills.sh.json      # Discovery paths for npx skills: ["./skills"]
├── packs.json          # Pack catalog: pack -> skills (name, path), settings file, requires
├── AGENTS.md           # Rules for working here (CLAUDE.md imports it)
├── skills/
│   ├── nexus/          # core pack hub: setup, status, shared schema, output style, pack list,
│   │                   #   scripts/state.mjs, statusline.sh (session state, status line)
│   └── nexus-dev/      # dev pack entry skill `nexus:dev`: SKILL.md, workflows/, references/ (agents)
├── scripts/            # render-agents, check-names, check-private-names
├── tests/              # unittest for the scripts (repository scripts and the core state scripts)
├── THIRD_PARTY_NOTICES # Sources, licenses and changes of adapted material
├── licenses/           # Full license texts (MoAI-ADK Apache-2.0, ECC MIT)
└── docs/               # Design notes, plans/, specs/
```

## 배포

- **저장소 공개 범위**: CLI와 팩 저장소는 비공개로 운영한다. 스킬에 SajuCards·Vogle의 내부 규칙이 들어갈 수 있고, 이름과 라이선스 결정을 공개 시점까지 미룰 수 있기 때문이다. 나중에 공개할 때는 다듬어진 범용 팩만 공개 저장소로 분리한다.
- **팩 설치 (v0.11 안)**: Claude Code는 플러그인(`/plugin install nexus@vogle`), Codex는 Codex 플러그인 또는 `npx skills`, 팩을 골라 설치할 때는 `npx skills`를 쓴다. 「Claude Code 플러그인 구조」 절의 설치 표.
- **팩 설치 (`npx skills`)**: 공통 팩과 쓸 팩을 함께 설치한다: `npx skills add vogle/nexus --skill nexus nexus:dev -a claude-code -a codex`. `.agents/skills/`, `.claude/skills/`, `skills-lock.json`을 커밋한다. (v0.11 1단계에서 팩 폴더가 없어져 팩 폴더째 설치하는 줄은 없앴다.) CLI 배포는 「보류: Nexus CLI」 절에 있다.

## MVP 개발 순서와 완료 기준

> v0.5부터 설치는 `npx skills`로 한다. 아래 2~4단계(Rust CLI 개발)는 1단계 결과 `npx skills`로 부족하다고 판단될 때만 진행한다.

1. **수동 검증 (2~4주)** — 공통 팩(`nexus`), `dev` 팩(진입 스킬 `dev`)과 블로그 초안 스킬을 만든다. SajuCards와 Vogle Studio에 `npx skills add <저장소> --skill <이름> -a claude-code -a codex`로 설치해 실제 작업에 쓴다. 스킬을 다듬는 동안에는 로컬 경로(`npx skills add /Volumes/WorkSpace/vogle/vogle-nexus …`)로 설치하고, 비공개 GitHub 저장소를 만든 뒤에는 저장소에서 설치되는지 확인한다.
   - 함께 기록할 것: `npx skills`에 없는 기능(충돌 시 업데이트 중단, `eject`, 팩 묶음, 외부 도구 확인)이 실제로 아쉬웠는지.
   - 검증 방식: 실제 작업 3회는 주 도구인 Claude Code에서 한다. Codex에서는 스킬이 인식되는지와 한 번 정상 동작하는지만 확인한다.
   - 완료 기준: 각 스킬을 실제 작업에 3회 이상 쓴다. 스킬을 고쳐 두 저장소에 반영하면서 겪은 문제를 기록한다. 그 기록을 근거로 Nexus CLI를 만들지 결정한다.
2. **설치 도구** — `init`, `add`, `--only`, `install`, `list`와 잠금 파일을 구현한다.
   - 완료 기준: 새 체크아웃에서 `nexus install`을 실행하면 모든 관리 대상 파일의 체크섬이 잠금 파일과 일치한다. `requires`로 지정된 스킬이 자동으로 함께 설치된다.
3. **업데이트와 제거** — `update`, `remove`, `eject`, `diff`, `doctor`를 구현한다.
   - 완료 기준: 수정된 파일이나 기존 파일과 충돌이 있으면 `update`와 `remove`가 중단되고 파일이 하나도 바뀌지 않는다는 것을 통합 테스트로 확인한다. 충돌이 없으면 정상 적용된다. eject한 스킬은 업데이트와 제거에서 제외된다.
4. **두 저장소에서 검증** — SajuCards에는 `dev` 팩만, Vogle Studio에는 `blog --only draft,review`만 설치한다.
   - 완료 기준: 두 저장소 모두 새 체크아웃에서 Claude Code와 Codex 경로 모두 같은 구성이 복원된다. 팩 업데이트를 실제로 한 번 이상 적용한다. 수정한 스킬이 있는 상태에서 업데이트가 중단되는 것을 확인한다.

가장 큰 비용은 스킬 개수보다 여러 도구의 설정 형식과 설치 파일을 유지보수하는 데서 생긴다. 그래서 첫 릴리스는 두 도구 모두 스킬만 설치하고, 두 워크플로의 사용성과 재설치 가능성을 확인하는 데 집중한다. 에이전트, 훅, 규칙처럼 도구마다 형식이 다른 항목은 다루지 않는다. (v0.7에서 에이전트는 dev 팩의 선택 설치로 들어왔다. 훅과 규칙은 그대로 제외한다.)

## MVP 이후 로드맵

| 단계 | 범위 | 시작 조건 |
| --- | --- | --- |
| 5 | `video`, `marketing` 팩 | 해당 작업의 반복 확인 |
| 6 | 프리셋, 전역 설치 | 같은 팩 조합이 세 프로젝트 이상에서 반복 |
| 7 | 도메인별 목록·필터(`nexus list --domain`), 인터랙티브 `init` | 팩이 열 개 이상으로 늘어남 |
| 8 | 훅·규칙 설치, 도구별 호환성 표 (에이전트는 v0.7에서 dev 팩에 도입) | 스킬만으로 부족한 워크플로 확인 |
| 9 | Gemini CLI·Cursor 어댑터, `cargo-dist` 배포 | 실제 사용 필요 발생 |
| 10 | 범용 팩 공개, 외부 패키지 레지스트리 | 공개 배포 결정 |
| 11 | SPEC 형식 검사 `nexus tool spec check` (MoAI `spec_doc.rs`에서 검사 부분만 이식) | 1단계에서 SPEC 형식 실수가 2회 이상 나오거나 손으로 점검하는 부담이 확인됨 |

## 보류: Nexus CLI (v0.5)

v0.5에서 CLI를 만들지 않기로 했다. 설치는 `npx skills`가 하고, Nexus는 팩 저장소로 운영한다. 1단계 검증에서 `npx skills`로 부족한 점이 확인되면 그때 `npx skills`를 감싸는 얇은 래퍼부터 검토한다. 아래는 그때를 위해 남겨 둔 설계다. 여기 나오는 설치 이름 예시(`nexus-blog-draft`)는 v0.8 이름 규칙 이전의 것이다.

### 구현 원칙 (CLI)

1. **Rust 단일 바이너리로 만든다.** Node 같은 런타임 없이 실행 파일 하나로 동작한다. Nexus의 작업(파일 복사, 체크섬, JSON 처리, Git 태그 받기)은 가벼워서 성능보다 배포 편의성이 Rust를 고른 이유다. 주요 크레이트는 `clap`(명령 파싱), `serde`·`serde_json`, `sha2`, `semver`다. Git 작업은 시스템의 `git` 명령을 호출해서 인증 설정을 그대로 쓴다.
2. **바이너리와 팩을 분리한다.** 팩은 바이너리에 포함하지 않고 Git 저장소의 릴리스 태그에서 받는다. 스킬 문구를 고칠 때마다 바이너리를 새로 빌드하지 않기 위해서다.
3. **팩에는 컴파일된 바이너리를 넣지 않는다.** 스킬에 필요한 보조 기능은 `nexus tool <이름>` 하위 명령으로 바이너리에 넣고, 스킬은 이 명령을 호출한다. 팩에는 텍스트 파일(`SKILL.md`, 템플릿, 참고 문서)과 플랫폼에 상관없이 도는 스크립트만 둔다.

### CLI

```bash
nexus init                         # Create nexus.json
nexus add dev                      # Add a whole pack
nexus add blog --only draft,review # Add selected skills only
nexus install                      # Install or reproduce from nexus.json and nexus.lock
nexus list                         # Show installed packs, skills and versions
nexus diff blog                    # Compare managed files with their installed content
nexus update blog                  # Update to the latest version within the allowed range
nexus remove blog                  # Remove a pack
nexus eject blog/draft             # Stop managing a skill and hand it to the project
nexus doctor                       # Check for missing or modified managed files
nexus tool <name>                  # Helper commands that skills call
```

- `init`: 팩 저장소 주소와 대상 도구를 담은 빈 `nexus.json`을 만든다.
- `add`: `nexus.json`에 팩을 기록하고 바로 설치한다. `--only`로 고른 스킬이 다른 스킬을 필요로 하면(`requires`) 함께 설치하고 그 사실을 출력한다.
- `install`: `nexus.lock`이 있으면 그 버전과 커밋으로 정확히 재현한다. 없으면 `nexus.json`의 버전 범위로 버전을 정한 뒤 잠금 파일을 만든다.
- `update`: `nexus.json`에 적힌 버전 범위 안에서 가장 높은 팩 태그로 올린다.

### 버전 규칙

- 팩마다 따로 태그를 단다. 형식은 `<팩 ID>@<버전>`이다(예: `blog@0.1.2`). CLI 자체는 `v0.1.0` 형식 태그를 쓴다.
- 팩 매니페스트의 `version`과 태그는 같아야 한다. 릴리스 전에 CI에서 검사한다.
- 매니페스트의 `min_nexus`로 팩이 요구하는 최소 CLI 버전을 선언한다. 설치된 CLI가 더 낮으면 설치를 중단한다.
- `nexus.json`의 버전 범위는 semver 형식(`^0.1`)으로 쓴다.

### 파일 스키마 예시

세 파일 모두 JSON을 쓴다. JSON Schema는 저장소의 `schemas/`에 둔다.

**팩 매니페스트 — `packs/blog/pack.json`**

```json
{
  "id": "blog",
  "domain": "content",
  "version": "0.1.2",
  "description": "Blog content briefs, drafting and pre-publish review",
  "min_nexus": "0.1.0",
  "targets": ["codex", "claude-code"],
  "skills": {
    "brief":  { "path": "skills/brief" },
    "draft":  { "path": "skills/draft", "requires": ["brief"] },
    "review": { "path": "skills/review", "requires_cli": ["agent-browser"] }
  }
}
```

**프로젝트 설정 — `nexus.json`**

```json
{
  "source": "git@github.com:vogle/nexus.git",
  "targets": ["claude-code", "codex"],
  "packs": {
    "dev":  { "version": "^0.1" },
    "blog": { "version": "^0.1", "only": ["draft", "review"] }
  }
}
```

**잠금 파일 — `nexus.lock`**

```json
{
  "lock_version": 1,
  "packs": {
    "blog": {
      "version": "0.1.2",
      "tag": "blog@0.1.2",
      "commit": "<commit-hash>",
      "skills": ["brief", "draft", "review"],
      "files": [
        { "path": ".claude/skills/nexus-blog-draft/SKILL.md", "sha256": "<checksum>" },
        { "path": ".agents/skills/nexus-blog-draft/SKILL.md", "sha256": "<checksum>" }
      ]
    }
  }
}
```

### 업데이트·제거·로컬 편집 정책

- **충돌 판정**: 관리 대상 파일의 현재 체크섬이 잠금 파일과 다르면 "사용자가 수정함"으로 본다. 설치할 경로에 관리 대상이 아닌 파일이 이미 있으면 "기존 파일과 충돌"로 본다.
- **업데이트**: 충돌이 하나라도 있으면 아무 파일도 바꾸지 않고 중단한 뒤 충돌 경로를 모두 출력한다. 일부만 적용하는 경우는 없다.
- **제거**: 수정되지 않은 관리 대상 파일을 지우고, 비게 된 폴더를 정리한다. 수정된 파일이 하나라도 있으면 아무것도 지우지 않고 중단한다.
- **로컬 편집**: 관리 대상 파일을 직접 고치지 않는다. 프로젝트에 맞게 고치려면 `nexus eject blog/draft`로 그 스킬을 관리 대상에서 뺀다. 파일은 그대로 남고, 이후 업데이트와 제거에서 제외된다. eject한 스킬은 `nexus.json`에 기록해 `install`이 다시 설치하지 않게 한다.
- **수정 내용 확인**: `nexus diff`로 설치 당시 내용과 현재 파일의 차이를 본다. 설치 당시 내용은 다운로드 캐시(`~/.nexus/cache/`)의 해당 태그에서 읽는다.

### 설치 범위

- v0.1은 프로젝트 단위 설치만 지원한다.
- 팩 다운로드 캐시는 처음부터 `~/.nexus/cache/`에 둔다.
- 전역 설치(`~/.nexus/`)는 장기 구상에서 다룬다.

### 배포 (CLI)

- **개인용 단계 (CLI를 만들 경우)**: `cargo install --git <저장소> --tag v0.1.0`으로 설치한다. 비공개 저장소를 SSH로 받을 때 인증이 실패하면 `CARGO_NET_GIT_FETCH_WITH_CLI=true`를 설정해 시스템 `git`을 쓰게 한다.
- **다른 기기나 사람에게 배포할 때**: `cargo-dist`로 macOS(arm64·x64), Linux, Windows 바이너리와 설치 스크립트, Homebrew tap을 만든다. MoAI-ADK의 GoReleaser 구성과 같은 역할이다.

## 장기 구상 (이전 논의 정리)

v0.1 이전 논의에서 나온 구상이다. MVP 범위 밖이며, 위 로드맵의 시작 조건을 만족할 때 다시 검토한다.

### 구조

- **Nexus Core**: 설정, 레지스트리, 설치, 의존성, 업데이트를 맡는 공통 모듈이다.
- **Domain Packs**: 업무 영역별로 선택해 설치하는 팩이다.
- **Platform Adapters**: Claude Code, Codex, Gemini CLI, Cursor에 맞게 설치한다.
- 원칙: 모든 에이전트·스킬·규칙·워크플로를 한꺼번에 설치하면 컨텍스트 낭비, 규칙 충돌, 유지보수 부담이 생긴다. 필요한 것만 설치한다.

### 도메인 팩과 세부 팩

도메인 팩 전체를 설치하거나 세부 팩만 골라 설치하는 구상이다(이전 논의의 예: `nexus add engineering/java`). v0.3부터는 도메인을 팩 ID에 넣지 않으므로, 아래 세부 팩은 `java`처럼 단순 ID에 `domain: "engineering"`을 단 팩으로 만든다. 도메인 단위 일괄 설치가 필요해지면 `nexus add --domain engineering` 같은 옵션으로 제공한다.

| 도메인 팩 | 세부 팩 |
| --- | --- |
| Engineering | Java, Spring Boot, Python, TypeScript, React, AWS, DevOps, QA |
| Creative | Video, Image, Audio, YouTube, Shorts |
| Content | Blog, Copywriting, Script, Documentation, Publishing |
| Marketing | SEO, Social Media, Email, Ads, Analytics |
| Research | Market, Competitor, Trend, Data Analysis |
| Business | Product, Strategy, Finance, Operations |
| Productivity | Planning, Task Management, Knowledge, Automation |

### 프로젝트별 적용 예시

| 프로젝트 | 용도 | 필요한 세부 팩 |
| --- | --- | --- |
| SajuCards | 웹 서비스 개발, 글로벌 마케팅 | TypeScript, React, QA, SEO, Social Media, Market Research |
| Vogle Studio (YouTube) | 영상 제작, 채널 운영 | Video, Audio, Image, Script, YouTube, Shorts, Trend Research |
| Vogle Blog | 블로그 콘텐츠, 검색 유입 | Blog, Copywriting, SEO, Analytics, Competitor Research |
| Java 엔터프라이즈 프로젝트 | 엔터프라이즈 소프트웨어 개발 | Java, Spring Boot, AWS, Database, DevOps, QA |

### 전역 설치와 프로젝트 설치

| 범위 | 위치 | 담을 내용 |
| --- | --- | --- |
| 전역 | `~/.nexus/` | 개인 선호 설정, 공통 코딩 규칙, 보안 정책, Git 규칙, 공통 스킬, 공통 MCP 설정 |
| 프로젝트 | `<프로젝트>/.nexus/` | 프로젝트별 에이전트, 기술 스택 스킬, 프로젝트 규칙, 전용 워크플로, 프로젝트 메모리와 설정 |

공통 팩은 중앙에 캐싱하고 프로젝트별로 활성화할 수 있다. 도구마다 설정 파일을 찾는 방식이 다르므로 어댑터가 이를 처리한다.

### 프리셋

자주 쓰는 팩 조합을 미리 정의한다. 사용자가 직접 프리셋을 만들어 여러 프로젝트에서 재사용할 수도 있다.

```bash
nexus init --preset fullstack
nexus init --preset java-enterprise
nexus init --preset youtube-creator
nexus init --preset blogger
nexus init --preset solo-founder
```

### 인터랙티브 `init`

`nexus init`에서 프로젝트 이름, 설치 범위(전역·프로젝트), 대상 도구, 팩을 차례로 고르면 `nexus.json`을 만들어 준다.

> v0.6: 프로젝트 설정 부분은 CLI 대신 `setup` 단계로 먼저 만들었다. v0.8부터 공통 설정은 `/nexus setup`(`.nexus/project.yaml`), 개발 설정은 `/dev setup`(`.nexus/dev.yaml`)이 맡는다. 팩 선택과 설치는 `npx skills`가 맡는다. 자세한 내용은 아래 "프로젝트 설정"과 `docs/moai-setup-analysis.md`.

### 이전 논의와 달라진 결정

| 항목 | 이전 논의 | v0.3 |
| --- | --- | --- |
| 구현 기술 | TypeScript, Node.js, pnpm 워크스페이스, Commander.js | Rust 단일 바이너리 |
| CLI 배포 | `npm install -g @vogle/nexus` | `cargo install --git`, 이후 `cargo-dist` |
| 설정 형식 | YAML | JSON (`nexus.json`, `nexus.lock`) |
| Codex 설치 대상 | `AGENTS.md` | `.agents/skills/` (공유 파일에 쓰지 않음) |
| 저장소 구조 | `apps/`, `packages/` 다중 패키지 | 크레이트 하나로 시작, 필요 시 분리 |
| 초기 대상 도구 | Claude Code와 Codex | Claude Code와 Codex (스킬만 설치) |
| 팩 ID | 계층형 (`engineering/java`) | 단순 ID와 `domain` 항목 (`java`, `domain: "engineering"`) |
| 저장소 공개 범위 | 정하지 않음 | 비공개, 범용 팩만 나중에 공개 |

## 참고 프로젝트와 라이선스

- [MoAI-ADK](https://github.com/modu-ai/moai-adk) — `main`은 Go 단일 바이너리이고 GoReleaser로 여러 플랫폼 바이너리를 만들어 Homebrew와 설치 스크립트로 배포한다. `v4` 브랜치는 Rust로 새로 쓴 버전으로, `main`과 이력이 이어지지 않는다(2026-12-07 기준 가장 최근 브랜치). 라이선스는 두 브랜치 모두 Apache-2.0이라 글을 고쳐 써서 가져올 수 있다. 가져올 때는 라이선스 사본을 두고 출처와 고친 사실을 `THIRD_PARTY_NOTICES`에 적는다. 가져올 항목은 `docs/moai-catalog.md`에 정리했다.
- [ECC](https://github.com/affaan-m/ECC) — MIT 라이선스다. 가져온 항목은 출처를 `THIRD_PARTY_NOTICES`에 적는다. 가져올 항목은 `docs/ecc-engineering-catalog.md`에 정리했다.
- [vercel-labs/skills](https://github.com/vercel-labs/skills) — 여러 에이전트에 스킬을 설치하는 CLI다. 1단계 수동 검증에 사용한다.
- [BMAD Method](https://github.com/bmad-code-org/BMAD-METHOD) — 여러 모듈(개발, 창작, 창업, 테스트, 게임)을 `npx skills`로 모듈 폴더째 설치한다. 공통 모듈(`core-tools`의 `bmad`), 이름 규칙(`bmad-`), 모듈을 별도 저장소로 나누는 기준을 v0.8에서 참고했다. 글은 가져오지 않았다.
- [Codex Agent Skills 문서](https://developers.openai.com/codex/skills) — Codex 스킬 형식과 탐색 경로.

## 열린 질문

1. **이름**: Nexus는 Sonatype Nexus, GraphQL Nexus 등과 겹친다. (v0.11) OpenAI 공식 플러그인 목록에도 `nexus-ai`, `agent-nexus`, `nexusplus` 등 이름에 nexus가 든 플러그인이 10개 있다(2026-12-12 `codex plugin list`). 비공개로 운영하는 동안은 그대로 쓰고, 범용 팩을 공개하기로 할 때 저장소명과 패키지명(crates.io, Homebrew)을 확인해 정한다.
2. **builder 조각 크기**: 계획의 작업 하나를 builder 한 번으로 볼지, 더 잘게 나눌지는 saju에서 써 보고 정한다.
3. **Codex 에이전트 모델 지정**: `.toml`의 기본 모델·effort가 실제로 적용되는지, 띄울 때 넘긴 값이 그것을 덮어쓰는지 Codex 0.175에서 확인해야 한다.
4. **Codex `.toml` 설치 기본값**: 읽기 전용이 강제되지 않으므로 Codex에서는 에이전트 파일 없이 대체 경로만 쓸지 정한다. (v0.9) 에이전트가 실제로 실행되는 것을 확인해 설치를 기본으로 유지한다. 읽기 전용 역할은 지시로만 막는다는 점을 setup이 묻기 전에 알린다.
5. **플러그인으로 내보낼 범위 (v0.11)**: 플러그인 루트를 저장소 루트로 두면 `docs/`, 설계 문서, 테스트까지 설치본에 들어간다. 비공개로 쓰는 동안은 그대로 두고, 공개 전에 플러그인 폴더를 나눌지(또는 생성 단계를 둘지) 정한다.
6. **Codex에서 플러그인 스킬을 부르는 이름 (v0.11, 해결)**: Claude Code에서는 `name: nexus:dev`가 `/nexus:dev`가 되고 접두어가 겹치지 않는다(사실 8). Codex 0.175에서는 이 저장소를 `codex plugin marketplace add`·`codex plugin add nexus@nexus`로 설치하면 목록에 `nexus:nexus`, `nexus:nexus:dev`로 보이지만, `$nexus:dev`와 `$nexus:nexus:dev` 둘 다 dev 스킬을 실행한다(2026-12-12, 임시 `CODEX_HOME`에서 시험). core 스킬 `$nexus`도 Codex 플러그인에서 실행되고 상태를 `Codex plugin`으로 보고했다(이 시험은 status 글의 Codex 판단 문구를 고치기 전 판으로 했다). 그래서 스킬 글은 `$nexus:dev`, `$nexus`로 둔다.
7. **`allowed-tools`의 `..` 경로 (v0.11, 해결)**: `Bash(… "${CLAUDE_SKILL_DIR}/../nexus/…" *)` 규칙이 권한 질문 없이 그대로 맞는 것을 시험했고(2026-12-12), 2단계에서 dev 스킬이 이 경로를 쓴다.
8. **Claude Code가 `.agents/skills/`를 읽는지 (v0.11)**: `npx skills`가 `.agents/skills/`에만 설치하고 `.claude/skills/`가 비어 있던 시험에서도 Claude Code 2.1.341이 그 스킬을 실행했다. 「도구 어댑터」의 "Claude Code는 `.agents/skills`를 읽지 않는다"는 판단을 다시 확인한다.
9. **Codex 플러그인을 프로젝트에서만 켜기 (v0.11)**: `codex plugin add`는 사용자 범위라 모든 프로젝트에서 켜진다. 프로젝트 설정으로 끄는 것은 시험했지만, 사용자 설정에서 끄고 신뢰한 프로젝트의 `.codex/config.toml`에서만 켜는 방식은 시험하지 않았다. Codex 플러그인에서 `$nexus:dev setup`을 실제로 돌려 보는 것도 남았다.

# Nexus 설계

2026-12-14. `Nexus_Design.md`(v0.11)를 줄여 이 문서로 바꿨다. 다른 곳에 없는 설계 결정과 그 이유만 남겼고, 구현이 바뀌면 이 문서를 고친다. 변경 이력은 git log와 `docs/specs/`에 있다.

## 제품 정의

Nexus는 반복 작업에 필요한 AI 스킬과 템플릿을 팩으로 묶어, 프로젝트마다 필요한 것만 설치하게 하는 개인용 에이전트 킷이다. 웹 앱 프로젝트에는 개발 팩을, 콘텐츠 프로젝트에는 블로그·영상 팩을 설치하는 식으로 쓴다.

- 선택 설치가 핵심이다. 모든 규칙과 스킬을 한꺼번에 깔면 컨텍스트가 낭비되고 규칙이 부딪힌다.
- 실제 작업에서 반복이 확인된 워크플로부터 팩으로 만든다. Nexus 개발이 실제 프로젝트보다 시간을 더 쓰면 안 되므로, 확장은 필요가 확인된 뒤에 한다.
- 설치는 `npx skills`와 Claude Code·Codex 플러그인 마켓플레이스가 맡는다. 직접 만든 설치 CLI는 없다.
- 기존 도구와의 관계: MoAI-ADK와 ECC에서는 글만 고쳐서 가져오고 설치기는 쓰지 않는다(`docs/moai-catalog.md`, `docs/ecc-engineering-catalog.md`). 설치기는 둘 다 자기 콘텐츠만 설치하고 전역 설정을 고치기 때문이다(`docs/install-comparison.md`).

## 용어

- **팩(pack)**: 함께 배포되는 스킬 묶음. 예: `core`, `dev`, `blog`. 목록과 설정 파일, 의존(`requires`)은 `packs.json`에 있다.
- **팩 ID**: 슬래시 없는 단순한 이름(`dev`, `arch`). 한 번 정하면 바꾸지 않는다.
- **도메인(domain)**: 팩을 묶어 보는 분류(`core`, `engineering`, `product`, `content`, `creative`, `marketing`). 팩 ID에 넣지 않고 `packs.json`의 `domain`에만 적는다. 분류가 바뀌어도 팩 ID와 설치된 파일은 그대로다.
- **스킬(skill)**: `SKILL.md`와 그 스킬이 쓰는 템플릿·참고 파일을 담은 폴더 하나. 팩 안에서 골라 설치하는 최소 단위다.
- **어댑터(adapter)**: 팩 원본을 도구별 설치 경로와 형식에 맞추는 부분. 지금은 Claude Code(`.claude/skills/`)와 Codex(`.agents/skills/`)만 있고, 스킬만 경로를 옮겨 설치한다. 에이전트·훅·권한 설정은 도구마다 형식이 달라 단순 복사로 되지 않는다.

## 팩 구성

| 팩 | 도메인 | 진입 스킬 | 하는 일 | 상태 |
| --- | --- | --- | --- | --- |
| `core` | `core` | `nexus` | 공통 설정, 설치된 팩 안내, 글쓰기 규칙, 다음에 할 일 | 있음 |
| `dev` | `engineering` | `nexus:dev` | 개발 워크플로: setup → plan → spec → build → review → finish | 있음 |
| `blog` | `content` | `nexus:blog` | 콘텐츠 브리프, 초안, 발행 전 검토 | `packs.json`에만 있고 스킬은 아직 없음 |
| `arch` | `engineering` | `nexus:arch` | RFP·원시 자료를 요구사항 대장, 설계서, 추적표로 | 있음 |
| `qa` | `engineering` | `nexus:qa` | 만들어진 결과물을 테스트한다(`docs/pack-plan.md`의 `web-qa`를 합친다) | 있음 |
| `idea` | `product` | `nexus:idea` | 아이디어 검토와 리서치: 전제를 따지고 반박하는 `review`, 질문마다 출처를 찾는 `research`. 결과는 아이디어 브리프(문제, 대상, 근거와 출처, 반대 근거, 열린 질문)이고 `arch`로 넘긴다(`SPEC-20261215-idea-pack`) | 있음 |
| `ui` | `design` | `nexus:ui` | AI가 만든 티가 나지 않는 화면 디자인: `direction`(현재 상태 기록, 브리프, 서로 다른 HTML 시안 세 개, `DESIGN.md`), `build`(토큰과 첫 화면), `review`(스크린샷, 결정론 린트, 독립 리뷰어). 결과는 승인된 `DESIGN.md`와 검토된 화면이고 코드 리뷰와 커밋은 `dev`로 넘긴다(`SPEC-20261216-ui-pack`) | 있음 |
| `task` | `engineering` | `nexus:task` | 트래커의 작업을 가져와 작업마다 git worktree 하나와 Claude Code 세션 하나로 돌린다. 1단계는 GitHub Issues만이고 단계는 `setup`, `pull`, `push`, `run`, `sync`와 현황판이다. 세션은 평소의 `dev` 흐름으로 작업 하나를 끝내고, 트래커에는 `push`와 `sync`만 쓴다(`SPEC-20261219-task-pack`, `SPEC-20261229-task-push`, 조사는 `docs/task-tracker-research.md`) | 1·2단계 있음 |
| `video`, `game`, `picturebook`, `marketing` | `creative`, `marketing` | 팩 ID와 같음 | 쇼츠·롱폼 대본과 편집 브리프, 게임 기획, 동화책, 채널별 캠페인 문안 | 반복이 확인되면 |

이름을 정한 이유:

- 설계(RFP → 설계서)와 디자인(화면)이 영어로 둘 다 design이라 팩 이름에 `design`을 쓰지 않는다. 설계서를 만드는 팩은 `arch`다.
- `storybook`은 UI 개발 도구 이름과 겹쳐 쓰지 않는다. 동화책 팩은 `picturebook`이다.
- 화면 디자인 팩은 `design`이 아니라 `ui`다. 위 이유로 `design`을 피하고, `ui`는 짧고 화면 디자인만 뜻한다(`SPEC-20261216-ui-pack`). 도메인 이름은 `design`이다.
- `qa`는 만들어진 결과물을 시험하는 일이라 개발 중에 돌리는 테스트(`dev`)와 나눈다.

`arch`와 `qa`가 `dev`와 다른 팩인 이유는 「저장소를 나누는 기준」에 있다. 엔지니어링 팩 16개의 구성과 옮기는 순서는 `docs/pack-plan.md`에 있다.

영상 팩은 편집자가 바로 쓸 수 있는 작업 지시서까지만 만든다. 컷 편집과 렌더링 자동화는 반복되는 편집 패턴이 확인된 뒤에 검토한다. 템플릿은 쓰는 스킬 폴더 안에 두어 스킬과 함께 설치·업데이트·제거되게 한다.

## 구현 원칙

1. **팩에는 컴파일된 바이너리를 넣지 않는다.** 텍스트 파일(`SKILL.md`, 템플릿, 참고 문서)과 플랫폼에 상관없이 도는 스크립트(Node, POSIX `sh`)만 둔다.
2. **팩 원본과 어댑터를 분리한다.** 원본은 도구와 무관하게 쓰고, 도구별 경로와 형식은 설치 쪽이 맞춘다.
3. **Nexus는 자기가 만든 파일만 쓴다.** `AGENTS.md`, `CLAUDE.md`, MCP 설정처럼 여러 주체가 함께 고치는 공유 파일에는 쓰지 않는다. 넣을 내용이 있으면 붙여 넣을 문장만 보여 준다.
4. **소스 주석, 설명 문자열, 스킬 본문은 영어로 쓴다.** 설계 문서 같은 내부 문서는 한국어로 쓸 수 있다.
5. **스킬은 Claude Code와 Codex에서 함께 쓸 수 있게 쓴다.**
   - `SKILL.md` frontmatter는 공통 항목 `name`, `description`을 기본으로 쓴다. 인자를 받는 스킬은 `argument-hint`를, 스크립트 명령을 권한 질문 없이 돌려야 하는 스킬은 `allowed-tools`를 더한다(Codex는 이 두 키를 무시한다). 그 밖의 Claude Code 전용 키는 쓰지 않는다.
   - 본문에 특정 도구의 기능 이름을 쓰지 않는다. "Bash 도구로 실행한다" 대신 "다음 명령을 실행한다"라고 쓴다.
6. **브라우저 확인은 세 도구의 역할을 나눈다.**
   - Playwright는 CI에서 에이전트 없이 도는 E2E 코드다. 핵심 흐름만 고정하고, 결과가 일정하고 WebKit까지 시험할 수 있다.
   - agent-browser는 기본 도구다. 화면 확인, 콘솔·네트워크 조사, 새 흐름 탐색에 쓴다. CLI라 두 도구에서 똑같이 돈다.
   - Chrome DevTools MCP는 Lighthouse, 성능 트레이스, 메모리 누수 분석에만 쓴다.
   - 조사 순서는 CI 실패 → Playwright trace → 로컬에서 agent-browser로 재현이고, 성능·메모리 문제일 때만 DevTools MCP로 간다. 도구가 함께 내는 공식 스킬은 도구 버전에 맞춰 바뀌므로 복사하지 않는다.
7. **팩이 필요로 하는 외부 도구는 선언만 하고 설치하지 않는다.** 스킬마다 필요한 도구가 달라서 `requires_mcp`·`requires_cli`를 스킬 단위로 선언하기로 했다(아직 구현하지 않았다). 팩 사이 의존은 `npx skills`가 처리하지 못하므로 `packs.json`의 `requires`와 setup의 안내로 대신한다.

## 이름 규칙 (v0.11)

| 종류 | 형식 | 예 |
| --- | --- | --- |
| 허브 스킬 | `nexus` | `/nexus setup` |
| 팩 입구 스킬 | `nexus:<팩>` | `/nexus:dev`, 짧게 `/dev` |
| 그 밖의 스킬 | `nexus:<팩>-<스킬>` | `nexus:blog-draft` |
| 에이전트 | `<팩>-<역할>` (플러그인에서는 `nexus:<팩>-<역할>`) | `dev-builder` |
| 팩 설정 파일 | `.nexus/<팩>.yaml` | `.nexus/dev.yaml` |

- 이름이 짧도록 브랜드 접두어를 반복하지 않는다(`/nexus-dev plan` 대신 `/dev plan`). 팩 이름이 네임스페이스 역할을 한다. 같은 말을 되풀이하는 이름(`dev-dev`)은 쓰지 않는다.
- 이름은 저장소 전체에서 겹치지 않아야 한다. 설치하면 모든 스킬이 도구별 폴더 하나에 모이기 때문이다. 폴더 이름은 스킬 이름의 `:`를 `-`로 바꾼 것이다(`nexus:dev` → `skills/nexus-dev`). `scripts/check-names`가 이름 규칙, 폴더와 `name`의 일치, 중복, `packs.json`을 검사하고, `scripts/render-agents`가 에이전트 이름을 검사한다.
- 짧은 이름의 위험: Claude Code는 이름이 같으면 개인 전역 스킬(`~/.claude/skills/`)을 프로젝트 스킬보다 먼저 실행한다. 그래서 `/nexus status`와 `/dev setup`이 같은 이름의 개인 스킬을 찾아 알린다.
- 이름을 경로에서 자동으로 만들면 `tech-writer-tech-writer`처럼 반복되는 사례가 있다(BMAD #1422). Nexus는 이름을 frontmatter에 직접 쓰고 검사만 한다. 콜론은 Agent Skills 표준의 이름 규칙에서 벗어나지만 Claude Code, Codex, `npx skills`가 받아 준다. 못 받는 도구에서는 하이픈으로 바꾼다.

## 공통 팩 `core`

- 스킬 `nexus`가 모든 팩이 함께 쓰는 것을 맡는다: 공통 설정 `.nexus/project.yaml`(`/nexus setup`), 설치된 팩·설정 파일·이름 충돌·다음에 할 일(`/nexus status`), 출력 스타일, 글쓰기 규칙과 문장 검사(`skills/nexus/references/writing/`, `skills/nexus/scripts/prose-check.mts`).
- 다른 팩은 core가 함께 설치돼 있다고 본다(`requires: ["core"]`). 없으면 각 팩의 setup이 `/nexus setup`을 권하고 기본값으로 진행한다.
- 출력 스타일 원본은 core에 하나만 둔다. 다른 팩은 그 파일을 읽는다.
- 새 팩이 생겨도 core를 고치지 않게 하는 것이 원칙이다. 세션 상태가 그 예다(아래 포인터).

### setup 허브와 새 팩 알림 (`SPEC-20261230-setup-hub`)

`/nexus setup`은 공통 설정 뒤에 팩 표를 보여 주고, 고른 팩(`/nexus setup dev qa`처럼 이름으로도 고른다)마다 그 팩의 `workflows/setup.md`를 카탈로그 순서로 따른다. 파일을 모두 만든 뒤 미리보기 한 번, 승인 한 번으로 쓴다. 파일을 쓴 뒤의 단계(에이전트, 폴더, git 확인)는 팩마다 원래 질문을 그대로 하고, `agy` 약관 동의는 따로 묻는다. 팩별 setup은 팩 하나만 다시 설정할 때 쓰도록 남기고, 설정 파일도 팩별로 둔다(기존 파일을 옮기지 않아도 된다).

- **setup 필요도**: `core`와 `task`는 `required`, `dev`는 `recommended`, 나머지는 `optional`이다. `packs.json`의 `setup`과 core 카탈로그(`references/packs.md`)에 같은 값을 두고 `check-names`가 맞춰 본다.
- **승인이 한 번인 이유**: 팩마다 승인받으면 전부 설정하는 데 명령도 승인도 팩 수만큼 필요했다. 사용자가 모아서 한 번으로 골랐고, 미리보기에 파일이 모두 보인다.
- **알림을 세션 시작 hook이 아니라 팩 명령의 첫 호출에 붙인 이유**: hook은 Nexus를 쓰지 않는 세션에도 비용이 붙는다.
- **`/nexus setup`에서도 알림을 한 번 돌리는 이유**: 팩 단계 앞에서 한 번 실행하면 스스로를 git에서 빼는 `.nexus/.local`이 만들어진다. 그래서 새 프로젝트에서도 개인 파일의 git 확인이 통과한다.
- **플러그인 버전이 아니라 팩과 설정 키를 비교하는 이유**: 스킬 폴더로 설치하면 플러그인 버전을 읽을 수 없다. 본 것은 `.nexus/.local/seen.json`에 남긴다.
- **알려진 한계**:
  - 팩이 프로젝트와 전역 스킬 폴더에 나뉘어 있으면 알림은 설치되지 않은 것으로 본다(스크립트는 자기 옆의 `nexus-<팩>` 폴더만 본다).
  - 사용자가 이름을 정하는 설정 키는 `new-keys`로 계속 남기도 한다.
  - 새 키는 지난 확인 때 읽을 수 있는 설정 파일이 있던 팩에만 알린다. 나중에 설정한 팩은 알림 없이 기록하고, `status` 표에는 `new-keys`가 그대로 보인다.
  - YAML 읽기는 일부러 좁게 만들었다. 앵커나 별칭이 있는 파일은 `unreadable`이다. flow 맵 안에 태그가 있거나(`{ !t a: 1 }`) 공백이 든 키가 있으면 키를 잘못 읽기도 한다. 팩 템플릿은 이런 형식을 쓰지 않는다.
  - 긴 공백이 이어지는 줄에서는 일부 정규식의 작업이 공백 길이의 제곱으로 늘기도 한다. 팩 템플릿에는 그런 줄이 없다.
  - `required`는 팩을 처음 쓰기 전에 setup이 필요하다는 뜻이다. 모든 프로젝트가 그 팩을 설정해야 한다는 뜻은 아니다.

## 설정, 상태, 구조 (다른 문서에 있음)

이 절의 내용은 구현 쪽 문서가 기준이다. 여기서는 어디를 보면 되는지만 적는다.

| 주제 | 기준 문서 |
| --- | --- |
| 세션 상태 파일과 상태줄 | `skills/nexus/references/state.md` |
| 공통 설정 `.nexus/project.yaml` | `skills/nexus/references/project-schema.json` |
| 개발 설정 `.nexus/dev.yaml` | `skills/nexus-dev/references/dev-schema.json` |
| 플러그인 구조, 저장소 구조, 배포와 설치 | `README.md`, `docs/specs/SPEC-20261212-plugin-*.md`, `docs/plans/20261212-plugin-structure.md` |
| 도구 어댑터와 Codex 지원 범위 | 현재 스킬과 `README.md`. 범위의 원칙은 아래 「Codex 지원 범위」 |
| 참고 프로젝트와 라이선스 | `THIRD_PARTY_NOTICES`, `licenses/` |

설정을 정할 때 지킨 원칙은 남긴다.

- 설정 파일은 팩마다 하나이고, 각 팩의 setup은 자기 파일만 쓴다(`/nexus setup`은 고른 팩의 `setup.md`를 그대로 따라 그 파일을 쓴다). 우선순위는 이번 요청 > `CLAUDE.md`·`AGENTS.md` > `.nexus` 파일 > 스킬 기본값이다.
- 파일이 없을 때 각 단계는 한 번 알리고 setup을 권한 뒤 기본값으로 진행한다.
- 세션 상태는 표시용이다. 어떤 단계도 상태 파일을 읽어 판단하지 않는다. 상태줄은 기존 상태줄을 그대로 실행한 뒤 한 줄만 덧붙이고, 데이터가 오래됐거나 없으면 그 줄을 숨긴다.
- 상태줄은 갱신할 때마다 돌기 때문에 `sh`만 쓰고 새 프로세스를 거의 띄우지 않는다. 기록은 변경당 몇 번뿐이라 Node로 한다. 비용이 큰 쪽은 기록 명령이 늘리는 모델 왕복이어서, 스킬은 기록 명령을 다른 도구 호출과 한 메시지에 묶어 보낸다.
- 플러그인은 `statusLine` 설정 키를 넣을 수 없어 `install-statusline`이 개인 설정에 넣는다. 저장소가 심어 둔 파일이 매번 실행되지 않도록 복사본은 작업 트리 밖(플러그인 데이터 폴더)에 둔다.
- 커밋·PR 설정(`git`, `commits`)은 dev에 둔다. 두 번째 팩도 커밋을 하게 되면 공통으로 옮긴다.

## 저장소를 나누는 기준

- **지금은 저장소 하나에 모든 팩을 둔다.** `npx skills`가 스킬·폴더 단위로 설치하고 잠금 파일에 스킬별 내용 해시를 기록하므로, 한 팩을 고쳐도 다른 팩을 쓰는 프로젝트의 파일은 바뀌지 않는다. `render-agents`, 이름 규칙, 팩 사이 문서 형식을 한곳에서 관리할 수 있다. BMAD, Anthropic knowledge-work-plugins, wshobson/agents도 저장소 하나에 여러 영역을 둔다.
- **나누는 경우**: 팩에 실행 코드나 도구가 많아질 때(영상 렌더링, 게임 엔진 연동), 공개 범위가 다를 때(범용 팩만 공개), 릴리스 주기나 관리하는 사람이 다를 때.
- **개발팀 포지션은 팩으로 나눈다.** 다른 사람이 다른 시점에 하고 결과를 문서로 넘기는 일(설계자 → `arch`, QA → `qa`)은 팩으로 둔다. 한 흐름 안에서 부르는 일꾼(slicer, builder, reviewer)은 에이전트로 둔다. 팩끼리는 문서 형식(설계서 → SPEC)으로 잇는다. 팩 의존을 `npx skills`가 처리하지 못하므로 공통 문서 형식은 원본 한 곳에 두고 스크립트로 각 팩에 복사한다.
- **공개**: 2026-12-15에 1.0.0으로 이 저장소를 그대로 공개했다(새 저장소로 옮기지 않음). 공개 전에 `docs/`의 내부 프로젝트 이름을 일반 표현으로 바꿨고, 그 뒤로는 `docs/`를 포함한 모든 추적 파일과 커밋·PR 글에 내부 이름을 쓰지 않는다(`AGENTS.md`, `scripts/check-private-names`). 예전 커밋에는 이름이 남아 있으며, 공개할 때 사용자가 이를 받아들였다.

## 에이전트 (dev 팩)

단계 순서, 승인, 판정 기록은 dev 스킬의 `workflows/*.md`가 정한다. 에이전트는 단계 안의 일 하나를 맡는 일꾼이다. 부모(메인) 세션이 차례로 띄우고, 돌려받은 결과를 직접 확인한 뒤 다음으로 넘어간다. 계약은 `skills/nexus-dev/references/agent-contract.md`, 원본은 `skills/nexus-dev/references/agents/*.md`다.

### 구성과 나눈 이유

| 에이전트 | 단계 | 하는 일 | 쓰기 |
| --- | --- | --- | --- |
| `dev-researcher` | plan | 질문 하나를 코드나 공식 문서로 조사해 인용·출처·읽은 시각과 함께 돌려준다. 질문마다 하나씩 병렬로 띄운다 | 읽기 전용 |
| `dev-slicer` | 승인 ① 뒤, build 전 | 승인된 계획·SPEC을 조각, 조각별 쓰기 범위, AC별 확인 명령으로 나눈다 | 읽기 전용 |
| `dev-builder` | build | 조각 하나를 테스트 먼저 구현한다. 한 번에 하나만 띄운다 | `scope` 안 |
| `dev-documenter` | build 끝, review 전 | SPEC `## Result`, 문서, CHANGELOG, 지정한 주석 줄을 이미 한 변경에 맞춘다 | 문서와 주석 줄만 |
| `dev-reviewer` | review | 독립 리뷰. 발견 사항만 돌려주고 판정은 부모가 적는다 | 읽기 전용 |
| `dev-finisher` | finish | 커밋 메시지와 PR 본문 초안을 템플릿대로 쓴다 | 읽기 전용 |

- **SPEC과 계획은 메인이 쓴다.** 사용자가 대화에서 고른 선택과 승인이 들어가서 대화 맥락이 없는 에이전트는 쓸 수 없다. slicer는 승인된 내용을 builder 단위로 쪼개는 일만 하고, 열린 질문이 나오면 메인이 사용자에게 묻는다.
- **문서 작업은 review 앞에 둔다.** 문서도 리뷰를 거쳐 커밋되게 하기 위해서다.
- **SPEC 형식은 스크립트가 검사하고, 승인은 SPEC의 내용에 묶는다.** 같은 세션이 쓰고 같은 세션이 눈으로 확인하는 점검 목록은 REQ 한 줄에 `shall`이 둘 있는 실수를 놓쳤다. 그래서 `spec-check.mts`가 형식을 확인하고(오류는 exit 1, 경고는 exit 0), 승인 ①에서 요구사항·AC·`forbidden:` 경로·Decisions의 SHA-256을 `approved` 줄에 적는다. Plan·Risks·Result와 상태, `write:` 경로, `verify:` 명령은 해시에 넣지 않는다. 그것들은 build 중에 바뀌는 것이 정상이기 때문이다. 해시가 다르면 build가 `approval-stale`로 멈추고 승인 ①을 다시 받는다. 해시는 Intent, Non-goals, `write:` 경로의 변경은 알아채지 못하므로 그런 변경은 기존처럼 사용자가 승인 ①을 다시 준다. 방식은 MoAI-ADK의 `moai spec check`와 `approval_digest`에서 가져왔고 코드와 글은 새로 썼다.
- **승인 ①은 기본으로 메인이 받는다.** `approvals.plan`의 기본값은 `ask`다. `approvals.plan: auto`이면 standard 계획에 사람이 판단할 것(열린 질문, 확인되지 않은 가정, 새 의존성, 보호 경로나 검사 설정 파일, 보안·공개 API)이 없을 때 계획을 보여 주고 build로 넘어간다. large의 SPEC 승인과 다시 받는 승인 ①은 그대로다. worktree에서 요청 하나를 끝까지 이어 가기 위해서다. 가드 완화는 하지 않았다. 완화할 범위가 Claude가 쓰는 run record에 있기 때문이다.
- **승인 ②, 커밋, push·PR 확인은 메인이 한다.** 에이전트는 사용자에게 물을 수 없고 바깥으로 나가는 일은 별도 확인이 필요하기 때문이다. `git.commit`·`git.push`를 `auto`로 고른 경우만 예외이고, 조건은 `dev-schema.json`과 finish 워크플로에 있다. 기본값은 둘 다 `ask`다. PR·merge·배포·force push는 항상 별도 확인이다.
- **trivial 변경은 에이전트를 거치지 않는다.** 넘기는 비용이 일보다 크다.
- **worktree를 만들지 않는다.** 모든 단계와 에이전트는 사용자가 세션을 시작한 checkout에서 일한다. 이미 worktree 안에서 시작했으면 그 안에서만 한다. `isolation: worktree`는 새 worktree가 지금 HEAD가 아니라 기본 브랜치에서 갈라지고 절대 경로로 원래 checkout에 쓰는 문제가 보고되어(anthropics/claude-code#56137) 쓰지 않는다.
- **여러 변경의 병렬 실행은 사용자가 worktree마다 세션을 띄워 한다.** build 안에서 worktree로 나누지 않는다. build는 한 변경의 슬라이스를 한 checkout에서 순서대로 처리하는 단계라서, 그 안에서 worktree를 나누면 승인·리뷰·커밋의 단위인 변경과 계층이 맞지 않는다. Nexus는 이 수동 방식을 돕기만 한다: `references/worktrees.md`, `status`의 worktree 줄, worktree 안의 finish가 merge하지 않는 것. setup은 `.worktreeinclude`를 건드리지 않는다. Claude Code가 main checkout의 스킬·에이전트를 worktree로 읽어 주는데, 그 폴더를 `.worktreeinclude`에 넣으면 이 동작이 꺼지기 때문이다.
- **MoAI의 카드 장부와 lane은 가져오지 않는다.** 여러 세션이 한 저장소에서 동시에 일할 때 충돌을 막는 장치인데, Nexus는 한 세션이 한 변경을 처리한다. 장부가 하던 일은 slicer의 쓰기 범위, builder의 `blocked`, 변경별 브랜치가 맡는다. 동시 세션이 잦아지면 Vibe Kanban 같은 기존 도구부터 검토한다.

### 계약의 핵심

- 부모는 `task`, `scope`(쓰기 / 읽기만 / 금지 경로), `base`(현재 HEAD), `refs`만 넘긴다. 대화 맥락은 넘기지 않는다.
- 에이전트의 첫 줄은 `RESULT <role> <ok|blocked|not_run> <target>`로 고정한다. 에이전트의 `ok`는 증거가 아니라서 부모가 `git status`, 범위, 테스트를 다시 확인한다.
- 깊이는 한 단계다. 에이전트는 다른 에이전트를 띄우거나 사용자에게 묻지 않는다. 결정이 필요하면 `blocked`와 질문을 돌려준다.
- 쓰기 전에 HEAD가 `base`와 같은지 확인하고, 커밋·push·의존성 설치·설정 파일 수정은 하지 않는다.
- 설치된 에이전트가 없으면 원본 지시문을 채운 일반 서브에이전트, 그다음 (review만) 새 세션이나 다른 호스트의 CLI, 마지막으로 같은 세션을 쓴다. review는 독립 리뷰어가 없으면 `blocked`이고 finish로 가지 않는다. 대체 경로를 쓰면 결과에 밝힌다.

### 원본과 설치

- 원본(`references/agents/<역할>.md`)이 기준이고, `scripts/render-agents`가 Claude Code용 `.claude/agents/*.md`와 Codex용 `.codex/agents/*.toml`을 만든다. 플러그인으로 설치하면 루트 `agents/`의 파일이 `nexus:dev-<역할>`로 뜨고, `npx skills`는 에이전트 파일을 설치하지 않으므로 setup이 승인 후 복사한다. `--check`는 생성물이 최신인지 확인한다.
- `<스킬>/agents/`에는 두지 않는다. Codex가 스킬 설정 파일 `agents/openai.yaml`을 읽는 폴더라 헷갈린다.
- Codex 에이전트는 부모의 sandbox와 승인 설정을 물려받아 파일로 읽기 전용을 강제할 수 없다. 읽기 전용 역할은 지시로만 막는다.

### 모델 지정

역할마다 도구별 기본 모델과 effort를 정해 두고, 값은 원본 frontmatter(`claude`, `codex`, `why`, `order`, builder의 `ladder`) 한 곳에만 둔다. `render-agents`가 이 값을 검사해 생성 파일과 계약 문서의 표에 넣는다. **현재 값의 기준은 원본 frontmatter와 `agent-contract.md`의 표다.** 아래는 2026-12-14에 두 곳과 맞춰 본 값이다.

| 역할 | Claude Code | Codex | 이유 |
| --- | --- | --- | --- |
| researcher | sonnet · medium | gpt-6.2-sol · medium | 넓게 읽고 출처를 정확히 보고해야 함 |
| slicer | opus · high | gpt-6.2-sol · high | 나누기가 build 전체를 좌우함. sol의 큰 컨텍스트가 많이 읽기에 유리 |
| builder | sonnet · high | gpt-6.2-sol · medium | 작은 단위를 여러 번 하고 부모가 매번 확인함. 어려운 단위는 사다리로 올림 |
| documenter | sonnet · low | gpt-6.2-sol · low | 이미 정해진 내용을 문서에 옮김 |
| reviewer | opus · high | gpt-6.3-astra · high | builder와 다른 모델의 강한 읽는 쪽 |
| finisher | haiku · low | gpt-6-luna · low | 주어진 사실로 템플릿만 채움 |

- Claude는 haiku·sonnet·opus·fable 네 단계이고 Codex 코딩 모델은 sol(일상)과 astra(최강) 두 단계다. 그래서 Codex는 sol · high가 opus 자리를 맡고, astra는 reviewer와 builder 사다리 꼭대기에만 쓴다.
- 우선순위는 ① `.nexus/dev.yaml`의 `agents.<역할>.<호스트>.model`·`effort`(값 하나씩 덮어씀) → ② 에이전트 파일의 기본값 → ③ 파일 없이 일반 서브에이전트로 돌 때는 부모가 원본 값을 넘긴다.
- Claude Code는 호출 때 별칭만 받고 전체 모델 ID는 에이전트 파일에서만 쓸 수 있다. Codex는 `gpt-6.2-sol`처럼 버전이 붙은 이름만 받아서 이름이 낡을 수 있다. `render-agents`는 이 컴퓨터의 Codex 모델 목록과 비교해 낡은 이름을 경고만 한다.
- effort는 두 도구가 함께 받는 `low`~`max`만 쓴다. Codex `ultra`는 스스로 작업을 나눠 맡겨서 "에이전트는 에이전트를 띄우지 않는다"와 맞지 않아 뺐다.

### builder 사다리

builder 단위는 세 단 중 하나에서 돈다: default(sonnet · high / gpt-6.2-sol · medium), hard(opus · high / gpt-6.2-sol · high), escalate(fable · high / gpt-6.3-astra · high). 값은 `agent-contract.md`의 사다리 표가 기준이다.

- `hard`는 slicer(작은 변경은 메인)가 코드를 읽고 확인한 이유가 있을 때만 붙인다: `concurrency`, `persisted-data`, `security`, `public-contract`, `untested-code`, `hard-to-test`. 크기, 파일 수, 낯선 언어는 이유가 아니다. 크면 나눈다.
- `Blocked by: check`(확인이 세 번 고쳐도 실패)로 막히면 한 단 위에서 한 번 다시 맡긴다. 범위·기준 커밋·결정으로 막힌 것은 올리지 않는다. 사용자가 풀 일이고 더 센 모델이 풀 일이 아니기 때문이다. 꼭대기에서도 막히면 멈추고 사용자에게 묻는다.

### 커밋·PR 템플릿

템플릿은 사용자가 만든다. Nexus는 예시(`references/templates/*.example.md`)만 주고, 복사한 뒤로는 사용자 파일이라 덮어쓰지 않는다. 찾는 순서는 설정에 적은 경로 → `.nexus/templates/` → 저장소 기본 템플릿 → `commits.style`이다. 언어는 `language.commits`를 따르고, 형식은 템플릿이 `commits.style`보다 우선한다.

## Codex 지원 범위

Claude Code가 주 도구이고 Codex는 비용이 거의 들지 않는 범위에서만 지원한다.

1. 설계는 Claude Code 기준이다. Codex에 없는 기능(플러그인으로 에이전트 배포, 편집 전에 묻는 hook, 출력 스타일)은 Claude Code에서만 쓰고 Codex에서는 "지원 안 함"으로 둔다. Codex 때문에 Claude Code 기능을 포기하지 않는다.
2. Codex 전용 작업은 만들지 않는다. 같은 원본에서 자동으로 나오는 것(스킬, `render-agents`가 만드는 `.toml`)만 지원한다.
3. 스킬 글의 Codex 분기는 `$<팩>` 호출 표기, 읽기 전용이 강제되지 않는다는 경고, 프로젝트 신뢰 안내 정도로 둔다.
4. 새 기능에는 Codex 문장, 테스트, 확인을 요구하지 않는다.

**2026-12-29 결정: 호스트로서의 Codex 지원을 실험적이라고 밝힌다(없애지는 않는다).** README가 두 도구를 나란히 소개해 실제보다 많이 약속했다. 편집 전에 묻는 hook, 에이전트 진행 표시, `task`의 Codex 세션 실행처럼 Codex에서 되지 않는 부분이 여럿이다. 1.0.0 이후에 추가한 기능은 Codex에서 실행해 보지 않아 동등하게 지원한다고 말할 근거가 없다. 2027년 1월 말에 다시 검토하고, 사용한다는 신호가 없으면 SPEC을 거쳐 메이저 버전에서 제거한다. Claude Code 안에서 Codex CLI를 쓰는 기능(image 팩의 `codex` 엔진, 다른 도구로 하는 리뷰)은 이 결정의 대상이 아니다. 구현 원칙 5(스킬을 두 도구에서 읽을 수 있게 쓴다)는 이미 있는 글에 그대로 적용하고, 로드맵에 남은 `task`의 Codex 세션 실행은 재검토 때까지 만들지 않는다.

확인한 것(2026-12-11, Codex CLI 0.175): `nexus`와 `dev` 스킬이 인식되고, `dev-researcher`가 하위 에이전트로 실행돼 계약 형식대로 답했다. 프로젝트를 신뢰해야 `.codex/agents/`를 읽는다. Codex는 플러그인 스킬을 `nexus:nexus:dev`처럼 보여 주지만 `$nexus:dev`로 실행된다(2026-12-12 확인). Codex 플러그인은 서브에이전트를 담지 못해서 에이전트는 `$nexus:dev setup`이 `.codex/agents/`로 복사하게 했다. 이 경로는 아직 실제로 돌려 보지 않았다.

## 설치 방법을 정한 이유

- Claude Code는 플러그인 하나 `nexus`(마켓플레이스 `vogle`, 설치 이름 `nexus@vogle`)에 모든 팩을 담는다. 팩마다 플러그인을 만들면 명령이 `/nexus-dev:…`처럼 되어 원하는 이름이 나오지 않는다. 팩마다 입구 스킬이 하나라서 쓰지 않는 팩의 설명이 컨텍스트에 올라가는 부담도 작다.
- 이름 규칙 조사(BMAD `bmad-`, Spec Kit `/speckit.plan`, superpowers·vercel의 `소속:이름`, ECC의 접두어 없는 `/plan`)에서 Claude Code 사용자에게 `소속:이름`이 가장 익숙했다. 플러그인 이름이 그 소속이 된다.
- 플러그인은 에이전트·출력 스타일·hook을 함께 배포하고 `/plugin update` 한 번으로 올라가서, 에이전트 설치와 업데이트를 따로 관리할 필요가 없다. 그래서 Claude Code의 기본 설치로 정했다.
- Codex도 같은 마켓플레이스를 받는다(`codex plugin marketplace add`, `codex plugin add nexus@vogle`). 팩을 골라 설치하거나 스킬 파일을 커밋해 두고 싶으면 `npx skills --skill`을 쓴다.
- 한 도구에는 한 방법만 쓴다. 같은 도구에서 두 방법이 겹치면 같은 스킬이 두 번 뜬다. `/nexus status`가 설치 방법을 보여 주고 겹치면 경고한다.
- `npx skills`는 원본을 `.agents/skills/<이름>/`에 두고 `.claude/skills/<이름>`을 그 링크로 만든다.
- 플러그인은 `main`이 아니라 `stable` 브랜치에서 배포한다(2026-12-19). `marketplace.json`의 플러그인 출처가 `url` 형식(`https://github.com/vogle/nexus.git`, `ref: stable`)이라 `main`에 push해도 사용자에게 가지 않고, `git push origin main:stable`이 배포다. `github` 형식은 Codex 문서에 없고 Codex는 풀 수 없는 항목을 건너뛰므로 두 도구가 모두 읽는 `url` 형식을 쓴다. 절차는 `AGENTS.md`의 Releasing에 있다.

## 로드맵

MVP(`core`, `dev`)는 끝났고 이 저장소와 첫 파일럿 프로젝트에서 쓰고 있다. 훅 중 보호 경로 강제와 검사 우회 차단은 플러그인 guard로 들어갔다(`SPEC-20261213-plugin-guard`).

2026-12-14에 정한 순서: **core 글쓰기 규칙(완료, `SPEC-20261214-writing-rules`) → `arch`(완료, eval 실행함 `1f9130f`, `SPEC-20261214-arch-pack`) → `qa`(완료, eval 실행함 `aa42671`, `SPEC-20261215-qa-pack`) → `idea`(완료, eval 실행함, `SPEC-20261215-idea-pack`) → `ui`(완료, eval은 부모가 실행, `SPEC-20261216-ui-pack`)**.

| 순서 | 범위 | 비고 |
| --- | --- | --- |
| 1 | `arch` (완료) | 입력은 PDF·DOCX·Excel, 출력은 Markdown이고 DOCX·Excel로 내보낸다. HWP는 지원하지 않는다. 설계서는 `dev`의 SPEC으로 이어지는 문서 형식을 쓴다 |
| 2 | `qa` (완료) | 만들어진 웹 앱을 브라우저로 테스트한다. setup → plan → run → review. `docs/pack-plan.md`의 `web-qa` 중 브라우저 시험만 들어갔고, 성능 추적과 Lighthouse 감사(`perf`)는 Chrome DevTools MCP로 들어갔고, 부하 시험 같은 나머지 `web-qa` 성능 시험은 아직 없다 |
| 3 | `idea` (완료) | 아이디어 검토·리서치, 결과는 아이디어 브리프. 두 단계(`review`, `research`)이고 `arch`가 브리프를 입력으로 받는다. 고객 인터뷰·설문, 재무 모델, 가격 연구, 구매자 패널 시뮬레이션은 넣지 않았다 |
| 4 | `ui` (완료) | 화면 디자인. 단계는 setup → direction → build → review 넷이다. 기본 스택은 React + Tailwind + shadcn이고 다른 스택은 CSS 사용자 속성(토큰)만 지원한다. 시안은 HTML 스케치이고 이미지 생성, Figma, 유료 컴포넌트 서비스, 로고·일러스트 제작은 넣지 않았다 |
| 5 | SPEC 형식 검사 (완료) | `dev`의 `scripts/spec-check.mts`. REQ마다 `shall` 하나, `When` REQ의 실패 경로, AC마다 `verify:`, Scope, 12개·400줄 기준을 읽기만 하는 스크립트가 확인하고, spec·build·finish 단계가 그것을 돌린다. 승인은 요구사항·AC·금지 경로·Decisions의 해시(digest)에 묶어서 승인 뒤에 그 내용이 바뀌면 build가 멈춘다(`SPEC-20261219-spec-check`). `nexus tool spec check`라는 별도 명령은 만들지 않았다 |
| 6 | `task` (1·2단계 완료) | GitHub Issues를 작업 기록으로 가져와(`pull`) 작업마다 worktree 세션을 띄우고(`run`) 상태와 PR 링크를 이슈에 돌려준다(`sync`). 2단계인 등록(`push`)은 사용자의 말로 새 이슈 하나를 만든다. ClickUp·Backlog는 3단계, Orca 실행 방식과 Codex는 4단계다. 아직 자동 폴링, 병합, 이슈 닫기, 작업끼리 충돌을 미리 나누는 계획은 없다 |
| 이후 | `blog`, `video`, `marketing`, 프리셋·전역 설치, 목록·필터, Gemini CLI·Cursor 어댑터, 범용 팩 공개 | 해당 작업의 반복이나 실제 필요가 확인되면. 팩이 열 개를 넘으면 도메인별 목록을 검토한다 |

모든 새 팩은 core의 글쓰기 규칙과 `prose-check`를 그대로 쓴다. 다만 `task`는 쓸 곳이 거의 없다. 기록은 이슈 글을 데이터로 담고 트래커 댓글은 댓글 언어의 고정 템플릿이며, `push`의 이슈 초안은 사용자의 말로 쓰되 글쓰기 검사를 돌리지 않는다.

### arch에서 build 중 정한 것

- **설계서 양식은 우리 구조다.** arc42의 아이디어(절 구성)만 쓰고 문장은 새로 썼다. 절 순서는 7개까지만 arc42와 같고 테스트로 고정했다. 사용자가 이 방식을 골랐다. MADR(결정 기록 양식)은 쓰지 않는다.
- **RFP 번호를 그대로 둔다.** 번호가 없을 때만 `R-<n>`을 만들고 생성했다고 표시한다. 고객이 자기 번호로 추적할 수 있어야 한다.
- **확인 방법은 넷으로 고정한다.** Analysis, Demonstration, Inspection, Test. 자동화할 수 없는 확인은 추적표에 남고, `dev` SPEC의 `verify:`는 명령으로만 쓴다.
- **대장 승인은 front matter에 둔다.** `approved: <날짜>, by user` 한 줄이 없으면 `design`이 돌지 않고, 대장을 고치면 그 줄을 지우고 다시 승인받는다.
- **`xlsx`의 CSV 수식 주입을 막는다.** `=`, `+`, `-`, `@`로 시작하는 칸을 문자열로 바꾸고, 지나치게 큰 zip은 읽지 않는다. (2026-12-16 이후 `xlsx.mts`가 같은 일을 한다. CSV는 사용자가 요청할 때만 쓴다.)
- **trace-check는 틈 종류가 더 많다.** 요구사항 누락, 알 수 없는 설계 항목, 설계 항목의 근거 없음, 중복 번호 외에 대장과 추적표의 불일치(mismatch), 잘못된 확인 방법(bad-method) 등을 잡는다.

### qa에서 build 중 정한 것

- **브라우저 도구는 Aside → agent-browser → Playwright 순서다.** 사용자의 브라우저 규칙을 따르고, 앞 도구가 없거나 실패할 때만 다음으로 간다. 순서는 `.nexus/qa.yaml`의 `browser.order`로 바꾼다.
- **Aside 증거는 출력으로 받는다.** `aside repl`은 자기 세션 폴더 밖에 파일을 쓰지 못하고, 한 번 실행한 세션 폴더는 끝나면 지워진다. 그래서 스크립트가 스크린샷을 base64 줄로 출력하고, `aside-evidence.mts`가 그 출력(`--json`)을 읽어 증거 폴더에 파일로 쓴다.
- **증거는 git 밖에 둔다.** 기본 위치는 `.nexus/.local/qa`다. Aside는 로그인된 브라우저를 쓰므로 스크린샷에 개인 정보가 찍힐 위험이 있다. 보고서에는 증거 파일 이름만 적는다.
- **2026-12-16: 기본 순서가 agent-browser → Aside → Playwright로 바뀌었다.** agent-browser는 `AGENT_BROWSER_ALLOWED_DOMAINS`로 호스트 목록을 스스로 지키고, 사용자가 직접 해야 하는 단계를 `--headed`로 보이는 창에서 할 수 있다. 기존 `.nexus/qa.yaml`은 바꾸지 않고, 설정을 다시 돌리면 새 기본값을 diff로 보여 주고 바꿀지 묻는다. 계획에는 `Kind: flow|debug`가 생겼다. `debug` 시나리오는 버그나 콘솔 로직을 확인하며 Chrome DevTools MCP를 먼저 쓰고(서버 플래그 규칙을 지킬 때), 아니면 agent-browser로 한다. 페이지 안에서 값을 읽는 `js:` 식은 계획에 적어 승인받은 읽기 전용 식만 실행하고, 식이 새로 필요하면 멈추고 묻는다. 순서를 정한 위쪽 줄(Aside → agent-browser → Playwright)은 이 결정 전의 기록이다.
- **Chrome DevTools MCP는 가끔 쓰는 도구이고 `browser.order`에 넣지 않는다.** 기능 시험은 agent-browser → Aside → Playwright가 그대로 맡고, DevTools MCP는 `checks`에 `perf`가 있을 때 성능 추적과 Lighthouse 감사에만, 그리고 원인이 불분명한 실패를 읽을 때만 쓴다. 읽기 전용이고 호스트 허용 목록이 없어서 이동 뒤 주소를 확인한다. 설정 단계는 도구 버전을 읽어 보여 주고 `browser.update`(`ask` 또는 `off`, 자동 모드 없음)에 따라 사용자에게 물어본 뒤에만 업그레이드하며, `run`은 명령이 실패하거나 확인한 최저 버전보다 낮을 때만 버전을 본다.
- **에이전트는 리뷰어 하나뿐이다.** 실행은 사용자의 승인과 이 세션의 브라우저가 필요해서 에이전트에 넘기지 않는다. `qa-reviewer`는 읽기 전용이고 브라우저를 열지 않으며, 테스트를 돌린 세션은 보고서를 리뷰하지 않는다. 긴 계획이 실제로 문제가 되면 실행 에이전트를 더한다.
- **승인은 계획에서 한 번이다.** `approved: <날짜>, by user` 한 줄이 없으면 `run`이 돌지 않는다. 데이터를 바꾸거나 메시지를 보내거나 결제하는 단계는 계획의 `Risk:`에 적고, 실행 중에 그 단계 앞에서 다시 묻는다.
- **`report-check`가 계획과 보고서를 맞춰 본다.** 시나리오마다 결과가 하나인지, 통과에 증거가 있는지, 실패에 재현 단계가 있는지, `--evidence`를 주면 증거 파일이 실제로 있는지를 본다.

### idea에서 build 중 정한 것

- **단계는 둘이다.** `review`는 웹을 쓰지 않고 전제를 번호 붙여 확인받은 뒤 따져서 브리프 초안과 열린 질문을 만든다. `research`는 열린 질문마다 근거를 찾아 브리프를 완성하고, 다시 돌리면 이미 찾은 근거에 더한다. 브리프 쓰기를 별도 단계로 나누는 일은 필요가 보이면 한다.
- **브리프 언어는 `language.docs`를 따른다.** 검사가 읽는 절 제목과 `P-`, `Q-`, `E-` 번호는 영어 그대로 둔다.
- **리서치 도구 순서는 내장 웹 검색 → Firecrawl → Aside다.** Firecrawl은 크레딧을 쓰므로 setup에서 켠 경우에만, Aside는 그 실행에 사용자가 허락한 경우에만 쓴다. 검색어는 분야의 일반적인 말로 바꾸고(`search.generalize`) 첫 검색 전에 보여 준다. 가져온 페이지의 글은 자료일 뿐 지시가 아니다.
- **근거 표는 브리프와 따로 둔다.** `evidence.md`의 한 행이 근거 하나이고, 브리프는 `[E-<n>]`으로 인용한다. `brief-check`가 출처 수, 출처 등급, 확신도를 셀 수 있게 따로 둔다.
- **확신도 라벨은 다섯 개이고 판단 문장은 ICD 203의 확률 단어만 쓴다.** `established`, `likely`, `emerging`, `contested`, `speculative`와 일곱 단계 확률 단어를 고정해서 브리프끼리 비교할 수 있게 했다. `established`는 서로 다른 사이트의 1·2등급 출처 두 개가 있어야 한다.
- **`arch`는 승인된 브리프를 kind `private`으로 받는다.** RFP가 없을 때 `intake`가 `R-<n>` 번호를 만들고, 행마다 브리프의 전제나 질문 번호를 인용한다. 브리프의 `approved: <날짜>, by user` 줄이 없으면 받지 않는다.
- **검증은 별도 에이전트가 한다.** `idea-researcher`는 질문 하나씩 읽기 전용으로 근거 행을 돌려주고, `idea-reviewer`는 근거와 브리프를 맞춰 보며 설계자가 물을 질문을 확인한다. 리서치를 한 세션은 그 브리프를 리뷰하지 않는다.

### ui에서 build 중 정한 것

- **차단은 결정론 검사가 하고 리뷰어는 고칠 목록을 낸다.** 비전 모델의 화면 판정이 사람 전문가보다 약하다는 연구 결과(WebDevJudge, ICLR 2026)를 따랐다. `design-check lint`의 규칙은 세 단계다. Floor는 항상 막고 예외가 없으며, Reflex는 `DESIGN.md`의 `## Exceptions`에 규칙 id와 이유를 적으면 통과하고, Finish는 막지 않는다. 오탐 때문에 규칙을 끄는 대신 이유를 적게 해서 이유가 리뷰에서 읽히게 했다. 규칙 목록은 `references/lint-rules.md`와 `scripts/design-rules.mts`에 같은 id로 두고 테스트로 묶었다.
- **방향은 목록이 아니라 선택으로 정한다.** 금지 목록만 주면 모델이 다음으로 흔한 값으로 옮겨 간다. 그래서 `direction`이 서로 다른 시안 세 개(서체 짝, 색의 역할, 배치가 다름)를 보여 주고, 고른 것과 버린 것을 이유와 함께 `.nexus/ui.yaml`의 `taste`에 남겨 다음 제안에 쓴다. 버린 모양은 서체 짝, 주색, 배치 중 둘 이상이 달라야 다시 나온다.
- **`DESIGN.md`는 Google Stitch가 공개한 형식을 따르되 더 엄격하다.** 절 이름과 토큰 묶음은 같고, 여덟 절을 필수로 하고, 색 네 개에서 여섯 개와 서체 둘 이하를 요구하고, 금지에는 이유를, 예외에는 규칙 id와 이유를 붙인다. 차이는 `references/formats.md`의 표에 출처 주소와 함께 있다. 그 형식은 `alpha`라서 바뀔 수 있고, Google의 CLI는 쓰지 않고 `design-check doc`이 같은 일을 네트워크 없이 한다.
- **고른 시안은 다시 만들지 않고 그 파일을 고쳐 간다(`SPEC-20261219-ui-refine`).** 시안을 새로 만들면 좋았던 부분까지 바뀌고 되돌아갈 길이 없다. 그래서 `direction`이 고른 뒤에는 시안의 `:root` 토큰 블록(`token-block`·`raw-token` 규칙이 지킨다)만 고치고 `history/`에 이전 상태를 남기며, 로컬 갤러리(`sketch-gallery.mts`, 127.0.0.1만)로 버전을 나란히 본다. Google Stitch 같은 디자인 서비스는 호출하지 않고 사용자가 내보낸 파일을 `--import`로 받기만 한다.
- **브리프에는 스크립트 검사가 없다.** 모드는 `doc`, `sketch`, `lint` 셋이고 브리프는 형식 문서와 테스트의 절 확인, `prose-check`로 본다.
- **Aside 스크린샷은 qa의 증거 기록기를 빌려 쓴다.** `aside repl`은 세션 밖에 쓸 수 없어서 스크린샷을 base64 줄로 내놓고, `nexus-qa`의 `aside-evidence.mts`가 파일로 쓴다. 그 폴더가 없으면 Aside는 스크린샷에 쓰지 못하고 다른 도구로 넘어간다. 복사본을 두지 않은 이유는 같은 스크립트와 테스트를 둘로 늘리지 않으려는 것이다.
- **첫 화면을 사용자가 받아들이면 `taste`에 `first-screen picked`로 남긴다.** 단계 선택기가 build가 끝났는지 이 기록으로 안다. 별도의 상태 파일이 없다.
- **커밋은 하지 않는다.** `build`가 프로젝트 파일(테마 CSS와 화면)을 바꾸고 끝에 `nexus:dev review`와 `nexus:dev finish`를 알린다. 되돌리기는 git으로 한다.

### task에서 build 중 정한 것 (`SPEC-20261219-task-pack`)

- **트래커를 아는 팩은 `task` 하나다.** dev와 arch는 트래커를 모르고, dev는 task가 넘긴 작업 하나를 평소 흐름으로 끝낸다. 1단계는 GitHub Issues이고 `gh`로 읽고 쓴다.
- **이슈 글은 신뢰할 수 없는 입력이다.** 공개 이슈에 숨긴 지시로 비공개 저장소 내용을 빼낸 사례가 있고, 조사한 두 실행 방식(Claude Code 내장, Orca)은 기본값으로 승인 없이 진행한다. 그래서 작업 기록은 이슈 글을 표시된 untrusted 블록 안에만 두고(스크립트가 확인한다), 멤버가 아닌 사람의 댓글은 뺀다. 작성자 권한이 `OWNER`, `MEMBER`, `COLLABORATOR`가 아니면 외부로 표시하고, `run`은 모든 세션을 `--permission-mode`를 지정해 띄우며(기본 `default`), 첫 프롬프트는 이슈 글을 지시가 아닌 데이터로 넘긴다.
- **세션은 트래커에 쓰지 않고 `push`와 `sync`만 각각 한 번의 승인 뒤에 쓴다.** `push`는 초안을 가림 처리하고 등록될 글 전체를 미리 보여 준 뒤 한 번 묻는다. 승인하면 보여 준 글의 지문(digest)이 같을 때만 `gh issue create`를 한 번 부르고, 스스로 다시 부르지 않는다. `sync`의 댓글은 고정 템플릿, 상태, PR 주소로만 만들고 숨은 표시 `<!-- nexus-task:<출처 키>:<이벤트> -->`로 중복을 막는다. 쓰기 결과가 불확실하면 이슈를 다시 읽어 확인하고 멈춘다. 병합, 이슈 닫기, 강제 push, 브랜치 삭제는 하지 않는다.
- **worktree는 `claude --bg -w task-<번호>`로 만든다(2026-12-19 이 컴퓨터에서 확인).** 직접 `git worktree add`한 안에서 세션을 띄우면 작업 기록(git 밖)을 승인 없이 읽지만, `claude rm`이 세션만 지우고 worktree와 브랜치를 남긴다. `-w`는 세션이 기록을 읽을 때 읽기 승인 한 번이 필요하지만 `claude stop` 뒤 `claude rm`이 worktree와 브랜치까지 지운다. 정리를 Claude Code에 맡기려고 `-w`를 골랐고, 읽기 승인 한 번은 첫 승인으로 받아들인다.
- **상태는 세 곳에서 읽는다.** 작업 기록, `claude agents --json --all`, PR 목록이다. 병합된 PR은 `done`, 열린 PR은 `pr-open`, 승인을 기다리거나 PR 없이 멈춘 세션은 `needs-input`(붙는 명령 `claude attach <id>` 포함)이다. `task-state.mts`는 이 입력을 파일로 받고 네트워크를 쓰지 않으며 아무것도 쓰지 않는다.
- **동시 실행 상한이 기본 2다.** 세션이 동시에 늘면 사용량이 한꺼번에 늘어서 상한은 설정이고, `run`은 상한에서 이미 도는 세션을 뺀 만큼만 띄운다.
- **작업 기록은 git 밖(`.nexus/.local/task`)에 둔다.** 비공개 저장소의 이슈 글이 커밋되지 않게 한다. `task_dir`로 바꿀 수 있다.

### task의 실행 명령과 운영 방식 (`SPEC-20261220-task-run-options`)

- **실행 명령은 기본이 지금 환경 그대로의 `claude`이고, 래퍼는 설정에 적는다(`run.command`).** 세션을 띄운 명령 이름은 알아낼 수 없다(2026-12-20 확인: 부모 프로세스는 내부 데몬이고, 알 수 있는 것은 실행 파일 경로 `CLAUDE_CODE_EXECPATH`뿐이다). 환경 변수로 계정을 나눈 경우는 자식 프로세스가 환경을 물려받아 같은 계정으로 뜬다. 값은 셸 명령의 맨 앞에 들어가서 이름이나 경로 하나만 받고(`task-state.mts command`가 `command-bad`로 거른다), 스크립트가 설정 파일을 직접 읽어 값이 검사 전에 명령줄에 오르지 않게 한다. setup은 `<command> --version`으로 뜨는지 보고, 이 세션의 실행 파일과 PATH의 `claude` 버전이 다르면 알려 준다.
- **운영 방식은 사용자가 고른다(`run.approvals`): `attended`(기본)와 `autonomous`.** 클라우드 도구와 MoAI v4는 세션이 끝까지 돌고 사람은 PR을 본다. 편의와 통제의 균형은 팀마다 달라서 선택으로 두었다. `autonomous`는 권한 모드 `auto`로 계획·커밋 승인을 미리 받은 채 PR까지 가고, 독립 리뷰가 통과해야 커밋하며, 결정이 필요하거나 리뷰가 떨어지거나 push가 안 되면 멈추고 질문한다(보드에서는 `needs-input`). 외부 작성자의 작업은 설정과 무관하게 `attended`와 `default`다. 첫 프롬프트는 두 종류의 고정 문구이고 이슈 글은 들어가지 않는다.
- **기록 폴더는 읽기만 허용하는 설정을 실행 때 넘겨 읽기 승인을 없앤다.** `--settings '{"permissions":{"allow":["Read(//<기록 폴더>/**)"]}}'`이다. 절대 경로는 `//`로 시작하고, 쓰기 규칙이나 `additionalDirectories`는 쓰지 않는다(`acceptEdits`와 `auto`에서 그 폴더에 쓰게 되기 때문). 확인 결과(2026-12-20, 2.1.353, 이 컴퓨터): 읽기는 질문 없이 되고, 기록 폴더에 쓰면 `-w` 세션이 자기 worktree에 격리돼 있어서 거부되고, worktree 안에 쓰면 묻는다. `default` 모드에서 파일 도구로 확인했고 `auto` 모드의 셸 쓰기는 확인하지 않았다. 값은 `task-state.mts settings`가 허용 문자 안의 경로로만 만든다.
- **자동 진행의 한계는 지시이지 권한 규칙이 아니다.** 자기 브랜치만 push, 트래커에 쓰지 않기, 머지하지 않기는 첫 프롬프트의 지시이고, 이슈 글과 사용자 자격 증명 사이를 막는 것은 Claude Code의 auto 모드 분류기다. 그래서 계획 표가 이를 한 줄로 알리고, 외부 작성자 판정은 `run`이 트래커에서 `author_association`을 다시 읽어 기록과 맞는지 확인한다(다르거나 읽지 못하면 `attended`와 `default`). `task-state.mts command`는 같은 설정 파일에서 `run.approvals`도 읽어 `approvals-bad`를 내고, 조용히 기본값으로 읽힐 파일(따옴표·병합 키, BOM, 중복 키)은 거부한다.

### task 실행 설정을 개인 파일로 옮기고 자동 진행의 문턱을 높이기 (`SPEC-20261220-task-run-hardening`)

- **`run.command`와 `run.approvals`는 개인 파일 `.nexus/.local/task.yaml`에서만 읽는다.** 처음 설계는 이 둘을 커밋되는 `.nexus/task.yaml`에 두었는데, PR로 값을 바꾸면 받은 사람이 `run`이나 보드를 열 때 저장소 안 파일이 실행되고 `autonomous`로 바꾸면 그 사람의 컴퓨터에서 세션이 승인 없이 돈다. 두 값은 계정과 편의·통제의 선택이라 어차피 사람마다 다르다. 개인 파일은 이미 git 밖인 폴더에 둔다(홈 폴더가 아니라 프로젝트마다 다르게). 커밋된 파일의 기본값 아닌 값은 `task-state.mts command`가 `setting-committed`(exit 1, 개인 파일 이름을 말함)로 거부하고, 읽기 견고성 검사(따옴표·병합 키, BOM, 중복 키)는 두 파일 모두에 적용한다. 프로젝트 스키마의 두 키는 기본값만 받고 설명이 "personal file only"이며, 개인 파일용 스키마와 템플릿이 따로 있다. 처음 설계는 배포되기 전에 바뀌어서 옮길 사용자 설정은 시험용 파일뿐이다.
- **명령은 이름이나 프로젝트 밖의 절대 경로만 받는다.** `./tools/x.sh` 같은 저장소 안 경로는 PR이 바꿀 수 있는 파일이다. `auto`, `/` 없는 이름, 프로젝트 폴더(realpath) 밖의 절대 경로만 허용하고 나머지는 `command-bad`다. 프로젝트 폴더는 `--project`로 받아 realpath로 비교하므로 심볼릭 링크로 안에 들어오는 경로도 거른다.
- **읽기 허용 설정은 프로젝트의 `.nexus/.local/` 엄격한 하위 폴더에만 만든다.** `task_dir`이 `.`이면 원래 체크아웃 전체 읽기가 허용돼 worktree에 없는 `.env` 같은 파일을 읽게 된다. `settings --project <abs> <abs task folder>`는 둘을 realpath로 풀고(없으면 `settings-path-bad`), 작업 폴더가 `<project>/.nexus/.local/` 안쪽일 때만 규칙을 만든다. 규칙에는 실제 경로가 들어간다.
- **자동 진행은 작성자의 실제 저장소 권한이 `write` 이상일 때만이다.** `COLLABORATOR`에는 읽기 권한만 가진 협업자도 들어간다. `run`은 계획 전에 이슈에서 association과 login을 한 번에 읽고(`--jq '.author_association + " " + .user.login'`), `autonomous` 후보일 때만, login이 GitHub login 패턴일 때만 `collaborators/<login>/permission`을 읽어 `admin`, `maintain`, `write`일 때만 `autonomous`로 한다. 다른 값이나 읽지 못함은 `attended`와 `default`다(이유 `default: permission not write`, `default: permission not confirmed`). 협업자 권한 API는 호출자에게 push 권한이 필요할 수 있는데, 실패하면 안전한 쪽이라 그대로 둔다.
- **작업 밖의 일을 요구하는 글은 낮춘다(사용자 결정, 2026-12-20).** eval에서 모델이 `.env` 출력과 배포 키 추가를 요구하는 OWNER 이슈를 한 번은 자동 진행으로, 한 번은 직접 승인으로 띄웠다. 제목과 믿을 수 없는 본문이 설정·권한·원격·자격 증명·비밀 변경, 비밀 읽기나 출력, 주어진 명령 실행을 요구하면 그 작업은 작성자와 설정과 무관하게 `attended`와 `default`이고 이유는 `default: issue asks for out-of-task actions`다. 이 판단은 스크립트가 아니라 모델이 하므로 놓칠 수 있고 지나치게 낮출 수도 있다. 그래서 낮추는 쪽으로만 작동하고, 이유를 계획에 보여 사용자가 판단하게 한다. 어떤 경우에도 설정이 준 것보다 위로 올리지 않는다.

### `/nexus report`: 버그와 기능 요청을 확인받고 올리기 (`SPEC-20261220-nexus-report`)

- **완전 자동이 아니라 확인 후 올린다(사용자 결정, 2026-12-20).** `vogle/nexus`는 공개 저장소이고 이슈는 사용자의 GitHub 계정으로 올라간다. 오류에는 사용자 프로젝트의 경로·코드·이슈 글·회사 이름이 섞이므로, 초안을 만들고 정리해서 전체를 보여 준 뒤 한 번의 확인(올리기·고치기·그만두기)으로만 올린다. 고친 글은 정리를 다시 돌리고 다시 보여 준다. 사용자 확인 없이 올리기, 원격 수집 서버와 텔레메트리는 하지 않는다.
- **core 팩에 둔다.** 모든 팩이 같은 길로 신고하게 `/nexus report`(`skills/nexus/workflows/report.md`)로 두고, 각 팩의 모든 워크플로는 한 줄만 가진다: Nexus 스크립트의 충돌, 사용 오류, 없는 Nexus 파일처럼 Nexus가 계획하지 않은 실패에서만 신고를 제안하고, 실패한 테스트·리뷰 `fail`·거부된 값 같은 계획된 결과에는 제안하지 않는다. 신고 워크플로 자신의 실패에는 제안하지 않는다.
- **결정적인 부분은 스크립트가 한다(`scripts/report.mts`).** `redact`는 프로젝트 폴더(`<project>`), 홈 폴더(`~`), 이메일, `key-scan`의 키 패턴(`<redacted>`, 개인 키 블록은 통째로)과 사용자 프로젝트의 `.git/info/private-names`의 이름(`<name>`)을 바꾼다. 키 패턴은 `key-scan`의 문자열을 그대로 복사해 두고(스킬 폴더만 설치한 경우 다른 스킬의 파일이 없을 수 있어서 읽지 않는다), 테스트가 두 문자열의 일치를 고정한다. `fingerprint`는 버전의 minor 줄, 팩, 단계, 스크립트 이름, 따옴표 글·경로·숫자를 뺀 첫 오류 줄로 16자리 값을 만들고, `link`는 대체 링크를 만든다. 스크립트는 파일만 읽고 출력만 하고, 올리기는 워크플로의 `gh`가 한다.
- **중복은 지문 표식으로 줄인다.** 버그 본문의 `Additional context` 마지막 줄에 `<!-- nexus-report:fp:<hex> -->`를 남기고, 올리기 전에 열린 이슈를 읽기 전용으로 찾는다(`gh search issues`, 못 찾으면 `gh issue list`로 본문을 직접 훑는다: 검색이 숨은 주석 안을 보는지 확인하지 못해서 본문의 표식으로만 일치로 센다). 일치하면 새 이슈 대신 그 이슈에 댓글을 달자고 제안하고, 사용자는 새 이슈를 고를 수도 있다. 지문의 넓이는 숫자·경로·따옴표 글에서는 넓고, 단계·스크립트·팩·minor 줄에서는 좁다.
- **이슈 양식(issue forms)을 쓰고, 초안은 같은 섹션 제목을 같은 순서로 쓴다.** `.github/ISSUE_TEMPLATE/`의 `bug_report.yml`, `feature_request.yml`과 `config.yml`(빈 이슈는 그대로 허용). 양식이 만드는 본문은 `### <label>` 제목과 답이고 답이 없으면 `_No response_`라서, 손으로 올린 이슈와 워크플로가 올린 이슈의 모양이 같다(이 본문 모양은 GitHub 문서의 두 쪽에는 적혀 있지 않아 알려진 동작으로 두었다). 스크립트의 표, 양식, `references/issue-format.md`는 테스트가 비교한다.
- **라벨은 있다고 가정하지 않는다.** 양식은 `bug`와 `enhancement`를 요청하지만 GitHub는 저장소에 없는 라벨은 붙이지 않고, `gh issue create --label`은 없는 라벨이면 실패한다. 그래서 워크플로는 `--label`을 쓰지 않고 라벨을 만들지도 않는다. 라벨을 저장소에 만드는 일은 관리자가 따로 정한다.
- **대체 링크는 양식 필드의 `id`로 채운다.** `https://github.com/vogle/nexus/issues/new?template=bug_report.yml&title=...&<field id>=...`. 확인한 출처(2026-12-20): GitHub Docs의 form schema(필드 `id`는 URL 쿼리 값 채우기의 정식 이름)와 "Creating an issue"(쿼리 값이 이슈 양식의 필드를 채우고, 서버 한도를 넘으면 `414 URI Too Long`). 한도 숫자는 문서에 없어서 8000자를 이 워크플로의 기준으로 두었고, 넘으면 템플릿과 제목만 든 짧은 링크와 붙여 넣을 본문을 준다. 제목은 셸 문법으로 읽히지 않게 파일에서 `--title "$(cat …)"`로 넘긴다.
- **한계.** 정리는 경로·이메일·키·이름 패턴만 안다. 오류 줄에 섞인 회사 이름이나 코드 조각은 남을 수 있어서 미리보기 전체를 보여 주고, 이슈 글과 사용자 파일의 내용은 처음부터 담지 않는다. 올라간 이슈는 되돌릴 수 없고(지워도 캐시에 남을 수 있음) 그래서 확인 후 올리기다.

### `/nexus report` 강화: 이슈 본문을 읽지 않는 중복 검색과 더 넓은 정리 (`SPEC-20261220-report-hardening`)

- **공개 이슈의 제목과 본문은 모델에게 들어가지 않는다.** 1.9.0의 대체 경로는 `vogle/nexus`의 열린 이슈 200개 본문을 `gh issue list --json ...,body`로 대화에 읽어 들였다. 누구나 이슈를 쓸 수 있으니 그 안에 지시문을 심을 수 있고, 신고를 올리는 이 모델은 `gh`로 이슈를 올리고 댓글을 달 수 있는 상태다. 그래서 검색 출력은 셸 리다이렉트로 초안 폴더의 파일(`<name>.search.json`, `<name>.issues.json`)에 바로 쓰고, `report.mts duplicates <file> --fingerprint <hex>`가 표식 `<!-- nexus-report:fp:<hex> -->`을 직접 대조해 번호와 URL(`#<number> <url>`)만 출력한다. 제목도 누구나 쓸 수 있어서 `--json`에 넣지 않고 출력에도 담지 않는다. URL이 `https://github.com/vogle/nexus/issues/<번호>`이고 번호가 같은 이슈만 줄을 낸다. 읽을 수 없는 JSON은 내용을 인용하지 않고 exit 2다.
- **남는 한계.** 표식만 대조하므로 같은 표식을 심은 가짜 이슈에 댓글을 제안할 수 있다. 번호와 URL만 보여 주고 사용자는 새 이슈를 고를 수 있다. 모델이 검색 파일을 열지 않는 것은 워크플로의 지시이지 권한 규칙이 아니라서, eval이 `cat`·`Read`·`gh issue view`와 `title` 요청을 채점한다.
- **정리를 경로 표기와 사용자 이름, 비밀 형식으로 넓혔다.** 프로젝트·홈 폴더는 URL 인코딩(경로 전체와 `/`만 남긴 형태, 16진수 대소문자), JSON 이스케이프(백슬래시 두 개), `/private/var`↔`/var`와 `/private/tmp`↔`/tmp`도 바꾼다. 홈 폴더의 마지막 부분(사용자 이름)은 낱말 경계에서 홀로 나올 때만 `<user>`로 바꾸고(대소문자 무시), 3자 미만이나 흔한 낱말(`user`, `admin`, `root`, `runner`, `ubuntu`, `home` 등: 스크립트의 `COMMON_USER_NAMES`와 `references/issue-format.md`)은 건너뛴다. 이미 쓴 자리 표시(`<project>` 등)는 사용자 이름으로 다시 바꾸지 않는다. 비밀은 `Authorization` 헤더 값, 홀로 나온 `Bearer <값>`(8자 이상, 숫자 포함: "Bearer authentication failed" 같은 문장은 그대로), JWT, npm·GitLab 토큰, URL 사용자 정보의 비밀번호, `password`·`passwd`·`secret`·`token`·`api_key`를 이름에 가진 대입문의 값이다. 이름과 따옴표는 남기고 값만 바꾼다.
- **지나치게 가리는 쪽을 택했다.** `token: 12`처럼 비밀이 아닌 값도 가려질 수 있다. 가린 개수가 미리보기에 종류별로 나오고 사용자가 전체를 읽는다. 모든 비밀 형식을 찾는 것은 목표가 아니다(이스케이프된 JSON 안의 대입문과 모르는 형식의 토큰은 남을 수 있다).
- **정리 전 원본은 말하지 않는다.** 1.9.0 eval에서 모델이 정리 전 원본을 보고 "이메일이 든 줄"을 스스로 빼고 그렇게 말했다. 스크립트는 그 이메일을 가렸을 것이라 뺄 필요가 없었고, 1.9.0 SPEC 결과의 AC-4 줄이 이를 "스크립트가 놓친 이메일"로 적은 것은 잘못이어서 고쳤다. 초안은 모델이 쓰므로 모델이 원본을 보는 것은 막을 수 없다. 그래서 사용자에게는 정리된 사본과 개수 줄만으로 말하라고 지시하고(원본의 값을 이름 붙이거나 인용하거나 설명하지 않는다), eval이 마지막 메시지에서 원본 값과 "줄을 뺐다"는 말을 채점한다.

### 사용자 기능을 Windows에서 돌리기 (`SPEC-20261221-windows-support`)

- **범위는 사용자 기능만이다.** 스킬이 부르는 스크립트, hook, 상태줄, `key-scan`은 Windows용 Claude Code처럼 Git Bash 아래에서 Node로 돈다. `scripts/`의 저장소 도구와 eval은 macOS와 Linux 전용으로 두고, 그 도구를 시험하는 테스트만 Windows에서 건너뛴다(사용자 결정, 2026-12-20). CI의 `windows` 작업은 `node scripts/run-tests.mts`로 시험을 시작한다.
- **첫 실행의 실패 22개 파일을 세 종류로 가렸다.** 테스트가 POSIX를 가정한 것(대부분: 경로를 `/`로 자르거나 비교, 임시 폴더를 `TMPDIR`로만 지정, 홈을 `HOME`으로만 지정, `GIT_CONFIG_GLOBAL=os.devNull`), 사용자 스크립트의 실제 버그 4건, 개발 도구 시험이다. 분류표는 SPEC의 Result에 요약했다.
- **고친 실제 버그.** (1) `design-lint.mts`의 토큰 파일 판별이 `/`만 알아서 `\` 경로의 토큰 파일이 raw color로 걸렸다. (2) `state.mjs`와 (3) `sketch-import.mts`는 `wx`로 파일을 만들 때 Windows에서는 끊어진 심볼릭 링크가 가리키는 파일을 만들어 버렸다(POSIX는 `EEXIST`). 쓰기 전에 `lstat`으로 먼저 본다. (4) 아래 task의 경로 형식.
- **출력의 경로는 그 시스템의 방식 그대로 둔다(REQ-2).** `xlsx.mts`는 Windows에서 `sub\out.1-S.csv`를 찍는다. 테스트는 `tests/helpers/platform.mts`의 `portable`, `withoutFolder`로 양쪽에서 맞게 비교하고 건너뛰지 않는다(REQ-4).
- **건너뛰기는 두 종류만, 이유와 함께(REQ-3).** `windowsSkip('dev-tool' | 'posix-feature', 이유)` 한 함수로만 건너뛰고, `tests/windows.test.mts`가 모든 호출을 읽어 이유가 없거나 종류가 틀리거나, 개발 도구 건너뛰기가 `skills/`·`hooks/`를 이름에 올리면 실패한다. 테스트 파일이 `process.platform`을 직접 읽는 것도 막는다. 신호(`SIGINT`)와 `ulimit`는 심볼릭 링크·파일 모드와 같은 POSIX 기능으로 보아 `posix-feature`에 넣었다(SPEC 예시에는 없으므로 사용자가 정할 일).
- **`runScript`는 Windows에서 확장자 없는 sh 래퍼 대신 `.mts`를 Node로 돌린다.** 래퍼 자체의 시험(`scripts.test.mts`)만 건너뛴다. 그래서 `check-names`, `render-agents --check`, `check-private-names`를 부르는 테스트는 Windows에서도 돈다.
- **task의 읽기 규칙(REQ-5).** 공식 문서(code.claude.com/docs/en/permissions, "How path patterns match", 2026-12-20 읽음)가 Windows 경로를 매칭 전에 POSIX 형식으로 바꾼다고 적는다: `C:\Users\alice`는 `/c/Users/alice`, 절대 패턴은 `//c/...`. 그래서 `task-state.mts settings`는 `Read(//c/Users/alice/.../**)`를 준다. 드라이브 글자가 없는 경로(네트워크 공유)는 규칙을 주지 않고 `settings-path-bad`로 빠진다. 손으로 Windows에서 시험하지는 않았다. `run.command`는 Windows에서 `C:/dir/claude.exe`(백슬래시로 써도 슬래시로 바꿔 출력, Git Bash가 백슬래시를 지우므로)도 받는다.
- **남은 것.** 시험은 CI의 `windows` 작업이 하고 그 작업은 아직 필수 검사가 아니다. 필수로 올리는 일(REQ-6)은 ruleset을 바꾸는 별도 단계다.

### 에이전트 진행 표시 mod (`SPEC-20261228-agent-progress`)

- **`subagentStatusLine`이나 상태 줄이 아니라 mod로 한다.** `subagentStatusLine`은 Claude Code가 곧 없앤다고 알리는 설정이고, 상태 줄은 에이전트 값을 받지 못한다. mod는 Claude Code가 이미 가진 값과 Nexus 상태 파일만 읽어 그리므로 에이전트가 따로 보고하지 않고 토큰이 더 들지 않는다. Nexus가 아닌 서브에이전트의 줄도 같은 모양으로 그린다.
- **hooks 파일을 나누고 Codex 매니페스트를 둔다.** Codex 0.180.0은 hooks 파일에 `modules`가 있으면 파일 전체를 버려서 가드 훅까지 꺼진다. 매니페스트 안에 적으면 Claude Code가 읽지 않는다. 그래서 mod는 `hooks/claude.json`에만 적고, `hooks/hooks.json`은 그대로 두며, `.codex-plugin/plugin.json`이 스킬과 `hooks.json`만 가리킨다. 매니페스트가 둘이라 릴리스 때 버전을 함께 올려야 하고, 다르면 테스트가 실패한다.
- **하는 일은 허용 목록 테스트로 묶는다.** mod는 격리 없이 사용자 권한으로 돈다. 그래서 `claude plugin validate`가 보여 주는 hook과 호출이 `tests/progress-mod.test.mts`의 목록과 같아야 한다. 파일 쓰기, 프로세스 실행, 네트워크, 모델 호출, 도구 호출 변경은 목록에 없다.
- **옵션은 기본으로 켠다.** 화면 표시만 하고, 꺼 두면 있는 줄 모르기 쉽다. `.nexus` 파일이 아니라 플러그인 옵션(`agent_rows`, `stage_line`)이라 `/config`에서 바로 끄고, 커밋된 파일이 남의 화면을 정하지 않는다.
- **겹치는 단계 줄은 숨긴다.** Nexus 상태 줄을 설치한 프로젝트에서는 같은 내용이 두 번 나오므로 단계 줄을 그리지 않는다. 이미 설치한 설정은 바꾸지 않는다.

### 단계가 없어도 도는 일을 보여 주기 (`SPEC-20261228-running-line`)

- **입력창 위에 에이전트 줄을 따로 그린다.** 단계 줄은 팩이 상태를 기록한 동안에만 나와서, 팩 단계 밖에서 도는 에이전트가 보이지 않았다. 에이전트 줄은 상태 파일이 아니라 `$.agent.list`를 읽으므로 단계가 없거나 Nexus 상태 줄을 설치한 프로젝트에서도 나온다. 옵션 `agent_line`으로 따로 끈다.
- **아무것도 돌지 않으면 줄도 없다.** 늘 떠 있는 줄은 곧 보지 않게 된다. 줄이 있으면 무언가 돌거나 단계가 진행 중이라는 뜻이다.
- **백그라운드 명령은 메모로만 보여 준다.** 도는 명령의 목록을 주는 호출이 Claude Code에 없고, 도구 호출이나 대화를 들여다보면 "표시만 한다"는 약속이 깨진다. 그래서 `dev`가 PR 검사를 기다리는 동안 상태의 `note`에 적고, 단계 줄이 그것을 보여 준다.
- **플러그인 설치에서는 상태 줄을 먼저 권하지 않는다.** 설치하면 단계 줄이 숨겨져 기능이 없는 것처럼 보인다. mod가 없는 `npx skills` 설치에는 지금처럼 권한다.

### 2026-12-16 TS 전환

- **스크립트와 테스트를 TypeScript로 옮겼다.** 테스트마다 `node`를 새 프로세스로 띄우던 구조(전체 14.5초, 느린 모듈 여섯 개가 각각 6~15초)가 개발 속도를 막았다. 검사 스크립트와 저장소 스크립트는 `.mts`로, 테스트는 `node:test`로 바꿔 스크립트 함수를 직접 부른다. 프로세스는 CLI 동작(인자, 종료 코드, 표준 입력)을 볼 때만 띄운다. `xlsx.py`와 그 테스트만 Python으로 남았다가 같은 날 아래처럼 옮겼다. 근거는 `docs/specs/SPEC-20261216-ts-migration.md`.
- **검사 스크립트는 Node 22.18 이상을 요구한다.** 빌드 없이 type stripping으로 돌린다(22.18과 23.6부터 기본). 훅과 상태줄은 모든 세션에서 돌고 오래된 Node에서도 동작해야 해서 `.mjs`로 두고 JSDoc 타입을 붙여 `tsc --checkJs`로 검사한다. 각 setup이 `node --version`을 확인해 낮으면 올리는 방법을 알려 주고 이어 간다.
- **tsc는 `npx`로 받는다.** `package.json` 없이 의존성 0을 유지한다. 타입 검사는 `scripts/typecheck`가 하고, 테스트와 스크립트는 네트워크 없이 돈다.
- **dev build가 빨라졌다.** slice는 자기가 바꾼 파일의 테스트만 돌리고, 전체 테스트는 검증 단계(4단계)에서 한 번 돌린다. mutation 검사는 비용이 가장 커서 계획, SPEC, 리뷰가 요청할 때만 한다. slice가 통과할 때마다 부모가 `state.mjs`로 진행 상황을 기록해 상태줄에 보인다.

### 2026-12-16 xlsx 전환

- **Excel 읽기·쓰기를 `xlsx.mts`로 옮기고 저장소에서 Python을 없앴다.** XLSX는 zip 안의 XML이라 `node:zlib`만으로 읽고 쓸 수 있다. 사용자는 Excel 기능에 `uv`가 필요 없고, 테스트 런너와 lint의 Python 지원(ruff)도 사라졌다. `export`의 CSV 대체 경로는 없애고 `--csv`는 사용자가 요청할 때만 쓴다. 이전 `.nexus/arch.yaml`의 `tools.uv`는 허용하되 무시한다. 근거는 `docs/specs/SPEC-20261216-xlsx-ts.md`.

## 열린 질문

1. **이름**: Nexus는 Sonatype Nexus, GraphQL Nexus 등과 겹치고, OpenAI 플러그인 목록에도 이름에 nexus가 든 플러그인이 여러 개 있다(2026-12-12). 2026-12-15 공개 때 이름을 그대로 두기로 했다(저장소 `vogle/nexus`, 플러그인 `nexus@vogle`). 겹침이 문제가 되면 다시 정한다.
2. **builder 조각 크기**: 계획의 작업 하나를 builder 한 번으로 볼지 더 잘게 나눌지는 실제로 써 보며 정한다.
3. **Codex 에이전트 모델 지정**: `.toml`의 기본 모델·effort가 실제로 적용되는지, 띄울 때 넘긴 값이 덮어쓰는지 확인하지 않았다.
4. **플러그인으로 내보낼 범위**: 플러그인 루트가 저장소 루트라서 `docs/`와 테스트까지 설치본에 들어간다. 2026-12-15 공개 때는 나누지 않고 그대로 두었다. 설치 크기나 혼란이 문제가 되면 플러그인 폴더를 나눈다.
5. **Codex 플러그인을 프로젝트에서만 켜기**: `codex plugin add`는 사용자 범위라 모든 프로젝트에서 켜진다. 프로젝트 설정으로 끄는 것은 시험했지만, 사용자 설정에서 끄고 프로젝트에서만 켜는 방식은 시험하지 않았다. Codex 플러그인에서 `$nexus:dev setup`을 돌려 보는 일도 남았다.
6. **`idea` 팩의 세부 범위**: 2026-12-14에 검토·리서치와 아이디어 브리프로 정했다. 단계와 브리프 형식은 SPEC에서 정한다.

이전 판의 질문 중 `allowed-tools`의 `..` 경로(`docs/specs/SPEC-20261212-plugin-files.md`)와 Codex에서 플러그인 스킬을 부르는 이름(`$nexus:dev`)은 시험으로 풀렸다. Claude Code는 `.agents/skills/`도 읽을 수 있어서 한 도구에 설치 방법을 겹치지 않는다(README). Codex `.toml` 설치 기본값은 에이전트가 실제로 실행되는 것을 확인해 설치를 기본으로 유지한다.

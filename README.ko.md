# Nexus

[English](README.md) · 한국어 · [日本語](README.ja.md)

Claude Code에서 쓰는 허브 스킬과 워크플로 팩이며, Codex 지원은 실험적입니다. 팩마다 한 종류의 작업을 명시적인 승인을 거치는 짧은 단계들로 나누고, 범위가 좁은 일은 전담 에이전트에게 맡깁니다.

Nexus는 Claude Code에서 만들고 확인합니다. Codex 지원은 실험적입니다. 스킬은 Codex에서 로드되지만 여러 부분이 동작하지 않고, 1.0.0 이후에 추가한 기능은 Codex에서 시험하지 않았습니다. 자세한 내용은 [Codex 지원 (실험적)](#codex-지원-실험적)에 있습니다.

## 팩

| 팩 | 명령 | 하는 일 |
| --- | --- | --- |
| `core` | `/nexus` | 모든 팩이 함께 쓰는 설정(목적, 언어, 보호 경로), 설치된 팩, 다음에 실행할 것 |
| `dev` | `/nexus:dev` | 코드 변경: setup, plan, spec, build, review, finish |
| `arch` | `/nexus:arch` | RFP를 요구사항 대장, 설계서, 추적표로 만들고 DOCX·Excel로 내보냄 |
| `qa` | `/nexus:qa` | 만들어진 웹 앱의 브라우저 시험: SPEC이나 추적표로 계획을 세우고, 실제 브라우저에서 실행해 스크린샷을 증거로 남기고, 보고서를 리뷰함 |
| `idea` | `/nexus:idea` | 만들기 전의 아이디어 검토와 리서치: 사용자가 확인한 전제, 레드팀, 열린 질문마다 출처를 단 근거를 거쳐 `arch`가 입력으로 받을 수 있는 아이디어 브리프로 끝남 |
| `ui` | `/nexus:ui` | AI가 만든 티가 나지 않는 화면 디자인: 서로 다른 HTML 시안 세 개, 고른 시안을 버전 이력과 함께 조금씩 다듬기, 사용자가 승인하는 `DESIGN.md`, 그 토큰으로 만든 첫 화면, 스크린샷과 결정론 린트와 독립 리뷰어가 하는 리뷰 |
| `task` | `/nexus:task` | GitHub 이슈를 병렬 worktree 세션으로 돌림: 이슈를 작업 기록으로 가져오거나 `push`로 내 말을 새 이슈로 등록하고(글 전체를 먼저 보여 줌), 고른 작업마다 자기 git worktree에서 백그라운드 Claude Code 세션 하나를 띄우고(각 세션이 평소의 `dev` 흐름을 따르고, 승인은 직접 하거나 `autonomous`를 고르면 미리 줌), 내가 해야 할 일을 모은 현황판을 보여 주고, 돌아가는 세션이 무엇을 하는지 한눈에 보여 주고(`watch`: 터미널의 읽기 전용 요약 줄이 기본이고, tmux와 Rex에서는 세션마다 창 하나), 상태와 PR 링크를 이슈에 돌려줌 |
| `image` | `/nexus:image` | 외부 엔진으로 이미지를 만들어 프로젝트로 가져옴: Codex 내장 이미지 도구(기본, 키 필요 없음), OpenAI Images API, Gemini API, Antigravity CLI(`agy`, git 밖의 개인 파일에서 약관 위험을 확인해야만 실행)를 쓰고, 이미지를 `assets/generated`에 파일을 덮어쓰지 않고(`-v2`, `-v3`) 저장하며, 프롬프트·엔진·모델·시간을 담은 JSON을 옆에 남기고, 결과를 직접 확인하고, 유료 API 엔진은 장 수와 엔진을 보여 주고 동의를 받은 뒤에 실행함 |

Codex에서는 `/nexus`, `/nexus:dev`, `/nexus:arch`, `/nexus:qa`, `/nexus:idea`, `/nexus:ui`, `/nexus:task`, `/nexus:image` 대신 `$nexus`, `$nexus:dev`, `$nexus:arch`, `$nexus:qa`, `$nexus:idea`, `$nexus:ui`, `$nexus:task`, `$nexus:image`를 입력합니다.

## 설치

도구마다 설치 방법은 하나만 쓰세요. 한 도구에 두 방법으로 설치하면 모든 스킬이 두 번 로드되며, 이때 `/nexus status`가 경고합니다. Claude Code는 `.agents/skills/`도 읽을 수 있으므로, Claude Code 플러그인과 Codex용 스킬 폴더를 함께 쓰지 마세요. 두 도구를 모두 쓴다면 플러그인 두 개를 쓰거나, 둘 다 스킬 폴더로 설치하세요.

| 도구 | 명령 |
| --- | --- |
| Claude Code (플러그인) | `/plugin marketplace add vogle/nexus` 다음에 `/plugin install nexus@vogle`. 셸에서는 `claude plugin install nexus@vogle --scope project` |
| Codex (플러그인) | `codex plugin marketplace add vogle/nexus` 다음에 `codex plugin add nexus@vogle` |
| 어느 쪽이든 (스킬 폴더) | `npx skills add vogle/nexus --skill nexus nexus:dev nexus:arch nexus:qa nexus:idea nexus:ui nexus:task -a claude-code -a codex` |

- 스킬 폴더로 `image` 팩을 추가하려면 `--skill` 뒤에 `nexus:image`를 적으세요. 예: `npx skills add vogle/nexus --skill nexus nexus:image -a claude-code -a codex`. 두 플러그인에는 이미 들어 있습니다.
- Claude Code 플러그인이 켜져 있는 동안에는 모든 응답에 Nexus 출력 스타일(`nexus:Nexus`)이 적용되며, 사용자가 고른 스타일보다 우선합니다. 설치하거나 업데이트한 뒤에는 Claude Code를 다시 시작하세요. 특정 프로젝트에서 자신의 스타일을 쓰려면 그 프로젝트에서 본인에게만 플러그인을 끄세요: `claude plugin disable nexus@vogle --scope local` (`--scope project`로 끄면 저장소를 쓰는 모든 사람에게 꺼집니다).
- Claude Code 플러그인에는 모든 팩의 에이전트(dev 에이전트, `arch-reviewer`, `qa-reviewer`, `idea-researcher`, `idea-reviewer`, `ui-reviewer`)가 들어 있습니다. 스킬 폴더로 설치했다면 각 팩의 setup(`/nexus:dev setup`, `/nexus:arch setup`, `/nexus:qa setup`, `/nexus:idea setup`, `/nexus:ui setup`)이 승인을 받은 뒤 에이전트를 프로젝트에 복사합니다. Codex는 신뢰한 프로젝트에서만 `.codex/agents/`를 읽습니다. Codex 플러그인에서도 setup이 같은 일을 하도록 되어 있지만, 이 경로는 아직 시험해 보지 않았습니다.
- Codex는 플러그인 스킬 이름 앞에 플러그인 이름을 한 번 더 붙여 표시합니다(`nexus:nexus:dev`). 실행할 때는 `$nexus:dev`를 입력하세요.
- `codex plugin add`로 설치하면 모든 프로젝트에 적용됩니다. 신뢰한 프로젝트 하나에서만 끄려면 그 프로젝트의 `.codex/config.toml`에 다음을 추가하세요.

  ```toml
  [plugins."nexus@vogle"]
  enabled = false
  ```

## Codex 지원 (실험적)

확인한 것:

- 2026-12-11에 Codex CLI 0.175에서 `nexus`와 `dev` 스킬이 인식되었습니다. 2026-12-12에는 `$nexus:dev`로 `dev` 스킬이 실행되었습니다.
- 같은 확인에서 `.codex/agents/`의 `dev-researcher` 에이전트 파일이 서브에이전트로 실행되었습니다. Codex는 신뢰한 프로젝트에서만 이 폴더를 읽습니다.
- 2026-12-28에 Codex CLI 0.180.0에 플러그인이 경고 없이 설치되었습니다(스킬 8개와 가드 hook). 거기서 실행해 본 것은 없습니다.

Codex에서 동작하지 않는 것:

- 파일을 고치기 전에 묻지 않습니다. 가드 hook은 `/hooks`에서 신뢰한 뒤 git 명령을 거부하는 일만 하도록 되어 있습니다.
- 에이전트 진행 표시, 상태 줄, 출력 스타일이 없습니다.
- `allowed-tools`는 무시되므로 팩의 스크립트를 미리 허용하지 않습니다.
- 읽기 전용 에이전트가 강제되지 않습니다.
- 플러그인에 에이전트를 담을 수 없어서, 각 팩의 setup이 프로젝트에 복사하도록 되어 있습니다.
- `/nexus:task run`과 `watch`는 Claude Code 세션만 띄우고 읽습니다. Codex 세션은 띄우지 못합니다.

시험하지 않은 것:

- Codex 플러그인에서 setup 실행.
- 에이전트 파일의 모델과 effort가 적용되는지.
- `dev`의 변경 하나를 plan부터 finish까지 진행하는 전체 흐름.
- 다른 팩의 실행, 그리고 `task`의 `push`처럼 1.0.0 이후에 추가한 기능의 실행.

새 기능은 Claude Code용으로만 만들고 시험합니다. Codex 지원은 2027년 1월 말에 다시 검토합니다. 쓰는 사람이 있다는 신호가 없으면 이후의 메이저 버전에서 제거합니다. Codex에서 Nexus를 쓰신다면 이슈를 남겨 주세요.

Claude Code 안에서 Codex CLI를 쓰는 기능(image 팩의 `codex` 엔진, 다른 도구로 하는 리뷰)은 이와 별개이며 그대로 유지합니다.

## 빠른 시작

```
/nexus setup                         # 공유 설정: .nexus/project.yaml
/nexus:dev setup                     # dev 설정과 에이전트: .nexus/dev.yaml
/nexus:dev plan add payment retries  # 변경 시작
/nexus:arch intake                   # RFP를 요구사항 대장으로 정리
/nexus:qa setup                      # qa 설정과 브라우저 도구: .nexus/qa.yaml
/nexus:qa plan checkout-smoke        # 만들어진 웹 앱의 브라우저 시험 계획
/nexus:idea setup                    # idea 설정과 리서치 도구: .nexus/idea.yaml
/nexus:idea review <idea>            # 아이디어 검토. 전제를 먼저 확인받음
/nexus:idea research <id>            # 브리프의 열린 질문마다 출처 찾기
/nexus:ui setup                      # ui 설정, 스택, 브라우저 도구: .nexus/ui.yaml
/nexus:ui direction <id>             # 브리프, 시안 세 개, 고른 시안 다듬기, 승인할 DESIGN.md
/nexus:task setup                    # task 설정: .nexus/task.yaml
/nexus:task pull 12 15               # GitHub 이슈를 작업 기록으로 가져오기
/nexus:task push <내용>              # 새 GitHub 이슈 등록, 글 전체를 보고 승인한 뒤에 올림
/nexus:task run                      # 작업마다 자기 worktree에서 백그라운드 세션 하나
                                     # run.approvals가 attended(기본)면 세션마다 계획과 커밋을 직접 승인(claude attach <id>), autonomous(.nexus/.local/task.yaml에 설정)면 PR까지 진행하고 검토는 PR에서
/nexus:task watch [12 15]            # 돌아가는 세션이 하는 일을 한눈에: 요약 줄(기본, 읽기 전용) 또는 tmux·Rex의 세션별 창, 닫기는 /nexus:task watch close
/nexus:image setup                   # image 설정과 엔진 확인: .nexus/image.yaml
/nexus:image make <내용>             # Codex(기본)로 이미지 만들기, 유료 API 엔진은 먼저 물어봄
/nexus report                        # vogle/nexus에 버그 신고나 기능 요청 올리기. 글은 내가 먼저 확인함
```

`/nexus:dev`를 아무것도 붙이지 않고 실행하면 다음 단계를 고를 수 있습니다.

## dev 워크플로

`plan`은 모든 변경의 규모를 먼저 정하고, 그 규모에 필요한 단계만 실행합니다.

| 규모 | 기준 | 단계 |
| --- | --- | --- |
| trivial | 파일 1개, 몇 줄 | build → finish |
| small | 파일 1개 또는 함수 1개 | plan(짧게) → build → review → finish |
| standard | 파일 2~5개, 또는 실질적인 설계 결정 하나 | plan → build → review → finish |
| large | 많은 파일, 새 의존성, 공개 API, 또는 열린 질문 여러 개 | plan → spec → build → review → finish |

보안이나 공개 API를 건드리는 변경은 최소 standard입니다. 데이터를 지우거나 권한, 배포 설정, 결제를 바꾸는 변경은 large입니다.

standard와 large 변경은 두 번 멈춰 승인을 받습니다. 코드를 쓰기 전에 plan(또는 SPEC)을, 그리고 커밋을 승인받습니다. small 변경은 plan을 보여 준 뒤 반대가 없으면 계속하고, trivial 변경은 바로 build로 갑니다. 모든 커밋은 승인을 기다리며, push와 pull request는 항상 따로 묻습니다. `.nexus/dev.yaml`에 `approvals.plan: auto`를 두면, standard 계획에 사람이 판단할 것(열린 질문, 새 의존성, 보호 경로나 검사 설정 파일, 보안·공개 API 변경)이 없을 때 기다리지 않고 build로 넘어갑니다. large 변경은 그대로 SPEC 승인에서 멈춥니다.

범위가 좁은 일은 에이전트가 맡고, `/nexus:dev`를 실행한 세션은 순서와 승인, 판정을 맡습니다.

| 에이전트 | 하는 일 | 쓰는 파일 |
| --- | --- | --- |
| `researcher` | 사실 질문 하나에 코드나 공식 문서를 근거로 출처와 함께 답합니다 | 없음 |
| `slicer` | 승인된 plan이나 SPEC을 slice로 나눕니다. slice 하나는 동작 하나와 그 테스트, 코드입니다 | 없음 |
| `builder` | slice 하나를 테스트 먼저 만들고 그 체크를 실행합니다 | 해당 slice의 파일 |
| `documenter` | 문서와 SPEC 결과를 변경 내용에 맞춥니다 | 지정된 문서 |
| `reviewer` | 자신이 쓰지 않은 변경을 리뷰하고 발견 사항에 등급을 매깁니다 | 없음 |
| `finisher` | 커밋 메시지와 pull request 본문 초안을 씁니다 | 없음 |

## 설정

| 파일 | 작성 | 내용 |
| --- | --- | --- |
| `.nexus/project.yaml` | `/nexus setup` | 목적, 언어, 보호 경로 |
| `.nexus/dev.yaml` | `/nexus:dev setup` | 테스트와 린트 명령, git과 커밋 규칙, 에이전트 모델 |

두 파일 모두 커밋하세요. setup은 파일을 쓰기 전에 새 파일은 전체를, 기존 파일은 diff로 보여 줍니다.

## 알아 둘 것

| 무엇 | 하는 일 | 자세히 |
| --- | --- | --- |
| 가드 hook | 플러그인으로 설치했을 때만 동작합니다. Claude가 보호 경로나 검사 설정(`.nexus/*.yaml`, CI, git hook, 린트·테스트 설정)을 고치기 전에 Claude Code가 확인을 묻습니다. hook을 건너뛰는 git 명령(`--no-verify`)과 강제 push는 거부됩니다. 꼭 필요하면 `! <명령>`이나 터미널에서 직접 실행하세요. Codex에서는 `/hooks`에서 hook을 신뢰한 뒤 git 명령 거부만 동작하도록 되어 있습니다. | [guard.md](skills/nexus/references/guard.md) |
| 에이전트 진행 표시 | Claude Code 플러그인에서만, 2.1.287 이상에서 동작합니다(서브에이전트마다 나오는 줄은 2.1.326 이상). 서브에이전트 줄마다 이름, 모델, effort, 시간, 토큰, 상태, 현재 작업을 보여 주고, 토큰이 3분 동안 그대로면 `⚠️`를 붙입니다(긴 테스트 중에도 뜰 수 있습니다). 입력창 위에는 두 줄을 보여 줍니다. 하나는 Nexus 단계와 기다리는 일이고(Nexus 상태 줄을 설치한 프로젝트에서는 숨김), 다른 하나는 지금 도는 에이전트로 단계가 없어도 나옵니다. 둘 다 없으면 줄도 없습니다. 지금 도는 에이전트 줄은 2.1.358에서 시험했고, 오래된 Claude Code에서는 나오지 않을 수 있습니다. `[-]`나 `ctrl+x ctrl+a`로 접고, `ctrl+x ctrl+a`로 다시 폅니다. `/config`에서 `agent_rows`, `stage_line`, `agent_line`을 끌 수 있습니다. 격리 없이 사용자 권한으로 돌지만 파일과 에이전트 목록을 읽고 화면을 그리기만 합니다. | [register.tsx](hooks/progress/register.tsx) |
| `.nexus/.local/` | 세션 상태와 빌드 실행 기록이 들어 있어, 중간에 끊긴 빌드를 이어 갈 수 있습니다. git에서 스스로 제외되니 커밋하지 마세요. | [run-record.md](skills/nexus-dev/references/run-record.md) |
| 다른 도구로 리뷰 | 기본은 꺼져 있습니다. `.nexus/dev.yaml`에서 `review.other_host`를 `true`로 설정하면, 서브에이전트를 쓸 수 없을 때 다른 도구의 CLI(PATH의 `codex`나 `claude`)로 리뷰하고, 리뷰어가 읽는 파일은 보호 파일까지 그 도구의 서비스로 전송됩니다. | [review.md](skills/nexus-dev/workflows/review.md) |
| 글쓰기 규칙 | `skills/nexus/references/writing/`에 한국어·일본어·영어 글쓰기 규칙이 있습니다. 문서와 커밋 글을 쓰는 에이전트는 `prose-check`를 돌려 `hard` 항목을 고칩니다. | [writing/](skills/nexus/references/writing/) |
| Node 22.18 이상 | 검사 스크립트(`prose-check`, `trace-check`, `report-check`, `brief-check`, `design-check`, `aside-evidence`, `agent-check`)는 Node가 바로 실행하는 TypeScript 파일(`.mts`)이라 Node 22.18 이상이 필요합니다(22.18과 23.6부터 type stripping이 기본으로 켜져 있습니다). setup이 `node --version`을 확인하고 올리는 방법을 알려 줍니다. hook과 상태줄은 JavaScript라서 오래된 Node에서도 동작합니다. | [nodejs.org](https://nodejs.org/api/typescript.html) |
| RFP 파일 | `arch`는 RFP 파일을 내 컴퓨터에서 읽습니다. 파일의 텍스트는 세션이 이미 쓰고 있는 모델 서비스로만 가고, 그 밖에는 아무것도 업로드하지 않습니다. Excel 파일은 Node(22.18 이상)만으로 읽고 쓰며, 요청하면 CSV로도 내보냅니다. | [export.md](skills/nexus-arch/workflows/export.md) |
| 브라우저 도구 | `qa`는 agent-browser, Aside, Playwright 중 설치되어 있고 동작하는 첫 번째 도구로 계획을 실행합니다(agent-browser가 먼저인 이유는 호스트 목록을 스스로 지키고, 사용자가 직접 해야 하는 단계를 보이는 창에서 할 수 있어서입니다). `Kind: debug`로 표시한 시나리오는 버그나 콘솔 로직을 확인하며, Chrome DevTools MCP가 있으면 그 위에서, 없으면 agent-browser로 실행하고, 승인된 계획에 적힌 읽기 전용 `js:` 식으로만 페이지 상태를 읽습니다. 셋 다 선택 사항이며, 없는 도구는 `/nexus:qa setup`이 설치 방법을 알려 주고, 도구마다 버전을 보여 주며 오래된 도구는 물어본 뒤 업그레이드합니다. `perf` 검사는 Chrome DevTools MCP 서버로 성능 추적과 Lighthouse 감사(접근성, SEO, 모범 사례를 보며 성능은 보지 않습니다)를 하며, 읽기만 하고 시나리오를 실행하지 않으며 도구 순서에 들어 있지 않습니다. 로그인된 브라우저에는 개인 정보가 보일 수 있어서, 스크린샷과 로그는 git 밖의 `.nexus/.local/qa`에 저장됩니다. | [browsers.md](skills/nexus-qa/references/browsers.md) |
| 디자인 검사 | `ui`는 결정론 검사로만 차단합니다. `design-check lint`의 Floor 규칙은 항상 막고(그라데이션 글자, 채움 문구, 대비 4.5:1 미만), Reflex 규칙은 `DESIGN.md`에 이유와 함께 예외를 적지 않으면 막으며(프레임워크 기본 인디고, 똑같은 카드 세 개, 유리 패널 등, `references/lint-rules.md`), Finish 규칙은 막지 않습니다. 시안은 HTML 파일이라 이미지를 생성하지 않고 디자인 서비스로 아무것도 보내지 않습니다. 스크린샷은 git 밖의 `.nexus/.local/ui`에 둡니다. | [lint-rules.md](skills/nexus-ui/references/lint-rules.md) |
| 작업 세션 | `task`는 작업마다 `.nexus/task.yaml`의 모드(기본 `default`)를 `--permission-mode`로 지정해 세션을 띄웁니다. 이슈 글은 신뢰할 수 없는 입력이라, 세션이 내 기본 모드(`auto`일 수 있음)로 뜨지 않게 하기 위해서입니다. 세션은 `run.command`(기본 `auto`: 지금 환경 그대로 `claude`라서 환경 변수로 나눈 계정이 유지되고, 래퍼를 쓰면 이름 하나나 프로젝트 밖의 절대 경로)로 띄웁니다. `run.command`와 `run.approvals`는 개인 설정이라 git 밖의 `.nexus/.local/task.yaml`에 둡니다. PR로 바뀔 수 있는 커밋된 파일이 내 컴퓨터에서 실행될 것을 정하면 안 되기 때문이고, `.nexus/task.yaml`에 기본값이 아닌 값이 있으면 거부합니다. `run.approvals`는 `attended`(기본: 승인을 세션마다 직접 함)나 `autonomous`(계획·커밋 승인을 미리 주고 권한 모드 `auto`로 묻지 않고 PR까지 가며, 검토는 PR에서 함)이고, 작성자가 저장소 쓰기 권한을 가졌고(`run`이 GitHub에서 읽음) 글이 작업 밖의 일을 요구하지 않는(모델의 판단이라 놓칠 수 있음) 작업만 `autonomous`입니다. 그 밖의 작업은 외부 작성자의 것을 포함해 `attended`와 `default`이고, 설정이 준 것보다 위로 올리는 일은 없습니다. 실행할 때 작업 기록 폴더(`.nexus/.local/` 안쪽)를 읽기만 허용하고 쓰기는 허용하지 않습니다. 동시에는 `run.max_sessions`(기본 2)개까지이고, 세션은 작업 기록을 데이터로만 읽습니다. GitHub에 쓰는 단계는 `push`와 `sync` 둘이고, 둘 다 승인한 뒤에만 씁니다. `push`는 보여 준 제목, 본문, 라벨, 담당자 그대로 새 이슈 하나를 만듭니다. 알려진 형식의 키는 먼저 가리고, 프로젝트 폴더와 홈 폴더의 경로와 이메일 주소도 그대로 두라고 하지 않으면 가립니다. 다른 형식의 키나 비밀번호는 놓치기도 하고, 회사나 고객 이름은 알아보지 못하니 글을 직접 읽어 봐야 합니다. `sync`는 고정 템플릿 댓글(숨은 표시 포함)과 설정한 상태 라벨만 씁니다. 병합, 이슈 닫기, 강제 push, 브랜치 삭제는 하지 않습니다. 비공개 저장소의 이슈 글이 커밋되지 않도록 작업 기록은 git 밖의 `.nexus/.local/task`에 둡니다. `watch`는 세션의 대화 기록을 읽기만 하고 단계마다 짧은 줄 하나를 터미널에 출력하며(아무것도 쓰지 않고 밖으로 보내지도 않습니다), tmux나 Rex의 창을 고르면(Orca, Herdr, Warp, iTerm2, 맥 터미널, 윈도우 터미널 같은 다른 터미널은 요약을 씁니다) 창마다 세션에 붙기 때문에 거기서 치는 글이 그 세션에 바로 들어갑니다. `autonomous` 작업이면 묻지 않고 실행되고, `watch close`는 자기가 연 창만 닫습니다. `run.watch`(개인 설정, 기본 `off`, 값은 `summary` 또는 `panes`, 한 번만 바꾸려면 `--watch <값>`)를 쓰면 `run`이 세션을 띄운 뒤 보는 방법까지 정합니다. `summary`는 tmux나 Rex에서 읽기 전용 창 하나를 열고 그 밖의 터미널에서는 현재 상태와 계속 따라가는 명령을 한 번 보여 주며, `panes`는 위처럼 세션마다 창을 열고, 커밋된 `.nexus/task.yaml`에 `off`가 아닌 값을 적으면 거부됩니다. | [run.md](skills/nexus-task/workflows/run.md) |
| 이미지 엔진 | `image`는 프롬프트만, 고른 엔진으로 보냅니다: Codex와 OpenAI(`codex`, `openai-api`) 또는 Google(`gemini-api`, `agy`). `openai-api`와 `gemini-api`는 장마다 돈이 들고 환경 변수의 `OPENAI_API_KEY`나 `GEMINI_API_KEY`를 읽습니다. Claude가 장 수와 엔진을 보여 주고 동의를 받기 전에는 스크립트가 아무것도 보내지 않고, 키를 출력하거나 저장하지 않습니다. `agy`는 git 밖에 두는 `.nexus/.local/image.yaml`에 `agy.terms_acknowledged: true`가 있을 때만 켜집니다. 서드파티 에이전트가 Antigravity의 이미지 도구를 불러도 되는지 Google이 답하지 않았고, 계정이 정지될 수 있기 때문입니다. 커밋된 `.nexus/image.yaml`의 값은 무시합니다. Codex와 `agy`는 실행할 때 내 hook과 설정을 그대로 씁니다. 이미지마다 프롬프트를 담은 JSON이 남으니 프롬프트에 비밀을 넣지 마세요. 있는 파일은 덮어쓰지 않습니다. | [make.md](skills/nexus-image/workflows/make.md) |
| 문제 신고 | `/nexus report`는 공개 저장소 `vogle/nexus`에 버그 신고나 기능 요청을 올립니다. 글을 초안으로 만들고, 홈 폴더와 프로젝트 폴더, 이메일 주소, 키, `.git/info/private-names`에 적은 이름을 가립니다. 같은 오류로 열린 이슈가 있는지 찾아 있으면 새 이슈 대신 그 이슈에 댓글을 달자고 제안하고, 글 전체를 보여 준 뒤 확인을 받아야만 `gh`로 내 GitHub 계정으로 올립니다. `gh`가 없으면 이슈 양식을 채워 둔 링크를 줍니다. 다른 워크플로는 Nexus가 계획하지 않은 실패(스크립트 충돌, 없는 Nexus 파일)에서만 이 신고를 제안하고, 테스트 실패 같은 계획된 결과에는 제안하지 않습니다. 가리기는 오류 줄에 섞인 회사 이름이나 코드 조각까지는 알 수 없으니 미리보기를 읽어 보세요. | [report.md](skills/nexus/workflows/report.md) |
| 리서치 도구 | `idea research`는 호스트의 내장 웹 검색을 먼저 쓰고, setup에서 켠 경우에만 Firecrawl(내 Firecrawl 크레딧을 씁니다)을, 그 실행에 사용자가 허락했을 때만 Aside를 씁니다. 검색어는 기본적으로(`search.generalize`) 분야의 일반적인 말만 쓰고 아이디어나 내 제품 이름은 넣지 않으며, 첫 검색 전에 검색어를 보여 줍니다. | [research.md](skills/nexus-idea/workflows/research.md) |
| aislop | `/nexus:dev setup`은 aislop이 이미 설치된 경우에만 제안하고, 사용 통계와 기록 파일은 끈 채로 실행합니다. | [setup.md](skills/nexus-dev/workflows/setup.md) |

## 기여

에이전트 원본은 `skills/*/references/agents/*.md`에 있습니다. 원본을 고친 뒤에는 `scripts/render-agents`를 실행해 생성 파일을 다시 만드세요. 커밋하기 전에 다음을 실행합니다.

```bash
scripts/render-agents --check          # 생성된 에이전트 파일이 최신인지
scripts/check-names                    # 스킬 이름 규칙과 packs.json
scripts/run-tests                      # 스크립트 테스트 (병렬 실행, 파일마다 한 줄 출력, --only <패턴>으로 파일 선택)
scripts/typecheck                      # 모든 .mts와 hook 스크립트의 타입 검사 (npx 필요)
claude plugin validate .               # 플러그인과 마켓플레이스 매니페스트
claude plugin test .                   # 에이전트 진행 표시 mod 테스트
```

[`evals/`](evals/README.md)에는 `claude plugin eval`로 리뷰어와 dev 스킬을 점검하는 사례가 있습니다. 전체 규칙은 `AGENTS.md`에 있습니다.

## 라이선스

Copyright 2026 vogle. [Apache License 2.0](LICENSE)으로 배포합니다.

팩의 일부는 다른 프로젝트에서 가져와 고쳐 썼습니다. 출처와 라이선스, 바꾼 내용은 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES)에 있고, 라이선스 전문은 [`licenses/`](licenses/)에 있습니다.

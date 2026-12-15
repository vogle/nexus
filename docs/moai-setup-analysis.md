# MoAI 프로젝트 설정 방식 분석과 Nexus 적용

MoAI의 `moai init`과 `/moai project`가 프로젝트 설정을 어떻게 만들고 쓰는지 분석하고, Nexus에 가져올 방법을 정리한다. 2026-12-10에 확인했다.

> v0.8: 아래에서 정한 설정 파일 하나는 두 파일로 나뉘었다. 공통 값(목적, 언어, 보호 경로, 출력 스타일)은 `/nexus setup`이 `.nexus/project.yaml`에, 개발 값은 `/dev setup`이 `.nexus/dev.yaml`에 쓴다. 파일 위치는 `packs/core/skills/nexus/`와 `packs/dev/skills/dev/`로 바뀌었다. 최신 내용은 `docs/design.md` 「설정, 상태, 구조」와 두 schema 파일에 있다.

## 확인한 대상

| 대상 | 버전 | 확인한 곳 |
| --- | --- | --- |
| MoAI v3 | `moai-adk 3.1.2` (Go) | 이 컴퓨터의 `~/.local/bin/moai`, 첫 파일럿 프로젝트의 `.moai/`, `CLAUDE.md`, `.claude/skills/` |
| MoAI v4 | `v4` 브랜치 `f497bd1` (Rust, `2026.11.0-rc.1`) | `skills/moai/workflows/project.md`, `skills/moai/references/internal/interview.md` |

## MoAI v3: `moai init`

- 터미널 마법사로 질문하거나 플래그로 값을 받는다. 주요 플래그: `--mode tdd|ddd`, `--git-mode manual|personal|team`, `--git-provider`, `--language`, `--framework`, `--model-policy`, `--autonomy-tier`, `--worktree-auto-*`, `--enforce-quality`, `--enable-lsp`, `--all`.
- 만드는 것:
  - 설정 파일 30개: `.moai/config/sections/*.yaml`, 첫 파일럿 프로젝트 기준 약 2,400줄
  - `CLAUDE.md`: `@.moai/config/sections/user.yaml`, `@.moai/config/sections/language.yaml` 가져오기 줄 포함
  - `.claude/` 아래 규칙, 훅, 에이전트, 출력 스타일, 상태줄 스크립트
  - `.moai/` 작업 폴더(`specs/`, `project/`, `decisions/`, `reports/`, `state/` 등)
- 스킬은 실행할 때 설정 파일을 직접 읽는다. 첫 파일럿 프로젝트의 `.claude/`와 `CLAUDE.md`에서 설정 파일을 가리키는 횟수:

  | 파일 | 횟수 | 내용 |
  | --- | --- | --- |
  | `delegation.yaml` | 21 | 에이전트 위임 표 |
  | `language.yaml` | 15 | 대화·커밋·주석·문서 언어 |
  | `quality.yaml` | 13 | TDD/DDD, 커버리지 목표, LSP·ast-grep 게이트 |
  | `git-strategy.yaml` | 11 | manual/personal/team, 자동 브랜치·커밋·푸시·PR, 훅 |
  | `harness.yaml` | 9 | 품질 하네스 수준 |
  | `workflow.yaml` | 7 | 반복 한도, 워크트리, 토큰 예산, 모델 배정 |
  | 그 외 | 1~5 | `mx`, `design`, `llm`, `interview`, `handoff`, `user`, `ralph`, `lsp` 등 |

- 30개 중 상당수는 MoAI 내부 장치용이다(모델·effort 배정, LSP, 상태줄, 워크트리, 하네스 학습, ralph, mx, 토큰 예산).

## MoAI v4: `/moai project`

`init` 마법사가 없어지고 스킬 안의 인터뷰로 바뀌었다.

1. **감지** (`moai project-detect`): 언어, 프레임워크, 테스트·빌드·실행 명령, CI, 버전 방식(태그와 매니페스트), 설치된 LSP.
2. **인터뷰**: 읽어서 알 수 있는 값은 묻지 않고 표 하나로 보여 준 뒤 "모두 맞음 / 일부 수정"을 받는다. 직접 묻는 것은 목적과 언어 4가지(대화, 문서, 커밋 메시지, 지시 파일)뿐이다. 질문은 한 번에 3개 이하, 최대 두 번이다.
3. **미리보기와 적용** (`project-plan` → `project-apply`): 쓸 파일을 보여 주고 승인을 받은 뒤 저장한다. 같은 답으로 다시 실행하면 `unchanged`다. 사람이 고친 값은 `conflict`로 표시하고 덮어쓰지 않는다.
4. **결과**: 프로필 `.moai/project.yaml` 하나. 선택하면 `CLAUDE.md` 관리 구역, `REVIEW.md`, 프로젝트 전용 에이전트·스킬(`prj-*`)도 만든다.

질문 은행 (`interview.md`):

| 구분 | 항목 |
| --- | --- |
| 직접 묻는 것 | `purpose`, 언어 4가지 |
| 감지 후 확인 | `stack`, `test_command`, `build_command`, `run_check`, `method`(TDD / 기존 동작 고정 후 변경), `hosts`, `versioning`, `work_flow` |
| 묻지 않는 기본값 | `protected`(비밀 키 파일은 바꾸거나 커밋하지 않음), `review_blocks`(코드의 비밀, 테스트 없는 변경, 범위 밖 변경), `autonomy`(되돌리기 어렵거나 돈·비밀·삭제가 걸린 작업은 먼저 물음), `done`(프로젝트 테스트 통과) |

각 값에는 출처(`detected`, 프로필, `default`)를 함께 기록한다.

## 가져오는 방법 비교

| 방법 | 내용 | 판단 |
| --- | --- | --- |
| **A. `/nexus setup` 단계 추가** | v4처럼 감지 → 확인·질문 → 미리보기 → 저장. 결과는 `.nexus/project.yaml` 하나이고 다른 단계가 읽는다 | **채택.** CLI가 필요 없고 Claude Code와 Codex에서 같게 동작한다 |
| B. v3 설정 30개 이식 | `.moai/config/sections`를 옮긴다 | 대부분 MoAI 내부 장치용이라 쓸 곳이 없다 |
| C. MoAI CLI로 설정 | `moai init`, `moai project-*`를 그대로 쓴다 | MoAI CLI는 가져오지 않기로 결정했다(`docs/moai-catalog.md`) |

## 결정 (2026-12-10)

A안으로 한다.

### 설정 항목

MoAI 항목 중 Nexus 단계가 실제로 쓰는 것만 남긴다. 형식은 `packs/dev/skills/nexus/references/project-schema.json`이다.

| 항목 | MoAI 출처 | 쓰는 단계 |
| --- | --- | --- |
| `purpose` | v4 `purpose` | plan |
| `language` (conversation, docs, commits, comments) | v3 `language.yaml`, v4 언어 4가지 | 모든 단계 |
| `commands` (test, build, lint, typecheck, format, run_check) | v4 `test_command`, `build_command`, `run_check` | build 검증 |
| `method` (`tdd`, `preserve-then-change`) | v3 `development_mode`, v4 `method` | build |
| `git` (flow, default_branch, branch_per_change, push, pr) | v3 `git-strategy.yaml`, v4 `work_flow` | finish |
| `commits` (style, scope_required) | v3 `git-convention.yaml`, `commit_style` | finish |
| `specs_dir`, `plans_dir` | 새로 추가 | plan, spec |
| `versioning` | v4 `versioning` | finish |
| `review_blocks`, `protected` | v4 기본값 | build, review |
| `decisions` (각 값의 출처) | v4 `decisions` | setup |

빼는 것: 모델·effort 배정, LSP 게이트, ast-grep 게이트, 상태줄, 워크트리 자동화, 하네스 학습, 토큰 예산, 에이전트 위임 표, 사용자 이름. Claude Code 전용이거나 MoAI 내부 장치라 두 도구에 공통으로 쓸 수 없다.

### 원칙

- **설정 파일 하나**: `.nexus/project.yaml`. 저장소에 커밋한다.
- **감지한 값은 묻지 않고 확인만 받는다.** 직접 묻는 것은 목적과 언어뿐이다.
- **쓰기 전에 미리보기와 승인**: 처음 만들 때와 바꿀 때 모두 파일 내용이나 차이를 보여 준다.
- **사람이 고친 값은 덮어쓰지 않는다.** 다시 실행하면 저장된 값을 기본값으로 보여 주고, 바뀌는 값만 차이로 보여 준다.
- **공유 파일은 쓰지 않는다.** `CLAUDE.md`, `AGENTS.md` 관리 구역은 만들지 않는다. 필요하면 붙여 넣을 문장만 보여 준다.
- **우선순위**: 사용자가 이번에 한 지시 > `CLAUDE.md`·`AGENTS.md` 같은 프로젝트 지시 파일 > `.nexus/project.yaml` > 스킬 기본값.
- **전역 기본값은 1단계에서 만들지 않는다.** 언어처럼 프로젝트마다 같은 값이 반복되면 나중에 `~/.nexus/defaults.yaml`을 검토한다.
- **기존 MoAI 설정 이어받기**: `.moai/config/sections/language.yaml`, `quality.yaml`, `git-strategy.yaml`, `git-convention.yaml`이 있으면 감지 출처로 읽어 기본값을 채운다(`source: detected`, `from: <파일>`). 대응표는 `references/imports.md`에 따로 두고, `.moai/` 폴더가 있을 때만 읽는다. setup 본문은 특정 도구 이름 없이 쓴다. MoAI의 `.moai/specs/`는 형식이 달라 `specs_dir`로 쓰지 않는다.

### 만든 파일

- `packs/dev/skills/nexus/workflows/setup.md`: setup 단계 절차
- `packs/dev/skills/nexus/references/project-schema.json`: 설정 파일 형식 (JSON Schema)
- `packs/dev/skills/nexus/references/project-template.yaml`: 기본값과 주석이 있는 템플릿
- `packs/dev/skills/nexus/references/imports.md`: 다른 키트 설정(현재 MoAI) 대응표
- `SKILL.md`와 각 단계 문서: 시작할 때 `.nexus/project.yaml`을 읽고 해당 값을 쓰도록 수정

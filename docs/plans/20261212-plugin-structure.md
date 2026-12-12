# 플러그인 구조로 옮기기 — 진행 계획

2026-12-12 · 설계: `Nexus_Design.md` 「Claude Code 플러그인 구조 (v0.11 안)」

## 목표

- Claude Code에서 `/nexus:dev`(짧게 `/dev`)와 `/nexus`로 쓰고, 플러그인 하나(`nexus`)로 설치·업데이트한다.
- Codex는 Codex 플러그인 또는 `npx skills`로, 팩을 골라 설치할 때는 `npx skills`로 계속 쓴다.
- 완료 조건: 새 프로젝트에서 `/plugin install nexus@nexus` 한 번으로 `/nexus setup`, `/dev setup`, `/dev plan`이 동작하고, dev 에이전트 6개가 `nexus:dev-<역할>`로 실행되며, 같은 저장소를 `npx skills`로 설치한 프로젝트도 그대로 동작한다.

## 단계

각 단계는 `/dev`의 plan → build → review → finish로 진행하고, 단계마다 커밋한다. 한 단계가 끝나기 전에는 다음 단계를 시작하지 않는다.

| 단계 | 내용 | 확인 방법 | 상태 |
| --- | --- | --- | --- |
| 0 | 설계 문서에 플러그인 구조 절, 이 계획 파일 | 내부 이름 검사, 문서 다시 읽기 | 완료 (2a3b9a4) |
| 1 | **이름과 구조**: `packs/<팩>/skills/…` → 루트 `skills/nexus`, `skills/nexus-dev`(이름 `nexus:dev`). `pack.json` → `packs.json`. `skills.sh.json` 경로, `check-names`(이름 규칙 `nexus`·`nexus:<팩>`·`nexus:<팩>-<스킬>`, 폴더는 콜론을 하이픈으로), `render-agents`(새 경로), 테스트, 스킬 글 안의 `/dev` 표기와 팩 목록. **같은 커밋에서 이 저장소의 원본 링크**(`.claude/skills/`, `.agents/skills/`의 `nexus`, `dev` → `skills/nexus`, `skills/nexus-dev`)도 바꾼다. 안 그러면 2~4단계를 진행할 `/dev`가 이 저장소에서 끊긴다 | 전체 테스트, `check-names`, `render-agents --check`, `npx skills add <경로> --list` | 완료 (SPEC-20261212-flat-skills-layout) |
| 2 | **플러그인 파일**: `.claude-plugin/plugin.json`, `marketplace.json`, `render-agents`가 Claude 에이전트를 루트 `agents/`에도 쓰기, 상태 스크립트 경로를 `${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs`로(없으면 기록을 건너뛰는 예외는 유지), 에이전트 고르는 순서에 `nexus:dev-<역할>` 추가 | `claude plugin validate`, `claude --plugin-dir`로 `/nexus:dev`·`/dev`·`/nexus`와 에이전트 실행, `allowed-tools` 규칙이 권한 질문 없이 맞는지(열린 질문 7) | 완료 (SPEC-20261212-plugin-files) |
| 3 | **setup**: 플러그인 설치면 상태줄 스크립트를 `${CLAUDE_PLUGIN_DATA}`에 복사해 그 경로를 쓰고, `state.mjs set`이 복사본을 자기 판으로 맞추기(`--data`), 플러그인 설치면 `/dev setup`이 Claude 에이전트 복사를 건너뛰기, `/nexus status`가 설치 방법(플러그인 / `npx skills` / 링크)과 이중 설치를 표시 | 상태 테스트, 임시 프로젝트에서 두 설치 방법 각각 시험 | 완료 (SPEC-20261212-plugin-setup) |
| 4 | **Codex**: `codex plugin add`로 설치한 스킬의 호출 이름(`$nexus:dev`인지, 열린 질문 6), `.codex/config.toml` 프로젝트별 켜기, Codex 설치 방법 결정 | 임시 `CODEX_HOME`과 실제 인증으로 `codex exec` 시험 | 완료: Codex 플러그인을 기본으로 결정. 신뢰한 프로젝트의 `.codex/config.toml`로 끄기는 시험함, 프로젝트에서만 켜기는 미확인 |
| 5 | **옮기기**: vogle-nexus는 1단계에서 바꾼 링크를 그대로 쓰거나 `--plugin-dir`로 바꿈. saju는 `npx skills`로 설치한 `nexus`·`dev`와 `.claude/agents/dev-*`를 정리하고 플러그인(`--scope project`)을 설치, Codex 에이전트는 유지. `.nexus/` 설정은 그대로 | 두 저장소에서 `/nexus status`, `/dev plan` 한 번 | 완료: saju는 Claude Code 플러그인(프로젝트 범위)과 Codex 플러그인(사용자 범위)으로 옮김(saju 1356314). vogle-nexus는 원본 링크 유지 |
| 6 | **나중**: hook(보호 경로 강제, 단계 시작 자동 기록), mod 띠, 공개 전 플러그인 폴더 분리(열린 질문 5) | — | 보류 |

## 위험과 대응

- **두 설치 방법이 한 프로젝트에 겹침**: 같은 스킬이 두 번 뜬다. 3단계의 `/nexus status` 경고와 5단계의 정리 순서(옛 설치 제거 → 플러그인 설치)로 막는다.
- **콜론 이름을 못 받는 도구**: 지금 쓰는 세 도구는 확인했다. 다른 도구를 붙일 때 다시 확인하고, 안 되면 그 도구에는 하이픈 이름을 쓴다.
- **플러그인 경로가 업데이트마다 바뀜**: 상태줄은 고정 경로 복사로 피한다(3단계). 스킬 안의 경로는 `${CLAUDE_SKILL_DIR}` 치환이라 영향이 없다.
- **설치본에 설계 문서가 들어감**: 비공개 동안은 감수하고, 공개 전에 나눈다.
- **이 저장소에서 직접 써 보기**: 로컬 마켓플레이스 설치는 복사본이라 고친 내용이 바로 반영되지 않는다. 링크나 `--plugin-dir`를 쓴다.

## 되돌리기

1·2단계는 저장소 안의 이동과 파일 추가라서 커밋을 되돌리면 된다(이 저장소의 원본 링크도 함께 되돌린다). 5단계 전까지 saju는 기존 `npx skills` 설치가 그대로 동작한다. 5단계에서 saju를 옮긴 뒤 문제가 생기면 플러그인을 지우고 `npx skills`로 다시 설치한다.

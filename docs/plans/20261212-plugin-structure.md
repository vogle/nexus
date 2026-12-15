# 플러그인 구조로 옮기기 — 진행 계획

2026-12-12 · 설계: `docs/design.md`의 「설치 방법을 정한 이유」(처음 설계는 git 이력의 `Nexus_Design.md` 「Claude Code 플러그인 구조 (v0.11 안)」)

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
| 5 | **옮기기**: vogle-nexus는 1단계에서 바꾼 링크를 그대로 쓰거나 `--plugin-dir`로 바꿈. 첫 파일럿 프로젝트는 `npx skills`로 설치한 `nexus`·`dev`와 `.claude/agents/dev-*`를 정리하고 플러그인(`--scope project`)을 설치, Codex 에이전트는 유지. `.nexus/` 설정은 그대로 | 두 저장소에서 `/nexus status`, `/dev plan` 한 번 | 완료: 첫 파일럿 프로젝트는 Claude Code 플러그인(프로젝트 범위)과 Codex 플러그인(사용자 범위)으로 옮김(그 저장소의 커밋 1356314). vogle-nexus는 원본 링크 유지 |
| 6 | **나중**: hook(보호 경로 강제, 단계 시작 자동 기록), mod 띠, 플러그인 폴더 분리(열린 질문 5, 2026-12-15 공개 때는 나누지 않음) | — | 보류 |

## 계획 밖 작업 (2026-12-12 ~ 13)

5단계 뒤에 이어서 한 작업이다. 모두 `/nexus:dev` 리뷰를 거쳐 커밋했고 `vogle/nexus`(비공개)에 푸시했다.

| 커밋 | 내용 |
| --- | --- |
| 54303f5 | `render-agents`의 긴 Codex 안내 줄을 나눠 린트(E501)를 통과시킴 |
| a9d3016 | 이 저장소의 `.codex/config.toml`(사용자 범위 Codex 플러그인 끄기)을 무시 목록에 추가. 새 클론에는 링크가 없어서 커밋하지 않는다 |
| ae5982c | 계획 단위를 slicer와 같은 이름 slice로 통일, 플러그인 0.11.2 |
| 1c79227 | 영문 README와 Apache-2.0 LICENSE 추가 |
| — | 원격 저장소 `vogle/nexus`(비공개) 생성, `main` 푸시 |
| 78cdcc6 | `.nexus/dev.yaml`의 `git.push`를 `never`에서 `ask`로 |
| 06aec03 | 출력 스타일을 색 이모지로 꾸미고(배너 💠, 진행 막대 🟪⬜, 체크 ✅❌⏭️⛔, 리뷰 🔴🟡⚪🟢, 보드 위험 🟠), Claude Code 플러그인이 `outputStyles`로 내보내며 `force-for-plugin: true`로 강제. setup 8단계는 플러그인 설치에서 건너뜀. 플러그인 0.12.0 |
| e61939c | 이 저장소에서 `.claude/output-styles/Nexus.md`를 원본에 링크(무시됨), `output_style: installed` |
| 00fc510 | 한국어·일본어 README(`README.ko.md`, `README.ja.md`)와 언어 링크 |
| 6dcc156 | 이 계획 문서에 계획 밖 작업 기록, 로컬 설치 위험 항목 바로잡음 |
| 5a53b87 | 마켓플레이스 이름을 `nexus`에서 `vogle`로 바꿈: 설치 이름 `nexus@vogle`(플러그인 이름 `nexus`는 그대로), Codex 캐시 `cache/vogle/nexus/`, 에이전트 버전 1씩 올림, 플러그인 0.13.0 |
| — | 이 컴퓨터의 설치를 새 이름으로 옮김: Claude Code 마켓플레이스 `vogle` 다시 등록, Codex `nexus@vogle` 0.13.0 재설치, 이 저장소의 무시되는 `.codex/config.toml`을 `nexus@vogle`로 |
| 첫 파일럿 2f8e560 | 첫 파일럿 프로젝트: Claude Code 플러그인 `nexus@vogle`(프로젝트 범위, `.claude/settings.json` 한 줄), Codex 에이전트 6개를 새 판으로 복사. 그 저장소의 원격 `main`을 받아 합치고(ef486c8, 충돌 없음) 푸시함 |
| — | 첫 파일럿 프로젝트의 상태줄이 지워진 `data/nexus-nexus/statusline.sh`를 가리켜 Nexus 줄이 사라진 것을 찾음. `state.mjs uninstall-statusline` 뒤 `install-statusline --icons nerd --data ~/.claude/plugins/data/nexus-vogle`로 다시 설치(개인 설정 `.claude/settings.local.json`의 `statusLine`만 바뀜, 감싸는 상태줄과 아이콘은 그대로). 마켓플레이스 이름을 바꾸면 데이터 폴더도 바뀌므로, 상태줄을 설치한 프로젝트마다 다시 설치해야 한다 |

남은 확인:

- 강제 출력 스타일이 플러그인을 켠 프로젝트에서 다시 시작한 뒤 모든 응답에 적용되는지(첫 파일럿 프로젝트에서 확인).
- 끝남: 첫 파일럿 프로젝트의 Codex 플러그인을 `nexus@vogle` 0.13.0으로 재설치하고, 그 저장소의 `main`을 원격과 합쳐 푸시함(2026-12-13).
- 끝남: 새 데이터 폴더 `~/.claude/plugins/data/nexus-vogle/`가 생기고 상태줄 사본이 원본과 같음(첫 파일럿 상태줄 재설치 때, 2026-12-13). 옛 `nexus-nexus` 데이터는 옛 마켓플레이스를 지울 때 함께 지워졌다.
- 4단계의 "프로젝트에서만 켜기"는 아직 확인하지 않았다.

## 위험과 대응

- **두 설치 방법이 한 프로젝트에 겹침**: 같은 스킬이 두 번 뜬다. 3단계의 `/nexus status` 경고와 5단계의 정리 순서(옛 설치 제거 → 플러그인 설치)로 막는다.
- **콜론 이름을 못 받는 도구**: 지금 쓰는 세 도구는 확인했다. 다른 도구를 붙일 때 다시 확인하고, 안 되면 그 도구에는 하이픈 이름을 쓴다.
- **플러그인 경로가 업데이트마다 바뀜**: 상태줄은 고정 경로 복사로 피한다(3단계). 스킬 안의 경로는 `${CLAUDE_SKILL_DIR}` 치환이라 영향이 없다.
- **설치본에 설계 문서가 들어감**: 2026-12-15 공개 때도 감수하기로 했다. 문제가 되면 나눈다.
- **이 저장소에서 직접 써 보기**: Claude Code는 로컬 경로로 추가한 마켓플레이스의 플러그인을 제자리에서 읽어서 고친 내용이 다시 시작하면 반영된다(5단계에서 확인). Codex는 `~/.codex/plugins/cache/`로 복사하므로 `plugin.json`의 버전을 올리고 `codex plugin add nexus@vogle`로 다시 설치해야 반영된다. 이 저장소는 원본 링크를 쓰고, 두 플러그인을 이 저장소에서는 끈다(Claude Code는 프로젝트 범위 disabled, Codex는 무시되는 `.codex/config.toml`).

## 되돌리기

1·2단계는 저장소 안의 이동과 파일 추가라서 커밋을 되돌리면 된다(이 저장소의 원본 링크도 함께 되돌린다). 5단계 전까지 첫 파일럿 프로젝트는 기존 `npx skills` 설치가 그대로 동작한다. 5단계에서 첫 파일럿 프로젝트를 옮긴 뒤 문제가 생기면 플러그인을 지우고 `npx skills`로 다시 설치한다.

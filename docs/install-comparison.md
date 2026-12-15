# 설치 방식 비교: ECC · MoAI · npx skills · Nexus CLI

Nexus 팩을 프로젝트에 설치하는 방법으로 무엇을 쓸지 정하기 위한 비교다. 2026-12-09에 확인했다.

## 확인한 버전과 출처

| 대상 | 버전 | 출처 |
| --- | --- | --- |
| ECC | 2.2.3 (`4adeee6`, 2026-11-19) | 저장소 README, `.claude-plugin/`, `.codex-plugin/README.md`, `manifests/` |
| MoAI-ADK | `v4` 브랜치 `f497bd1` (2026-12-07), 패키지 버전 `2026.11.0-rc.1` | `install/README.md`, `Cargo.toml`, `src/`의 설치 경로 문자열 |
| `npx skills` (vercel-labs/skills) | 1.10.1 | README, `docs/commands.md`, `docs/agents.md` (main 브랜치) |
| Nexus CLI | 설계 단계(이후 만들지 않기로 함, `docs/design.md`) | git 이력의 `Nexus_Design.md` v0.4 |

## 비교

| 기준 | ECC | MoAI | `npx skills` | Nexus CLI (직접 개발) |
| --- | --- | --- | --- | --- |
| **설치 방식** | 플러그인(`/plugin install ecc@ecc`, `codex plugin add ecc@ecc`) 또는 npm 설치기(`npx ecc-universal setup`) | 전용 Rust CLI(`install.sh`로 바이너리 설치 후 `moai update --confirm`) | 범용 npm CLI(`npx skills add`) | 전용 Rust CLI |
| **설치하는 내용** | ECC 스킬만 | MoAI 스킬만 | 어떤 저장소의 스킬이든 | 우리 팩만 |
| **설치 범위** | 주로 전역. npm 설치기에 프로젝트 대상(`claude-project`)도 있다 | 전역(`~/.claude/skills/moai`, `~/.agents/skills/moai`, 에이전트) + 프로젝트 번들 팩(`.claude/skills/moai-*`) | 프로젝트가 기본이고, `-g`로 전역 | 프로젝트 |
| **Claude Code + Codex** | 지원. 도구마다 플러그인을 따로 설치한다 | 지원. RC 단계이고 실제 테스트는 아직 하지 않았다(`not_run`) | 지원(`-a claude-code -a codex`) | 지원 예정(직접 만들어야 한다) |
| **골라 설치** | 프로필 7개, 모듈 49개 | 번들 팩 단위 | 스킬 단위, 이름 패턴(`--skill 'react-*'`) | 팩 단위, `--only` |
| **재현 (잠금 파일)** | 설치 상태 기록 | 자체 기록(영수증) | `skills-lock.json`에 출처, 커밋, 내용 해시 기록. `npx skills install`로 복원 | `nexus.lock`에 버전, 커밋, 파일별 체크섬 기록 |
| **수정 감지·안전한 업데이트** | `doctor`, `repair` | 영수증 기반 복구 | `skills check`가 로컬 수정을 보고하고 종료 코드 1을 낸다. `update --prune`은 고친 스킬을 지우지 않는다 | 충돌이 있으면 업데이트 전체 중단, `eject` |
| **전역·공유 파일 수정** | 훅, 규칙, 설정을 수정한다 | `CLAUDE.md`, `settings.json`, 훅, `~/.codex/config.toml`을 수정한다 | 수정하지 않는다 | 수정하지 않는다 |
| **유지보수 부담** | 없다(외부 관리) | 없다(외부 관리) | 없다(외부 관리) | 전부 직접 한다 |

## 판단

- **ECC와 MoAI의 설치기는 맞지 않는다.** 둘 다 자기 콘텐츠를 설치하는 도구라 우리 팩을 넣을 수 없고, 전역 설정을 고친다. 두 곳에서는 내용만 가져온다(`docs/ecc-engineering-catalog.md`, `docs/moai-catalog.md`).
- **`npx skills`가 목적에 가장 맞는다.** 우리 저장소의 스킬을 프로젝트별로, 두 도구에, 잠금 파일과 함께 설치하고 전역 파일을 건드리지 않는다.
- **Nexus CLI만의 장점은 네 가지다.** 팩 묶음, 충돌 시 업데이트 전체 중단, `eject`, 외부 도구(`requires_cli`, `requires_mcp`) 확인이다. 이것만 위해 Rust CLI를 만들어 유지하는 비용이 지금은 더 크다.

## 결론

설치는 `npx skills`로 하고, 내용은 Nexus 팩 저장소로 운영한다. Nexus CLI 개발은 보류한다.

### `npx skills`에 없는 기능을 대신하는 방법

| 빠진 기능 | 대신하는 방법 |
| --- | --- |
| 팩 묶음 | 설치 이름 규칙(`<팩>-<스킬>`, v0.8)과 `--skill 'react-*'` 같은 패턴, 또는 팩 폴더 경로(`vogle/nexus/packs/dev --skill '*'`) |
| 업데이트 전 수정 확인 | `npx skills check`를 먼저 실행한다. 고친 스킬이 있으면 종료 코드 1이라 CI에서도 막을 수 있다 |
| `eject` | `npx skills remove`로 관리에서 빼고, 이름을 바꾼 프로젝트 전용 스킬로 복사한다 |
| 외부 도구 확인 | 각 `SKILL.md` 앞부분에 필요한 도구와, 없을 때 설치 방법을 적는다 |

### CLI를 다시 검토할 조건

1단계 검증과 실제 운영 중에 위 대체 방법이 불편해지면 다시 검토한다. 그때도 처음부터 새로 만들기보다 `npx skills`를 감싸는 얇은 래퍼부터 검토한다.

## 참고: `npx skills` 설치 결과

```bash
npx skills add vogle/nexus --skill nexus dev -a claude-code -a codex
```

```
프로젝트/
  .agents/skills/nexus/      실제 파일 (Codex가 읽는다); dev도 같다
  .claude/skills/nexus  →    위 폴더로 가는 심볼릭 링크 (Claude Code가 읽는다)
  skills-lock.json           출처, 커밋, 내용 해시
```

- 기본 설치 방식은 심볼릭 링크다. 실제 파일은 `.agents/skills`에 한 벌만 있다. 링크를 쓰지 않으려면 `--copy`를 붙인다.
- 세 가지 모두 커밋한다. `--gitignore` 옵션은 쓰지 않는다.
- 비공개 저장소는 기존 git 인증, `gh`, SSH 순서로 접근한다.
- 공개 GitHub 저장소에서 업데이트하면 skills.sh 보안 감사 결과를 확인한다. 외부 확인을 끄려면 `DO_NOT_TRACK=1`을 설정한다.
- 필요한 Node.js 버전은 22.20 이상이다.

## 1단계 중 확인한 사항

- **2026-12-10, `skills` 1.10.1**: 로컬 경로로 설치한 스킬(`sourceType: "local"`)은 `npx skills update <이름>`이 찾지 못한다(`No installed skills found matching`). 스킬을 고친 뒤에는 같은 `npx skills add <로컬 경로> --skill <이름> -a claude-code -a codex -y`를 다시 실행해 덮어쓴다. 덮어쓰면 `skills-lock.json`의 `computedHash`도 새 값으로 바뀐다. GitHub 저장소에서 설치한 뒤에는 `update`가 동작하는지 다시 확인한다.

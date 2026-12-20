# 이슈 트래커 연동 조사 (task 팩)

2026-12-19 조사. 웹 문서는 그날 읽었고, 명령은 이 저장소를 만든 컴퓨터(Claude Code 2.1.353, Orca 1.4.314)에서 직접 실행했다. 결정은 `docs/specs/SPEC-20261219-task-pack.md`에 있다.

## 하려는 것

- 트래커(GitHub Issues, ClickUp, Backlog)에서 작업을 가져와, 작업마다 git worktree 하나와 세션 하나로 진행한다. 여러 작업이 동시에 돌 수 있다.
- 진행 상태와 PR 링크를 트래커에 돌려준다.
- 나중 단계에서 Nexus 쪽 항목(보류 목록, 리뷰 지적, arch SPEC 후보)을 트래커에 이슈로 등록한다.

트래커를 아는 팩은 `task` 하나다. dev와 arch는 트래커를 모른다. dev는 task가 넘겨준 작업 하나를 평소 흐름으로 끝내고, arch 결과는 task가 읽어 등록한다.

## 비슷한 도구

| 종류 | 도구 | 트래커 | 결과 회신 | 메모 |
| --- | --- | --- | --- | --- |
| 클라우드 | GitHub Copilot coding agent | GitHub | PR, 리뷰 요청 | 쓰기 권한자만 시작, 에이전트 PR의 CI는 사람이 승인 |
| 클라우드 | Claude Code GitHub Action | GitHub(`@claude`, 라벨) | 진행 댓글, PR | 병합 불가 |
| 클라우드 | Codex cloud | Linear, GitHub | 요약, 작업 링크 | 유료 |
| 클라우드 | Devin, Jules, OpenHands | Linear·Jira, GitHub 라벨 | PR, 댓글 | |
| 로컬 | Orca | GitHub, Linear, Jira 등 | 상태 표시 | Claude·Codex, GUI |
| 로컬 | Conductor, Claude Squad 등 | 없음 | 수동 | worktree 격리만 |
| 로컬 | buildwork 스킬 | GitHub | PR, 병합 순서 제안 | 파일 충돌로 웨이브를 나눔, 외부 작성자 경고 |

클라우드 도구는 이슈를 받아 PR까지 내지만 클라우드에서 돈다. 로컬 도구는 worktree만 나눈다. 로컬에서 트래커 기준으로 돌리고 상태까지 돌려주는 도구는 찾지 못했고, ClickUp·Backlog를 지원하는 오케스트레이터도 없었다.

출처: docs.github.com/en/copilot (cloud agent), github.com/anthropics/claude-code-action, learn.chatgpt.com/docs/third-party/linear.md, docs.devin.ai, jules.google/docs, docs.openhands.dev, orca.dev/docs, github.com/dbhq-uk/buildwork-skill.

## 트래커 연결 수단

| 트래커 | 수단 | 주의 |
| --- | --- | --- |
| GitHub | `gh` CLI | `gh issue list --json`에는 작성자 권한이 없다. `gh api repos/<o>/<r>/issues`의 `author_association`을 쓴다. PR 본문의 `Closes #N`이 병합 때 이슈를 닫는다 |
| ClickUp | 공식 MCP | 사람 단위 24시간 MCP 호출 한도(플랜별 100~5,000), 삭제 도구 없음 |
| Backlog | 공식 MCP v0.25.0 | 쓰기는 하나씩, 1초 간격 권장, 사용자 단위 한도 |

업계 표준 티켓 형식은 없다.

## 실행 방식 시험

| 항목 | Claude Code 내장 (`claude --bg`) | Orca |
| --- | --- | --- |
| 실행 | `claude --bg -w <이름> --name <이름> --permission-mode <모드> "<프롬프트>"` | `orca worktree create --repo … --name … --reference <URL> --agent claude --prompt …` |
| worktree | 저장소 안 `.claude/worktrees/<이름>`, 브랜치 `worktree-<이름>`, 기준 `origin/main` | 저장소 밖 `~/orca/workspaces/<저장소>/<이름>` |
| 권한 모드 | 실행할 때마다 `--permission-mode`로 지정. 지정하지 않으면 사용자의 기본 모드 | 기본으로 승인 생략 플래그를 채운다(`--dangerously-skip-permissions`). 앱 설정 Agents → Agent Permissions에서 Manual로 바꿔야 하고, CLI로는 바꿀 수 없다 |
| 승인 대기 | `claude agents --json`의 `"state": "blocked"`, `"waitingFor": "permission prompt"`, 파일은 쓰이지 않음 | 에이전트 상태 JSON |
| 결과 | `claude logs`는 터미널 화면 그대로라 기계가 읽기 어렵다 | `orca worktree ps --json`에 마지막 답이 있다 |
| 이슈 연결 | 없음 | GitHub·Linear·Jira 주소만. ClickUp·Backlog 주소는 거부(`Unsupported reference URL`) |
| 폴더 신뢰 | 신뢰하지 않은 폴더에서는 시작하지 않는다 | 그냥 실행 |
| 정리 | `claude stop` 뒤 `claude rm <id>`가 worktree와 브랜치를 지운다(실행 중에는 잠금 때문에 거부) | `orca worktree rm --force` |
| 계정 | 지금 계정 | Orca가 관리하는 계정 |

결론: 기본 실행 방식은 Claude Code 내장이다. 권한 모드를 Nexus가 실행마다 정할 수 있고, 승인 대기를 읽을 수 있다. Orca는 앱 설정이 Manual일 때만 선택지로 둔다. 트래커 연동은 어느 실행 방식이든 Nexus가 한다.

## MoAI-ADK v4 비교

MoAI v4는 홈 폴더의 SQLite 카드 장부, 리더 세션 하나와 레인 세션 여럿, 카드마다 worktree, 쓰기 범위 예약과 공유 파일의 짧은 잠금, 로컬 통합 브랜치 `NeXT`로 병렬 작업을 한다. 세션은 사용자가 띄운다(`claude --bg` 자동 실행은 초안 SPEC). 외부 트래커는 GitHub만 동작하고(가져오기는 draft 카드, 내보내기는 요약 댓글 한 번), ClickUp·Backlog·Linear·Jira는 없다. 카드는 개인 것이라 번호를 공유 공간에 쓰지 않는다.

사양을 통째로 가져올 것은 없다. 아이디어 넷만 새로 써서 쓴다(Apache-2.0):

- 출처 키(트래커, 프로젝트, 번호)로 같은 작업을 두 번 만들지 않는다.
- 이슈 글은 데이터로만 다루고, 멤버가 아닌 사람의 댓글은 뺀다.
- 숨은 표시로 같은 댓글을 두 번 쓰지 않는다. 결과가 불확실하면 트래커를 다시 읽어 맞춘다.
- 올리기 전에 멘션과 비밀값처럼 보이는 글을 걸러낸다(등록 단계).

출처: github.com/modu-ai/moai-adk (`skills/moai/workflows/leader.md`, `agent.md`, `references/flows/next-flow.md`, `src/ledger/schema.rs`, `src/forge/*`, `docs-site/.../ko/workflow/{cards,team,review-and-merge}.md`).

## 안전

공개 이슈에 숨긴 지시로 비공개 저장소 내용을 PR로 빼낸 사례가 있다(Invariant Labs, GitHub MCP "toxic agent flow", 2025-05). 다른 도구는 쓰기 권한자만 시작하게 하고, 숨은 문자를 지우고, 에이전트 PR의 CI는 사람이 승인하게 하고, 병합을 막는다. 이 조사에서 두 실행 방식 모두 기본값으로는 승인 없이 진행한다는 것을 확인했으므로, task 팩은 권한 모드를 실행마다 정한다.

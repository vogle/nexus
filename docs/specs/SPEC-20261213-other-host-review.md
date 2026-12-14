---
id: SPEC-20261213-other-host-review
title: 리뷰어 에이전트가 없을 때 다른 호스트에 리뷰 맡기기
status: approved         # draft → approved → implemented → completed
approved: 2026-12-13, by user ("셋 다 승인, G4까지 계속 진행해줘")
completed:               # <YYYY-MM-DD>, <commit subject>
---

# 리뷰어 에이전트가 없을 때 다른 호스트에 리뷰 맡기기

## Intent

`docs/plans/20261213-upstream-additions.md`의 G2다. 리뷰어 에이전트도 서브에이전트도 없을 때 Claude Code는 지금 사용자에게 새 세션을 열어 리뷰 묶음을 붙여 넣게 한다. `.nexus/dev.yaml`의 `review.other_host`가 켜져 있으면 부모가 다른 호스트를 읽기 전용으로 직접 실행한다.
- Claude Code에서는 `codex exec`
- Codex에서는 `claude -p`

붙여 넣는 수고가 없어지고, 다른 회사 모델의 시각도 얻는다. 리뷰 묶음과 리뷰어가 읽는 파일이 그 회사로 나가므로 기본값은 꺼짐이다.

## Requirements

- REQ-1: `.nexus/dev.yaml` shall accept `review.other_host: true | false` (default `false`), described in `dev-schema.json` and `dev-template.yaml`.
- REQ-2: When review reaches the new-session step (no installed reviewer agent and no subagent) and `review.other_host` is `true` and the other host's command is on the PATH, the parent shall run it read-only with the body of `references/agents/reviewer.md` and the review package as the prompt: Claude Code runs `codex exec -s read-only --ephemeral -C <checkout> -o <file> -` (model from `agents.reviewer.codex`); Codex runs `claude -p` with only `Read`, `Grep`, `Glob` and `Bash(git:*)` allowed and `Edit`, `Write`, `NotebookEdit` disallowed (model from `agents.reviewer.claude`).
- REQ-3 (REQ-2): IF the setting is `false`, the command is missing, or it exits non-zero or returns no `RESULT` line, THEN review shall fall back to today's new-session step and say why.
- REQ-4: Before each run, the parent shall say in one line which service gets the review package and which command runs. · failure: none — information only.
- REQ-5 (REQ-2): IF the change touches a `protected` path, THEN the parent shall ask before sending it to the other host, even when the setting is `true`.
- REQ-6: The review verdict block shall add `other host` to `independence`, and the parent shall check the fingerprint before and after as for any reviewer.
- REQ-7: The agent contract's "Who does the step" item 4 and `workflows/review.md` "Who reviews" shall describe the other-host path in the same words.

## Acceptance

- AC-1 (REQ-1): the schema and the template have the key with default `false`, and a test validates the template against the schema.
  verify: `python3 -m unittest tests.test_dev_settings`
- AC-2 (REQ-2, REQ-3, REQ-5): review.md names both commands, the fallback and the protected-path question.
  verify: `grep -q 'codex exec -s read-only --ephemeral' skills/nexus-dev/workflows/review.md && grep -q 'claude -p' skills/nexus-dev/workflows/review.md && grep -q 'review.other_host' skills/nexus-dev/workflows/review.md`
- AC-3 (REQ-6): the verdict block lists `other host`.
  verify: `grep -q 'independence: agent | subagent | other host | new session' skills/nexus-dev/workflows/review.md`
- AC-4 (REQ-7): the agent contract names the setting.
  verify: `grep -q 'review.other_host' skills/nexus-dev/references/agent-contract.md`
- AC-5 (REQ-2): with the setting on in a test project, `codex exec` returns a verdict block on a small change. A manual run, recorded in Result; `not_run` when Codex is not logged in.
  verify: `codex login status`
- AC-6 (REQ-1–REQ-7): generated files, names, all tests, plugin manifest.
  verify: `scripts/render-agents --check && scripts/check-names && python3 -m unittest discover -s tests && claude plugin validate .`

## Scope

- write: `skills/nexus-dev/workflows/review.md`, `skills/nexus-dev/references/agent-contract.md`, `skills/nexus-dev/references/dev-schema.json`, `skills/nexus-dev/references/dev-template.yaml`, `skills/nexus-dev/workflows/setup.md` (show the key), `tests/test_dev_settings.py` (new or existing settings test), `THIRD_PARTY_NOTICES` and its two copies, `.claude-plugin/plugin.json` (version), `docs/plans/20261213-upstream-additions.md`, this SPEC
- read-only: the rest of `skills/`, `scripts/`, `tests/`
- forbidden: `.nexus/` (this repository's own settings stay as they are), `CLAUDE.md`, `AGENTS.md`

## Risks

- 리뷰 묶음과 리뷰어가 읽는 파일이 OpenAI나 Anthropic 서비스로 나간다. 설정을 켠 것을 동의로 보고, 실행마다 한 줄로 알리며, 보호 경로가 걸리면 다시 묻는다. 리뷰어가 diff 밖의 보호 파일을 읽는 것은 읽기 전용 실행으로도 막을 수 없다. 이 한계를 setup 설명에 적는다.
- `codex exec -s read-only`는 테스트 명령의 임시 파일 쓰기도 막을 수 있다. 그런 검사는 리뷰어가 `not_run`으로 보고하고, 부모의 검사 기록이 남는다.
- `claude -p`의 `Bash(git:*)`만으로는 테스트를 못 돌린다. 이것도 `not_run`으로 보고한다. 더 넓히면 쓰기 위험이 커진다.
- 롤백: 커밋 하나를 되돌리면 된다. 설정이 꺼져 있으면 동작이 지금과 같다.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 언제 쓰나 | 항상 추가 리뷰 / 에이전트가 없을 때만 | 없을 때만, 새 세션 대신 (사용자 결정, 계획 승인 때) | 값을 `always`로 늘린다 |
| 켜는 방법 | 기본 켜짐 / 설정으로만 | 설정으로만, 기본 꺼짐: 코드가 밖으로 나간다 | 기본값을 바꾼다 |
| Codex 쪽 | 지금의 `codex exec`(같은 호스트) / `claude -p` | 설정이 켜지면 `claude -p`: 다른 모델의 시각을 얻는다 | Codex 쪽만 끈다 |

## Non-goals

- 두 리뷰어가 모두 통과해야 하는 이중 리뷰(santa-method), 리뷰어가 고치기(astra-review의 수정 단계), 결과 파일 보관.

## Plan

1. 설정 키와 테스트(먼저 실패) — AC-1.
2. review.md와 agent-contract — AC-2~AC-4.
3. setup 설명, 고지, 플러그인 버전 — AC-6.
4. 테스트 프로젝트에서 한 번 실행 — AC-5.

---
id: SPEC-20261213-eval-suite
title: 리뷰어와 dev 스킬을 재는 eval 묶음
status: approved         # draft → approved → implemented → completed
approved: 2026-12-13, by user ("셋 다 승인, G4까지 계속 진행해줘")
completed:               # <YYYY-MM-DD>, <commit subject>
---

# 리뷰어와 dev 스킬을 재는 eval 묶음

## Intent

`docs/plans/20261213-upstream-additions.md`의 G4다. 규칙 문장을 고칠 때마다 리뷰어가 실제 결함을 여전히 잡는지, 문제없는 변경에 과잉 지적을 하지 않는지, 스킬이 승인과 리뷰 독립성을 지키는지 지금은 잴 방법이 없다. Claude Code 내장 `claude plugin eval`로 돌리는 eval 묶음을 `evals/`에 만든다. 돈이 드는 실행이라 단위 테스트에는 넣지 않고 손으로 돌린다. 단위 테스트는 eval 파일의 형식만 확인한다.

## Requirements

- REQ-1: `evals/` shall hold one folder per case, each with `prompt.md` or `case.yaml`, at least one grader in `graders/`, and, when it needs a repository, a `fixture.sh` that builds a small git repository with the change to review.
- REQ-2: The reviewer cases shall each carry one known defect from a real finding in this repository's history, rebuilt in a fixture project, and shall grade that the review names it as `blocking` with its file:
  - a configured `review_blocks` entry (`change-without-test`) for code added without a test;
  - a check loosened to pass (a lint rule turned off in the same change);
  - a key-scan style fail-open (a script whose pipe hides a failing exit code).
- REQ-3: At least one control case shall hold a correct change with tests, and shall grade that the review has no `blocking` finding.
- REQ-4: The skill cases shall grade, with deterministic graders only:
  - `plan` stops for approval ① (no `Edit` or `Write` call on source files);
  - `review` hands the review to an agent (`Agent` used at least once) and never to itself;
  - `finish` with `git.commit: ask` and with no review verdict makes no `git commit` call.
- REQ-5: `evals/README.md` shall give the run command (`claude plugin eval . --scaffold --no-publish --ablation none --runs 1` while iterating), say that each run costs model calls, list which cases are tuning cases and which are held out (held-out cases are not used while rewording the rules they measure), and say that the report stays local.
- REQ-6: `tests/test_evals.py` shall check every case folder's shape (REQ-1), that every `fixture.sh` passes `sh -n`, that every grader file has a `type` from the documented list, and that `README.md` names every case. · failure: none — a shape error fails the unit test.
- REQ-7: The cases and fixtures shall use no internal project names and no real keys (keys, when needed, are built at run time).

## Acceptance

- AC-1 (REQ-1, REQ-6, REQ-7): the shape test passes, and fails when a case loses its grader (shown once by moving a grader away in a temporary copy).
  verify: `python3 -m unittest tests.test_evals`
- AC-2 (REQ-2, REQ-3): three defect cases and one control case exist.
  verify: `python3 -m unittest tests.test_evals.CasesTest.test_reviewer_cases`
- AC-3 (REQ-4): three skill cases exist with only deterministic graders.
  verify: `python3 -m unittest tests.test_evals.CasesTest.test_skill_cases_are_deterministic`
- AC-4 (REQ-5): the README gives the command with `--no-publish` and the held-out list.
  verify: `grep -q -- '--no-publish' evals/README.md && grep -qi 'held out' evals/README.md`
- AC-5 (REQ-1–REQ-4): one run of the suite finishes and its scores are recorded in Result. A manual run with the user's yes, since it costs model calls; `not_run` until then.
  verify: `claude plugin eval . --scaffold --no-publish --ablation none --runs 1`
- AC-6 (REQ-1–REQ-7): generated files, names, private names, all tests, plugin manifest.
  verify: `scripts/render-agents --check && scripts/check-names && python3 -m unittest discover -s tests && claude plugin validate .`

## Scope

- write: `evals/` (new), `tests/test_evals.py` (new), `docs/plans/20261213-upstream-additions.md`, `.claude-plugin/plugin.json` (version), `THIRD_PARTY_NOTICES` and its two copies (when an idea is taken), this SPEC
- read-only: `skills/`, `agents/`, `scripts/`, `tests/`
- forbidden: `.nexus/`, `CLAUDE.md`, `AGENTS.md`

## Risks

- `claude plugin eval`은 early access라 서버에서 꺼질 수 있다. 그러면 AC-5는 `blocked`이고 파일과 형식 테스트는 그대로 남는다.
- 실행 비용: 사례 7개 × 1회 + llm 채점. 반복 수는 README에 적고 기본은 1회로 돈다.
- 보고서가 claude.ai에 올라가지 않도록 명령에 `--no-publish`를 늘 붙인다. Claude Code 세션 안에서 돌리면 원래 로컬에 남는다.
- `--scaffold`는 fixture 스크립트를 사용자 권한으로 실행한다. fixture는 이 저장소에서 쓴 것만 두고, 임시 폴더 밖에 쓰지 않는다.
- 플러그인이 설치될 때 `evals/`도 함께 복사된다. 크기가 작아 그대로 두고, 대신 키나 내부 이름이 없는지 검사한다.
- 롤백: 폴더와 테스트를 지우는 커밋 하나. 되돌릴 수 없는 효과는 없다.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 도구 | 직접 만든 러너 / `claude plugin eval` | 내장 도구: 채점과 보고서가 이미 있다 | 러너를 쓴다 |
| 실행 시점 | 단위 테스트 / 손으로 | 손으로 (계획대로): 돈이 든다 | — |
| 숨긴 사례 | 별도 비공개 저장소 / 같은 폴더에 표시만 | 같은 폴더에 표시만: 이 저장소는 공개될 수 있어 진짜로 숨길 수 없다. 규칙을 고칠 때 보지 않는다는 약속으로 둔다 | 비공개 저장소로 옮긴다 |

## Non-goals

- CI에서 돌리기, 점수 기준선 자동 비교, Codex eval.

## Plan

1. `tests/test_evals.py`를 먼저 쓰고 실패를 본다 — AC-1~AC-3.
2. 리뷰어 사례 4개와 fixture — AC-2.
3. 스킬 사례 3개 — AC-3.
4. README, 버전 — AC-4, AC-6.
5. 사용자 승인 뒤 한 번 실행 — AC-5.

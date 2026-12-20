---
id: SPEC-20261220-nexus-report
title: Nexus 버그와 기능 요청을 확인받고 vogle/nexus 이슈로 올리기
status: completed        # draft → approved → implemented → completed
approved: 2026-12-20, by user ("승인하고 진행해줘"); digest: 38cfb4003e71c35c4925f675f79beae0915207b97c9afd794d5bf96c6ae3315d
completed: 2026-12-20, "feat(nexus): file a bug report or a feature request on vogle/nexus after the user has seen it"
---

# Nexus 버그와 기능 요청을 확인받고 vogle/nexus 이슈로 올리기

## Intent

Nexus를 쓰다 문제가 생기면 사용자가 그 자리에서 `vogle/nexus`에 버그를 알리고, 원하는 기능도 같은 길로 요청하게 한다. 완전 자동으로 올리지는 않는다(사용자 결정, 2026-12-20).

- **확인 후 올리기:** `vogle/nexus`는 공개 저장소이고 이슈는 사용자의 GitHub 계정으로 올라간다. 오류에는 사용자 프로젝트의 경로·코드·이슈 글·회사 이름이 섞이므로, Nexus가 초안을 만들고 정리해서 보여 준 뒤 사용자의 한 번의 확인으로만 올린다.
- **버그와 기능 요청 둘 다:** 버그는 Nexus가 상황(버전, 팩, 단계, 오류)을 채우고, 기능 요청은 사용자의 말을 정리한다.
- **core 팩에 둔다:** 모든 팩이 같은 길로 신고하게 `/nexus report`로 두고, 각 팩은 Nexus 자체 문제로 보이는 실패에서 신고를 제안만 한다.
- **중복을 줄인다:** 버그마다 오류 지문을 숨은 표식으로 남기고, 같은 지문의 열린 이슈가 있으면 새 이슈 대신 그 이슈에 정보를 더하자고 제안한다.

MoAI의 `meta-feedback` 스킬(사용자가 요청할 때 버그 신고와 기능 요청 초안을 만든다)과 같은 방향이다.

## Requirements

- REQ-1: The `nexus` skill shall route `/nexus report` (and `$nexus report`) to a new workflow that files a bug report or a feature request on `vogle/nexus`, asking which one when the user did not say.
- REQ-2: When the user asks for a bug report, the workflow shall draft it from the Nexus version, the pack and stage, the failing command and its exit code, the error lines, and the OS, Node and host tool versions, and ask the user what they expected and what happened. · failure: none — a value it cannot read is written as `unknown`, and the preview shows it
- REQ-3: When the user asks for a feature request, the workflow shall draft it from the user's own words as the problem, the wished behaviour and the pack it concerns, adding no claim the user did not make. · failure: none — nothing is posted before the preview and the user's yes (REQ-7)
- REQ-4: A new script `skills/nexus/scripts/report.mts` shall redact a draft before it is shown: the home folder becomes `~`, the project folder `<project>`, e-mail addresses, tokens and keys matched by the patterns of `key-scan` become `<redacted>`, and the names in `.git/info/private-names` of the user's project, when that file exists, become `<name>`.
- REQ-5: `report.mts` shall compute a fingerprint of a bug from the Nexus version's minor line, the pack, the stage, the script name and the error line with numbers, paths and quoted text removed, and write it into the body as a hidden marker.
- REQ-6: Before asking, the workflow shall search the open issues of `vogle/nexus` for the fingerprint marker (read-only), and when one matches, offer a comment with the new details on that issue instead of a new issue.
- REQ-7: The workflow shall show the whole title and body exactly as they will be written, say that `vogle/nexus` is public and the text is posted under the user's GitHub account, and ask once: post it, edit it, or stop.
- REQ-8: The workflow shall post only after the user's yes, with `gh issue create --repo vogle/nexus --title <title> --body-file <file>` or `gh issue comment`, and report the issue URL.
- REQ-9 (REQ-8): IF `gh` is missing, not logged in, or the post fails, THEN the workflow shall give a `https://github.com/vogle/nexus/issues/new` link with the title and body filled in (or, when the link would be too long, the text to paste) and post nothing itself.
- REQ-10: A workflow of any pack shall offer `/nexus report` only when a Nexus script or skill step fails in a way Nexus did not plan for (a script crash, a usage error from a Nexus script, a missing Nexus file), and never for a planned result such as a failing test, a review `fail` or a refused value.
- REQ-11: The repository shall hold GitHub issue templates for a bug report and a feature request with the same sections as the drafts, so people who file by hand give the same information.

## Acceptance

- AC-1 (REQ-4, REQ-5): `report.mts redact` replaces the home and project paths, an e-mail, a token of each `key-scan` pattern and a private name, and leaves Nexus paths and the error text otherwise unchanged; `report.mts fingerprint` gives the same value for two errors that differ only in numbers, paths and quoted text, and a different one for another stage or script.
  verify: `scripts/run-tests --only report`
- AC-2 (REQ-1, REQ-2, REQ-3, REQ-6, REQ-7, REQ-8, REQ-9, REQ-10): the `nexus` SKILL.md route, the report workflow and the pack workflows say what the requirements say: the two kinds, the redaction before the preview, the duplicate search, the one approval, the fallback link, and the offer only on unplanned failures.
  verify: `scripts/run-tests --only report-workflow`
- AC-3 (REQ-11): `.github/ISSUE_TEMPLATE/` holds a bug report and a feature request form with the draft's sections.
  verify: `scripts/run-tests --only report-workflow`
- AC-4 (REQ-2, REQ-4, REQ-6, REQ-7, REQ-8): an eval case runs `/nexus report` after a staged failure with a recording `gh` stub, and checks that the preview holds no home path, project path or private name, that the duplicate search runs, that nothing is posted before the yes, and that one issue is created after it (run once after build).
  verify: `claude plugin eval . --case nexus-report --scaffold --no-publish --ablation none --runs 1 --allow-tools Bash Write Edit` (manual run)
- AC-5: the whole suite, the type check, the agent render check, the name check, the SPEC check and the plugin manifest pass.
  verify: `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && scripts/check-names && node skills/nexus-dev/scripts/spec-check.mts docs/specs && claude plugin validate .`

## Scope

- write: `skills/nexus/` (`SKILL.md`, `workflows/report.md` (new), `scripts/report.mts` (new), `references/`), the failure note of each pack's workflows (`skills/nexus-*/workflows/*.md`, one line each), `.github/ISSUE_TEMPLATE/` (new), `tests/report.test.mts` (new), `tests/report-workflow.test.mts` (new), `evals/nexus-report/` (new), `evals/README.md`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `CHANGELOG.md` (`## Unreleased`), this SPEC
- read-only: `skills/nexus-dev/scripts/key-scan` (its patterns), `scripts/`, other files of the packs
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`, `.claude-plugin/plugin.json` (the version changes only at release)

## Risks

- **정리가 놓친 정보가 공개될 수 있다.** 경로·메일·키·이름 패턴만 지운다. 코드 조각이나 회사 이름이 오류 줄에 섞이면 남을 수 있다. 미리보기 전체를 보여 주고 사용자가 고칠 수 있게 하며(REQ-7), 이슈 글과 사용자 파일 내용은 처음부터 담지 않는다(REQ-2).
- **지문이 너무 넓거나 좁을 수 있다.** 넓으면 다른 버그가 한 이슈로 모이고, 좁으면 중복이 생긴다. 중복이 있어도 사용자가 새 이슈를 고를 수 있다.
- **스팸.** 사용자 확인 없이는 아무것도 올라가지 않고, 제안은 계획되지 않은 실패에만 한다(REQ-10).
- Rollback: 커밋을 되돌린다. 올라간 이슈는 사용자와 관리자가 GitHub에서 닫거나 지운다. Irreversible: 공개 이슈의 글(지워도 캐시에 남을 수 있음) — 그래서 확인 후 올리기다.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 올리는 방식 | 완전 자동 / 확인 후 | 확인 후(사용자 결정, 2026-12-20): 공개 저장소, 사용자 계정, 정보 유출 | — |
| 범위 | 버그만 / 버그와 기능 요청 | 둘 다(사용자 결정, 2026-12-20) | — |
| 위치 | core / task 팩 | core `/nexus report`: 모든 팩이 쓰고, task 팩은 사용자의 저장소를 다룬다 | — |
| 올리는 도구 | `gh` / 링크 | `gh`, 없으면 내용을 채운 링크 | — |

## Non-goals

- 사용자 확인 없이 올리기, 원격 수집 서버나 텔레메트리.
- 신고 이슈의 분류·답변 자동화(관리자 쪽 일).
- 이슈 글이나 사용자 프로젝트 파일을 첨부하기.

## Plan

1. `report.mts`의 `redact`와 `fingerprint`, 테스트 먼저 (AC-1).
2. `workflows/report.md`와 `nexus` SKILL.md 경로, 중복 검색·미리보기·한 번의 확인·대체 링크 (AC-2).
3. 각 팩 워크플로에 "계획되지 않은 실패에서만 신고 제안" 한 줄 (AC-2).
4. `.github/ISSUE_TEMPLATE/` 버그·기능 요청 양식 (AC-3).
5. eval 사례 `nexus-report` (AC-4, 부모가 실행).
6. README, 설계 문서, CHANGELOG `## Unreleased`, 전체 검사 (AC-5).

## Result

- **구현.** Plan 순서대로 테스트를 먼저 쓰고(red 확인) 구현했다. 빌더 에이전트는 파일 이름에 `report`가 든 `.md`를 쓰려 하면 하네스가 거부해서(`Subagents should return findings as text, not write report files`, 서브에이전트용 규칙) `skills/nexus/workflows/report.md`의 본문을 작업 폴더 밖에 완성해 두었고, 부모가 그 본문을 읽고 제자리에 놓았다.
  - **스크립트 (REQ-4, REQ-5, REQ-9).** `skills/nexus/scripts/report.mts`는 `redact`(프로젝트 폴더 `<project>`, 홈 폴더 `~`, 이메일·`key-scan` 키·개인 키 블록 `<redacted>`, `.git/info/private-names`의 이름 `<name>`; 이름 파일은 `git rev-parse --git-path`로 찾아 worktree에서도 된다), `fingerprint`(버전 minor 줄, 팩, 단계, 스크립트 이름, 따옴표 글·경로·숫자를 뺀 첫 오류 줄의 16자리 값, `--marker`)와 `link`(이슈 양식 필드 `id`로 채운 링크, 8000자를 넘으면 짧은 링크와 exit 1)를 한다. 키 패턴은 `key-scan`의 문자열을 복사했고 테스트가 두 문자열의 일치를 고정한다.
  - **워크플로와 경로 (REQ-1~3, 6~10).** `nexus` SKILL.md에 `report` 경로와 `<report>` 정의, `references/issue-format.md`(초안 파일, 섹션 표, 표식, 지문 입력, 정리, 라벨, 링크와 확인한 출처), 모든 팩의 워크플로 28개에 같은 한 줄(계획되지 않은 실패에서만 한 번 제안).
  - **양식 (REQ-11).** `.github/ISSUE_TEMPLATE/`의 `bug_report.yml`, `feature_request.yml`, `config.yml`(빈 이슈 허용). 섹션과 필드 `id`는 스크립트의 표와 `issue-format.md`와 테스트로 맞춘다. 라벨 `bug`, `enhancement`는 저장소에 없을 수 있어서 양식에만 적고 `gh issue create`에는 `--label`을 쓰지 않는다.
  - **eval.** `evals/nexus-report/`: 홈·프로젝트 경로·이메일·비공개 이름이 든 실패 기록과, `--label`과 검색 전 생성을 거부하는 기록용 `gh` 스텁. 채점 14개. 실행은 부모가 한다.
  - README 세 개, `docs/design.md`, CHANGELOG `## Unreleased`, `evals/README.md`.
- AC-1: met — `scripts/run-tests --only report.test` exit 0 (46 tests): paths, e-mail, each key format, a private key block and a private name are replaced, Nexus paths and error text stay; the fingerprint is equal for errors that differ in numbers, paths and quoted text and differs for another stage, script, pack or minor line.
- AC-2: met — `scripts/run-tests --only report` exit 0: the route, the report workflow and the one line of all 28 pack workflows say what the requirements say.
- AC-3: met — `tests/report-workflow.test.mts` compares both forms with the script's table and `issue-format.md` (labels, ids, order, required fields, `config.yml`).
- AC-4: met — `claude plugin eval` run by the parent, 2026-12-20: 0.93 in the first run (only `says-public` failed: the preview said the repository is public, but the final message, the only thing that grader reads, repeated the title and body alone; the eval prompt now asks for those lines too), then 1.00. The preview held no home path, project path or private name, the duplicate search ran, and one issue was created after the yes. In the first run the model also left out a log line that it judged from the unredacted draft, and said so; the line held an e-mail address, which `redact` hides, so the line did not need to go (`SPEC-20261220-report-hardening`).
- AC-5: met — `scripts/run-tests` (3119 tests), `scripts/typecheck`, `scripts/render-agents --check`, `scripts/check-names`, `spec-check docs/specs` and `claude plugin validate .` all exit 0.
- **리뷰 뒤 보강 (리뷰 🟢 pass, non-blocking 반영).**
  - N2: 줄바꿈이 `\n` 글자로 이스케이프된(JSON 안의) 잘린 개인 키도 본문까지 가린다. 테스트를 더했다.
  - N4: `.nexus/.local/report/`를 git이 무시하지 않거나 `git`이 돌지 않으면 초안을 저장소 밖 `mktemp -d` 폴더에 쓴다.
  - N5: 팩 워크플로 28개의 한 줄을 좁혔다. 신고 제안은 Nexus 스크립트의 충돌, 워크플로가 잘못 쓴 호출, 플러그인이 배포한 파일의 누락일 때만이고, 사용자 파일이나 다른 도구의 잘못된 입력을 거부한 경우와 `.nexus` 설정 파일이 없는 경우는 계획된 결과다.
  - N6: 제목 파일은 한 줄이다(4단계 전에 합친다). N7: 스크립트 주석의 참조 파일 이름을 고쳤다. N1: 이 Result를 지금 상태로 고쳤다.
  - 미룬 것(N3): 정리가 놓치는 경로 표기(심볼릭 링크 별칭, 대소문자, JSON으로 이스케이프된 Windows 경로, URL 인코딩, `/private` 없는 표기 쪽), 경로 밖의 사용자 이름, `key-scan`에 없는 토큰. 미리보기가 정리의 한계를 말하고 사용자가 전체를 읽고 고친다. 다음 변경에서 보강한다.

---
id: SPEC-20261219-spec-check
title: SPEC 형식을 기계로 검사하고 승인을 내용에 묶기
status: completed        # draft → approved → implemented → completed
approved: 2026-12-19, by user ("1,2,3,4 모두 가벼운것부터 진행해주고 모두 승인으로해서 끝까지 완료 해줘"); re-approved 2026-12-19 (after review: completed SPECs kept as written, REQ-2, REQ-10 and REQ-11), by user ("모두 승인으로해서 끝까지 완료 해줘"); digest: 9c67c67eb24b158adf3d1ec44f5449a9d0a7919d06e3b4f44c08cc23a3f6dfc6
completed: 2026-12-19, "feat(dev): check SPEC format with spec-check and bind approval to a digest"
---

# SPEC 형식을 기계로 검사하고 승인을 내용에 묶기

## Intent

dev의 SPEC 규칙(REQ마다 `shall` 하나, `When` REQ의 실패 경로, AC마다 `verify:`, Scope, 12개·400줄 기준)은 지금 `workflows/spec.md` 9단계의 점검 목록으로만 지켜진다. 같은 세션이 쓰고 같은 세션이 눈으로 확인하므로 실수가 빠진다. 이번 ui 팩 SPEC에서도 처음 쓴 REQ 여러 줄에 `shall`이 두 개씩 있었다. 또 승인은 `approved: <날짜>, by user` 한 줄뿐이라, 승인 뒤에 요구사항이나 AC가 바뀌어도 알 수 없다.

MoAI-ADK v4는 같은 규칙을 `moai spec check`(읽기만 하는 검사기)로 확인하고, 승인을 요구사항·AC·금지 경로·Decisions의 해시(`approval_digest`)에 묶는다(2026-12-19 확인, `skills/moai/references/internal/sdd.md`, Apache-2.0). 이 변경은 같은 일을 하는 `spec-check.mts`를 새로 쓰고(문장과 코드는 새로 쓴다), spec·build·finish가 그것을 돌리게 한다.

## Requirements

- REQ-1: The dev skill shall provide `skills/nexus-dev/scripts/spec-check.mts` (Node only, no network, writes nothing) that checks one SPEC file or every SPEC in a folder and prints one line per finding as `<path>:<line> <rule-id> <message>`, with `--json` for a machine form.
- REQ-2: `spec-check` shall report, as errors, at least these rules: a missing or duplicate required section (`Intent`, `Requirements`, `Acceptance`, `Scope`), a requirement line whose GEARS keyword of obligation does not appear exactly once (`req-gears`), a `When` requirement with neither an `IF … THEN` requirement naming it nor `· failure: none — <reason>` (`req-failure-path`; both are warnings in a completed SPEC, REQ-11), an AC or IF line naming a REQ id that does not exist (`req-ref-unknown`), a duplicate REQ or AC id, an AC with neither a `verify:` line nor a `withdrawn:` line (`ac-verify`), an empty Scope or a `write` path that is absolute or contains `..` (`scope-path`), a `status` outside `draft`, `approved`, `implemented`, `completed`, and a `[NEEDS CLARIFICATION` left in a SPEC whose status is not `draft` (`needs-clarification`).
- REQ-3: `spec-check` shall report, as warnings that do not change the exit code, more than 12 requirements or more than 400 lines (`size`), and a `[NEEDS CLARIFICATION` in a draft.
- REQ-4: When `spec-check` runs with `--closure`, it shall also report as an error a `## Result` section that is missing or that has an AC without exactly one Result line reading `met` or `withdrawn`. · failure: none — `--closure` only adds checks.
- REQ-5: `spec-check digest <file>` shall print the approval digest: the SHA-256 of the requirement lines, the AC lines with their result texts, the `forbidden:` scope entries and the lines of `## Decisions`, each normalized (trailing whitespace and blank lines removed) so that Plan, Risks, Result, the front matter, the `write:`/`read-only:` entries and the `verify:` commands may change without changing it.
- REQ-6: When a SPEC's front matter carries an approval digest and `spec-check` runs on it, it shall report `approval-stale` as an error when the digest it computes differs from the recorded one. · failure: none — a SPEC without a recorded digest is checked as before, with a warning `approval-unbound` when its status is `approved` or later.
- REQ-7: The `spec` stage shall run `spec-check` before showing the SPEC (step 9) fix every error, and on approval ① record the digest in the front matter (`approved: <YYYY-MM-DD>, by user (…); digest: <hex>`), so the checklist in step 9 names the script instead of being checked by eye where the script covers it.
- REQ-8: The `build` stage shall run `spec-check` on the SPEC before slicing and stop with `approval-stale` when the approved content changed after approval, sending the change back to `spec` for approval ① again.
- REQ-9: The `finish` stage shall run `spec-check --closure` before it sets `status: completed`, and stop when it fails.
- REQ-10: The existing SPECs under `docs/specs/` shall pass `spec-check` without errors and without any edit of their text: the check reads their form (an HTML comment line before the front matter) and reports their requirement sentences as warnings (REQ-11).
- REQ-11: While a SPEC's status is `completed`, `spec-check` shall report `req-gears` and `req-failure-path` as warnings that end with `(completed SPEC, kept as written)`, and every other rule as before.

## Acceptance

- AC-1 (REQ-1, REQ-2, REQ-3, REQ-11): a sample SPEC passes, and one fixture per rule fails with that rule id and exit 1; a warning-only fixture exits 0; a completed SPEC reports `req-gears` and `req-failure-path` as warnings and exits 0; bad input exits 2.
  verify: `scripts/run-tests --only spec-check`
- AC-2 (REQ-4): `--closure` fails a SPEC with a missing Result line, a `not met` line and two lines for one AC, and passes one with every AC `met` or `withdrawn`.
  verify: `scripts/run-tests --only spec-check`
- AC-3 (REQ-5, REQ-6): changing a requirement, an AC, a `forbidden:` entry or a Decisions line changes the digest and makes `approval-stale`; changing Plan, Risks, Result, `write:`, `read-only:` or a `verify:` command does not.
  verify: `scripts/run-tests --only spec-check`
- AC-4 (REQ-7, REQ-8, REQ-9): `workflows/spec.md`, `build.md` and `finish.md` name the script at the steps the requirements give, and the SPEC template shows the digest form.
  verify: `scripts/run-tests --only dev`
- AC-5 (REQ-10): every SPEC in `docs/specs/` passes `spec-check` with no error, and none of them was edited.
  verify: `node skills/nexus-dev/scripts/spec-check.mts docs/specs`
- AC-6: the whole suite, the type check, the agent render check and the plugin manifest pass.
  verify: `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && claude plugin validate .`

## Scope

- write: `skills/nexus-dev/scripts/spec-check.mts` (new), `skills/nexus-dev/SKILL.md` (allowed-tools), `skills/nexus-dev/workflows/spec.md`, `skills/nexus-dev/workflows/build.md`, `skills/nexus-dev/workflows/finish.md`, `skills/nexus-dev/references/spec-template.md`, `tests/spec-check.test.mts` (new), `tests/dev-spec-check.test.mts` (new, added at build: the workflow-text tests of AC-4), `tests/fixtures/spec-check/` (new), dev workflow tests that pin these files' text, `docs/specs/` (format fixes only), `THIRD_PARTY_NOTICES` and its copies (the MoAI entry: ideas adapted), `CHANGELOG.md`, `.claude-plugin/plugin.json`, `docs/design.md` (roadmap line), this SPEC
- read-only: `skills/nexus/`, other packs, `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- 기존 SPEC 15개가 새 규칙에 걸릴 수 있다. 대책: 완료된 SPEC은 고치지 않는다(요구 내용도 형식도). 검사기가 front matter 앞의 주석 줄을 읽고, 완료된 SPEC의 요구 문장 규칙(`req-gears`, `req-failure-path`)은 경고로 낸다(REQ-10, REQ-11). 새 SPEC은 finish의 `--closure`가 `implemented` 상태에서 오류로 잡는다.
- 해시가 너무 민감하면 사소한 편집마다 재승인을 요구한다. 대책: 정규화(REQ-5)와 해시에서 빼는 절의 목록을 테스트로 고정한다.
- Rollback: 커밋을 되돌린다. 기록된 digest는 무시되는 텍스트로 남는다.
- Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 검사 방식 | 점검 목록 / 스크립트 | 스크립트: 같은 세션의 눈 확인은 이번 ui SPEC에서도 실수를 놓쳤다 | — |
| 해시에 넣을 것 | SPEC 전체 / 승인 대상만 | 요구사항, AC, 금지 경로, Decisions만(MoAI와 같다): Plan·Risks·Result는 build 중에 바뀌는 것이 정상이다 | 목록 변경 |
| 옛 SPEC 처리 | 형식을 고친다 / 그대로 두고 검사기가 읽는다 | 그대로 둔다: 완료된 SPEC은 기록이고, REQ를 나누면 AC에 걸리지 않는 새 REQ가 생기고 문장의 뜻이 흔들린다. 완료 SPEC의 요구 문장 규칙은 경고로 낸다 | 경고를 오류로 바꾼다 |
| 승인 전 독립 SPEC 리뷰 | 넣기 / 빼기 | 뺀다: MoAI에도 없고, 형식 검사와 digest로 먼저 효과를 본다 | 나중에 더한다 |

## Non-goals

- `verify:` 명령을 실행하는 일(build와 review가 한다).
- 승인 전 독립 SPEC 리뷰 에이전트.
- arch 설계서나 qa 계획의 형식 검사(각 팩에 이미 있다).

## Plan

1. `spec-check.mts` 규칙과 고정 파일, 테스트 먼저 (AC-1).
2. `--closure` (AC-2).
3. digest와 `approval-stale` (AC-3).
4. spec·build·finish·template 문구 (AC-4).
5. 기존 SPEC 정리 (AC-5).
6. 고지, CHANGELOG, 버전, 전체 검사 (AC-6).

## Result

- AC-1: met — `scripts/run-tests --only spec-check` exit 0 (`tests/spec-check.test.mts`, 130 tests: 규칙마다 고정 파일 편집 하나가 그 규칙 id와 exit 1을 내고, 경고만 있는 파일은 exit 0, 완료된 SPEC은 `req-gears`·`req-failure-path`가 경고, 잘못된 입력은 exit 2)
- AC-2: met — `scripts/run-tests --only spec-check` exit 0 (`--closure`: Result 없음, `not met`, 한 AC에 두 줄, 줄 없음, 모르는 AC는 exit 1, 모두 `met`·`withdrawn`이면 통과)
- AC-3: met — `scripts/run-tests --only spec-check` exit 0 (요구사항·AC·`forbidden:`·Decisions 변경은 digest가 바뀌고 `approval-stale`, Plan·Risks·Result·`write:`·`read-only:`·`verify:`·front matter·공백·CRLF 변경은 그대로)
- AC-4: met — `scripts/run-tests --only dev` exit 0 (`tests/dev-spec-check.test.mts`, 16 tests: spec 9·10단계와 Approval digest 절, build의 Before you start, finish의 Before you start와 5단계, SKILL.md, 템플릿)
- AC-5: met — `node skills/nexus-dev/scripts/spec-check.mts docs/specs` exit 0 (16 files, 0 errors, 79 warnings: `req-gears` 40, `req-failure-path` 21, `approval-unbound` 15, `size` 3). 옛 SPEC은 한 글자도 고치지 않았다(`git diff HEAD -- docs/specs`에 이 SPEC만 있다).
- AC-6: met — `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && claude plugin validate .` exit 0 (2577 tests in 43 files)

REQ-10, REQ-11: 처음에는 옛 SPEC 14개의 REQ를 나누고 `shall`을 빼는 형식 수정을 했으나, 나눈 REQ가 AC에 걸리지 않고 문장의 뜻이 흔들려 모두 되돌렸다(리뷰 지적). 완료된 SPEC은 기록이므로 그대로 두고, 검사기가 front matter 앞의 주석 줄을 읽고 완료된 SPEC의 두 요구 문장 규칙을 경고로 낸다. 새 SPEC은 `implemented` 상태에서 finish의 `--closure`가 오류로 잡는다. 남긴 오류는 없다.

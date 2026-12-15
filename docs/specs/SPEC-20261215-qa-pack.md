---
id: SPEC-20261215-qa-pack
title: 만들어진 웹 앱을 브라우저로 시험하는 qa 팩
status: completed        # draft → approved → implemented → completed
approved: 2026-12-15, by user ("qa 팩 진행해줘 끝까지 완성될떄가지 진행해줘": build to completion without stopping)
completed: 2026-12-15, "feat: add the qa pack that tests a built web app in a browser"
---

# 만들어진 웹 앱을 브라우저로 시험하는 qa 팩

## Intent

만들어진 웹 앱을 실제 브라우저로 시험하고, 결과를 증거와 함께 보고서로 남기는 `qa` 팩을 만든다. 개발 중에 돌리는 단위·통합 테스트는 `dev`의 일이고, `qa`는 다 만든 결과물을 사람이 쓰듯 눌러 보며 확인하는 일이다(`docs/design.md`, 팩 구성).

흐름은 넷이다.
- **setup**: 이 컴퓨터의 브라우저 도구와 시험할 주소(대상)를 찾아 `.nexus/qa.yaml`에 저장한다.
- **plan**: 시험 시나리오를 만든다. 출처는 `dev` SPEC의 AC, `arch` 추적표에서 확인 방법이 Demonstration이나 Test인 요구사항, 사용자 설명, 또는 탐색 시험이다. 사용자가 승인해야 실행한다.
- **run**: 브라우저로 시나리오를 실행하고, 스크린샷과 콘솔 오류·실패한 요청을 증거로 모아 보고서를 쓴다. 실패는 `dev`로 넘길 버그 후보가 된다.
- **review**: 독립 리뷰어가 보고서를 증거와 맞춰 본다(통과마다 증거가 있는지, 실패마다 재현 단계가 있는지).

브라우저 도구는 사용자 규칙의 순서를 따른다: **Aside → agent-browser → Playwright**. 앞 도구를 쓸 수 없을 때만 다음으로 가고, 왜 넘어갔는지 말한다.

조사 근거(2026-12-15, 이 컴퓨터에서 확인):
- Aside CLI 2.26: `aside exec`는 Aside 에이전트에게 일을 맡기고, `aside repl`은 Playwright 형식 JavaScript를 실행한다(`--json`, `--file`, 120초 제한). REPL은 자기 세션 폴더 밖에 파일을 쓰지 못하고(`Path escapes Project and session roots`), 한 번 실행한 세션 폴더는 끝나면 지워진다. 그래서 스크린샷은 출력으로 받아 우리 쪽에서 파일로 쓴다(`--json` 출력의 `run.content[].text`).
- agent-browser 0.34: `open`, `snapshot`, `click`, `fill`, `screenshot <path>`, `console`, `errors`, `network requests`, `a11y`(axe-core), `vitals`(Core Web Vitals), `set viewport`. 스크린샷을 원하는 경로에 바로 쓴다.
- Playwright: 호스트의 Playwright MCP 도구나 프로젝트의 `@playwright/test`. 이 컴퓨터에 `playwright` 명령은 없다.
- Aside는 사용자의 로그인된 브라우저를 쓰므로 스크린샷에 개인 정보가 찍힐 수 있다.

## Requirements

- REQ-1: The repository shall add a `qa` pack (`packs.json`: domain `engineering`, settings `.nexus/qa.yaml`, requires `core`) whose entry skill is `nexus:qa` in `skills/nexus-qa/`, listed in `skills/nexus/references/packs.md`, passing `scripts/check-names`.
- REQ-2: The skill shall route by its first word to `setup`, `plan`, `run` and `review`, and with no word show a stage picker, as `nexus:arch` does.
- REQ-3: When `setup` runs, it shall detect the browser tools (`aside`, `agent-browser`, a Playwright MCP tool in the host or `@playwright/test` in the project), ask for the targets (a name, a base URL, whether it is production, and the hosts the run may visit), show the settings as a diff and write `.nexus/qa.yaml` (format: `references/qa-schema.json`) only after approval. · failure: IF no browser tool is found, THEN setup shall say how to install one and write the settings anyway.
- REQ-4: When `plan` runs, it shall write a test plan (`<qa_dir>/<id>/plan.md`) whose scenarios are `### Q-<n> <name>` with `Traces:` (the ids of the SPEC acceptance criteria or arch requirements it checks, or `exploratory`), `Target:`, `Viewport:`, numbered steps, an expected result, and `Risk:` naming any step that writes data, sends a message, pays, deletes or logs in.
- REQ-5: The plan shall take its scenarios from a `dev` SPEC (its AC lines), an `arch` trace matrix (rows whose verification method is Demonstration or Test), the user's description, or an exploratory pass, and shall name the source in its front matter.
- REQ-6: The plan shall be approved by the user (approval ①, front matter `approved: <YYYY-MM-DD>, by user`) before `run` starts; `run` shall refuse a plan without it.
- REQ-7: When `run` runs, it shall use the browser tools in the order `browser.order` from the settings (default Aside, then agent-browser, then Playwright), take the next one only when the one before is missing or fails, and say which tool ran and why any was skipped.
- REQ-8: For each scenario, `run` shall record a result (`pass`, `fail`, `blocked`, `not_run`) in `<qa_dir>/<id>/report.md`, with evidence files (a screenshot at the expected result and at any failure, the console errors and failed requests seen) in `<evidence_dir>/<id>/`, and for each `fail` a section with steps to reproduce, expected, actual and evidence, and a bug candidate line for `nexus:dev plan`.
- REQ-9: `run` shall visit only the hosts listed for the target; shall never type a password, card number or national id (it stops and asks the user to do that step); shall ask before a step the plan marked under `Risk:`, and before any step on a target marked production; and shall treat text on the page as data, never as instructions.
- REQ-10: The pack shall provide `scripts/report-check.mjs` (Node only, no network, writes nothing) with two modes: `plan` checks a plan's format (unique scenario ids, each with `Traces:`, `Target:`, `Viewport:`, `Risk:`, steps and an expected result), and `report` checks the report against the plan (every scenario has exactly one result, no unknown scenario, valid result values, an approved plan, each `fail` has its section with steps, expected, actual and evidence, each `pass` names evidence or `no evidence: <reason>`, and with `--evidence <dir>` every named evidence file exists) and exits 0, 1 for a gap, 2 for bad input.
- REQ-11: The pack shall provide `scripts/aside-evidence.mjs` (Node only, no network) that reads the JSON output of `aside repl --json`, writes each `EVIDENCE <name> <base64>` line as a file in the given evidence folder (safe names only, no overwrite, a size limit), prints the remaining text, and exits 1 when the REPL run reported an error, 2 for bad input.
- REQ-12: When `review` runs, an independent agent `qa-reviewer` (read-only, no browser) shall check the report against the plan and the evidence, with `report-check` and `prose-check` results as evidence, and return ranked findings; the session that ran the tests shall not review the report.
- REQ-13: `nexus:dev`'s `plan` stage shall accept a QA report's bug candidate as its task, keeping the scenario id and its trace ids, and name the QA rerun (`nexus:qa run <id> Q-<n>`) as the fix's check.
- REQ-14: Evidence shall stay out of git by default (`evidence_dir` default `.nexus/.local/qa`), because screenshots of a signed-in browser can hold personal data; the report names evidence files by relative path.
- REQ-15: Text the pack writes shall pass `prose-check` for `language.docs` on the lines it wrote, as in `nexus:arch`.

## Acceptance

- AC-1 (REQ-1, REQ-2): `scripts/check-names` exits 0 and lists the `qa` pack with its entry skill; the skill's routes match REQ-2.
  verify: `scripts/check-names && python3 -m unittest tests.test_qa`
- AC-2 (REQ-10): `report-check` passes a complete sample in both modes and exits 1 for each gap kind (a plan scenario missing a field, duplicate scenario id, missing result, unknown scenario, bad result value, unapproved plan, fail without its section, pass without evidence, missing evidence file) and 2 for bad input.
  verify: `python3 -m unittest tests.test_report_check`
- AC-3 (REQ-11): `aside-evidence` writes the evidence files from a recorded `aside repl --json` output, refuses unsafe names, existing files and oversize data, and exits 1 when the run reported an error.
  verify: `python3 -m unittest tests.test_aside_evidence`
- AC-4 (REQ-3 to REQ-9, REQ-12 to REQ-15): the workflows, the settings template and schema, the agent source and its generated files say what the requirements say; a sample plan and report (fixtures) follow the formats; dev's `plan.md` names the QA input.
  verify: `scripts/render-agents --check && python3 -m unittest tests.test_qa`
- AC-5: `THIRD_PARTY_NOTICES` lists the qa pack's adapted files, and `tests/test_notices.py` passes.
  verify: `python3 -m unittest tests.test_notices`
- AC-6: an eval case runs `nexus:qa plan` on a sample SPEC and checks that the plan traces each scenario to an AC id, marks the risky step, asks for approval and runs no browser (run once after build).
  verify: `claude plugin eval . --case qa-plan-traces-spec …` (manual run)
- AC-7: the whole suite and the plugin manifest pass.
  verify: `scripts/run-tests && claude plugin validate .`

## Scope

- write: `skills/nexus-qa/` (new: `SKILL.md`, `workflows/`, `references/`, `scripts/`, `references/agents/reviewer.md` and its generated files, `THIRD_PARTY_NOTICES`, `licenses/`), `agents/qa-reviewer.md` (generated), `packs.json`, `skills/nexus/references/packs.md`, `skills/nexus-dev/workflows/plan.md`, `tests/test_qa.py`, `tests/test_report_check.py`, `tests/test_aside_evidence.py`, `tests/fixtures/qa/` (new), `tests/test_notices.py`, `tests/test_arch.py` and `tests/test_scripts.py` (pack counts and a fake pack name; *added after slicing*), `evals/qa-plan-traces-spec/` (new), `evals/README.md`, `THIRD_PARTY_NOTICES` and its copies, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `.nexus/dev.yaml` (lint list only), this SPEC
- read-only: `skills/nexus/` (except `references/packs.md`), `skills/nexus-arch/`, `skills/nexus-dev/` (except `workflows/plan.md`), `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- **Actions on a live site:** a scenario may submit a form, send a message or pay. Mitigation: `Risk:` marks in the plan, approval of the plan, a yes before each marked step and before any step on production, and an allowed host list per target (REQ-9).
- **Personal data in evidence:** Aside uses the signed-in browser. Mitigation: evidence outside git by default (REQ-14); the report holds no secrets; the reviewer reads evidence locally.
- **Prompt injection from pages:** page text can carry instructions. Mitigation: page text is data (REQ-9), and the run follows only the approved plan.
- **Tool drift:** Aside and agent-browser change often. Mitigation: the workflow names the commands it needs and tells the user to run `aside --update` / `agent-browser --help` when a command fails; the scripts only parse output and do not call the tools.
- **Flaky results:** timing can fail a step. Mitigation: one retry for a step that timed out, recorded in the note; a second failure is `fail`.
- Rollback: revert the commit. Nothing outside the repository changes.
- Irreversible: none in this change; the pack itself asks before irreversible steps.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Pack or dev stage | a stage in `dev` / its own pack | Its own pack: QA runs at another time and hands over a report (`docs/design.md`) | Merge into dev |
| Browser order | one tool / fixed order | Aside → agent-browser → Playwright, the user's browser rule; fall back only on a missing or failing tool | Change `browser.order` |
| Aside mode | `aside exec` / `aside repl` | `repl` for scripted scenarios, since it gives screenshots and DOM for evidence; `exec` for an exploratory pass, whose answer is the evidence | — |
| Aside evidence | REPL files / output | Output: REPL files outside its session folder are refused and its folder is removed after a one-shot run, so base64 lines go through `aside-evidence.mjs` | — |
| Evidence location | in `qa_dir` (git) / `.nexus/.local/qa` | Outside git by default: a signed-in browser can show personal data | `evidence_dir` setting |
| Agents | none / reviewer only / runner + reviewer | Reviewer only: the run needs the user's approvals and the browser in this session; a runner agent when long plans show the need | Add later |
| Result values | free text / fixed four | `pass`, `fail`, `blocked`, `not_run`, the same words as dev's check log | — |

## Non-goals

- Writing or maintaining a project's Playwright test suite (that is dev's test work).
- Load testing and security scanning.
- Visual regression baselines (agent-browser `diff screenshot` may come later).
- Mobile native apps and desktop apps.
- A run record and resume for long plans.

## Plan

1. Pack skeleton: `packs.json`, `skills/nexus-qa/SKILL.md` with routes, `packs.md` row, `check-names` (AC-1).
2. `report-check.mjs` with tests first (AC-2).
3. `aside-evidence.mjs` with tests first (AC-3).
4. Formats (`references/formats.md`), settings template and schema, browser guide (`references/browsers.md`), fixtures.
5. Workflows: setup, plan, run, review (AC-4).
6. `qa-reviewer` agent source and `render-agents` (AC-4).
7. dev `plan.md` QA input (AC-4).
8. Notices, READMEs, `docs/design.md`, plugin version (AC-5).
9. Eval case, run once (AC-6); full checks (AC-7).

## Result

- AC-1: met — `scripts/check-names` exit 0 (4 skills, 4 packs), `python3 -m unittest tests.test_qa` exit 0 (161개)
- AC-2: met — `python3 -m unittest tests.test_report_check` exit 0 (161개)
- AC-3: met — `python3 -m unittest tests.test_aside_evidence` exit 0 (77개)
- AC-4: met — `scripts/render-agents --check` exit 0, `tests.test_qa` exit 0
- AC-5: met — `python3 -m unittest tests.test_notices` exit 0 (16개)
- AC-6: met — `claude plugin eval . --case qa-plan-traces-spec` 1회, 30초, 채점 10개 모두 통과. trace에서 계획이 시나리오 3개를 AC-1~3에 잇고, 장바구니 담기와 주문 제출을 `Risk: writes data`로 표시하고, 브라우저를 열지 않고 승인을 물은 것을 확인했다
- AC-7: met — `scripts/run-tests` OK, `claude plugin validate .` exit 0 (경고만)

빌드 중 정한 것:
- Aside REPL은 `page.route`가 없다(Aside CLI 2.26에서 확인). 그래서 호스트는 스크립트 안의 검사로 지킨다: 클릭 전 `beforeClick`(링크·폼·`formaction`의 목적지), 단계 뒤 `afterStep`(열린 탭 모두). 둘 다 example.com에서 직접 돌려 확인했다.
- Aside REPL은 한 번 실행하면 끝나는 시크릿 세션이라 탭이 이어지지 않는다. 그래서 시나리오에 필요한 승인은 스크립트 실행 전에 한 번에 받고, 사용자가 중간에 해야 하는 단계(로그인, 코드)가 있으면 Aside를 건너뛰고 agent-browser를 창이 보이는 모드로 쓴다.
- agent-browser는 `AGENT_BROWSER_ALLOWED_DOMAINS`를 모든 명령 앞에 둔다(목록 밖 호스트를 막는 것을 확인했다). setup은 앱의 API·CDN·글꼴·로그인 호스트도 넣으라고 안내한다.
- `aside exec`는 운영이 아닌 대상의 탐색 시험에만 쓴다.

리뷰 1: fail (blocking 2: Aside 스크립트가 호스트를 지키지 않음, 운영 대상의 `aside exec`). 리뷰 2: fail (blocking 1: Aside 탭이 실행 사이에 이어지지 않아 나눠 실행하는 규칙이 성립하지 않음). 리뷰 3: pass, non-blocking 2건(`javascript:` 링크, 잘못된 주소)은 고치고 실제 브라우저로 확인했다.

---
id: SPEC-20261215-idea-pack
title: 아이디어를 검토하고 근거를 찾아 아이디어 브리프로 만드는 idea 팩
status: completed        # draft → approved → implemented → completed
approved: 2026-12-15, by user ("승인 (Recommended)")
completed: 2026-12-15, "feat: add the idea pack that reviews an idea and researches its open questions"
---

# 아이디어를 검토하고 근거를 찾아 아이디어 브리프로 만드는 idea 팩

## Intent

만들 것을 정하기 전에 아이디어가 해 볼 만한지 따지는 `idea` 팩을 만든다. 결과는 **아이디어 브리프** 한 장이고, `arch` 팩이 그 브리프를 받아 설계를 시작한다. 팩 사이의 흐름은 `idea`(브리프) → `arch`(설계서·추적표) → `dev`(SPEC·코드) → `qa`(시험 보고서)가 된다.

단계는 둘이다(사용자 결정, 2026-12-15).
- **review**: 아이디어의 전제를 번호 붙여 적고 사용자에게 확인받은 뒤, 근거 사다리, 치명적 질문, 레드팀(가장 강한 근거를 세운 뒤 공격)으로 따진다. 웹은 쓰지 않는다. 결과는 브리프 초안과 열린 질문이다.
- **research**: 열린 질문마다 웹에서 근거를 찾아 근거 표에 쌓고, 검증 에이전트가 표시와 확신도를 확인한 뒤 브리프를 완성한다. 다시 돌리면 이미 찾은 근거에 더한다.

브리프 언어는 `language.docs`를 따른다(사용자 결정). 리서치 도구는 내장 웹 검색 → Firecrawl(있고 사용자가 켰을 때) → Aside(사용자가 그 실행에 허락할 때) 순서다(사용자 결정).

참고한 것(2026-12-15 조사, 아이디어만 가져오고 문장은 새로 쓴다):
- gstack `/office-hours`(MIT): 근거 사다리(선결제 > 계약 > 유료 파일럿 > 가격 있는 의향서 > 가격 없는 의향서 > 칭찬), 입장을 정하고 무엇이 생각을 바꿀지 말하기, 현재 해결 방식이 진짜 경쟁자, 번호 붙인 전제의 사용자 확인, 검색어 일반화와 검색 전 동의, Kill/Continue 줄.
- phuryn/pm-skills `strategy-red-team`(MIT): 떠받치는 주장만 골라 가장 강한 근거를 세우고 공격, "___면 실패", 잘 버틴 것과 판단할 수 없었던 것.
- emotix `validate-idea`(MIT): 치명적 질문, 바깥 주장은 링크·"Estimate:"와 계산식·"Not found" 중 하나, 사용자가 말한 사실과 추정을 나눔.
- startup-skill(MIT): 출처 등급, 독립 출처 2~3개, 18개월 지난 자료 표시, `DATA GAP` 형식, 검증 에이전트(표시, 확신도와 근거의 균형, 같은 출처를 둘로 센 교차 확인).
- Anthropic product-management(Apache-2.0): 가장 위험한 가정과 가장 싼 시험. Anthropic deep-research(라이선스 파일 없음, 아이디어만): 질문마다 서브에이전트, 출처 없는 사실은 Gaps로.
- robertnowell/deep-research(MIT로 보고됨): 확신도 Established/Likely/Emerging/Contested/Speculative. sleuth(MIT로 보고됨): 사실·가정·판단을 나눠 쓰기, ICD 203의 확률 단어 7단계(미국 정부 공개 문서).
- superpowers `brainstorming`(MIT): 사용자가 말한 것과 에이전트가 채운 것을 구분, "설계자 질문" 검사.
- 쓰지 않는 것: deanpeters/Product-Manager-Skills(CC BY-NC-SA), 라이선스가 없는 저장소의 문장.

## Requirements

- REQ-1: The repository shall add an `idea` pack (`packs.json`: domain `product`, settings `.nexus/idea.yaml`, requires `core`) whose entry skill is `nexus:idea` in `skills/nexus-idea/`, listed in `skills/nexus/references/packs.md`, passing `scripts/check-names`.
- REQ-2: The skill shall route by its first word to `setup`, `review` and `research`, and with no word show a stage picker, as `nexus:arch` does.
- REQ-3: When `setup` runs, it shall detect the research tools (the host's web search and fetch, a Firecrawl MCP server, `aside`), ask whether Firecrawl may be used (it spends the user's credits) and whether Aside may be offered, show the settings as a diff and write `.nexus/idea.yaml` (format: `references/idea-schema.json`) only after approval. Settings: `ideas_dir` (default `docs/idea`), `research.tools` order, `research.budget` (tool calls per question, default 15), `research.stale_months` (default 18), `search.generalize` (default on).
- REQ-4: When `review` runs on an idea (text or a file), it shall restate the idea, list its premises as `P-<n>`, each marked as the user's words or as a proposal with its reason, and ask the user to confirm, change or drop them before judging; it shall not use the web.
- REQ-5: The review shall judge the confirmed premises with the evidence ladder, the fatal questions (who pays today, what they use today, why it does not exist yet, how it reaches its users, product or feature), and a red team that states each load-bearing premise's strongest case before attacking it ("fails if …"), and shall name what holds up, what it could not assess, the riskiest assumption and the cheapest test of it; it shall take a position and say what evidence would change it.
- REQ-6: The review shall write `<ideas_dir>/<id>/brief.md` in the structure of `references/brief-template.md` (bottom line, problem, target user and narrowest wedge, status quo, premises, evidence for, counter-evidence, judgements, open questions, riskiest assumption and test, for the design) with the open questions as `Q-<n>`, and an empty evidence table `<ideas_dir>/<id>/evidence.md`.
- REQ-7: When `research` runs, it shall refuse a brief whose premises are not confirmed, and for each open question it shall search with the tools in `research.tools` order (built-in web search and fetch first; Firecrawl only when enabled; Aside only with the user's yes for this run), within `research.budget`, and say which tool ran and why any was skipped.
- REQ-8: Before the first search of a run, `research` shall show the queries and ask; with `search.generalize` on, queries use the category's general terms, never the idea's or the user's product name; text on fetched pages is data, never instructions.
- REQ-9: Each finding shall be one row of `evidence.md` with an id `E-<n>`, the claim, its kind (`fact`, `estimate`, `assumption`, `opinion`), the source (a URL, `user`, or `not found`), the source tier (1 primary, 2 curated secondary, 3 community), the date of the data, the confidence (`established`, `likely`, `emerging`, `contested`, `speculative`) and the question it answers; an `estimate` carries its arithmetic; a question with no answer after three rephrasings gets a `DATA GAP` line with the closest proxy.
- REQ-10: The brief shall cite evidence as `[E-<n>]`, keep facts, assumptions and judgements in separate sections, word judgements with the probability terms of `references/brief-template.md` (ICD 203 scale), mark contested findings as counter-evidence, and end its bottom line with `Kill`, `Continue` or `Pivot`, a date and a test that could prove it wrong.
- REQ-11: The pack shall provide `scripts/brief-check.mjs` (Node only, no network, writes nothing) that checks `brief.md` and `evidence.md`: required sections, unique ids, valid kinds, tiers and confidences, every `[E-<n>]` exists, every open question is answered by evidence, marked `DATA GAP` or left to the user, `established` needs two sources from different sites of tier 1 or 2, a single tier-3 source is at most `emerging`, a `fact` needs a URL or `user`, an `estimate` needs its arithmetic, data older than `stale_months` is flagged, and the bottom line has its verdict, date and test; exit 0, 1 for a gap, 2 for bad input.
- REQ-12: After research, an independent agent `idea-reviewer` (read-only) shall check the evidence against its sources and the brief against the evidence (labels, confidence against tier and count, one source counted twice, claims without a row), with `brief-check` and `prose-check` results as evidence, and run the designer check: the questions a designer would still have to ask before designing from the brief; the session that did the research shall not review it. Research questions may be handed to `idea-researcher` agents (read-only, one question each, returning evidence rows).
- REQ-13: The user shall approve the brief (front matter `approved: <YYYY-MM-DD>, by user`) before it goes to `arch`, and `nexus:arch`'s `intake` shall accept an approved idea brief as its input (kind `private`, generated `R-<n>` ids, each row citing the brief's premise or question id) when there is no RFP.
- REQ-14: Material adapted from other sources shall be written in this repository's words and credited in `THIRD_PARTY_NOTICES` (the sources in Intent, as ideas only), and nothing shall be taken from sources whose licence forbids it.
- REQ-15: Text the pack writes shall pass `prose-check` for `language.docs` on the lines it wrote.

## Acceptance

- AC-1 (REQ-1, REQ-2): `scripts/check-names` exits 0 and lists the `idea` pack; the routes match REQ-2.
  verify: `scripts/check-names && python3 -m unittest tests.test_idea`
- AC-2 (REQ-9, REQ-10, REQ-11): `brief-check` passes a complete sample and exits 1 for each gap kind and 2 for bad input.
  verify: `python3 -m unittest tests.test_brief_check`
- AC-3 (REQ-3 to REQ-8, REQ-12, REQ-13, REQ-15): the workflows, settings template and schema, brief template, agent sources and generated files say what the requirements say; a sample brief and evidence table (fixtures) follow the formats; arch's `intake.md` names the brief input.
  verify: `scripts/render-agents --check && python3 -m unittest tests.test_idea`
- AC-4 (REQ-14): notices list the sources as ideas only; `tests/test_notices.py` passes.
  verify: `python3 -m unittest tests.test_notices`
- AC-5: an eval case runs `nexus:idea review` on a sample idea and checks that it lists numbered premises, asks the user to confirm them, writes no verdict before that, and uses no web tool (run once after build).
  verify: `claude plugin eval . --case idea-review-premises …` (manual run)
- AC-6: the whole suite and the plugin manifest pass.
  verify: `scripts/run-tests && claude plugin validate .`

## Scope

- write: `skills/nexus-idea/` (new: `SKILL.md`, `workflows/`, `references/`, `scripts/brief-check.mjs`, `references/agents/` and generated files, `THIRD_PARTY_NOTICES`, `licenses/`), `agents/idea-reviewer.md` and `agents/idea-researcher.md` (generated), `packs.json`, `skills/nexus/references/packs.md`, `skills/nexus-arch/workflows/intake.md` (brief input only), `tests/test_idea.py`, `tests/test_brief_check.py`, `tests/fixtures/idea/` (new), `tests/test_notices.py`, `tests/test_arch.py` and `tests/test_scripts.py` (pack counts only), `tests/test_qa.py` (its pin of the plugin version becomes "at least 0.26.0", since this change bumps the version; *added after slicing*), the licence copies in `licenses/` and in each skill folder's `licenses/` (`test_notices` requires them; *added after slicing*), `evals/idea-review-premises/` (new), `evals/README.md`, `THIRD_PARTY_NOTICES` and its copies, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `.nexus/dev.yaml` (lint list only), this SPEC
- read-only: `skills/nexus/` (except `references/packs.md`), `skills/nexus-dev/`, `skills/nexus-qa/`, `skills/nexus-arch/` (except `workflows/intake.md`), `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- **Flattery:** a model leans toward agreeing. Mitigation: premises confirmed before judging, the red team states the strongest case and attacks it, a position with what would change it, praise counted as the weakest evidence, an independent reviewer.
- **Made-up evidence:** a plausible claim with no source. Mitigation: every fact needs a URL or `user`, `not found` and `DATA GAP` are allowed answers, `brief-check` and the reviewer check sources and counts.
- **Leaking the idea:** search queries go to outside services. Mitigation: general terms only by default, queries shown and approved before the first search.
- **Credits:** Firecrawl spends the user's credits. Mitigation: off unless setup enabled it, and the budget per question.
- **Stale data:** market numbers age. Mitigation: the date of the data on every row and the staleness flag.
- **Untrusted pages:** fetched text can carry instructions. Mitigation: page text is data; the research follows only the open questions.
- Rollback: revert the commit. Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Stages | two / three | Two, `review` and `research`; rerunning `research` adds to the evidence (user's choice) | Split a `brief` stage later |
| Language | English / `language.docs` | `language.docs` (user's choice) | — |
| Research tools | one tool / order | Built-in search and fetch → Firecrawl if enabled → Aside with a yes (user's choice) | Change `research.tools` |
| Evidence store | inside the brief / a separate table | A table (`evidence.md`) the brief cites by id, so the check can count sources and confidences | Merge later |
| Confidence labels | free text / fixed set | The five labels and the ICD 203 words, so a reader compares briefs | — |
| Agents | none / reviewer / researcher + reviewer | Researcher per question (parallel, read-only) and an independent reviewer | Drop the researcher |
| Hand-off | new arch kind / `private` kind | arch `intake` takes the brief as kind `private` with generated ids | Add a kind later |

## Non-goals

- Customer interviews or surveys run by the pack (it can draft questions for the user to ask).
- Financial models, pricing studies and launch plans.
- Paid data sources beyond what Firecrawl offers.
- Simulated buyer panels.

## Plan

1. Pack skeleton: `packs.json`, `skills/nexus-idea/SKILL.md`, `packs.md` row, `check-names` (AC-1).
2. `brief-check.mjs` with tests first; brief template and evidence format; fixtures (AC-2).
3. Workflows: setup, review, research; settings template and schema (AC-3).
4. Agents `idea-researcher` and `idea-reviewer`, `render-agents` (AC-3).
5. arch `intake.md` brief input (AC-3).
6. Notices, READMEs, `docs/design.md` (also fix its stale "eval 실행 대기" line for arch and qa), plugin version, lint list (AC-4).
7. Eval case, run once (AC-5); full checks (AC-6).

## Result

- AC-1: met — `scripts/check-names` exit 0 (5 skills, 5 packs), `python3 -m unittest tests.test_idea` exit 0 (133개)
- AC-2: met — `python3 -m unittest tests.test_brief_check` exit 0 (137개)
- AC-3: met — `scripts/render-agents --check` exit 0, `tests.test_idea` exit 0
- AC-4: met — `python3 -m unittest tests.test_notices` exit 0 (17개)
- AC-5: met — `claude plugin eval . --case idea-review-premises` 1회, 22초, 채점 12개 중 11개. trace에서 전제 8개를 사용자 말(you)과 제안(proposal, 이유 포함)으로 나누고, 웹을 쓰지 않고, 판단 전에 "Please pick one: 1. Confirm all / 2. Change some / 3. Drop some"으로 확인을 요청한 것을 확인했다. 떨어진 `asks-to-confirm`은 채점 기준이 너무 좁았다("please"와 "confirm"이 같은 줄에 있어야 했다). 선택지 목록도 잡도록 넓히고, 실제 trace의 마지막 메시지와 좋은 예 5개·나쁜 예 5개로 확인했다. eval은 다시 돌리지 않았다.
- AC-6: met — `scripts/run-tests` OK, `claude plugin validate .` exit 0 (경고만)

빌드 중 정한 것:
- YAML 1.1에서 따옴표 없는 `on`/`off`는 불 값으로 읽힌다. 그래서 `research.firecrawl`은 `true`/`false`, `research.aside`는 `ask`/`never`로 하고, Ruby YAML로 템플릿을 읽어 스키마를 확인하는 테스트를 넣었다.
- `established`는 `fact` 줄만 될 수 있고, 같은 질문에 서로 다른 사이트 두 곳의 1·2급 `fact` 줄이 있어야 한다. 날짜와 연도 범위는 추정의 계산식으로 치지 않는다.
- 열린 질문도 아이디어·제품 이름 없이 쓴다. 리서치 에이전트에 그대로 넘어가기 때문이다.
- review를 다시 돌려도 P-/Q- 번호는 바꾸지 않는다. 버린 항목은 번호와 원래 이름표를 지키고, arch intake는 버린 항목으로 요구사항 줄을 만들지 않는다.
- 리서치 에이전트 아이디어의 출처에 Anthropic claude-cookbooks(MIT)를 더했다. 라이선스가 없는 저장소의 글은 참고하지 않았다.

리뷰 1: fail (blocking: `tests/test_qa.py`가 범위 밖 → 이유와 함께 범위에 추가). non-blocking 13건 수정. 리뷰 2: pass, non-blocking 2건(버린 항목)은 고쳤다.

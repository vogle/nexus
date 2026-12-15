---
id: SPEC-20261214-arch-pack
title: RFP를 설계서와 요구사항 추적표로 만드는 arch 팩
status: completed        # draft → approved → implemented → completed
approved: 2026-12-14, by user ("승인 (Recommended)"); re-approved 2026-12-14 after slicing (Scope adds tests/test_notices.py and evals/README.md), by user ("승인 (Recommended)")
completed: 2026-12-15, "feat: add the arch pack that turns RFPs into designs and trace matrices"
---

# RFP를 설계서와 요구사항 추적표로 만드는 arch 팩

## Intent

수주한 프로젝트의 RFP(제안요청서)와 원시 자료를 개발용 설계서로 바꾸는 `arch` 팩을 만든다. 설계서는 `dev` 팩의 SPEC으로 이어진다. 결과물은 두 가지다.
- **요구사항 대장**: RFP에서 뽑은 요구사항을 원래 번호 그대로 모은 표. 어디서 뽑았는지(파일, 쪽·절)를 함께 적는다.
- **설계서와 추적표**: 요구사항마다 어느 설계 항목이 받는지, 무엇으로 확인하는지를 잇는 표. 거꾸로 설계 항목마다 어느 요구사항에서 왔는지도 잇는다.

RFP 종류는 넷이다: 국내 공공, 북미·해외 공공, 일본 기업, 민간. 설계서 본문은 하나의 구조로 쓰고, 종류마다 달라지는 것은 요구사항을 어디서 뽑고 번호를 어떻게 읽느냐뿐이다. 설계서 언어는 `language.docs`를 따른다. 입력은 PDF, DOCX, Excel이고, 출력은 Markdown이며 DOCX와 Excel로 내보낸다. HWP는 다루지 않는다.

조사 근거(2026-12-14):
- 국내 공공: 요구사항 고유번호 `SFR`(기능), `PER`(성능), `ECR`(시스템 장비), `INR`(인터페이스), `DAR`(데이터), `TER`(테스트), `SER`(보안), `QUR`(품질), `COR`(제약), `PMR`(관리), `PSR`(지원)과 요구사항 표(분류, 번호, 명칭, 정의, 세부 내용, 산출정보, 관련 요구사항, 출처). 감리는 요구사항추적표로 설계 반영을 확인한다(NIA 공공정보화사업 단계별 사업관리 가이드, 실제 RFP).
- 북미 공공: 표준 번호 체계는 없다. 설계가 따를 요구사항은 SOW/PWS(미국 연방 Section C, 캐나다 Part 7과 SOW 부록)에 있고, 평가 기준(Section M, 필수·점수 항목)은 업체 선정용이다(FAR 15.204, PSPC 양식).
- 일본 기업: 표준은 없고 `F-001`·`N-001`과 必須/希望/将来가 흔하다. 비기능 요구는 IPA 비기능 요구 등급의 6개 대분류를 많이 쓴다.
- 양식: arc42(CC BY-SA 4.0)는 절 구성 아이디어만 쓰고 문장은 새로 쓴다. C4 모델(CC BY 4.0)의 그림 체계, MADR(MIT 또는 CC0)의 결정 기록 양식, FAA VRTM의 확인 방법 네 가지(Analysis, Demonstration, Inspection, Test)를 참고한다.
- 도구: `pandoc`(Markdown↔DOCX, GPL이지만 실행만 한다), `openpyxl`(MIT, `uv`로 그때그때 받아 실행), `pdftotext`(보조). PDF는 Claude가 직접 읽는다.

## Requirements

- REQ-1: The repository shall add an `arch` pack (`packs.json`: domain `engineering`, settings `.nexus/arch.yaml`, requires `core`) whose entry skill is `nexus:arch` in `skills/nexus-arch/`, listed in `skills/nexus/references/packs.md`, passing `scripts/check-names`.
- REQ-2: The skill shall route by its first word to `setup`, `intake`, `design`, `review` and `export`, and with no word show a stage picker, as `nexus:dev` does.
- REQ-3: When `setup` runs, it shall detect the tools for each format (`pandoc`, `uv`, `pdftotext`, `textutil`), show the settings as a diff and write `.nexus/arch.yaml` (format: `references/arch-schema.json`) only after approval. · failure: IF a tool is missing, THEN setup shall say which formats are affected and how to install the tool, and write the settings anyway.
- REQ-4: When `intake` runs on RFP files, it shall extract every requirement into a requirements register (`<docs_dir>/<id>/requirements.md`) with the RFP's own id (or a generated `R-<n>` when the RFP has none, marked as generated), the source file and page or section, the category, the priority as written, the statement as written in the RFP's language, and whether it is a design requirement.
- REQ-5: The intake shall apply the extraction rules of the RFP kind (`references/rfp-kinds.md`: kr-public, na-public, jp-enterprise, private), detected from the documents and confirmed by the user, and shall mark evaluation-only and bidder-instruction items (for example Section L/M, point-rated criteria, 제안서 작성 요령) as not design requirements with the reason.
- REQ-6: IF a file cannot be read with the tools found (a scanned PDF without text, a protected file, a missing tool), THEN intake shall name the file and the reason, extract nothing from it, and ask before going on.
- REQ-7: The register shall be approved by the user (approval ①) before `design` starts; `design` shall refuse to run without an approved register.
- REQ-8: When `design` runs, it shall write a design document (`<docs_dir>/<id>/design.md`) in the structure of `references/design-template.md` (written in this repository's words) and a traceability matrix (`<docs_dir>/<id>/trace.md`) with the columns requirement id, source, statement summary, priority, design elements, verification method (Analysis, Demonstration, Inspection, Test), acceptance, status.
- REQ-9: Every design requirement shall trace to at least one design element or carry `not covered: <reason>`, and every design element shall trace to at least one requirement or carry `added: <reason>`.
- REQ-10: The pack shall provide `scripts/trace-check.mjs` (Node only, no network, writes nothing) that checks the matrix against the register and the design document (unique ids, every design requirement covered or explained, every named design element present in `design.md`, every design element traced or explained) and exits 0, 1 for a gap, 2 for bad input.
- REQ-11: When `review` runs, an independent agent `arch-reviewer` (read-only) shall review the register, the design and the matrix, with `trace-check` and `prose-check` results as evidence, and return ranked findings; the session that wrote the design shall not review it.
- REQ-12: When `export` runs, it shall write `design.docx` with `pandoc` and `trace.xlsx` and `requirements.xlsx` with `scripts/xlsx.py` run through `uv run --with openpyxl`. · failure: IF a tool is missing, THEN export shall write CSV in place of XLSX, say that DOCX was not made, and exit the stage with the files it did make listed.
- REQ-13: The design document shall list SPEC candidates (a slice of the design with the requirement ids it covers), and `nexus:dev`'s `spec` stage shall accept an arch design document as its input, copying the requirement ids into the SPEC's Requirements so the trace continues.
- REQ-14: Material adapted from other sources shall be written in this repository's words and credited in `THIRD_PARTY_NOTICES` (arc42 and C4 as ideas only unless text is adapted; MADR if its template is adapted; the IPA category names as facts, no list copied).
- REQ-15: Text the pack writes shall pass `prose-check` for `language.docs` on the lines it wrote, as in `nexus:dev` build step 5.

## Acceptance

- AC-1 (REQ-1, REQ-2): `scripts/check-names` exits 0 and lists the `arch` pack with its entry skill; the skill's routes match REQ-2.
  verify: `scripts/check-names && python3 -m unittest tests.test_arch`
- AC-2 (REQ-10): `trace-check` passes a complete sample and exits 1 for each gap kind (uncovered requirement, unknown design element, untraced design element, duplicate id) and 2 for bad input.
  verify: `python3 -m unittest tests.test_trace_check`
- AC-3 (REQ-12): `xlsx.py` writes an XLSX that reads back to the same rows, and reads an XLSX requirement list to CSV; the CSV fallback works without `uv`.
  verify: `python3 -m unittest tests.test_arch_xlsx`
- AC-4 (REQ-4, REQ-5, REQ-6): for each RFP kind, a small sample RFP (fixture, written for this repository) has the extraction rules applied in `rfp-kinds.md`, and a worked example register in the fixture matches the rules (ids kept, evaluation-only items marked).
  verify: `python3 -m unittest tests.test_arch`
- AC-5 (REQ-3, REQ-7, REQ-8, REQ-9, REQ-11, REQ-13, REQ-15): the workflows, the agent source and its generated files say what the requirements say; dev's `spec.md` names the arch input.
  verify: `scripts/render-agents --check && python3 -m unittest tests.test_arch`
- AC-6 (REQ-14): `THIRD_PARTY_NOTICES` entries for what was adapted, and `tests/test_notices.py` passes.
  verify: `python3 -m unittest tests.test_notices`
- AC-7: an eval case runs `nexus:arch intake` on a sample RFP and checks that the register keeps the RFP's ids and marks an evaluation-only item (run once, with the user's approval, after build).
  verify: `claude plugin eval . --case arch-intake-keeps-ids …` (manual run)
- AC-8: the whole suite and the plugin manifest pass.
  verify: `scripts/run-tests && claude plugin validate .`

## Scope

- write: `skills/nexus-arch/` (new: `SKILL.md`, `workflows/`, `references/`, `scripts/`, `references/agents/reviewer.md` and its generated files), `agents/arch-reviewer.md` (generated), `packs.json`, `skills/nexus/references/packs.md`, `skills/nexus-dev/workflows/spec.md`, `tests/test_arch.py`, `tests/test_trace_check.py`, `tests/test_arch_xlsx.py`, `tests/fixtures/arch/` (new), `evals/arch-intake-keeps-ids/` (new), `evals/README.md`, `tests/test_notices.py` *(added after slicing)*, `THIRD_PARTY_NOTICES` and its copies (including `skills/nexus-arch/`), `licenses/` and copies if needed, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, this SPEC
- read-only: `skills/nexus/`, `skills/nexus-dev/` (except `workflows/spec.md`), `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `.nexus/`, `hooks/`

## Risks

- **Wrong extraction:** a requirement missed or an evaluation item taken as a requirement leads to a wrong design. Mitigation: source location on every row, user approval of the register (REQ-7), the reviewer checks against the RFP, and the evaluation-only rule per kind.
- **Long RFPs:** a 200-page RFP may not fit one pass. Mitigation: intake works file by file and section by section and appends to the register; the run record pattern of dev is not needed in this change (non-goal).
- **Tools differ by machine:** `textutil` is macOS only, `uv` may be missing. Mitigation: setup detects and records; export falls back to CSV.
- **Licenses:** arc42 text is share-alike. Mitigation: ideas only, our own words (REQ-14).
- **Customer data:** RFPs can be confidential. The pack reads them locally and sends nothing; the register and design live in the user's repository. Nothing in this change uploads files.
- Rollback: revert the commit. Nothing outside the repository changes.
- Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Pack or dev stage | a stage in `dev` / its own pack | Its own pack: a designer works at another time and hands over a document (`docs/design.md`, 저장소를 나누는 기준) | Merge into dev |
| Design structure | arc42 text / own structure on arc42 ideas | Own structure in our words: arc42 text is CC BY-SA | Adopt arc42 with notice |
| Requirement ids | renumber / keep the RFP's | Keep the RFP's own ids; generate `R-<n>` only when there are none, so the customer can trace in their own numbers | — |
| XLSX | pandas / openpyxl via `uv` / CSV only | `uv run --with openpyxl` with CSV fallback: nothing to install in the project, works where uv exists | CSV only |
| Agents | none / reviewer only / extractor + reviewer | Reviewer only for now; an extractor agent when long RFPs show the need | Add later |
| Verification method | free text / fixed four | The four methods (Analysis, Demonstration, Inspection, Test): RFP acceptance is often manual, and the dev SPEC keeps runnable `verify:` for what can be automated | — |

## Non-goals

- HWP or HWPX input or output.
- Writing proposals (bid responses); this pack is for after award.
- A run record and resume for intake (dev has one; add when long RFPs need it).
- Diagrams rendered to images; diagrams stay Mermaid in Markdown.
- Changing dev's SPEC rule that `verify:` is a command.

## Plan

1. Pack skeleton: `packs.json`, `skills/nexus-arch/SKILL.md` with routes, `packs.md` row, `check-names` (AC-1).
2. `trace-check.mjs` with tests first (AC-2).
3. `xlsx.py` with tests first, CSV fallback (AC-3).
4. `rfp-kinds.md` with the four kinds and fixtures (AC-4).
5. `design-template.md` and the register and matrix formats.
6. Workflows: setup, intake, design, review, export (AC-5).
7. `arch-reviewer` agent source and `render-agents` (AC-5).
8. dev `spec.md` arch input (AC-5).
9. Notices, READMEs, `docs/design.md` (AC-6).
10. Eval case, run once after approval (AC-7); full checks (AC-8).

## Result

- AC-1: met — `scripts/check-names && python3 -m unittest tests.test_arch` exit 0 (181개 통과)
- AC-2: met — `python3 -m unittest tests.test_trace_check` exit 0 (112개 통과)
- AC-3: met — `python3 -m unittest tests.test_arch_xlsx` exit 0 (70개 실행, 건너뜀 0)
- AC-4: met — `python3 -m unittest tests.test_arch` exit 0 (181개 통과)
- AC-5: met — `scripts/render-agents --check && python3 -m unittest tests.test_arch` exit 0 (181개 통과)
- AC-6: met — `python3 -m unittest tests.test_notices` exit 0 (16개 통과)
- AC-7: met — `claude plugin eval . --case arch-intake-keeps-ids` (사용자 승인, 1회) 35초, 채점 6개 모두 통과. trace에서 대장이 RFP 번호 4개를 지키고 평가 항목을 `R-1`, `no`(evaluation-only)로 표시하고 승인 전에 멈춘 것을 확인했다
- AC-8: met — `scripts/run-tests && claude plugin validate .` exit 0 (검증은 경고와 함께 통과)

모든 AC를 충족했다.

### 빌드 중 정한 것

- 범위를 다시 승인받았다(`tests/test_notices.py`, `evals/README.md` 추가).
- 설계서 양식을 우리 순서로 다시 짰다. 절 7개까지만 arc42의 순서를 따르고 테스트로 고정했다. 사용자가 골랐다.
- MADR은 쓰지 않았다.
- `trace-check`는 계획한 틈 외에 불일치(mismatch), 잘못된 확인 방법(bad-method) 등을 더 잡는다.
- `xlsx.py`는 CSV 수식 주입을 막고 지나치게 큰 zip을 거부한다.
- 확인하지 못한 RFP 사실 세 가지는 관행이라고 표시했다.
- dev `spec.md`는 arch 후보를 받는다. 요구사항 번호는 대괄호로 적고, 자동화할 수 없는 확인은 추적표에 남긴다.

리뷰 1: fail (blocking 4). 고친 것:
- `xlsx.py read`가 모든 시트를 시트마다 CSV 하나로 읽고, 시트 이름과 파일을 한 줄씩 알린다. 시트 이름은 파일 이름으로 쓰기 전에 걸러 낸다.
- 대장과 표는 표 하나다. 표 뒤에 행이 더 있거나 표가 둘이면 `trace-check`와 `xlsx.py write`가 exit 2로 알린다. intake는 행을 같은 표에 이어 쓴다.
- `pandoc`은 모두 `--sandbox`로 돈다. 설계서의 그림 링크로 로컬 파일이 DOCX에 들어가지 않는다.
- `xlsx.py read`는 시트 100개, 열 200개, 셀 200만 개, CSV 32 MiB를 넘으면 쓰지 않고 exit 2로 멈춘다.
- 제목 정규식을 선형으로 바꿨고, 헤더보다 넓은 행은 exit 2다.
- README와 SKILL의 개인정보 문장을 고쳤다: RFP 내용은 세션이 쓰는 모델 서비스로만 간다. 리뷰 fail 단계 안내, eval 채점(스스로 승인하지 않음, 승인을 묻는다), notices의 arc42 순서 문장도 고쳤다.

리뷰 2: 마지막 행의 닫는 `|`가 빠지면 `trace-check`가 그 행을 버리던 문제를 고쳤다(두 스크립트가 같은 잘못된 표를 같은 줄에서 거부한다). 서식만 있는 빈 셀은 열 수에 세지 않는다. 리뷰 3: pass.

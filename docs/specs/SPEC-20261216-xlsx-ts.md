---
id: SPEC-20261216-xlsx-ts
title: arch 팩의 Excel 스크립트를 TypeScript로 옮기고 Python을 저장소에서 없애기
status: completed        # draft → approved → implemented → completed
approved: 2026-12-16, by user ("응, xlsx.py도 TS로 바꿔서 끝까지 진행해줘")
completed: 2026-12-17, "refactor: read and write Excel in TypeScript and drop Python"
---

# arch 팩의 Excel 스크립트를 TypeScript로 옮기고 Python을 저장소에서 없애기

## Intent

`SPEC-20261216-ts-migration`에서 `xlsx.py`만 Python으로 남겼다(openpyxl이 필요해서). 그 때문에 사용자는 Excel 기능에 `uv`가 필요하고, 저장소에는 Python 테스트(약 11초로 가장 느림), ruff lint, 테스트 런너의 Python 지원이 남았다. XLSX는 zip 안의 XML이므로 Node 기본 기능(`node:zlib`)만으로 읽고 쓸 수 있다. 이번 변경으로 Excel 기능을 Node만으로 돌리고 저장소에서 Python을 없앤다.

## Requirements

- REQ-1: `skills/nexus-arch/scripts/xlsx.mts` (Node only, no npm packages, erasable TypeScript) shall replace `xlsx.py` with the same commands (`write <table.md> <out.xlsx> [--csv]`, `read <in.xlsx> <out.csv>`), output lines, exit codes and limits (100 sheets, 200 columns, 2,000,000 cells, 32 MiB of CSV, 256 MiB unpacked; refuse symlinks; all-or-nothing writes via temporary files; CSV formula-injection guard; UTF-8 BOM in CSV; one table per file; a row wider than the header refused).
- REQ-2: `write` shall produce an XLSX that Excel, LibreOffice and openpyxl open: text cells, a bold, frozen header row, one sheet; `read` shall read every sheet's cached values (never formulas), shared and inline strings, rich text, numbers, booleans, and dates formatted as dates in the same ISO form `xlsx.py` gave (`YYYY-MM-DDTHH:MM:SS`, from openpyxl's datetime), and ragged rows as today; the built-in East Asian date formats (27-36, 50-58) stay numbers, as in openpyxl (a follow-up).
- REQ-3: Before the change, fixtures made with openpyxl (several sheets, numbers, dates, formulas with cached values, rich text, shared strings, Korean and Japanese text, empty cells, a formatting-only far cell, merged cells) and the CSV that `xlsx.py read` gives for each shall be committed under `tests/fixtures/arch/xlsx/`; the new `read` shall give byte-identical CSV for every fixture. The new `write` output, read back with openpyxl during the check (not shipped), shall hold the same rows.
- REQ-4: `tests/test_arch_xlsx.py` shall become `tests/xlsx.test.mts` with every test mapped, and `xlsx.py` and its Python test deleted.
- REQ-5: The arch workflows (intake, export, setup), `SKILL.md`, the settings schema and template, README files and tests shall call `node "${CLAUDE_SKILL_DIR}/scripts/xlsx.mts"`; `uv` is no longer a tool of the arch pack (removed from detection, settings and schema, with an older `.nexus/arch.yaml` that still lists it accepted and the key ignored); the CSV-without-uv fallback goes away, while `--csv` stays as an option.
- REQ-6: With no Python test left, `scripts/run-tests` shall drop Python support, and the lint command shall drop ruff; `trace-check`'s agreement test shall call `xlsx.mts`.
- REQ-7: CHANGELOG (1.3.0), README, `docs/design.md`, `THIRD_PARTY_NOTICES` (if openpyxl is named) and the plugin version (1.3.0) shall describe the change.

## Acceptance

- AC-1 (REQ-1, REQ-2, REQ-3): every fixture reads to the recorded CSV; write output reads back the same rows with openpyxl.
  verify: `scripts/run-tests --only xlsx`
- AC-2 (REQ-4, REQ-6): no `.py` file is tracked; `scripts/run-tests` passes.
  verify: `test -z "$(git ls-files '*.py')" && scripts/run-tests`
- AC-3 (REQ-5): no tracked file outside `docs/specs` names `xlsx.py`, `openpyxl` as a runtime need, or `uv run`.
  verify: `scripts/run-tests --only arch`
- AC-4: type check and plugin manifest pass.
  verify: `scripts/typecheck && claude plugin validate .`

## Scope

- write: `skills/nexus-arch/scripts/xlsx.mts` (new; `xlsx.py` removed), `skills/nexus-arch/` workflows, `SKILL.md`, references (schema, template, formats, agent sources that mention Excel) and generated agent files, `tests/xlsx.test.mts` (new; `tests/test_arch_xlsx.py` removed), `tests/fixtures/arch/xlsx/` (new), `tests/trace-check.test.mts`, `tests/helpers/arch.mts`, arch tests that pin the old commands, `scripts/run-tests.mts` and its tests, `.nexus/dev.yaml` (lint), `README.md`, `README.ko.md`, `README.ja.md`, `CHANGELOG.md`, `docs/design.md`, `THIRD_PARTY_NOTICES` and copies (if needed), `.claude-plugin/plugin.json`, `AGENTS.md` (the run-tests line no longer mentions Python; *added after review*), `tests/workflow.test.mts` (the version test now checks "at least 1.2.1" and the changelog's first entry, so a release does not break it; *added after review*), this SPEC
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`

## Risks

- **Reading real workbooks:** odd files (dates, rich text, merged cells) read differently. Mitigation: openpyxl-made fixtures with recorded CSV, compared byte for byte.
- **Zip bombs and hostile files:** RFP workbooks are untrusted. Mitigation: the same limits as `xlsx.py`, checked before inflating each entry, and a cap on total inflated size.
- **Excel refusing the written file:** Mitigation: the written file is read back with openpyxl in the check; the XML follows the minimal SpreadsheetML parts.
- Rollback: revert the commit. Irreversible: none.

## Non-goals

- Writing several sheets, styles beyond the bold frozen header, or formulas.
- Reading `.xls` (binary) or `.xlsb`.

## Plan

1. Record fixtures and their CSV with the current `xlsx.py` and openpyxl.
2. `xlsx.mts` and `tests/xlsx.test.mts`, test-first against the fixtures.
3. Arch workflows, settings, docs, run-tests, lint, version.
4. Validate, review, commit.

## Result

- AC-1: met — `scripts/run-tests --only xlsx` exit 0(188개). `xlsx.py`로 기록한 고정 파일 24개가 바이트 단위로 같고, 무작위 대조 엑셀 3,000개와 날짜 36,000개가 옛 결과와 같았다. 쓴 파일은 openpyxl로 다시 읽어 같은 행, 굵고 고정된 머리줄을 확인했다
- AC-2: met — 추적되는 `.py` 파일이 0개이고 `scripts/run-tests`가 exit 0(1,733개, 7.1초)
- AC-3: met — `docs` 밖에 `xlsx.py`, `uv run`, 실행 요건으로서의 openpyxl이 남지 않았다(남은 것은 그것을 금지하는 테스트 단언뿐). arch `allowed-tools`에 `xlsx.mts`가 있다
- AC-4: met — `scripts/typecheck` exit 0, `claude plugin validate .` exit 0(경고만)

빌드 중 정한 것:
- 날짜는 `xlsx.py`와 같이 `YYYY-MM-DDTHH:MM:SS`로 낸다(openpyxl이 늘 datetime을 줬다). 한국어·일본어 엑셀의 내장 날짜 서식(27~36, 50~58)은 openpyxl처럼 숫자로 두고 후속 과제로 남긴다.
- 1,800줄짜리 스크립트를 진입점과 `lib/` 모듈 6개(각 800줄 이하)로 나눴다.
- 고정 CSV의 CRLF와 줄 끝 공백을 지키려고 고정 폴더에 `.gitattributes`(`* -text -whitespace`)를 둔다.
- 리뷰에서 나온 적대적 입력(네임스페이스 4만 단계 중첩, 깊이 30만 문자열, 속성 20만 개)은 모두 선형으로 끝나게 고쳤고, 수정 전 코드에서 회귀 테스트가 실패하는 것을 리뷰어가 확인했다. EUC-KR과 Shift_JIS XML도 이제 읽는다.

리뷰 1: fail(blocking 4: 적대적 입력의 O(n²) 셋, 범위 밖 파일 둘 → 범위에 추가). 리뷰 2: pass. non-blocking 중 정수 자릿수 상한과 euc-kr 테스트도 고쳤다.

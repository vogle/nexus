---
id: SPEC-20261216-ts-migration
title: 스크립트와 테스트를 TypeScript(node:test)로 옮기고 개발 흐름을 빠르게 하기
status: completed        # draft → approved → implemented → completed
approved: 2026-12-16, by user ("1, 2 진행해주고 검사 스크립트도 .mts 로 바꿔주고. 끝까지 다 진행해"; Node 22.18+, 저장소 스크립트도 TS로, tsc는 npx)
completed: 2026-12-16, "refactor: move the scripts and tests to TypeScript run by Node"
---

# 스크립트와 테스트를 TypeScript(node:test)로 옮기고 개발 흐름을 빠르게 하기

## Intent

개발 속도가 나지 않는 원인은 두 가지였다(2026-12-16 측정).
- **테스트 구조:** 테스트는 Python인데 검사 스크립트는 Node라서 테스트마다 `node`를 새 프로세스로 띄운다. 전체 1,460개가 15개 병렬로 14.5초, 느린 모듈 여섯 개가 각각 6~15초 걸린다.
- **작업 방식:** builder가 지시에 따라 mutation 검사를 수십 번 돌리고, slice마다 전체 테스트를 돌리며, 진행 상황이 끝날 때까지 보이지 않는다.

그래서 스크립트와 테스트를 TypeScript로 옮겨 언어를 하나로 줄이고, 테스트는 `node:test`로 스크립트 함수를 직접 불러 프로세스를 띄우지 않게 한다. 결과는 테스트마다 바로 출력된다. `xlsx.py`(openpyxl)와 그 테스트만 Python으로 남는다.

사용자 결정(2026-12-16):
- 검사 스크립트(`trace-check`, `report-check`, `brief-check`, `aside-evidence`, `prose-check`)는 `.mts`로 바꾸고, 사용자 Node는 22.18 이상을 요구한다(Node 22.18·23.6부터 type stripping 기본, `nodejs.org/api/typescript.html`).
- 훅과 상태 스크립트(`guard.mjs`, `state.mjs`, 상태줄)는 오래된 Node에서도 돌아야 하므로 `.mjs`로 두고 JSDoc 타입을 붙여 `tsc --checkJs`로 검사한다.
- 저장소 스크립트(`render-agents`, `check-names`, `check-private-names`, `run-tests`)도 TS로 옮긴다.
- `tsc`는 `npx`로 그때그때 받는다(package.json 없이 의존성 0 유지).

## Requirements

- REQ-1: The five check scripts shall be `.mts` files run by `node` without a build step (erasable syntax only: no `enum`, runtime `namespace`, parameter properties, import aliases; `import type` for types; file extensions in imports), with the same command lines, output, exit codes and limits as today, and shall export their checking functions so tests can call them in-process.
- REQ-2: Every reference to a renamed script (skills, workflows, references, agent sources and their generated files, `allowed-tools`, hooks, AGENTS.md, READMEs, `.nexus/dev.yaml` lint) shall name the new file, and `scripts/render-agents --check` shall pass.
- REQ-3: `guard.mjs`, `state.mjs` and the status line script stay JavaScript, carry JSDoc types, and pass `tsc --noEmit --checkJs`; their behaviour does not change.
- REQ-4: The repository scripts `render-agents`, `check-names`, `check-private-names` and `run-tests` shall be TypeScript (`scripts/<name>.mts`) with the extensionless commands kept as thin wrappers (`exec node "<dir>/<name>.mts" "$@"`), so every documented command and the git hooks keep working, with the same output and exit codes.
- REQ-5: All tests except those of `xlsx.py` shall be `node:test` files (`tests/*.test.mts`) that cover at least what the Python tests covered (each Python test maps to a test with the same intent; counts reported per module), calling functions in-process where the script exports them and spawning a process only for CLI behaviour (exit codes, argv, stdin, file output).
- REQ-6: `scripts/run-tests` shall run the `node:test` files and the remaining Python tests in parallel, print one line per test file as it finishes (name, tests, time, result), and print a summary; `--only <pattern>` runs matching files only.
- REQ-7: A `tsconfig.json` at the root (noEmit, target esnext, module nodenext, allowImportingTsExtensions, rewriteRelativeImportExtensions off, erasableSyntaxOnly, verbatimModuleSyntax, strict, allowJs, with `// @ts-check` in the hook scripts) and the lint command shall type-check every `.mts` and the JSDoc'd `.mjs` through `scripts/typecheck` (it runs `tsc` from `npx -p typescript@5 -p @types/node@22` with the `--typeRoots` of that `npx` folder, since `tsc -p tsconfig.json` alone does not find `@types/node`) and keep ruff for `xlsx.py` and its test.
- REQ-8: Each pack's setup and the hub's setup shall check `node --version` and, below 22.18, say that the check scripts need Node 22.18 or newer and how to upgrade, and go on.
- REQ-9: The dev workflow shall run, during build, only the tests of the files a slice changes (`commands.test_one` or a pattern), and the whole suite once at validation (step 4); a mutation check runs only when the plan, the SPEC or a review asks for it; the parent records each finished slice with `state.mjs` (`--done <n> --total <n> --unit slices`) so the status line shows it.
- REQ-10: README, CHANGELOG (1.2.0, Node 22.18+), AGENTS.md checks section, `docs/design.md` and the plugin version (1.2.0) shall describe the change.

## Acceptance

- AC-1 (REQ-1, REQ-5): each check script's `node:test` file passes, and a run of each CLI on the repo fixtures gives the same output and exit code as before the change.
  verify: `scripts/run-tests --only check`
- AC-2 (REQ-2, REQ-4): no tracked file names an old script path; `scripts/render-agents --check`, `scripts/check-names`, `scripts/check-private-names --text README.md` work through their wrappers.
  verify: `scripts/render-agents --check && scripts/check-names`
- AC-3 (REQ-3, REQ-7): the type check passes.
  verify: `scripts/typecheck`
- AC-4 (REQ-5, REQ-6): the whole suite passes, faster than 14.5 s on this machine, with one line per file as it finishes.
  verify: `scripts/run-tests`
- AC-5 (REQ-8, REQ-9, REQ-10): the setup workflows, dev build workflow, test-design reference, builder agent source and docs say what the requirements say (tests).
  verify: `scripts/run-tests --only workflow`
- AC-6: the plugin manifest passes.
  verify: `claude plugin validate .`

## Scope

- write: `skills/*/scripts/` (rename to `.mts`, except `xlsx.py`), `skills/nexus/scripts/guard.mjs`, `state.mjs`, `statusline.sh` (JSDoc only, no behaviour change), every skill file, agent source and generated agent file that names a renamed script, `skills/nexus-dev/workflows/build.md`, `skills/nexus-dev/references/test-design.md`, `skills/nexus-dev/references/agents/builder.md`, each pack's and the hub's `workflows/setup.md` (Node check), `scripts/` (TS sources and wrappers), `tests/` (new `*.test.mts`, removed Python tests except `test_arch_xlsx.py`), `tsconfig.json` (new), `hooks/hooks.json` (paths only if needed), `.nexus/dev.yaml` (lint and test commands), `AGENTS.md` (checks section), `README.md`, `README.ko.md`, `README.ja.md`, `CHANGELOG.md`, `docs/design.md`, `.claude-plugin/plugin.json`, `.gitignore` (if needed), `THIRD_PARTY_NOTICES` and its copies and `evals/README.md` (test file names only; *added after review*), `skills/nexus-arch/references/design-template.md` (a test file name), this SPEC
- read-only: `evals/` (graders only if a script path appears there)
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`

## Risks

- **Behaviour drift in a port:** a rewritten check accepts or refuses something new. Mitigation: each Python test maps to a `node:test` test, and the CLIs are run on the fixtures before and after with the outputs compared.
- **Old Node on a user's machine:** the check scripts stop working below 22.18. Mitigation: hooks and status stay `.mjs`; setup checks the version and says how to upgrade.
- **Network for tsc:** `npx` downloads TypeScript the first time. Mitigation: only the lint needs it; tests and scripts do not.
- **A big diff:** many files. Mitigation: slices by area, an independent review, and the old and new outputs compared.
- Rollback: revert the commit. Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| Runtime TS | build step / Node type stripping | Type stripping: no build, no `dist/`, the plugin ships sources | Add a build |
| Hooks and status | `.mts` / `.mjs` + JSDoc | `.mjs` + JSDoc: they run on every session and must work on old Node | Convert later |
| Test runner | vitest / `node:test` | `node:test`: built in, no dependency, streams results | — |
| tsc | npx / package.json | npx, keeping zero dependencies (user's choice) | Add package.json |
| xlsx | port / keep Python | Keep: openpyxl has no dependency-free Node equivalent | Port later |
| Mutation checks | always / on request | On request: they cost most of a builder's time | — |

## Non-goals

- Changing what any check accepts or refuses.
- Porting `xlsx.py`.
- A bundled Nexus CLI binary.

## Plan

1. Check scripts of arch, qa, idea → `.mts`, their tests → `node:test`, references updated.
2. `prose-check` → `.mts`; `guard.mjs`, `state.mjs` JSDoc; their tests → `node:test`; `tsconfig.json`.
3. Repository scripts → `.mts` with wrappers; `run-tests` runner; their tests → `node:test`; lint command.
4. The remaining Python text tests → `node:test`.
5. Workflow changes (build, test-design, builder), Node check in setups, docs, CHANGELOG, version.
6. Validate, review, commit.

## Result

- AC-1: met — 검사 스크립트 다섯 개의 `node:test`가 통과하고, 옮기기 전 출력(`ts-baseline`)과 바이트 단위로 같다. 리뷰어가 55가지 입력으로 Node 26과 Node 22.18에서 옛 스크립트와 새 스크립트를 비교해 stdout·stderr·종료 코드가 모두 같았다
- AC-2: met — `scripts/render-agents --check` exit 0(0 stale), `scripts/check-names` exit 0, 옛 `.mjs`·`.py` 이름은 `docs/specs` 밖에 남지 않았다. `render-agents`가 만드는 30개 파일은 Python 판과 바이트 단위로 같다
- AC-3: met — `scripts/typecheck` exit 0(TypeScript 5.9.3)
- AC-4: met — `scripts/run-tests` exit 0, 1,570개, 11.9초(전에는 1,460개, 14.5초). 파일마다 끝나는 대로 한 줄을 찍는다. 가장 오래 걸리는 파일은 Python으로 남은 `test_arch_xlsx.py`다. `report-check` 테스트는 15.0초에서 1.5초가 됐다
- AC-5: met — `tests/workflow.test.mts` 45개 통과(Node 확인 기준값과 보고 줄을 고정한다)
- AC-6: met — `claude plugin validate .` exit 0(경고만)

빌드 중 정한 것:
- `tsc -p tsconfig.json`만으로는 `npx`로 받은 `@types/node`를 찾지 못해서 `scripts/typecheck`가 `--typeRoots`를 넘긴다.
- 각 스크립트의 CLI 진입 판정은 `argv[1]`이 실제 파일이 아닐 때 예외 없이 "진입점 아님"으로 본다(`state.mjs`의 같은 문제도 고쳤다).
- `check-private-names`는 UTF-8이 아닌 스테이지 파일에서 예전처럼 exit 2로 멈추고, 한글 경로를 따옴표 없이 보여 준다.
- `run-tests`는 파일마다 120초 제한이 있고(`--timeout`), `--only`는 `./`와 절대 경로도 받는다.
- 옮기는 중 헛돌던 테스트 두 개를 고쳤다: 워크플로가 부르는 스크립트를 `.mjs`로만 찾던 허용 목록 검사, 우연히 정렬이 맞던 "목록은 최신순" 검사.

리뷰: pass(blocking 0). non-blocking 8건과 원래 있던 문제 1건(`state.mjs` 진입 판정)을 고쳤다.

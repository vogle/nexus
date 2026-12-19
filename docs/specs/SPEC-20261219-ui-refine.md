---
id: SPEC-20261219-ui-refine
title: 고른 시안을 다시 만들지 않고 다듬는 ui 반복 루프
status: completed        # draft → approved → implemented → completed
approved: 2026-12-19, by user ("1,2,3,4 모두 가벼운것부터 진행해주고 모두 승인으로해서 끝까지 완료 해줘"); digest: ffb9ffda3e291d101c72bc3a70514a5c657ba9832888083322e9600170a4151a
completed: 2026-12-19, "feat(ui): refine the picked sketch in place, with a gallery and import"
---

# 고른 시안을 다시 만들지 않고 다듬는 ui 반복 루프

## Intent

`ui` 팩 1.4.1의 `direction`은 시안 세 개를 만들고 하나를 고르면 바로 `DESIGN.md`로 넘어간다. 고른 뒤에 "색을 조금 더 어둡게" 같은 수정이 이어지면 시안을 새로 만들게 되고, 그러면 좋았던 부분까지 바뀌고 이전 상태로 돌아갈 길도 없다. 사용자는 이 흔들림과 반복 비용을 문제로 짚었고, Google Stitch 같은 외부 도구를 쓰면 어떨지 물었다.

조사(2026-12-17)에서 잘 만든 디자인 스킬들은 처음부터 다시 만들지 않았다. Impeccable `live`는 변형안을 소스에 바로 쓰고, gstack design-shotgun은 비교 보드와 한 줄 선택을 쓰고, Hallmark는 토큰만 바꾼다. Stitch는 브리프와 코드가 Google로 가고, 크레딧 한도가 바뀌어 왔고, AI스러움을 피한다는 근거가 없었다.

그래서 이 변경은 D안을 만든다. 탐색은 지금처럼 시안 세 개로 하고, 고른 뒤에는 그 파일만 조금씩 고치며 버전 이력을 남긴다. 시안은 토큰 블록 하나에 색·서체·간격을 모아서 수정이 그 블록에 머물게 한다. 시안과 버전을 나란히 보는 로컬 갤러리를 두고, Stitch는 사용자가 직접 내보낸 파일을 가져오는 통로로만 둔다.

## Requirements

- REQ-1: Each sketch shall declare its tokens in one `:root` block at the start of its first `<style>` element, named as the `DESIGN.md` token names are (`--color-<name>`, `--font-display`, `--font-text`, `--radius-<name>`, `--space-<n>`), and use only those variables for color, typeface and radius in the rest of its CSS.
- REQ-2: `design-check sketch` shall report `token-block` as a gap when a sketch has no such `:root` block, and `raw-token` as a gap when a color, a font family or a radius outside that block is written as a literal value instead of a variable.
- REQ-3: When the user picks a sketch, `direction` shall enter a refine loop on that one file: each round edits only the lines the request needs, saves the previous state as `<ui_dir>/<id>/history/<sketch>.v<n>.html` before the edit, shows a table of the token values that changed (old, new) and the screenshots, and asks for the next change, "go back to v<n>", or done.
- REQ-4: The refine loop shall make new sketches only when the user asks for another direction, recording each picked and rejected version with the user's reason under `taste` (`what: sketch-b@v3`).
- REQ-5: When the user says done, `direction` shall fill the `DESIGN.md` tokens from the `:root` block of the final version, so the sketch and the `DESIGN.md` hold the same values and `design-check doc` passes before approval ①. · failure: none — a value the `:root` block lacks is asked for, as today.
- REQ-6: The pack shall provide `scripts/sketch-gallery.mts` (Node only) that writes `<ui_dir>/<id>/gallery.html` showing every sketch and every version in the folder side by side at the widths given (default 1280 and 375) in iframes, with each frame's name, and, with `--serve`, serves the folder on `127.0.0.1` only (a free port, printed) and reloads the page when a file in the folder changes, stopping on Ctrl-C or after an idle limit.
- REQ-7: The gallery server shall serve only files inside `<ui_dir>/<id>/`, refuse any other path (including `..`, encoded traversal and symlinks out of the folder), never bind to an address other than `127.0.0.1`, and add no script to the sketches themselves (the reload script lives only in `gallery.html`).
- REQ-8: When `direction` runs with `--import <path>`, it shall read a file the user exported from another tool (a `DESIGN.md`, or an HTML file or a zip holding one), turn it into `sketch-d.html` in the sketch format (tokens in the `:root` block), run the same checks as the other sketches, and show it as a fourth candidate.
- REQ-9: The pack shall never call Google Stitch or another design service; `--import` reads only the path the user gave, unpacking a zip into a temporary folder with the same limits the arch Excel reader uses against zip bombs (entry count, total size, no path outside the folder).
- REQ-10: Text the pack writes in these steps shall pass `prose-check` for `language.docs`, as the other ui steps do.
- REQ-11 (REQ-3): IF an edit makes `design-check sketch` or `lint` fail, THEN direction shall fix it before showing the round, or restore the previous version and say why.
- REQ-12 (REQ-8): IF the imported file cannot be read or fails a check it cannot be fixed for, THEN direction shall say which and continue with the other sketches.

## Acceptance

- AC-1 (REQ-1, REQ-2): a sketch with a `:root` block and only variables passes `design-check sketch`; one without the block fails `token-block`; one with a literal color, font or radius outside the block fails `raw-token`; the sample sketches pass after they are updated.
  verify: `scripts/run-tests --only design-check`
- AC-2 (REQ-6, REQ-7): `sketch-gallery` writes a gallery listing every sketch and version; the server binds to 127.0.0.1, serves a sketch, refuses `../`, `%2e%2e/`, an absolute path and a symlink pointing out, and sends a reload event when a file changes.
  verify: `scripts/run-tests --only sketch-gallery`
- AC-3 (REQ-8, REQ-9, REQ-12): import turns a `DESIGN.md` fixture and an HTML fixture into `sketch-d.html` that passes the checks, refuses a zip with a `../` entry, too many entries or too large a total, and the workflow text names no design service call.
  verify: `scripts/run-tests --only ui`
- AC-4 (REQ-3, REQ-4, REQ-5, REQ-10, REQ-11): `direction.md`, `formats.md` and the settings schema say what the requirements say: the refine loop, the history names, the token table, going back, `taste` versions, `DESIGN.md` from the final `:root`.
  verify: `scripts/run-tests --only ui-workflows`
- AC-5 (REQ-3, REQ-5): the eval case for direction covers a pick followed by one change request: the sketch is edited (not rewritten), `history/` holds v1, and the change table appears (run once after build).
  verify: `claude plugin eval . --case ui-direction-refine --scaffold --no-publish --ablation none --runs 1 --allow-tools Bash Write Edit` (manual run)
- AC-6: the whole suite, the type check, the agent render check, the name check and the plugin manifest pass.
  verify: `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && scripts/check-names && claude plugin validate .`

## Scope

- write: `skills/nexus-ui/` (`SKILL.md` allowed-tools, `workflows/direction.md`, `workflows/build.md` if it names the sketch format, `references/formats.md`, `references/ui-schema.json`, `references/ui-template.yaml`, `references/browsers.md`, `scripts/design-check.mts` and its lib files, `scripts/sketch-gallery.mts` (new), an import helper under `scripts/` (new), `references/agents/reviewer.md` only if it reads sketches), generated agent files, `tests/design-check.test.mts`, `tests/ui.test.mts`, `tests/ui-workflows.test.mts`, `tests/sketch-gallery.test.mts` (new), `tests/fixtures/ui/`, `tests/helpers/ui.mts`, `evals/ui-direction-refine/` (new), `evals/README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `README.md`, `README.ko.md`, `README.ja.md` (only if they describe direction), `docs/design.md`, this SPEC
- read-only: `skills/nexus-arch/scripts/lib/xlsx-zip.mts` (the zip limits to reuse or copy), other packs, `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- 갤러리 서버는 로컬 포트를 연다. 대책: 127.0.0.1만, 폴더 밖 경로 거부, 쉬면 스스로 멈춤(REQ-6, REQ-7). 서버 없이 `gallery.html`만 열어도 보이게 한다.
- `raw-token`이 지금 시안들을 깨뜨린다. 대책: 샘플 시안과 eval 고정 파일을 같은 변경에서 고친다. 이미 사용자가 만든 시안에는 규칙을 소급하지 않고 refine 루프에 들어갈 때 토큰 블록으로 옮긴다.
- 가져온 파일은 신뢰할 수 없는 입력이다. 대책: 같은 sketch 검사, zip 한도, 사용자가 준 경로만(REQ-9).
- Rollback: 커밋을 되돌린다. 사용자 프로젝트의 `history/` 파일은 남지만 해가 없다.
- Irreversible: none.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 반복 방식 | 매번 새로 / 같은 파일 수정 | 같은 파일 수정 + 이력: 좋았던 부분을 지키고 되돌릴 수 있다 | — |
| 토큰 위치 | 흩어진 값 / `:root` 블록 | `:root` 블록: 수정이 블록에 머물고 `DESIGN.md`와 값이 같다 | — |
| 비교 화면 | 스크린샷만 / 로컬 갤러리 | 갤러리 추가(스크린샷도 유지): 버전을 나란히 본다 | 갤러리 빼기 |
| Stitch | 호출 / 가져오기만 / 안 씀 | 가져오기만: 개인 정보와 쿼터, 품질 근거 부족 | `--import` 빼기 |
| 세부 조정 | 시안에서 / 개발 서버에서 | build의 개발 서버(지금 build 6단계와 같다): 이번 변경은 build를 바꾸지 않는다 | — |

## Non-goals

- Stitch나 다른 디자인 서비스의 API·MCP 호출.
- build 단계의 개발 서버 HMR 연동 변경.
- 이미지 생성 시안.
- 여러 사람이 함께 보는 공유 갤러리.

## Plan

1. `:root` 토큰 블록과 `token-block`·`raw-token` 규칙, 샘플 시안 갱신, 테스트 먼저 (AC-1).
2. `sketch-gallery.mts`와 서버 보안 테스트 (AC-2).
3. `--import`와 zip 한도 (AC-3).
4. `direction.md` refine 루프, `formats.md`, 스키마·템플릿 (AC-4).
5. eval 사례 `ui-direction-refine` (AC-5, 부모가 실행).
6. CHANGELOG, 버전, README, 설계 문서, 전체 검사 (AC-6).

## Result

- AC-1: met — `scripts/run-tests --only design-check` exit 0 (221 tests; 새 `token-block`·`raw-token` 12개: `:root` 블록과 변수만 쓰면 통과, 블록이 없거나 첫 `<style>` 처음이 아니거나 `--color-primary`·`--font-display`·`--font-text`가 없으면 `token-block`, 블록 밖의 색(hex·rgb·hsl·oklch·이름)·서체·반지름 리터럴과 인라인 style은 `raw-token`, `var(--…)`·`inherit`·`currentColor`·`transparent`·`0`·`@font-face`는 통과. 샘플 시안 셋과 시험용 페이지는 토큰 블록으로 고쳤고 기존 보안 시험은 그대로 통과)
- AC-2: met — `scripts/run-tests --only sketch-gallery` exit 0 (26 tests; gallery.html에 시안과 버전이 모두 있고 너비마다 iframe, 서버는 127.0.0.1에 붙고 시안을 그대로 주며, `../`·`%2e%2e/`·절대 경로·NUL·역슬래시·폴더 밖 symlink·다른 Host를 거부하고, 파일이 바뀌면 reload 이벤트, 쉬면 멈추고 Ctrl-C에 exit 0)
- AC-3: met — `scripts/run-tests --only ui` exit 0 (156 tests; `tests/ui.test.mts`의 import 11개: DESIGN.md와 HTML 고정 파일이 `sketch-d.html`로 바뀌어 sketch·lint 검사를 통과하고, `../`·절대 경로·역슬래시 항목이 든 zip, 항목 200개 초과, 합계 8 MiB 초과, 크기가 맞지 않는 zip을 거부하며 임시 폴더는 남지 않고, 서비스 호출이나 네트워크 모듈은 없다)
- AC-4: met — `scripts/run-tests --only ui-workflows` exit 0 (68 tests; refine 루프, `history/` 이름, 토큰 표, 되돌아가기, `taste`의 `sketch-b@v3`, `:root`에서 `DESIGN.md`로, 갤러리와 `--import`, 설정 스키마의 `what`)
- AC-5: met — eval 두 사례 1.00(ui-direction-refine 13/13, ui-direction-sketches 12/12), 2026-12-19
- AC-6: met — `scripts/run-tests && scripts/typecheck && scripts/render-agents --check && scripts/check-names && claude plugin validate .` exit 0 (2645 tests in 44 files)

REQ-12: `sketch-import`는 읽지 못한 파일은 exit 2(이유는 stderr), 검사를 통과하지 못하는 시안은 exit 1(틈은 stdout)이고 어느 쪽도 파일을 쓰지 않는다. `direction`의 5단계가 이때 어느 파일의 어느 틈인지 말하고 시안 셋으로 이어 가라고 적는다.

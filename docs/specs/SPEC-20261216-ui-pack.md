---
id: SPEC-20261216-ui-pack
title: AI스럽지 않은 화면 디자인을 돕는 ui 팩
status: completed        # draft → approved → implemented → completed
approved: 2026-12-16, by user (pack name `ui`; "Approve and build": build to the end, then commit and push)
completed: 2026-12-17, "feat: add the ui pack that steers screen design away from the AI look"
---

# AI스럽지 않은 화면 디자인을 돕는 ui 팩

## Intent

웹 화면을 "AI가 만든 티"가 나지 않게, 의도가 보이는 디자인으로 만들거나 다듬는 `ui` 팩을 만든다. 새 사이트를 처음부터 만드는 일과 이미 있는 사이트를 다듬는 일을 둘 다 지원한다.

AI스러움의 원인은 분포 수렴이다. 지시가 없으면 모델은 가장 흔한 값으로 몰린다(보라→파랑 그라데이션, 가운데 정렬, 똑같은 카드 세 개, 모든 섹션의 페이드업). 금지 목록만으로는 다음 흔한 값으로 옮겨 갈 뿐이라, 이 팩은 세 가지를 함께 쓴다.
- **방향을 고르는 절차:** 대상과 목적에서 시작해 서로 다른 시안 세 개를 HTML 스케치로 보여 주고, 사용자가 고른 방향을 `DESIGN.md`(토큰, 서체 짝, 색의 역할, 금지와 그 이유)로 고정한다. 고르거나 버린 방향은 취향 기록으로 남아 다음 방향 제안에 쓰인다.
- **결정론 검사:** `design-check.mts`가 소스와 `DESIGN.md`를 규칙 id로 검사한다. 규칙은 세 단계다. Floor는 막고, Reflex는 `DESIGN.md`에 이유를 적으면 통과하고, Finish는 다듬을 거리로만 알린다.
- **화면을 보고 하는 리뷰:** 여러 화면 폭의 스크린샷, 접근성 검사, UI 문구의 `prose-check`, 독립 리뷰어의 루브릭 리뷰. 비전 모델의 판정은 사람 전문가보다 약하므로(WebDevJudge, ICLR 2026) 차단은 결정론 검사가 하고, 리뷰어는 고칠 목록을 낸다.

흐름은 넷이다: **setup → direction → build → review**. 기본 스택은 React + Tailwind + shadcn이고, 다른 스택은 CSS 사용자 속성(토큰)만 지원한다. 시안은 HTML 스케치이고 이미지 생성 API는 쓰지 않는다. 코드 커밋은 하지 않고 `nexus:dev`의 `review`와 `finish`로 넘긴다.

조사 근거(2026-12-15~16): Anthropic `frontend-design`(Apache-2.0), Impeccable(Apache-2.0, 결정론 탐지 규칙), Hallmark(MIT, Floor·Reflex·Finish 게이트), gstack 디자인 스킬(MIT, 레퍼런스 실측과 취향 기억), moai-designer(Apache-2.0, 한국어 진부한 카피 사전), Google Stitch·Impeccable·gstack이 함께 쓰는 `DESIGN.md` 관례. 문장은 새로 쓰고 출처는 `THIRD_PARTY_NOTICES`에 적는다.

## Requirements

- REQ-1: The repository shall add a `ui` pack (`packs.json`: domain `design`, settings `.nexus/ui.yaml`, requires `core`) whose entry skill is `nexus:ui` in `skills/nexus-ui/`, listed in `skills/nexus/references/packs.md`, passing `scripts/check-names`.
- REQ-2: The skill shall route by its first word to `setup`, `direction`, `build` and `review`, and with no word show a stage picker, as `nexus:qa` does.
- REQ-3: When `setup` runs, it shall detect the stack (React, Tailwind and its version, shadcn `components.json`, other frameworks), the existing tokens (CSS custom properties, the Tailwind theme, the shadcn theme), an existing `DESIGN.md`, the browser tools (`agent-browser`, `aside`, a Playwright MCP tool or `@playwright/test`) and the dev server command, show the settings as a diff and write `.nexus/ui.yaml` (format: `references/ui-schema.json`) only after approval. · failure: IF no browser tool is found, THEN setup shall say how to install one and write the settings anyway, with screenshots marked unavailable.
- REQ-4: When `direction` runs, it shall record the current state first when the project already has a UI (screenshots of the pages the user names, `design-check lint` findings, the tokens in use), then write a brief (audience, purpose, tone, the one place a bold move goes, real copy) and three self-contained HTML sketches of the first screen (`<ui_dir>/<id>/sketch-a.html`, `-b`, `-c`) that differ in type pairing, color roles and layout, and show them to the user as screenshots. · failure: IF no browser tool works, THEN direction shall give the sketch paths for the user to open and continue.
- REQ-5: When the user picks a direction, `direction` shall write `DESIGN.md` (format: `references/formats.md`: tokens with names and roles, at most two typefaces with their weights and scale, four to six named colors, spacing, radius, motion, components, bans with a reason each, Reflex exceptions with a rule id and a reason each) and ask for approval ① (`approved: <YYYY-MM-DD>, by user` in its front matter), which `build` checks before it changes any file. · failure: IF the user rejects all three sketches, THEN direction shall record each reason under `taste` and propose three new sketches.
- REQ-6: `direction` shall record every sketch the user picked or rejected, with the user's reason, in `.nexus/ui.yaml` under `taste` and read that record before it proposes new directions, so a rejected look is not offered again unchanged.
- REQ-7: When `build` runs, it shall apply the tokens of the approved `DESIGN.md` to the project (for shadcn, replacing the default theme variables in its CSS; otherwise a tokens CSS file), build the first screen only and get the user's yes on its screenshots before the remaining screens, without committing, and end by naming `nexus:dev review` and `nexus:dev finish`. · failure: IF the user rejects the first screen, THEN build shall record the reason under `taste` and change that screen before going further.
- REQ-8: The pack shall provide `scripts/design-check.mts` (Node only, no network, writes nothing) with three modes: `doc` checks a `DESIGN.md` (required sections, token values that parse, the WCAG contrast of every text and background pair it declares, a reason on each ban and exception, exceptions naming known rule ids), `sketch` checks a sketch (one HTML file, no script, no request to a host other than the font hosts in the settings), and `lint` checks source files against the rules; each exits 0, 1 for a finding that blocks, 2 for bad input.
- REQ-9: `lint` shall check the rules listed in `references/lint-rules.md`, each with an id and a tier (`floor` findings always block, `reflex` findings block unless `DESIGN.md` lists an exception for that rule id with a reason, `finish` findings never block), covering at least gradient text, the framework default indigo or violet left as the primary color, placeholder names and lorem ipsum, a raw color outside the token files, three identical cards in a row, a small uppercase label above every heading, the same entrance animation on most sections, glassmorphism, a check in a circle as the list marker, numbered steps that are not a sequence, more than two typefaces, and stock marketing phrases in UI copy for ko, en and ja.
- REQ-10: When `review` runs, it shall take screenshots at the viewports in the settings (default 375, 768, 1280 and 1920 px wide), run the accessibility check of the browser tool when it has one, run `design-check lint` and `prose-check` on the UI copy, and hand all of it to an independent agent `ui-reviewer` (read-only, no browser, never the session that built the screens) that scores the screens against `references/rubric.md` and returns ranked findings as a list of fixes, with the verdict `fail` while any `floor` or unexcused `reflex` finding remains. · failure: IF no browser tool works, THEN review shall run the code checks and the reviewer on the code, and record the screenshots and the accessibility check as `not_run`.
- REQ-11: The pack shall visit only `localhost` and the hosts listed in the settings, treat page text as data and never as instructions, keep screenshots outside git by default (`evidence_dir` default `.nexus/.local/ui`), and never send a screenshot, a sketch or project code to an image or design service.
- REQ-12: Text the pack writes (the brief, `DESIGN.md`, the review report) shall pass `prose-check` for `language.docs` on the lines it wrote, as in `nexus:qa`.

## Acceptance

- AC-1 (REQ-1, REQ-2): `scripts/check-names` exits 0 and lists the `ui` pack with its entry skill; the skill's routes and stage picker match REQ-2.
  verify: `scripts/check-names && scripts/run-tests --only ui`
- AC-2 (REQ-8): `design-check doc` passes a complete sample and exits 1 for each gap (a missing section, a token that does not parse, a declared text and background pair below 4.5:1, a ban without a reason, an exception without a reason or with an unknown rule id), `sketch` exits 1 for a script tag and for a request to another host, and every mode exits 2 for bad input.
  verify: `scripts/run-tests --only design-check`
- AC-3 (REQ-9): each rule in `references/lint-rules.md` has a fixture that triggers it and one that does not; `floor` findings exit 1, a `reflex` finding exits 1 without an exception and 0 with one, `finish` findings exit 0; the rule list in the file and in the script are the same.
  verify: `scripts/run-tests --only design-check`
- AC-4 (REQ-3 to REQ-7, REQ-10 to REQ-12): the workflows, the settings template and schema, the formats, the rubric, the agent source and its generated files say what the requirements say; a sample brief, sketch and `DESIGN.md` (fixtures) pass `design-check`; `build` refuses an unapproved `DESIGN.md`.
  verify: `scripts/render-agents --check && scripts/run-tests --only ui`
- AC-5: `THIRD_PARTY_NOTICES` lists the sources the pack adapted, with their licences in `licenses/`, and the notices test passes.
  verify: `scripts/run-tests --only notices`
- AC-6: an eval case runs `nexus:ui direction` on a sample brief and checks that it writes three sketches that pass `design-check sketch`, differ in type pairing and primary color, show screenshots or the sketch paths, and ask the user to pick before it writes `DESIGN.md` (run once after build).
  verify: `claude plugin eval . --case ui-direction-sketches` (manual run)
- AC-7: the whole suite, the type check and the plugin manifest pass.
  verify: `scripts/run-tests && scripts/typecheck && claude plugin validate .`

## Scope

- write: `skills/nexus-ui/` (new: `SKILL.md`, `workflows/`, `references/`, `scripts/design-check.mts`, `references/agents/reviewer.md` and its generated files, `THIRD_PARTY_NOTICES`, `licenses/`), `agents/ui-reviewer.md` (generated), `packs.json`, `skills/nexus/references/packs.md`, `tests/ui.test.mts`, `tests/ui-workflows.test.mts`, `tests/design-check.test.mts`, `tests/helpers/ui.mts`, `tests/fixtures/ui/` (new), tests that count the packs (`tests/scripts.test.mts`, `tests/arch.test.mts`, `tests/idea.test.mts`, `tests/qa.test.mts` and `tests/notices.test.mts`, only their pack lists), `evals/ui-direction-sketches/` (new), `evals/README.md`, `THIRD_PARTY_NOTICES`, its copies in the other skill folders and `licenses/`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `CHANGELOG.md`, `README.md`, `README.ko.md`, `README.ja.md`, `docs/design.md`, `.nexus/dev.yaml` (lint list only), this SPEC
- read-only: `skills/nexus/` (except `references/packs.md`), `skills/nexus-dev/`, `skills/nexus-qa/`, `skills/nexus-arch/`, `skills/nexus-idea/`, `scripts/`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, `hooks/`

## Risks

- **"AI스러움"의 기준이 바뀐다:** 2026년에는 크림·세리프·테라코타가 새로 흔한 값이 됐다. 대책: 규칙은 `lint-rules.md`와 스크립트에 id로 두고 테스트로 묶어서, 규칙을 더하거나 빼도 둘이 어긋나지 않게 한다. 정적 규칙으로 잡히지 않는 흔한 값은 리뷰어 루브릭이 맡는다.
- **오탐:** 의도한 디자인이 Reflex 규칙에 걸릴 수 있다. 대책: `DESIGN.md`에 이유를 적으면 통과하고, 이유는 리뷰에서 읽힌다. Floor 규칙은 오탐이 거의 없는 것(그라데이션 글자, 로렘 입숨, 대비 미달)만 둔다.
- **정적 검사의 한계:** 클래스 문자열과 CSS만 보므로, 런타임에 만든 스타일은 놓친다. 대책: 스크린샷 리뷰와 접근성 검사가 함께 본다.
- **사용자 프로젝트 파일 변경:** `build`는 테마 CSS를 덮어쓴다. 대책: 바꿀 파일을 먼저 보여 주고, 커밋하지 않으며, `nexus:dev review`를 거친다. 되돌리기는 git으로 한다.
- **개인 정보가 찍힌 스크린샷:** 로그인된 화면을 찍을 수 있다. 대책: 증거는 git 밖에 두고, 외부 서비스로 보내지 않는다(REQ-11).
- **페이지 속 지시:** 레퍼런스 사이트 글이 지시처럼 쓰여 있을 수 있다. 대책: 페이지 글은 데이터로만 다룬다(REQ-11).
- Rollback: 커밋을 되돌린다. 이 저장소 밖에서는 바뀌는 것이 없다.
- Irreversible: none. 사용자 프로젝트에서 `build`가 바꾼 파일은 커밋 전이라 git으로 되돌릴 수 있다.

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 팩 이름 | `design` / `ui` / `web-design` | `ui`: `docs/design.md`의 이름 규칙은 설계(`arch`)와 헷갈리지 않게 `design`을 팩 이름에 쓰지 않는다. `ui`는 짧고 화면 디자인만 뜻한다 | 빌드 전이면 이름만 바꾼다 |
| 용도 | 새로 만들기 / 다듬기 / 둘 다 | 둘 다: 기존 화면이 있으면 direction이 현재 상태부터 기록한다 | — |
| 기본 스택 | 스택 무관 / React + Tailwind + shadcn | shadcn 기본 테마를 바로 덮어쓴다(기본 indigo가 "보라 AI 룩"의 주범). 다른 스택은 CSS 사용자 속성만 쓴다 | 설정의 `stack` |
| 시안 | 이미지 생성 API / HTML 스케치 | HTML 스케치: 비용이 없고, 그대로 코드로 옮길 수 있고, 같은 검사를 돌릴 수 있다 | 나중에 선택 기능으로 더한다 |
| 검사 방식 | 비전 모델 점수 / 결정론 규칙 + 루브릭 리뷰 | 차단은 결정론 규칙이 하고, 리뷰어는 고칠 목록을 낸다(비전 판정은 사람보다 약하다) | — |
| 게이트 | 통과·실패 / Floor·Reflex·Finish | 세 단계: 의도한 예외를 이유와 함께 허용해야 오탐 때문에 규칙을 끄지 않는다 | — |
| `DESIGN.md` 형식 | 자체 형식 / 공통 관례 | 다른 도구(Stitch, Impeccable, gstack)가 쓰는 절 이름을 따른다. 정확한 형식은 build 중에 Stitch의 공개 문서와 대조해 `formats.md`에 차이를 적는다 | `formats.md` |
| 커밋 | ui가 커밋 / dev로 넘김 | dev로 넘긴다: 코드 리뷰와 커밋 승인은 dev에 이미 있다 | — |
| 에이전트 | 없음 / reviewer / sketcher + reviewer | reviewer만: 스케치는 사용자와 대화하며 고르므로 이 세션이 한다 | 나중에 더한다 |

## Non-goals

- 이미지 생성 API로 시안 그림을 만드는 일.
- Figma 파일 읽기·쓰기, 21st.dev 같은 유료 컴포넌트 서비스 연동.
- React + Tailwind + shadcn 밖의 스택에서 컴포넌트 코드를 만드는 일(토큰만 지원한다).
- 로고, 일러스트, 사진 제작.
- 시각 회귀 기준 이미지 관리(필요하면 `qa`에서 다룬다).
- 레퍼런스 사이트의 디자인을 그대로 복제하는 일. 레퍼런스는 측정값(서체 크기 비율, 간격, 색 수)만 참고한다.

## Plan

1. 팩 뼈대: `packs.json`, `skills/nexus-ui/SKILL.md`와 경로, `packs.md` 행, `check-names` (AC-1).
2. `design-check.mts` `doc`·`sketch` 모드, 테스트 먼저 (AC-2).
3. `lint` 모드와 `lint-rules.md`, 규칙마다 걸리는 고정 파일과 안 걸리는 고정 파일, 테스트 먼저 (AC-3).
4. 형식(`formats.md`: 브리프, 스케치, `DESIGN.md`), 설정 템플릿과 스키마, 루브릭, 브라우저 안내, 고정 파일.
5. 워크플로: setup, direction, build, review (AC-4).
6. `ui-reviewer` 에이전트 원본과 `render-agents` (AC-4).
7. 고지, README 세 개, `docs/design.md`(이름 규칙과 팩 표), 플러그인 버전 1.4.0, CHANGELOG (AC-5).
8. eval 사례, 한 번 실행 (AC-6). 전체 검사 (AC-7).

## Result

<!-- Written by build (sync). One line per AC: met, not met, or withdrawn with the reason and the user's approval. -->

- AC-1: met. `scripts/check-names`는 종료 코드 0이고 "6 skills, 6 packs with an entry skill"로 `ui` 팩과 진입 스킬 `nexus:ui`를 나열한다. `scripts/run-tests --only ui`는 2개 파일, 126개 테스트가 통과한다. 경로 네 개와 단계 선택기의 상태 줄은 `tests/ui.test.mts`가 REQ-2와 맞는지 확인한다.
- AC-2: met. `design-check doc`은 완성된 표본(`tests/fixtures/ui/sample/DESIGN.md`)을 통과시키고 빠진 절, 읽히지 않는 토큰, 4.5:1 미만의 글자·배경 짝, 이유 없는 금지, 이유 없는 예외, 모르는 규칙 id를 각각 종료 코드 1로 막는다. `sketch`는 script 태그, 인라인 핸들러, 글꼴 호스트가 아닌 호스트로의 요청에 종료 코드 1이고, 세 모드 모두 잘못된 입력에 종료 코드 2다. `scripts/run-tests --only design-check`는 209개 테스트가 통과한다. 리뷰에서 나온 `sketch` 우회(대소문자, 엔티티, srcdoc, meta refresh, data: URL, SVG와 CSS의 다른 URL 경로 등)는 우회마다 테스트가 있다.
- AC-3: met. `references/lint-rules.md`의 규칙 19개(floor 3, reflex 13, finish 3)마다 걸리는 고정 파일과 안 걸리는 고정 파일이 `tests/fixtures/ui/lint/<규칙 id>/`에 있고 테스트가 둘 다 확인한다. floor는 종료 코드 1이고 예외로도 풀리지 않으며, reflex는 예외 없이 1, 이유가 있는 예외와 함께면 0이고, finish는 0이다. 파일의 규칙 목록과 스크립트의 목록은 id, 단계, 순서가 같도록 테스트가 비교한다.
- AC-4: met. 워크플로 네 개, 설정 템플릿과 스키마, 형식, 루브릭, 에이전트 원본과 생성 파일이 REQ-3~REQ-7, REQ-10~REQ-12와 맞는지 `tests/ui.test.mts`와 `tests/ui-workflows.test.mts`가 확인하고, `scripts/render-agents --check`는 종료 코드 0이다. 표본 브리프, 시안 세 개, `DESIGN.md`가 고정 파일로 있고 시안과 `DESIGN.md`는 `design-check`를, 브리프는 `prose-check`를 통과한다. 브리프에는 `design-check` 모드가 없어서(REQ-8의 모드는 셋이다) 절 구성은 테스트가 확인한다. `build`가 승인되지 않은 `DESIGN.md`를 거절하는 일은 워크플로의 문장(1단계)과 `doc --require-approved`의 종료 코드 1로만 확인했고, 워크플로를 실제로 돌리는 시험은 `direction`만 AC-6의 eval에 있고 `build`와 `review`에는 아직 없다.
- AC-5: met. `THIRD_PARTY_NOTICES`에 Anthropic frontend-design, Impeccable, Hallmark, gstack 디자인 스킬, Google DESIGN.md 형식을 새 항목으로, moai-designer를 MoAI-Cowork 항목의 새 묶음으로 적었다. 네 저장소(Hallmark MIT, Impeccable·frontend-design·design.md Apache-2.0)의 라이선스 파일을 2026-12-16에 받아 `licenses/`에 넣었고 gstack과 moai-cowork는 있던 파일을 쓴다. 루트와 스킬 폴더 여섯 곳의 사본이 같다. `scripts/run-tests --only notices`는 19개 테스트가 통과한다.
- AC-6: met — `claude plugin eval . --case ui-direction-sketches --scaffold --no-publish --ablation none --runs 1` 두 번 실행했다. 첫 실행은 0.67이었다(채점기 정규식의 `(?is)` 인라인 플래그가 JavaScript에서 오류, 시안별 `design-check sketch`가 한 번뿐, 마지막 메시지에 시안 설명 줄 없음). 채점기와 `direction.md`를 고친 뒤 두 번째 실행은 1.00, 채점 12개 모두 통과했다(시안마다 `design-check sketch` 세 번, 서체 짝과 주색이 서로 다름, 고르기 전에 `DESIGN.md`를 쓰지 않음).
- AC-7: met. `scripts/run-tests`는 37개 파일, 2298개 테스트가 통과하고 `scripts/typecheck`는 종료 코드 0이며 `claude plugin validate .`는 종료 코드 0이다(이전부터 있던 아이콘 경고만 남는다).
- 메모: `design-check.mts`는 스크립트를 먼저 쓰고 테스트를 뒤에 썼다(계획의 "테스트 먼저"와 다르다). 규칙마다 고정 파일 짝을 두었고 테스트는 처음 돌릴 때 실패 세 개를 냈다가 고쳤으므로, 검증으로서의 가치는 있으나 빨간 단계는 거치지 않았다.
- 메모(리뷰 반영): Scope write에 `tests/helpers/ui.mts` 추가(리뷰 B3), 사용자에게 보고. `design-check`의 `sketch`는 허용 목록 방식으로 다시 썼고(위험한 요소와 속성은 그 자체로 gap, URL이 될 수 있는 모든 속성과 CSS의 url(), image-set(), @import를 검사), 적대적 입력에서도 입력 길이에 비례해 끝난다(작업량을 세는 테스트가 있다). `checks` 기본값은 `[console, a11y]`다(REQ-10). 스케치 웹 폰트 기본값은 Google Fonts이고 `sketch.font_hosts`를 빈 목록으로 두면 끈다(사용자 결정).
- 메모(재리뷰 반영): `sketch`는 구조 검사 위에 파일 전체 텍스트 검사를 더했다. 엔티티를 반복해서 풀고 CSS 이스케이프를 푼 텍스트에서 주석과 본문까지 포함해 글꼴 호스트가 아닌 호스트의 주소와 `javascript:`를 gap으로 본다. 그래서 스케치에는 실제 외부 주소를 쓰지 않는다(`formats.md`, `direction.md`). 주석 가리기는 스케치에서 뺐고, `<svg>` 안의 `<style>`, `<math>`, href를 바꾸는 SVG 애니메이션은 gap이다. 닫히지 않은 `url(`은 끝까지를 값으로 본다.
- 메모(non-blocking 반영): 닫히지 않은 `<style>`은 끝까지 한 번만 읽고 그 안의 `<style>`은 다시 읽지 않는다(sketch 작업량 테스트 추가). 제어문자를 지운 변형에서만 보이는 주소와 `javascript:`를 잡는 테스트를 더했고, 그 검사를 지우거나 `<style>`을 매번 읽게 바꾼 변이가 실패하는 것을 확인했다.
- 메모(1.4.1 보안 수정): `sketch`의 태그 읽기는 HTML 토크나이저처럼 `<` 뒤가 글자나 `/`, `!`, `?`면 어디서든 태그로 본다(식별자 뒤의 `<`도). lint는 TSX를 위해 기존 휴리스틱을 쓴다. 읽기 예산이 다 떨어지면 `not-readable` gap으로 거절하고, 읽지 못한 태그는 실제로 훑은 문자 수만큼만 예산에서 뺀다. 숫자 문자 참조는 자릿수 제한 없이 읽고 0과 서로게이트와 범위 밖은 U+FFFD로 읽는다. 전체 텍스트 검사는 디코딩한 텍스트의 금지된 요소와 인라인 핸들러도 찾는다(`<meta http-equiv>`는 refresh만).
- 메모(1.4.1 재수정): `sketch`의 엄격한 읽기는 속성 문법도 HTML 토크나이저 규칙을 따른다(따옴표는 `"`와 `'`만, 중괄호와 백틱은 일반 문자, 따옴표 안의 `>`는 태그 끝이 아니다). 읽기 예산이 다해도 쓸 수 있는 보조 검사는 따옴표를 건너뛰는 작은 스캐너로 인라인 핸들러를 찾는다. `lint`는 파일을 끝까지 읽지 못하면 note(`--json`의 `notes`에도)를 더하고 종료 코드는 그대로 둔다.

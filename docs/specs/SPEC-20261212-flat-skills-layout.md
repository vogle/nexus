<!-- From references/spec-template.md (adapted from MoAI-ADK v4, Apache-2.0). -->
---
id: SPEC-20261212-flat-skills-layout
title: 스킬을 루트 skills/로 모으고 dev 입구 스킬 이름을 nexus:dev로 바꾸기
status: completed        # draft → approved → implemented → completed
approved: 2026-12-12, by user
completed: 2026-12-12, commit "refactor: move skills to root skills/ and name the dev skill nexus:dev"
---

# 스킬을 루트 skills/로 모으고 dev 입구 스킬 이름을 nexus:dev로 바꾸기

## Intent

플러그인 구조로 옮기는 계획(`docs/plans/20261212-plugin-structure.md`)의 1단계다. 지금은 스킬이 `packs/<팩>/skills/<스킬>/`에 흩어져 있고 dev 입구 스킬 이름이 `dev`라서, 명령만 보고는 Nexus 것인지 알 수 없고 플러그인 표준 구조(루트 `skills/`)와도 다르다. 스킬을 루트 `skills/`로 모으고, dev 입구 스킬을 `nexus:dev`(폴더 `nexus-dev`)로 바꾸고, 팩 정보를 `packs.json` 하나에 모은다. 검사 스크립트와 테스트, 스킬 글, 이 저장소의 링크도 같은 변경에서 맞춰서, 변경 뒤에도 이 저장소에서 `/nexus:dev`(짧게 `/dev`)와 `/nexus`로 다음 단계를 진행할 수 있게 한다. 플러그인 파일은 2단계에서 만든다.

## Requirements

- REQ-1: The repository shall keep the hub skill `nexus` at `skills/nexus/` and the dev pack entry skill, named `nexus:dev`, at `skills/nexus-dev/`, with no `packs/` folder left.
- REQ-2: The repository shall describe every pack in one root file `packs.json` (description, domain, version, targets, settings file, requires, and its skills as name → path, a planned skill allowed).
- REQ-3: When `scripts/check-names` runs, it shall report an error for a skill name that is not `nexus`, `nexus:<pack>` or `nexus:<pack>-<skill>` with `<pack>` in `packs.json`, for a folder that is not the name with `:` replaced by `-`, for a skill folder no pack lists, for a listed path whose `SKILL.md` names another skill, and for a missing, stale or duplicate row in the core pack catalog (`references/packs.md`).
- REQ-4 (REQ-3): IF `packs.json` is missing or is not valid JSON of the expected shape, THEN `scripts/check-names` shall report it and exit 1.
- REQ-5: When `scripts/render-agents` runs, it shall find agent sources in `skills/*/references/agents/`, name each agent `<pack>-<role>` with `<pack>` taken from the `packs.json` entry that lists the skill, and write the outputs next to the sources as it does now.
- REQ-6 (REQ-5): IF a skill folder that holds agent sources is listed by no pack in `packs.json`, THEN `scripts/render-agents` shall exit 2 naming that folder.
- REQ-7: The `npx skills` discovery file `skills.sh.json` shall point at `./skills`, so that `npx skills add <repo> --list` lists `nexus` and `nexus:dev`.
- REQ-8: Skill and agent text shall write the dev commands as `/nexus:dev …` for Claude Code and `$nexus:dev …` for Codex, say once in the dev skill that `/dev` also works in Claude Code, and give the install line as `--skill nexus nexus:dev`.
- REQ-9: When `/nexus status` checks the installed packs, it shall look for each entry skill's install folder (the name with `:` replaced by `-`) and show a `dev` folder with no `nexus-dev` beside it as an older Nexus install. · failure: none — status only reads folders and shows what it finds.
- REQ-10: When `scripts/check-private-names --staged` runs, it shall check added lines under `skills/`, `scripts/`, `tests/` and in `packs.json`. · failure: none — its existing exit codes (1 for a name found, 2 for a git error) stay as they are.
- REQ-11: The same change shall point this repository's untracked skill links (`.claude/skills/` and `.agents/skills/`) at `skills/nexus` and `skills/nexus-dev` and remove the old `dev` links.
- REQ-12: The same change shall update the lint command in this repository's `.nexus/dev.yaml` to the new script paths.

## Acceptance

- AC-1 (REQ-1): 두 스킬이 새 위치에 있고 `packs/`가 없으며 dev 스킬 이름이 `nexus:dev`다.
  verify: `test -f skills/nexus/SKILL.md && test -f skills/nexus-dev/SKILL.md && test ! -e packs && grep -qx 'name: nexus:dev' skills/nexus-dev/SKILL.md && grep -qx 'name: nexus' skills/nexus/SKILL.md`
- AC-2 (REQ-2): `packs.json`에 core, dev, blog가 있고 core는 `nexus`, dev는 `nexus:dev`를 입구 스킬로 둔다.
  verify: `python3 -c "import json;p=json.load(open('packs.json'))['packs'];n={k:[s['name'] for s in v['skills'].values()] for k,v in p.items()};assert {'core','dev','blog'}<=set(p) and 'nexus' in n['core'] and 'nexus:dev' in n['dev']"`
- AC-3 (REQ-3, REQ-4): 이름 규칙 위반 각각과 `packs.json`이 없거나 깨진 경우를 재현하는 테스트가 통과하고, 실제 저장소는 오류 0이다.
  verify: `python3 -m unittest tests.test_scripts && scripts/check-names`
- AC-4 (REQ-5, REQ-6): 생성 파일이 최신이고 에이전트 이름이 그대로(`dev-<역할>`)이며, 팩에 없는 스킬 폴더의 에이전트는 exit 2가 되는 테스트가 통과한다.
  verify: `scripts/render-agents --check && test "$(grep -h '^name:' skills/nexus-dev/references/agents/claude/*.md | sort | tr '\n' ' ')" = "name: dev-builder name: dev-documenter name: dev-finisher name: dev-researcher name: dev-reviewer name: dev-slicer " && python3 -m unittest tests.test_scripts`
- AC-5 (REQ-7): `npx skills`가 새 구조에서 두 스킬을 찾는다.
  verify: `DO_NOT_TRACK=1 npx -y skills add . --list 2>&1 | grep -E '^│ +nexus(:dev)?$' | wc -l | grep -qx ' *2'`
- AC-6 (REQ-8): 스킬 글에 `nexus:` 없이 쓴 `/dev`·`$dev` 명령이 안내 문장 하나 말고는 없고, 설치 줄이 새 형식이다.
  verify: `python3 -c "import re,pathlib;hits=[f'{p}:{i}' for p in pathlib.Path('skills').rglob('*') if p.suffix in ('.md','.toml','.json','.yaml') for i,l in enumerate(p.read_text().splitlines(),1) if re.search(r'(?<![\w:/.-])[/\$]dev\b',l) and 'also works' not in l];print(hits);assert not hits" && grep -q -- '--skill nexus nexus:dev' skills/nexus/references/packs.md`
- AC-7 (REQ-9): status 단계 글이 설치 폴더 `nexus-dev`로 팩을 찾고, `nexus-dev` 없이 `dev` 폴더만 있으면 옛 설치로 보여 준다고 적혀 있다.
  verify: `grep -q 'nexus-dev' skills/nexus/workflows/status.md && grep -qi 'older Nexus' skills/nexus/workflows/status.md`
- AC-8 (REQ-10): `skills/` 아래와 `packs.json`에 추가한 줄의 내부 이름을 잡는 테스트가 통과한다.
  verify: `python3 -m unittest tests.test_scripts`
- AC-9 (REQ-11): 이 저장소의 링크가 새 폴더를 가리키고 옛 `dev` 링크가 없다.
  verify: `test "$(readlink .claude/skills/nexus-dev)" = ../../skills/nexus-dev && test "$(readlink .agents/skills/nexus-dev)" = ../../skills/nexus-dev && test "$(readlink .claude/skills/nexus)" = ../../skills/nexus && test ! -e .claude/skills/dev && test ! -e .agents/skills/dev`
- AC-10 (REQ-12): `.nexus/dev.yaml`의 lint 명령이 새 경로로 그대로 통과한다.
  verify: `bash -c "$(python3 -c "import re;print(re.search(r'^  lint: \"(.*)\"', open('.nexus/dev.yaml').read(), re.M).group(1))")"`
- AC-11 (REQ-1, REQ-3, REQ-5, REQ-10): 전체 테스트와 저장소 검사가 통과한다.
  verify: `python3 -m unittest discover -s tests && scripts/render-agents --check && scripts/check-names`

## Scope

- write:
  - `skills/**` (`packs/*/skills/**`를 옮긴 것), `packs/**` (지움), `packs.json` (새 파일), `skills.sh.json`
  - `scripts/render-agents`, `scripts/check-names`, `scripts/check-private-names`
  - `tests/**`
  - `AGENTS.md`의 경로 줄, `THIRD_PARTY_NOTICES`의 경로 줄, `.gitignore`의 주석 줄
  - `Nexus_Design.md`의 `packs/` 경로 설명 전부(「저장소 구조」 절, 설치 줄 포함), `docs/plans/20261212-plugin-structure.md`의 상태 칸
  - 이 저장소의 git 밖 에이전트 복사본 `.claude/agents/dev-*.md`, `.codex/agents/dev-*.toml` (S5에서 다시 생성한 파일로 갱신)
  - `.nexus/dev.yaml`의 `commands.lint` 한 줄 (REQ-12, 사용자가 이번 변경에서 직접 고치도록 정함)
  - 이 저장소의 git 밖 링크: `.claude/skills/{nexus,nexus-dev,dev}`, `.agents/skills/{nexus,nexus-dev,dev}`
- read-only: `docs/**` (계획 파일 상태 칸 말고), `.nexus/project.yaml`, `CLAUDE.md`, `licenses/**`
- forbidden: `.env`, `.env.*`, `**/*secret*`, `**/*.pem`, `**/*.key`, 이 저장소 밖의 모든 경로(첫 파일럿 프로젝트 포함)

## Decisions

| Decision | Options | Choice and reason |
| --- | --- | --- |
| 팩 정보 위치 | 팩 폴더마다 `pack.json` 유지 / 루트 `packs.json` 하나 | `packs.json` 하나. 팩 폴더가 없어지고, 플러그인 하나에 모든 팩을 담는 설계와 맞는다 |
| `packs.json` 모양 | 팩 목록 배열 / `{ "packs": { "<id>": {…, "skills": { "<key>": {"name", "path"} } } } }` | 후자. 지금 `pack.json`의 `skills` 형식(`name`, `path`)을 그대로 옮겨 검사 코드를 덜 바꾼다 |
| 스킬 폴더 이름 | 원래 이름(`dev`) / 이름의 `:`를 `-`로(`nexus-dev`) | 후자. `npx skills` 설치 폴더와 같아서 이 저장소와 설치된 프로젝트의 경로가 같다 |
| 에이전트 이름의 팩 | 폴더 깊이로 / `packs.json`에서 그 스킬을 가진 팩 | `packs.json`. 폴더 구조와 이름 규칙을 떼어 놓는다. 에이전트 이름(`dev-<역할>`)은 바뀌지 않는다 |
| 명령 표기 | `/dev` / `/nexus:dev` | `/nexus:dev`(사용자 결정). Codex의 짧은 `$dev`는 확인되지 않았으므로 Codex는 `$nexus:dev`로 적는다 |
| `.nexus/dev.yaml` lint 경로 | `/dev setup`으로 / 이번 변경에서 직접 | 직접(사용자 결정). 안 고치면 1단계 뒤 lint가 실패한다 |
| `AGENTS.md` 경로 줄 | 그대로 / 고침 | 고친다. 검사 대상 경로(`packs/`)가 실제로 바뀌어 규칙이 틀린 말이 되기 때문이다. 이 SPEC의 승인이 그 수정의 승인이다 |
| 상태 스크립트 경로 | 지금 바꿈 / 2단계에서 | 2단계. 링크 이름 `nexus`가 그대로라 `${CLAUDE_PROJECT_DIR}/.claude/skills/nexus/…`가 계속 맞는다 |
| `docs/`의 옛 분석 문서 | 경로를 고침 / 그대로 | 그대로. 당시 기록이라 고치지 않는다(설계 문서와 계획 파일만 고친다) |

## Changes after approval

2026-12-12, 조각 나누기 결과의 열린 질문에 대한 사용자 답(승인 ① 다시 받음):

- Scope에 이 저장소의 에이전트 복사본(`.claude/agents/dev-*.md`, `.codex/agents/dev-*.toml`) 갱신을 넣었다. S5에서 폴더 이름이 바뀌면 복사본이 옛 경로(`.claude/skills/dev/`)를 가리켜 이후 조각·리뷰가 깨지기 때문이다. S5~S9 사이에는 옛 `dev` 링크도 `skills/nexus-dev`를 가리키게 두고 S9에서 지운다.
- Scope를 `Nexus_Design.md`의 `packs/` 경로 설명 전부로 넓혔다.
- 사용자가 정할 필요가 없는 세부(조각 나누기의 제안대로): `nexus:<팩>`의 팩은 그 스킬을 목록에 둔 팩이어야 한다. `packs.json`의 설정 파일 칸 이름은 `settings`이고, 검사는 최소 모양(`packs`가 객체, 각 `skills`가 `{name, path}` 객체)만 본다. 예정된 blog 스킬은 `nexus:blog`(`skills/nexus-blog`). 이름 충돌 검사(`status.md`, dev `setup.md`)도 설치 폴더(`nexus-dev`)로 본다. 팩 폴더째 설치하는 줄(`npx skills add vogle/nexus/packs/<팩> …`)은 지운다.

## Non-goals

- 플러그인 파일(`.claude-plugin/`), 루트 `agents/`, `${CLAUDE_SKILL_DIR}` 경로 — 2단계.
- setup의 상태줄 복사, 설치 방법 표시 — 3단계.
- Codex 플러그인 시험 — 4단계.
- 첫 파일럿 프로젝트 옮기기와 그 프로젝트의 파일 수정 — 5단계.
- 에이전트 이름 바꾸기, 새 팩 추가.

## Plan

1. 구조: `git mv`로 두 스킬을 `skills/`로 옮기고 `nexus:dev` 이름, `packs.json`, `skills.sh.json`, 이 저장소의 링크와 `.nexus/dev.yaml` lint 경로를 맞춘다 — AC-1, AC-5, AC-9, AC-10.
2. `check-names`를 `packs.json`과 새 이름 규칙으로 바꾸고 테스트를 맞춘다 — AC-2, AC-3.
3. `render-agents`와 `check-private-names`를 새 경로로 바꾸고 테스트를 맞춘다 — AC-4, AC-8.
4. 스킬 글: `/nexus:dev`·`$nexus:dev` 표기, 설치 줄, 팩 목록(`packs.md`), status의 설치 폴더 찾기 — AC-6, AC-7.
5. 문서: `AGENTS.md`, `THIRD_PARTY_NOTICES`, `.gitignore` 주석, 설계 문서 저장소 구조, 계획 파일 상태 — AC-11과 내부 이름 검사.

## Result

<!-- Written by build (sync). One line per AC. -->

- AC-1: met — verify command exit 0
- AC-2: met — verify command exit 0
- AC-3: met — `python3 -m unittest tests.test_scripts && scripts/check-names` exit 0
- AC-4: met — verify command exit 0 (agent names unchanged: dev-builder … dev-slicer)
- AC-5: met — `npx skills add . --list` lists `nexus` and `nexus:dev`
- AC-6: met — verify command exit 0 (no bare `/dev` or `$dev` but the one "also works" sentence)
- AC-7: met — verify command exit 0
- AC-8: met — `python3 -m unittest tests.test_scripts` exit 0
- AC-9: met — verify command exit 0
- AC-10: met — the `.nexus/dev.yaml` lint command exit 0
- AC-11: met — `python3 -m unittest discover -s tests && scripts/render-agents --check && scripts/check-names` exit 0

Added after review: a test for a listed name that differs from its `SKILL.md` (REQ-3), and a check that a listed path is exactly `skills/<folder>` (with a test).

Left on purpose in `Nexus_Design.md`: two `packs/` mentions that describe how it was before v0.11, and the deferred CLI's manifest example (`packs/blog/pack.json` in 「보류: Nexus CLI」).

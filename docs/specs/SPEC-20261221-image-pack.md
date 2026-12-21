---
id: SPEC-20261221-image-pack
title: image 팩 — 외부 엔진으로 이미지를 만들어 프로젝트로 가져오기
status: implemented
approved: 2026-12-21, by user ("응 승인, build 진행해주고, 최종 완료까지 진행해줘"); digest: d41149fbbac62e4cc924b74a7939a394a2f95c76b44f173bd39da951064e9fc4
completed:               # <YYYY-MM-DD>, <commit subject>
---

# image 팩 — 외부 엔진으로 이미지를 만들어 프로젝트로 가져오기

## Intent

Claude Code에는 이미지 생성 기능이 없어요. 아이콘, 일러스트, UI 목업, 문서 그림처럼 비트맵 이미지가 필요할 때마다 다른 도구를 손으로 열어야 해요.

새 `image` 팩(`/nexus:image`)을 만들어요. Claude가 외부 엔진을 하위 프로세스나 API로 불러 이미지를 만들고, 결과 파일을 프로젝트 폴더로 가져와요. 쓴 프롬프트와 엔진은 기록으로 남겨요. Claude는 결과 이미지를 직접 보고 요청과 맞는지 확인해요.

엔진은 네 가지예요.
- `codex`(기본): Codex CLI의 내장 `image_gen`. ChatGPT 구독 로그인으로 돌아요. 2026-12-21 시험에서 1254×1254 PNG가 나왔어요.
- `openai-api`: OpenAI Images API. `OPENAI_API_KEY`가 필요하고 종량제예요. 최신 GPT-Image-2.5·2.6을 쓸 수 있어요.
- `gemini-api`: Gemini API(Nano Banana). `GEMINI_API_KEY`가 필요하고 종량제예요.
- `agy`: Antigravity CLI의 이미지 도구. Google AI 구독 로그인으로 돌아요. 다만 서드파티 에이전트가 이 도구를 부르는 것이 약관상 허용되는지 공식 답이 없어요. 그래서 사용자가 개인 설정에서 위험을 확인했을 때만 켜져요. 2026-12-21 시험 결과는 1024×1024 JPG였고, `agy -p`가 이미지 완성 전에 끝났어요.

## Requirements

- REQ-1: When `image-run.mts` runs with engine `codex`, the script shall run `codex exec` with the prompt and copy the image that Codex saved under `$CODEX_HOME/generated_images` after the run started into the output folder.
- REQ-2 (REQ-1, REQ-8): IF the engine's command is not found or reports that the user is not signed in, THEN the script shall exit 1 with `engine-unavailable: <engine>` and write no image file.
- REQ-3: When the script saves an image whose target name already exists in the output folder, the script shall save it under the next free versioned name (`<name>-v2.<ext>`, `-v3`, …) and leave the existing file unchanged. · failure: none — a free name always exists.
- REQ-4: When the script saves an image, the script shall write a sidecar `<file>.json` next to it holding the prompt, the engine, the model the engine reported (or `unknown`), the source path and the time. · failure: none — it is written in the same step as the image.
- REQ-5: When engine `openai-api` or `gemini-api` is chosen without the `--confirmed` flag, the script shall exit 2 with `confirm-needed: <engine>, <count> image(s)` before any network call. · failure: none — refusing is the outcome.
- REQ-6 (REQ-5): IF the API key of the chosen API engine (`OPENAI_API_KEY` or `GEMINI_API_KEY`) is not set in the environment, THEN the script shall exit 1 with `key-missing: <variable>` and send no request.
- REQ-7: Where engine `agy` is chosen, the script shall refuse with `agy-not-acknowledged` and exit 1 unless the personal file `.nexus/.local/image.yaml`, ignored by git, holds `agy.terms_acknowledged: true`.
- REQ-8: When `image-run.mts` runs with engine `agy`, the script shall run `agy -p` without `--dangerously-skip-permissions` and wait for a new image under `~/.gemini/antigravity-cli/brain` to copy it into the output folder.
- REQ-9 (REQ-8, REQ-1): IF no new image appears before the timeout (default 180 seconds), THEN the script shall exit 1 with `timeout: <engine>` and print the folder it watched.
- REQ-10: The script shall pass the prompt to every engine as one argument through `execFile` or as a request body, never through a shell.
- REQ-11: The `nexus:image` skill shall be listed in `packs.json` as pack `image` with settings `.nexus/image.yaml` and a name that passes `scripts/check-names`.
- REQ-12: When the `make` stage finishes, the skill shall report each saved path, the final prompt and the engine used. · failure: none — a failed run ends earlier with the script's error line, which the skill reports instead.

## Acceptance

- AC-1 (REQ-1, REQ-4): With a fake `codex` on `PATH` that writes a PNG under a temporary `CODEX_HOME`, the script copies that PNG into the output folder and writes its sidecar with prompt and engine.
  verify: `scripts/run-tests --only image-run`
- AC-2 (REQ-2): With no `codex` on `PATH`, the script exits 1 with `engine-unavailable: codex` and the output folder is empty.
  verify: `scripts/run-tests --only image-run`
- AC-3 (REQ-3): When `icon.png` already exists, a second run saves `icon-v2.png` and `icon.png` is byte-for-byte unchanged.
  verify: `scripts/run-tests --only image-run`
- AC-4 (REQ-5): Engine `openai-api` without `--confirmed` exits 2 with `confirm-needed`, and a fake HTTP server records no request.
  verify: `scripts/run-tests --only image-run`
- AC-5 (REQ-6): Engine `gemini-api --confirmed` without `GEMINI_API_KEY` exits 1 with `key-missing: GEMINI_API_KEY`.
  verify: `scripts/run-tests --only image-run`
- AC-6 (REQ-7): Engine `agy` without the personal file, and with the value set only in the committed `.nexus/image.yaml`, both exit 1 with `agy-not-acknowledged`.
  verify: `scripts/run-tests --only image-run`
- AC-7 (REQ-8, REQ-9): With a fake `agy` that writes a JPG into a temporary brain folder after a delay, the script copies it; with a fake that writes nothing and a 2-second timeout, it exits 1 with `timeout: agy`; the fake records that `--dangerously-skip-permissions` was never passed.
  verify: `scripts/run-tests --only image-run`
- AC-8 (REQ-10): A prompt holding `$(touch pwned)`, a backtick and a quote reaches the fake engine unchanged and no `pwned` file is created.
  verify: `scripts/run-tests --only image-run`
- AC-9 (REQ-11): The pack is registered and the naming check passes.
  verify: `scripts/check-names && node -e "const p=require('./packs.json').packs.image; if(!p||p.skills.flow.name!=='nexus:image') process.exit(1)"`
- AC-10 (REQ-12): The `make` workflow text names the saved path, the final prompt and the engine in its report step.
  verify: `scripts/run-tests --only image-workflows`

## Scope

- write: `skills/nexus-image/**`, `tests/image-run.test.mts`, `tests/image-workflows.test.mts`, `tests/fixtures/image/**`, `packs.json`, `CHANGELOG.md`, `README.md`, `.gitignore`, `skills/nexus/references/packs.md` (catalog row), `tests/arch.test.mts`, `tests/task.test.mts`, `tests/ui.test.mts` (pack counts 7 → 8; added during build, approved by the user's "모두 승인")
- read-only: `skills/nexus/**`, `skills/nexus-task/scripts/task-state.mts`, `skills/nexus-ui/**`, `scripts/**`
- forbidden: `.claude-plugin/plugin.json`, `.nexus/**`, `AGENTS.md`, `CLAUDE.md`, `~/.codex/**`, `~/.gemini/**`

## Risks

- 약관: `agy` 엔진은 Google 계정 정지 위험이 있어요. 기본값이 아니고, 개인 설정의 확인 없이는 실행되지 않으며(REQ-7), setup이 위험을 설명해요. 커밋된 파일로는 켤 수 없어서 풀 리퀘스트로 켜질 수 없어요.
- 비용: API 엔진은 장당 돈이 나가요. 스크립트가 `--confirmed` 없이는 요청하지 않고(REQ-5), 스킬은 장 수와 엔진을 보여 준 뒤 사용자의 yes를 받아야 그 플래그를 붙여요.
- 구독 한도: `codex`와 `agy`는 사용자의 요금제 한도를 써요. 여러 장을 만들 때는 장 수를 먼저 보여 줘요.
- 외부 도구 변화: Codex의 저장 위치나 `agy`의 brain 폴더 구조가 바뀌면 파일을 못 찾아요. 그때는 `timeout`(REQ-9)으로 드러나요. 위치는 스크립트 한 곳에 모아 두어 쉽게 고칠 수 있게 해요.
- 개인정보: 프롬프트는 선택한 엔진의 서비스로만 가요. 사이드카 JSON에 프롬프트가 남으니 비밀을 넣지 말라고 스킬이 안내해요.
- Codex 실행 시 사용자의 Codex hook 같은 설정이 함께 돌아요(2026-12-21 시험에서 Stop hook이 실행됨). 사용자 환경을 그대로 쓰는 것으로 문서에 적어요.
- Rollback: 팩 폴더, 테스트, `packs.json` 항목을 지우는 커밋 하나로 되돌려요. 다른 팩은 이 팩에 의존하지 않아요.
- Irreversible: 외부 서비스로 보낸 프롬프트와 이미 쓴 구독 한도·API 비용은 되돌릴 수 없어요. 저장소 안에서는 없어요(기존 파일을 덮어쓰지 않음, REQ-3).

## Decisions

| Decision | Options | Choice and reason | Undo |
| --- | --- | --- | --- |
| 팩 위치 | ui 팩에 추가 / core 경로 / 새 팩 | 새 `image` 팩. 이미지 스킬이 많이 필요하고, ui 외의 문서·아이콘에도 쓰여요 | 팩을 지우고 ui 워크플로로 옮겨요 |
| 기본 엔진 | codex / openai-api / gemini-api / agy | `codex`. 키가 필요 없고, 약관이 분명하며(OpenAI가 `codex exec` 자동화를 안내), Arena 텍스트→이미지 순위 4위예요 | `.nexus/image.yaml`의 `engine` 기본값을 바꿔요 |
| agy 처리 | 빼기 / 기본 / 개인 설정으로만 켜기 | 개인 설정의 `agy.terms_acknowledged: true`일 때만 켜요. 사용자가 원했고, 위험은 본인이 확인해요 | 엔진 목록에서 빼요 |
| 단계 | 한 단계 / setup + make | `setup`(엔진 확인과 설정 쓰기)과 `make`(생성, 편집, 변형, 여러 장). 편집과 여러 장은 `make`의 입력으로 받아요 | 단계를 나눠요 |
| 출력 폴더 | 고정 / 설정 | `.nexus/image.yaml`의 `output_dir`, 기본 `assets/generated` | 설정값만 바꿔요 |
| 스크립트 언어 | Python / TypeScript | TypeScript(`.mts`). 저장소의 다른 스크립트와 같고, `scripts/typecheck`로 검사돼요 | — |

## Non-goals

- `agy`가 약관상 허용되는지 판단하지 않아요. 위험을 알리고 사용자가 고르게 해요.
- Codex의 이미지 모델을 바꾸지 않아요(Codex가 `gpt-image-2`로 고정). 최신 모델은 `openai-api`로 써요.
- ElevenLabs, Higgsfield 같은 MCP 이미지 도구는 이번에 넣지 않아요. 엔진을 더할 수 있는 구조만 둬요.
- 마스크 편집, 영상, GIF는 하지 않아요.
- JPG를 PNG로 바꾸지 않아요. 나온 형식 그대로 저장하고 사이드카에 적어요.
- 버전을 올리지 않아요(릴리스 때만).

## Plan

1. `image-run.mts`의 뼈대: 인자 파싱, 출력 폴더, 버전 이름(REQ-3), 사이드카(REQ-4), execFile 실행(REQ-10). 확인: AC-3, AC-8.
2. `codex` 엔진(REQ-1, REQ-2). 확인: AC-1, AC-2.
3. API 엔진 두 개와 확인 플래그, 키 검사(REQ-5, REQ-6). 확인: AC-4, AC-5.
4. `agy` 엔진, 개인 설정 확인, brain 폴더 감시, 시간 제한(REQ-7, REQ-8, REQ-9). 확인: AC-6, AC-7.
5. `SKILL.md`, `workflows/setup.md`, `workflows/make.md`, 설정 스키마, `packs.json`, README, CHANGELOG `## Unreleased`(REQ-11, REQ-12). 확인: AC-9, AC-10, 전체 검사.

## Result

<!-- Written by build (sync). -->

- AC-1: met — `scripts/run-tests --only image-run` exit 0
- AC-2: met — `scripts/run-tests --only image-run` exit 0
- AC-3: met — `scripts/run-tests --only image-run` exit 0
- AC-4: met — `scripts/run-tests --only image-run` exit 0
- AC-5: met — `scripts/run-tests --only image-run` exit 0
- AC-6: met — `scripts/run-tests --only image-run` exit 0
- AC-7: met — `scripts/run-tests --only image-run` exit 0
- AC-8: met — `scripts/run-tests --only image-run` exit 0
- AC-9: met — `scripts/check-names` exit 0 (8 skills, 8 packs) and the `packs.json` check exit 0
- AC-10: met — `scripts/run-tests --only image-workflows` exit 0
- Full checks: `scripts/run-tests` (3280 tests), `scripts/typecheck`, `scripts/render-agents --check`, `claude plugin validate .` all exit 0.
- Review: pass, no blocking findings; the non-blocking ones fixed (case-insensitive `.git`/`.nexus` guard, re-check before write, test PATH, stricter AC-1 test, narrower agy sign-in match). Left for later: `README.ko.md` and `README.ja.md` do not list the pack yet.

// Tests for the wording that wires the writing rules into the product (SPEC-20261214-writing-rules, AC-6, REQ-8 to
// REQ-10). Plain text checks; the generated agent files are kept current by `scripts/render-agents --check`.
// Run: node --test tests/prose-wiring.test.mts

import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { langPatterns, PROSE_SCRIPT as SCRIPT, type RawPattern, read, REPO, section } from './helpers/core.mts';

const STYLE = join(REPO, 'skills/nexus/references/output-style.md');
const CORE_SKILL = join(REPO, 'skills/nexus/SKILL.md');
const DEV = join(REPO, 'skills/nexus-dev');
const AGENT_SOURCES = join(DEV, 'references/agents');
const WORKFLOWS = join(DEV, 'workflows');
const AISLOP_ENV = 'AISLOP_NO_TELEMETRY=1 AISLOP_NO_HISTORY=1 DO_NOT_TRACK=1';
const AISLOP_COMMAND = `${AISLOP_ENV} aislop scan --changes --json`;
const AISLOP_NPX_COMMAND = `${AISLOP_ENV} npx --no-install aislop scan --changes --json`;
const PROSE_PREFIX = 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts"';

function assertAllIn(text: string, ...needles: string[]): void {
  for (const needle of needles) assert.ok(text.includes(needle), `missing: ${needle}`);
}

function allowedTools(): string[] {
  const match = /^allowed-tools: (.*)$/m.exec(read(join(DEV, 'SKILL.md')));
  assert.ok(match, 'the dev skill has no allowed-tools line');
  return [...(match[1] as string).matchAll(/Bash\((.*?)\)(?:, |$)/g)].map((m) => m[1] as string);
}

describe('wiring of the writing rules', () => {
  // S9 (REQ-8): the output style and the core skill's pointers.

  test('S9: the voice follows the writing file of the conversation language', () => {
    const voice = section(read(STYLE), 'Voice');
    assertAllIn(voice, 'references/writing/<lang>.md', 'language.conversation', 'ko', 'ja', 'en', 'prose-check');
  });

  test('S9: the voice names every hard id of each language', () => {
    const voice = section(read(STYLE), 'Voice');
    for (const lang of ['ko', 'ja', 'en'] as const) {
      const hard = langPatterns(lang).filter((p) => p.class === 'hard').map((p) => p.id);
      assert.ok(hard.length > 0, lang);
      for (const id of hard) assert.ok(voice.includes(id), id);
    }
  });

  test('S9: the voice names only hard ids and each inline example matches its pattern', () => {
    const voice = section(read(STYLE), 'Voice');
    const every = Object.fromEntries(
      (['ko', 'ja', 'en'] as const).flatMap((lang) => langPatterns(lang).map((p) => [p.id, p] as const)),
    );
    for (const match of voice.matchAll(/`((?:ko|ja|en)-[a-z-]+)`/g)) {
      const id = match[1] as string;
      assert.equal(every[id]?.class, 'hard', id);
    }
    for (const match of voice.matchAll(/`((?:ko|ja|en)-[a-z-]+)` \(`([^`]+)`\)/g)) {
      const [, id, example] = match as unknown as [string, string, string];
      const entry = every[id] as RawPattern;
      assert.match(example, new RegExp(entry.regex, `u${entry.flags ?? ''}`), id);
    }
  });

  test('S9: the voice says the icons are not emoji decoration', () => {
    const voice = section(read(STYLE), 'Voice');
    assert.match(voice, /banner.{0,40}board.{0,40}check icons.{0,80}not emoji decoration/is);
  });

  test('S9: the core skill points to the rules and the check', () => {
    assertAllIn(read(CORE_SKILL), 'references/writing/', 'scripts/prose-check.mts');
  });

  // The dev skill may run the check without asking: its allowed-tools holds the same prefix its text tells the
  // parent to write (a rule with `..` matches as written).

  test('the dev skill allows the prose-check prefix', () => {
    assert.ok(allowedTools().includes(`${PROSE_PREFIX} *`));
  });

  test('the dev skill keeps its other allowed prefixes', () => {
    const tools = allowedTools();
    assert.ok(tools.includes('node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" *'));
    assert.ok(tools.includes('sh "${CLAUDE_SKILL_DIR}/scripts/key-scan"'));
  });

  test('the dev skill allowed prose-check path is the real script', () => {
    // `${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts` from skills/nexus-dev is SCRIPT.
    assert.ok(existsSync(join(DEV, '..', 'nexus', 'scripts', 'prose-check.mts')));
    assert.equal(statSync(join(DEV, '..', 'nexus', 'scripts', 'prose-check.mts')).ino, statSync(SCRIPT).ino);
  });

  test('the dev skill tells the parent to write the allowed form', () => {
    const core = section(read(join(DEV, 'SKILL.md')), 'The core skill');
    assert.ok(core.includes(PROSE_PREFIX));
    assert.ok(core.includes('allowed-tools'));
  });

  test('the finish workflow points the parent to the allowed form', () => {
    const text = read(join(WORKFLOWS, 'finish.md'));
    assert.ok(text.includes('scripts/prose-check.mts'));
    assert.match(text, /Claude Code.{0,200}\$\{CLAUDE_SKILL_DIR\}\/\.\.\/nexus\/scripts\/prose-check\.mts/is);
  });

  // S10 (REQ-9): the documenter runs the check on what it wrote.

  test('S10: the documenter runs the check and rewrites only hard findings on its own lines', () => {
    const text = read(join(AGENT_SOURCES, 'documenter.md'));
    assertAllIn(text, 'prose_check', 'prose-check', '--lang', 'language.docs', 'exit code', '`hard`', 'lines you changed',
      'Left as is', 'comment lines', 'references/writing/');
    assert.match(text, /README\.ja\.md.{0,60}ja/is);
  });

  test('S10: the documenter finds its changed lines from a copy made before the edit', () => {
    // `git diff -U0 HEAD` prints nothing for an untracked file, so it cannot be the source of the lines.
    const text = read(join(AGENT_SOURCES, 'documenter.md'));
    assert.ok(!text.includes('git diff -U0 HEAD'));
    assertAllIn(text, 'copy', 'outside the repository', 'diff -U0', 'new file', 'all lines', 'Changed lines');
    assert.match(text, /before the first edit.{0,120}copy/is);
    assert.match(text, /temp(?:orary)? folder.{0,120}(?:delete|remove)/is);
  });

  test('S10: the documenter takes the quoted check path and both languages from the handoff', () => {
    const text = read(join(AGENT_SOURCES, 'documenter.md'));
    assertAllIn(text, 'prose_check: node "<path', 'language.docs', 'language.comments');
    // The bare `language` field is the report language; it never stands for the documents or the comments.
    assert.ok(!/^- `language`:.*(docs|comments)/m.test(text));
  });

  test('S10: the documenter reports not_run when the check cannot run', () => {
    assertAllIn(read(join(AGENT_SOURCES, 'documenter.md')), 'prose_check: none', 'prose-check: not_run (', 'node');
  });

  test('S10: the generated documenter files carry the check', () => {
    for (const path of [
      join(AGENT_SOURCES, 'claude/dev-documenter.md'),
      join(AGENT_SOURCES, 'codex/dev-documenter.toml'),
      join(REPO, 'agents/dev-documenter.md'),
    ]) {
      assert.ok(read(path).includes('prose_check'), path);
    }
  });

  // S11 (REQ-9): the finisher only drafts; the parent checks its drafts (the finisher cannot write files).

  test('S11: the finisher stays read-only and does not run the check', () => {
    const text = read(join(AGENT_SOURCES, 'finisher.md'));
    assert.match(text, /^readonly: true$/m);
    for (const needle of ['prose_check', 'prose-check', 'mktemp']) assert.ok(!text.includes(needle), needle);
    assert.ok(text.includes('Write nothing. Run only read-only git commands'));
  });

  test('S11: no text is passed through a here-document', () => {
    // A draft line equal to the delimiter would end the here-document and run the rest as commands.
    const paths = [
      join(AGENT_SOURCES, 'finisher.md'),
      join(WORKFLOWS, 'finish.md'),
      join(WORKFLOWS, 'build.md'),
      join(AGENT_SOURCES, 'documenter.md'),
      join(AGENT_SOURCES, 'claude/dev-finisher.md'),
      join(AGENT_SOURCES, 'codex/dev-finisher.toml'),
      join(REPO, 'agents/dev-finisher.md'),
    ];
    for (const path of paths) {
      const text = read(path);
      assert.doesNotMatch(text, /<<-?\s*['"]?\w+/, path);
      assert.doesNotMatch(text, /here-?document|heredoc/i, path);
    }
  });

  test('S11: the generated finisher files do not carry the check', () => {
    for (const path of [
      join(AGENT_SOURCES, 'claude/dev-finisher.md'),
      join(AGENT_SOURCES, 'codex/dev-finisher.toml'),
      join(REPO, 'agents/dev-finisher.md'),
    ]) {
      const text = read(path);
      assert.ok(!text.includes('prose_check'), path);
      assert.ok(!text.includes('mktemp'), path);
    }
  });

  // S12 (REQ-9): the build and finish workflows hand the check on, or run it.

  test('S12: build runs the check itself for small and passes it otherwise', () => {
    const sync = section(read(join(WORKFLOWS, 'build.md')), 'Steps');
    assertAllIn(sync, 'prose_check', 'prose-check.mts', 'check log', 'not_run', 'exit code', 'small', 'standard', 'large',
      'scripts/prose-check.mts');
  });

  test('S12: build fails the check only for a hard finding on a line this change wrote', () => {
    // B2: count and judgment findings, and findings on untouched lines, never make the check `failed`.
    const build = read(join(WORKFLOWS, 'build.md'));
    const start = build.indexOf('**Prose check**');
    assert.notEqual(start, -1);
    const block = build.slice(start, build.indexOf('   - Check its work as for a builder', start));
    assertAllIn(block, '`Changed lines`', 'git diff -U0 HEAD', 'untracked', 'dirty at start', 'prose_check: node "<path',
      'language.docs');
    assert.match(block, /`failed` only when a `hard` finding is on a line this change wrote/is);
    assert.match(block, /`count` and `judgment` findings.{0,200}never.{0,40}`failed`/is);
    assert.match(block, /pre-existing/is);
    assert.match(block, /advice/is);
  });

  test('S12: build hands both languages to the documenter', () => {
    assert.ok(read(join(WORKFLOWS, 'build.md')).includes('`language.docs` and `language.comments`'));
  });

  test('S12: finish shows findings by class and checks them before an auto commit', () => {
    // N2 and B2 for the drafts.
    const steps = section(read(join(WORKFLOWS, 'finish.md')), 'Steps');
    assertAllIn(steps, "template's fixed text", 'advice');
    const auto = steps.slice(steps.indexOf('**`git.commit: auto`.**'));
    assert.match(auto, /no `hard` prose-check finding is left/is);
    assert.match(auto, /report.{0,200}prose-check line/is);
  });

  test('S12: finish checks each draft in its own file written with a file tool', () => {
    const steps = section(read(join(WORKFLOWS, 'finish.md')), 'Steps');
    assertAllIn(steps, 'mktemp -d', 'file-writing tool', 'never through the shell',
      'node "<the nexus skill folder>/scripts/prose-check.mts"', '--lang', 'language.commits', 'exit code', 'not_run');
    assert.match(steps, /its own file/is);
    assert.match(steps, /exit 2/is);
    assert.match(steps, /finisher.{0,200}(only drafts|returns)/is);
  });

  test('S12: finish commits and opens the pull request from files', () => {
    const steps = section(read(join(WORKFLOWS, 'finish.md')), 'Steps');
    assertAllIn(steps, 'git commit -F <file>', '--body-file', '--title "$(cat <title file>)"');
    assert.ok(!steps.includes('git commit -F -'));
    assert.ok(!steps.includes('--title "<title>"'), 'a title in double quotes still runs backticks and $(...)');
    assert.match(steps, /title.{0,200}newline/is);
    assert.match(steps, /delete the folder/is);
  });

  test('S12: build hands the documenter the path the allow rule matches', () => {
    const rulePath = '${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts` with the folder filled in';
    assert.ok(read(join(WORKFLOWS, 'build.md')).includes(rulePath));
  });

  test('the core skill takes this session from the live id first', () => {
    assert.ok(read(CORE_SKILL).includes('`list` marks that session\'s row `this_session: true`'));
    assert.ok(read(join(REPO, 'skills/nexus/workflows/status.md')).includes('this_session: true'));
  });

  // S13 (REQ-10): setup offers the aislop lint line only when aislop is there.

  test('S13: setup offers the exact aislop command after approval', () => {
    assertAllIn(read(join(WORKFLOWS, 'setup.md')), AISLOP_COMMAND, 'command -v aislop', 'package.json', 'dependencies',
      'devDependencies', 'commands.lint', '&&', 'decisions.commands.lint', 'source: user', 'after approval');
  });

  test('S13: setup uses npx --no-install when aislop is found only in package.json', () => {
    assertAllIn(read(join(WORKFLOWS, 'setup.md')), AISLOP_NPX_COMMAND, 'npx --no-install aislop', 'only in `package.json`');
  });

  test('S13: setup says the run sends nothing, checks nothing and writes nothing', () => {
    assertAllIn(read(join(WORKFLOWS, 'setup.md')), 'sends no usage data', 'makes no update check',
      'writes nothing in the repository or under `~/.aislop`');
  });

  test('S13: setup never offers the command without both telemetry settings', () => {
    for (const line of read(join(WORKFLOWS, 'setup.md')).split('\n')) {
      if (!line.includes('aislop scan')) continue;
      for (const variable of ['AISLOP_NO_TELEMETRY=1', 'AISLOP_NO_HISTORY=1', 'DO_NOT_TRACK=1']) {
        assert.ok(line.includes(variable), `${variable} in ${line.slice(0, 60)}`);
      }
    }
  });

  test('S13: setup says nothing about aislop when it is not found', () => {
    assert.match(read(join(WORKFLOWS, 'setup.md')), /aislop is not found.{0,80}say nothing/is);
  });
});

// Tests for the rule that agents write their reports in the user's conversation language: each pack's agent contract
// names the `language` handoff field and the Result rule, each agent source lists `language` in Input and says its prose
// is written in it, the finisher and the documenter keep their own document languages, each workflow that builds a
// handoff passes `language`, and the generated agent files are current.
// Run: node --test tests/agent-language.test.mts

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { describe, test } from 'node:test';
import { join } from 'node:path';

import { REPO, readRepo, spawnScript, subtest } from './helpers/checks.mts';

const PACKS = ['dev', 'arch', 'qa', 'idea'] as const;

/** The text between a `## <heading>` line and the next `## ` line. */
function sectionOf(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line === `## ${heading}`);
  assert.notEqual(start, -1, `no "## ${heading}" section`);
  const rest = lines.slice(start + 1);
  const stop = rest.findIndex((line) => line.startsWith('## '));
  return (stop === -1 ? rest : rest.slice(0, stop)).join('\n');
}

/** The one rule line of an agent source that says what the report writes in `language`. */
function rule_of(text: string): string {
  const lines = text.split('\n').filter((line) => line.startsWith('Write the prose of the report in `language`'));
  assert.equal(lines.length, 1, 'expected exactly one rule line');
  return lines[0];
}

const RANKS = ['blocking', 'non-blocking', 'pre-existing'];
const CLAIMS = ['matched', 'no-change', 'not-run', 'out-of-scope'];

/** The fixed values each source lists in its Output (or Input) that stay as written, by `<pack>/<file>`. */
const KEPT: Record<string, string[]> = {
  'dev/builder.md': ['Blocked by:', 'check', 'scope', 'base', 'decision', 'refused', 'expected red', 'regression', 'tool failure', 'pass', 'none'],
  'dev/documenter.md': ['none', 'new file, all lines', 'not_run'],
  'dev/finisher.md': ['none'],
  'dev/researcher.md': ['none'],
  'dev/reviewer.md': [...RANKS, ...CLAIMS, 'none'],
  'dev/slicer.md': ['test first:', 'write:', 'read:', 'check:', 'hard:', 'no', 'unknown', 'none'],
  'arch/reviewer.md': [...RANKS, ...CLAIMS, 'none'],
  'qa/reviewer.md': [...RANKS, ...CLAIMS, 'none'],
  'idea/researcher.md': ['DATA GAP', 'closest proxy:', 'none', 'Rows', 'kind', 'source', 'tier', 'date', 'confidence', 'question'],
  'idea/reviewer.md': [...RANKS, ...CLAIMS, 'matches', 'differs', 'unreachable', 'none'],
};

const contract = (pack: string): string => readRepo('skills', `nexus-${pack}`, 'references', 'agent-contract.md');

/** Every agent source as `[pack, file name, text]`. */
function sources(): Array<[string, string, string]> {
  const found: Array<[string, string, string]> = [];
  for (const pack of PACKS) {
    const dir = join(REPO, 'skills', `nexus-${pack}`, 'references', 'agents');
    for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.md')).sort()) {
      found.push([pack, name, readRepo('skills', `nexus-${pack}`, 'references', 'agents', name)]);
    }
  }
  return found;
}

describe('the agent contracts', () => {
  for (const pack of PACKS) {
    const handoff = (): string => sectionOf(contract(pack), pack === 'idea' ? 'Handoff blocks' : 'Handoff block');

    test(`${pack}: the handoff block has a language field the parent always fills`, () => {
      const text = handoff();
      assert.match(text, /^language: <.*language\.conversation.*>/m, 'no `language:` line that names language.conversation');
      assert.match(text, /language the user writes in/, 'the fallback to the user\'s language is missing');
      assert.match(text, /parent always fills `language`/, 'the parent-fills rule is missing');
    });

    test(`${pack}: the Result rule writes the prose in language and keeps the machine parts`, () => {
      const text = sectionOf(contract(pack), 'Result');
      assert.match(text, /RESULT <role> <ok\|blocked\|not_run> <target>/);
      assert.match(text, /prose[^.]*is written in `language`/, 'the prose-in-language rule is missing');
      assert.match(text, /final message/, 'the short final message is not covered');
      for (const kept of ['RESULT', 'commands', 'exit codes', 'paths', 'identifiers', 'code', 'quotes']) {
        subtest(kept, () => assert.ok(text.includes(kept), `"${kept}" is not named as kept as written`));
      }
    });
  }

  test('the idea handoff gives the language to the researcher and the reviewer blocks both', () => {
    const text = sectionOf(contract('idea'), 'Handoff blocks');
    assert.equal((text.match(/^language: </gm) ?? []).length, 2);
  });
});

describe('the agent sources', () => {
  const all = sources();

  test('there are ten sources', () => {
    assert.equal(all.length, 10);
  });

  for (const [pack, name, text] of all) {
    const label = `${pack}/${name}`;

    test(`${label}: Input lists language`, () => {
      const input = sectionOf(text, 'Input');
      assert.match(input, /^- `language`:/m);
      const list = input.slice(input.indexOf('The parent hands you one block:')).split('\n\n')[1];
      assert.match(list, /^- `language`:/m, '`language` is not inside the Input bullet list');
    });

    test(`${label}: the report prose is written in language and the fixed parts stay as written`, () => {
      const rule = rule_of(text);
      assert.match(rule, /^Write the prose of the report in `language`/);
      assert.match(rule, /the RESULT line, commands, paths, identifiers, code and quotes/);
      assert.match(rule, /section headings, field labels and the fixed values this file lists \(/);
      for (const token of KEPT[`${pack}/${name}`]) {
        subtest(token, () => assert.ok(rule.includes(`\`${token}\``), `the rule line does not keep \`${token}\` as written`));
      }
    });
  }

  test('the finisher keeps language.commits for its drafts', () => {
    const text = readRepo('skills', 'nexus-dev', 'references', 'agents', 'finisher.md');
    assert.match(sectionOf(text, 'Input'), /^- `language\.commits`:.*`language\.commits`/m);
    assert.match(sectionOf(text, 'Output'), /commit message and the pull request text[^.]*`language\.commits`/);
  });

  test('the documenter keeps language.docs for its documents', () => {
    const text = readRepo('skills', 'nexus-dev', 'references', 'agents', 'documenter.md');
    assert.match(sectionOf(text, 'Input'), /^- `language\.docs`:/m);
    assert.match(sectionOf(text, 'Output'), /documents[^.]*`language\.docs`/);
  });

  test('each source version was bumped past the one before this change', () => {
    const before: Record<string, number> = {
      'dev/builder.md': 14, 'dev/documenter.md': 8, 'dev/finisher.md': 10, 'dev/researcher.md': 5, 'dev/reviewer.md': 10,
      'dev/slicer.md': 8, 'arch/reviewer.md': 1, 'qa/reviewer.md': 1, 'idea/researcher.md': 1, 'idea/reviewer.md': 1,
    };
    for (const [pack, name, text] of all) {
      const version = Number(/^version: (\d+)$/m.exec(text)?.[1]);
      subtest(`${pack}/${name}`, () => assert.ok(version > before[`${pack}/${name}`], `version ${version}`));
    }
  });
});

describe('the workflows that build a handoff', () => {
  // [file, role, the text that anchors the line that builds that role's handoff]
  const HANDOFFS: Array<[string, string, string]> = [
    ['nexus-dev/workflows/plan.md', 'researcher', 'Hand each to `researcher`'],
    ['nexus-dev/workflows/build.md', 'slicer', 'to `slicer`'],
    ['nexus-dev/workflows/build.md', 'builder', 'Hand the slice to `builder`'],
    ['nexus-dev/workflows/build.md', 'documenter', 'to `documenter` for standard and large'],
    ['nexus-dev/workflows/review.md', 'reviewer', 'the language of the reviewer'],
    ['nexus-dev/workflows/finish.md', 'finisher', 'Hand the drafting to `finisher`'],
    ['nexus-arch/workflows/review.md', 'reviewer', 'Put the results into the handoff block as'],
    ['nexus-qa/workflows/review.md', 'reviewer', 'Put the results into the handoff block as'],
    ['nexus-idea/workflows/research.md', 'researcher', 'Start one `researcher` for each open question'],
    ['nexus-idea/workflows/research.md', 'reviewer', 'Evidence for the reviewer'],
  ];

  for (const [path, role, anchor] of HANDOFFS) {
    test(`${path}: the ${role} handoff passes language = language.conversation`, () => {
      const [pack, folder, file] = path.split('/');
      const lines = readRepo('skills', pack, folder, file).split('\n').filter((line) => line.includes(anchor));
      assert.equal(lines.length, 1, `${lines.length} lines hold "${anchor}"`);
      assert.match(lines[0], /`language`[^.\n]*`language\.conversation`/);
    });
  }
});

describe('the generated agent files', () => {
  test('render-agents --check is current', () => {
    const result = spawnScript(join(REPO, 'scripts', 'render-agents.mts'), ['--check'], { cwd: REPO });
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });
});

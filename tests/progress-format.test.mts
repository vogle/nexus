// Tests for the pure text helpers of the agent progress mod, hooks/progress/format.mts (SPEC-20261228-agent-progress).
// Run: node --test tests/progress-format.test.mts

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  agentBody,
  agentLine,
  bar,
  branchOf,
  checkMark,
  duration,
  gitDirOf,
  hasNexusStatusLine,
  isCurrent,
  isEnded,
  languageOf,
  liveAgents,
  oneLine,
  parseStage,
  QUIET_LIMIT_MS,
  shortModel,
  shortType,
  tokens,
  type Agent,
  type Lang,
  type Row,
  type Stage,
} from '../hooks/progress/format.mts';
import { read, StateEnv, writeText } from './helpers/core.mts';

const LANGS: readonly Lang[] = ['ko', 'ja', 'en'];
const SGR = /\x1b\[[0-9;]*m/g;
// C0 and C1 controls (ESC among them) and the two Unicode line breaks.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const HOSTILE = 'a\x1b[31mb\u009bc\nd\r\ne\u2028f\u2029g\th\x00i\x7fj\x85k';

// The row as a reader sees it: without the module's own colors and the name padding.
const plain = (body: string): string => body.replace(SGR, '').replace(/ {2,}/g, ' ');

const row = (change: Partial<Row> = {}): Row => ({
  type: 'nexus:dev-builder',
  status: 'running',
  label: 'writing tests',
  model: 'claude-sonnet-5-6',
  effort: 'high',
  tokens: 48_200,
  elapsedMs: 192_000,
  quietMs: 0,
  ...change,
});

const lineText = (values: Array<string | number>): string => `${values.join('\n')}\n`;
const LINE = [2_000_000_000, 'main', 'pass', 'DEV', 'BUILD', 'Add retries', '2/5 slices', 'note'];

describe('the agent row', () => {
  test('SPEC-20261228-agent-progress AC-1: every part, in order', () => {
    assert.equal(plain(agentBody(row(), 'en')), 'dev-builder · sonnet 5.6·high · 3m12s · 48k · writing tests');
  });

  test('SPEC-20261228-agent-progress AC-1: an absent value leaves its part out', () => {
    const bare = row({ model: undefined, effort: undefined });
    assert.equal(plain(agentBody(bare, 'en')), 'dev-builder · 3m12s · 48k · writing tests');
    assert.equal(plain(agentBody(row({ effort: undefined }), 'en')), 'dev-builder · sonnet 5.6 · 3m12s · 48k · writing tests');
    assert.equal(plain(agentBody(row({ model: undefined, effort: 3 }), 'en')), 'dev-builder · 3 · 3m12s · 48k · writing tests');
    assert.equal(plain(agentBody(row({ tokens: 0, label: '' }), 'en')), 'dev-builder · sonnet 5.6·high · 3m12s');
  });

  test('a model name of an unknown shape is shown as it is', () => {
    assert.equal(shortModel('claude-sonnet-5-6'), 'sonnet 5.6');
    assert.equal(shortModel('claude-opus-5-20260101'), 'opus 5');
    assert.equal(shortModel('some-other-model'), 'some-other-model');
  });

  test('only the nexus: prefix leaves the name', () => {
    assert.equal(shortType('nexus:dev-builder'), 'dev-builder');
    assert.equal(shortType('other:nexus:x'), 'other:nexus:x');
  });

  test('times and token counts at their edges', () => {
    assert.deepEqual(
      [-1, 0, 59_999, 60_000, 3_599_999, 3_600_000].map(duration),
      ['0s', '0s', '59s', '1m00s', '59m59s', '1h00m'],
    );
    assert.deepEqual([0, 999, 1000, 999_499, 999_500].map(tokens), ['0', '999', '1k', '999k', '1.0M']);
  });
});

describe('text from outside', () => {
  test('SPEC-20261228-agent-progress AC-2: controls, escape bytes and line breaks become spaces', () => {
    assert.equal(oneLine(HOSTILE), 'a [31mb c d e f g h i j k');
    assert.equal(oneLine(''), '');
  });

  test('SPEC-20261228-agent-progress AC-2: a row holds no control but the colors of the module', () => {
    const body = agentBody(row({ type: HOSTILE, model: HOSTILE, effort: HOSTILE, label: HOSTILE, status: 'failed' }), 'en');
    assert.doesNotMatch(body.replace(SGR, ''), UNSAFE);
    // The hostile color code is not one of the row's sequences any more: its escape byte is gone.
    assert.ok(!body.includes('\x1b[31m'));
    assert.equal(body.replace(SGR, '').split(oneLine(HOSTILE)).length - 1, 4);
  });

  test('SPEC-20261228-agent-progress AC-2: format characters leave the label and the title, as state.mjs cleans them', () => {
    // A right-to-left override, a left-to-right isolate and a zero-width space.
    const dirty = 'a\u202eb\u2066c\u200bd';
    const body = agentBody(row({ label: dirty }), 'en');
    const stage = parseStage(lineText([2_000_000_000, 'main', 'pass', 'DEV', 'BUILD', dirty, '', '']));
    assert.ok(stage);
    for (const text of [body, stage.title]) assert.doesNotMatch(text, /\p{Cf}/u);
    assert.equal(plain(body).split(' · ').at(-1), 'a b c d');
    assert.equal(stage.title, 'a b c d');
    const env = new StateEnv();
    try {
      const set = env.setState('--pack', 'dev', '--stage', 'build', '--title', dirty);
      assert.equal(set.status, 0, set.stderr);
      assert.equal(parseStage(read(env.stateFile('line')))?.title, oneLine(dirty));
    } finally {
      env.cleanup();
    }
  });

  test('SPEC-20261228-agent-progress AC-2: every stage field is cleaned', () => {
    const dirty = 'x\x1b\u009b\u2028\u2029\ry';
    const stage = parseStage(lineText([2_000_000_000, dirty, dirty, dirty, dirty, dirty, dirty, dirty]));
    assert.ok(stage);
    // The branch is not here: it is compared with HEAD and never drawn.
    const texts = [stage.checks, stage.pack, stage.stage, stage.title, stage.progress];
    assert.deepEqual(texts, Array.from({ length: 5 }, () => 'x y'));
  });
});

describe('the quiet mark', () => {
  const minutes = QUIET_LIMIT_MS / 60_000;

  test('SPEC-20261228-agent-progress AC-3: from the limit on, in whole minutes', () => {
    assert.equal(minutes, 3);
    for (const quietMs of [0, QUIET_LIMIT_MS - 1000, QUIET_LIMIT_MS - 1]) {
      assert.ok(!agentBody(row({ quietMs }), 'en').includes('⚠️'), String(quietMs));
    }
    for (const quietMs of [QUIET_LIMIT_MS, QUIET_LIMIT_MS + 59_999]) {
      assert.ok(plain(agentBody(row({ quietMs }), 'ko')).includes(`⚠️ ${minutes}분째 변화 없음`), String(quietMs));
    }
    assert.ok(agentBody(row({ quietMs: QUIET_LIMIT_MS + 60_000 }), 'ko').includes(`⚠️ ${minutes + 1}분째 변화 없음`));
  });

  test('SPEC-20261228-agent-progress AC-3: only a running agent gets it', () => {
    for (const status of ['waiting', 'completed', 'failed', 'killed', 'pending']) {
      assert.ok(!agentBody(row({ status, quietMs: QUIET_LIMIT_MS * 2 }), 'en').includes('⚠️'), status);
    }
  });
});

describe('states and words', () => {
  const marks: Record<Lang, Record<string, string>> = {
    ko: { waiting: '⏸️ 대기 중', failed: '❌ 실패', killed: '❌ 중단됨', completed: '✅ 완료' },
    ja: { waiting: '⏸️ 待機中', failed: '❌ 失敗', killed: '❌ 中断', completed: '✅ 完了' },
    en: { waiting: '⏸️ waiting', failed: '❌ failed', killed: '❌ stopped', completed: '✅ completed' },
  };

  test('SPEC-20261228-agent-progress AC-4: each state has its icon and word', () => {
    for (const lang of LANGS) {
      for (const [status, mark] of Object.entries(marks[lang])) {
        const expected = `dev-builder · sonnet 5.6·high · 3m12s · 48k · ${mark} · writing tests`;
        assert.equal(plain(agentBody(row({ status }), lang)), expected, `${lang} ${status}`);
      }
    }
  });

  test('SPEC-20261228-agent-progress AC-4: the ended states, whose time is held', () => {
    for (const status of ['completed', 'failed', 'killed']) assert.ok(isEnded(status), status);
    for (const status of ['running', 'waiting', '']) assert.ok(!isEnded(status), status);
  });

  test('SPEC-20261228-agent-progress AC-8: three quiet marks, one per language', () => {
    const quiet = LANGS.map((lang) => plain(agentBody(row({ quietMs: QUIET_LIMIT_MS }), lang)).split(' · ')[4]);
    assert.deepEqual(quiet, ['⚠️ 3분째 변화 없음', '⚠️ 3分間変化なし', '⚠️ no change for 3m']);
  });
});

describe('the language of .nexus/project.yaml', () => {
  const yaml = (conversation: string): string => `schema_version: 1\nlanguage:\n  conversation: ${conversation}\n  docs: en\n`;

  test('SPEC-20261228-agent-progress AC-8: ko, ja and en, quoted or commented', () => {
    for (const lang of LANGS) {
      for (const value of [lang, `"${lang}"`, `'${lang}'`, `${lang}   # Replies to the user.`, `"${lang}" # why`]) {
        assert.equal(languageOf(yaml(value)), lang, value);
      }
      assert.equal(languageOf(yaml(lang).replaceAll('\n', '\r\n')), lang, `${lang} CRLF`);
    }
    assert.equal(languageOf('language: # block\n  # first\n\n  docs: en\n# outside\n  conversation: ja\n'), 'ja');
  });

  test('SPEC-20261228-agent-progress AC-8: a missing file and another value give English', () => {
    const others = [
      null,
      '',
      'schema_version: 1\n',
      yaml('fr'),
      yaml('KO'),
      yaml('"ko'),
      yaml('ko#x'),
      yaml(''),
      'conversation: ko\n',
      'language: ko\n',
      'other:\n  conversation: ko\n',
      'language:\n  docs: en\nother:\n  conversation: ko\n',
      'language:\n  docs: en\n  nested:\n    conversation: ko\n',
      'outer:\n  language:\n    conversation: ko\n',
      '# language:\n#   conversation: ko\n',
    ];
    for (const text of others) assert.equal(languageOf(text), 'en', JSON.stringify(text));
  });
});

describe('the Nexus status line', () => {
  test('SPEC-20261228-agent-progress AC-7: what state.mjs install-statusline writes, and another status line', () => {
    const env = new StateEnv();
    try {
      const local = join(env.root, '.claude', 'settings.local.json');
      const other = JSON.stringify({ statusLine: { type: 'command', command: 'echo mine' } });
      writeText(local, other);
      assert.equal(hasNexusStatusLine(read(local)), false);
      const installed = env.runState(['install-statusline']);
      assert.equal(installed.status, 0, installed.stderr);
      assert.equal(hasNexusStatusLine(read(local)), true);
      const removed = env.runState(['uninstall-statusline']);
      assert.equal(removed.status, 0, removed.stderr);
      assert.equal(hasNexusStatusLine(read(local)), false);
    } finally {
      env.cleanup();
    }
  });

  test('SPEC-20261228-agent-progress AC-7: a missing file or another shape is not it', () => {
    const command = (value: unknown): string => JSON.stringify({ statusLine: { command: value } });
    const others = [null, '', '{', 'null', '[]', '"# nexus-wrap:x"', '{}', '{"statusLine":null}', command(1), command('echo "# nexus-wrap:x"')];
    for (const text of others) assert.equal(hasNexusStatusLine(text), false, String(text));
    assert.equal(hasNexusStatusLine(command('true\r\n# nexus-wrap:abc')), true);
  });
});

describe('the branch of a checkout', () => {
  test('the folder a .git file names', () => {
    assert.equal(gitDirOf('gitdir: /repo/.git/worktrees/wt\n', '/work/wt'), '/repo/.git/worktrees/wt');
    assert.equal(gitDirOf('gitdir: C:/repo/.git/worktrees/wt\r\n', 'D:/work'), 'C:/repo/.git/worktrees/wt');
    assert.equal(gitDirOf('gitdir: c:\\repo\\.git\\worktrees\\wt', 'D:/work'), 'c:\\repo\\.git\\worktrees\\wt');
    assert.equal(gitDirOf('gitdir: ../main/.git/worktrees/wt\n', '/work/wt'), '/work/wt/../main/.git/worktrees/wt');
    assert.equal(gitDirOf('gitdir: .gitdata', '/work/wt/'), '/work/wt/.gitdata');
  });

  test('any other text names none', () => {
    for (const text of ['', 'gitdir: ', 'ref: refs/heads/main', 'x\ngitdir: /a', 'gitdir: /a\nmore']) {
      assert.equal(gitDirOf(text, '/work'), null, JSON.stringify(text));
    }
  });

  test('the branch HEAD points at', () => {
    assert.equal(branchOf('ref: refs/heads/main\n'), 'main');
    assert.equal(branchOf('ref: refs/heads/feat/x\r\n'), 'feat/x');
    for (const head of [null, '', 'ref: refs/heads/', 'ref: refs/tags/v1', 'e167b23e31c8a2d40a4e43396f7d0dfff63979d3\n']) {
      assert.equal(branchOf(head), null, JSON.stringify(head));
    }
  });
});

describe('the stage line', () => {
  const stage = parseStage(lineText(LINE)) as Stage;

  test('the eight lines of the state file', () => {
    const expected = { expires: 2_000_000_000, branch: 'main', checks: 'pass', pack: 'DEV', stage: 'BUILD', title: 'Add retries', progress: '2/5 slices', note: 'note' };
    assert.deepEqual(parseStage(lineText(LINE)), expected);
    assert.deepEqual(parseStage(lineText(LINE).replaceAll('\n', '\r\n')), expected);
  });

  test('the file state.mjs writes', () => {
    const env = new StateEnv();
    try {
      const set = env.setState('--pack', 'dev', '--stage', 'build', '--title', 'Add retries', '--done', '2', '--total', '5', '--unit', 'slices', '--checks', 'pass');
      assert.equal(set.status, 0, set.stderr);
      const written = parseStage(read(env.stateFile('line')));
      assert.ok(written);
      const { expires, ...texts } = written;
      assert.deepEqual(texts, { branch: 'main', checks: 'pass', pack: 'DEV', stage: 'BUILD', title: 'Add retries', progress: '2/5 slices', note: '' });
      assert.ok(isCurrent(written, (expires - 1) * 1000, 'main'));
    } finally {
      env.cleanup();
    }
  });

  test('malformed text', () => {
    const others = ['', '\n', 'x\nmain\npass\nDEV', '-1\nmain\npass\nDEV', '1.5\nmain\npass\nDEV', '100\nmain\npass\n\nBUILD', '100\nmain\npass'];
    for (const text of others) assert.equal(parseStage(text), null, JSON.stringify(text));
  });

  test('SPEC-20261228-agent-progress AC-6: a file with an empty stage, as the old five-line one, is malformed', () => {
    const others = ['100\nmain\npass\nDEV\n\n', '100\nmain\npass\nDEV\n', '100\nmain\npass\nDEV', '100\nmain\npass\nDEV\n \t \nAdd retries\n'];
    for (const text of others) assert.equal(parseStage(text), null, JSON.stringify(text));
    assert.equal(parseStage('100\nmain\npass\nDEV\nBUILD\n')?.stage, 'BUILD');
  });

  test('SPEC-20261228-agent-progress AC-6: a branch name with a format character matches its HEAD', () => {
    // A zero-width joiner, which git accepts in a branch name.
    const branch = 'feat/a\u200db';
    const env = new StateEnv();
    try {
      env.git('checkout', '-q', '-b', branch);
      const set = env.setState('--pack', 'dev', '--stage', 'build');
      assert.equal(set.status, 0, set.stderr);
      const text = read(env.stateFile('line'));
      const head = branchOf(read(join(env.root, '.git', 'HEAD')));
      assert.equal(head, branch);
      for (const written of [text, text.replaceAll('\n', '\r\n')]) {
        const stage = parseStage(written);
        assert.ok(stage);
        assert.equal(stage.branch, head);
        assert.ok(isCurrent(stage, 0, head));
        assert.ok(!isCurrent(stage, 0, 'feat/ab'));
        assert.ok(!isCurrent(stage, 0, 'feat/a b'));
      }
    } finally {
      env.cleanup();
    }
  });

  test('current until its expiry, on its branch', () => {
    const limit = stage.expires * 1000;
    assert.ok(isCurrent(stage, limit - 1, 'main'));
    assert.ok(!isCurrent(stage, limit, 'main'));
    assert.ok(!isCurrent(stage, 0, 'other'));
    assert.ok(isCurrent(stage, 0, null));
    assert.ok(isCurrent({ ...stage, branch: '' }, 0, 'other'));
  });

  test('ten squares', () => {
    const squares = (filled: number): string => '🟪'.repeat(filled) + '⬜'.repeat(10 - filled);
    assert.equal(bar('2/5 slices'), squares(4));
    assert.equal(bar('3/5 slices'), squares(6));
    assert.equal(bar('0/5 slices'), squares(0));
    assert.equal(bar('5/5 slices'), squares(10));
    assert.equal(bar('999/1000 files'), squares(9));
  });

  test('a bar for absurd numbers', () => {
    const huge = '9'.repeat(400);
    assert.equal(bar('9/5 slices'), '🟪'.repeat(10));
    assert.equal(bar(`1/${'9'.repeat(30)} slices`), '⬜'.repeat(10));
    for (const progress of ['', 'slices', '1/0 slices', '-1/5 slices', `${huge}/5 slices`, `1/${huge} slices`, `${huge}/${huge} slices`]) {
      assert.equal(bar(progress), '', progress.slice(0, 20));
    }
  });

  test('a mark for the three check results only', () => {
    assert.deepEqual(['pass', 'fail', 'running'].map(checkMark), ['✅', '❌', '⏳']);
    // Names every object inherits are not results.
    for (const checks of ['', 'PASS', 'constructor', 'toString', '__proto__']) assert.equal(checkMark(checks), '', checks);
  });
});

const RUNNING = 'SPEC-20261228-running-line';
const AT = 1_000_000;

const agent = (change: Partial<Agent> = {}): Agent => ({
  type: 'nexus:dev-builder',
  status: 'running',
  label: 'writing tests',
  startTime: AT - 191_000,
  ...change,
});

const reviewer = agent({ type: 'nexus:dev-reviewer', label: 'reviewing', startTime: AT - 40_000 });

/** Agents named a0, a1, ... with a0 the oldest, so the newest has the highest number. */
const many = (count: number): Agent[] =>
  Array.from({ length: count }, (_, at) => agent({ type: `a${at}`, startTime: AT - (count - at) * 1000 }));

describe('the agent line', () => {
  test(`${RUNNING} AC-1: one agent, with its label last`, () => {
    assert.equal(agentLine([agent()], AT, 'ko'), '🚀 에이전트 1개 · dev-builder 3m11s · writing tests');
  });

  test(`${RUNNING} AC-1: two agents, the newer first and no label, the input left as it was`, () => {
    const agents = Object.freeze([agent(), reviewer]);
    assert.equal(agentLine(agents, AT, 'ko'), '🚀 에이전트 2개 · dev-reviewer 40s · dev-builder 3m11s');
    assert.deepEqual(agents, [agent(), reviewer]);
  });

  test(`${RUNNING} AC-1: pending, running and waiting are counted, the others neither counted nor named`, () => {
    for (const status of ['pending', 'running', 'waiting']) {
      assert.equal(agentLine([agent({ status })], AT, 'en'), '🚀 1 agent · dev-builder 3m11s · writing tests', status);
    }
    for (const status of ['idle', 'completed', 'failed', 'killed', '']) {
      const other = agent({ type: 'gone', status, startTime: AT });
      assert.equal(agentLine([other], AT, 'en'), null, status);
      assert.equal(agentLine([other, agent()], AT, 'en'), '🚀 1 agent · dev-builder 3m11s · writing tests', status);
    }
  });

  test(`${RUNNING} AC-1: no agent gives no line, an empty label no part`, () => {
    assert.equal(agentLine([], AT, 'en'), null);
    assert.equal(agentLine([agent({ label: ' \n ' })], AT, 'en'), '🚀 1 agent · dev-builder 3m11s');
  });

  test(`${RUNNING} AC-2: three agents are all named, four give +1 and five +2`, () => {
    assert.equal(agentLine(many(3), AT, 'en'), '🚀 3 agents · a2 1s · a1 2s · a0 3s');
    assert.equal(agentLine(many(4), AT, 'en'), '🚀 4 agents · a3 1s · a2 2s · a1 3s · +1');
    assert.equal(agentLine(many(5), AT, 'en'), '🚀 5 agents · a4 1s · a3 2s · a2 3s · +2');
  });

  test(`${RUNNING} AC-2: the live ones, newest first`, () => {
    const agents = Object.freeze([agent(), agent({ status: 'completed' }), reviewer]);
    assert.deepEqual(liveAgents(agents), [reviewer, agent()]);
  });

  test(`${RUNNING} AC-7: a name and a label from outside stay on one line without controls`, () => {
    const line = agentLine([agent({ type: `nexus:${HOSTILE}`, label: HOSTILE })], AT, 'en');
    assert.ok(line);
    assert.doesNotMatch(line, UNSAFE);
    assert.equal(line, `🚀 1 agent · ${oneLine(HOSTILE)} 3m11s · ${oneLine(HOSTILE)}`);
  });

  test(`${RUNNING} AC-7: three languages, three count words`, () => {
    const counted = (count: number) => LANGS.map((lang) => agentLine(many(count), AT, lang)?.split(' · ')[0]);
    assert.deepEqual(counted(1), ['🚀 에이전트 1개', '🚀 エージェント 1件', '🚀 1 agent']);
    assert.deepEqual(counted(2), ['🚀 에이전트 2개', '🚀 エージェント 2件', '🚀 2 agents']);
  });
});

describe('the note of the state file', () => {
  const noteOf = (lines: Array<string | number>) => parseStage(lineText(lines))?.note;
  const HEAD = LINE.slice(0, 7);

  test(`${RUNNING} AC-6: the eighth line, empty when empty or absent`, () => {
    assert.equal(noteOf([...HEAD, 'PR 검사 기다리는 중']), 'PR 검사 기다리는 중');
    assert.equal(noteOf([...HEAD, '']), '');
    assert.equal(noteOf(HEAD), '');
    assert.equal(parseStage(HEAD.join('\n'))?.note, '');
  });

  test(`${RUNNING} AC-6: the note state.mjs writes`, () => {
    const env = new StateEnv();
    try {
      const set = env.setState('--pack', 'dev', '--stage', 'finish', '--note', 'PR 검사 기다리는 중');
      assert.equal(set.status, 0, set.stderr);
      assert.equal(parseStage(read(env.stateFile('line')))?.note, 'PR 검사 기다리는 중');
    } finally {
      env.cleanup();
    }
  });

  test(`${RUNNING} AC-7: a note from outside stays on one line without controls`, () => {
    const note = noteOf([...HEAD, 'a\x1b[31mb\u009bc\u2028d\u2029e\rf']);
    assert.equal(note, 'a [31mb c d e f');
  });
});

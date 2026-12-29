// Tests for the draft check of the task pack: skills/nexus-task/scripts/task-draft.mts.
// SPEC-20261229-task-push, AC-1 (REQ-5: what a draft may hold), AC-2 (REQ-6: the digest) and AC-3 (REQ-5, REQ-7: no text
// of the draft in the output, no network, no process, no writes).
//
// Each test writes its draft in a folder of its own and calls `run` in-process; a few tests start the script as a
// process, for argv, exit codes, what it does when imported and what it does without permission to write.
// Run: node --test tests/task-draft.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { run } from '../skills/nexus-task/scripts/task-draft.mts';
import { assertRefused, headerOf, importWithBadEntry, importedModules, type RunResult, Sandbox, spawnScript, subtest } from './helpers/checks.mts';
import { windowsSkip } from './helpers/platform.mts';
import { SCRIPT as STATE_SCRIPT, SKILL_DIR } from './helpers/task.mts';

const SCRIPT = join(SKILL_DIR, 'scripts', 'task-draft.mts');
const REPO_NAME = 'acme/shop';
const REPO_LABELS = ['bug', 'good first issue', '버그', "it's", 'a,b', '-x', 'say "hi"', 'zero\u200bwidth', 'help wanted'];
const LINKS = windowsSkip('posix-feature', 'the test makes symbolic links');

type Draft = { title?: string | Buffer | null; body?: string | Buffer | null; labels?: string | Buffer | null; assignees?: string | Buffer | null };

let sandbox: Sandbox;
let folder: string;
let labelsFile: string;

beforeEach(() => {
  sandbox = new Sandbox('task-draft-');
  folder = sandbox.path('push');
  labelsFile = sandbox.path('labels.json');
  mkdirSync(folder);
  writeFileSync(labelsFile, JSON.stringify([REPO_LABELS.slice(0, 2).map((name) => ({ name })), REPO_LABELS.slice(2).map((name) => ({ name, color: 'fff' }))]));
});

afterEach(() => {
  sandbox.cleanup();
});

/** Writes a valid draft with the given files changed; null leaves a file out. */
function writeDraft(over: Draft = {}): void {
  const draft: Draft = { title: 'A title\n', body: 'First line\n\tindented\r\nlast', labels: 'bug\n', assignees: '@me\n', ...over };
  for (const [name, file] of [['title', 'title.txt'], ['body', 'body.md'], ['labels', 'labels.txt'], ['assignees', 'assignees.txt']] as const) {
    rmSync(join(folder, file), { force: true });
    const text = draft[name];
    if (text !== null && text !== undefined) writeFileSync(join(folder, file), text);
  }
}

const argsFor = (repo = REPO_NAME): string[] => ['check', folder, '--repo', repo, '--labels', labelsFile];

function check(over: Draft = {}, repo = REPO_NAME): RunResult {
  writeDraft(over);
  return run(argsFor(repo));
}

/** `<file>:<line> <rule>` of every problem line. */
function found(result: RunResult): string[] {
  return [...result.stdout.matchAll(/^(\S+:\d+ [a-z-]+) /gm)].map((match) => match[1]!).filter((line) => /\.(?:txt|md):/.test(line));
}

function digestOf(result: RunResult): string {
  const digests = result.stdout.match(/\b[0-9a-f]{64}\b/g) ?? [];
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(digests.length, 1, result.stdout);
  return digests[0]!;
}

function assertProblems(result: RunResult, ...expected: string[]): void {
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.deepEqual(found(result), expected);
  assert.equal(result.stderr, '');
  assert.doesNotMatch(result.stdout, /[0-9a-f]{64}/, 'a refused draft has no digest');
}

describe('what a draft may hold (AC-1, REQ-5)', () => {
  test('a valid draft exits 0 with no problem and one digest', () => {
    const result = check();
    assert.match(digestOf(result), /^[0-9a-f]{64}$/);
    assert.deepEqual(found(result), []);
    assert.match(result.stdout, /1 labels, 1 assignees/);
  });

  test('labels and assignees may be missing or empty, the body may be empty', () => {
    for (const none of [null, '', '\n']) {
      subtest(none, () => assert.match(check({ labels: none, assignees: none, body: '' }).stdout, /0 labels, 0 assignees/));
      subtest(none, () => digestOf(check({ labels: none, assignees: none, body: '' })));
    }
  });

  test('a title that is empty or only white space is title-empty', () => {
    for (const title of ['', '\n', '\r\n', '   \n', '\u00a0\u3000', '\n\n']) {
      subtest(title, () => assertProblems(check({ title }), 'title.txt:1 title-empty'));
    }
  });

  test('one `\\n` after the title is allowed, a second line is title-lines', () => {
    for (const title of ['A title', 'A title\n']) subtest(title, () => digestOf(check({ title })));
    for (const title of ['one\ntwo', 'one\r\ntwo\n', 'one\n\n']) subtest(title, () => assertProblems(check({ title }), 'title.txt:2 title-lines'));
  });

  test('a `\\r\\n` after the title is title-hidden: `$(cat title.txt)` drops only the `\\n`, so gh would get the `\\r`', () => {
    const result = check({ title: 'A title\r\n' });
    assertProblems(result, 'title.txt:1 title-hidden');
    assert.match(result.stdout, /character 8\b/);
  });

  test('a title of 256 characters passes and one of 257 is title-long, counted in code points', () => {
    for (const char of ['a', '가', '😀']) {
      subtest(char, () => {
        digestOf(check({ title: `${char.repeat(256)}\n` }));
        assertProblems(check({ title: `${char.repeat(257)}\n` }), 'title.txt:1 title-long');
      });
    }
  });

  test('a body of 65,536 characters passes and one of 65,537 is body-long, counted in code points', () => {
    for (const char of ['a', '\n', '😀']) {
      subtest(char, () => {
        digestOf(check({ body: char.repeat(65_536) }));
        assertProblems(check({ body: char.repeat(65_537) }), 'body.md:1 body-long');
      });
    }
  });

  test('a control, zero-width or bidirectional character is refused in the title and in the body, with its position', () => {
    for (const char of ['\u0000', '\u001b', '\u0085', '\r', '\u200b', '\u200d', '\u202e', '\u2066', '\ufeff', '\u00ad', '\u061c', '\u2028', '\u3164', '\u{e0041}']) {
      subtest(JSON.stringify(char), () => {
        const title = check({ title: `😀b${char}c` });
        assertProblems(title, 'title.txt:1 title-hidden');
        assert.match(title.stdout, /character 3\b/);
        const body = check({ body: `fine\r\n\t😀${char}c\nfine` });
        assertProblems(body, 'body.md:2 body-hidden');
        assert.match(body.stdout, /character 3\b/);
      });
    }
  });

  test('a tab is refused in the title, and a byte order mark at the start of either file', () => {
    assertProblems(check({ title: 'a\tb' }), 'title.txt:1 title-hidden');
    assertProblems(check({ title: '\ufeffA title', body: '\ufeffbody' }), 'title.txt:1 title-hidden', 'body.md:1 body-hidden');
  });

  test('every character HIDDEN of task-state.mts refuses is refused in the body, except the line ends and the tab', () => {
    const source = /^const HIDDEN = \/(.+)\/;$/m.exec(readFileSync(STATE_SCRIPT, 'utf8'));
    assert.ok(source, 'HIDDEN is not where the test reads it');
    const hidden = new RegExp(source[1]!);
    const chars = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code)).filter((char) => hidden.test(char) && !'\n\t'.includes(char));
    assert.ok(chars.length > 60);
    assertProblems(check({ body: chars.map((char) => `a${char}b`).join('\n') }), ...chars.map((_, index) => `body.md:${index + 1} body-hidden`));
  });

  test('letters of any script, emoji and variation selectors pass', () => {
    digestOf(check({ title: '할인 코드 ❤️ — “quotes” $(x) `y`', body: "日本語 العربية é e\u0301 ✔︎ 'single' \"double\" \\ $HOME" }));
  });

  test('a label must be one of the repository, compared exactly', () => {
    digestOf(check({ labels: 'bug\r\ngood first issue\n버그' }));
    for (const label of ['nope', 'Bug', 'bug ', ' bug', 'bu']) {
      subtest(label, () => assertProblems(check({ labels: `help wanted\n${label}\n` }), 'labels.txt:2 label-unknown'));
    }
  });

  test('a label the repository has is still refused when a shell or gh would not take it as it is', () => {
    for (const label of ["it's", 'a,b', '-x', 'say "hi"']) subtest(label, () => assertProblems(check({ labels: label }), 'labels.txt:1 label-unsafe'));
    assertProblems(check({ labels: 'bug\nzero\u200bwidth' }), 'labels.txt:2 label-hidden');
    assertProblems(check({ labels: 'bug\rbug' }), 'labels.txt:1 label-hidden');
  });

  test('an assignee is @me or a GitHub login', () => {
    for (const name of ['@me', 'a', 'octo-cat', 'O1', 'a'.repeat(39), `${'a-'.repeat(19)}a`, 'octo_cat', 'octo-cat_acme', `${'a'.repeat(34)}_acme`]) subtest(name, () => digestOf(check({ assignees: name })));
    for (const name of ['octo cat', '@octocat', '@ME', '-octo', 'octo-', 'oc--to', 'a'.repeat(40), `${'a-'.repeat(20)}a`, '_acme', 'octo_', 'octo-_acme',
      'octo__acme', 'o_c_acme', 'octo_ac-me', `${'a'.repeat(35)}_acme`, "o'cat", 'a,b', '가', ' ']) {
      subtest(name, () => assertProblems(check({ assignees: `someone\n${name}\n` }), 'assignees.txt:2 assignee-bad'));
    }
  });

  test('a label or assignee given twice has a rule of its own; a login counts without its case', () => {
    assertProblems(check({ labels: 'bug\nhelp wanted\nbug' }), 'labels.txt:3 label-duplicate');
    assertProblems(check({ assignees: 'octocat\n@me\nOctoCat\n@me' }), 'assignees.txt:3 assignee-duplicate', 'assignees.txt:4 assignee-duplicate');
  });

  test('every problem of a draft is listed, in the order of the files', () => {
    assertProblems(check({ title: '', body: 'a\u200b\n\u200b', labels: 'nope\na,b', assignees: 'x y' }), 'title.txt:1 title-empty', 'body.md:1 body-hidden',
      'body.md:2 body-hidden', 'labels.txt:1 label-unknown', 'labels.txt:2 label-unsafe', 'assignees.txt:1 assignee-bad');
  });

  test('--json gives the same answer as one object', () => {
    const plain = digestOf(check());
    const accepted = JSON.parse(run([...argsFor(), '--json']).stdout);
    assert.deepEqual(accepted, { accepted: true, digest: plain, labels: 1, assignees: 1, problems: [] });
    writeDraft({ labels: 'nope' });
    const result = run([...argsFor(), '--json']);
    assert.equal(result.code, 1);
    const refused = JSON.parse(result.stdout);
    assert.equal(refused.accepted, false);
    assert.ok(!('digest' in refused));
    assert.deepEqual(refused.problems.map(({ file, line, rule }: Record<string, unknown>) => [file, line, rule]), [['labels.txt', 1, 'label-unknown']]);
  });
});

describe('the digest (AC-2, REQ-6)', () => {
  test('the same draft gives the same digest twice, whatever the labels file holds besides', () => {
    const first = digestOf(check());
    assert.equal(digestOf(check()), first);
    writeFileSync(labelsFile, JSON.stringify([{ name: 'bug' }]));
    assert.equal(digestOf(check()), first, 'a flat list, and other labels of the repository');
    assert.equal(digestOf(check({ title: 'A title' })), first, 'the line end is not part of the title');
  });

  test('files in a subfolder of the draft change nothing: the first draft of `push` stands in `draft/`', () => {
    const first = digestOf(check());
    mkdirSync(join(folder, 'draft'));
    for (const name of ['title.txt', 'body.md', 'labels.txt', 'assignees.txt']) writeFileSync(join(folder, 'draft', name), 'another\u200b\ntext\n');
    assert.equal(digestOf(run(argsFor())), first);
  });

  test('one change in any field, or text moved between fields, gives another digest', () => {
    const drafts: [string, Draft, string?][] = [
      ['the draft', {}],
      ['title', { title: 'A titlf\n' }],
      ['title space', { title: 'A title \n' }],
      ['body', { body: 'First line\n\tindented\r\nlasu' }],
      ['body line end kind', { body: 'First line\n\tindented\nlast' }],
      ['body last line end', { body: 'First line\n\tindented\r\nlast\n' }],
      ['label', { labels: '버그\n' }],
      ['no label', { labels: '' }],
      ['two labels', { labels: 'bug\nhelp wanted' }],
      ['assignee', { assignees: 'm\n' }],
      ['no assignee', { assignees: null }],
      ['assignee case', { assignees: 'M\n' }],
      ['repo name', {}, 'acme/shoq'],
      ['repo owner', {}, 'acmf/shop'],
      ['label text as an assignee', { labels: '', assignees: '@me\nbug' }],
      ['title text in the body', { title: 'A', body: ' titleFirst line\n\tindented\r\nlast' }],
    ];
    const digests = drafts.map(([label, over, repo]) => subtest(label, () => digestOf(check(over, repo))));
    assert.equal(new Set(digests).size, drafts.length, JSON.stringify(digests));
  });
});

describe('bad input exits 2 (AC-1)', () => {
  test('a missing folder, title.txt, body.md or labels file', () => {
    assertRefused(check({ title: null }), 'title.txt', 'does not exist');
    assertRefused(check({ body: null }), 'body.md', 'does not exist');
    writeDraft();
    assertRefused(run(['check', sandbox.path('nothing'), '--repo', REPO_NAME, '--labels', labelsFile]), 'draft folder', 'does not exist');
    assertRefused(run(['check', labelsFile, '--repo', REPO_NAME, '--labels', labelsFile]), 'draft folder', 'not a folder');
    assertRefused(run(['check', folder, '--repo', REPO_NAME, '--labels', sandbox.path('nothing')]), '--labels', 'does not exist');
  });

  test('a folder in the place of a file', () => {
    for (const name of ['title.txt', 'labels.txt']) {
      writeDraft();
      rmSync(join(folder, name));
      mkdirSync(join(folder, name));
      subtest(name, () => assertRefused(run(argsFor()), name, 'not a file'));
      rmSync(join(folder, name), { recursive: true });
    }
  });

  test('a symbolic link for the folder or any of its files, also one that leads nowhere', { skip: LINKS }, () => {
    writeDraft();
    symlinkSync(folder, sandbox.path('linked'));
    for (const path of [sandbox.path('linked'), `${sandbox.path('linked')}/`, `${sandbox.path('linked')}/.`]) {
      subtest(path, () => assertRefused(run(['check', path, '--repo', REPO_NAME, '--labels', labelsFile]), 'draft folder', 'symbolic link'));
    }
    for (const name of ['title.txt', 'body.md', 'labels.txt', 'assignees.txt']) {
      writeDraft();
      renameSync(join(folder, name), sandbox.path(`real-${name}`));
      symlinkSync(sandbox.path(`real-${name}`), join(folder, name));
      subtest(name, () => assertRefused(run(argsFor()), name, 'symbolic link'));
    }
    writeDraft({ labels: null });
    symlinkSync(sandbox.path('nowhere'), join(folder, 'labels.txt'));
    assertRefused(run(argsFor()), 'labels.txt', 'symbolic link');
  });

  test('a file that is not valid UTF-8, and one over the size limit', () => {
    for (const [field, name] of [['title', 'title.txt'], ['body', 'body.md'], ['labels', 'labels.txt'], ['assignees', 'assignees.txt']] as const) {
      subtest(name, () => assertRefused(check({ [field]: Buffer.from([0x61, 0xff, 0x62]) }), name, 'UTF-8'));
      subtest(name, () => assertRefused(check({ [field]: 'a'.repeat(1024 * 1024 + 1) }), name, 'over'));
    }
    assert.equal(check({ body: 'a'.repeat(1024 * 1024) }).code, 1, 'a file at the size limit is read');
  });

  test('a labels file that is not JSON or not a list of labels, without a piece of it in the reason', () => {
    for (const text of ['', 'SECRETWORD', '{"message":"SECRETWORD"}', '[1]', '[[{"id":1}]]', '["bug"]', '[null]', '[[[{"name":"bug"}]]]', '[{"name":7}]']) {
      writeDraft();
      writeFileSync(labelsFile, text);
      subtest(text, () => {
        const result = run(argsFor());
        assertRefused(result, '--labels');
        assert.ok(!result.stderr.includes('SECRET'));
      });
    }
    writeFileSync(labelsFile, '[[]]');
    assertProblems(run(argsFor()), 'labels.txt:1 label-unknown');
  });

  test('a command line that is not the usage, without repeating what was typed', () => {
    writeDraft();
    const cases: [string[], string][] = [
      [[], 'no mode'], [['SECRETWORD', folder], 'unknown mode'], [['check', '--repo', REPO_NAME, '--labels', labelsFile], 'no draft folder'],
      [['check', folder, '--labels', labelsFile], '--repo'], [['check', folder, '--repo', REPO_NAME], '--labels'],
      [[...argsFor(), '--SECRETWORD'], 'unknown option'], [[...argsFor(), 'SECRETWORD'], 'unexpected argument'],
      [['check', folder, '--labels', labelsFile, '--repo'], 'needs a value'], [[...argsFor(), '--repo', 'SECRETWORD/x'], 'given twice'],
      [['check', folder, '--repo', '--json', '--labels', labelsFile], 'needs a value'],
    ];
    for (const [args, needle] of cases) {
      subtest(args, () => {
        const result = run(args);
        assertRefused(result, needle, 'usage:');
        assert.ok(!result.stderr.includes('SECRET'));
      });
    }
  });

  test('--repo must be <owner>/<repo>', () => {
    for (const repo of ['acme', 'acme/', '/shop', 'acme/shop/x', "acme/sh'op", 'acme/sh op', '-acme/shop', 'acme/..', 'acme/.', 'acme/shop\n', '']) {
      subtest(repo, () => assertRefused(check({}, repo), '--repo'));
    }
    for (const repo of ['a/b', 'acme-co/shop.js', 'acme_co/.github']) subtest(repo, () => digestOf(check({}, repo)));
  });
});

describe('what the script says and does (AC-3, REQ-5, REQ-7)', () => {
  const MARK = 'SECRETWORD';

  test('no text of the draft is in the output, refused or accepted, in words or as JSON', () => {
    const drafts: Draft[] = [
      { title: `${MARK}\u200b\n${MARK}`, body: `${MARK}\u202e${MARK}`, labels: `${MARK}\n${MARK},\n${MARK}\u200b`, assignees: `${MARK} x\n${MARK}\n${MARK}` },
      { title: MARK.repeat(30), body: MARK.repeat(7_000) },
      { title: MARK, body: MARK, assignees: MARK },
    ];
    for (const [index, draft] of drafts.entries()) {
      writeDraft(draft);
      for (const extra of [[], ['--json']]) {
        subtest([index, extra], () => {
          const result = spawnScript(SCRIPT, [...argsFor(), ...extra]);
          assert.equal(result.code, index === 2 ? 0 : 1, result.stderr);
          assert.ok(!(result.stdout + result.stderr).includes(MARK), result.stdout);
          assert.doesNotMatch(result.stdout, /[^\n\x20-\x7e]/, 'only plain ASCII comes out');
        });
      }
    }
  });

  test('a run changes no file', () => {
    for (const draft of [{}, { title: '' }]) {
      writeDraft(draft);
      const before = sandbox.snapshot();
      run(argsFor());
      assert.deepEqual(sandbox.snapshot(), before);
    }
  });

  test('it works where Node allows reading only: a write or a process start would fail', () => {
    writeDraft();
    const result = spawnSync(process.execPath, ['--permission', '--allow-fs-read=*', SCRIPT, ...argsFor()], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /[0-9a-f]{64}/);
  });

  test('it imports only Node modules that cannot start a process or open a connection, and only reading calls of node:fs', () => {
    const source = readFileSync(SCRIPT, 'utf8');
    const allowed = ['node:crypto', 'node:fs', 'node:path', 'node:process', 'node:url', 'node:util'];
    const modules = importedModules(source);
    assert.ok(modules.has('node:fs'));
    for (const name of modules) assert.ok(allowed.includes(name), `${name} is not an allowed import`);
    const names = /import \{([^}]+)\} from 'node:fs'/.exec(source)![1]!.split(',').map((name) => name.trim()).filter((name) => name !== '');
    for (const name of names) assert.ok(['lstatSync', 'readFileSync', 'realpathSync'].includes(name), `${name} is not a reading call`);
    assert.doesNotMatch(source, /\b(?:fetch|WebSocket|EventSource|getBuiltinModule)\b/);
  });

  test('it does nothing when it is imported, and gives the exit code as a process', () => {
    const imported = importWithBadEntry(SCRIPT);
    assert.equal(imported.code, 0, imported.stderr);
    assert.equal(imported.stdout, 'imported\n');
    writeDraft();
    assert.equal(spawnScript(SCRIPT, argsFor()).code, 0);
    writeDraft({ title: '' });
    assert.equal(spawnScript(SCRIPT, argsFor()).code, 1);
    assertRefused(spawnScript(SCRIPT, []), 'task-draft');
  });

  test('the header documents the usage, every rule, the exit codes and the zero-width joiner', () => {
    const source = readFileSync(SCRIPT, 'utf8');
    const header = headerOf(source, 80);
    const rules = new Set([...source.matchAll(/'((?:title|body|label|assignee)-[a-z]+)'/g)].map((match) => match[1]!));
    assert.equal(rules.size, 12, [...rules].join(' '));
    for (const part of [...rules, 'check <draft folder>', 'Exit code', 'no network', 'writes nothing', 'U+200D']) {
      subtest(part, () => assert.ok(header.includes(part), `the header does not say ${part}`));
    }
  });
});

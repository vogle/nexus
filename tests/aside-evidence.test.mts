// Tests for the qa pack's evidence writer: skills/nexus-qa/scripts/aside-evidence.mts.
// SPEC-20261215-qa-pack, AC-3 (REQ-11).
//
// The script reads the JSON that `aside repl --json` prints, from a file or from standard input, and writes each
// `EVIDENCE <name> <base64>` line of the output as a file in the evidence folder it is given. Each test gets a
// temporary folder as its working folder and runs the script in-process (`run`), so no test depends on another and
// nothing is written in the repository. The tests about the command line itself (stdin, a write that fails part way,
// the entry point) start the script as a process. The recorded output is tests/fixtures/qa/aside-repl-output.json.
// Run: node --test tests/aside-evidence.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync,
} from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { run } from '../skills/nexus-qa/scripts/aside-evidence.mts';
import { windowsSkip } from './helpers/platform.mts';
import { assertRefused, headerOf, importWithBadEntry, importedModules, linesOf, REPO, FIXTURES, Sandbox, spawnScript, subtest, type RunResult } from './helpers/checks.mts';

const SCRIPT = join(REPO, 'skills', 'nexus-qa', 'scripts', 'aside-evidence.mts');
const FIXTURE = join(FIXTURES, 'qa');
const ALLOWED_IMPORTS = new Set(['node:fs', 'node:path', 'node:process', 'node:url']);
const MIB = 1024 * 1024;
const MAX_FILE = 20 * MIB;
const MAX_INPUT = 150 * MIB;

function b64(data: Buffer | string): string {
  return Buffer.from(data).toString('base64');
}

/** The JSON `aside repl --json` prints for a run whose output is `text`. */
function envelope(text: string, error: unknown = null): string {
  return JSON.stringify({ run: { content: [{ type: 'text', text }], error, elapsedMs: 5219 } });
}

function evidenceLine(name: string, data: Buffer | string): string {
  return `EVIDENCE ${name} ${b64(data)}`;
}

function names(dir: string): string[] {
  return readdirSync(dir).sort();
}

type Options = { directory?: string; stdin?: boolean; cwd?: string };

class Case {
  readonly sandbox = new Sandbox();
  readonly root = realpathSync(this.sandbox.root);
  readonly dir = join(this.root, 'evidence', 'sample');
  readonly input = join(this.root, 'input.json');

  /** Runs the script on an envelope made from `text`; through a file by default, through stdin when asked. */
  runWith(text: string, options: Options & { error?: unknown } = {}): RunResult {
    return this.runJson(envelope(text, options.error ?? null), options);
  }

  runJson(raw: string | Buffer, options: Options = {}): RunResult {
    const data = typeof raw === 'string' ? Buffer.from(raw, 'utf8') : raw;
    const target = options.directory ?? this.dir;
    const io = { cwd: options.cwd ?? this.root };
    if (options.stdin) return run([target], { ...io, readStdin: () => data });
    writeFileSync(this.input, data);
    return run([target, this.input], io);
  }

  runArgs(...args: string[]): RunResult {
    return run(args, { cwd: this.root, readStdin: () => Buffer.alloc(0) });
  }

  spawn(args: string[], input?: Buffer | string): RunResult {
    return spawnScript(SCRIPT, args, { cwd: this.root, input: input ?? '' });
  }

  assertNothingWritten(): void {
    assert.ok(!existsSync(this.dir), `${this.dir} must not exist`);
  }

  read(name: string): Buffer {
    return readFileSync(join(this.dir, name));
  }
}

function withCase(): { current: Case } {
  const holder = { current: undefined as unknown as Case };
  beforeEach(() => {
    holder.current = new Case();
  });
  afterEach(() => holder.current.sandbox.cleanup());
  return holder;
}

describe('ScriptSource', () => {
  const source = readFileSync(SCRIPT, 'utf8');

  test('script imports only node:fs, path, process and url', () => {
    const imported = importedModules(source);
    assert.ok(imported.size > 0, 'the script imports nothing');
    for (const name of imported) assert.ok(ALLOWED_IMPORTS.has(name), `${name} is not an allowed import`);
  });

  test('script has no network or process call', () => {
    for (const word of ['fetch(', 'http', 'child_process', 'net.', 'dns', 'eval(', 'new Function']) {
      assert.ok(!source.includes(word), `the script holds ${word}`);
    }
  });

  test('header documents the rules', () => {
    const header = headerOf(source, 80);
    for (const word of ['EVIDENCE', 'base64', '20 MiB', '100 MiB', '150 MiB', 'symlink', 'exit', 'all-or-nothing',
      'png', 'jpeg', 'webp', 'txt', 'json', 'log']) {
      assert.ok(header.includes(word), word);
    }
  });

  test('the recorded output has the shape the script reads', () => {
    const data = JSON.parse(readFileSync(join(FIXTURE, 'aside-repl-output.json'), 'utf8'));
    assert.deepEqual(Object.keys(data), ['run']);
    assert.deepEqual(Object.keys(data.run).sort(), ['content', 'elapsedMs', 'error']);
    assert.equal(data.run.content[0].type, 'text');
  });
});

describe('RecordedOutput: AC-3, the files are written from a recorded `aside repl --json` output', () => {
  const t = withCase();
  const recorded = readFileSync(join(FIXTURE, 'aside-repl-output.json'));
  const sample = (name: string) => readFileSync(join(FIXTURE, 'sample-evidence', name));

  test('the recorded output writes each evidence file with its bytes', () => {
    const result = t.current.runJson(recorded);
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    for (const name of ['Q-1-expected.png', 'Q-2-console.txt']) assert.deepEqual(t.current.read(name), sample(name));
    assert.deepEqual(names(t.current.dir), ['Q-1-expected.png', 'Q-2-console.txt']);
  });

  test('the text lines come back unchanged, then one wrote line per file', () => {
    const result = t.current.runJson(recorded);
    const lines = linesOf(result.stdout);
    const text: string = JSON.parse(recorded.toString('utf8')).run.content[0].text;
    const expected = text.split('\n').filter((x) => !x.startsWith('EVIDENCE '));
    assert.deepEqual(lines.slice(0, expected.length), expected);
    const sizePng = statSync(join(FIXTURE, 'sample-evidence', 'Q-1-expected.png')).size;
    const sizeTxt = statSync(join(FIXTURE, 'sample-evidence', 'Q-2-console.txt')).size;
    assert.deepEqual(lines.slice(expected.length), [`wrote Q-1-expected.png (${sizePng} bytes)`, `wrote Q-2-console.txt (${sizeTxt} bytes)`]);
  });

  test('no evidence line is printed', () => {
    assert.ok(!t.current.runJson(recorded).stdout.includes('EVIDENCE'));
  });

  test('the same output through standard input gives the same files', () => {
    const result = t.current.runJson(recorded, { stdin: true });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(t.current.read('Q-1-expected.png'), sample('Q-1-expected.png'));
  });

  test('the same output through a real standard input, started as a process', () => {
    const result = t.current.spawn([t.current.dir], recorded);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(t.current.read('Q-1-expected.png'), sample('Q-1-expected.png'));
    assert.deepEqual(t.current.read('Q-2-console.txt'), sample('Q-2-console.txt'));
  });

  test('the real fixture in place writes into a folder given as an absolute path, started as a process', () => {
    const result = spawnScript(SCRIPT, [t.current.dir, join(FIXTURE, 'aside-repl-output.json')], { cwd: t.current.root });
    assert.equal(result.code, 0, result.stderr);
    assert.ok(statSync(join(t.current.dir, 'Q-1-expected.png')).isFile());
  });
});

describe('Write', () => {
  const t = withCase();

  test('the folder and its parents are created when missing', () => {
    const result = t.current.runWith(evidenceLine('a.png', 'abc'));
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(t.current.read('a.png'), Buffer.from('abc'));
  });

  test('an existing folder is used', () => {
    mkdirSync(t.current.dir, { recursive: true });
    writeFileSync(join(t.current.dir, 'old.png'), 'old');
    const result = t.current.runWith(evidenceLine('a.png', 'abc'));
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(t.current.read('old.png'), Buffer.from('old'));
  });

  test('a relative folder is read from the working folder', () => {
    const result = t.current.runWith(evidenceLine('a.png', 'abc'), { directory: 'evidence/sample' });
    assert.equal(result.code, 0, result.stderr);
    assert.ok(statSync(join(t.current.dir, 'a.png')).isFile());
  });

  test('a relative folder is read from the working folder of the process', () => {
    writeFileSync(t.current.input, envelope(evidenceLine('a.png', 'abc')));
    const result = t.current.spawn(['evidence/sample', t.current.input]);
    assert.equal(result.code, 0, result.stderr);
    assert.ok(statSync(join(t.current.dir, 'a.png')).isFile());
  });

  test('a trailing slash on the folder is fine', () => {
    const result = t.current.runWith(evidenceLine('a.png', 'abc'), { directory: `${t.current.dir}/` });
    assert.equal(result.code, 0, result.stderr);
  });

  test('every byte value survives', () => {
    const data = Buffer.concat(Array.from({ length: 4 }, () => Buffer.from(Array.from({ length: 256 }, (_, n) => n))));
    assert.equal(t.current.runWith(evidenceLine('all.png', data)).code, 0);
    assert.deepEqual(t.current.read('all.png'), data);
  });

  test('a file of exactly 20 MiB is written', () => {
    const result = t.current.runWith(evidenceLine('big.png', Buffer.alloc(MAX_FILE, 1)));
    assert.equal(result.code, 0, result.stderr);
    assert.equal(statSync(join(t.current.dir, 'big.png')).size, MAX_FILE);
    assert.ok(result.stdout.includes(`wrote big.png (${MAX_FILE} bytes)`));
  });

  test('every allowed extension is written', () => {
    const files = ['png', 'jpg', 'jpeg', 'webp', 'txt', 'json', 'log', 'PNG'].map((ext, n) => `e${n}.${ext}`);
    assert.equal(t.current.runWith(files.map((name) => evidenceLine(name, 'x')).join('\n')).code, 0);
    assert.deepEqual(names(t.current.dir), [...files].sort());
  });

  test('a name of 100 characters is written', () => {
    const name = `${'a'.repeat(96)}.png`;
    assert.equal(t.current.runWith(evidenceLine(name, 'x')).code, 0);
    assert.ok(statSync(join(t.current.dir, name)).isFile());
  });

  test('the wrote lines follow the order of the evidence lines', () => {
    const text = [evidenceLine('b.png', '1'), 'middle', evidenceLine('a.png', '22')].join('\n');
    assert.deepEqual(linesOf(t.current.runWith(text).stdout), ['middle', 'wrote b.png (1 bytes)', 'wrote a.png (2 bytes)']);
  });

  test('text lines are printed unchanged including blank and odd lines', () => {
    const text = 'first\n\n  indented EVIDENCE a.png x\nEVIDENCE\nevidence a.png x\nEVIDENCE: note\nlast';
    const result = t.current.runWith(text);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, `${text}\n`);
  });

  test('output with no evidence prints the text and creates no folder', () => {
    const result = t.current.runWith('hello\nworld');
    assert.equal(result.code, 0);
    assert.equal(result.stdout, 'hello\nworld\n');
    t.current.assertNothingWritten();
  });

  test('an empty text prints nothing', () => {
    const result = t.current.runWith('');
    assert.deepEqual([result.code, result.stdout], [0, '']);
  });

  test('several text blocks are joined by a newline and other types are ignored', () => {
    const raw = JSON.stringify({ run: { content: [
      { type: 'text', text: 'one' }, { type: 'image', data: 'xx' },
      { type: 'text', text: evidenceLine('a.png', 'abc') }, { type: 'text', text: 'two' }], error: null } });
    const result = t.current.runJson(raw);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, 'one\ntwo\nwrote a.png (3 bytes)\n');
  });

  test('a line that ends with a carriage return is read', () => {
    const result = t.current.runWith(`${evidenceLine('a.png', 'abc')}\r\nnext\r\n`);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(t.current.read('a.png'), Buffer.from('abc'));
  });

  test('only the evidence files are written', () => {
    t.current.runWith(evidenceLine('a.png', 'abc'));
    assert.deepEqual(names(t.current.dir), ['a.png']);
    assert.deepEqual(names(t.current.root), ['evidence', 'input.json']);
  });
});

describe('AllOrNothing', () => {
  const t = withCase();

  test('one bad line among good ones writes nothing and exits 2', () => {
    const text = [evidenceLine('a.png', '1'), evidenceLine('b.exe', '2'), evidenceLine('c.png', '3')].join('\n');
    assertRefused(t.current.runWith(text), 'b.exe');
    t.current.assertNothingWritten();
  });

  test('a bad line after the good ones writes nothing in an existing folder', () => {
    mkdirSync(t.current.dir, { recursive: true });
    assertRefused(t.current.runWith(`${evidenceLine('a.png', '1')}\nEVIDENCE b.png !!!!`));
    assert.deepEqual(readdirSync(t.current.dir), []);
  });

  test('an existing file stops the whole run', () => {
    mkdirSync(t.current.dir, { recursive: true });
    writeFileSync(join(t.current.dir, 'b.png'), 'old');
    assertRefused(t.current.runWith(`${evidenceLine('a.png', '1')}\n${evidenceLine('b.png', '2')}`), 'b.png', 'exists');
    assert.deepEqual(names(t.current.dir), ['b.png']);
    assert.deepEqual(t.current.read('b.png'), Buffer.from('old'));
  });

  test('a run error with a bad line is still exit 2 and writes nothing', () => {
    assertRefused(t.current.runWith(`${evidenceLine('a.png', '1')}\nEVIDENCE ../x.png eA==`, { error: 'boom' }));
    t.current.assertNothingWritten();
  });

  test('a refused run prints nothing on standard output', () => {
    assert.equal(t.current.runWith(`some text\n${evidenceLine('a.exe', '1')}`).stdout, '');
  });
});

describe('Name', () => {
  const t = withCase();

  test('unsafe names are refused', () => {
    const list = ['../x.png', '..', 'a/b.png', 'a\\b.png', '.hidden.png', '-x.png', 'x', 'x.exe', 'x.png.exe',
      'x.png.', 'a..b.png', 'x.sh', 'x.svg', 'x.html', `${'a'.repeat(97)}.png`, 'x.png/', '/abs.png',
      'C:x.png', 'ü.png', 'a%2e.png', 'x.pn g'];
    for (const name of list) {
      subtest(name, () => {
        assertRefused(t.current.runWith(`EVIDENCE ${name} ${b64('x')}`));
        t.current.assertNothingWritten();
      });
    }
  });

  test('a refused name is named in the message', () => {
    assertRefused(t.current.runWith(`EVIDENCE ../x.png ${b64('x')}`), '../x.png');
  });

  test('a name that is nothing but an extension is refused', () => {
    assertRefused(t.current.runWith(`EVIDENCE .png ${b64('x')}`));
  });

  test('a name used twice is refused', () => {
    assertRefused(t.current.runWith(`${evidenceLine('a.png', '1')}\n${evidenceLine('a.png', '2')}`), 'a.png', 'twice');
    t.current.assertNothingWritten();
  });

  test('a name used twice in another case is refused', () => {
    assertRefused(t.current.runWith(`${evidenceLine('a.png', '1')}\n${evidenceLine('A.png', '2')}`));
    t.current.assertNothingWritten();
  });

  test('an existing file is never overwritten', () => {
    mkdirSync(t.current.dir, { recursive: true });
    writeFileSync(join(t.current.dir, 'a.png'), 'old');
    assertRefused(t.current.runWith(evidenceLine('a.png', 'new')), 'a.png', 'exists');
    assert.deepEqual(t.current.read('a.png'), Buffer.from('old'));
  });

  test('an existing symlink of that name is refused and its target untouched', () => {
    mkdirSync(t.current.dir, { recursive: true });
    const target = join(t.current.root, 'target.png');
    writeFileSync(target, 'target');
    symlinkSync(target, join(t.current.dir, 'a.png'));
    assertRefused(t.current.runWith(evidenceLine('a.png', 'new')), 'a.png');
    assert.deepEqual(readFileSync(target), Buffer.from('target'));
  });

  test('a dangling symlink of that name is refused', () => {
    mkdirSync(t.current.dir, { recursive: true });
    symlinkSync(join(t.current.root, 'nowhere.png'), join(t.current.dir, 'a.png'));
    assertRefused(t.current.runWith(evidenceLine('a.png', 'new')), 'a.png');
    assert.ok(!existsSync(join(t.current.root, 'nowhere.png')));
  });

  test('an existing folder of that name is refused', () => {
    mkdirSync(join(t.current.dir, 'a.png'), { recursive: true });
    assertRefused(t.current.runWith(evidenceLine('a.png', 'new')), 'a.png');
  });
});

describe('WriteFailure', () => {
  const t = withCase();

  test('a write that fails part way removes the files already written (a file-size limit makes the second write fail)', { skip: windowsSkip('posix-feature', 'it limits the file size with ulimit, a POSIX shell feature') || (!existsSync('/bin/sh') && 'needs /bin/sh and ulimit') }, () => {
    const text = `${evidenceLine('a.png', 'x'.repeat(10))}\n${evidenceLine('b.png', 'y'.repeat(5000))}`;
    writeFileSync(t.current.input, envelope(text));
    // ulimit -f counts 512-byte blocks: 2 blocks are 1024 bytes, enough for the first file and not for the second.
    const result = spawnSync('/bin/sh', ['-c', 'trap "" XFSZ; ulimit -f 2; exec "$0" "$@"', process.execPath, SCRIPT, t.current.dir, t.current.input], {
      cwd: t.current.root, encoding: 'utf8',
    });
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.equal(result.stdout, '');
    assert.deepEqual(readdirSync(t.current.dir), []);
  });
});

describe('Base64', () => {
  const t = withCase();

  test('malformed payloads are refused', () => {
    const cases: Record<string, string> = {
      'no payload': 'EVIDENCE a.png',
      'empty payload': 'EVIDENCE a.png ',
      'two spaces': 'EVIDENCE a.png  YWJj',
      'extra word': 'EVIDENCE a.png YWJj more',
      tab: 'EVIDENCE a.png\tYWJj',
      length: 'EVIDENCE a.png YWJjZ',
      'url-safe': 'EVIDENCE a.png ab-_',
      'bad padding': 'EVIDENCE a.png YWJj=',
      'padding inside': 'EVIDENCE a.png YW==YWJj',
      'too much padding': 'EVIDENCE a.png Y===',
      'non-canonical bits': 'EVIDENCE a.png YR==',
      'not base64': 'EVIDENCE a.png !!!!',
      'newline in payload': 'EVIDENCE a.png YW\nJj',
      'letters outside the alphabet': 'EVIDENCE a.png YWJjé',
    };
    for (const [label, line] of Object.entries(cases)) {
      subtest(label, () => {
        assertRefused(t.current.runWith(line));
        t.current.assertNothingWritten();
      });
    }
  });

  test('a good payload with and without padding is accepted', () => {
    for (const data of ['a', 'ab', 'abc', 'abcd']) {
      subtest(data, () => {
        rmSync(t.current.dir, { recursive: true, force: true });
        assert.equal(t.current.runWith(evidenceLine('a.png', data)).code, 0);
        assert.deepEqual(t.current.read('a.png'), Buffer.from(data));
      });
    }
  });

  test('an empty file is refused', () => {
    assertRefused(t.current.runWith('EVIDENCE a.png'));
  });
});

describe('Size', () => {
  const t = withCase();

  test('a file over 20 MiB is refused', () => {
    assertRefused(t.current.runWith(evidenceLine('big.png', Buffer.alloc(MAX_FILE + 1))), 'big.png', '20 MiB');
    t.current.assertNothingWritten();
  });

  test('a total over 100 MiB is refused and nothing is written', () => {
    const chunk = Buffer.alloc(17 * MIB + MIB / 2, 2);
    const text = Array.from({ length: 6 }, (_, n) => evidenceLine(`part-${n}.png`, chunk)).join('\n');
    assertRefused(t.current.runWith(text), '100 MiB');
    t.current.assertNothingWritten();
  });

  test('an input file over 150 MiB is refused without being read', () => {
    writeFileSync(t.current.input, '');
    truncateSync(t.current.input, MAX_INPUT + 1);
    assertRefused(run([t.current.dir, t.current.input], { cwd: t.current.root }), '150 MiB');
    t.current.assertNothingWritten();
  });

  test('an input file of exactly 150 MiB is not refused for its size', () => {
    writeFileSync(t.current.input, '');
    truncateSync(t.current.input, MAX_INPUT);
    const result = run([t.current.dir, t.current.input], { cwd: t.current.root });
    assert.equal(result.code, 2);
    assert.ok(!result.stderr.includes('150 MiB'), result.stderr);
  });

  test('an input over 150 MiB on standard input is refused, started as a process', () => {
    // Standard input is a file here: a pipe makes the script wait for each 64 KiB block (it sleeps 5 ms when the
    // pipe is empty), which turns 150 MiB into several seconds. The limit is checked the same way on either.
    const big = join(t.current.root, 'big-input');
    writeFileSync(big, '');
    truncateSync(big, 152 * MIB);
    const fd = openSync(big, 'r');
    try {
      const result = spawnSync(process.execPath, [SCRIPT, t.current.dir], {
        cwd: t.current.root, stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8', timeout: 60000,
      });
      assert.equal(result.status, 2, result.stderr);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes('150 MiB'), result.stderr);
    } finally {
      closeSync(fd);
    }
    t.current.assertNothingWritten();
  });
});

describe('JsonInput', () => {
  const t = withCase();

  test('text that is not json is refused', () => {
    for (const raw of ['', 'not json', '{', '[1, 2', '\x00']) {
      subtest(raw, () => {
        assertRefused(t.current.runJson(raw), 'JSON');
        t.current.assertNothingWritten();
      });
    }
  });

  test('json of the wrong shape is refused', () => {
    const shapes = ['[]', 'null', '3', '"x"', '{}', '{"run": null}', '{"run": []}', '{"run": {}}',
      '{"run": {"content": null}}', '{"run": {"content": "text"}}', '{"run": {"content": {}}}',
      '{"run": {"content": [null]}}', '{"run": {"content": [{"type": "text"}]}}',
      '{"run": {"content": [{"type": "text", "text": 5}]}}'];
    for (const raw of shapes) {
      subtest(raw, () => {
        assertRefused(t.current.runJson(raw));
        t.current.assertNothingWritten();
      });
    }
  });

  test('a missing run content is named', () => {
    assertRefused(t.current.runJson('{"run": {"error": null}}'), 'run.content');
  });

  test('an input file that does not exist is refused', () => {
    assertRefused(t.current.runArgs(t.current.dir, join(t.current.root, 'missing.json')), 'missing.json');
  });

  test('an input that is a folder is refused', () => {
    assertRefused(t.current.runArgs(t.current.dir, t.current.root), 'not a file');
  });

  test('no arguments exit 2 with usage', () => {
    assertRefused(t.current.runArgs(), 'usage');
    assert.match(t.current.spawn([]).stderr, /^aside-evidence: usage: aside-evidence\.mts <evidence dir> \[<json file>\]/);
  });

  test('three arguments exit 2', () => {
    assertRefused(t.current.runArgs(t.current.dir, t.current.input, 'extra'), 'usage');
  });

  test('an unknown flag exits 2', () => {
    assertRefused(t.current.runArgs('--fast', t.current.dir), '--fast');
  });

  test('a json flag value is not an option', () => {
    assertRefused(t.current.runArgs(t.current.dir, '--json'), '--json');
  });

  test('an empty folder argument exits 2 and writes nothing', () => {
    writeFileSync(t.current.input, envelope(evidenceLine('a.png', 'abc')));
    assertRefused(t.current.runArgs('', t.current.input), 'usage');
    assert.ok(!existsSync(join(t.current.root, 'a.png')));
  });
});

describe('RunError', () => {
  const t = withCase();

  test('a run error exits 1 after writing the evidence and printing the text', () => {
    const result = t.current.runWith(`before\n${evidenceLine('a.png', 'abc')}\nafter`, { error: 'TypeError: page is null' });
    assert.equal(result.code, 1, result.stderr);
    assert.deepEqual(t.current.read('a.png'), Buffer.from('abc'));
    assert.equal(result.stdout, 'before\nafter\nwrote a.png (3 bytes)\n');
    assert.ok(result.stderr.includes('TypeError: page is null'));
  });

  test('an error object is printed as json on standard error', () => {
    const result = t.current.runWith('x', { error: { name: 'TimeoutError', message: 'waited 120 s' } });
    assert.equal(result.code, 1);
    assert.ok(result.stderr.includes('TimeoutError'));
    assert.ok(result.stderr.includes('waited 120 s'));
  });

  test('an error with no evidence still exits 1 and creates no folder', () => {
    const result = t.current.runWith('hello', { error: 'boom' });
    assert.equal(result.code, 1);
    assert.equal(result.stdout, 'hello\n');
    t.current.assertNothingWritten();
  });

  test('a null or absent error is a clean run', () => {
    const raw = JSON.stringify({ run: { content: [{ type: 'text', text: 'ok' }] } });
    assert.equal(t.current.runJson(raw).code, 0);
    assert.equal(t.current.runWith('ok').code, 0);
  });

  test('a truthy error or any object or string is an error', () => {
    for (const error of ['x', ' ', 1, {}, [], { name: 'Error' }, ['a'], true]) {
      subtest(error, () => assert.equal(t.current.runWith('ok', { error }).code, 1));
    }
  });

  test('false, empty string, zero and null are no error', () => {
    for (const error of [false, '', 0, null]) {
      subtest(error, () => {
        const result = t.current.runWith('ok', { error });
        assert.equal(result.code, 0, result.stderr);
        assert.equal(result.stderr, '');
      });
    }
  });

  test('an error with no usable content exits 1 and prints the error', () => {
    const shapes = ['{"run": {"error": "ReferenceError: x is not defined"}}',
      '{"run": {"error": "ReferenceError: x is not defined", "content": null}}',
      '{"run": {"error": "ReferenceError: x is not defined", "content": "text"}}',
      '{"run": {"error": "ReferenceError: x is not defined", "content": {}}}'];
    for (const raw of shapes) {
      subtest(raw, () => {
        const result = t.current.runJson(raw);
        assert.equal(result.code, 1, result.stderr);
        assert.equal(result.stdout, '');
        assert.ok(result.stderr.includes('ReferenceError: x is not defined'));
        t.current.assertNothingWritten();
      });
    }
  });

  test('an error object with no content is printed as json', () => {
    const result = t.current.runJson('{"run": {"error": {"name": "TimeoutError", "message": "waited 120 s"}}}');
    assert.equal(result.code, 1);
    assert.ok(result.stderr.includes('TimeoutError'));
    assert.ok(result.stderr.includes('waited 120 s'));
  });

  test('no error and no content is still exit 2', () => {
    for (const raw of ['{"run": {"error": false}}', '{"run": {"error": ""}}', '{"run": {"error": null}}', '{"run": {"error": 0}}', '{"run": {}}']) {
      subtest(raw, () => assertRefused(t.current.runJson(raw), 'run.content'));
    }
  });

  test('an error without a run object is still exit 2', () => {
    for (const raw of ['{"error": "boom"}', '{"run": null, "error": "boom"}', '{"run": "boom"}', '{"run": []}']) {
      subtest(raw, () => assertRefused(t.current.runJson(raw), 'run'));
    }
  });

  test('an error with bad json is still exit 2', () => {
    assertRefused(t.current.runJson('{"run": {"error": "boom"'), 'JSON');
  });

  test('the exit code and streams of a run error, started as a process', () => {
    writeFileSync(t.current.input, envelope(`before\n${evidenceLine('a.png', 'abc')}`, 'TypeError: page is null'));
    const result = t.current.spawn([t.current.dir, t.current.input]);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, 'before\nwrote a.png (3 bytes)\n');
    assert.equal(result.stderr, 'aside-evidence: the Aside run reported an error: TypeError: page is null\n');
  });
});

describe('Symlink', () => {
  const t = withCase();
  let elsewhere = '';
  beforeEach(() => {
    elsewhere = join(t.current.root, 'elsewhere');
    mkdirSync(elsewhere);
  });

  test('a folder that is a symlink is refused and its target untouched', () => {
    const link = join(t.current.root, 'link');
    symlinkSync(elsewhere, link);
    assertRefused(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: link }), 'symlink');
    assert.deepEqual(readdirSync(elsewhere), []);
  });

  test('a parent that is a symlink is refused', () => {
    symlinkSync(elsewhere, join(t.current.root, 'evidence'));
    assertRefused(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: 'evidence/sample' }), 'symlink');
    assert.deepEqual(readdirSync(elsewhere), []);
  });

  test('a parent that is a symlink is refused when the folder is given as an absolute path', () => {
    symlinkSync(elsewhere, join(t.current.root, 'evidence'));
    assertRefused(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: t.current.dir }), 'symlink');
    assert.deepEqual(readdirSync(elsewhere), []);
  });

  test('a deeper parent that is a symlink is refused', () => {
    mkdirSync(join(t.current.root, 'evidence'));
    symlinkSync(elsewhere, join(t.current.root, 'evidence', 'sample'));
    assertRefused(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: 'evidence/sample/inner' }), 'symlink');
    assert.deepEqual(readdirSync(elsewhere), []);
  });

  test('a dangling symlink as the folder is refused', () => {
    const link = join(t.current.root, 'dangling');
    symlinkSync(join(t.current.root, 'nowhere'), link);
    assertRefused(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: link }), 'symlink');
    assert.ok(!existsSync(join(t.current.root, 'nowhere')));
  });

  test('a symlink as the folder is refused from another working folder', () => {
    const link = join(t.current.root, 'link');
    symlinkSync(elsewhere, link);
    const other = new Sandbox();
    try {
      assertRefused(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: link, cwd: realpathSync(other.root) }), 'symlink');
    } finally {
      other.cleanup();
    }
    assert.deepEqual(readdirSync(elsewhere), []);
  });

  test('a folder that is a file is refused', () => {
    writeFileSync(join(t.current.root, 'evidence'), 'x');
    assertRefused(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: 'evidence/sample' }), 'not a folder');
    assert.deepEqual(readFileSync(join(t.current.root, 'evidence')), Buffer.from('x'));
  });

  test('a real folder inside the working folder is fine', () => {
    mkdirSync(join(t.current.root, 'evidence'));
    assert.equal(t.current.runWith(evidenceLine('a.png', 'abc'), { directory: 'evidence/sample' }).code, 0);
  });

  test('a dotdot path that leaves through no symlink is resolved', () => {
    const result = t.current.runWith(evidenceLine('a.png', 'abc'), { directory: 'evidence/../evidence/sample' });
    assert.equal(result.code, 0, result.stderr);
    assert.ok(statSync(join(t.current.dir, 'a.png')).isFile());
  });
});

describe('CommandLine: importing and symlinking the script', () => {
  const t = withCase();

  test('importing the script from a process whose argv[1] is not a file throws nothing and prints nothing', () => {
    const result = importWithBadEntry(SCRIPT);
    assert.deepEqual([result.code, result.stdout, result.stderr], [0, 'imported\n', '']);
  });

  test('importing the script runs nothing and prints nothing', () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `import ${JSON.stringify(pathToFileURL(SCRIPT).href)}`], { encoding: 'utf8', input: '' });
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, '', '']);
  });

  test('a symlink to the script still runs it', () => {
    const link = join(t.current.root, 'link-evidence.mts');
    symlinkSync(SCRIPT, link);
    writeFileSync(t.current.input, envelope(evidenceLine('a.png', 'abc')));
    const result = spawnScript(link, [t.current.dir, t.current.input], { cwd: t.current.root });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.deepEqual(t.current.read('a.png'), Buffer.from('abc'));
  });
});

// Tests for skills/nexus/scripts/report.mts: SPEC-20261220-nexus-report, AC-1 (REQ-4, REQ-5), and the fallback link
// of REQ-9. The script is called in process through run(), and once as a program for the standard-input path.
// Run: node --test tests/report.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';

import { FORMS, KEY_PATTERN, run } from '../skills/nexus/scripts/report.mts';
import { read, repoPath, subtest } from './helpers/packs.mts';

const SCRIPT = repoPath('skills', 'nexus', 'scripts', 'report.mts');
const KEY_SCAN = repoPath('skills', 'nexus-dev', 'scripts', 'key-scan');
const HOME = '/Users/dana';
const PROJECT = '/Users/dana/work/zephyr-shop';

/** A key-shaped body built at run time, so no literal key sits in the repository. */
function token(seed: string, length: number, alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'): string {
  const digest = createHash('sha256').update(seed).digest();
  const bytes = Buffer.concat([digest, digest, digest, digest]);
  return [...bytes.subarray(0, length)].map((byte) => alphabet[byte % alphabet.length]).join('');
}

/** One token of each format the key scan knows, the same shapes tests/key-scan.test.mts builds. */
function keys(): Record<string, string> {
  return {
    anthropic: 'sk-' + 'ant-api03-' + token('a', 40).toLowerCase(),
    'openai legacy': 'sk-' + token('b', 48),
    'openai project': 'sk-' + 'proj-' + 'Ab-' + token('h', 12) + '_' + token('i', 30),
    'openai service account': 'sk-' + 'svcacct-' + 'Ab_cDe-' + token('j', 40),
    'openai admin': 'sk-' + 'admin-' + token('k', 8) + '-' + token('l', 30),
    'github token': 'gh' + 'p_' + token('c', 36),
    'github pat': 'github' + '_pat_' + token('d', 60),
    'aws access key': 'AK' + 'IA' + token('e', 16),
    slack: 'xo' + 'xb-' + token('f', 24),
    google: 'AI' + 'za' + token('g', 35),
    'rsa private key header': '-----BEGIN RSA ' + 'PRIVATE KEY-----',
    'pgp private key header': '-----BEGIN PGP ' + 'PRIVATE KEY BLOCK-----',
  };
}

describe('report.mts redact (AC-1, REQ-4)', () => {
  let dir: string;
  const draft = (text: string, name = 'draft.md'): string => {
    const path = join(dir, name);
    writeFileSync(path, text, 'utf8');
    return path;
  };
  const redact = (text: string, ...extra: string[]) => run(['redact', draft(text), '--project', PROJECT, '--home', HOME, ...extra]);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nexus-report-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('the home folder becomes ~ and the project folder <project>, the project first', () => {
    const result = redact(`at ${PROJECT}/src/cart.ts:4\nconfig in ${HOME}/.claude/settings.json\nthe folder ${PROJECT}\n`);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, 'at <project>/src/cart.ts:4\nconfig in ~/.claude/settings.json\nthe folder <project>\n');
  });

  test('a folder that only starts with the same letters is left alone', () => {
    const text = `${HOME}2/work and ${PROJECT}-old/x and ${PROJECT}.bak and /mnt${HOME}/x\n`;
    // only the home folder, which holds the two look-alikes, is replaced there; neither is the project
    assert.equal(redact(text).stdout, `${HOME}2/work and ~/work/zephyr-shop-old/x and ~/work/zephyr-shop.bak and /mnt${HOME}/x\n`);
  });

  test('a path at the end of a sentence and inside a file URL is still replaced', () => {
    assert.equal(redact(`failed in ${PROJECT}. See file://${PROJECT}/a.mts and (${HOME}).\n`).stdout,
      'failed in <project>. See file://<project>/a.mts and (~).\n');
  });

  test('a Windows path with backslashes is replaced too', () => {
    const result = run(['redact', draft('error in C:\\Users\\dana\\shop\\src\\a.ts and C:\\Users\\dana\\.claude\n'),
      '--project', 'C:\\Users\\dana\\shop', '--home', 'C:\\Users\\dana']);
    assert.equal(result.stdout, 'error in <project>\\src\\a.ts and ~\\.claude\n');
  });

  test('a project that sits outside the home folder is replaced on its own', () => {
    const result = run(['redact', draft('see /srv/shop/a.ts and /Users/dana/x\n'), '--project', '/srv/shop', '--home', HOME]);
    assert.equal(result.stdout, 'see <project>/a.ts and ~/x\n');
  });

  test('an e-mail address becomes <redacted>, a package spec does not', () => {
    const result = redact('mail jane.doe+x@zephyr-bank.example failed; uses @types/node@22 and pkg@1.2.3\n');
    assert.equal(result.stdout, 'mail <redacted> failed; uses @types/node@22 and pkg@1.2.3\n');
  });

  test('a token of each key-scan format becomes <redacted>', () => {
    for (const [name, key] of Object.entries(keys())) {
      subtest(name, () => {
        const result = redact(`first line\nvalue = ${key}\nlast line\n`);
        assert.equal(result.code, 0, result.stderr);
        assert.ok(!result.stdout.includes(key), 'the key is still there');
        assert.equal(result.stdout, 'first line\nvalue = <redacted>\nlast line\n');
      });
    }
  });

  test('a private key block is removed with its body, not only its header line', () => {
    const body = token('pem', 60);
    const block = `-----BEGIN RSA ${'PRIVATE KEY'}-----\n${body}\n${body}\n-----END RSA ${'PRIVATE KEY'}-----`;
    const result = redact(`before\n${block}\nafter\n`);
    assert.equal(result.stdout, 'before\n<redacted>\nafter\n');
    assert.ok(!result.stdout.includes(body));
  });

  test('a cut-off key block with escaped line breaks (as in JSON) loses its body too, not only its header (N2)', () => {
    const body = token('pem', 60);
    const block = `"-----BEGIN RSA ${'PRIVATE KEY'}-----\\n${body}\\n${body}"`;
    const result = redact(`before ${block} after\n`);
    assert.equal(result.stdout, 'before "<redacted>" after\n');
    assert.ok(!result.stdout.includes(body));
  });

  test('a key at the very start of the text is found too', () => {
    const key = keys().google!;
    assert.equal(redact(`${key} tail\n`).stdout, '<redacted> tail\n');
  });

  test('the names of --names become <name>, ignoring case, with comments and blank lines skipped', () => {
    const names = draft('# internal projects\n\nZephyrBank\n  Orion Ledger  \n', 'names.txt');
    const result = redact('open zephyrbank-checkout and ORION LEDGER, also ZEPHYRBANK\n', '--names', names);
    assert.equal(result.stdout, 'open <name>-checkout and <name>, also <name>\n');
  });

  test('with no --names it reads .git/info/private-names of the project', () => {
    const project = join(dir, 'project');
    mkdirSync(project);
    const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: project, env }).status, 0);
    mkdirSync(join(project, '.git', 'info'), { recursive: true });
    writeFileSync(join(project, '.git', 'info', 'private-names'), 'Zephyrbank\n', 'utf8');
    const file = draft('error for zephyrbank in <x>\n');
    const result = run(['redact', file, '--project', project, '--home', HOME]);
    assert.equal(result.stdout, 'error for <name> in <x>\n');
  });

  test('no private-names file is fine and changes nothing', () => {
    const project = join(dir, 'plain');
    mkdirSync(project);
    const result = run(['redact', draft('error for zephyrbank\n'), '--project', project, '--home', HOME]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, 'error for zephyrbank\n');
  });

  test('a path with the name inside becomes <project> first, so the rest of the text stays readable', () => {
    const names = draft('zephyr\n', 'names.txt');
    assert.equal(redact(`in ${PROJECT}/zephyr.ts and zephyr\n`, '--names', names).stdout, 'in <project>/<name>.ts and <name>\n');
  });

  test('Nexus paths, the error text and a clean draft come back unchanged', () => {
    const text = [
      'node skills/nexus-task/scripts/task-state.mts board .nexus/.local/task --agents a.json',
      "TypeError: Cannot read properties of undefined (reading 'number')",
      '    at boardRows (skills/nexus-task/scripts/task-state.mts:412:19)',
      'exit code: 1',
      '### What happened',
      '<!-- nexus-report:fp:0123456789abcdef -->',
      '',
    ].join('\n');
    const result = redact(text);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, text);
  });

  test('running it on its own output changes nothing more', () => {
    const once = redact(`x ${PROJECT}/a ${HOME}/b jane@zephyr-bank.example ${keys().google}\n`).stdout;
    assert.equal(redact(once).stdout, once);
  });

  test('the summary on stderr counts what was replaced, and never shows the value', () => {
    const key = keys().google!;
    const result = redact(`${PROJECT}/a ${PROJECT}/b ${HOME}/c jane@zephyr-bank.example ${key}\n`);
    assert.match(result.stderr, /project 2/);
    assert.match(result.stderr, /home 1/);
    assert.match(result.stderr, /e-mail 1/);
    assert.match(result.stderr, /key 1/);
    assert.ok(!result.stderr.includes(key) && !result.stderr.includes('jane'));
  });

  test('bad calls exit 2 and print nothing on stdout', () => {
    const file = draft('x\n');
    const bad: string[][] = [
      [],
      ['redact'],
      ['redact', file],
      ['redact', file, '--project', 'relative/path'],
      ['redact', join(dir, 'missing.md'), '--project', PROJECT],
      ['redact', file, '--project', PROJECT, '--home', 'relative'],
      ['redact', file, '--project', PROJECT, '--names', join(dir, 'missing.txt')],
      ['redact', file, '--project', PROJECT, '--unknown', 'x'],
      ['frobnicate'],
    ];
    for (const args of bad) {
      subtest(args.join(' '), () => {
        const result = run(args);
        assert.equal(result.code, 2);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /report:/);
      });
    }
  });

  test('a home folder of / is never used as a pattern', () => {
    const result = run(['redact', draft('a /usr/bin/x\n'), '--project', PROJECT, '--home', '/']);
    assert.equal(result.stdout, 'a /usr/bin/x\n');
  });
});

describe('the key pattern is the one key-scan uses (REQ-4)', () => {
  test('KEY_PATTERN equals the pattern line of the dev skill key-scan', () => {
    const line = read(KEY_SCAN).split('\n').find((entry) => entry.startsWith("pattern='"));
    assert.ok(line, 'key-scan has no pattern line');
    assert.equal(KEY_PATTERN, line.slice("pattern='".length, -1));
  });

  test('every token the key scan finds is one report finds, and the other way round', () => {
    for (const [name, key] of Object.entries(keys())) {
      subtest(name, () => {
        const scan = spawnSync('grep', ['-aoE', KEY_PATTERN], { input: `x ${key}\n`, encoding: 'utf8' });
        assert.equal(scan.status, 0, 'the ERE does not find the token');
        assert.ok(new RegExp(KEY_PATTERN).test(`x ${key}\n`), 'the JavaScript pattern does not find the token');
      });
    }
  });
});

describe('report.mts fingerprint (AC-1, REQ-5)', () => {
  const facts = (over: Record<string, string> = {}): string => {
    const base: Record<string, string> = {
      version: '1.8.0',
      pack: 'task',
      stage: 'board',
      script: 'task-state.mts',
      error: "TypeError: Cannot read properties of undefined (reading 'number')",
    };
    return Object.entries({ ...base, ...over }).map(([key, value]) => `${key}: ${value}`).join('\n') + '\n';
  };
  let dir: string;
  const print = (text: string, ...extra: string[]) => {
    const path = join(dir, 'facts.txt');
    writeFileSync(path, text, 'utf8');
    return run(['fingerprint', path, ...extra]);
  };
  const value = (text: string): string => {
    const result = print(text);
    assert.equal(result.code, 0, result.stderr);
    return result.stdout.trim();
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nexus-report-fp-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('the value is 16 hexadecimal characters on one line', () => {
    const result = print(facts());
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^[0-9a-f]{16}\n$/);
  });

  test('the same facts always give the same value', () => {
    assert.equal(value(facts()), value(facts()));
  });

  test('errors that differ only in numbers give the same value', () => {
    assert.equal(value(facts({ error: 'Error: record 12 has 3 comments after line 40' })),
      value(facts({ error: 'Error: record 9931 has 17 comments after line 2' })));
  });

  test('errors that differ only in paths give the same value', () => {
    const a = value(facts({ error: 'ENOENT: cannot read /Users/dana/work/shop/.nexus/.local/task/github-a-b-1.md' }));
    const b = value(facts({ error: 'ENOENT: cannot read C:\\Users\\kim\\proj\\.nexus\\.local\\task\\github-c-d-7.md' }));
    const c = value(facts({ error: 'ENOENT: cannot read <project>/.nexus/.local/task/x.md' }));
    const d = value(facts({ error: 'ENOENT: cannot read src/lib/other.mts' }));
    assert.equal(a, b);
    assert.equal(a, c);
    assert.equal(a, d);
  });

  test('errors that differ only in quoted text give the same value', () => {
    const a = value(facts({ error: `SyntaxError: Unexpected token 'x' in "file one.json" near \`abc\`` }));
    const b = value(facts({ error: `SyntaxError: Unexpected token '}' in "other.json" near \`zzz\`` }));
    assert.equal(a, b);
  });

  test('an apostrophe inside a word is not a quote', () => {
    const a = value(facts({ error: "can't find the record" }));
    const b = value(facts({ error: "can't find the schema" }));
    assert.notEqual(a, b);
  });

  test('case and spacing do not change the value', () => {
    assert.equal(value(facts({ error: 'Error:   Record  Missing' })), value(facts({ error: 'error: record missing' })));
  });

  test('another error message, stage, script, pack or minor line gives another value', () => {
    const base = value(facts());
    const others = {
      'another message': value(facts({ error: 'TypeError: x is not a function' })),
      stage: value(facts({ stage: 'sync' })),
      script: value(facts({ script: 'report.mts' })),
      pack: value(facts({ pack: 'dev' })),
      'minor line': value(facts({ version: '1.9.0' })),
      'major line': value(facts({ version: '2.8.0' })),
    };
    for (const [name, other] of Object.entries(others)) subtest(name, () => assert.notEqual(other, base));
    assert.equal(new Set(Object.values(others)).size, Object.keys(others).length, 'two of them collide');
  });

  test('another patch version gives the same value', () => {
    assert.equal(value(facts({ version: '1.8.3' })), value(facts({ version: 'v1.8.0' })));
  });

  test('the script may be given as a path and with its arguments', () => {
    assert.equal(value(facts({ script: 'node /p/skills/nexus-task/scripts/task-state.mts board x' })), value(facts()));
  });

  test('a missing version, pack, stage or script counts as unknown, and still gives a value', () => {
    const text = 'error: Error: boom\n';
    assert.match(value(text), /^[0-9a-f]{16}$/);
    assert.equal(value(text), value('version: unknown\npack: unknown\nstage: unknown\nscript: unknown\nerror: Error: boom\n'));
  });

  test('--marker prints the hidden marker line', () => {
    const plain = value(facts());
    const result = print(facts(), '--marker');
    assert.equal(result.stdout, `<!-- nexus-report:fp:${plain} -->\n`);
  });

  test('the facts may come on standard input', () => {
    const result = run(['fingerprint'], () => facts());
    assert.equal(result.stdout.trim(), value(facts()));
    const piped = spawnSync(process.execPath, [SCRIPT, 'fingerprint', '-'], { input: facts(), encoding: 'utf8' });
    assert.equal(piped.status, 0, piped.stderr);
    assert.equal(piped.stdout.trim(), value(facts()));
  });

  test('only the first error line counts', () => {
    assert.equal(value(facts() + 'error: something else\n'), value(facts()));
  });

  test('no error line, or an empty one, exits 2', () => {
    for (const text of ['version: 1.8.0\npack: dev\n', 'error:   \n', '']) {
      subtest(JSON.stringify(text), () => {
        const result = print(text);
        assert.equal(result.code, 2);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /report: .*error/);
      });
    }
  });

  test('a missing file or an unknown option exits 2', () => {
    assert.equal(run(['fingerprint', join(dir, 'none.txt')]).code, 2);
    assert.equal(print(facts(), '--json').code, 2);
  });
});

describe('report.mts link (REQ-9, REQ-11)', () => {
  let dir: string;
  const files = (title: string, body: string): string[] => {
    writeFileSync(join(dir, 'title.txt'), title, 'utf8');
    writeFileSync(join(dir, 'body.md'), body, 'utf8');
    return [join(dir, 'body.md'), '--title-file', join(dir, 'title.txt')];
  };
  const section = (label: string, text: string): string => `### ${label}\n\n${text}\n`;
  const query = (url: string): URLSearchParams => new URL(url).searchParams;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nexus-report-link-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('a bug draft becomes a new-issue link of the bug form, one query value for each section id', () => {
    const body = [
      section('What happened', 'The board crashed.\nSecond line & "quotes" #1.'),
      section('What you expected', 'A board.'),
      section('Nexus version', '1.8.0'),
      section('Pack', 'task'),
      section('Stage', 'board'),
      section('Failing command and exit code', '`node task-state.mts board` exit 1'),
      section('Error output', '```\nTypeError: x\n```'),
      section('Environment', '- OS: macOS\n- Node: v22.18.0'),
      section('Additional context', '<!-- nexus-report:fp:0123456789abcdef -->'),
    ].join('\n');
    const result = run(['link', ...files('[Bug]: task board: TypeError', body), '--kind', 'bug']);
    assert.equal(result.code, 0, result.stderr);
    const url = result.stdout.trim();
    assert.ok(url.startsWith('https://github.com/vogle/nexus/issues/new?'), url);
    const q = query(url);
    assert.equal(q.get('template'), 'bug_report.yml');
    assert.equal(q.get('title'), '[Bug]: task board: TypeError');
    assert.equal(q.get('happened'), 'The board crashed.\nSecond line & "quotes" #1.');
    assert.equal(q.get('expected'), 'A board.');
    assert.equal(q.get('version'), '1.8.0');
    assert.equal(q.get('pack'), 'task');
    assert.equal(q.get('stage'), 'board');
    assert.equal(q.get('command'), '`node task-state.mts board` exit 1');
    assert.equal(q.get('error'), '```\nTypeError: x\n```');
    assert.equal(q.get('environment'), '- OS: macOS\n- Node: v22.18.0');
    assert.equal(q.get('context'), '<!-- nexus-report:fp:0123456789abcdef -->');
    assert.equal(result.stderr, '');
  });

  test('a feature request becomes a link of the feature form', () => {
    const body = [section('Problem', 'I cannot filter.'), section('Wished behavior', 'A filter.'), section('Pack', 'task')].join('\n');
    const result = run(['link', ...files('[Feature]: filter', body), '--kind', 'feature']);
    const q = query(result.stdout.trim());
    assert.equal(q.get('template'), 'feature_request.yml');
    assert.equal(q.get('problem'), 'I cannot filter.');
    assert.equal(q.get('wished'), 'A filter.');
    assert.equal(q.get('pack'), 'task');
  });

  test('an empty section and _No response_ are left out of the link', () => {
    const body = [section('Problem', 'P'), section('Wished behavior', '_No response_'), '### Pack\n\n'].join('\n');
    const q = query(run(['link', ...files('[Feature]: x', body), '--kind', 'feature']).stdout.trim());
    assert.equal(q.get('problem'), 'P');
    assert.equal(q.has('wished'), false);
    assert.equal(q.has('pack'), false);
  });

  test('a link of more than 8000 characters exits 1 with the short link on stdout and the reason on stderr', () => {
    const body = [section('What happened', 'x'.repeat(9000)), section('What you expected', 'y')].join('\n');
    const result = run(['link', ...files('[Bug]: long', body), '--kind', 'bug']);
    assert.equal(result.code, 1);
    const short = result.stdout.trim();
    assert.ok(short.length < 200, short);
    assert.deepEqual([...query(short).keys()].sort(), ['template', 'title']);
    assert.match(result.stderr, /report: link too long \(\d+ characters, limit 8000\)/);
  });

  test('a link just under the limit is returned whole', () => {
    const plain = run(['link', ...files('[Bug]: t', section('What happened', 'x')), '--kind', 'bug']).stdout.trim();
    const room = 8000 - plain.length;
    const result = run(['link', ...files('[Bug]: t', section('What happened', 'x'.repeat(room))), '--kind', 'bug']);
    assert.equal(result.code, 0, result.stderr);
    assert.ok(result.stdout.trim().length <= 8000);
  });

  test('a section the form does not have, no --kind or a bad call exits 2', () => {
    assert.equal(run(['link', ...files('t', section('Mystery', 'x')), '--kind', 'bug']).code, 2);
    assert.equal(run(['link', ...files('t', section('Problem', 'x'))]).code, 2);
    assert.equal(run(['link', ...files('t', section('Problem', 'x')), '--kind', 'idea']).code, 2);
    assert.equal(run(['link', join(dir, 'none.md'), '--title-file', join(dir, 'title.txt'), '--kind', 'bug']).code, 2);
    assert.equal(run(['link', join(dir, 'body.md'), '--kind', 'bug']).code, 2);
  });

  test('text before the first section is not carried (the form has no place for it)', () => {
    const result = run(['link', ...files('t', 'Intro text\n\n' + section('Problem', 'P')), '--kind', 'feature']);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /before the first/);
  });

  test('the table of the forms names every section once, in the order of the drafts', () => {
    for (const kind of ['bug', 'feature'] as const) {
      const labels = FORMS[kind].fields.map(([label]) => label);
      const ids = FORMS[kind].fields.map(([, id]) => id);
      assert.equal(new Set(labels).size, labels.length);
      assert.equal(new Set(ids).size, ids.length);
    }
  });
});

describe('the script as a program', () => {
  let dir: string;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'nexus-report-cli-'));
  });
  after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('redact prints the redacted text on stdout and the counts on stderr, exit 0', () => {
    const file = join(dir, 'd.md');
    writeFileSync(file, `in ${PROJECT}/a mail x@y.example\n`, 'utf8');
    const result = spawnSync(process.execPath, [SCRIPT, 'redact', file, '--project', PROJECT, '--home', HOME], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'in <project>/a mail <redacted>\n');
    assert.match(result.stderr, /^report: redacted /);
  });

  test('a usage error exits 2 with the usage on stderr', () => {
    const result = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /usage: report\.mts/);
  });
});

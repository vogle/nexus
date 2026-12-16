// Tests for the core skill's prose check script: skills/nexus/scripts/prose-check.mts (SPEC-20261214-writing-rules,
// AC-2 to AC-4). The real rules of each language are in prose-rules.test.mts and the wording that wires them into
// the product in prose-wiring.test.mts.
//
// The checking functions run in-process, with sandbox patterns where a test must not depend on the rules the real
// file holds. Only what is specific to the command line (argv, exit codes, stdin, files) spawns a copy of the script
// in a temporary folder, because the script reads patterns.json relative to its own folder.
// Run: node --test tests/prose-check.test.mts

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  check,
  fails,
  loadPatterns,
  parsePatterns,
  render,
  type Finding,
  type Lang,
  UsageError,
} from '../skills/nexus/scripts/prose-check.mts';
import { PATTERNS, PROSE_SCRIPT as SCRIPT, read, runNode, tempFolder, writeText } from './helpers/core.mts';

const ALLOWED_IMPORTS = new Set(['node:fs', 'node:path', 'node:url', 'node:process']);

type Entry = Record<string, unknown>;
type Sandbox = Record<string, unknown>;

function pattern(id: string, cls: string, regex: string, example: string, extra: Entry = {}): Entry {
  return { id, class: cls, regex, example, ...extra };
}

const EN_HARD = pattern('en-delve', 'hard', '\\bdelve\\b', 'Delve', { flags: 'i' });
const EN_COUNT = pattern('en-however', 'count', '\\bhowever\\b', 'However', { flags: 'i', threshold: 2 });
const SANDBOX: Sandbox = {
  ko: [
    pattern('ko-hard', 'hard', '아니라는 점', '아니라는 점'),
    pattern('ko-through', 'count', '를 통해', '이를 통해', { threshold: 2 }),
  ],
  ja: [pattern('ja-hard', 'hard', 'と言えるでしょう', 'と言えるでしょう')],
  en: [
    EN_HARD,
    pattern('en-exact', 'hard', '\\bTapestry\\b', 'Tapestry'),
    EN_COUNT,
    pattern('en-various', 'judgment', '\\bvarious\\b', 'various'),
  ],
};

function onlyEn(...patterns: unknown[]): Sandbox {
  return { ko: [], ja: [], en: patterns };
}

function without(entry: Entry, key: string): Entry {
  const { [key]: _dropped, ...rest } = entry;
  return rest;
}

interface Result {
  code: number;
  stdout: string;
  lines: string[];
  findings: Finding[];
}

// What the command would print and exit with for these texts, checked in-process against sandbox patterns.
function run(
  text: string | Array<[string, string]>,
  { lang = 'en', data = SANDBOX, json = false }: { lang?: Lang; data?: Sandbox; json?: boolean } = {},
): Result {
  const inputs = typeof text === 'string' ? [{ path: '-', text }] : text.map(([path, body]) => ({ path, text: body }));
  const { findings, failed } = check(inputs, parsePatterns(data, lang), lang);
  const stdout = render(lang, json, findings, failed);
  return { code: failed ? 1 : 0, stdout, lines: stdout.split('\n').filter((line) => line !== ''), findings };
}

// ---------------------------------------------------------------------------------------------------------------
// The command line: a copy of the script in a temporary folder, with its own sandbox patterns.

interface Sandboxed {
  root: string;
  work: string;
  script: string;
  patternsFile: string;
  usePatterns: (data: unknown) => void;
  useRaw: (text: string) => void;
  doc: (name: string, text: string) => string;
  cli: (args: string[], input?: string) => ReturnType<typeof runNode>;
  snapshot: () => Record<string, string>;
  cleanup: () => void;
}

function sandboxed(data: unknown = SANDBOX): Sandboxed {
  const folder = tempFolder('prose-check-');
  const root = folder.path;
  const work = join(root, 'work');
  mkdirSync(work);
  mkdirSync(join(root, 'scripts'));
  const script = join(root, 'scripts', 'prose-check.mts');
  copyFileSync(SCRIPT, script);
  const patternsFile = join(root, 'references', 'writing', 'patterns.json');
  const useRaw = (text: string): void => writeText(patternsFile, text);
  useRaw(JSON.stringify(data));
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
    );
  return {
    root,
    work,
    script,
    patternsFile,
    usePatterns: (next) => useRaw(JSON.stringify(next)),
    useRaw,
    doc: (name, text) => {
      writeText(join(work, name), text);
      return name;
    },
    cli: (args, input = '') => runNode(script, args, { input, cwd: work }),
    snapshot: () =>
      Object.fromEntries(
        walk(root)
          .sort()
          .map((file) => [file.slice(root.length), `${statSync(file).size}:${statSync(file).mtimeMs}`]),
      ),
    cleanup: folder.cleanup,
  };
}

function assertRefused(result: ReturnType<typeof runNode>): void {
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.stdout, '');
  assert.notEqual(result.stderr.trim(), '');
}

describe('command line errors (AC-4: a bad call exits 2 and writes nothing)', () => {
  const refusals: Array<[string, string[], string]> = [
    ['a missing --lang', [], 'delve'],
    ['--lang without a value', ['--lang'], 'delve'],
    ['an unknown language', ['--lang', 'fr'], 'delve'],
    ['an unknown flag', ['--lang', 'en', '--bogus'], 'delve'],
  ];
  for (const [name, args, input] of refusals) {
    test(`${name} exits 2`, () => {
      const box = sandboxed();
      try {
        assertRefused(box.cli(args, input));
      } finally {
        box.cleanup();
      }
    });
  }

  test('a missing file exits 2 even after a file with a finding', () => {
    const box = sandboxed();
    try {
      const first = box.doc('first.md', 'We delve into it.\n');
      assertRefused(box.cli(['--lang', 'en', first, 'absent.md']));
    } finally {
      box.cleanup();
    }
  });

  test('a folder instead of a file exits 2', () => {
    const box = sandboxed();
    try {
      mkdirSync(join(box.work, 'folder'));
      assertRefused(box.cli(['--lang', 'en', 'folder']));
    } finally {
      box.cleanup();
    }
  });

  test('a refused call writes nothing', () => {
    const box = sandboxed();
    try {
      const before = box.snapshot();
      box.cli(['--lang', 'fr', 'absent.md']);
      box.cli(['--lang', 'en', '--bogus']);
      assert.deepEqual(box.snapshot(), before);
    } finally {
      box.cleanup();
    }
  });

  test('the script imports only node:fs, path, url and process', () => {
    const source = read(SCRIPT);
    const imported = new Set<string>();
    for (const re of [/from\s+['"]([^'"]+)['"]/g, /import\(\s*['"]([^'"]+)['"]/g, /require\(\s*['"]([^'"]+)['"]/g]) {
      for (const match of source.matchAll(re)) imported.add(match[1] as string);
    }
    assert.ok(imported.size > 0, 'the script imports nothing, so it reads nothing');
    for (const name of imported) assert.ok(ALLOWED_IMPORTS.has(name), `unexpected import ${name}`);
    for (const word of ['fetch(', 'writeFile', 'appendFile', 'createWriteStream', 'mkdirSync', 'unlinkSync']) {
      assert.ok(!source.includes(word), `the script must not use ${word}`);
    }
  });
});

describe('patterns file (REQ-3: a malformed file exits 2; a good one is accepted)', () => {
  test('malformed files are refused', () => {
    const good = EN_HARD;
    const cases: Record<string, unknown> = {
      'bad regex': onlyEn({ ...good, regex: '(unclosed' }),
      'unknown class': onlyEn({ ...good, class: 'soft' }),
      'threshold on a non-count pattern': onlyEn({ ...good, threshold: 2 }),
      'count without a threshold': onlyEn(pattern('en-c', 'count', 'x', 'x')),
      'threshold of zero': onlyEn({ ...EN_COUNT, threshold: 0 }),
      'threshold not an integer': onlyEn({ ...EN_COUNT, threshold: 1.5 }),
      'threshold a string': onlyEn({ ...EN_COUNT, threshold: '2' }),
      'missing id': onlyEn(without(good, 'id')),
      'missing class': onlyEn(without(good, 'class')),
      'missing regex': onlyEn(without(good, 'regex')),
      'missing example': onlyEn(without(good, 'example')),
      'example the regex does not match': onlyEn({ ...good, example: 'nothing here' }),
      'flags not a string': onlyEn({ ...good, flags: 1 }),
      'unknown flag letter': onlyEn({ ...good, flags: 'z' }),
      'duplicate id in one language': onlyEn(good, good),
      'duplicate id across languages': { ...onlyEn(good), ko: [{ ...good }] },
      'a language list missing': { ko: [], ja: [] },
      'a language that is not a list': { ko: [], ja: [], en: {} },
      'an unknown language key': { ...onlyEn(good), fr: [] },
      'a pattern that is not an object': onlyEn('delve'),
      'top level not an object': [],
    };
    for (const [name, data] of Object.entries(cases)) {
      assert.throws(() => parsePatterns(data, 'en'), UsageError, name);
    }
  });

  test('a malformed file refuses every language', () => {
    const data = { ...SANDBOX, ja: [{ id: 'ja-x', class: 'hard' }] };
    for (const lang of ['ko', 'ja', 'en'] as const) {
      assert.throws(() => parsePatterns(data, lang), UsageError, lang);
    }
  });

  test('invalid JSON and a missing patterns file exit 2 on the command line', () => {
    const box = sandboxed();
    try {
      box.useRaw('{not json');
      assertRefused(box.cli(['--lang', 'en'], 'delve'));
      assert.throws(() => loadPatterns('en', box.patternsFile), UsageError);
      box.useRaw(JSON.stringify(SANDBOX));
      assert.equal(box.cli(['--lang', 'en'], 'plain text').status, 0);
      rmSync(box.patternsFile);
      assertRefused(box.cli(['--lang', 'en'], 'delve'));
      assert.throws(() => loadPatterns('en', box.patternsFile), UsageError);
    } finally {
      box.cleanup();
    }
  });

  test('a malformed file exits 2 on the command line and prints nothing on stdout', () => {
    const box = sandboxed({ ...SANDBOX, ja: [{ id: 'ja-x', class: 'hard' }] });
    try {
      for (const lang of ['ko', 'ja', 'en']) assertRefused(box.cli(['--lang', lang], 'delve'));
    } finally {
      box.cleanup();
    }
  });

  test('optional flags and a count threshold are accepted', () => {
    assert.equal(run('plain text').code, 0);
  });

  test('the real patterns file is accepted for every language', () => {
    assert.deepEqual(Object.keys(JSON.parse(read(PATTERNS))).sort(), ['en', 'ja', 'ko']);
    for (const lang of ['ko', 'ja', 'en'] as const) {
      assert.ok(loadPatterns(lang).length > 0, lang);
      const result = runNode(SCRIPT, ['--lang', lang], { input: 'plain text' });
      assert.deepEqual([result.status, result.stdout], [0, ''], result.stderr);
    }
  });
});

describe('matches (AC-2: each match is reported and a hard match exits 1)', () => {
  test('a hard match is reported as path:line id class text and exits 1', () => {
    const result = run([['doc.md', 'A plain line.\nAnother plain line.\nWe delve into it.\n']]);
    assert.deepEqual([result.code, result.stdout], [1, 'doc.md:3 en-delve hard delve\n']);
  });

  test('the path is printed as given', () => {
    const absolute = '/tmp/some/where/doc.md';
    assert.equal(run([[absolute, 'delve\n']]).stdout, `${absolute}:1 en-delve hard delve\n`);
    assert.equal(run([['./doc.md', 'delve\n']]).stdout, './doc.md:1 en-delve hard delve\n');
  });

  test('stdin is labelled with a dash', () => {
    const box = sandboxed();
    try {
      const result = box.cli(['--lang', 'en'], 'Delve in.\n');
      assert.deepEqual([result.status, result.stdout], [1, '-:1 en-delve hard Delve\n'], result.stderr);
    } finally {
      box.cleanup();
    }
  });

  test('a large stdin is read whole', () => {
    // A text bigger than the pipe buffer (64 KB) is read to its end, not stopped by an EAGAIN crash. Exit 1 here
    // must mean "found delve", and a crash also exits 1, so the finding itself is checked.
    const box = sandboxed();
    try {
      const text = `${'Plain words about the cache and the queue.\n'.repeat(20000)}Then we delve.\n`;
      assert.ok(text.length > 800000);
      const result = box.cli(['--lang', 'en'], text);
      assert.deepEqual(
        [result.status, result.stdout.split('\n').filter(Boolean), result.stderr],
        [1, ['-:20001 en-delve hard delve'], ''],
      );
    } finally {
      box.cleanup();
    }
  });

  test('a dash argument reads stdin', () => {
    const box = sandboxed();
    try {
      const result = box.cli(['--lang', 'en', '-'], 'Delve in.\n');
      assert.deepEqual([result.status, result.stdout], [1, '-:1 en-delve hard Delve\n']);
    } finally {
      box.cleanup();
    }
  });

  test('files are read from the paths given and printed as given', () => {
    const box = sandboxed();
    try {
      const name = box.doc('doc.md', 'A plain line.\nWe delve into it.\n');
      const absolute = join(box.work, name);
      const result = box.cli(['--lang', 'en', name, absolute]);
      assert.deepEqual([result.status, result.stdout], [1, `doc.md:2 en-delve hard delve\n${absolute}:2 en-delve hard delve\n`]);
    } finally {
      box.cleanup();
    }
  });

  test('natural text exits 0 and prints nothing', () => {
    const result = run([['natural.md', 'The build failed on the second test.\nI fixed the import and reran it.\n']]);
    assert.deepEqual([result.code, result.stdout], [0, '']);
  });

  test('empty input exits 0', () => {
    assert.equal(run('').code, 0);
  });

  test('a judgment match is reported but exits 0', () => {
    const result = run('So various things.\n');
    assert.deepEqual([result.code, result.stdout], [0, '-:1 en-various judgment various\n']);
  });

  test('every match is listed in reading order', () => {
    const result = run('Delve, various, delve.\nTapestry and various.\n');
    assert.deepEqual(result.lines, [
      '-:1 en-delve hard Delve',
      '-:1 en-various judgment various',
      '-:1 en-delve hard delve',
      '-:2 en-exact hard Tapestry',
      '-:2 en-various judgment various',
    ]);
    assert.equal(result.code, 1);
  });

  test('a pattern without the i flag is case sensitive', () => {
    assert.equal(run('a tapestry of tests\n').code, 0);
    assert.equal(run('a Tapestry of tests\n').code, 1);
  });

  test('only the chosen language patterns run', () => {
    const text = '그건 문제가 아니라는 점이 중요하다. delve. と言えるでしょう\n';
    assert.equal(run(text, { lang: 'ko' }).stdout, '-:1 ko-hard hard 아니라는 점\n');
    assert.equal(run(text, { lang: 'ja' }).stdout, '-:1 ja-hard hard と言えるでしょう\n');
    assert.equal(run(text, { lang: 'en' }).stdout, '-:1 en-delve hard delve\n');
  });

  test('several files are reported in argument order and one finding fails the run', () => {
    const result = run([
      ['clean.md', 'Nothing here.\n'],
      ['dirty.md', 'ok\nTapestry\n'],
      ['clean.md', 'Nothing here.\n'],
    ]);
    assert.deepEqual([result.code, result.stdout], [1, 'dirty.md:2 en-exact hard Tapestry\n']);
  });

  test('the regex is compiled with the u flag', () => {
    const data = onlyEn(pattern('en-prop', 'hard', '\\p{Script=Hangul}{3}', '한국어'));
    const result = run('abc 한국어 abc\n', { data });
    assert.deepEqual([result.code, result.stdout], [1, '-:1 en-prop hard 한국어\n']);
  });

  test('a regex that matches nothing in the text is not reported', () => {
    assert.equal(run('abc\n', { data: onlyEn(pattern('en-empty', 'hard', 'x*', 'x')) }).code, 0);
  });

  test('a successful run writes nothing', () => {
    const box = sandboxed();
    try {
      const name = box.doc('doc.md', 'We delve into it.\n');
      const before = box.snapshot();
      assert.equal(box.cli(['--lang', 'en', name]).status, 1);
      assert.equal(box.cli(['--lang', 'en', '--json', name]).status, 1);
      assert.deepEqual(box.snapshot(), before);
    } finally {
      box.cleanup();
    }
  });
});

describe('count patterns (AC-2: a count pattern fails a file only past its threshold)', () => {
  const however = (n: number): string => Array.from({ length: n }, (_, i) => `However, point ${i}.\n`).join('');

  test('threshold matches pass and one more fails', () => {
    const threshold = EN_COUNT.threshold as number;
    for (const [n, code] of [[0, 0], [1, 0], [threshold, 0], [threshold + 1, 1], [threshold + 3, 1]] as const) {
      assert.equal(run(however(n)).code, code, `${n} matches`);
    }
  });

  test('matches under the threshold are still reported with class count', () => {
    const result = run(however(2));
    assert.deepEqual([result.code, result.lines], [0, ['-:1 en-however count However', '-:2 en-however count However']]);
  });

  test('every match is reported once the threshold is passed', () => {
    const result = run(however(3));
    assert.deepEqual([result.code, result.lines.length], [1, 3]);
  });

  test('a threshold of one', () => {
    const data = onlyEn({ ...EN_COUNT, threshold: 1 });
    assert.equal(run(however(1), { data }).code, 0);
    assert.equal(run(however(2), { data }).code, 1);
  });

  test('the count is per file, not per run', () => {
    const result = run([['one.md', however(2)], ['two.md', however(2)]]);
    assert.deepEqual([result.code, result.lines.length], [0, 4]);
  });

  test('one file past the threshold fails the run', () => {
    const small: [string, string] = ['small.md', however(1)];
    const big: [string, string] = ['big.md', however(3)];
    assert.equal(run([small, big]).code, 1);
    assert.equal(run([big, small]).code, 1);
  });

  test('the count is per pattern', () => {
    const other = pattern('en-moreover', 'count', '\\bmoreover\\b', 'moreover', { threshold: 2 });
    assert.equal(run('However. moreover. However. moreover.\n', { data: onlyEn(EN_COUNT, other) }).code, 0);
  });

  test('count and hard patterns in one file', () => {
    const under = run(`${however(2)}delve\n`);
    assert.equal(under.code, 1);
    assert.equal(under.lines.length, 3);
  });

  test('a Korean count pattern', () => {
    assert.equal(run('이를 통해 보고, 그를 통해 한다.\n', { lang: 'ko' }).code, 0);
    assert.equal(run('이를 통해 보고, 그를 통해 하고, 저를 통해 한다.\n', { lang: 'ko' }).code, 1);
  });
});

describe('--json (prints one object and keeps the exit code)', () => {
  const runJson = (text: string | Array<[string, string]>): { code: number; data: Record<string, unknown> } => {
    const result = run(text, { json: true });
    return { code: result.code, data: JSON.parse(result.stdout) as Record<string, unknown> };
  };

  test('findings carry path, line, id, class and text', () => {
    const { code, data } = runJson([['doc.md', 'fine\nWe delve in, and various.\n']]);
    assert.equal(code, 1);
    assert.deepEqual(data, {
      lang: 'en',
      findings: [
        { path: 'doc.md', line: 2, id: 'en-delve', class: 'hard', text: 'delve' },
        { path: 'doc.md', line: 2, id: 'en-various', class: 'judgment', text: 'various' },
      ],
      failed: true,
    });
  });

  test('clean text gives no findings and failed false', () => {
    assert.deepEqual(runJson('Nothing to see.\n'), { code: 0, data: { lang: 'en', findings: [], failed: false } });
  });

  test('judgment only is not failed', () => {
    const { code, data } = runJson('so various\n');
    const findings = data.findings as Finding[];
    assert.deepEqual([code, data.failed, findings.map((f) => f.class)], [0, false, ['judgment']]);
  });

  test('count findings follow the threshold', () => {
    const under = 'However.\nHowever.\n';
    let result = runJson(under);
    assert.deepEqual([result.code, result.data.failed, (result.data.findings as Finding[]).length], [0, false, 2]);
    result = runJson(`${under}However.\n`);
    assert.deepEqual([result.code, result.data.failed, (result.data.findings as Finding[]).length], [1, true, 3]);
  });

  test('stdin is labelled with a dash and the lang is echoed', () => {
    const box = sandboxed();
    try {
      const result = box.cli(['--json', '--lang', 'ko'], '그건 아니라는 점이다.\n');
      const data = JSON.parse(result.stdout) as { lang: string; findings: Finding[] };
      assert.deepEqual([result.status, data.lang, data.findings[0]?.path], [1, 'ko', '-']);
    } finally {
      box.cleanup();
    }
  });

  test('several files share one object', () => {
    const { code, data } = runJson([['a.md', 'Tapestry\n'], ['b.md', 'ok\nTapestry\n']]);
    assert.equal(code, 1);
    assert.deepEqual((data.findings as Finding[]).map((f) => [f.path, f.line]), [['a.md', 1], ['b.md', 2]]);
  });

  test('line is an integer and failed a boolean', () => {
    const { data } = runJson('delve\n');
    assert.ok(Number.isInteger((data.findings as Finding[])[0]?.line));
    assert.equal(typeof data.failed, 'boolean');
  });

  test('the output is only the JSON object', () => {
    const box = sandboxed();
    try {
      const result = box.cli(['--lang', 'en', '--json'], 'delve\n');
      assert.ok(result.stdout.endsWith('}\n'), result.stdout);
      assert.equal(typeof JSON.parse(result.stdout), 'object');
      assert.equal(result.stderr, '');
    } finally {
      box.cleanup();
    }
  });

  test('a bad call still exits 2 with nothing on stdout', () => {
    const box = sandboxed();
    try {
      assertRefused(box.cli(['--lang', 'fr', '--json'], 'delve'));
      assertRefused(box.cli(['--lang', 'en', '--json', 'absent.md']));
    } finally {
      box.cleanup();
    }
  });

  test('json and text modes exit alike', () => {
    for (const text of ['delve\n', 'plain\n', 'so various\n', 'However.\nHowever.\nHowever.\n']) {
      assert.equal(run(text, { json: true }).code, run(text).code, text);
    }
  });
});

describe('skipped text (AC-3: code, URLs, paths and quotations are not checked)', () => {
  const assertSkipped = (text: string, lang: Lang = 'en'): void => {
    const result = run(text, { lang });
    assert.deepEqual([result.code, result.stdout], [0, ''], JSON.stringify(text));
  };
  const assertFound = (text: string, line = 1): void => {
    const result = run(text);
    assert.deepEqual([result.code, result.lines], [1, [`-:${line} en-delve hard delve`]], JSON.stringify(text));
  };

  test('the bare word is found', () => {
    assertFound('We delve in.\n');
  });

  test('fenced code blocks', () => {
    for (const fence of ['```', '~~~', '````', '```js', '  ```', '~~~~ text', '    ```', '\t```', '        ~~~', ' \t ```js']) {
      const closing = /^\s*([`~]+)/.exec(fence)?.[1];
      assertSkipped(`before\n${fence}\nwe delve here\n${closing}\nafter\n`);
    }
  });

  test('a fence inside a list item is skipped at any indent', () => {
    assertSkipped('- step one:\n\n      ```\n      we delve here\n      ```\n\n- step two\n');
    assertSkipped('1. run:\n   ```sh\n   delve\n   ```\n');
    assertSkipped('- a\n\t```\n\tdelve\n\t```\n');
  });

  test('text after an indented fence is checked on the right line', () => {
    assertFound('- a\n    ```\n    delve\n    ```\n- then we delve\n', 5);
  });

  test('text after a closed fence is checked on the right line', () => {
    assertFound('one\n```\ndelve\ndelve\n```\nthen we delve\n', 6);
  });

  test('a shorter fence inside a longer one does not close it', () => {
    assertSkipped('````\n```\ndelve\n```\n````\n');
  });

  test('a different fence character does not close it', () => {
    assertSkipped('```\n~~~\ndelve\n~~~\n```\n');
  });

  test('an unclosed fence hides the rest', () => {
    assertSkipped('```\ndelve\nmore delve\n');
  });

  test('inline code', () => {
    assertSkipped('the word `delve` in backticks\n');
    assertSkipped('the word ``delve`` in double backticks\n');
    assertSkipped('a `tick` and `delve` on one line\n');
  });

  test('text beside inline code is checked', () => {
    assertFound('use `code` and then delve\n');
  });

  test('URLs', () => {
    assertSkipped('see https://example.com/delve/page?q=delve for it\n');
    assertSkipped('see http://example.com/delve and more\n');
    assertSkipped('(https://example.com/delve)\n');
  });

  test('text after a URL is checked', () => {
    assertFound('see https://example.com/a. We delve.\n');
  });

  test('file paths', () => {
    for (const path of ['docs/delve/notes.md', 'delve.md', './delve', '../delve/x', '~/delve/x', '/usr/delve/x', 'src/delve.mjs', 'delve/']) {
      assertSkipped(`open ${path} now\n`);
    }
  });

  test('a bare word next to a path is checked', () => {
    assertFound('open docs/a.md and delve\n');
  });

  test('a sentence ending in the word is checked', () => {
    assertFound('Then we delve.\nNext line.\n');
  });

  test('quotation marks', () => {
    for (const quoted of ['"delve"', '“delve”', '‘delve’', '「delve」', '『delve』']) {
      assertSkipped(`the ${quoted} word\n`);
    }
  });

  test('an ASCII single quote does not skip in English', () => {
    // English keeps ASCII single quotes checked, because of apostrophes (don't, the team's).
    assertFound("the 'delve' word\n");
    assertFound("the team's notes say we delve and don't stop\n");
  });

  test('an ASCII single quoted span is skipped in Korean and Japanese', () => {
    assertSkipped("그 문장은 '아니라는 점'이라고 적혀 있다.\n", 'ko');
    assertSkipped("この文は 'と言えるでしょう' と書いてあります。\n", 'ja');
    assert.equal(run('그 문장은 아니라는 점이라고 적혀 있다.\n', { lang: 'ko' }).code, 1);
    assert.equal(run('これと言えるでしょう。\n', { lang: 'ja' }).code, 1);
  });

  test('an ASCII single quote that never closes hides nothing in Korean', () => {
    const result = run("길이가 ' 아니라는 점이 중요하다.\n그리고 아니라는 점도 있다.\n", { lang: 'ko' });
    assert.deepEqual(result.lines[0]?.split(' ').slice(0, 3), ['-:1', 'ko-hard', 'hard']);
    assert.equal(result.lines.length, 2);
  });

  test('a sentence that quotes a pattern', () => {
    assertSkipped('The phrase "we delve into it" is a pattern.\n');
  });

  test('a quotation does not cross a line end', () => {
    // A quoted span is one line, so a stray mark cannot hide the rest of a paragraph.
    const result = run('He said "we\ndelve into\nit" and left.\nThen delve.\n');
    assert.deepEqual([result.code, result.lines], [1, ['-:2 en-delve hard delve', '-:4 en-delve hard delve']]);
  });

  test('a stray quote does not hide the next lines', () => {
    assertFound('An unmatched " mark.\nThen we delve here.\nMore text.\n', 2);
    assertFound('An unmatched " mark.\n\nThen we delve here.\n', 3);
    for (const quote of ['“', '‘', '「', '『']) {
      assertFound(`An unmatched ${quote} mark.\nThen we delve here.\n`, 2);
    }
  });

  test('a quote on one line still hides its content with a later stray mark', () => {
    assertFound('He said "no delve" and then "yes.\nThen we delve.\n', 2);
  });

  // The characters every String.prototype.indexOf call passes over while `scan` checks a text, so the next test
  // counts work, not seconds.
  function scanWork(text: string): number {
    const indexOf = String.prototype.indexOf;
    let work = 0;
    String.prototype.indexOf = function (this: string, search: string, from = 0): number {
      const found = indexOf.call(this, search, from);
      work += (found === -1 ? this.length : found) - Math.min(Math.max(from, 0), this.length);
      return found;
    };
    let findings: Finding[];
    try {
      findings = run(text).findings;
    } finally {
      String.prototype.indexOf = indexOf;
    }
    const last = findings.at(-1);
    assert.deepEqual([last?.id, last?.class], ['en-delve', 'hard']);
    return work;
  }

  test('a long run of unclosed quotes is scanned in linear time', () => {
    // Tens of thousands of unclosed marks in one paragraph. A scan that looks for a closing mark from every
    // opening mark passes over about n^2 / 2 characters (75 million for 30 KB, four times that for 60 KB); a
    // linear one passes over a few times the text, in proportion to its length.
    const shapes: Record<string, (n: number) => string> = {
      'one line': (n) => '‘abcd '.repeat(n),
      wrapped: (n) => `${'‘abcd '.repeat(12)}\n`.repeat(Math.floor(n / 12)),
      ascii: (n) => '"abcd '.repeat(n),
    };
    const marks = 25000;
    for (const [name, make] of Object.entries(shapes)) {
      const small = `${make(marks)}\nThen we delve.\n`;
      const large = `${make(2 * marks)}\nThen we delve.\n`;
      const workSmall = scanWork(small);
      const workLarge = scanWork(large);
      assert.ok(Buffer.byteLength(large) > 150000);
      assert.ok(workLarge <= 20 * large.length, `${name}: ${workLarge} for ${large.length} chars`);
      assert.ok(workLarge < 2.5 * workSmall, `${name}: doubling took ${workSmall} -> ${workLarge}`);
    }
  });

  test('text beside a quotation is checked', () => {
    assertFound('He said "no" and we delve.\n');
  });

  test('lines stay right after every kind of skip', () => {
    assertFound('```\ncode\n```\n`x`\nhttps://a.b/c\n「a\nb」\nfile/a.md\ndelve\n', 9);
  });

  test('skipped text does not count toward a threshold', () => {
    const skipped = 'However one. `however` "however" however two.\n```\nhowever\n```\n';
    let result = run(`${skipped}however three.\n`);
    assert.deepEqual([result.code, result.lines.length], [1, 3]);
    result = run(skipped);
    assert.deepEqual([result.code, result.lines.length], [0, 2]);
  });

  test('a match cannot span a skipped part', () => {
    const data = onlyEn(pattern('en-phrase', 'hard', 'delve into', 'delve into'));
    assert.equal(run('delve `into`\n', { data }).code, 0);
    assert.equal(run('delve into\n', { data }).code, 1);
  });

  test('Korean known false positives exit 0', () => {
    assert.equal(run('「그건 문제가 아니라는 점이 중요하다」\n', { lang: 'ko' }).code, 0);
    assert.equal(run('이를 통해 알았고 그를 통해 풀었다. 그럴 것이다.\n', { lang: 'ko' }).code, 0);
    assert.equal(run('그건 문제가 아니라는 점이 중요하다\n', { lang: 'ko' }).code, 1);
  });

  test('fails() counts a count pattern past its threshold only', () => {
    const patterns = parsePatterns(SANDBOX, 'en');
    const one = (id: string, cls: Finding['class']): Finding => ({ path: '-', line: 1, id, class: cls, text: id });
    assert.equal(fails([one('en-however', 'count'), one('en-however', 'count')], patterns), false);
    assert.equal(fails([one('en-however', 'count'), one('en-however', 'count'), one('en-however', 'count')], patterns), true);
    assert.equal(fails([one('en-various', 'judgment')], patterns), false);
  });
});

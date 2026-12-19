// Tests for the SPEC check of the dev pack: skills/nexus-dev/scripts/spec-check.mts.
// SPEC-20261219-spec-check, AC-1 (REQ-1 to REQ-3), AC-2 (REQ-4) and AC-3 (REQ-5, REQ-6).
//
// Each test copies the sample SPEC from tests/fixtures/spec-check into a folder of its own, edits it there and checks
// it in-process (`run`), so no test depends on another and nothing is written in the repository. A few tests start
// the script as a process: those are about the command line.
// Run: node --test tests/spec-check.test.mts

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';

import { digestOf, run } from '../skills/nexus-dev/scripts/spec-check.mts';
import {
  assertRefused, Docs, FIXTURES, headerOf, importWithBadEntry, importedModules, REPO, Sandbox, spawnScript, subtest,
} from './helpers/checks.mts';

const SCRIPT = join(REPO, 'skills', 'nexus-dev', 'scripts', 'spec-check.mts');
const SAMPLE = join(FIXTURES, 'spec-check', 'sample.md');
const ALLOWED_IMPORTS = new Set(['node:crypto', 'node:fs', 'node:path', 'node:process', 'node:url']);
const FILE = 'SPEC.md';
const sampleOf = (): string => readFileSync(SAMPLE, 'utf8');

type Finding = { file: string; line: number; rule: string; severity: 'error' | 'warning'; message: string };
type Report = { files: number; errors: number; warnings: number; findings: Finding[] };

let sandbox: Sandbox;
let docs: Docs;

beforeEach(() => {
  sandbox = new Sandbox('spec-check-');
  docs = new Docs(sandbox.path('specs'));
  docs.write(FILE, readFileSync(SAMPLE, 'utf8'));
});

afterEach(() => {
  sandbox.cleanup();
});

/** Checks one file or folder of the sandbox in-process; the JSON form gives the findings. */
function check(target: string, ...flags: string[]): { code: number; report: Report } {
  const result = run(['--json', ...flags, target]);
  assert.equal(result.stderr, '', result.stderr);
  return { code: result.code, report: JSON.parse(result.stdout) as Report };
}

function checkSpec(...flags: string[]): { code: number; report: Report } {
  return check(docs.path(FILE), ...flags);
}

function rulesOf(report: Report, severity: 'error' | 'warning' = 'error'): string[] {
  return report.findings.filter((finding) => finding.severity === severity).map((finding) => finding.rule);
}

/** Records the digest of the SPEC as it is now in its `approved` line, as an approval would. */
function rebind(name: string = FILE): void {
  const text = docs.read(name);
  docs.write(name, text.replace(/digest: [0-9a-f]{64}/, () => `digest: ${digestOf(text)}`));
}

/** Starts a new check on the edited SPEC and expects exactly this rule among its errors, with exit code 1. */
function assertError(rule: string, extra?: (finding: Finding) => boolean): Finding {
  const { code, report } = checkSpec();
  assert.equal(code, 1, JSON.stringify(report.findings));
  const found = report.findings.filter((finding) => finding.severity === 'error' && finding.rule === rule);
  assert.ok(found.length > 0, `${rule} is not among ${JSON.stringify(report.findings)}`);
  if (extra) assert.ok(found.some(extra), `no ${rule} finding matches: ${JSON.stringify(found)}`);
  return found[0]!;
}

describe('a clean SPEC (AC-1)', () => {
  test('the sample passes with exit 0 and no error', () => {
    const { code, report } = checkSpec();
    assert.deepEqual(rulesOf(report), []);
    assert.equal(code, 0);
    assert.equal(report.files, 1);
    assert.equal(report.errors, 0);
  });

  test('the text form is one line per finding: <path>:<line> <rule-id> <message>', () => {
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool refuses to write.');
    const result = run([docs.path(FILE)]);
    assert.equal(result.code, 1);
    const finding = result.stdout.split('\n').find((line) => line.includes(' req-gears '));
    assert.ok(finding, result.stdout);
    assert.equal(finding, `${docs.path(FILE)}:${docs.lineOf(FILE, '- REQ-5:')} req-gears ${finding.split(' req-gears ')[1]}`);
    assert.ok(finding.split(' req-gears ')[1]!.length > 0);
  });
});

describe('the error rules (AC-1)', () => {
  const cases: [string, string, (d: Docs) => void][] = [
    ['section-missing', 'a missing Scope', (d) => d.edit(FILE, '## Scope\n', '')],
    ['section-missing', 'a missing Intent', (d) => d.dropLine(FILE, '## Intent')],
    ['section-missing', 'a missing Requirements', (d) => d.dropLine(FILE, '## Requirements')],
    ['section-missing', 'a missing Acceptance', (d) => d.dropLine(FILE, '## Acceptance')],
    ['section-duplicate', 'a second Intent', (d) => d.edit(FILE, '## Non-goals\n', '## Intent\n\nAgain.\n\n## Non-goals\n')],
    ['req-gears', 'two shall in one requirement', (d) => d.edit(FILE, 'the tool shall print one line per item.', 'the tool shall print one line per item and shall sort it.')],
    ['req-gears', 'no shall in a requirement', (d) => d.edit(FILE, 'the tool shall refuse to write.', 'the tool refuses to write.')],
    ['req-gears', 'a shall only inside code', (d) => d.edit(FILE, 'the tool shall highlight the word `shall`', 'the tool highlights the word `shall`')],
    ['req-gears', 'a shall on a continuation line', (d) => d.edit(FILE, 'the tool shall refuse to write.', 'the tool shall refuse to write\n  and shall report why.')],
    ['req-failure-path', 'a When requirement with no failure path', (d) => d.edit(FILE, ' · failure: none — a missing file means the defaults apply.', '')],
    ['req-failure-path', 'a failure: none with no reason', (d) => d.edit(FILE, ' · failure: none — a missing file means the defaults apply.', ' · failure: none —')],
    ['req-failure-path', 'an IF requirement that names another requirement', (d) => d.edit(FILE, 'REQ-2 (REQ-1)', 'REQ-2 (REQ-5)')],
    ['req-ref-unknown', 'an AC naming a REQ that does not exist', (d) => d.edit(FILE, 'AC-1 (REQ-1, REQ-2)', 'AC-1 (REQ-1, REQ-9)')],
    ['req-ref-unknown', 'an IF requirement naming a REQ that does not exist', (d) => d.edit(FILE, 'REQ-2 (REQ-1)', 'REQ-2 (REQ-1, REQ-9)')],
    ['req-duplicate', 'a REQ id used twice', (d) => d.edit(FILE, '- REQ-5:', '- REQ-4:')],
    ['ac-duplicate', 'an AC id used twice', (d) => d.edit(FILE, '- AC-3 (REQ-4)', '- AC-2 (REQ-4)')],
    ['ac-verify', 'an AC with no verify line', (d) => d.dropLine(FILE, 'verify: `node --test tests/list.test.mts`')],
    ['ac-verify', 'an AC with an empty verify line', (d) => d.edit(FILE, 'verify: `node --test tests/list.test.mts`', 'verify:')],
    ['ac-verify', 'an AC with an empty withdrawn line', (d) => d.edit(FILE, 'withdrawn: the test runner has no terminal, approved by the user 2026-01-02', 'withdrawn:')],
    ['scope-path', 'an absolute write path', (d) => d.edit(FILE, '`src/tool.mts` (new)', '`/etc/tool.mts`')],
    ['scope-path', 'a home write path', (d) => d.edit(FILE, '`src/tool.mts` (new)', '`~/tool.mts`')],
    ['scope-path', 'a write path with ..', (d) => d.edit(FILE, '`src/tool.mts` (new)', '`src/../../tool.mts`')],
    ['scope-path', 'a write path that starts with ..', (d) => d.edit(FILE, '`src/tool.mts` (new)', '`../tool.mts`')],
    ['scope-path', 'no write path', (d) => d.edit(FILE, '- write: `src/tool.mts` (new), `tests/tool.test.mts`', '- write:')],
    ['scope-path', 'no write line', (d) => d.dropLine(FILE, '- write:')],
    ['status-invalid', 'a status outside the four', (d) => d.edit(FILE, 'status: implemented', 'status: finished')],
    ['front-matter', 'no status', (d) => d.dropLine(FILE, 'status: implemented')],
    ['front-matter', 'no front matter', (d) => d.write(FILE, d.read(FILE).slice(d.read(FILE).indexOf('# Sample SPEC')))],
    ['needs-clarification', 'a clarification mark left after approval', (d) => d.edit(FILE, '- Writing a settings file.', '- Writing a settings file. [NEEDS CLARIFICATION: which file?]')],
  ];
  for (const [rule, name, edit] of cases) {
    test(`${rule}: ${name}`, () => {
      edit(docs);
      assertError(rule);
    });
  }

  test('the finding names the line of the requirement', () => {
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool refuses to write.');
    const finding = assertError('req-gears');
    assert.equal(finding.line, docs.lineOf(FILE, '- REQ-5:'));
    assert.equal(finding.file, docs.path(FILE));
  });

  test('a withdrawn line takes the place of a verify line', () => {
    const { report } = checkSpec();
    assert.ok(docs.read(FILE).includes('withdrawn: the test runner'));
    assert.deepEqual(rulesOf(report), []);
  });

  test('an IF requirement that names the When requirement covers its failure path', () => {
    assert.ok(docs.read(FILE).includes('- REQ-2 (REQ-1): IF'));
    assert.deepEqual(rulesOf(checkSpec().report), []);
  });

  test('only write paths are checked: an absolute read-only path passes', () => {
    docs.edit(FILE, '- read-only: `docs/`', '- read-only: `/usr/share/docs`');
    assert.deepEqual(rulesOf(checkSpec().report), []);
  });

  test('a write list may be nested bullets', () => {
    docs.edit(FILE, '- write: `src/tool.mts` (new), `tests/tool.test.mts`', '- write:\n  - `src/tool.mts` (new)\n  - `tests/tool.test.mts`');
    assert.deepEqual(rulesOf(checkSpec().report), []);
    docs.edit(FILE, '  - `src/tool.mts` (new)', '  - `../tool.mts`');
    assertError('scope-path');
  });

  test('a clarification mark inside code is not a mark', () => {
    docs.edit(FILE, '- Writing a settings file.', '- Writing a settings file. The `[NEEDS CLARIFICATION` form is for drafts.');
    assert.deepEqual(rulesOf(checkSpec().report), []);
    assert.deepEqual(rulesOf(checkSpec().report, 'warning'), []);
  });
});

describe('the warnings (AC-1)', () => {
  test('a clarification mark in a draft is a warning and the exit code stays 0', () => {
    docs.edit(FILE, 'status: implemented', 'status: draft');
    docs.edit(FILE, '- Writing a settings file.', '- Writing a settings file. [NEEDS CLARIFICATION: which file?]');
    const { code, report } = checkSpec();
    assert.equal(code, 0, JSON.stringify(report.findings));
    assert.deepEqual(rulesOf(report), []);
    assert.deepEqual(rulesOf(report, 'warning'), ['needs-clarification']);
  });

  test('more than 12 requirements is a size warning', () => {
    const extra = Array.from({ length: 8 }, (_, i) => `- REQ-${i + 6}: While item ${i + 6} exists, the tool shall list it.`).join('\n');
    docs.edit(FILE, '- REQ-5: While a lock file exists, the tool shall refuse to write.', `- REQ-5: While a lock file exists, the tool shall refuse to write.\n${extra}`);
    rebind();
    const { code, report } = checkSpec();
    assert.equal(code, 0, JSON.stringify(report.findings));
    assert.deepEqual(rulesOf(report), []);
    assert.deepEqual(rulesOf(report, 'warning'), ['size']);
    assert.match(report.findings[0]!.message, /13 requirements/);
  });

  test('12 requirements and 400 lines are not over the limit', () => {
    const extra = Array.from({ length: 7 }, (_, i) => `- REQ-${i + 6}: While item ${i + 6} exists, the tool shall list it.`).join('\n');
    docs.edit(FILE, '- REQ-5: While a lock file exists, the tool shall refuse to write.', `- REQ-5: While a lock file exists, the tool shall refuse to write.\n${extra}`);
    rebind();
    const lines = docs.read(FILE).split('\n').length - 1;
    docs.edit(FILE, '- Writing a settings file.\n', `- Writing a settings file.\n${'- filler\n'.repeat(400 - lines)}`);
    assert.equal(docs.read(FILE).split('\n').length - 1, 400);
    assert.deepEqual(checkSpec().report.findings, []);
  });

  test('more than 400 lines is a size warning', () => {
    docs.edit(FILE, '- Writing a settings file.\n', `- Writing a settings file.\n${'- filler\n'.repeat(400)}`);
    const { code, report } = checkSpec();
    assert.equal(code, 0);
    assert.deepEqual(rulesOf(report, 'warning'), ['size']);
    assert.match(report.findings[0]!.message, /4\d\d lines/);
  });

  test('a warning line in the text form says it is a warning', () => {
    docs.edit(FILE, '- Writing a settings file.\n', `- Writing a settings file.\n${'- filler\n'.repeat(400)}`);
    const result = run([docs.path(FILE)]);
    assert.equal(result.code, 0);
    const line = result.stdout.split('\n').find((l) => l.includes(' size '));
    assert.ok(line!.includes('warning'), result.stdout);
  });
});

describe('a folder, bad input and the command line (AC-1)', () => {
  test('a folder checks every .md file and each finding names its file', () => {
    docs.write('SPEC-two.md', docs.read(FILE).replace('the tool shall refuse to write.', 'the tool refuses to write.'));
    rebind('SPEC-two.md');
    docs.write('notes.txt', 'not a SPEC');
    const { code, report } = check(docs.dir);
    assert.equal(code, 1);
    assert.equal(report.files, 2);
    assert.deepEqual(report.findings.map((finding) => finding.file), [docs.path('SPEC-two.md')]);
    assert.equal(report.errors, 1);
  });

  test('a clean folder exits 0', () => {
    docs.write('SPEC-two.md', docs.read(FILE));
    const { code, report } = check(docs.dir);
    assert.equal(code, 0);
    assert.equal(report.files, 2);
  });

  test('bad input exits 2 with the reason on stderr and nothing on stdout', () => {
    const empty = new Docs(sandbox.path('empty'));
    const cases: [string[], string][] = [
      [[], 'usage'],
      [[docs.path('missing.md')], 'missing.md'],
      [['--no-such-option', docs.path(FILE)], '--no-such-option'],
      [[docs.path(FILE), docs.path(FILE)], 'one'],
      [[empty.dir], 'no .md'],
      [['digest'], 'usage'],
    ];
    for (const [args, needle] of cases) subtest(args, () => assertRefused(run(args), needle));
  });

  test('the process gives the same exit codes and prints the finding', () => {
    const clean = spawnScript(SCRIPT, [docs.path(FILE)]);
    assert.equal(clean.code, 0, clean.stdout + clean.stderr);
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool refuses to write.');
    const bad = spawnScript(SCRIPT, [docs.path(FILE)]);
    assert.equal(bad.code, 1);
    assert.ok(bad.stdout.includes(' req-gears '), bad.stdout);
    assertRefused(spawnScript(SCRIPT, []), 'usage');
  });

  test('a check writes nothing', () => {
    docs.write('SPEC-two.md', docs.read(FILE).replace('shall refuse', 'refuse'));
    const before = sandbox.snapshot();
    run([docs.dir]);
    run(['--json', docs.dir]);
    assert.deepEqual(sandbox.snapshot(), before);
  });

  test('a very long line does not hang the check', () => {
    docs.edit(FILE, '- REQ-5: While a lock file exists, the tool shall refuse to write.',
      `- REQ-5: While a lock file exists, the tool shall refuse to write. ${'`a '.repeat(100000)} ${'x'.repeat(200000)}`);
    const started = Date.now();
    const { code } = checkSpec();
    assert.ok(code === 0 || code === 1);
    assert.ok(Date.now() - started < 10000, `took ${Date.now() - started} ms`);
  });

  test('the script needs only Node and does nothing when it is imported', () => {
    const source = readFileSync(SCRIPT, 'utf8');
    for (const name of importedModules(source)) assert.ok(ALLOWED_IMPORTS.has(name), `${name} is not an allowed import`);
    const imported = importWithBadEntry(SCRIPT);
    assert.equal(imported.code, 0, imported.stderr);
    assert.equal(imported.stdout, 'imported\n');
  });
});

describe('the closure check (AC-2)', () => {
  test('the sample, with every AC met or withdrawn, passes --closure', () => {
    const { code, report } = checkSpec('--closure');
    assert.deepEqual(rulesOf(report), []);
    assert.equal(code, 0);
  });

  test('without --closure the Result is not looked at', () => {
    docs.edit(FILE, '- AC-1: met — `node --test tests/list.test.mts` exit 0', '- AC-1: not met — the list is empty');
    docs.dropLine(FILE, '- AC-2: met');
    assert.deepEqual(rulesOf(checkSpec().report), []);
    assert.equal(checkSpec().code, 0);
  });

  const cases: [string, string, (d: Docs) => void][] = [
    ['result-missing', 'no Result section', (d) => d.write(FILE, d.read(FILE).slice(0, d.read(FILE).indexOf('## Result')))],
    ['result-ac', 'an AC with no Result line', (d) => d.dropLine(FILE, '- AC-2: met')],
    ['result-ac', 'a not met line', (d) => d.edit(FILE, '- AC-1: met —', '- AC-1: not met —')],
    ['result-ac', 'two lines for one AC', (d) => d.edit(FILE, '- AC-3: withdrawn —', '- AC-1: met — again\n- AC-3: withdrawn —')],
    ['result-ac', 'a line that reads neither met nor withdrawn', (d) => d.edit(FILE, '- AC-2: met —', '- AC-2: done —')],
    ['result-ac', 'a Result line for an AC that does not exist', (d) => d.edit(FILE, '- AC-3: withdrawn —', '- AC-9: met — none\n- AC-3: withdrawn —')],
    ['result-ac', 'a line that starts like met but is another word', (d) => d.edit(FILE, '- AC-2: met —', '- AC-2: metal —')],
  ];
  for (const [rule, name, edit] of cases) {
    test(`${rule}: ${name}`, () => {
      edit(docs);
      const { code, report } = checkSpec('--closure');
      assert.equal(code, 1, JSON.stringify(report.findings));
      assert.ok(rulesOf(report).includes(rule), JSON.stringify(report.findings));
    });
  }

  test('the finding of a second Result line names that line', () => {
    docs.edit(FILE, '- AC-3: withdrawn —', '- AC-1: met — again\n- AC-3: withdrawn —');
    const finding = checkSpec('--closure').report.findings.find((f) => f.rule === 'result-ac')!;
    assert.equal(finding.line, docs.lineOf(FILE, '- AC-1: met — again'));
  });

  test('a Result line may run on over the next line', () => {
    docs.edit(FILE, '- AC-1: met — `node --test tests/list.test.mts` exit 0', '- AC-1: met — `x` exit 0\n  more text on the next line');
    assert.deepEqual(rulesOf(checkSpec('--closure').report), []);
  });
});

describe('the approval digest (AC-3)', () => {
  const sampleText = (): string => readFileSync(SAMPLE, 'utf8');

  /** The digest by its definition, written out independently of the script: the lines the header comment lists. */
  function expectedDigest(text: string): string {
    const lines = text.split('\n');
    const section = (name: string): string[] => {
      const from = lines.indexOf(`## ${name}`) + 1;
      const to = lines.findIndex((line, i) => i >= from && line.startsWith('## '));
      return lines.slice(from, to === -1 ? lines.length : to);
    };
    const groups: [string, string[]][] = [
      ['requirements', section('Requirements').filter((line) => line.startsWith('- REQ-'))],
      ['acceptance', section('Acceptance').filter((line) => !line.trim().startsWith('verify:') && line.trim() !== '')],
      ['forbidden', section('Scope').filter((line) => line.startsWith('- forbidden:'))],
      ['decisions', section('Decisions').filter((line) => line.trim() !== '')],
    ];
    let input = 'nexus-spec-digest-v1\n';
    for (const [name, kept] of groups) input += `${name} ${kept.length}\n${kept.map((line) => `${line}\n`).join('')}`;
    return createHash('sha256').update(input, 'utf8').digest('hex');
  }

  test('digest prints the SHA-256 of the four groups and nothing else', () => {
    const result = run(['digest', docs.path(FILE)]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /^[0-9a-f]{64}\n$/);
    assert.equal(result.stdout.trim(), expectedDigest(sampleText()));
    assert.equal(result.stdout.trim(), digestOf(sampleText()));
  });

  test('the digest recorded in the sample is the digest of the sample', () => {
    assert.ok(sampleText().includes(`digest: ${digestOf(sampleText())}`));
    assert.deepEqual(checkSpec().report.findings, []);
  });

  test('the process prints the digest and exits 0; a missing file exits 2', () => {
    const result = spawnScript(SCRIPT, ['digest', docs.path(FILE)]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout.trim(), digestOf(sampleText()));
    assertRefused(spawnScript(SCRIPT, ['digest', docs.path('missing.md')]), 'missing.md');
    assertRefused(spawnScript(SCRIPT, ['digest']), 'usage');
    assertRefused(spawnScript(SCRIPT, ['digest', docs.path(FILE), docs.path(FILE)]), 'usage');
  });

  const changing: [string, (d: Docs) => void][] = [
    ['a requirement', (d) => d.edit(FILE, 'print one line per item.', 'print one line per item, sorted.')],
    ['a requirement id list', (d) => d.edit(FILE, 'REQ-2 (REQ-1)', 'REQ-2 (REQ-1, REQ-5)')],
    ['a new requirement', (d) => d.edit(FILE, '- REQ-5:', '- REQ-6: While idle, the tool shall wait.\n- REQ-5:')],
    ['an AC result text', (d) => d.edit(FILE, 'the list prints one line per item', 'the list prints every item')],
    ['an AC requirement list', (d) => d.edit(FILE, 'AC-2 (REQ-3, REQ-5)', 'AC-2 (REQ-3)')],
    ['a withdrawn line', (d) => d.edit(FILE, 'withdrawn: the test runner has no terminal', 'withdrawn: no terminal here')],
    ['an AC withdrawn in place of its verify line', (d) => d.edit(FILE, 'verify: `node --test tests/list.test.mts`', 'withdrawn: not needed')],
    ['a forbidden entry', (d) => d.edit(FILE, '- forbidden: `.env`, `**/*.pem`', '- forbidden: `.env`, `**/*.pem`, `secrets/`')],
    ['a Decisions line', (d) => d.edit(FILE, '`.toolrc`: one place to look', '`.toolrc`: one place to look, and to edit')],
    ['a new Decisions row', (d) => d.edit(FILE, '| Settings file | `.toolrc` / flags only | `.toolrc`: one place to look | delete the file |', '| Settings file | `.toolrc` / flags only | `.toolrc`: one place to look | delete the file |\n| Colors | on / off | off | flip it |')],
  ];
  for (const [name, edit] of changing) {
    test(`changing ${name} changes the digest and makes the approval stale`, () => {
      const before = digestOf(docs.read(FILE));
      edit(docs);
      assert.notEqual(digestOf(docs.read(FILE)), before);
      const finding = assertError('approval-stale');
      assert.equal(finding.line, docs.lineOf(FILE, 'approved:'));
    });
  }

  const keeping: [string, (d: Docs) => void][] = [
    ['Intent', (d) => d.edit(FILE, 'The tool lists items', 'The tool lists all the items')],
    ['Plan', (d) => d.edit(FILE, '1. The list command, test first (AC-1).', '1. The list command, test first (AC-1).\n3. A third step.')],
    ['Risks', (d) => d.edit(FILE, '- Irreversible: none.', '- Irreversible: none.\n- Another risk.')],
    ['Non-goals', (d) => d.edit(FILE, '- Writing a settings file.', '- Writing a settings file.\n- Colors.')],
    ['Result', (d) => d.edit(FILE, '- AC-1: met —', '- AC-1: not met —')],
    ['a write: entry', (d) => d.edit(FILE, '`tests/tool.test.mts`', '`tests/tool.test.mts`, `README.md`')],
    ['a read-only: entry', (d) => d.edit(FILE, '- read-only: `docs/`', '- read-only: `docs/`, `scripts/`')],
    ['a verify: command', (d) => d.edit(FILE, 'verify: `node --test tests/list.test.mts`', 'verify: `node --test tests/other.test.mts`')],
    ['a verify: command that runs on over two lines', (d) => d.edit(FILE, 'verify: `node --test tests/rc.test.mts && node --test tests/lock.test.mts`', 'verify: `node --test tests/rc.test.mts`\n    `&& node --test tests/lock.test.mts`')],
    ['the status', (d) => d.edit(FILE, 'status: implemented', 'status: completed')],
    ['the completed line', (d) => d.edit(FILE, 'completed:  ', 'completed: 2026-01-03, "feat: sample"  ')],
    ['the title', (d) => d.edit(FILE, 'title: Sample SPEC for the spec check', 'title: Another title')],
    ['trailing whitespace', (d) => d.edit(FILE, 'print one line per item.', 'print one line per item.   \t')],
    ['blank lines between requirements', (d) => d.edit(FILE, '- REQ-5:', '\n\n- REQ-5:')],
    ['line ends (CRLF)', (d) => d.write(FILE, d.read(FILE).replaceAll('\n', '\r\n'))],
  ];
  for (const [name, edit] of keeping) {
    test(`changing ${name} keeps the digest and the approval`, () => {
      const before = digestOf(docs.read(FILE));
      edit(docs);
      assert.equal(digestOf(docs.read(FILE)), before);
      const { code, report } = checkSpec();
      assert.deepEqual(rulesOf(report), [], JSON.stringify(report.findings));
      assert.equal(code, 0);
    });
  }

  test('indentation inside a requirement counts', () => {
    const before = digestOf(docs.read(FILE));
    docs.edit(FILE, '- REQ-5: While a lock file exists, the tool shall refuse to write.', '- REQ-5: While a lock file exists, the tool shall refuse to write.\n  and say why.');
    assert.notEqual(digestOf(docs.read(FILE)), before);
    docs.edit(FILE, '  and say why.', '    and say why.');
    assert.notEqual(digestOf(docs.read(FILE)), before);
  });

  test('a SPEC with no recorded digest is checked as before, with a warning when it is approved or later', () => {
    for (const status of ['approved', 'implemented', 'completed']) {
      subtest(status, () => {
        docs.write(FILE, sampleText().replace(/; digest: [0-9a-f]{64}/, '').replace('status: implemented', `status: ${status}`));
        const { code, report } = checkSpec();
        assert.equal(code, 0, JSON.stringify(report.findings));
        assert.deepEqual(rulesOf(report), []);
        assert.deepEqual(rulesOf(report, 'warning'), ['approval-unbound']);
        assert.equal(report.findings[0]!.line, docs.lineOf(FILE, 'approved:'));
      });
    }
  });

  test('a front matter value that starts with # is a comment: the template draft has no digest and no error', () => {
    docs.write(FILE, sampleText().replace(/^approved: .*$/m, 'approved:                # <YYYY-MM-DD>, by user (<basis>); digest: <from spec-check.mts digest>')
      .replace('status: implemented', 'status: draft'));
    assert.deepEqual(checkSpec().report.findings, []);
  });

  test('a draft with no digest has no warning', () => {
    docs.write(FILE, sampleText().replace(/; digest: [0-9a-f]{64}/, '').replace('status: implemented', 'status: draft'));
    assert.deepEqual(checkSpec().report.findings, []);
  });

  test('a digest that is not 64 lower case hex digits is a form error', () => {
    for (const bad of ['abc', 'A'.repeat(64), '0'.repeat(63), '']) {
      subtest(bad, () => {
        docs.write(FILE, sampleText().replace(/digest: [0-9a-f]{64}/, `digest: ${bad}`));
        assertError('approval-digest-form');
      });
    }
  });

  test('a re-approval line carries its digest at the end', () => {
    const hex = digestOf(docs.read(FILE));
    docs.write(FILE, sampleText().replace(/^approved: .*$/m, `approved: 2026-01-01, by user ("go ahead"); re-approved 2026-01-05 after review 1 (REQ-1 wording), by user ("ok"); digest: ${hex}`));
    assert.deepEqual(checkSpec().report.findings, []);
    docs.edit(FILE, 'print one line per item.', 'print every item.');
    assertError('approval-stale');
  });

  test('the digest line is checked when the SPEC is a draft too', () => {
    docs.edit(FILE, 'status: implemented', 'status: draft');
    docs.edit(FILE, 'print one line per item.', 'print every item.');
    assertError('approval-stale');
  });

  test('the old completed SPECs of the repository carry no digest: unbound warnings only', () => {
    const old = readFileSync(join(REPO, 'docs', 'specs', 'SPEC-20261212-flat-skills-layout.md'), 'utf8');
    assert.ok(!old.includes('digest:'));
    docs.write('old.md', old);
    const { report } = check(docs.path('old.md'));
    assert.ok(!rulesOf(report).includes('approval-stale'));
  });
});

describe('the documentation of the check (AC-1, AC-3)', () => {
  test('the header names every rule id', () => {
    const header = headerOf(readFileSync(SCRIPT, 'utf8'), 120);
    const rules = ['front-matter', 'status-invalid', 'section-missing', 'section-duplicate', 'req-format', 'ac-format',
      'req-duplicate', 'ac-duplicate', 'req-none', 'ac-none', 'req-gears', 'req-failure-path', 'req-ref-unknown', 'ac-verify', 'scope-path',
      'needs-clarification', 'approval-stale', 'approval-digest-form', 'result-missing', 'result-ac', 'size',
      'approval-unbound'];
    for (const rule of rules) subtest(rule, () => assert.ok(header.includes(rule), `${rule} is not in the header`));
  });
});

describe('a completed SPEC is kept as written (AC-5, REQ-2, REQ-10)', () => {
  const asCompleted = (): void => {
    docs.edit(FILE, 'status: implemented', 'status: completed');
    docs.edit(FILE, 'completed:  ', 'completed: 2026-01-03, "feat: sample"  ');
  };

  test('req-gears is a warning in a completed SPEC, with the reason, and the exit code stays 0', () => {
    asCompleted();
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool shall refuse to write and shall say why.');
    rebind();
    const { code, report } = checkSpec();
    assert.equal(code, 0, JSON.stringify(report.findings));
    assert.deepEqual(rulesOf(report), []);
    const warning = report.findings.find((f) => f.rule === 'req-gears')!;
    assert.equal(warning.severity, 'warning');
    assert.ok(warning.message.startsWith('warning: '), warning.message);
    assert.ok(warning.message.endsWith('(completed SPEC, kept as written)'), warning.message);
  });

  test('req-failure-path is a warning in a completed SPEC', () => {
    asCompleted();
    docs.edit(FILE, ' · failure: none — a missing file means the defaults apply.', '');
    rebind();
    const { code, report } = checkSpec();
    assert.equal(code, 0);
    assert.deepEqual(rulesOf(report, 'warning'), ['req-failure-path']);
  });

  test('the other rules stay errors in a completed SPEC', () => {
    asCompleted();
    docs.dropLine(FILE, 'verify: `node --test tests/list.test.mts`');
    assertError('ac-verify');
  });

  test('the same breaks are errors before the SPEC is completed', () => {
    for (const status of ['draft', 'approved', 'implemented']) {
      subtest(status, () => {
        docs.write(FILE, sampleOf().replace('status: implemented', `status: ${status}`).replace('the tool shall refuse to write.', 'the tool refuses to write.'));
        assert.deepEqual(rulesOf(checkSpec().report), ['req-gears', 'approval-stale']);
      });
    }
  });

  test('--closure still reports a break of a requirement as an error on a SPEC that is not completed', () => {
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool refuses to write.');
    rebind();
    const { code, report } = checkSpec('--closure');
    assert.equal(code, 1);
    assert.deepEqual(rulesOf(report), ['req-gears']);
  });

  test('every completed SPEC of this repository passes without an error and is read as written', () => {
    const folder = join(REPO, 'docs', 'specs');
    const completed = readdirSync(folder).filter((name) => name.endsWith('.md') && /^status: completed\b/m.test(readFileSync(join(folder, name), 'utf8')));
    assert.ok(completed.length >= 15, `${completed.length} completed SPECs`);
    for (const name of completed) {
      subtest(name, () => {
        const { code, report } = check(join(folder, name));
        assert.deepEqual(rulesOf(report), [], JSON.stringify(report.findings));
        assert.equal(code, 0);
        assert.ok(rulesOf(report, 'warning').every((rule) => ['req-gears', 'req-failure-path', 'approval-unbound', 'size'].includes(rule)));
      });
    }
  });

  test('a comment line before the front matter is read (the old SPECs have one)', () => {
    docs.write(FILE, `<!-- From references/spec-template.md. -->\n${sampleOf()}`);
    assert.deepEqual(checkSpec().report.findings, []);
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool refuses to write.');
    assert.equal(assertError('req-gears').line, docs.lineOf(FILE, '- REQ-5:'));
    docs.write(FILE, `\n\n${sampleOf()}`);
    assert.deepEqual(checkSpec().report.findings, []);
    docs.write(FILE, `Some text\n${sampleOf()}`);
    assertError('front-matter');
  });

  test('a comment before the front matter does not change the digest', () => {
    assert.equal(digestOf(`<!-- note -->\n${sampleOf()}`), digestOf(sampleOf()));
  });
});

describe('what belongs to a requirement or a criterion (N1, N2)', () => {
  test('an unindented line right after an item runs on, up to a blank line: the shall count and the digest see it', () => {
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool shall refuse to write\nand shall report why.');
    assertError('req-gears', (f) => f.message.includes('REQ-5'));
    docs.edit(FILE, 'and shall report why.', 'and reports why.');
    rebind();
    assert.deepEqual(rulesOf(checkSpec().report), []);
    const before = digestOf(docs.read(FILE));
    docs.edit(FILE, 'and reports why.', 'and reports it.');
    assert.notEqual(digestOf(docs.read(FILE)), before);
  });

  test('a blank line ends the item: a later paragraph is not part of it', () => {
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool shall refuse to write.\n\nThe tool shall also talk, in a paragraph.');
    rebind();
    assert.deepEqual(rulesOf(checkSpec().report), []);
  });

  test('a heading ends the item', () => {
    docs.edit(FILE, 'the tool shall refuse to write.', 'the tool shall refuse to write.\n### A group shall be named');
    rebind();
    assert.deepEqual(rulesOf(checkSpec().report), []);
  });

  test('an unindented line after an acceptance criterion belongs to it: a verify label there counts, and it is digested', () => {
    docs.edit(FILE, 'AC-3 (REQ-4): the help text highlights the word.\n  withdrawn:', 'AC-3 (REQ-4): the help text highlights the word.\nso it is read.\n  withdrawn:');
    rebind();
    const before = digestOf(docs.read(FILE));
    assert.deepEqual(rulesOf(checkSpec().report), []);
    docs.edit(FILE, 'so it is read.', 'so it is seen.');
    assert.notEqual(digestOf(docs.read(FILE)), before);
  });

  test('a level-1 heading inside Requirements does not take the requirements after it out of the section', () => {
    docs.edit(FILE, '- REQ-5:', '# A heading in the middle\n- REQ-6: While idle, the tool shall wait and shall sleep.\n- REQ-5:');
    assertError('req-gears', (f) => f.message.includes('REQ-6'));
    docs.edit(FILE, 'shall wait and shall sleep.', 'shall wait.');
    rebind();
    const before = digestOf(docs.read(FILE));
    assert.deepEqual(rulesOf(checkSpec().report), []);
    docs.edit(FILE, 'shall wait.', 'shall wait a while.');
    assert.notEqual(digestOf(docs.read(FILE)), before);
  });

  test('a SPEC with no requirement or no criterion is an error', () => {
    docs.write(FILE, sampleOf().replace(/^- REQ-\d.*\n/gm, ''));
    assertError('req-none');
    docs.write(FILE, sampleOf().replace(/^- AC-\d.*\n/gm, ''));
    assertError('ac-none');
  });

  test('a requirement or criterion in another list form is req-format or ac-format, never skipped', () => {
    const cases: [string, string, string][] = [
      ['- REQ-5:', '* REQ-5:', 'req-format'],
      ['- REQ-5:', '1. REQ-5:', 'req-format'],
      ['- REQ-5:', '+ REQ-5:', 'req-format'],
      ['- REQ-5:', '- REQ-5 -', 'req-format'],
      ['- REQ-5:', '- REQ 5:', 'req-format'],
      ['- AC-3 (REQ-4)', '* AC-3 (REQ-4)', 'ac-format'],
      ['- AC-3 (REQ-4)', '3. AC-3 (REQ-4)', 'ac-format'],
      ['- AC-3 (REQ-4)', '- AC-3 REQ-4', 'ac-format'],
    ];
    for (const [from, to, rule] of cases) {
      subtest(to, () => {
        docs.write(FILE, sampleOf());
        docs.edit(FILE, from, to);
        assertError(rule);
      });
    }
  });

  test('a malformed requirement is still in the digest', () => {
    const before = digestOf(sampleOf());
    docs.edit(FILE, '- REQ-5:', '* REQ-5:');
    assert.notEqual(digestOf(docs.read(FILE)), before);
  });
});

describe('long lines (N3)', () => {
  const pathological: [string, (n: number) => string][] = [
    ['a heading with spaces inside', (n) => `## a${' '.repeat(n)}b`],
    ['a heading of words', (n) => `## ${'a '.repeat(n / 2)}b`],
    ['a requirement with many spaces', (n) => `- REQ-6: When${' '.repeat(n)}x, the tool shall y.${' '.repeat(n)}z`],
    ['a requirement with many parentheses', (n) => `- REQ-6 (${'('.repeat(n)}: the tool shall y.`],
    ['a requirement with many dashes after failure', (n) => `- REQ-6: While x, the tool shall y. · failure: none ${'-'.repeat(n)} `],
    ['an acceptance line with many labels', (n) => `- AC-6 (REQ-1): x\n  verify:${' verify:'.repeat(n / 8)}`],
    ['a scope line with many commas', (n) => `- write: ${', '.repeat(n)}`],
    ['a front matter line with many digest tokens', (n) => `approved: ${' digest:'.repeat(n / 7)}`],
    ['a line of backticks', (n) => `- REQ-6: ${'`'.repeat(n)} the tool shall y.`],
    ['a line of alternating backticks', (n) => `- REQ-6: ${'`a``'.repeat(n / 4)} the tool shall y.`],
    ['trailing whitespace', (n) => `- REQ-6: the tool shall y.${' \t'.repeat(n / 2)}`],
  ];
  for (const [name, make] of pathological) {
    test(`${name} is read in a moment`, () => {
      const line = make(200000);
      const target = name.startsWith('a front matter') ? '-   a' : '- REQ-5: While a lock file exists, the tool shall refuse to write.';
      docs.write(FILE, name.startsWith('a front matter')
        ? sampleOf().replace(/^approved: .*$/m, line)
        : sampleOf().replace(target, `${target}\n${line}`));
      const started = Date.now();
      const check1 = checkSpec();
      const digest = digestOf(docs.read(FILE));
      assert.match(digest, /^[0-9a-f]{64}$/);
      assert.ok(check1.code === 0 || check1.code === 1);
      assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
    });
  }
});

describe('mutants the first tests let live (N4)', () => {
  test('only an IF requirement covers a When requirement: another requirement that names it does not', () => {
    docs.edit(FILE, 'REQ-2 (REQ-1): IF the list is empty, THEN the tool shall', 'REQ-2 (REQ-1): While the list is empty, the tool shall');
    assertError('req-failure-path', (f) => f.message.includes('REQ-1'));
  });

  test('an IF word later in the text does not make a requirement an IF requirement', () => {
    docs.edit(FILE, 'REQ-2 (REQ-1): IF the list is empty, THEN the tool shall', 'REQ-2 (REQ-1): The tool shall, IF the list is empty,');
    assertError('req-failure-path', (f) => f.message.includes('REQ-1'));
  });

  test('a withdrawn line after a verify line is digested, and a verify line before it is not', () => {
    docs.edit(FILE, 'verify: `node --test tests/list.test.mts`', 'verify: `node --test tests/list.test.mts`\n  withdrawn: kept for now');
    rebind();
    const before = digestOf(docs.read(FILE));
    docs.edit(FILE, 'withdrawn: kept for now', 'withdrawn: dropped now');
    assert.notEqual(digestOf(docs.read(FILE)), before);
    docs.edit(FILE, 'verify: `node --test tests/list.test.mts`', 'verify: `node --test tests/changed.test.mts`');
    docs.edit(FILE, 'withdrawn: dropped now', 'withdrawn: kept for now');
    assert.equal(digestOf(docs.read(FILE)), before);
  });

  test('the last digest on the approved line is the one that counts', () => {
    const hex = digestOf(sampleOf());
    const other = 'f'.repeat(64);
    const withDigests = (first: string, last: string): string =>
      sampleOf().replace(/^approved: .*$/m, `approved: 2026-01-01, by user; digest: ${first}; re-approved 2026-01-02, by user; digest: ${last}`);
    docs.write(FILE, withDigests(other, hex));
    assert.deepEqual(checkSpec().report.findings, []);
    docs.write(FILE, withDigests(hex, other));
    assertError('approval-stale');
  });

  test('a lower case when before the shall is not a When requirement; a When after the shall is not either', () => {
    docs.edit(FILE, '- REQ-5: While a lock file exists, the tool shall refuse to write.', '- REQ-5: The tool shall refuse to write when a lock file exists.\n- REQ-6: when idle, the tool shall wait.\n- REQ-7: The tool shall wait. When idle it sleeps.');
    rebind();
    assert.deepEqual(rulesOf(checkSpec().report), []);
    docs.edit(FILE, '- REQ-6: when idle,', '- REQ-6: When idle,');
    assertError('req-failure-path', (f) => f.message.includes('REQ-6'));
  });

  test('a When after a Where clause is a When requirement', () => {
    docs.edit(FILE, '- REQ-5: While a lock file exists,', '- REQ-5: Where locks are on, When a lock file exists,');
    assertError('req-failure-path', (f) => f.message.includes('REQ-5'));
  });
});

// Tests for the arch pack's trace check: skills/nexus-arch/scripts/trace-check.mts.
// SPEC-20261214-arch-pack, AC-2 (REQ-9, REQ-10).
//
// The script reads requirements.md, design.md and trace.md from the folder it is given. Each test copies the sample
// files from tests/fixtures/arch/trace into a folder of its own, edits them there and checks that folder in-process
// (`run`), so no test depends on another and nothing is written in the repository. A few tests start the script as a
// process: those are the ones about the command line (arguments, exit code, streams).
// Run: node --test tests/trace-check.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';

import { run } from '../skills/nexus-arch/scripts/trace-check.mts';
import {
  assertRefused, importWithBadEntry, Docs, FIXTURES, headerOf, importedModules, lineOf, linesOf, REPO, Sandbox, spawnScript,
  type RunResult,
} from './helpers/checks.mts';

const SCRIPT = join(REPO, 'skills', 'nexus-arch', 'scripts', 'trace-check.mts');
const XLSX_SCRIPT = join(REPO, 'skills', 'nexus-arch', 'scripts', 'xlsx.py');
const FIXTURE = join(FIXTURES, 'arch', 'trace');
const ALLOWED_IMPORTS = new Set(['node:fs', 'node:path', 'node:url', 'node:process']);
const FILES = ['requirements.md', 'design.md', 'trace.md'];
const REGISTER_COLUMNS = ['id', 'generated', 'source file', 'page or section', 'category', 'priority', 'statement',
  'design requirement', 'reason'];
const MATRIX_COLUMNS = ['requirement id', 'source', 'statement summary', 'priority', 'design elements',
  'verification method', 'acceptance', 'status'];
const METHODS = ['Analysis', 'Demonstration', 'Inspection', 'Test'];

/** The cells of the first table header in a Markdown file. */
function headerCells(path: string): string[] {
  for (const line of linesOf(readFileSync(path, 'utf8'))) {
    if (line.startsWith('|')) return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  }
  return [];
}

/** The folder of sample files a test works on, and the ways to check it. */
class Case {
  readonly sandbox = new Sandbox();
  readonly docs: Docs;

  constructor() {
    this.docs = Docs.fromFixture(this.sandbox.path('docs'), FIXTURE, FILES);
  }

  get root(): string {
    return this.sandbox.root;
  }

  read(name: string): string {
    return this.docs.read(name);
  }

  write(name: string, text: string): void {
    this.docs.write(name, text);
  }

  edit(name: string, old: string, replacement: string): void {
    this.docs.edit(name, old, replacement);
  }

  dropLine(name: string, containing: string): void {
    this.docs.dropLine(name, containing);
  }

  lineOf(name: string, containing: string): number {
    return this.docs.lineOf(name, containing);
  }

  /** Checks the folder in-process; `folder` replaces the sample folder. */
  check(...args: string[]): RunResult {
    return run([this.docs.dir, ...args]);
  }

  checkFolder(folder: string, ...args: string[]): RunResult {
    return run([folder, ...args]);
  }

  /** Checks the folder as a process, the way a user starts it. */
  spawn(args: string[] = [this.docs.dir]): RunResult {
    return spawnScript(SCRIPT, args, { cwd: this.root });
  }

  snapshot() {
    return this.sandbox.snapshot();
  }
}

function assertGap(result: RunResult, kind: string, ...needles: string[]): void {
  assert.equal(result.code, 1, result.stdout + result.stderr);
  const lines = result.stdout.split('\n').filter((line) => line.includes(` ${kind} `));
  assert.ok(lines.length > 0, `no ${kind} line in:\n${result.stdout}`);
  for (const needle of needles) {
    assert.ok(lines.some((line) => line.includes(needle)), `${JSON.stringify(needle)} not on a ${kind} line in:\n${result.stdout}`);
  }
}

function assertOnlyKinds(result: RunResult, ...kinds: string[]): void {
  const found = new Set(result.stdout.split('\n').filter((line) => /^\S+\.md:\d+ /.test(line)).map((line) => line.split(/\s+/)[1]));
  assert.deepEqual([...found].sort(), [...kinds].sort(), result.stdout);
}

function assertPasses(result: RunResult): void {
  assert.equal(result.code, 0, result.stdout + result.stderr);
}

/** Registers the hooks that give every test of the enclosing suite its own `Case`. */
function withCase(): { current: Case } {
  const holder = { current: undefined as unknown as Case };
  beforeEach(() => {
    holder.current = new Case();
  });
  afterEach(() => holder.current.sandbox.cleanup());
  return holder;
}

describe('FormatDocumentation: the formats are documented in the script header and the sample files follow them', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const header = headerOf(source, 120);

  test('script imports only node:fs, path, url and process', () => {
    const imported = importedModules(source);
    assert.ok(imported.size > 0, 'the script imports nothing, so it reads nothing');
    for (const name of imported) assert.ok(ALLOWED_IMPORTS.has(name), `${name} is not an allowed import`);
  });

  test('script has no write or network call', () => {
    for (const word of ['writeFile', 'appendFile', 'mkdir', 'unlink', 'rename', 'fetch(', 'http', 'child_process']) {
      assert.ok(!source.includes(word), `the script holds ${word}`);
    }
  });

  test('header names every register and matrix column', () => {
    for (const column of [...REGISTER_COLUMNS, ...MATRIX_COLUMNS]) assert.ok(header.includes(`\`${column}\``), column);
  });

  test('header names the four methods and the two explanations', () => {
    for (const word of [...METHODS, 'not covered:', 'added:', 'Traces:', '### D-']) assert.ok(header.includes(word), word);
  });

  test('sample headers are the documented columns', () => {
    assert.deepEqual(headerCells(join(FIXTURE, 'requirements.md')), REGISTER_COLUMNS);
    assert.deepEqual(headerCells(join(FIXTURE, 'trace.md')), MATRIX_COLUMNS);
  });

  test('sample holds every form the formats allow', () => {
    const register = readFileSync(join(FIXTURE, 'requirements.md'), 'utf8');
    const design = readFileSync(join(FIXTURE, 'design.md'), 'utf8');
    const trace = readFileSync(join(FIXTURE, 'trace.md'), 'utf8');
    assert.match(register, /\| R-\d+ \| yes \|/); // a generated id
    assert.match(register, /\| no \| (evaluation-only|bidder instruction): /); // a not-design row with reason
    assert.match(design, /^Traces: \S/m);
    assert.match(design, /^added: \S/m);
    assert.match(trace, /\| not covered: \S/);
    for (const method of METHODS) if (method !== 'Analysis') assert.ok(trace.includes(`| ${method} |`), method);
  });
});

describe('CompleteSample: AC-2, a complete sample passes', () => {
  const t = withCase();

  test('the sample passes with exit 0 and no gap line', () => {
    const result = t.current.check();
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    assert.doesNotMatch(result.stdout, /^\S+\.md:\d+ /m);
    assert.ok(result.stdout.includes('0 gaps'));
  });

  test('the summary counts requirements and elements', () => {
    const { stdout } = t.current.check();
    assert.ok(stdout.includes('6 design requirements'));
    assert.ok(stdout.includes('8 in the register'));
    assert.ok(stdout.includes('5 design elements'));
  });

  test('the real repository sample folder passes in place, started as a process', () => {
    const result = spawnScript(SCRIPT, [FIXTURE]);
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });

  test('json output is one object with no gaps', () => {
    const result = t.current.check('--json');
    assert.equal(result.code, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.deepEqual(data.gaps, []);
    assert.equal(data.failed, false);
  });

  test('a run writes nothing', () => {
    const before = t.current.snapshot();
    t.current.check();
    assert.deepEqual(t.current.snapshot(), before);
  });
});

describe('UncoveredRequirement: AC-2, REQ-9, a design requirement is covered by an element or carries `not covered: <reason>`', () => {
  const t = withCase();

  test('a design requirement with no matrix row is uncovered', () => {
    t.current.dropLine('trace.md', '| SFR-002 |');
    const result = t.current.check();
    assertGap(result, 'uncovered', 'SFR-002');
    assertOnlyKinds(result, 'uncovered');
  });

  test('a row with an empty design elements cell is uncovered', () => {
    t.current.edit('trace.md', '| Must | D-2 | Test |', '| Must |  | Test |');
    assertGap(t.current.check(), 'uncovered', 'SFR-002');
  });

  test('the uncovered line points at the matrix row or the register row', () => {
    t.current.edit('trace.md', '| Must | D-2 | Test |', '| Must |  | Test |');
    const row = t.current.lineOf('trace.md', '| SFR-002 |');
    assert.ok(t.current.check().stdout.includes(`trace.md:${row} uncovered`));
    t.current.dropLine('trace.md', '| SFR-001 |');
    const registerRow = t.current.lineOf('requirements.md', '| SFR-001 |');
    assert.ok(t.current.check().stdout.includes(`requirements.md:${registerRow} uncovered`));
  });

  test('not covered with a reason is explained and passes', () => {
    assert.ok(t.current.read('trace.md').includes('| not covered: hosting'));
    assertPasses(t.current.check());
  });

  test('not covered without a reason is a gap', () => {
    t.current.edit('trace.md', "not covered: hosting is set by the customer's cloud contract, outside this design", 'not covered:');
    const result = t.current.check();
    assertGap(result, 'empty-reason', 'COR-001');
    assertOnlyKinds(result, 'empty-reason');
  });

  test('not covered is read in any case', () => {
    t.current.edit('trace.md', 'not covered: hosting', 'Not Covered: hosting');
    assertPasses(t.current.check());
  });

  test('a row for a requirement that is not a design requirement is not expected', () => {
    assert.ok(!t.current.read('trace.md').includes('| R-1 |'));
    assertPasses(t.current.check());
  });

  test('a design requirement added to the register with no row is found', () => {
    t.current.edit('requirements.md', '| R-1 | yes |',
      '| SER-002 | no | rfp-sample.pdf | p.16 | Security | Must | Sessions end after 30 minutes. | yes | |\n| R-1 | yes |');
    assertGap(t.current.check(), 'uncovered', 'SER-002');
  });
});

describe('DesignElement: AC-2, REQ-9, REQ-10, every named element exists, and every element is traced or explained', () => {
  const t = withCase();

  test('a matrix row naming an element that design.md lacks is unknown', () => {
    t.current.edit('trace.md', '| Must | D-2 | Test |', '| Must | D-9 | Test |');
    assertGap(t.current.check(), 'unknown-element', 'D-9', 'SFR-002');
  });

  test('every unknown element in a cell is named', () => {
    t.current.edit('trace.md', '| Must | D-2 | Test |', '| Must | D-2, D-8; D-9 | Test |');
    assertGap(t.current.check(), 'unknown-element', 'D-8', 'D-9');
  });

  test('a token that is not an element id is unknown', () => {
    t.current.edit('trace.md', '| Must | D-2 | Test |', '| Must | D-2, search | Test |');
    assertGap(t.current.check(), 'unknown-element', 'search');
  });

  test('an element with neither traces nor added is untraced', () => {
    t.current.edit('design.md', '## Decisions', '### D-6 Mail notices\n\nSends a mail when a reservation is ready.\n\n## Decisions');
    const result = t.current.check();
    assertGap(result, 'untraced-element', 'D-6');
    assertOnlyKinds(result, 'untraced-element');
  });

  test('an element with an empty traces line is untraced', () => {
    t.current.edit('design.md', 'Traces: SER-001', 'Traces:');
    assertGap(t.current.check(), 'untraced-element', 'D-3');
  });

  test('added with a reason is explained', () => {
    assert.match(t.current.read('design.md'), /^added: \S/m);
    assertPasses(t.current.check());
  });

  test('added without a reason is a gap', () => {
    t.current.edit('design.md', 'added: operators need a record of staff changes, and no requirement asks for it', 'added:');
    const result = t.current.check();
    assertGap(result, 'empty-reason', 'D-5');
    assertOnlyKinds(result, 'empty-reason');
  });

  test('traces and added are read in any case', () => {
    t.current.edit('design.md', 'Traces: SER-001', 'traces: SER-001');
    t.current.edit('design.md', 'added: operators', 'Added: operators');
    assertPasses(t.current.check());
  });

  test('traces may use semicolons', () => {
    t.current.edit('design.md', 'Traces: SFR-001, PER-001', 'Traces: SFR-001; PER-001');
    assertPasses(t.current.check());
  });

  test('a traces id missing from the register is unknown', () => {
    t.current.edit('design.md', 'Traces: SER-001', 'Traces: SER-001, SER-077');
    assertGap(t.current.check(), 'unknown-requirement', 'SER-077', 'D-3');
  });

  test('a traces id that is not a design requirement is flagged', () => {
    t.current.edit('design.md', 'Traces: SER-001', 'Traces: SER-001, R-1');
    assertGap(t.current.check(), 'not-design-requirement', 'R-1', 'D-3');
  });

  test('the element line in a finding is the heading line', () => {
    t.current.edit('design.md', '## Decisions', '### D-6 Mail notices\n\n## Decisions');
    const row = linesOf(t.current.read('design.md')).findIndex((line) => line.startsWith('### D-6')) + 1;
    assert.ok(t.current.check().stdout.includes(`design.md:${row} untraced-element`));
  });

  test('a fenced block in design.md holds no element', () => {
    t.current.write('design.md', `${t.current.read('design.md')}\n\`\`\`text\n### D-9 Fenced\nTraces: SFR-001\n\`\`\`\n`);
    assertPasses(t.current.check());
  });

  test('a traces line inside a fence is not read', () => {
    t.current.edit('design.md', 'Traces: SFR-002\n', '```text\nTraces: SFR-002\n```\n');
    assertGap(t.current.check(), 'untraced-element', 'D-2');
  });

  test('a tilde fence hides headings too', () => {
    t.current.write('design.md', `${t.current.read('design.md')}\n~~~\n### D-9 Fenced\n~~~\n`);
    assertPasses(t.current.check());
  });

  test('a level four heading is not an element', () => {
    t.current.write('design.md', `${t.current.read('design.md')}\n#### D-9 Not an element\n`);
    assertPasses(t.current.check());
  });

  test('a traces line after the next heading belongs to that heading', () => {
    t.current.edit('design.md', 'Traces: SFR-002\n', '\n## Interlude\n\nTraces: SFR-002\n');
    assertGap(t.current.check(), 'untraced-element', 'D-2');
  });
});

describe('MatrixAgainstRegister: AC-2, REQ-10, the matrix is checked against the register and the design document', () => {
  const t = withCase();

  test('a matrix row for an id not in the register is unknown', () => {
    t.current.edit('trace.md', '| SFR-001 |', '| SFR-900 |');
    const result = t.current.check();
    assertGap(result, 'unknown-requirement', 'SFR-900');
    assertGap(result, 'uncovered', 'SFR-001');
  });

  test('a matrix row for a row marked not a design requirement is flagged', () => {
    t.current.write('trace.md', `${t.current.read('trace.md').replace(/\n+$/, '')}\n| R-1 | rfp-sample.pdf p.3 | Past performance | 30 points | D-1 | Inspection | n/a | open |\n`);
    assertGap(t.current.check(), 'not-design-requirement', 'R-1');
  });

  test('a matrix row naming an element that does not trace back is a mismatch', () => {
    t.current.edit('trace.md', '| Must | D-3 | Inspection |', '| Must | D-3, D-4 | Inspection |');
    assertGap(t.current.check(), 'mismatch', 'SER-001', 'D-4');
  });

  test('an element tracing a requirement whose row omits it is a mismatch', () => {
    t.current.edit('design.md', 'Traces: SER-001', 'Traces: SER-001, SFR-002');
    assertGap(t.current.check(), 'mismatch', 'SFR-002', 'D-3');
  });

  test('an element tracing a requirement marked not covered is a mismatch', () => {
    t.current.edit('design.md', 'Traces: SER-001', 'Traces: SER-001, COR-001');
    assertGap(t.current.check(), 'mismatch', 'COR-001', 'D-3');
  });

  test('a matrix row naming an added element is a mismatch', () => {
    t.current.edit('trace.md', '| Must | D-3 | Inspection |', '| Must | D-3, D-5 | Inspection |');
    assertGap(t.current.check(), 'mismatch', 'SER-001', 'D-5');
  });

  test('a missing row is reported once, not as a mismatch too', () => {
    t.current.dropLine('trace.md', '| SFR-002 |');
    assertOnlyKinds(t.current.check(), 'uncovered');
  });

  test('a method outside the four is a gap', () => {
    t.current.edit('trace.md', '| D-2 | Test |', '| D-2 | Review |');
    assertGap(t.current.check(), 'bad-method', 'SFR-002', 'Review');
  });

  test('methods are case sensitive', () => {
    t.current.edit('trace.md', '| D-2 | Test |', '| D-2 | test |');
    assertGap(t.current.check(), 'bad-method', 'SFR-002');
  });

  test('two methods may be listed', () => {
    t.current.edit('trace.md', '| D-2 | Test |', '| D-2 | Test, Inspection |');
    assertPasses(t.current.check());
  });

  test('an empty method is a gap on a covered row only', () => {
    t.current.edit('trace.md', '| D-2 | Test |', '| D-2 |  |');
    assertGap(t.current.check(), 'bad-method', 'SFR-002');
    t.current.edit('trace.md', '| D-2 |  |', '| D-2 | Test |');
    t.current.edit('trace.md', 'outside this design | Inspection |', 'outside this design |  |');
    assertPasses(t.current.check());
  });

  test('a not design row without a reason is a gap', () => {
    t.current.edit('requirements.md', '| no | evaluation-only: point-rated criterion for choosing the bidder |', '| no |  |');
    assertGap(t.current.check(), 'missing-reason', 'R-1');
  });

  test('a design row needs no reason', () => {
    assert.match(t.current.read('requirements.md'), /\| yes \| \|\n/);
    assertPasses(t.current.check());
  });

  test('an escaped pipe stays inside its cell', () => {
    t.current.edit('requirements.md', 'search the catalog by title, author or ISBN.', 'search by title \\| author or ISBN.');
    t.current.edit('trace.md', 'Search the catalog by title, author or ISBN', 'Search by title \\| author');
    assertPasses(t.current.check());
  });

  test('crlf files are read the same', () => {
    for (const name of FILES) t.current.write(name, t.current.read(name).replaceAll('\n', '\r\n'));
    assertPasses(t.current.check());
  });

  test('text around the table is ignored', () => {
    t.current.write('trace.md', `Notes before.\n\n${t.current.read('trace.md')}\nNotes after | with a pipe.\n`);
    assertPasses(t.current.check());
  });

  test('row order and status text do not matter', () => {
    const lines = linesOf(t.current.read('trace.md'));
    t.current.write('trace.md', `${[...lines.slice(0, 6), ...lines.slice(6).reverse()].join('\n').replaceAll('designed', 'anything')}\n`);
    assertPasses(t.current.check());
  });
});

describe('DuplicateId: AC-2, ids are unique in the register, in design.md and in the matrix', () => {
  const t = withCase();

  test('a repeated register id is a gap', () => {
    t.current.edit('requirements.md', '| SFR-002 | no |', '| SFR-001 | no |');
    const result = t.current.check();
    assertGap(result, 'duplicate-id', 'SFR-001');
    assert.ok(result.stdout.split('\n').find((line) => line.includes(' duplicate-id '))!.includes('requirements.md'));
  });

  test('a repeated element id is a gap', () => {
    t.current.edit('design.md', '### D-2 Reservation service', '### D-1 Reservation service');
    assertGap(t.current.check(), 'duplicate-id', 'D-1');
  });

  test('a repeated matrix row is a gap', () => {
    const text = t.current.read('trace.md');
    const row = linesOf(text).find((line) => line.startsWith('| SFR-001 |'))!;
    t.current.write('trace.md', `${text.replace(/\n+$/, '')}\n${row}\n`);
    const result = t.current.check();
    assertGap(result, 'duplicate-id', 'SFR-001');
    assert.ok(result.stdout.split('\n').find((line) => line.includes(' duplicate-id '))!.includes('trace.md'));
  });

  test('ids are compared as written, so case differs', () => {
    t.current.edit('requirements.md', '| SFR-002 | no |', '| sfr-001 | no |');
    assert.ok(!t.current.check().stdout.includes(' duplicate-id '));
  });

  test('the duplicate line is the second occurrence', () => {
    t.current.edit('requirements.md', '| SFR-002 | no |', '| SFR-001 | no |');
    const second = linesOf(t.current.read('requirements.md')).flatMap((line, n) => (line.startsWith('| SFR-001 |') ? [n + 1] : []))[1];
    assert.ok(t.current.check().stdout.includes(`requirements.md:${second} duplicate-id`));
  });
});

describe('Output: the text and JSON outputs of a failing run', () => {
  const t = withCase();
  beforeEach(() => t.current.dropLine('trace.md', '| SFR-002 |'));

  test('each gap line is file, line, kind, then a message', () => {
    const lines = t.current.check().stdout.split('\n').filter((line) => line.includes(' uncovered '));
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /^requirements\.md:\d+ uncovered .*SFR-002/);
  });

  test('the summary line counts the gaps', () => {
    const last = linesOf(t.current.check().stdout).at(-1)!;
    assert.match(last, /^trace-check: .*\b1 gap\b/);
  });

  test('json lists the gaps', () => {
    const result = t.current.check('--json');
    assert.equal(result.code, 1);
    const data = JSON.parse(result.stdout);
    assert.equal(data.failed, true);
    assert.deepEqual(data.gaps.map((gap: { kind: string }) => gap.kind), ['uncovered']);
    const gap = data.gaps[0];
    assert.deepEqual([gap.file, gap.id], ['requirements.md', 'SFR-002']);
    assert.ok(Number.isInteger(gap.line));
    assert.ok(gap.message);
  });

  test('gaps are listed in file then line order', () => {
    t.current.edit('design.md', '## Decisions', '### D-6 Mail notices\n\n## Decisions');
    t.current.edit('trace.md', '| Must | D-1 | Test | A search', '| Must | D-9 | Test | A search');
    const keys = t.current.check().stdout.split('\n').filter((line) => /^\S+\.md:\d+ /.test(line))
      .map((line) => line.split(' ')[0]!.split(':') as [string, string]).map(([name, line]) => [name, Number(line)] as const);
    const sorted = [...keys].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
    assert.deepEqual(keys, sorted);
  });

  test('many gaps are all reported in one run', () => {
    t.current.edit('design.md', '## Decisions', '### D-6 Mail notices\n\n## Decisions');
    t.current.edit('trace.md', '| D-4 | Demonstration |', '| D-8 | Demonstration |');
    const result = t.current.check();
    for (const kind of ['uncovered', 'untraced-element', 'unknown-element']) assert.ok(result.stdout.includes(` ${kind} `), kind);
    assert.equal(result.code, 1);
  });
});

describe('BadInput: AC-2, REQ-10, bad input exits 2 with the reason on stderr, nothing on stdout, and writes nothing', () => {
  const t = withCase();

  test('no folder exits 2', () => {
    assertRefused(run([]));
  });

  test('two folders exit 2', () => {
    assertRefused(run([t.current.docs.dir, t.current.docs.dir]));
  });

  test('an unknown flag exits 2', () => {
    assertRefused(t.current.check('--bogus'));
  });

  test('a folder that does not exist exits 2', () => {
    assertRefused(t.current.checkFolder(t.current.sandbox.path('absent')), 'absent');
  });

  test('a file in place of the folder exits 2', () => {
    assertRefused(t.current.checkFolder(t.current.docs.path('trace.md')));
  });

  for (const name of FILES) {
    test(`a missing ${name} exits 2 and is named`, () => {
      t.current.docs.remove(name);
      assertRefused(t.current.check(), name);
    });
  }

  test('a register with the wrong header exits 2', () => {
    t.current.edit('requirements.md', '| id | generated |', '| id | made |');
    assertRefused(t.current.check(), 'requirements.md', 'generated');
  });

  test('a register with columns in another order exits 2', () => {
    t.current.edit('requirements.md', '| category | priority |', '| priority | category |');
    assertRefused(t.current.check(), 'requirements.md');
  });

  test('a matrix with a missing column exits 2', () => {
    t.current.edit('trace.md', ' | acceptance |', '');
    assertRefused(t.current.check(), 'trace.md');
  });

  test('header names are read without regard to case or spacing', () => {
    t.current.edit('trace.md', '| requirement id | source |', '|  Requirement ID |   Source |');
    assertPasses(t.current.check());
  });

  test('a file with no table exits 2', () => {
    t.current.write('trace.md', '# Matrix\n\nNothing yet.\n');
    assertRefused(t.current.check(), 'trace.md');
  });

  test('a table without a separator line exits 2', () => {
    const text = t.current.read('trace.md');
    t.current.write('trace.md', `${linesOf(text).filter((line) => !line.startsWith('| ---')).join('\n')}\n`);
    assertRefused(t.current.check(), 'trace.md');
  });

  test('a row with too few cells exits 2 and names its line', () => {
    t.current.edit('trace.md', '| Must | D-2 | Test | A reservation', '| Must | D-2 | A reservation');
    const row = t.current.lineOf('trace.md', '| SFR-002 |');
    assertRefused(t.current.check(), `trace.md:${row}`);
  });

  test('a row with too many cells exits 2', () => {
    t.current.edit('trace.md', '| Must | D-2 | Test |', '| Must | D-2 | Test | extra |');
    assertRefused(t.current.check(), 'trace.md');
  });

  test('a yes or no cell with another value exits 2', () => {
    t.current.edit('requirements.md', '| SFR-002 | no |', '| SFR-002 | maybe |');
    assertRefused(t.current.check(), 'requirements.md', 'generated');
    t.current.edit('requirements.md', '| SFR-002 | maybe |', '| SFR-002 | no |');
    t.current.edit('requirements.md', 'is on loan. | yes |', 'is on loan. | true |');
    assertRefused(t.current.check(), 'requirements.md', 'design requirement');
  });

  test('yes and no are read in any case', () => {
    t.current.edit('requirements.md', '| SFR-002 | no |', '| SFR-002 | NO |');
    t.current.edit('requirements.md', 'is on loan. | yes |', 'is on loan. | Yes |');
    assertPasses(t.current.check());
  });

  test('an empty id in the register exits 2', () => {
    t.current.edit('requirements.md', '| SFR-002 | no |', '|  | no |');
    assertRefused(t.current.check(), 'requirements.md');
  });

  test('an empty requirement id in the matrix exits 2', () => {
    t.current.edit('trace.md', '| SFR-002 |', '|  |');
    assertRefused(t.current.check(), 'trace.md');
  });

  test('a register with no rows exits 2', () => {
    const text = t.current.read('requirements.md');
    t.current.write('requirements.md', `${linesOf(text).filter((line) => !line.startsWith('| ') || line.startsWith('| id') || line.startsWith('| ---')).join('\n')}\n`);
    assertRefused(t.current.check(), 'requirements.md');
  });

  test('an element heading without a name exits 2', () => {
    t.current.edit('design.md', '### D-2 Reservation service', '### D-2');
    assertRefused(t.current.check(), 'design.md');
  });

  test('an element heading with a bad number exits 2', () => {
    t.current.edit('design.md', '### D-2 Reservation service', '### D-two Reservation service');
    assertRefused(t.current.check(), 'design.md');
  });

  test('a matrix with no rows is not bad input', () => {
    const text = t.current.read('trace.md');
    t.current.write('trace.md', `${linesOf(text).filter((line) => !line.startsWith('| ') || line.startsWith('| requirement id') || line.startsWith('| ---')).join('\n')}\n`);
    const result = t.current.check();
    assert.equal(result.code, 1);
    assert.equal(result.stdout.split(' uncovered ').length - 1, 6);
  });

  test('a design with no elements is not bad input', () => {
    t.current.write('design.md', '# Design\n\nNothing yet.\n');
    const result = t.current.check();
    assert.equal(result.code, 1);
    assert.ok(result.stdout.includes(' unknown-element '));
  });

  test('a refused call writes nothing', () => {
    t.current.edit('trace.md', '| requirement id |', '| wrong |');
    const before = t.current.snapshot();
    t.current.check();
    t.current.check('--bogus');
    t.current.checkFolder(t.current.sandbox.path('absent'));
    assert.deepEqual(t.current.snapshot(), before);
  });

  test('a failing check writes nothing', () => {
    t.current.dropLine('trace.md', '| SFR-002 |');
    const before = t.current.snapshot();
    t.current.check();
    t.current.check('--json');
    assert.deepEqual(t.current.snapshot(), before);
  });
});

describe('CommandLine: the script started as a process, the way a user runs it', () => {
  const t = withCase();

  test('a passing check prints the summary on stdout, nothing on stderr, and exits 0', () => {
    const result = t.current.spawn();
    assert.deepEqual([result.code, result.stderr], [0, '']);
    assert.match(result.stdout, /^trace-check: 6 design requirements \(8 in the register\), 5 design elements, 0 gaps\n$/);
  });

  test('a failing check exits 1 with the gaps on stdout', () => {
    t.current.dropLine('trace.md', '| SFR-002 |');
    const result = t.current.spawn();
    assert.equal(result.code, 1);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^requirements\.md:\d+ uncovered /m);
  });

  test('bad input exits 2 with nothing on stdout', () => {
    for (const args of [[], [t.current.docs.dir, t.current.docs.dir], [t.current.docs.dir, '--bogus'], [t.current.sandbox.path('absent')]]) {
      assertRefused(t.current.spawn(args));
    }
    assert.match(t.current.spawn([]).stderr, /^trace-check: usage: trace-check\.mts <folder> \[--json\]\n$/);
  });

  test('json output on stdout is one line', () => {
    const result = t.current.spawn([t.current.docs.dir, '--json']);
    assert.equal(result.code, 0);
    assert.equal(result.stdout.split('\n').length, 2);
    assert.equal(JSON.parse(result.stdout).summary.gaps, 0);
  });

  test('a symlink to the script still runs it', () => {
    const link = t.current.sandbox.path('link-check.mts');
    symlinkSync(SCRIPT, link);
    const result = spawnScript(link, [t.current.docs.dir], { cwd: t.current.root });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.ok(result.stdout.includes('0 gaps'));
  });

  test('importing the script from a process whose argv[1] is not a file throws nothing and prints nothing', () => {
    const result = importWithBadEntry(SCRIPT);
    assert.deepEqual([result.code, result.stdout, result.stderr], [0, 'imported\n', '']);
  });

  test('importing the script runs nothing and prints nothing', () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `import ${JSON.stringify(SCRIPT)}`], { encoding: 'utf8' });
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, '', '']);
  });
});

describe('OneTable: Review 1 B2, a file holds one table; a second table or rows after the first one ends are bad input, not rows that are silently dropped', () => {
  const t = withCase();
  const FRONT_MATTER = '---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n';
  // Review 2 R1: a line that starts with `|` is a table line. When it does not also end with `|` the row is
  // malformed, and it must not end the table quietly: the file is refused with the line, wherever it stands.
  const OPEN_ROW = '| SFR-009 | no | f.pdf | p.3 | Functional | Must | A must-have function. | yes | see SFR-001';

  test('rows after a blank line are refused with the file and line', () => {
    t.current.write('trace.md', `${t.current.read('trace.md')}\n| FAKE-001 | s | summary | Must | D-1 | Test | a | open |\n`);
    assertRefused(t.current.check(), `trace.md:${t.current.lineOf('trace.md', '| FAKE-001 |')}`);
  });

  test('a second table is refused and names its first line', () => {
    t.current.write('requirements.md', `${t.current.read('requirements.md')}\nA second table.\n\n| id | note |\n| --- | --- |\n| X | Y |\n`);
    assertRefused(t.current.check(), `requirements.md:${t.current.lineOf('requirements.md', '| id | note |')}`);
  });

  test('a row cut off from the table by a blank line is refused (the reviewer case: one blank line in the middle drops every row after it)', () => {
    t.current.write('trace.md', t.current.read('trace.md').replace('| SER-001 |', () => '\n| SER-001 |'));
    assertRefused(t.current.check(), `trace.md:${t.current.lineOf('trace.md', '| SER-001 |')}`);
  });

  for (const fence of ['```', '~~~~']) {
    test(`a table inside a ${fence} fence after the first table is ignored`, () => {
      t.current.write('trace.md', `${t.current.read('trace.md')}\nExample:\n\n${fence}\n| a | b |\n| - | - |\n${fence}\n`);
      assertPasses(t.current.check());
    });
  }

  test('a table inside a fence before the first table is ignored', () => {
    t.current.write('trace.md', `\`\`\`\n| a | b |\n| - | - |\n\`\`\`\n\n${t.current.read('trace.md')}`);
    assertPasses(t.current.check());
  });

  test('text after the table that is not a row is still ignored', () => {
    t.current.write('trace.md', `${t.current.read('trace.md')}\nNote | one pipe\nA line with | in the middle |\n`);
    assertPasses(t.current.check());
  });

  test('a register row without its closing pipe after the table is refused (the reviewer repro: it used to end the table, drop the row and exit 0 with 0 gaps)', () => {
    t.current.write('requirements.md', `${t.current.read('requirements.md').replace(/\n+$/, '')}\n${OPEN_ROW}\n`);
    assertRefused(t.current.check(), `requirements.md:${t.current.lineOf('requirements.md', 'SFR-009')}`);
  });

  test('a matrix row without its closing pipe after a blank line is refused', () => {
    t.current.write('trace.md', `${t.current.read('trace.md')}\n| SFR-009 | s | x | Must | D-1 | Test | a | open\n`);
    assertRefused(t.current.check(), `trace.md:${t.current.lineOf('trace.md', 'SFR-009')}`);
  });

  test('a row in the middle of the table without its closing pipe is refused', () => {
    const lines = linesOf(t.current.read('trace.md'));
    const row = lines.findIndex((line) => line.includes('| SFR-002 |'));
    lines[row] = lines[row]!.trimEnd().replace(/\|+$/, '').trimEnd();
    t.current.write('trace.md', `${lines.join('\n')}\n`);
    assertRefused(t.current.check(), `trace.md:${row + 1}`);
  });

  test('a line that starts with a pipe before the table is refused', () => {
    t.current.write('trace.md', `| a note, not a row\n\n${t.current.read('trace.md')}`);
    assertRefused(t.current.check(), 'trace.md:1');
  });

  test('a row that ends with an escaped pipe is not closed', () => {
    t.current.write('trace.md', `${t.current.read('trace.md')}| a | b \\|\n`);
    assertRefused(t.current.check(), `trace.md:${linesOf(t.current.read('trace.md')).length}`);
  });

  test('an unclosed line inside a fence is ignored', () => {
    t.current.write('trace.md', `${t.current.read('trace.md')}\n\`\`\`\n| open\n\`\`\`\n`);
    assertPasses(t.current.check());
  });

  test('the front matter of the register is not a table', () => {
    t.current.write('requirements.md', FRONT_MATTER + t.current.read('requirements.md'));
    const result = t.current.check();
    assert.deepEqual([result.code, result.stderr], [0, ''], result.stdout);
  });

  test('front matter and a second table together are still refused', () => {
    t.current.write('requirements.md', `${FRONT_MATTER}${t.current.read('requirements.md')}\n| id | note |\n| --- | --- |\n| X | Y |\n`);
    assertRefused(t.current.check(), 'requirements.md:');
  });

  test('the table and a clean file with one table still pass and write nothing', () => {
    const before = t.current.snapshot();
    assertPasses(t.current.check());
    assert.deepEqual(t.current.snapshot(), before);
  });
});

describe('LinearRead: Review 1 N1, a line with a long run of spaces must not be read in quadratic time', () => {
  // The patterns are tested with a time limit, not a timing comparison: the old heading pattern needs about 40
  // seconds for the size used here (0.67 s for 40,000 spaces, and the work grows with the square), the linear one a
  // few milliseconds, so the 10 second limit separates them by a wide margin on any machine. The check runs
  // in-process, so a regression shows as a failed time assertion. A regex that never finishes blocks the process:
  // scripts/run-tests stops a test file after its per-file timeout (120 s by default), a direct `node --test` run
  // has no timeout.
  const t = withCase();
  const SPACES = 300000;
  const LIMIT_MS = 10000;

  function checkWithinLimit(label: string): RunResult {
    const started = performance.now();
    const result = t.current.check();
    const elapsed = performance.now() - started;
    assert.ok(elapsed < LIMIT_MS, `${label}: no answer in ${LIMIT_MS} ms for a line with ${SPACES} spaces (took ${Math.round(elapsed)} ms)`);
    return result;
  }

  test('a heading with a long run of inner spaces is read in linear time', () => {
    t.current.write('design.md', t.current.read('design.md').replace('### D-1 Catalog search service', () => `### D-1 a${' '.repeat(SPACES)}b`));
    const result = checkWithinLimit('heading');
    assert.ok([0, 1].includes(result.code), result.stderr);
    assert.equal(result.stderr, '');
  });

  test('a heading with trailing spaces keeps its name without them', () => {
    // The name loses its trailing blanks: the id is what the other files use.
    t.current.write('design.md', t.current.read('design.md').replace('### D-1 Catalog search service', '### D-1 Catalog search service \t  '));
    const result = t.current.check('--json');
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });

  test('a heading of only spaces after the id is still bad input', () => {
    t.current.write('design.md', t.current.read('design.md').replace('### D-1 Catalog search service', `### D-1 ${' '.repeat(50)}`));
    assertRefused(t.current.check(), 'design.md:');
  });

  test('a traces line with spaces then a line separator is read in linear time', () => {
    const line = `Traces:${' '.repeat(SPACES)}x\u2028y`;
    t.current.write('design.md', t.current.read('design.md').replace('Traces: SFR-001, PER-001', () => line));
    assert.ok([0, 1].includes(checkWithinLimit('Traces:').code));
  });

  test('an added line with spaces then a line separator is read in linear time', () => {
    const line = `added:${' '.repeat(SPACES)}x\u2028y`;
    t.current.write('design.md', t.current.read('design.md').replace('Traces: SFR-001, PER-001', () => line));
    assert.ok([0, 1].includes(checkWithinLimit('added:').code));
  });

  test('a not covered cell with spaces then a line separator is read in linear time', () => {
    t.current.write('trace.md', t.current.read('trace.md').replace('not covered: hosting', () => `not covered:${' '.repeat(SPACES)}x\u2028y hosting`));
    assert.ok([0, 1].includes(checkWithinLimit('not covered cell').code));
  });
});

/** The table text with the closing pipe taken off the one row that holds `containing`. */
function openTheRowOf(text: string, containing: string): string {
  const lines = linesOf(text);
  const index = lines.findIndex((line) => line.includes(containing));
  lines[index] = lines[index]!.trimEnd().replace(/\|+$/, '').trimEnd();
  return `${lines.join('\n')}\n`;
}

const NEW_ROW = '| SFR-009 | s | x | Must | D-1 | Test | a | open |';
const OPEN_ROW = '| SFR-009 | s | x | Must | D-1 | Test | a | open';
// Tables that depart from the form: the check and `xlsx.py write` must both refuse each (exit 2). Each entry maps
// the text of a valid trace.md to the text of a malformed one.
const MALFORMED_TABLES: Record<string, (text: string) => string> = {
  'unclosed row right after the table': (text) => `${text}${OPEN_ROW}\n`,
  'unclosed row after a blank line': (text) => `${text}\n${OPEN_ROW}\n`,
  'unclosed row in the middle': (text) => openTheRowOf(text, '| SFR-002 |'),
  'unclosed row before the table': (text) => `| a note, not a row\n\n${text}`,
  'row that ends with an escaped pipe': (text) => `${text}| a | b \\|\n`,
  'a lone pipe after the table': (text) => `${text}|\n`,
  'closed row after a blank line': (text) => `${text}\n${NEW_ROW}\n`,
  'second table': (text) => `${text}\nMore.\n\n| id | note |\n| --- | --- |\n| X | Y |\n`,
};
// Tables both must accept: text around the table, anything in fenced code, a front matter block.
const WELL_FORMED_TABLES: Record<string, (text: string) => string> = {
  'the table alone': (text) => text,
  'prose with a pipe that does not start with one': (text) => `${text}\nNote | one pipe\nEnds with a pipe |\n`,
  'an unclosed row inside a fence': (text) => `${text}\n\`\`\`\n| open\n\`\`\`\n`,
  'a second table inside a fence': (text) => `${text}\n~~~\n| a | b |\n| - | - |\n~~~\n`,
  'front matter above': (text) => `---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n${text}`,
};

describe('Agreement: Review 2 R1, trace-check and `xlsx.py write` read a table the same way: what one refuses the other refuses, so a row cannot be exported that the check never saw', () => {
  // SPEC-20261214-arch-pack AC-2, AC-3 (REQ-9, REQ-12). xlsx.py stays a Python script, so it is run as a process.
  const t = withCase();
  const python = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  const skip = python.error ? 'python3 is not installed' : false;

  function exportTable(): RunResult {
    const result = spawnSync('python3', ['-I', XLSX_SCRIPT, 'write', t.current.docs.path('trace.md'), t.current.sandbox.path('out.xlsx'), '--csv'], {
      encoding: 'utf8', cwd: t.current.root,
    });
    return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
  }

  test('both refuse every malformed table', { skip }, () => {
    const valid = t.current.read('trace.md');
    for (const [label, make] of Object.entries(MALFORMED_TABLES)) {
      t.current.write('trace.md', make(valid));
      const check = t.current.check();
      const exported = exportTable();
      assert.deepEqual([check.code, check.stdout], [2, ''], `${label}: trace-check: ${check.stderr}`);
      assert.match(check.stderr, /trace\.md:\d+/, label);
      assert.equal(exported.code, 2, `${label}: xlsx.py write: ${exported.stderr}`);
      assert.match(exported.stderr, /trace\.md:\d+|trace\.md.*:\d+/, label);
      assert.ok(!existsSync(t.current.sandbox.path('out.csv')), `${label}: a refused table writes no file`);
    }
  });

  test('both name the same line', { skip }, () => {
    const valid = t.current.read('trace.md');
    for (const [label, make] of Object.entries(MALFORMED_TABLES)) {
      t.current.write('trace.md', make(valid));
      const check = t.current.check();
      const exported = exportTable();
      const line = /trace\.md:(\d+)/.exec(check.stderr)![1];
      assert.match(exported.stderr, new RegExp(`trace\\.md:${line}\\b`), `${label}: ${check.stderr} / ${exported.stderr}`);
    }
  });

  test('both accept every well-formed table', { skip }, () => {
    const valid = t.current.read('trace.md');
    for (const [label, make] of Object.entries(WELL_FORMED_TABLES)) {
      t.current.write('trace.md', make(valid));
      const check = t.current.check();
      const exported = exportTable();
      assert.equal(check.code, 0, `${label}: trace-check: ${check.stdout}${check.stderr}`);
      assert.equal(exported.code, 0, `${label}: xlsx.py write: ${exported.stderr}`);
      assert.ok(existsSync(t.current.sandbox.path('out.csv')), `${label}: the export wrote no file`);
      rmSync(t.current.sandbox.path('out.csv'));
    }
  });
});

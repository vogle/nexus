// Tests for the idea pack's brief check: skills/nexus-idea/scripts/brief-check.mts.
// SPEC-20261215-idea-pack, AC-2 (REQ-9, REQ-10, REQ-11).
//
// The script reads brief.md and evidence.md from the folder it is given. Each test copies the samples from
// tests/fixtures/idea into folders of its own, edits them there and checks them in-process (`run`), so no test
// depends on another and nothing is written in the repository. A few tests start the script as a process: those are
// the ones about the command line.
// Run: node --test tests/brief-check.test.mts

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';

import { run } from '../skills/nexus-idea/scripts/brief-check.mts';
import {
  assertRefused, importWithBadEntry, Docs, FIXTURES, headerOf, importedModules, linesOf, REPO, Sandbox, spawnScript, subtest, type RunResult,
} from './helpers/checks.mts';

const SCRIPT = join(REPO, 'skills', 'nexus-idea', 'scripts', 'brief-check.mts');
const TEMPLATE = join(REPO, 'skills', 'nexus-idea', 'references', 'brief-template.md');
const FIXTURE = join(FIXTURES, 'idea');
const ALLOWED_IMPORTS = new Set(['node:fs', 'node:path', 'node:process', 'node:url']);
const SECTIONS = [
  'Bottom line', 'Problem', 'Target user and wedge', 'Status quo', 'Premises', 'Evidence for',
  'Counter-evidence', 'Judgements', 'Open questions', 'Riskiest assumption and test', 'For the design',
];
const COLUMNS = ['id', 'claim', 'kind', 'source', 'tier', 'date', 'confidence', 'question'];
const KINDS = ['fact', 'estimate', 'assumption', 'opinion'];
const CONFIDENCES = ['established', 'likely', 'emerging', 'contested', 'speculative'];
const TERMS = ['almost no chance', 'very unlikely', 'unlikely', 'roughly even chance', 'likely', 'very likely', 'almost certain'];
const HEDGES = ['probably', 'maybe', 'might', 'perhaps', 'possibly', 'could well', 'most likely', 'highly likely'];
const GAP_KINDS = [
  'front-matter', 'premises-unconfirmed', 'bad-heading', 'missing-section', 'section-order', 'duplicate-section',
  'extra-section', 'empty-section', 'bad-bottom-line', 'no-premises', 'bad-premise', 'bad-question',
  'duplicate-id', 'unknown-question', 'unknown-evidence', 'bad-citation', 'uncited-claim', 'open-question',
  'answer-mismatch', 'bad-evidence-id', 'empty-claim', 'bad-kind', 'bad-source', 'fact-no-source',
  'estimate-no-arithmetic', 'bad-tier', 'bad-date', 'bad-confidence', 'tier-confidence', 'established-support',
  'stale',
];
const CHECK_COMMAND = 'node "${CLAUDE_SKILL_DIR}/scripts/brief-check.mts" <ideas_dir>/<id>';
const BOTTOM = 'Continue — 2026-12-16. Test: 5 of 10 team leads we contact agree to a paid two-week pilot by 2027-01-31; fewer than 2 means Kill.';
const P1 = '- P-1 (user): Remote teams skip standups when meetings run long.';
const Q1 = '- Q-1: How many remote teams of 5 to 20 people run a daily standup? — answered [E-1] [E-2] [E-3] [E-10]';
const GAP_LINE = /^(\S+\.md):(\d+): ([a-z-]+): (.+)$/;

type GapLine = [file: string, line: number, kind: string, message: string];
type RowOptions = { eid?: string; claim?: string; kind?: string; source?: string; tier?: string; date?: string; confidence?: string; question?: string };

/** The cells of the first table header in a Markdown file. */
function headerCells(path: string): string[] {
  for (const line of linesOf(readFileSync(path, 'utf8'))) {
    if (line.startsWith('|')) return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  }
  return [];
}

function headingsOf(path: string): string[] {
  return linesOf(readFileSync(path, 'utf8')).filter((line) => line.startsWith('## ')).map((line) => line.slice(3).trim());
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class Case {
  readonly sandbox = new Sandbox();
  folder: Docs;

  constructor() {
    this.folder = Docs.fromFixture(this.sandbox.path('ideas', 'sample'), join(FIXTURE, 'sample'));
  }

  get root(): string {
    return this.sandbox.root;
  }

  useReviewed(): void {
    this.folder = Docs.fromFixture(this.sandbox.path('ideas', 'reviewed'), join(FIXTURE, 'reviewed'));
  }

  read(name = 'brief.md'): string {
    return this.folder.read(name);
  }

  write(name: string, text: string): void {
    this.folder.write(name, text);
  }

  edit(name: string, old: string, replacement: string): void {
    this.folder.edit(name, old, replacement);
  }

  lineOf(needle: string, name = 'brief.md'): number {
    return this.folder.lineOf(name, needle);
  }

  /** The text of a `## name` section of the brief, heading included. */
  section(name: string): string {
    const match = new RegExp(`^## ${escapeRegExp(name)}\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, 'm').exec(this.read());
    assert.ok(match, name);
    return match[0];
  }

  dropSection(name: string): void {
    this.write('brief.md', this.read().replace(this.section(name), () => ''));
  }

  /** Sets one cell of an evidence row (the sample rows hold no escaped pipe). */
  setCell(eid: string, column: string, value: string): void {
    const lines = this.read('evidence.md').split('\n');
    const n = lines.findIndex((line) => line.startsWith(`| ${eid} |`));
    assert.notEqual(n, -1, `no row ${eid}`);
    const cells = lines[n]!.trim().slice(1, -1).split('|').map((cell) => cell.trim());
    cells[COLUMNS.indexOf(column)] = value;
    lines[n] = `| ${cells.join(' | ')} |`;
    this.write('evidence.md', lines.join('\n'));
  }

  addRow(options: RowOptions = {}): void {
    const { eid = 'E-11', claim = 'Another claim', kind = 'fact', source = 'https://other.example.org/page', tier = '2',
      date = '2026-10', confidence = 'likely', question = 'Q-1' } = options;
    const cells = [eid, claim, kind, source, tier, date, confidence, question];
    this.write('evidence.md', `${this.read('evidence.md').replace(/\n+$/, '')}\n| ${cells.join(' | ')} |\n`);
  }

  runCheck(...args: string[]): RunResult {
    return run([this.folder.dir, '--today', '2026-12-15', ...args]);
  }

  runCheckOn(folder: string, ...args: string[]): RunResult {
    return run([folder, '--today', '2026-12-15', ...args]);
  }

  runCheckNoToday(...args: string[]): RunResult {
    return run([this.folder.dir, ...args]);
  }

  snapshot() {
    return this.sandbox.snapshot();
  }
}

function gapsOf(result: RunResult): GapLine[] {
  const found: GapLine[] = [];
  for (const line of linesOf(result.stdout)) {
    const match = GAP_LINE.exec(line);
    if (match) found.push([match[1]!, Number(match[2]), match[3]!, match[4]!]);
  }
  return found;
}

function assertGap(result: RunResult, kind: string, needles: string[] = [], where: { file?: string; line?: number } = {}): GapLine[] {
  assert.equal(result.code, 1, result.stdout + result.stderr);
  const found = gapsOf(result).filter((g) => g[2] === kind && (where.file === undefined || g[0] === where.file) && (where.line === undefined || g[1] === where.line));
  assert.ok(found.length > 0, `no ${kind} line (file=${where.file}, line=${where.line}) in:\n${result.stdout}`);
  for (const needle of needles) assert.ok(found.some((g) => g[3].includes(needle)), `${JSON.stringify(needle)} not on a ${kind} line in:\n${result.stdout}`);
  return found;
}

function assertOnlyKinds(result: RunResult, ...kinds: string[]): void {
  assert.deepEqual([...new Set(gapsOf(result).map((g) => g[2]))].sort(), [...kinds].sort(), result.stdout);
}

function assertClean(result: RunResult): void {
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.deepEqual(gapsOf(result), []);
}

function notesOf(result: RunResult): string[] {
  return linesOf(result.stdout).filter((line) => line.startsWith('note: ')).map((line) => line.slice('note: '.length));
}

function withCase(): { current: Case } {
  const holder = { current: undefined as unknown as Case };
  beforeEach(() => {
    holder.current = new Case();
  });
  afterEach(() => holder.current.sandbox.cleanup());
  return holder;
}

describe('FormatDocumentation: the formats are documented in the script header and in references/brief-template.md; the samples follow', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const head: string[] = [];
  for (const line of linesOf(source).slice(1)) {
    if (!line.startsWith('//')) break;
    head.push(line);
  }
  const header = head.join('\n');
  const template = readFileSync(TEMPLATE, 'utf8');

  test('script imports only node:fs, path, process and url', () => {
    const imported = importedModules(source);
    assert.ok(imported.size > 0, 'the script imports nothing, so it reads nothing');
    for (const name of imported) assert.ok(ALLOWED_IMPORTS.has(name), `${name} is not an allowed import`);
  });

  test('script has no write or network call', () => {
    for (const word of ['writeFile', 'appendFile', 'mkdir', 'unlink', 'rename', 'fetch(', 'node:http', 'node:net', 'child_process', 'XMLHttpRequest', 'WebSocket']) {
      assert.ok(!source.includes(word), `the script holds ${word}`);
    }
  });

  test('header names every gap kind', () => {
    for (const kind of GAP_KINDS) assert.ok(header.includes(`\`${kind}\``), kind);
  });

  test('header names the sections, columns, kinds and confidences', () => {
    for (const word of [...SECTIONS, ...COLUMNS, ...KINDS, ...CONFIDENCES, 'DATA GAP', '--stale-months', '--today', '--json']) assert.ok(header.includes(word), word);
  });

  test('template names every gap kind', () => {
    for (const kind of GAP_KINDS) assert.ok(template.includes(`\`${kind}\``), kind);
  });

  test('template names the sections, columns, kinds and confidences', () => {
    for (const word of [...SECTIONS, ...COLUMNS, ...KINDS, ...CONFIDENCES]) assert.ok(template.includes(word), word);
  });

  test('template names the seven probability terms and the tiers', () => {
    for (const term of TERMS) assert.ok(template.includes(`\`${term}\``), term);
    for (const tier of ['primary', 'curated secondary', 'community']) assert.ok(template.includes(tier), tier);
  });

  test('template names the data gap line and the check command', () => {
    assert.ok(template.includes('DATA GAP: <why>; closest proxy: <text>'));
    assert.ok(template.includes(CHECK_COMMAND));
  });

  test('samples follow the documented sections and columns', () => {
    for (const name of ['sample', 'reviewed']) {
      assert.deepEqual(headingsOf(join(FIXTURE, name, 'brief.md')), SECTIONS);
      assert.deepEqual(headerCells(join(FIXTURE, name, 'evidence.md')), COLUMNS);
    }
  });

  test('sample holds every question status, kind and confidence', () => {
    const brief = readFileSync(join(FIXTURE, 'sample', 'brief.md'), 'utf8');
    const evidence = readFileSync(join(FIXTURE, 'sample', 'evidence.md'), 'utf8');
    for (const word of ['— answered [E-', '— DATA GAP:', '— for the user:', 'proposal:', '(user)']) assert.ok(brief.includes(word), word);
    for (const word of [...KINDS, 'Estimate:', 'not found', '| user |', 'contested', 'speculative', 'established']) assert.ok(evidence.includes(word), word);
    assert.ok(readFileSync(join(FIXTURE, 'reviewed', 'brief.md'), 'utf8').includes('— open'));
  });
});

describe('CompleteSample: AC-2, a complete sample passes', () => {
  const t = withCase();

  test('the researched sample passes with exit 0 and no gap or note', () => {
    const result = t.current.runCheck();
    assertClean(result);
    assert.equal(result.stderr, '');
    assert.deepEqual(notesOf(result), []);
    assert.ok(result.stdout.includes('brief-check: 2 premises, 3 questions (1 answered, 1 data gap, 1 for the user, 0 open), 10 evidence rows, 0 gaps'));
  });

  test('the reviewed sample passes with an empty evidence table', () => {
    t.current.useReviewed();
    const result = t.current.runCheck();
    assertClean(result);
    assert.deepEqual(notesOf(result), []);
    assert.ok(result.stdout.includes('brief-check: 2 premises, 3 questions (0 answered, 0 data gaps, 1 for the user, 2 open), 0 evidence rows, 0 gaps'));
  });

  test('the real repository samples pass in place, started as a process', () => {
    for (const name of ['sample', 'reviewed']) {
      const result = spawnScript(SCRIPT, [join(FIXTURE, name), '--today', '2026-12-15']);
      assert.equal(result.code, 0, result.stdout + result.stderr);
    }
  });

  test('the default date is accepted', () => {
    const result = t.current.runCheckNoToday();
    assert.ok([0, 1].includes(result.code), result.stdout + result.stderr);
    assert.equal(result.stderr, '');
  });

  test('json has the documented keys', () => {
    const result = t.current.runCheck('--json');
    assert.equal(result.code, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(data), ['status', 'premises', 'questions', 'evidence_rows', 'gaps', 'notes']);
    assert.equal(data.status, 'researched');
    assert.deepEqual([data.premises, data.evidence_rows, data.gaps, data.notes], [2, 10, [], []]);
    assert.deepEqual(data.questions, { total: 3, answered: 1, data_gap: 1, for_the_user: 1, open: 0 });
  });

  test('json gaps and notes carry file, line, kind and message', () => {
    t.current.setCell('E-1', 'kind', 'rumour');
    t.current.addRow();
    const result = t.current.runCheck('--json');
    assert.equal(result.code, 1, result.stderr);
    const data = JSON.parse(result.stdout);
    const gap = data.gaps[0];
    assert.deepEqual(Object.keys(gap).sort(), ['file', 'kind', 'line', 'message']);
    assert.deepEqual([gap.file, gap.kind], ['evidence.md', 'bad-kind']);
    assert.ok(Number.isInteger(gap.line));
    assert.ok(data.notes.some((note: string) => note.includes('E-11')));
  });

  test('a run writes nothing', () => {
    const before = t.current.snapshot();
    t.current.runCheck();
    t.current.runCheck('--json');
    assert.deepEqual(t.current.snapshot(), before);
  });

  test('a crlf file and a byte order mark are read', () => {
    for (const name of ['brief.md', 'evidence.md']) {
      const text = t.current.read(name);
      writeFileSync(t.current.folder.path(name), Buffer.from(`\uFEFF${text.replaceAll('\n', '\r\n')}`, 'utf8'));
    }
    assertClean(t.current.runCheck());
  });

  test('an unclosed fence hides the rest without failing', () => {
    t.current.write('brief.md', `${t.current.read()}\n\`\`\`\n## Hidden\n- Q-9: lost\n`);
    assertClean(t.current.runCheck());
  });

  test('headings, bullets and citations in fenced code are ignored', () => {
    t.current.edit('brief.md', '## Status quo\n', '## Status quo\n\n```\n## Fake\n- Q-8: x\n[E-99]\n| broken\n```\n');
    assertClean(t.current.runCheck());
  });
});

describe('FrontMatter', () => {
  const t = withCase();

  test('a missing or bad id is a front matter gap', () => {
    const original = t.current.read();
    t.current.edit('brief.md', 'id: team-standup-bot\n', '');
    assertGap(t.current.runCheck(), 'front-matter', ['id'], { file: 'brief.md' });
    for (const bad of ['Team Bot', '-x', 'a'.repeat(65), '../x']) {
      subtest(bad, () => {
        t.current.write('brief.md', original);
        t.current.edit('brief.md', 'id: team-standup-bot', `id: ${bad}`);
        assertGap(t.current.runCheck(), 'front-matter', ['id'], { file: 'brief.md' });
      });
    }
  });

  test('a missing or unknown status is a front matter gap', () => {
    t.current.edit('brief.md', 'status: researched', 'status: finished');
    assertGap(t.current.runCheck(), 'front-matter', ['status'], { file: 'brief.md' });
    t.current.edit('brief.md', 'status: finished\n', '');
    assertGap(t.current.runCheck(), 'front-matter', ['status'], { file: 'brief.md' });
  });

  test('a premises line in another form is a front matter gap', () => {
    const forms = ['yes', '2026-12-15', 'confirmed 2026-13-40, by user', 'confirmed 2026-12-15, by Claude',
      'confirmed  2026-12-15, by user', 'confirmed 2026-12-15, by user.', 'Confirmed 2026-12-15, by user'];
    for (const bad of forms) {
      subtest(bad, () => {
        const original = t.current.read();
        t.current.edit('brief.md', 'premises: confirmed 2026-12-15, by user', `premises: ${bad}`);
        const result = t.current.runCheck();
        assertGap(result, 'front-matter', ['premises'], { file: 'brief.md' });
        assertOnlyKinds(result, 'front-matter');
        t.current.write('brief.md', original);
      });
    }
  });

  test('an approved line in another form is a front matter gap', () => {
    const forms = ['yes', '2026-12-16', '2026-13-40, by user', '2026-12-16, by Claude', '2026-12-16,  by user',
      ' 2026-12-16, by user', '2026-12-16, by user ', '2026-12-16, By user', '2026-12-16, by user.'];
    for (const bad of forms) {
      subtest(bad, () => {
        const original = t.current.read();
        t.current.edit('brief.md', 'approved: 2026-12-16, by user', `approved: ${bad}`);
        assertGap(t.current.runCheck(), 'front-matter', ['approved'], { file: 'brief.md' });
        t.current.write('brief.md', original);
      });
    }
  });

  test('a key in another case does not count', () => {
    for (const [old, replacement] of [['approved:', 'Approved:'], ['premises:', 'PREMISES:']] as const) {
      subtest(old, () => {
        const original = t.current.read();
        t.current.edit('brief.md', old, replacement);
        const result = t.current.runCheck();
        assert.equal(result.code, 1, result.stdout);
        assertGap(result, 'front-matter', [], { file: 'brief.md' });
        t.current.write('brief.md', original);
      });
    }
  });

  test('a researched brief without confirmed premises is a gap', () => {
    for (const [old, replacement] of [['premises: confirmed 2026-12-15, by user\n', ''], ['premises: confirmed 2026-12-15, by user', 'premises:']] as const) {
      subtest(replacement, () => {
        const original = t.current.read();
        t.current.edit('brief.md', old, replacement);
        const result = t.current.runCheck();
        assertGap(result, 'premises-unconfirmed', ['premises'], { file: 'brief.md' });
        assertOnlyKinds(result, 'premises-unconfirmed');
        t.current.write('brief.md', original);
      });
    }
  });

  test('unconfirmed premises in a reviewed brief are a note, not a gap', () => {
    t.current.useReviewed();
    t.current.edit('brief.md', 'premises: confirmed 2026-12-15, by user\n', '');
    const result = t.current.runCheck();
    assertClean(result);
    assert.ok(notesOf(result).some((note) => note.includes('premises') && note.includes('brief.md')));
  });

  test('a researched brief that is not approved is a note, not a gap', () => {
    t.current.edit('brief.md', 'approved: 2026-12-16, by user\n', '');
    const result = t.current.runCheck();
    assertClean(result);
    assert.ok(notesOf(result).some((note) => note.includes('approved')));
  });

  test('structural front matter faults are bad input', () => {
    const original = t.current.read();
    const cases: Record<string, string> = {
      'no block': original.split('---\n').slice(2).join('---\n'),
      unclosed: original.replace('approved: 2026-12-16, by user\n---\n', () => 'approved: 2026-12-16, by user\n'),
      'no colon': original.replace('status: researched', () => 'status researched'),
      twice: original.replace('status: researched\n', () => 'status: researched\nstatus: reviewed\n'),
    };
    for (const [label, text] of Object.entries(cases)) {
      subtest(label, () => {
        t.current.write('brief.md', text);
        assertRefused(t.current.runCheck(), 'brief.md');
      });
    }
  });
});

describe('Sections', () => {
  const t = withCase();

  test('a missing section is a gap', () => {
    for (const name of SECTIONS) {
      subtest(name, () => {
        const original = t.current.read();
        t.current.dropSection(name);
        assertGap(t.current.runCheck(), 'missing-section', [name], { file: 'brief.md' });
        t.current.write('brief.md', original);
      });
    }
  });

  test('sections out of order are a gap', () => {
    const design = t.current.section('For the design');
    t.current.write('brief.md', t.current.read().replace(design, () => '').replace('## Problem\n', () => `${design}## Problem\n`));
    const found = assertGap(t.current.runCheck(), 'section-order', ['Problem'], { file: 'brief.md' });
    assert.equal(found[0]![1], t.current.lineOf('## Problem'));
  });

  test('a section given twice is a gap on the second', () => {
    t.current.write('brief.md', `${t.current.read()}\n## Problem\n\nAgain.\n`);
    const found = assertGap(t.current.runCheck(), 'duplicate-section', ['Problem'], { file: 'brief.md' });
    assert.equal(found[0]![1], linesOf(t.current.read()).length - 2);
  });

  test('an unknown level 2 heading is a gap', () => {
    t.current.write('brief.md', `${t.current.read()}\n## Appendix\n\nNotes.\n`);
    assertGap(t.current.runCheck(), 'extra-section', ['Appendix'], { file: 'brief.md' });
  });

  test('a section with no text is a gap', () => {
    t.current.edit('brief.md', '## Status quo\n\nTeams use a recurring video call or a chat thread. Two free tools cover part of the need.\n', '## Status quo\n');
    assertGap(t.current.runCheck(), 'empty-section', ['Status quo'], { file: 'brief.md' });
  });

  test('a heading that looks like a section is a bad heading gap', () => {
    const cases: Record<string, string[]> = {
      '## Bottom line': ['## Bottom Line', '## Bottom line:', '## bottom line', '## Bottom  line', '## Bottom-line'],
      '## Premises': ['## Premise', '### Premises', '# Premises', '## PREMISES'],
      '## Open questions': ['## Open question', '## Open Questions', '## Open questions.'],
      '## For the design': ['## For the Design', '#### For the design'],
    };
    for (const [good, bads] of Object.entries(cases)) {
      for (const bad of bads) {
        subtest(bad, () => {
          const original = t.current.read();
          t.current.edit('brief.md', `${good}\n`, `${bad}\n`);
          const found = assertGap(t.current.runCheck(), 'bad-heading', [], { file: 'brief.md' });
          assert.equal(found[0]![1], t.current.lineOf(bad));
          t.current.write('brief.md', original);
        });
      }
    }
  });

  test('a lookalike heading still has its text checked', () => {
    t.current.edit('brief.md', '## Premises\n', '## Premise\n');
    t.current.edit('brief.md', P1, '- P-1 remote teams skip standups');
    const result = t.current.runCheck();
    assertGap(result, 'bad-heading', [], { file: 'brief.md' });
    assertGap(result, 'bad-premise', [], { file: 'brief.md' });
    assert.ok(!gapsOf(result).some((g) => g[2] === 'missing-section'));
  });

  test('a lookalike next to the real heading is a gap and opens nothing', () => {
    t.current.edit('brief.md', '## Status quo\n', '## Status quo\n\n### Problem\n\nAn inner note.\n');
    const result = t.current.runCheck();
    assertGap(result, 'bad-heading', ['Problem'], { file: 'brief.md' });
    assertOnlyKinds(result, 'bad-heading');
  });

  test('other level 3 headings inside a section are fine', () => {
    t.current.edit('brief.md', '## Status quo\n', '## Status quo\n\n### Free tools\n\nThey cover chat only.\n');
    assertClean(t.current.runCheck());
  });
});

describe('BottomLine', () => {
  const t = withCase();

  test('the three verdicts pass', () => {
    for (const verdict of ['Kill', 'Continue', 'Pivot']) {
      subtest(verdict, () => {
        const original = t.current.read();
        t.current.edit('brief.md', BOTTOM, BOTTOM.replace('Continue', verdict));
        assertClean(t.current.runCheck());
        t.current.write('brief.md', original);
      });
    }
  });

  test('a bottom line in another form is a gap', () => {
    const bads = [
      'Continue - 2026-12-16. Test: x', 'Continue — 2026-12-16 Test: x', 'Continue — 2026-12-16. Test:',
      'Continue — 2026-12-16. Test: ', 'Continue — 2026-13-40. Test: x', 'Continue — 16 Dec. Test: x',
      'Maybe — 2026-12-16. Test: x', 'continue — 2026-12-16. Test: x', 'Continue — 2026-12-16.',
      'Continue — 2026-12-16. Test x', 'Not decided — 2026-12-15. Test: x', 'Continue',
    ];
    for (const bad of bads) {
      subtest(bad, () => {
        const original = t.current.read();
        t.current.edit('brief.md', BOTTOM, bad);
        assertGap(t.current.runCheck(), 'bad-bottom-line', [], { file: 'brief.md', line: t.current.lineOf(bad) });
        t.current.write('brief.md', original);
      });
    }
  });

  test('the verdict is read from the first line of the section', () => {
    t.current.edit('brief.md', BOTTOM, `Some words first.\n\n${BOTTOM}`);
    assertGap(t.current.runCheck(), 'bad-bottom-line', [], { file: 'brief.md' });
  });

  test('not decided is allowed only while reviewed', () => {
    t.current.useReviewed();
    assertClean(t.current.runCheck());
    t.current.edit('brief.md', 'status: reviewed', 'status: researched');
    assertGap(t.current.runCheck(), 'bad-bottom-line', ['verdict'], { file: 'brief.md' });
  });

  test('not decided needs a date and a needs text', () => {
    t.current.useReviewed();
    for (const bad of ['Not decided — 2026-12-15. Needs:', 'Not decided — 2026-12-15.', 'Not decided — soon. Needs: x', 'Not decided — 2026-12-15 Needs: x']) {
      subtest(bad, () => {
        const original = t.current.read();
        t.current.edit('brief.md', 'Not decided — 2026-12-15. Needs: research on Q-1, Q-2', bad);
        assertGap(t.current.runCheck(), 'bad-bottom-line', [], { file: 'brief.md' });
        t.current.write('brief.md', original);
      });
    }
  });

  test('a needs text that names an unknown question is a gap', () => {
    t.current.useReviewed();
    t.current.edit('brief.md', 'Needs: research on Q-1, Q-2', 'Needs: research on Q-1, Q-7');
    assertGap(t.current.runCheck(), 'unknown-question', ['Q-7'], { file: 'brief.md' });
  });
});

describe('Premises', () => {
  const t = withCase();

  test('a premise in another form is a gap on its line', () => {
    const bads = [
      '- P-1: Remote teams skip standups.', '- P1 (user): Remote teams skip standups.',
      '- P-1 (the user): Remote teams skip standups.', '- P-1 (proposal): Remote teams skip standups.',
      '- P-1 (proposal: ): Remote teams skip standups.', '- P-1 (user) Remote teams skip standups.',
      '- P-1 (user):', '- P-0 (user): Remote teams skip standups.', '- Remote teams skip standups.',
      '- p-1 (user): Remote teams skip standups.', '- P-01 (user): Remote teams skip standups.',
    ];
    for (const bad of bads) {
      subtest(bad, () => {
        const original = t.current.read();
        t.current.edit('brief.md', P1, bad);
        assertGap(t.current.runCheck(), 'bad-premise', [], { file: 'brief.md', line: t.current.lineOf(bad) });
        t.current.write('brief.md', original);
      });
    }
  });

  test('a section with no premise is a gap', () => {
    const text = t.current.section('Premises');
    t.current.write('brief.md', t.current.read().replace(text, () => '## Premises\n\nWe have none.\n\n'));
    assertGap(t.current.runCheck(), 'no-premises', [], { file: 'brief.md' });
  });

  test('a premise id used twice is a gap on the second', () => {
    t.current.edit('brief.md', '- P-2 (proposal:', '- P-1 (proposal:');
    const found = assertGap(t.current.runCheck(), 'duplicate-id', ['P-1'], { file: 'brief.md' });
    assert.equal(found[0]![1], t.current.lineOf('- P-1 (proposal:'));
  });

  test('a premise may continue on the next line', () => {
    t.current.edit('brief.md', P1, `${P1.slice(0, -12)}\n  meetings run long.`);
    assertClean(t.current.runCheck());
  });

  test('both premise forms are counted', () => {
    assert.equal(JSON.parse(t.current.runCheck('--json').stdout).premises, 2);
  });
});

describe('Questions', () => {
  const t = withCase();

  test('a question in another form is a gap on its line', () => {
    const bads = [
      '- Q-1: How many? answered [E-1]', '- Q-1 How many? — answered [E-1]', '- Q-1: How many? — answered',
      '- Q-1: How many? — answered [E-1] and more', '- Q-1: How many? — answered E-1',
      '- Q-1: How many? — DATA GAP: no source', '- Q-1: How many? — DATA GAP: ; closest proxy: x',
      '- Q-1: How many? — DATA GAP:   ; closest proxy: x',
      '- Q-1: How many? — DATA GAP: why; closest proxy:', '- Q-1: How many? — for the user:',
      '- Q-1: How many? — for the user', '- Q-1: How many? — done', '- Q-1: How many? — Open',
      '- Q-0: How many? — open', '- Q-1: — open', '- How many? — open',
    ];
    for (const bad of bads) {
      subtest(bad, () => {
        const original = t.current.read();
        t.current.edit('brief.md', Q1, bad);
        assertGap(t.current.runCheck(), 'bad-question', [], { file: 'brief.md', line: t.current.lineOf(bad) });
        t.current.write('brief.md', original);
      });
    }
  });

  test('a question that holds a dash is split at its status', () => {
    t.current.edit('brief.md', Q1, Q1.replace('How many remote teams', 'How many — roughly — remote teams'));
    const result = t.current.runCheck('--json');
    assert.equal(result.code, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).questions.answered, 1);
  });

  test('a question id used twice is a gap on the second', () => {
    t.current.edit('brief.md', '- Q-3: Would', '- Q-1: Would');
    const found = assertGap(t.current.runCheck(), 'duplicate-id', ['Q-1'], { file: 'brief.md' });
    assert.equal(found[0]![1], t.current.lineOf('- Q-1: Would'));
  });

  test('an open question is a gap in a researched brief', () => {
    t.current.edit('brief.md', '— for the user: ask five team leads whether they would try a two-week pilot', '— open');
    const found = assertGap(t.current.runCheck(), 'open-question', ['Q-3'], { file: 'brief.md' });
    assert.equal(found[0]![1], t.current.lineOf('- Q-3:'));
  });

  test('open questions are fine in a reviewed brief', () => {
    t.current.useReviewed();
    assertClean(t.current.runCheck());
  });

  test('answered by an unknown evidence id is a gap', () => {
    t.current.edit('brief.md', 'answered [E-1] [E-2] [E-3] [E-10]', 'answered [E-1] [E-2] [E-3] [E-33]');
    assertGap(t.current.runCheck(), 'unknown-evidence', ['E-33'], { file: 'brief.md', line: t.current.lineOf('- Q-1:') });
  });

  test('a proxy that cites an unknown evidence id is a gap', () => {
    t.current.edit('brief.md', 'meeting tools [E-5]', 'meeting tools [E-55]');
    assertGap(t.current.runCheck(), 'unknown-evidence', ['E-55'], { file: 'brief.md' });
  });

  test('an answer citing a row for another question is a gap', () => {
    t.current.edit('brief.md', 'answered [E-1] [E-2] [E-3] [E-10]', 'answered [E-1] [E-2] [E-3] [E-5]');
    assertGap(t.current.runCheck(), 'answer-mismatch', ['E-5', 'Q-1'], { file: 'brief.md', line: t.current.lineOf('- Q-1:') });
  });

  test('the counts of each status are in the summary', () => {
    t.current.edit('brief.md', '— for the user: ask five team leads whether they would try a two-week pilot', '— answered [E-1]');
    assert.ok(t.current.runCheck().stdout.includes('3 questions (2 answered, 1 data gap, 0 for the user, 0 open)'));
  });

  test('a for the user line may cite evidence', () => {
    t.current.edit('brief.md', 'ask five team leads whether they would try a two-week pilot', 'ask five team leads, see [E-4]');
    assertClean(t.current.runCheck());
  });
});

describe('Citations', () => {
  const t = withCase();

  test('an unknown evidence id in a section is a gap on its line', () => {
    t.current.edit('brief.md', 'That makes roughly 15,600 teams in the first market [E-3]', 'That makes roughly 15,600 teams in the first market [E-3] [E-12]');
    const found = assertGap(t.current.runCheck(), 'unknown-evidence', ['E-12'], { file: 'brief.md' });
    assert.equal(found[0]![1], t.current.lineOf('first market'));
  });

  test('a citation in another form is a gap', () => {
    for (const bad of ['[E1]', '[e-1]', '[E-01]', '[E-1, E-2]', '[E 1]', '[E-0]', '[E-1x]']) {
      subtest(bad, () => {
        const original = t.current.read();
        t.current.edit('brief.md', 'in the first market [E-3]', `in the first market [E-3] ${bad}`);
        assertGap(t.current.runCheck(), 'bad-citation', [], { file: 'brief.md', line: t.current.lineOf('first market') });
        t.current.write('brief.md', original);
      });
    }
  });

  test('an ordinary bracket or link is not a citation', () => {
    t.current.edit('brief.md', 'in the first market [E-3]', 'in the first market [E-3] [E-mail](https://example.org)');
    assertClean(t.current.runCheck());
  });

  test('a claim bullet with no citation is a gap in a researched brief', () => {
    const bullets = ['- That makes roughly 15,600 teams in the first market [E-3]',
      '- Community posts say free tools already cover standups [E-6] (contested)',
      '- It is likely that some of the first ten contacts would try a paid pilot [E-4]'];
    for (const bullet of bullets) {
      subtest(bullet, () => {
        const original = t.current.read();
        const bare = bullet.replace(/ \[E-\d+\]/g, '');
        t.current.edit('brief.md', bullet, bare);
        assertGap(t.current.runCheck(), 'uncited-claim', [], { file: 'brief.md', line: t.current.lineOf(bare) });
        t.current.write('brief.md', original);
      });
    }
  });

  test('a citation on a continuation line counts', () => {
    t.current.edit('brief.md', 'first market [E-3]', 'first market\n  [E-3]');
    assertClean(t.current.runCheck());
  });

  test('uncited bullets are fine in a reviewed brief', () => {
    t.current.useReviewed();
    t.current.edit('brief.md', 'None yet: research has not run.\n\n## Counter-evidence', '- Teams already skip standups.\n\n## Counter-evidence');
    assertClean(t.current.runCheck());
  });

  test('a fact row that nothing cites is a note, not a gap', () => {
    t.current.addRow();
    const result = t.current.runCheck();
    assertClean(result);
    const notes = notesOf(result).filter((n) => n.includes('E-11'));
    assert.equal(notes.length, 1, result.stdout);
    assert.ok(notes[0]!.includes('evidence.md:'));
  });

  test('a contested row cited outside counter-evidence is a note', () => {
    t.current.addRow({ confidence: 'contested', tier: '3', source: 'https://forum.example.com/thread/other' });
    t.current.edit('brief.md', 'in the first market [E-3]', 'in the first market [E-3] [E-11]');
    const result = t.current.runCheck();
    assertClean(result);
    assert.ok(notesOf(result).some((n) => n.includes('E-11') && n.includes('Counter-evidence')), result.stdout);
  });

  test('a hedge word in the judgements is a note, not a gap', () => {
    for (const word of HEDGES) {
      subtest(word, () => {
        const original = t.current.read();
        t.current.edit('brief.md', 'It is likely that some', `It is ${word} true that some`);
        const result = t.current.runCheck();
        assertClean(result);
        assert.ok(notesOf(result).some((n) => n.includes(word) && n.includes('brief.md')), result.stdout);
        t.current.write('brief.md', original);
      });
    }
  });

  test('the seven probability terms raise no note', () => {
    const bullets = TERMS.map((term) => `- It is ${term} that the pilot starts [E-4]\n`).join('');
    t.current.edit('brief.md', '- It is likely that some of the first ten contacts would try a paid pilot [E-4]\n', bullets);
    const result = t.current.runCheck();
    assertClean(result);
    assert.deepEqual(notesOf(result), []);
  });

  test('a hedge word outside the judgements is not noted', () => {
    t.current.edit('brief.md', 'nobody notices until a task slips.', 'nobody probably notices until a task slips.');
    assert.deepEqual(notesOf(t.current.runCheck()), []);
  });
});

describe('EvidenceTable', () => {
  const t = withCase();

  test('a missing evidence file or brief is bad input', () => {
    rmSync(t.current.folder.path('evidence.md'));
    assertRefused(t.current.runCheck(), 'evidence.md');
    rmSync(t.current.folder.path('brief.md'));
    assertRefused(t.current.runCheck(), 'brief.md');
  });

  test('a missing folder or a folder in place of a file is bad input', () => {
    assertRefused(t.current.runCheckOn(t.current.sandbox.path('nowhere')));
    rmSync(t.current.folder.path('evidence.md'));
    mkdirSync(t.current.folder.path('evidence.md'));
    assertRefused(t.current.runCheck(), 'evidence.md');
  });

  test('a file over 5 MiB is bad input', () => {
    for (const name of ['brief.md', 'evidence.md']) {
      subtest(name, () => {
        const original = t.current.read(name);
        t.current.write(name, original + 'x'.repeat(5 * 1024 * 1024 + 1));
        assertRefused(t.current.runCheck(), '5 MiB');
        t.current.write(name, original);
      });
    }
  });

  test('a file with no table is bad input', () => {
    t.current.write('evidence.md', '# Evidence\n\nNothing yet.\n');
    assertRefused(t.current.runCheck(), 'evidence.md', 'table');
  });

  test('a header other than the columns is bad input', () => {
    const edits: [string, string][] = [['| id | claim |', '| id | text |'], ['| confidence | question |', '| question | confidence |'], [' | question |\n| ---', ' |\n| ---']];
    for (const [old, replacement] of edits) {
      subtest(replacement, () => {
        const original = t.current.read('evidence.md');
        t.current.edit('evidence.md', old, replacement);
        assertRefused(t.current.runCheck(), 'header');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a header with no separator line is bad input', () => {
    t.current.edit('evidence.md', '| --- | --- | --- | --- | --- | --- | --- | --- |\n', '');
    assertRefused(t.current.runCheck(), 'separator');
  });

  test('a row with another number of cells is bad input', () => {
    t.current.edit('evidence.md', '| fact | user | | 2026-12-15 |', '| fact | user | 2026-12-15 |');
    assertRefused(t.current.runCheck(), 'cells');
  });

  test('a second table or a row after a blank line is bad input', () => {
    t.current.write('evidence.md', `${t.current.read('evidence.md')}\n| a | b |\n| - | - |\n| 1 | 2 |\n`);
    assertRefused(t.current.runCheck(), 'evidence.md');
    t.current.write('evidence.md', t.current.read('evidence.md').replace('| E-8 |', () => '\n| E-8 |'));
    assertRefused(t.current.runCheck(), 'evidence.md');
  });

  test('a line that starts with a pipe and does not end with one is bad input', () => {
    const cases: [string, string][] = [['inside', '| E-9 | broken row | fact | user | | 2026-12 | likely | Q-1\n'],
      ['outside', '\nSome text\n| not closed\n'], ['escaped', '\n| ends escaped \\|\n']];
    for (const [where, text] of cases) {
      subtest(where, () => {
        const original = t.current.read('evidence.md');
        t.current.write('evidence.md', original + text);
        assertRefused(t.current.runCheck(), 'evidence.md');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('an open pipe line in the brief is bad input but not inside a fence', () => {
    t.current.edit('brief.md', '## Status quo\n', '## Status quo\n\n| open row\n');
    assertRefused(t.current.runCheck(), 'brief.md');
    t.current.edit('brief.md', '| open row\n', '```\n| open row\n```\n');
    assertClean(t.current.runCheck());
  });

  test('a pipe inside a cell is written with a backslash', () => {
    t.current.setCell('E-1', 'claim', 'About 41% run a daily standup \\| or a chat thread');
    assertClean(t.current.runCheck());
  });

  test('header matching ignores case and spacing', () => {
    t.current.edit('evidence.md', '| id | claim | kind |', '|  ID  |  Claim  |  KIND |');
    assertClean(t.current.runCheck());
  });
});

describe('EvidenceRow', () => {
  const t = withCase();

  function assertRowGap(kind: string, eid: string, ...needles: string[]): void {
    const found = assertGap(t.current.runCheck(), kind, needles, { file: 'evidence.md' });
    assert.ok(found.map((g) => g[1]).includes(t.current.lineOf(`| ${eid} |`, 'evidence.md')), `no ${kind} on the row of ${eid}`);
  }

  test('an evidence id in another form is a gap', () => {
    for (const bad of ['E1', 'e-1', 'E-01', 'E-0', 'F-1', '']) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-8', 'id', bad);
        const found = assertGap(t.current.runCheck(), 'bad-evidence-id', [], { file: 'evidence.md' });
        assert.equal(found[0]![1], t.current.lineOf('2024 vendor survey', 'evidence.md'));
        t.current.write('evidence.md', original);
      });
    }
  });

  test('an evidence id used twice is a gap on the second', () => {
    t.current.setCell('E-8', 'id', 'E-7');
    const found = assertGap(t.current.runCheck(), 'duplicate-id', ['E-7'], { file: 'evidence.md' });
    assert.equal(found[0]![1], t.current.lineOf('2024 vendor survey', 'evidence.md'));
  });

  test('an empty claim is a gap', () => {
    t.current.setCell('E-1', 'claim', '');
    assertRowGap('empty-claim', 'E-1');
  });

  test('a kind that is not listed is a gap', () => {
    for (const bad of ['rumour', 'Fact', '']) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-5', 'kind', bad);
        assertRowGap('bad-kind', 'E-5');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a source in another form is a gap', () => {
    const bads = ['see the report', 'ftp://files.example.org/a.pdf', 'https://', 'http://exa mple.org/a', '',
      '[report](https://example.org/a)', 'User', 'Not found', 'https://me:secret@example.org/a', 'www.example.org/report'];
    for (const bad of bads) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-5', 'source', bad);
        assertRowGap('bad-source', 'E-5');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('an http and an https url are both fine', () => {
    t.current.setCell('E-5', 'source', 'http://pricing.example.org/meeting-tools?plan=team#prices');
    assertClean(t.current.runCheck());
  });

  test('a fact needs a url or user', () => {
    for (const source of ['Estimate: 2 × 3', 'not found']) {
      subtest(source, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-1', 'source', source);
        t.current.setCell('E-1', 'tier', '');
        t.current.setCell('E-1', 'confidence', 'likely');
        assertRowGap('fact-no-source', 'E-1');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a fact with user as its source passes', () => {
    assert.ok(t.current.read('evidence.md').includes('| fact | user |'));
    assertClean(t.current.runCheck());
  });

  test('not found is allowed for an assumption and for a data gap question', () => {
    assert.ok(t.current.read('evidence.md').includes('| assumption | not found |'));
    t.current.setCell('E-7', 'kind', 'fact');
    assertClean(t.current.runCheck());
    t.current.setCell('E-7', 'question', 'Q-1');
    assertRowGap('fact-no-source', 'E-7');
  });

  test('not found on an opinion or an estimate outside a data gap is a gap', () => {
    for (const kind of ['opinion', 'estimate']) {
      subtest(kind, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-7', 'kind', kind);
        t.current.setCell('E-7', 'question', 'Q-1');
        assertRowGap('bad-source', 'E-7');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('an estimate needs the estimate form and arithmetic', () => {
    t.current.setCell('E-3', 'source', 'https://example.org/a');
    t.current.setCell('E-3', 'tier', '2');
    assertRowGap('bad-source', 'E-3', 'Estimate:');
    t.current.setCell('E-3', 'source', 'Estimate: about a third of them');
    t.current.setCell('E-3', 'tier', '');
    assertRowGap('estimate-no-arithmetic', 'E-3');
    t.current.setCell('E-3', 'source', 'Estimate:');
    assertRowGap('estimate-no-arithmetic', 'E-3');
  });

  test('each arithmetic operator between numbers is accepted', () => {
    const texts = ['38,000 × 41%', '38000 * 0.41', '38000 x 0.41', '38000x0.41', '38,000 / 4', '38 + 4', '38 - 4',
      '38000 = 15580', '40,000 × 10% × 5', '(1 + 2) * 3', '40,000 companies × 10% remote × 5% likely buyers'];
    for (const text of texts) {
      subtest(text, () => {
        t.current.setCell('E-3', 'source', `Estimate: ${text}`);
        assertClean(t.current.runCheck());
      });
    }
  });

  test('numbers without an operator are not arithmetic', () => {
    for (const text of ['38,000 companies 41 percent', 'a box 4 times', 'many companies', '40-5 companies']) {
      subtest(text, () => {
        t.current.setCell('E-3', 'source', `Estimate: ${text}`);
        assertRowGap('estimate-no-arithmetic', 'E-3');
      });
    }
  });

  test('a date or a year range is not arithmetic', () => {
    for (const text of ['based on data from 2026-03', 'from the 2024-2026 survey', 'data of 2026-03-15', 'the 2026/03 survey']) {
      subtest(text, () => {
        t.current.setCell('E-3', 'source', `Estimate: ${text}`);
        assertRowGap('estimate-no-arithmetic', 'E-3');
      });
    }
  });

  test('a date next to real arithmetic still passes', () => {
    for (const text of ['2026-03 users × 5', 'from the 2024-2026 survey: 40 - 5', '2026-03 count / 4']) {
      subtest(text, () => {
        t.current.setCell('E-3', 'source', `Estimate: ${text}`);
        assertClean(t.current.runCheck());
      });
    }
  });

  test('a url needs a tier and other sources have none', () => {
    t.current.setCell('E-5', 'tier', '');
    assertRowGap('bad-tier', 'E-5');
    t.current.setCell('E-5', 'tier', '4');
    assertRowGap('bad-tier', 'E-5');
    t.current.setCell('E-5', 'tier', '2');
    for (const eid of ['E-4', 'E-3', 'E-7']) {
      subtest(eid, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell(eid, 'tier', '1');
        assertRowGap('bad-tier', eid);
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a date in another form is a gap', () => {
    for (const bad of ['', '26-01', '2026-13', '2026-02-30', '2026/03', 'March 2026', '2026-3', '2026-12-15T10:00', '0900']) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-5', 'date', bad);
        assertRowGap('bad-date', 'E-5');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a year, a month and a day are all dates', () => {
    for (const good of ['2026', '2026-03', '2026-03-31', '2024-02-29']) {
      subtest(good, () => {
        t.current.setCell('E-5', 'date', good);
        assert.ok(!gapsOf(t.current.runCheck()).some((g) => g[2] === 'bad-date'));
      });
    }
  });

  test('a date after today is a gap', () => {
    for (const bad of ['2027', '2027-01', '2026-12-16']) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-5', 'date', bad);
        assertRowGap('bad-date', 'E-5', 'future');
        t.current.write('evidence.md', original);
      });
    }
    t.current.setCell('E-5', 'date', '2026-12');
    assertClean(t.current.runCheck());
  });

  test('a confidence that is not listed is a gap', () => {
    for (const bad of ['certain', 'Likely', '']) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-5', 'confidence', bad);
        assertRowGap('bad-confidence', 'E-5');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a question cell that names nothing in the brief is a gap', () => {
    for (const bad of ['Q-9', 'P-9']) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-5', 'question', bad);
        assertRowGap('unknown-question', 'E-5', bad);
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a question cell in another form is a gap', () => {
    for (const bad of ['', 'X-1', 'Q1', 'Q-0', 'q-1', 'Q-1, Q-2']) {
      subtest(bad, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-5', 'question', bad);
        assertRowGap('bad-question', 'E-5');
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a premise or a question may be the question of a row', () => {
    t.current.setCell('E-5', 'question', 'P-1');
    assertClean(t.current.runCheck());
    t.current.setCell('E-5', 'question', 'Q-3');
    assertClean(t.current.runCheck());
  });
});

describe('ConfidenceRules', () => {
  const t = withCase();
  const rowLine = (eid: string) => t.current.lineOf(`| ${eid} |`, 'evidence.md');

  test('a tier 3 row cannot be established or likely', () => {
    for (const confidence of ['established', 'likely']) {
      subtest(confidence, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-6', 'confidence', confidence);
        const found = assertGap(t.current.runCheck(), 'tier-confidence', ['tier 3'], { file: 'evidence.md' });
        assert.equal(found[0]![1], rowLine('E-6'));
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a tier 3 row may be emerging, contested or speculative', () => {
    for (const confidence of ['emerging', 'contested', 'speculative']) {
      subtest(confidence, () => {
        t.current.setCell('E-6', 'confidence', confidence);
        assertClean(t.current.runCheck());
      });
    }
  });

  test('an established tier 3 row is reported once', () => {
    t.current.setCell('E-6', 'confidence', 'established');
    const result = t.current.runCheck();
    assert.equal(gapsOf(result).filter((g) => g[3].includes('E-6')).length, 1, result.stdout);
  });

  test('established needs two distinct sites of tier 1 or 2', () => {
    t.current.setCell('E-2', 'source', 'https://survey.example.org/other-page');
    const result = t.current.runCheck();
    for (const eid of ['E-1', 'E-2']) assertGap(result, 'established-support', ['two'], { file: 'evidence.md', line: rowLine(eid) });
  });

  test('the www prefix does not make another site', () => {
    t.current.setCell('E-2', 'source', 'https://www.survey.example.org/other-page');
    assertGap(t.current.runCheck(), 'established-support', [], { file: 'evidence.md' });
    t.current.setCell('E-2', 'source', 'https://survey.example.org/a');
    t.current.setCell('E-1', 'source', 'https://www.survey.example.org/b');
    assertGap(t.current.runCheck(), 'established-support', [], { file: 'evidence.md' });
  });

  test('another host of the same domain is another site', () => {
    t.current.setCell('E-2', 'source', 'https://data.survey.example.org/other-page');
    assertClean(t.current.runCheck());
  });

  test('the host is compared without case and port', () => {
    t.current.setCell('E-2', 'source', 'https://SURVEY.example.org/other-page');
    assertGap(t.current.runCheck(), 'established-support', [], { file: 'evidence.md' });
  });

  test('a trailing dot on the host does not make another site', () => {
    for (const source of ['https://survey.example.org./other-page', 'https://www.survey.example.org./other-page']) {
      subtest(source, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell('E-2', 'source', source);
        assertGap(t.current.runCheck(), 'established-support', [], { file: 'evidence.md' });
        t.current.write('evidence.md', original);
      });
    }
  });

  test('an opinion on another site does not corroborate a fact', () => {
    t.current.setCell('E-2', 'kind', 'opinion');
    t.current.setCell('E-2', 'confidence', 'likely');
    assertGap(t.current.runCheck(), 'established-support', [], { file: 'evidence.md', line: rowLine('E-1') });
  });

  test('established with one source only is a gap', () => {
    t.current.setCell('E-2', 'question', 'Q-3');
    const result = t.current.runCheck();
    assertGap(result, 'established-support', [], { file: 'evidence.md', line: rowLine('E-1') });
    assertGap(result, 'established-support', [], { file: 'evidence.md', line: rowLine('E-2') });
  });

  test('tier 3 sites do not count toward established', () => {
    t.current.setCell('E-2', 'tier', '3');
    t.current.setCell('E-2', 'confidence', 'emerging');
    assertGap(t.current.runCheck(), 'established-support', [], { file: 'evidence.md', line: rowLine('E-1') });
  });

  test('a third source of the question may back a row that is not established', () => {
    t.current.setCell('E-2', 'confidence', 'likely');
    assertClean(t.current.runCheck());
  });

  test('a user row cannot be established', () => {
    t.current.setCell('E-4', 'confidence', 'established');
    assertGap(t.current.runCheck(), 'established-support', ['user'], { file: 'evidence.md', line: rowLine('E-4') });
  });

  test('an assumption or an opinion with a url cannot be established', () => {
    for (const kind of ['assumption', 'opinion']) {
      subtest(kind, () => {
        const original = t.current.read('evidence.md');
        t.current.addRow({ eid: 'E-11', kind, source: 'https://third.example.org/page', tier: '1', confidence: 'established', question: 'Q-1' });
        assertGap(t.current.runCheck(), 'established-support', [kind], { file: 'evidence.md', line: rowLine('E-11') });
        t.current.write('evidence.md', original);
      });
    }
  });

  test('a fact with a url and two sites may still be established', () => {
    t.current.addRow({ eid: 'E-11', kind: 'fact', source: 'https://third.example.org/page', tier: '1', confidence: 'established', question: 'Q-1' });
    assertClean(t.current.runCheck());
  });

  test('an estimate or an assumption cannot be established', () => {
    for (const eid of ['E-3', 'E-7']) {
      subtest(eid, () => {
        const original = t.current.read('evidence.md');
        t.current.setCell(eid, 'confidence', 'established');
        assertGap(t.current.runCheck(), 'established-support', [], { file: 'evidence.md', line: rowLine(eid) });
        t.current.write('evidence.md', original);
      });
    }
  });
});

describe('Stale', () => {
  const t = withCase();

  function staleRow(date: string, confidence = 'likely', kind = 'fact'): RunResult {
    t.current.setCell('E-5', 'kind', kind);
    t.current.setCell('E-5', 'date', date);
    t.current.setCell('E-5', 'confidence', confidence);
    return t.current.runCheck();
  }

  test('a fact older than 18 months is stale by default', () => {
    const result = staleRow('2024-05');
    const found = assertGap(result, 'stale', ['E-5', '18'], { file: 'evidence.md' });
    assert.equal(found[0]![1], t.current.lineOf('| E-5 |', 'evidence.md'));
    assertOnlyKinds(result, 'stale');
  });

  test('the boundary is the end of the period against today minus the months', () => {
    const cases: [string, boolean][] = [['2025-06-15', false], ['2025-06-14', true], ['2025-06', false], ['2025-05', true], ['2025', false], ['2024', true]];
    for (const [date, stale] of cases) {
      subtest(date, () => {
        const result = staleRow(date);
        if (stale) assertGap(result, 'stale', [], { file: 'evidence.md' });
        else assertClean(result);
      });
    }
  });

  test('the months can be changed', () => {
    staleRow('2024-05');
    assertClean(t.current.runCheck('--stale-months', '40'));
    assertGap(t.current.runCheck('--stale-months', '3'), 'stale', ['3'], { file: 'evidence.md' });
  });

  test('the date can be changed', () => {
    assertClean(t.current.runCheck());
    const later = run([t.current.folder.dir, '--today', '2028-12-15']);
    assert.equal(later.code, 1, later.stdout);
    assert.ok(later.stdout.includes('stale'));
  });

  test('a contested or speculative fact is not flagged', () => {
    assert.equal(staleRow('2024-05', 'contested').code, 0);
    assert.equal(staleRow('2024-05', 'speculative').code, 0);
  });

  test('old rows that are not facts are not flagged', () => {
    for (const kind of ['estimate', 'opinion', 'assumption']) {
      subtest(kind, () => {
        assert.ok(!gapsOf(staleRow('2024-05', 'likely', kind)).some((g) => g[2] === 'stale'));
      });
    }
  });

  test('the sample row dated 2024 is contested and so not flagged', () => {
    assert.ok(t.current.read('evidence.md').includes('| 2024-05 | contested |'));
    assertClean(t.current.runCheck());
  });
});

describe('Options', () => {
  const t = withCase();

  test('a bad call is refused with exit 2 and a reason', () => {
    const folder = t.current.folder.dir;
    const cases: string[][] = [
      [], ['--json'], [folder, folder], [folder, '--frobnicate'],
      [folder, '--stale-months'], [folder, '--stale-months', '0'],
      [folder, '--stale-months', 'abc'], [folder, '--stale-months', '-3'],
      [folder, '--stale-months', '1.5'], [folder, '--stale-months', '1201'],
      [folder, '--stale-months', '6', '--stale-months', '7'], [folder, '--today'],
      [folder, '--today', 'tomorrow'], [folder, '--today', '2026-02-30'],
      [folder, '--today', '2026-12-15', '--today', '2026-12-16'],
      [folder, '--today', '1800-01-01'],
    ];
    for (const args of cases) {
      subtest(args, () => {
        const result = run(args);
        assert.equal(result.code, 2, result.stdout + result.stderr);
        assert.equal(result.stdout, '');
        assert.notEqual(result.stderr.trim(), '');
      });
    }
  });

  test('the options may come before the folder', () => {
    const result = run(['--json', '--today', '2026-12-15', t.current.folder.dir]);
    assert.equal(result.code, 0, result.stderr);
  });
});

describe('CommandLine: the script started as a process, the way a user runs it', () => {
  const t = withCase();

  test('a passing check prints the summary on stdout, nothing on stderr, and exits 0', () => {
    const result = spawnScript(SCRIPT, [t.current.folder.dir, '--today', '2026-12-15'], { cwd: t.current.root });
    assert.deepEqual([result.code, result.stderr], [0, '']);
    assert.equal(result.stdout, 'brief-check: 2 premises, 3 questions (1 answered, 1 data gap, 1 for the user, 0 open), 10 evidence rows, 0 gaps\n');
  });

  test('a failing check exits 1 with the gaps on stdout', () => {
    t.current.setCell('E-1', 'kind', 'rumour');
    const result = spawnScript(SCRIPT, [t.current.folder.dir, '--today', '2026-12-15'], { cwd: t.current.root });
    assert.equal(result.code, 1);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^evidence\.md:\d+: bad-kind: /m);
  });

  test('bad input exits 2 with the reason on stderr and nothing on stdout', () => {
    const result = spawnScript(SCRIPT, [], { cwd: t.current.root });
    assertRefused(result, 'usage');
    assert.match(result.stderr, /^brief-check: usage: brief-check\.mts <folder> \[--stale-months N\] \[--today YYYY-MM-DD\] \[--json\]\n$/);
  });

  test('a symlink to the script and a copy of it still run', () => {
    const link = t.current.sandbox.path('link-check.mts');
    symlinkSync(SCRIPT, link);
    const copy = t.current.sandbox.path('copy-check.mts');
    copyFileSync(SCRIPT, copy);
    for (const script of [link, copy]) {
      const result = spawnScript(script, [t.current.folder.dir, '--today', '2026-12-15'], { cwd: t.current.root });
      assert.equal(result.code, 0, result.stdout + result.stderr);
    }
  });

  test('importing the script from a process whose argv[1] is not a file throws nothing and prints nothing', () => {
    const result = importWithBadEntry(SCRIPT);
    assert.deepEqual([result.code, result.stdout, result.stderr], [0, 'imported\n', '']);
  });

  test('the options may come before the folder', () => {
    const result = spawnScript(SCRIPT, ['--json', '--today', '2026-12-15', t.current.folder.dir], { cwd: t.current.root });
    assert.equal(result.code, 0, result.stderr);
  });
});

describe('HostileInput: long odd lines finish quickly, because the patterns are linear', () => {
  const t = withCase();
  const LIMIT_MS = 20000;

  function finishes(name: string, old: string, replacement: string): void {
    t.current.edit(name, old, replacement);
    const started = performance.now();
    const result = t.current.runCheck();
    const elapsed = performance.now() - started;
    assert.ok(elapsed < LIMIT_MS, `took ${Math.round(elapsed)} ms`);
    assert.ok([0, 1, 2].includes(result.code), result.stderr);
  }

  test('a question with many dashes and no status', () => {
    finishes('brief.md', Q1, `- Q-1: ${'a — '.repeat(60000)}`);
  });

  test('a line of citation openers', () => {
    finishes('brief.md', 'That makes roughly', `- ${'[E-'.repeat(50000)} That makes roughly`);
  });

  test('a premise with a long reason', () => {
    finishes('brief.md', P1, `- P-1 (proposal: ${'x'.repeat(300000)}): text`);
  });

  test('a very long heading', () => {
    finishes('brief.md', '## Status quo\n', `## ${'x'.repeat(300000)}\n`);
  });

  test('a long estimate and long cells', () => {
    finishes('evidence.md', 'Estimate: 38,000 companies × 41% = about 15,600 teams', `Estimate: ${'1 '.repeat(100000)}z`);
    t.current.setCell('E-1', 'claim', 'c'.repeat(300000));
    t.current.setCell('E-2', 'source', `https://${'a'.repeat(300000)}.example.net/x`);
    assert.ok([0, 1].includes(t.current.runCheck().code));
  });

  test('a long run of blanks after a digit', () => {
    finishes('evidence.md', 'Estimate: 38,000 companies × 41% = about 15,600 teams', `Estimate: 1${' '.repeat(300000)}z`);
  });

  test('many rows', () => {
    const rows = Array.from({ length: 5900 }, (_, i) => `| E-${i + 100} | claim ${i + 100} | opinion | user | | 2026-10 | speculative | Q-3 |\n`).join('');
    t.current.write('evidence.md', `${t.current.read('evidence.md').replace(/\n+$/, '')}\n${rows}`);
    assert.ok([0, 1].includes(t.current.runCheck().code));
  });
});

// Tests for the qa pack's plan and report check: skills/nexus-qa/scripts/report-check.mts.
// SPEC-20261215-qa-pack, AC-2 (REQ-10).
//
// The script reads plan.md (and report.md) from the folder it is given. Each test copies the sample plan and report
// from tests/fixtures/qa/sample and the evidence files from tests/fixtures/qa/sample-evidence into folders of its
// own, edits them there and checks them in-process (`run`), so no test depends on another and nothing is written in
// the repository. A few tests start the script as a process: those are the ones about the command line.
// Run: node --test tests/report-check.test.mts

import assert from 'node:assert/strict';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';

import { run } from '../skills/nexus-qa/scripts/report-check.mts';
import {
  assertRefused, importWithBadEntry, Docs, FIXTURES, headerOf, importedModules, linesOf, REPO, Sandbox, spawnScript, subtest, type RunResult,
} from './helpers/checks.mts';

const SCRIPT = join(REPO, 'skills', 'nexus-qa', 'scripts', 'report-check.mts');
const FORMATS = join(REPO, 'skills', 'nexus-qa', 'references', 'formats.md');
const FIXTURE = join(FIXTURES, 'qa');
const ALLOWED_IMPORTS = new Set(['node:fs', 'node:path', 'node:process', 'node:url']);
const REPORT_COLUMNS = ['scenario', 'result', 'tool', 'viewport', 'evidence', 'note'];
const PLAN_FIELDS = ['Traces', 'Target', 'Viewport', 'Kind', 'Risk', 'Steps', 'Expected'];
const FAILURE_FIELDS = ['Steps to reproduce', 'Expected', 'Actual', 'Evidence', 'Severity'];
const RESULTS = ['pass', 'fail', 'blocked', 'not_run'];
const RISK_KINDS = ['writes data', 'sends message', 'pays', 'deletes', 'logs in'];
const GAP_KINDS = [
  'front-matter', 'bad-heading', 'duplicate-id', 'no-scenarios', 'missing-field', 'repeated-field', 'field-order',
  'empty-field', 'bad-field-value', 'bad-steps', 'risk-step', 'unapproved', 'missing-row', 'unknown-scenario',
  'repeated-row', 'bad-result', 'missing-tool', 'bad-evidence-name', 'pass-no-evidence', 'missing-note',
  'fail-no-evidence', 'missing-failure-section', 'stray-failure', 'failure-evidence', 'missing-bug-candidate',
  'stray-bug-candidate', 'evidence-missing', 'evidence-symlink', 'bad-bug-candidate',
  'repeated-bug-candidate', 'bad-script-form', 'script-outside-debug',
];
const Q4_ROW = '| Q-4 | pass | agent-browser | desktop | | no evidence: exploratory pass, nothing looked wrong |\n';
const GAP_LINE = /^(\S+\.md):(\d+): ([a-z-]+): (.+)$/;

type GapLine = [file: string, line: number, kind: string, message: string];
type BlockOptions = { traces?: string | null; target?: string | null; viewport?: string | null; risk?: string | null;
  steps?: string | null; expected?: string | null; kind?: string | null };

/** The cells of the first table header in a Markdown file. */
function headerCells(path: string): string[] {
  for (const line of linesOf(readFileSync(path, 'utf8'))) {
    if (line.startsWith('|')) return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  }
  return [];
}

/** The field lines of one plan scenario, in the canonical order; null leaves a field out (Kind is optional). */
function scenarioBlock(options: BlockOptions = {}): string {
  const pick = <K extends keyof BlockOptions>(key: K, fallback: string | null): string | null => (key in options ? options[key]! ?? null : fallback);
  const traces = pick('traces', 'AC-1');
  const target = pick('target', 'local');
  const viewport = pick('viewport', 'desktop');
  const risk = pick('risk', 'none');
  const steps = pick('steps', '1. Open `/`.\n2. Click it.');
  const expected = pick('expected', 'It works.');
  const kind = pick('kind', null);
  const parts: string[] = [];
  for (const [label, value] of [['Traces', traces], ['Target', target], ['Viewport', viewport], ['Kind', kind], ['Risk', risk]] as const) {
    if (value !== null) parts.push(`${label}: ${value}`);
  }
  if (steps !== null) parts.push(`\nSteps:\n${steps}\n`);
  if (expected !== null) parts.push(`Expected: ${expected}`);
  return parts.join('\n');
}

class Case {
  readonly sandbox = new Sandbox();
  readonly qa: Docs;
  readonly evidence: string;

  constructor() {
    this.qa = Docs.fromFixture(this.sandbox.path('qa', 'sample'), join(FIXTURE, 'sample'));
    this.evidence = this.sandbox.path('evidence', 'sample');
    cpSync(join(FIXTURE, 'sample-evidence'), this.evidence, { recursive: true });
  }

  get root(): string {
    return this.sandbox.root;
  }

  read(name: string): string {
    return this.qa.read(name);
  }

  write(name: string, text: string): void {
    this.qa.write(name, text);
  }

  edit(name: string, old: string, replacement: string): void {
    this.qa.edit(name, old, replacement);
  }

  lineOf(name: string, needle: string): number {
    return this.qa.lineOf(name, needle);
  }

  /** Replaces the field lines and steps of scenario Q-1 in the plan with `block`. */
  replaceQ1(block: string): void {
    const text = this.read('plan.md');
    const head = '### Q-1 Guest adds an item to the cart\n\n';
    const start = text.indexOf(head) + head.length;
    const end = text.indexOf('### Q-2 ');
    this.write('plan.md', `${text.slice(0, start)}${block}\n\n${text.slice(end)}`);
  }

  runCheck(mode: string, args: string[] = [], folder: string = this.qa.dir): RunResult {
    return run([mode, folder, ...args]);
  }

  plan(...args: string[]): RunResult {
    return this.runCheck('plan', args);
  }

  report(...args: string[]): RunResult {
    return this.runCheck('report', args);
  }

  reportWithEvidence(...args: string[]): RunResult {
    return this.runCheck('report', [...args, '--evidence', this.evidence]);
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

function assertGap(result: RunResult, kind: string, needles: string[] = [], file?: string): GapLine[] {
  assert.equal(result.code, 1, result.stdout + result.stderr);
  const lines = gapsOf(result).filter((g) => g[2] === kind && (file === undefined || g[0] === file));
  assert.ok(lines.length > 0, `no ${kind} line in:\n${result.stdout}`);
  for (const needle of needles) {
    assert.ok(lines.some((g) => g[3].includes(needle)), `${JSON.stringify(needle)} not on a ${kind} line in:\n${result.stdout}`);
  }
  return lines;
}

function assertOnlyKinds(result: RunResult, ...kinds: string[]): void {
  assert.deepEqual([...new Set(gapsOf(result).map((g) => g[2]))].sort(), [...kinds].sort(), result.stdout);
}

function assertPasses(result: RunResult, extra = ''): void {
  assert.equal(result.code, 0, result.stdout + result.stderr + extra);
}

function withCase(): { current: Case } {
  const holder = { current: undefined as unknown as Case };
  beforeEach(() => {
    holder.current = new Case();
  });
  afterEach(() => holder.current.sandbox.cleanup());
  return holder;
}

describe('FormatDocumentation: the formats are documented in the script header and in references/formats.md, and the sample follows them', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const header = headerOf(source, 140);
  const formats = readFileSync(FORMATS, 'utf8');

  test('script imports only node:fs, path, process and url', () => {
    const imported = importedModules(source);
    assert.ok(imported.size > 0, 'the script imports nothing, so it reads nothing');
    for (const name of imported) assert.ok(ALLOWED_IMPORTS.has(name), `${name} is not an allowed import`);
  });

  test('script has no write or network call', () => {
    for (const word of ['writeFile', 'appendFile', 'mkdir', 'unlink', 'rename', 'fetch(', 'http', 'child_process']) {
      assert.ok(!source.includes(word), `the script holds ${word}`);
    }
  });

  test('header names every gap kind', () => {
    for (const kind of GAP_KINDS) assert.ok(header.includes(`\`${kind}\``), kind);
  });

  test('header names every column, field, result and risk kind', () => {
    for (const word of [...REPORT_COLUMNS, ...PLAN_FIELDS, ...FAILURE_FIELDS, ...RESULTS, ...RISK_KINDS]) assert.ok(header.includes(word), word);
  });

  test('formats reference names every gap kind', () => {
    for (const kind of GAP_KINDS) assert.ok(formats.includes(`\`${kind}\``), kind);
  });

  test('formats reference names the columns, fields and results', () => {
    for (const word of [...REPORT_COLUMNS, ...PLAN_FIELDS, ...FAILURE_FIELDS, ...RESULTS, ...RISK_KINDS]) assert.ok(formats.includes(word), word);
  });

  test('sample report header is the documented columns', () => {
    assert.deepEqual(headerCells(join(FIXTURE, 'sample', 'report.md')), REPORT_COLUMNS);
  });

  test('sample holds every result and every plan form', () => {
    const plan = readFileSync(join(FIXTURE, 'sample', 'plan.md'), 'utf8');
    const report = readFileSync(join(FIXTURE, 'sample', 'report.md'), 'utf8');
    for (const result of RESULTS.slice(0, 3)) assert.ok(report.includes(`| ${result} |`), result);
    assert.ok(report.includes('no evidence:'));
    assert.ok(plan.includes('Traces: exploratory'));
    assert.match(plan, /Viewport: \d+x\d+/);
    assert.match(plan, /Risk: \d+ (writes data|logs in)/);
  });
});

describe('CompleteSample: AC-2, a complete sample passes in both modes', () => {
  const t = withCase();

  test('plan mode passes with exit 0 and no gap line', () => {
    const result = t.current.plan();
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(gapsOf(result), []);
    assert.ok(result.stdout.includes('report-check: 4 scenarios, 0 gaps'));
  });

  test('report mode passes with the counts in the summary', () => {
    const result = t.current.report();
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(gapsOf(result), []);
    assert.ok(result.stdout.includes('report-check: 4 scenarios (2 pass, 1 fail, 1 blocked, 0 not_run), 0 gaps'));
  });

  test('report mode with the evidence folder passes', () => {
    const result = t.current.reportWithEvidence();
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.deepEqual(gapsOf(result), []);
  });

  test('the real repository sample passes in place, started as a process', () => {
    for (const [mode, extra] of [['plan', []], ['report', ['--evidence', join(FIXTURE, 'sample-evidence')]]] as const) {
      const result = spawnScript(SCRIPT, [mode, join(FIXTURE, 'sample'), ...extra]);
      assert.equal(result.code, 0, result.stdout + result.stderr);
    }
  });

  test('plan json has the documented keys', () => {
    const result = t.current.plan('--json');
    assert.equal(result.code, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(data).sort(), ['counts', 'gaps', 'mode', 'notes', 'scenarios']);
    assert.deepEqual([data.mode, data.scenarios, data.gaps, data.notes], ['plan', 4, [], []]);
    assert.equal(data.counts, null);
  });

  test('report json has the counts', () => {
    const data = JSON.parse(t.current.report('--json').stdout);
    assert.equal(data.mode, 'report');
    assert.equal(data.scenarios, 4);
    assert.deepEqual(data.counts, { pass: 2, fail: 1, blocked: 1, not_run: 0 });
    assert.deepEqual(data.gaps, []);
  });

  test('json gaps carry file, line, kind and message', () => {
    t.current.edit('report.md', '| Q-1 | pass |', '| Q-1 | maybe |');
    const result = t.current.report('--json');
    assert.equal(result.code, 1, result.stderr);
    const gap = JSON.parse(result.stdout).gaps[0];
    assert.deepEqual(Object.keys(gap).sort(), ['file', 'kind', 'line', 'message']);
    assert.deepEqual([gap.file, gap.kind], ['report.md', 'bad-result']);
    assert.ok(Number.isInteger(gap.line));
  });

  test('a run writes nothing', () => {
    const before = t.current.snapshot();
    t.current.plan();
    t.current.reportWithEvidence();
    assert.deepEqual(t.current.snapshot(), before);
  });

  test('a crlf file and a byte order mark are read', () => {
    for (const name of ['plan.md', 'report.md']) {
      const text = t.current.read(name);
      writeFileSync(t.current.qa.path(name), Buffer.from(`﻿${text.replaceAll('\n', '\r\n')}`, 'utf8'));
    }
    assert.equal(t.current.report().code, 0);
  });

  test('an unclosed fence hides the rest without failing', () => {
    t.current.write('plan.md', `${t.current.read('plan.md')}\n\`\`\`\n### Q-9 hidden\n`);
    assert.equal(t.current.plan().code, 0);
  });
});

describe('PlanFrontMatter', () => {
  const t = withCase();

  test('a missing id is a front matter gap', () => {
    t.current.edit('plan.md', 'id: checkout-smoke\n', '');
    assertGap(t.current.plan(), 'front-matter', ['id'], 'plan.md');
  });

  test('an id that is not a slug is a front matter gap', () => {
    for (const bad of ['Checkout Smoke', '-x', 'a'.repeat(65), '../x']) {
      subtest(bad, () => {
        t.current.edit('plan.md', 'id: checkout-smoke', `id: ${bad}`);
        assertGap(t.current.plan(), 'front-matter', ['id'], 'plan.md');
        t.current.edit('plan.md', `id: ${bad}`, 'id: checkout-smoke');
      });
    }
  });

  test('a missing or empty target is a front matter gap', () => {
    t.current.edit('plan.md', 'target: local\n', 'target:\n');
    assertGap(t.current.plan(), 'front-matter', ['target'], 'plan.md');
  });

  test('a missing source is a front matter gap', () => {
    t.current.edit('plan.md', 'source: docs/specs/SPEC-20261201-checkout.md\n', '');
    assertGap(t.current.plan(), 'front-matter', ['source'], 'plan.md');
  });

  test('an approved line in another form is a front matter gap', () => {
    const forms = ['yes', '2026-12-15', '2026-13-40, by user', '2026-12-15, by Claude', '15.12.2026, by user',
      ' 2026-12-15, by user', '2026-12-15,  by user', '2026-12-15 , by user', '2026-12-15, by user ',
      '2026-12-15, By user', '2026-12-15, by user.'];
    for (const bad of forms) {
      subtest(bad, () => {
        t.current.edit('plan.md', 'approved: 2026-12-15, by user', `approved: ${bad}`);
        assertGap(t.current.plan(), 'front-matter', ['approved'], 'plan.md');
        t.current.edit('plan.md', `approved: ${bad}`, 'approved: 2026-12-15, by user');
      });
    }
  });

  test('the approved key must be written exactly as approved', () => {
    for (const key of ['Approved', 'APPROVED', ' approved', 'approved ', 'approved  ']) {
      subtest(key, () => {
        const original = t.current.read('plan.md');
        t.current.write('plan.md', original.replace('approved: 2026-12-15', () => `${key}: 2026-12-15`));
        const result = t.current.report();
        assertGap(result, 'front-matter', ['approved'], 'plan.md');
        assert.notEqual(result.code, 0);
        t.current.write('plan.md', original);
      });
    }
  });

  test('an exact approved line with the sample text is accepted', () => {
    assert.match(t.current.read('plan.md'), /^approved: \d{4}-\d{2}-\d{2}, by user$/m);
    assert.equal(t.current.report().code, 0);
  });

  test('a bad approved line never counts as approved', () => {
    t.current.edit('plan.md', 'approved: 2026-12-15, by user', 'approved: 2026-12-15,  by user');
    const result = t.current.report('--json');
    assert.equal(result.code, 1);
    assert.deepEqual([...new Set(JSON.parse(result.stdout).gaps.map((g: { kind: string }) => g.kind))], ['front-matter']);
  });

  test('an unapproved plan is a note in plan mode, not a gap', () => {
    const original = t.current.read('plan.md');
    const cases: [string, string][] = [
      ['empty', original.replace('approved: 2026-12-15, by user', 'approved:')],
      ['absent', original.replace('approved: 2026-12-15, by user\n', '')],
    ];
    for (const [label, text] of cases) {
      subtest(label, () => {
        t.current.write('plan.md', text);
        const result = t.current.plan('--json');
        assert.equal(result.code, 0, result.stdout + result.stderr);
        const data = JSON.parse(result.stdout);
        assert.deepEqual(data.gaps, []);
        assert.equal(data.notes.length, 1);
        assert.ok(data.notes[0].includes('not approved'));
        assert.ok(t.current.plan().stdout.includes('not approved'));
      });
    }
  });

  test('an unapproved plan is a gap in report mode', () => {
    t.current.edit('plan.md', 'approved: 2026-12-15, by user\n', '');
    const lines = assertGap(t.current.report(), 'unapproved', ['approved'], 'plan.md');
    assert.equal(lines.length, 1);
    assertOnlyKinds(t.current.report(), 'unapproved');
  });

  test('an empty approved value is a gap in report mode', () => {
    t.current.edit('plan.md', 'approved: 2026-12-15, by user', 'approved:');
    assertGap(t.current.report(), 'unapproved', [], 'plan.md');
  });
});

describe('PlanScenario', () => {
  const t = withCase();
  const plan = (...args: string[]) => t.current.plan(...args);
  const scenarios = (result: RunResult): number => JSON.parse(result.stdout).scenarios;

  test('no scenario is a gap', () => {
    const text = t.current.read('plan.md');
    t.current.write('plan.md', text.slice(0, text.indexOf('### Q-1 ')));
    const result = plan();
    assertGap(result, 'no-scenarios', [], 'plan.md');
    assertOnlyKinds(result, 'no-scenarios');
  });

  test('a duplicate scenario id is a gap on the second heading', () => {
    t.current.edit('plan.md', '### Q-2 Guest places an order', '### Q-1 Guest places an order');
    const lines = assertGap(plan(), 'duplicate-id', ['Q-1'], 'plan.md');
    assert.equal(lines.length, 1);
    assert.ok(lines[0]![1] > 12);
  });

  test('a heading in another form is a gap', () => {
    for (const bad of ['### Q-0 Zero', '### Q-01 Padded', '### Q-1', '### Q-x Letters', '### Q-1.5 Dotted']) {
      subtest(bad, () => {
        const original = t.current.read('plan.md');
        t.current.edit('plan.md', '### Q-4 Look around the catalog', bad);
        assertGap(plan(), 'bad-heading', [], 'plan.md');
        t.current.write('plan.md', original);
      });
    }
  });

  test('a heading that looks like a scenario heading is a gap in any case', () => {
    const forms = ['### q-4 Lower case', '### Q 4 Spaced', '### Q-x Letters', '### q - 4 Spaced dash', '### Q-',
      '### Q-4Foo', '### Q -4 Dash', '### Q4 Look around', '### q4 lower'];
    for (const bad of forms) {
      subtest(bad, () => {
        const original = t.current.read('plan.md');
        t.current.edit('plan.md', '### Q-4 Look around the catalog', bad);
        assertGap(plan(), 'bad-heading', [], 'plan.md');
        assert.equal(scenarios(plan('--json')), 3);
        t.current.write('plan.md', original);
      });
    }
  });

  test('a heading that only starts with q is free text', () => {
    t.current.write('plan.md', `${t.current.read('plan.md')}\n### Quick notes\n\n### Q and A later\n\nText.\n`);
    const result = plan('--json');
    assert.equal(result.code, 0, result.stdout);
    assert.equal(scenarios(result), 4);
  });

  test('a heading inside fenced code is not a scenario', () => {
    t.current.write('plan.md', `${t.current.read('plan.md')}\n\`\`\`\n### Q-9 shown as an example\nTraces: AC-9\n\`\`\`\n`);
    const result = plan('--json');
    assert.equal(result.code, 0, result.stdout);
    assert.equal(scenarios(result), 4);
  });

  test('every missing field is a gap on the scenario heading', () => {
    const cases: Record<string, string> = {
      Traces: scenarioBlock({ traces: null }), Target: scenarioBlock({ target: null }),
      Viewport: scenarioBlock({ viewport: null }), Risk: scenarioBlock({ risk: null }),
      Steps: scenarioBlock({ steps: null }), Expected: scenarioBlock({ expected: null }),
    };
    for (const [label, block] of Object.entries(cases)) {
      subtest(label, () => {
        t.current.replaceQ1(block);
        const result = plan();
        const lines = assertGap(result, 'missing-field', [label], 'plan.md');
        assert.equal(lines.length, 1);
        assert.equal(lines[0]![1], 12);
        assertOnlyKinds(result, 'missing-field');
      });
    }
  });

  test('a repeated field is a gap on the second line', () => {
    for (const label of ['Traces', 'Target', 'Viewport', 'Risk', 'Expected']) {
      subtest(label, () => {
        const block = scenarioBlock();
        const line = linesOf(block).find((x) => x.startsWith(`${label}:`))!;
        t.current.replaceQ1(block.replace(line, () => `${line}\n${line}`));
        const lines = assertGap(plan(), 'repeated-field', [label], 'plan.md');
        assert.equal(lines.length, 1);
      });
    }
  });

  test('a repeated steps field is a gap', () => {
    t.current.replaceQ1(scenarioBlock().replace('Expected:', 'Steps:\n1. Again.\n\nExpected:'));
    assertGap(plan(), 'repeated-field', ['Steps'], 'plan.md');
  });

  test('fields in another order are a gap', () => {
    t.current.replaceQ1('Target: local\nTraces: AC-1\nViewport: desktop\nRisk: none\n\nSteps:\n1. Open it.\n\nExpected: ok');
    const result = plan();
    assertGap(result, 'field-order', ['Target'], 'plan.md');
    assertOnlyKinds(result, 'field-order');
  });

  test('field labels are read in any case', () => {
    t.current.replaceQ1('TRACES: AC-1\ntarget: local\nViewport: desktop\nRISK: none\n\nsteps:\n1. Open it.\n\nexpected: ok');
    assert.equal(plan().code, 0);
  });

  test('an empty field is a gap', () => {
    const cases: Record<string, string> = {
      Traces: scenarioBlock({ traces: '' }), Target: scenarioBlock({ target: '' }),
      Viewport: scenarioBlock({ viewport: '' }), Risk: scenarioBlock({ risk: '' }),
      Expected: scenarioBlock({ expected: '' }),
    };
    for (const [label, block] of Object.entries(cases)) {
      subtest(label, () => {
        t.current.replaceQ1(block);
        assertGap(plan(), 'empty-field', [label], 'plan.md');
      });
    }
  });

  test('expected text may follow on the next lines', () => {
    t.current.replaceQ1(`${scenarioBlock({ expected: '' }).trimEnd()}\nThe cart badge shows 1.\nThe page lists it.`);
    assert.equal(plan().code, 0);
  });

  test('traces take ids or the word exploratory', () => {
    for (const good of ['AC-1', 'AC-1, AC-2', 'REQ-2,SFR-001', 'R-12', 'exploratory']) {
      subtest(good, () => {
        t.current.replaceQ1(scenarioBlock({ traces: good }));
        assert.equal(plan().code, 0);
      });
    }
    for (const bad of ['AC1', 'AC-1 AC-2', 'exploratory, AC-1', 'AC-1,', 'see the spec', '-1', 'AC--1']) {
      subtest(bad, () => {
        t.current.replaceQ1(scenarioBlock({ traces: bad }));
        assertGap(plan(), 'bad-field-value', ['Traces'], 'plan.md');
      });
    }
  });

  test('target is one name', () => {
    for (const bad of ['two words', '-x', 'a/b', 'x'.repeat(65)]) {
      subtest(bad, () => {
        t.current.replaceQ1(scenarioBlock({ target: bad }));
        assertGap(plan(), 'bad-field-value', ['Target'], 'plan.md');
      });
    }
  });

  test('viewport is desktop, mobile or width x height', () => {
    for (const good of ['desktop', 'mobile', '390x844', '1280x800']) {
      subtest(good, () => {
        t.current.replaceQ1(scenarioBlock({ viewport: good }));
        assert.equal(plan().code, 0);
      });
    }
    for (const bad of ['tablet', '390 x 844', '390x', 'x844', '0x0', '390*844', 'Desktop2']) {
      subtest(bad, () => {
        t.current.replaceQ1(scenarioBlock({ viewport: bad }));
        assertGap(plan(), 'bad-field-value', ['Viewport'], 'plan.md');
      });
    }
  });

  test('risk takes none or step and kind pairs', () => {
    const steps = '1. a\n2. b\n3. c\n4. d';
    for (const good of ['none', '1 writes data', '2 sends message, 3 pays', '4 deletes, 4 logs in', '1 logs in']) {
      subtest(good, () => {
        t.current.replaceQ1(scenarioBlock({ risk: good, steps }));
        assert.equal(plan().code, 0);
      });
    }
    for (const bad of ['maybe', 'writes data', '1 writes', '1 writes data and pays', 'x pays', '1 pays,', 'none, 1 pays']) {
      subtest(bad, () => {
        t.current.replaceQ1(scenarioBlock({ risk: bad, steps }));
        assertGap(plan(), 'bad-field-value', ['Risk'], 'plan.md');
      });
    }
  });

  test('a risk step that is not a step is a gap', () => {
    for (const bad of ['3 pays', '0 pays', '9 deletes, 1 writes data']) {
      subtest(bad, () => {
        t.current.replaceQ1(scenarioBlock({ risk: bad, steps: '1. a\n2. b' }));
        const result = plan();
        assertGap(result, 'risk-step', [], 'plan.md');
        assertOnlyKinds(result, 'risk-step');
      });
    }
  });

  test('steps must be a numbered list from 1', () => {
    const cases: Record<string, string> = {
      none: scenarioBlock({ steps: '' }),
      bullets: scenarioBlock({ steps: '- one\n- two' }),
      'from 2': scenarioBlock({ steps: '2. one\n3. two' }),
      gap: scenarioBlock({ steps: '1. one\n3. two' }),
      repeat: scenarioBlock({ steps: '1. one\n1. two' }),
      prose: scenarioBlock({ steps: 'Open the page and click.' }),
      'on the label line': scenarioBlock().replace('Steps:', 'Steps: 1. open it'),
    };
    for (const [label, block] of Object.entries(cases)) {
      subtest(label, () => {
        t.current.replaceQ1(block);
        assertGap(plan(), 'bad-steps', [], 'plan.md');
      });
    }
  });

  test('text between the steps that is not an item is a gap of its own', () => {
    t.current.replaceQ1(scenarioBlock({ steps: '1. one\nstray text\n2. two' }));
    const result = plan();
    const lines = assertGap(result, 'bad-steps', ['stray text'], 'plan.md');
    assert.equal(lines.length, 1);
    assertOnlyKinds(result, 'bad-steps');
  });

  test('kind is optional and takes flow or debug', () => {
    for (const good of [null, 'flow', 'debug']) {
      subtest(good, () => {
        t.current.replaceQ1(scenarioBlock({ kind: good }));
        const result = plan();
        assert.equal(result.code, 0, result.stdout);
      });
    }
  });

  test('a kind line without the field is not a missing field', () => {
    t.current.replaceQ1(scenarioBlock({ kind: null }));
    assert.ok(!plan().stdout.includes('Kind'));
  });

  test('a kind value in another form is a gap', () => {
    for (const bad of ['Flow', 'DEBUG', 'e2e', 'debug, flow', 'debug flow', 'flow.']) {
      subtest(bad, () => {
        t.current.replaceQ1(scenarioBlock({ kind: bad }));
        const result = plan();
        assertGap(result, 'bad-field-value', ['Kind'], 'plan.md');
        assertOnlyKinds(result, 'bad-field-value');
      });
    }
  });

  test('an empty kind is a gap', () => {
    t.current.replaceQ1(scenarioBlock({ kind: '' }));
    assertGap(plan(), 'empty-field', ['Kind'], 'plan.md');
  });

  test('a repeated kind is a gap on the second line', () => {
    t.current.replaceQ1(scenarioBlock({ kind: 'debug' }).replace('Kind: debug', 'Kind: debug\nKind: flow'));
    const lines = assertGap(plan(), 'repeated-field', ['Kind'], 'plan.md');
    assert.equal(lines.length, 1);
  });

  test('kind out of order is a gap', () => {
    const afterRisk = 'Traces: AC-1\nTarget: local\nViewport: desktop\nRisk: none\nKind: debug';
    const beforeTraces = 'Kind: debug\nTraces: AC-1\nTarget: local\nViewport: desktop\nRisk: none';
    const beforeViewport = 'Traces: AC-1\nTarget: local\nKind: debug\nViewport: desktop\nRisk: none';
    for (const [label, head] of [['after Risk', afterRisk], ['before Traces', beforeTraces], ['before Viewport', beforeViewport]] as const) {
      subtest(label, () => {
        t.current.replaceQ1(`${head}\n\nSteps:\n1. Open it.\n\nExpected: ok`);
        const result = plan();
        assertGap(result, 'field-order', [], 'plan.md');
        assertOnlyKinds(result, 'field-order');
      });
    }
  });

  test('kind sits between viewport and risk', () => {
    t.current.replaceQ1('Traces: AC-1\nTarget: local\nViewport: desktop\nkind: debug\nRisk: none\n\nSteps:\n1. Open it.\n\nExpected: ok');
    assert.equal(plan().code, 0);
  });

  test('a debug step may hold a script in an inline code span', () => {
    const steps = '1. Open `/cart`.\n'
      + "2. Run `js: document.querySelectorAll('.item').length` and note the number.\n"
      + '3. Run ``js: window.__errors.length`` and `js: location.pathname`.\n'
      + '4. Click it.';
    t.current.replaceQ1(scenarioBlock({ kind: 'debug', steps }));
    const result = plan('--json');
    assert.equal(result.code, 0, result.stdout);
    assert.equal(scenarios(result), 4);
  });

  test('a fenced block in the steps that holds a script is a gap', () => {
    const forms = ['```js\n   js: window.__errors\n   ```', '```javascript\n   window.__errors\n   ```',
      '```JS\n   x\n   ```', '```js title="x"\n   x\n   ```', '~~~js\n   x\n   ~~~',
      '```\n   js: window.__errors\n   ```', '```text\n   js: window.__errors\n   ```',
      '```{.js}\n   x\n   ```'];
    for (const kind of ['debug', 'flow', null]) {
      for (const form of forms) {
        subtest([kind, form], () => {
          const steps = `1. Open \`/cart\`.\n2. Run this in the page:\n   ${form}\n3. Click it.`;
          t.current.replaceQ1(scenarioBlock({ kind, steps }));
          const result = plan();
          const lines = assertGap(result, 'bad-script-form', ['js:'], 'plan.md');
          assert.equal(lines.length, 1);
          assert.equal(lines[0]![1], t.current.lineOf('plan.md', `   ${form.split('\n')[0]}`));
          assertOnlyKinds(result, 'bad-script-form');
        });
      }
    }
  });

  test('a fenced block in the steps that holds no script is fine', () => {
    const forms = ['```text\n   Expected: not a field\n   ### Q-9 not a scenario\n   ```',
      '```json\n   {"js": 1}\n   ```', '```\n   some js: text here\n   ```', '~~~\n   x\n   ~~~'];
    for (const form of forms) {
      subtest(form, () => {
        const steps = `1. Open \`/cart\`.\n2. Type this:\n   ${form}\n3. Click it.`;
        t.current.replaceQ1(scenarioBlock({ kind: 'debug', steps }));
        const result = plan('--json');
        assert.equal(result.code, 0, result.stdout);
        assert.equal(scenarios(result), 4);
      });
    }
  });

  test('a js fenced block outside the steps is not read as a script form gap', () => {
    t.current.replaceQ1(scenarioBlock({ kind: 'debug', expected: 'It works.\n```js\nwindow.x\n```' }));
    assert.equal(plan().code, 0);
    t.current.write('plan.md', t.current.read('plan.md').replace('Four scenarios', () => '```js\njs: x\n```\nFour scenarios'));
    assert.equal(plan().code, 0);
  });

  test('a steps label under a free heading is not a scenario steps field', () => {
    t.current.write('plan.md', `${t.current.read('plan.md')}\n### Notes\n\nSteps:\n\`\`\`js\nx\n\`\`\`\n\n## Other\n\nSteps:\n\`\`\`js\ny\n\`\`\`\n`);
    assert.equal(plan().code, 0);
  });

  test('a fence with an info string inside a fence does not close it', () => {
    t.current.write('plan.md', `${t.current.read('plan.md')}\n\`\`\`\n\`\`\`js\n### Q-9 hidden\n\`\`\`\n`);
    const result = plan('--json');
    assert.equal(result.code, 0, result.stdout);
    assert.equal(scenarios(result), 4);
  });

  test('a script fenced block in a later scenario is named by its scenario', () => {
    t.current.edit('plan.md', '1. Open `/cart` with one item in it.', '1. Open it.\n   ```js\n   x\n   ```');
    const lines = assertGap(plan(), 'bad-script-form', ['Q-2'], 'plan.md');
    assert.equal(lines.length, 1);
  });

  test('an inline script outside a debug scenario is a gap', () => {
    const steps = '1. Open `/cart`.\n2. Run `js: window.__errors.length`.\n3. Run `js: location.href`.';
    for (const kind of [null, 'flow', 'Debug', 'x']) {
      subtest(kind, () => {
        t.current.replaceQ1(scenarioBlock({ kind, steps }));
        const lines = assertGap(plan(), 'script-outside-debug', ['Q-1'], 'plan.md');
        assert.equal(lines.length, 1);
        assert.equal(lines[0]![1], t.current.lineOf('plan.md', '`js: window.__errors.length`'));
      });
    }
  });

  test('an inline script in the expected text of a flow scenario is a gap', () => {
    t.current.replaceQ1(scenarioBlock({ expected: 'The count in `js: document.title` is 1.' }));
    assertGap(plan(), 'script-outside-debug', [], 'plan.md');
  });

  test('a code span that only looks like a script is fine in a flow scenario', () => {
    const steps = '1. Open `/cart`.\n2. Click `js` and `js :` and `javascript: void(0)` and `Add js: later`.';
    t.current.replaceQ1(scenarioBlock({ steps }));
    assert.equal(plan().code, 0);
  });

  test('a script outside a debug scenario is a gap in report mode too', () => {
    t.current.edit('plan.md', '2. Click "Add to cart".', '2. Run `js: window.x`.');
    assertGap(t.current.report(), 'script-outside-debug', [], 'plan.md');
  });

  test('a step that is only a script line is still a numbered item', () => {
    t.current.replaceQ1(scenarioBlock({ kind: 'debug', steps: '1. `js: location.pathname`\n2. `js: document.title`' }));
    assert.equal(plan().code, 0);
  });

  test('a step script with colons and labels is not read as a field', () => {
    t.current.replaceQ1(scenarioBlock({ kind: 'debug', steps: "1. Run `js: ({Traces: 1, Kind: 'x'}).Kind`." }));
    assert.equal(plan().code, 0);
  });

  test('a step may run over indented lines and use a paren', () => {
    t.current.replaceQ1(scenarioBlock({ steps: '1) Open the page,\n   then wait.\n2) Click it.' }));
    assert.equal(plan().code, 0);
  });

  test('many gaps are all reported in one run', () => {
    t.current.replaceQ1(scenarioBlock({ traces: 'x y', viewport: null, risk: '9 pays' }));
    t.current.edit('plan.md', '### Q-3 Member signs in and sees past orders', '### Q-2 Member signs in');
    const result = plan();
    const kinds = new Set(gapsOf(result).map((g) => g[2]));
    for (const kind of ['bad-field-value', 'missing-field', 'risk-step', 'duplicate-id']) assert.ok(kinds.has(kind), kind);
    assert.ok(result.stdout.includes(`${gapsOf(result).length} gaps`));
  });

  test('gap lines are sorted by line', () => {
    t.current.replaceQ1(scenarioBlock({ traces: 'x y', viewport: null }));
    t.current.edit('plan.md', 'Traces: AC-3', 'Traces: nope');
    const lines = gapsOf(plan()).map((g) => g[1]);
    assert.deepEqual(lines, [...lines].sort((a, b) => a - b));
    assert.ok(lines.length > 2);
  });
});

describe('ReportFrontMatter', () => {
  const t = withCase();

  test('a plan line other than plan.md is a gap', () => {
    t.current.edit('report.md', 'plan: plan.md', 'plan: other.md');
    assertGap(t.current.report(), 'front-matter', ['plan'], 'report.md');
  });

  test('a missing plan line is a gap', () => {
    t.current.edit('report.md', 'plan: plan.md\n', '');
    assertGap(t.current.report(), 'front-matter', ['plan'], 'report.md');
  });

  test('a run date that is not a date is a gap', () => {
    for (const bad of ['today', '2026-02-30', '15/12/2026', '']) {
      subtest(bad, () => {
        t.current.edit('report.md', 'run: 2026-12-15', `run: ${bad}`);
        assertGap(t.current.report(), 'front-matter', ['run'], 'report.md');
        t.current.edit('report.md', `run: ${bad}`, 'run: 2026-12-15');
      });
    }
  });

  test('empty tools is a gap', () => {
    t.current.edit('report.md', 'tools: agent-browser (aside skipped: not running)', 'tools:');
    assertGap(t.current.report(), 'front-matter', ['tools'], 'report.md');
  });

  test('plan mode does not read the report', () => {
    rmSync(t.current.qa.path('report.md'));
    assert.equal(t.current.plan().code, 0);
  });
});

describe('ReportRow', () => {
  const t = withCase();

  test('a plan scenario with no row is a gap naming it', () => {
    t.current.edit('report.md', Q4_ROW, '');
    const result = t.current.report();
    const lines = assertGap(result, 'missing-row', ['Q-4'], 'report.md');
    assert.equal(lines.length, 1);
    assertOnlyKinds(result, 'missing-row');
  });

  test('a row for an unknown scenario is a gap on its line', () => {
    t.current.edit('report.md', '| Q-3 | blocked |', '| Q-9 | blocked |');
    const result = t.current.report();
    const lines = assertGap(result, 'unknown-scenario', ['Q-9'], 'report.md');
    assert.equal(lines.length, 1);
    assertGap(result, 'missing-row', ['Q-3'], 'report.md');
  });

  test('a scenario cell that is not an id is an unknown scenario', () => {
    t.current.edit('report.md', '| Q-3 | blocked |', '| login | blocked |');
    assertGap(t.current.report(), 'unknown-scenario', ['login'], 'report.md');
  });

  test('a repeated row is a gap on the second row', () => {
    const row = '| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |\n';
    t.current.edit('report.md', row, row + row);
    const result = t.current.report();
    const lines = assertGap(result, 'repeated-row', ['Q-1'], 'report.md');
    assert.equal(lines.length, 1);
    assertOnlyKinds(result, 'repeated-row');
  });

  test('a result outside the four is a gap', () => {
    for (const bad of ['Pass', 'ok', 'passed', 'skipped', 'not run', '']) {
      subtest(bad, () => {
        t.current.edit('report.md', '| Q-1 | pass |', `| Q-1 | ${bad} |`);
        assertGap(t.current.report(), 'bad-result', [], 'report.md');
        t.current.edit('report.md', `| Q-1 | ${bad} |`, '| Q-1 | pass |');
      });
    }
  });

  test('a pass or fail row without a tool is a gap', () => {
    t.current.edit('report.md', '| Q-1 | pass | agent-browser |', '| Q-1 | pass | |');
    assertGap(t.current.report(), 'missing-tool', ['Q-1'], 'report.md');
    t.current.edit('report.md', '| Q-1 | pass | |', '| Q-1 | pass | agent-browser |');
    t.current.edit('report.md', '| Q-2 | fail | agent-browser |', '| Q-2 | fail | |');
    assertGap(t.current.report(), 'missing-tool', ['Q-2'], 'report.md');
  });

  test('a blocked row needs no tool', () => {
    assert.equal(t.current.report().code, 0);
  });

  test('a pass without evidence or a reason is a gap', () => {
    t.current.edit('report.md', '| Q-1-expected.png | |', '| | |');
    const result = t.current.report();
    assertGap(result, 'pass-no-evidence', ['Q-1'], 'report.md');
    assertOnlyKinds(result, 'pass-no-evidence');
  });

  test('a pass with a note that is not a no evidence reason is a gap', () => {
    for (const note of ['looked fine', 'no evidence:', 'no evidence:   ', 'evidence: none']) {
      subtest(note, () => {
        t.current.edit('report.md', '| Q-1-expected.png | |', `| | ${note} |`);
        assertGap(t.current.report(), 'pass-no-evidence', [], 'report.md');
        t.current.edit('report.md', `| | ${note} |`, '| Q-1-expected.png | |');
      });
    }
  });

  test('a pass with a no evidence reason passes in any case', () => {
    t.current.edit('report.md', '| Q-1-expected.png | |', '| | No Evidence: the page has nothing to show |');
    assert.equal(t.current.report().code, 0);
  });

  test('blocked and not_run need a reason in the note', () => {
    t.current.edit('report.md', '| the sign-in needs the user to type the password |', '| |');
    assertGap(t.current.report(), 'missing-note', ['Q-3'], 'report.md');
    t.current.edit('report.md', '| Q-3 | blocked | | | | |', '| Q-3 | not_run | | | | |');
    assertGap(t.current.report(), 'missing-note', ['Q-3'], 'report.md');
    t.current.edit('report.md', '| Q-3 | not_run | | | | |', '| Q-3 | not_run | | | | the server was down |');
    assert.equal(t.current.report().code, 0);
  });

  test('a fail without evidence is a gap', () => {
    t.current.edit('report.md', '| Q-2-fail.png, Q-2-console.txt |', '| |');
    assertGap(t.current.report(), 'fail-no-evidence', ['Q-2'], 'report.md');
  });

  test('evidence names follow the name rule', () => {
    const badNames = ['../x.png', 'a b.png', 'x.exe', 'x', '.hidden.png', 'dir/x.png', 'a..b.png', 'x.png.',
      '-x.png', `${'a'.repeat(100)}.png`, 'x.PNG.sh'];
    for (const bad of badNames) {
      subtest(bad, () => {
        t.current.edit('report.md', '| Q-1-expected.png | |', `| ${bad} | |`);
        assertGap(t.current.report(), 'bad-evidence-name', [], 'report.md');
        t.current.edit('report.md', `| ${bad} | |`, '| Q-1-expected.png | |');
      });
    }
  });

  test('every allowed extension is accepted', () => {
    const names = ['png', 'jpg', 'jpeg', 'webp', 'txt', 'json', 'log', 'PNG'].map((ext) => `e.${ext}`).join(', ');
    t.current.edit('report.md', '| Q-1-expected.png | |', `| ${names} | |`);
    assert.equal(t.current.report().code, 0);
  });

  test('an empty item in the evidence cell is a gap', () => {
    t.current.edit('report.md', '| Q-1-expected.png | |', '| Q-1-expected.png,, a.png | |');
    assertGap(t.current.report(), 'bad-evidence-name', [], 'report.md');
  });

  test('the same evidence name twice in one cell is a gap', () => {
    t.current.edit('report.md', '| Q-1-expected.png | |', '| Q-1-expected.png, Q-1-expected.png | |');
    assertGap(t.current.report(), 'bad-evidence-name', ['twice'], 'report.md');
  });

  test('a row with a bad result still counts the others', () => {
    t.current.edit('report.md', '| Q-1 | pass |', '| Q-1 | maybe |');
    assert.ok(t.current.report().stdout.includes('(1 pass, 1 fail, 1 blocked, 0 not_run)'));
  });
});

describe('ReportFailureSection', () => {
  const t = withCase();

  test('a fail without a failure section is a gap', () => {
    const text = t.current.read('report.md');
    const start = text.indexOf('## Failures');
    const end = text.indexOf('## Bug candidates');
    t.current.write('report.md', text.slice(0, start) + text.slice(end));
    const result = t.current.report();
    assertGap(result, 'missing-failure-section', ['Q-2'], 'report.md');
    assertOnlyKinds(result, 'missing-failure-section');
  });

  test('a failure section for a row that is not a fail is a gap', () => {
    t.current.edit('report.md', '| Q-1 | pass |', '| Q-1 | fail |');
    assertGap(t.current.report(), 'missing-failure-section', ['Q-1'], 'report.md');
    t.current.edit('report.md', '| Q-2 | fail |', '| Q-2 | pass |');
    assertGap(t.current.report(), 'stray-failure', ['Q-2'], 'report.md');
  });

  test('a failure section for an unknown scenario is a stray failure', () => {
    t.current.edit('report.md', '### Q-2 Guest places an order', '### Q-8 Guest places an order');
    const result = t.current.report();
    assertGap(result, 'stray-failure', ['Q-8'], 'report.md');
    assertGap(result, 'missing-failure-section', ['Q-2'], 'report.md');
  });

  test('a failure heading that looks like a scenario heading is a gap in any case', () => {
    const forms = ['### q-2 Guest places an order', '### Q 2 Guest places an order', '### Q-x Guest',
      '### Q-02 Guest places an order', '### Q-2', '### Q2 Guest places an order', '### q2 lower'];
    for (const bad of forms) {
      subtest(bad, () => {
        const original = t.current.read('report.md');
        t.current.edit('report.md', '### Q-2 Guest places an order', bad);
        const result = t.current.report();
        assertGap(result, 'bad-heading', [], 'report.md');
        assertGap(result, 'missing-failure-section', ['Q-2'], 'report.md');
        t.current.write('report.md', original);
      });
    }
  });

  test('a failure heading that only starts with q is free text', () => {
    t.current.edit('report.md', 'Severity: major\n', 'Severity: major\n\n### Quick note\n\nText.\n');
    assert.equal(t.current.report().code, 0);
  });

  test('two failure sections for one scenario are a gap', () => {
    const text = t.current.read('report.md');
    const start = text.indexOf('### Q-2 ');
    const end = text.indexOf('## Bug candidates');
    t.current.write('report.md', text.slice(0, end) + text.slice(start, end) + text.slice(end));
    const lines = assertGap(t.current.report(), 'duplicate-id', ['Q-2'], 'report.md');
    assert.equal(lines.length, 1);
  });

  test('a missing failure field is a gap on the section heading', () => {
    for (const label of FAILURE_FIELDS) {
      subtest(label, () => {
        const text = t.current.read('report.md');
        const all = text.split(/(?<=\n)/);
        const kept = all.filter((x) => !x.startsWith(`${label}:`));
        assert.equal(kept.length, linesOf(text).length - 1, label);
        t.current.write('report.md', kept.join(''));
        const lines = assertGap(t.current.report(), 'missing-field', [label], 'report.md');
        assert.equal(lines.length, 1);
        t.current.write('report.md', text);
      });
    }
  });

  test('a failure field given twice is a gap', () => {
    t.current.edit('report.md', 'Severity: major\n', 'Severity: major\nSeverity: minor\n');
    assertGap(t.current.report(), 'repeated-field', ['Severity'], 'report.md');
  });

  test('an empty failure field is a gap', () => {
    for (const label of ['Expected', 'Actual', 'Evidence', 'Severity']) {
      subtest(label, () => {
        const text = t.current.read('report.md');
        t.current.write('report.md', text.replace(new RegExp(`^${label}:.*$`, 'gm'), `${label}:`));
        assertGap(t.current.report(), 'empty-field', [label], 'report.md');
        t.current.write('report.md', text);
      });
    }
  });

  test('severity is critical, major or minor', () => {
    for (const good of ['critical', 'major', 'minor']) {
      subtest(good, () => {
        t.current.edit('report.md', 'Severity: major', `Severity: ${good}`);
        assert.equal(t.current.report().code, 0);
        t.current.edit('report.md', `Severity: ${good}`, 'Severity: major');
      });
    }
    for (const bad of ['high', 'Major', 'blocker', 'major, minor']) {
      subtest(bad, () => {
        t.current.edit('report.md', 'Severity: major', `Severity: ${bad}`);
        assertGap(t.current.report(), 'bad-field-value', ['Severity'], 'report.md');
        t.current.edit('report.md', `Severity: ${bad}`, 'Severity: major');
      });
    }
  });

  test('steps to reproduce must be a numbered list', () => {
    const text = t.current.read('report.md');
    for (const [label, steps] of [['empty', ''], ['bullets', '- one\n- two'], ['from 2', '2. one\n3. two']] as const) {
      subtest(label, () => {
        t.current.write('report.md', text.replace(/(Steps to reproduce:\n)[^]*?(\n\nExpected: The order)/, (_all, a: string, b: string) => a + steps + b));
        assertGap(t.current.report(), 'bad-steps', [], 'report.md');
      });
    }
  });

  test('failure evidence names must be in the row cell', () => {
    t.current.edit('report.md', 'Evidence: Q-2-fail.png, Q-2-console.txt', 'Evidence: Q-2-fail.png, Q-2-other.png');
    const result = t.current.report();
    assertGap(result, 'failure-evidence', ['Q-2-other.png'], 'report.md');
    assertOnlyKinds(result, 'failure-evidence');
  });

  test('failure evidence may name a part of the row cell', () => {
    t.current.edit('report.md', 'Evidence: Q-2-fail.png, Q-2-console.txt', 'Evidence: Q-2-fail.png');
    assert.equal(t.current.report().code, 0);
  });

  test('failure text may run over several lines', () => {
    t.current.edit('report.md', 'Actual: The button does nothing', 'Actual: The button does nothing\nand then the page stays');
    assert.equal(t.current.report().code, 0);
  });

  test('a fail row needs a bug candidate line', () => {
    t.current.edit('report.md', '- Q-2 [AC-3] The order button does nothing on a 390px screen.\n', '');
    const result = t.current.report();
    assertGap(result, 'missing-bug-candidate', ['Q-2'], 'report.md');
    assertOnlyKinds(result, 'missing-bug-candidate');
  });

  test('a bug candidate line for a row that did not fail is a gap', () => {
    t.current.edit('report.md', '- Q-2 [AC-3]', '- Q-1 [AC-1] x\n- Q-2 [AC-3]');
    assertGap(t.current.report(), 'stray-bug-candidate', ['Q-1'], 'report.md');
  });

  test('a bug candidate must start with the id and a space', () => {
    t.current.edit('report.md', '- Q-2 [AC-3]', '- Q-22 [AC-3]');
    const result = t.current.report();
    assertGap(result, 'missing-bug-candidate', ['Q-2'], 'report.md');
    assertGap(result, 'stray-bug-candidate', ['Q-22'], 'report.md');
  });

  test('a bug candidate must carry the trace ids of its scenario', () => {
    const badLines = ['- Q-2 [AC-9] The button does nothing.', '- Q-2 The button does nothing.', '- Q-2 [] The button.',
      '- Q-2 [AC-3, AC-4] The button.', '- Q-2 [exploratory] The button.', '- Q-2 AC-3 The button.',
      '- Q-2 [AC-3]', '- Q-2 [AC-3 The button.'];
    for (const bad of badLines) {
      subtest(bad, () => {
        const original = t.current.read('report.md');
        t.current.edit('report.md', '- Q-2 [AC-3] The order button does nothing on a 390px screen.', bad);
        const result = t.current.report();
        assertGap(result, 'bad-bug-candidate', ['Q-2'], 'report.md');
        assertOnlyKinds(result, 'bad-bug-candidate');
        t.current.write('report.md', original);
      });
    }
  });

  test('the ids in a bug candidate are compared as a set', () => {
    t.current.edit('plan.md', 'Traces: AC-3', 'Traces: AC-3, AC-5');
    for (const good of ['[AC-5, AC-3]', '[AC-3,AC-5]', '[ AC-3 , AC-5 ]']) {
      subtest(good, () => {
        const original = t.current.read('report.md');
        t.current.edit('report.md', '[AC-3]', good);
        assert.equal(t.current.report().code, 0);
        t.current.write('report.md', original);
      });
    }
    assertGap(t.current.report(), 'bad-bug-candidate', ['Q-2'], 'report.md');
  });

  test('an exploratory scenario takes the word exploratory in its bug candidate', () => {
    t.current.edit('report.md', Q4_ROW, '| Q-4 | fail | agent-browser | desktop | Q-4-fail.png | |\n');
    const section = '\n### Q-4 Look around the catalog\n\nSteps to reproduce:\n1. Open `/products`.\n\n'
      + 'Expected: No error.\nActual: An error page.\nEvidence: Q-4-fail.png\nSeverity: minor\n';
    const text = t.current.read('report.md').replace('\n## Bug candidates', () => `${section}\n## Bug candidates`);
    t.current.write('report.md', `${text}- Q-4 [exploratory] The filter shows an error page.\n`);
    assert.equal(t.current.report().code, 0);
    t.current.write('report.md', `${text}- Q-4 [AC-1] The filter shows an error page.\n`);
    assertGap(t.current.report(), 'bad-bug-candidate', ['Q-4'], 'report.md');
  });

  test('a second bug candidate line for one scenario is a gap', () => {
    const line = '- Q-2 [AC-3] The order button does nothing on a 390px screen.\n';
    t.current.edit('report.md', line, `${line}- Q-2 [AC-3] Another thing.\n`);
    const result = t.current.report();
    const lines = assertGap(result, 'repeated-bug-candidate', ['Q-2'], 'report.md');
    assert.equal(lines.length, 1);
    assertOnlyKinds(result, 'repeated-bug-candidate');
  });

  test('a star bullet is a bug candidate too', () => {
    t.current.edit('report.md', '- Q-2 [AC-3]', '* Q-2 [AC-3]');
    assert.equal(t.current.report().code, 0);
  });

  test('a report with no fail needs no failure or bug sections', () => {
    let text = t.current.read('report.md');
    text = text.slice(0, text.indexOf('## Failures'));
    const failRow = '| Q-2 | fail | agent-browser | mobile | Q-2-fail.png, Q-2-console.txt | retried once after a timeout |';
    text = text.replace(failRow, () => '| Q-2 | pass | agent-browser | mobile | Q-2-fail.png | |');
    t.current.write('report.md', text);
    assert.equal(t.current.report().code, 0);
  });

  test('failure text in fenced code is ignored', () => {
    t.current.write('report.md', `${t.current.read('report.md')}\n\`\`\`\n### Q-7 example\nSeverity: huge\n- Q-7 x\n\`\`\`\n`);
    assert.equal(t.current.report().code, 0);
  });
});

describe('ReportPlanAgreement', () => {
  const t = withCase();

  test('plan gaps show in report mode under plan.md', () => {
    t.current.edit('plan.md', 'Traces: AC-3', 'Traces: nope');
    assertGap(t.current.report(), 'bad-field-value', ['Traces'], 'plan.md');
  });

  test('a plan with a bad heading still lets the report be checked', () => {
    t.current.edit('plan.md', '### Q-4 Look around the catalog', '### Q-04 Look around the catalog');
    const result = t.current.report();
    assertGap(result, 'bad-heading', [], 'plan.md');
    assertGap(result, 'unknown-scenario', ['Q-4'], 'report.md');
  });

  test('gaps are sorted by line even when found out of order', () => {
    t.current.edit('plan.md', 'Traces: AC-3', 'Traces: nope');
    t.current.edit('plan.md', 'approved: 2026-12-15, by user', 'approved:');
    t.current.edit('report.md', '| Q-1 | pass |', '| Q-1 | maybe |');
    t.current.edit('report.md', Q4_ROW, '');
    const gaps = gapsOf(t.current.report());
    assert.deepEqual(gaps.map((g) => g[2]), ['unapproved', 'bad-field-value', 'missing-row', 'bad-result']);
    const byLine = (file: string) => gaps.filter((g) => g[0] === file).map((g) => g[1]).sort((a, b) => a - b);
    assert.deepEqual(gaps.map((g) => g[1]), [...byLine('plan.md'), ...byLine('report.md')]);
  });

  test('gaps of both files are listed plan first, then by line', () => {
    t.current.edit('plan.md', 'Traces: AC-3', 'Traces: nope');
    t.current.edit('report.md', '| Q-1 | pass |', '| Q-1 | maybe |');
    assert.deepEqual(gapsOf(t.current.report()).map((g) => g[0]), ['plan.md', 'report.md']);
  });
});

describe('EvidenceFolder', () => {
  const t = withCase();

  test('a named file that is missing is a gap', () => {
    rmSync(join(t.current.evidence, 'Q-2-console.txt'));
    const result = t.current.reportWithEvidence();
    assertGap(result, 'evidence-missing', ['Q-2-console.txt'], 'report.md');
    assertOnlyKinds(result, 'evidence-missing');
  });

  test('a missing evidence folder gives a gap for each named file', () => {
    rmSync(t.current.evidence, { recursive: true });
    const lines = assertGap(t.current.reportWithEvidence(), 'evidence-missing', [], 'report.md');
    assert.equal(lines.length, 3);
  });

  test('without the option the files are not looked for', () => {
    rmSync(t.current.evidence, { recursive: true });
    assert.equal(t.current.report().code, 0);
  });

  test('a symlink is a gap', () => {
    const target = t.current.sandbox.path('elsewhere.png');
    writeFileSync(target, 'x');
    rmSync(join(t.current.evidence, 'Q-1-expected.png'));
    symlinkSync(target, join(t.current.evidence, 'Q-1-expected.png'));
    assertGap(t.current.reportWithEvidence(), 'evidence-symlink', ['Q-1-expected.png'], 'report.md');
  });

  test('a dangling symlink is a symlink gap', () => {
    rmSync(join(t.current.evidence, 'Q-1-expected.png'));
    symlinkSync(t.current.sandbox.path('nowhere.png'), join(t.current.evidence, 'Q-1-expected.png'));
    assertGap(t.current.reportWithEvidence(), 'evidence-symlink', [], 'report.md');
  });

  test('a folder in place of a file is a gap', () => {
    rmSync(join(t.current.evidence, 'Q-1-expected.png'));
    mkdirSync(join(t.current.evidence, 'Q-1-expected.png'));
    assertGap(t.current.reportWithEvidence(), 'evidence-missing', ['regular file'], 'report.md');
  });

  test('a name with a bad form is not looked up', () => {
    t.current.edit('report.md', '| Q-1-expected.png | |', '| ../escape.png | |');
    writeFileSync(t.current.sandbox.path('escape.png'), 'x');
    const result = t.current.reportWithEvidence();
    assertGap(result, 'bad-evidence-name', [], 'report.md');
    assert.deepEqual(gapsOf(result).filter((g) => g[2].startsWith('evidence-')), []);
  });

  test('a row with a bad name is not looked up at all', () => {
    t.current.edit('report.md', '| Q-1-expected.png | |', '| gone.png, ../x.png | |');
    assertOnlyKinds(t.current.reportWithEvidence(), 'bad-evidence-name');
  });

  test('a file that no row names is not a gap', () => {
    writeFileSync(join(t.current.evidence, 'extra.png'), 'x');
    assert.equal(t.current.reportWithEvidence().code, 0);
  });

  test('the option works before the folder and with json, started as a process', () => {
    const result = spawnScript(SCRIPT, ['report', '--json', '--evidence', t.current.evidence, t.current.qa.dir], { cwd: t.current.root });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).gaps, []);
  });
});

describe('BadInput', () => {
  const t = withCase();

  test('no arguments exit 2 with usage', () => {
    assertRefused(spawnScript(SCRIPT, [], { cwd: t.current.root }), 'usage');
  });

  test('an unknown mode exits 2', () => {
    assertRefused(t.current.runCheck('check'), 'mode');
  });

  test('a mode with no folder exits 2', () => {
    assertRefused(spawnScript(SCRIPT, ['plan'], { cwd: t.current.root }), 'usage');
  });

  test('two folders exit 2', () => {
    assertRefused(t.current.runCheck('plan', [t.current.qa.dir]));
  });

  test('an unknown flag exits 2', () => {
    assertRefused(t.current.plan('--fast'), '--fast');
  });

  test('evidence with no folder exits 2', () => {
    assertRefused(spawnScript(SCRIPT, ['report', t.current.qa.dir, '--evidence'], { cwd: t.current.root }), '--evidence');
  });

  test('evidence in plan mode exits 2', () => {
    assertRefused(t.current.plan('--evidence', t.current.evidence), '--evidence');
  });

  test('a folder that does not exist exits 2', () => {
    assertRefused(t.current.runCheck('plan', [], t.current.sandbox.path('nope')), 'plan.md');
  });

  test('a missing plan exits 2 and names it', () => {
    rmSync(t.current.qa.path('plan.md'));
    assertRefused(t.current.plan(), 'plan.md');
  });

  test('a missing report exits 2 in report mode and names it', () => {
    rmSync(t.current.qa.path('report.md'));
    assertRefused(t.current.report(), 'report.md');
  });

  test('a folder in place of plan.md exits 2', () => {
    rmSync(t.current.qa.path('plan.md'));
    mkdirSync(t.current.qa.path('plan.md'));
    assertRefused(t.current.plan(), 'plan.md');
  });

  test('a file over the size limit exits 2', () => {
    writeFileSync(t.current.qa.path('plan.md'), Buffer.concat([readFileSync(t.current.qa.path('plan.md')), Buffer.alloc(5 * 1024 * 1024, 'x')]));
    assertRefused(t.current.plan(), 'plan.md', 'too large');
  });

  test('a file at the size limit is read', () => {
    const text = Buffer.from(t.current.read('plan.md'));
    const pad = 5 * 1024 * 1024 - text.length - 5;
    const bytes = Buffer.concat([text, Buffer.from('\n\n'), Buffer.alloc(pad - 2, 'x'), Buffer.from('\n\n\n')]);
    writeFileSync(t.current.qa.path('plan.md'), bytes);
    assert.ok(bytes.length <= 5 * 1024 * 1024);
    assert.equal(t.current.plan().code, 0);
  });

  test('a plan with no front matter exits 2', () => {
    t.current.write('plan.md', t.current.read('plan.md').split('---\n').slice(2).join('---\n'));
    assertRefused(t.current.plan(), 'plan.md:1', 'front matter');
  });

  test('a plan with unclosed front matter exits 2', () => {
    t.current.write('plan.md', '---\nid: x\n\n# Title\n');
    assertRefused(t.current.plan(), 'plan.md', 'front matter');
  });

  test('a front matter line that is not a key exits 2 and names its line', () => {
    t.current.edit('plan.md', 'target: local\n', 'target local\n');
    assertRefused(t.current.plan(), 'plan.md:3');
  });

  test('a repeated front matter key exits 2', () => {
    t.current.edit('plan.md', 'target: local\n', 'target: local\ntarget: other\n');
    assertRefused(t.current.plan(), 'plan.md:4', 'target');
  });

  test('a report with no front matter exits 2', () => {
    t.current.write('report.md', t.current.read('report.md').split('---\n').slice(2).join('---\n'));
    assertRefused(t.current.report(), 'report.md:1', 'front matter');
  });

  test('a report with no table exits 2', () => {
    const text = t.current.read('report.md');
    t.current.write('report.md', text.split(/(?<=\n)/).filter((x) => !x.startsWith('|')).join(''));
    assertRefused(t.current.report(), 'report.md', 'no table');
  });

  test('a report with the wrong header exits 2', () => {
    t.current.edit('report.md', '| scenario | result |', '| scenario | outcome |');
    assertRefused(t.current.report(), 'report.md:', 'header');
  });

  test('a report with columns in another order exits 2', () => {
    t.current.edit('report.md', '| scenario | result | tool |', '| result | scenario | tool |');
    assertRefused(t.current.report(), 'report.md:', 'header');
  });

  test('header names are read without regard to case or spacing', () => {
    t.current.edit('report.md', '| scenario | result | tool | viewport |', '|  Scenario |   RESULT | Tool |  Viewport |');
    assert.equal(t.current.report().code, 0);
  });

  test('a table without a separator line exits 2', () => {
    t.current.edit('report.md', '| --- | --- | --- | --- | --- | --- |\n', '');
    assertRefused(t.current.report(), 'report.md:', 'separator');
  });

  test('a row with too few or too many cells exits 2 and names its line', () => {
    t.current.edit('report.md', '| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |', '| Q-1 | pass | agent-browser | desktop | Q-1-expected.png |');
    assertRefused(t.current.report(), 'report.md:11', '6 cells');
    t.current.edit('report.md', '| Q-1 | pass | agent-browser | desktop | Q-1-expected.png |', '| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | | x |');
    assertRefused(t.current.report(), 'report.md:11', '6 cells');
  });

  test('an escaped pipe in a cell is one cell', () => {
    t.current.edit('report.md', '| retried once after a timeout |', '| retried once \\| twice |');
    assert.equal(t.current.report().code, 0);
  });

  test('rows after a blank line are refused with the file and line', () => {
    t.current.edit('report.md', '| Q-3 | blocked |', '\n| Q-3 | blocked |');
    assertRefused(t.current.report(), 'report.md:14', 'one table');
  });

  test('a second table is refused', () => {
    t.current.write('report.md', `${t.current.read('report.md')}\n| a | b |\n| --- | --- |\n| 1 | 2 |\n`);
    assertRefused(t.current.report(), 'report.md:');
  });

  test('a table inside a fence is ignored', () => {
    t.current.write('report.md', `${t.current.read('report.md')}\n\`\`\`\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\`\`\`\n`);
    assert.equal(t.current.report().code, 0);
  });

  test('a line that starts with a pipe and does not end with one is refused anywhere', () => {
    for (const where of ['inside', 'after']) {
      subtest(where, () => {
        let text = readFileSync(join(FIXTURE, 'sample', 'report.md'), 'utf8');
        if (where === 'inside') {
          text = text.replace('| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |', () => '| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | oops');
        } else {
          text += '\n| cut off\n';
        }
        t.current.write('report.md', text);
        assertRefused(t.current.report(), 'report.md:', 'end with');
      });
    }
  });

  test('a row ending with an escaped pipe is not closed', () => {
    t.current.edit('report.md', '| Q-1-expected.png | |', '| Q-1-expected.png | x\\|');
    assertRefused(t.current.report(), 'report.md:', 'end with');
  });

  test('a pipe line in the free text of the plan is refused', () => {
    t.current.write('plan.md', `${t.current.read('plan.md')}\n| cut off\n`);
    assertRefused(t.current.plan(), 'plan.md:', 'end with');
  });

  test('a pipe table in the plan is allowed', () => {
    const table = '| a | b |\n| --- | --- |\n\nFour scenarios';
    t.current.write('plan.md', t.current.read('plan.md').replace('Four scenarios', () => table));
    assert.equal(t.current.plan().code, 0);
  });

  test('a refused call writes nothing', () => {
    const before = t.current.snapshot();
    assertRefused(t.current.plan('--fast'));
    assert.deepEqual(t.current.snapshot(), before);
  });

  test('a failing check writes nothing', () => {
    t.current.edit('report.md', '| Q-1 | pass |', '| Q-1 | maybe |');
    const before = t.current.snapshot();
    assert.equal(t.current.reportWithEvidence().code, 1);
    assert.deepEqual(t.current.snapshot(), before);
  });
});

describe('CommandLine: the script started as a process, the way a user runs it', () => {
  const t = withCase();

  test('plan and report print the summary on stdout, nothing on stderr, and exit 0', () => {
    const plan = spawnScript(SCRIPT, ['plan', t.current.qa.dir], { cwd: t.current.root });
    assert.deepEqual([plan.code, plan.stderr, plan.stdout], [0, '', 'report-check: 4 scenarios, 0 gaps\n']);
    const report = spawnScript(SCRIPT, ['report', t.current.qa.dir], { cwd: t.current.root });
    assert.deepEqual([report.code, report.stderr, report.stdout], [0, '', 'report-check: 4 scenarios (2 pass, 1 fail, 1 blocked, 0 not_run), 0 gaps\n']);
  });

  test('a failing check exits 1 with the gaps on stdout', () => {
    t.current.edit('report.md', '| Q-1 | pass |', '| Q-1 | maybe |');
    const result = spawnScript(SCRIPT, ['report', t.current.qa.dir], { cwd: t.current.root });
    assert.equal(result.code, 1);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^report\.md:\d+: bad-result: /m);
  });

  test('a symlink to the script still runs it', () => {
    const link = t.current.sandbox.path('link-check.mts');
    symlinkSync(SCRIPT, link);
    const result = spawnScript(link, ['plan', t.current.qa.dir], { cwd: t.current.root });
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });

  test('importing the script from a process whose argv[1] is not a file throws nothing and prints nothing', () => {
    const result = importWithBadEntry(SCRIPT);
    assert.deepEqual([result.code, result.stdout, result.stderr], [0, 'imported\n', '']);
  });

  test('a copy of the script in another folder runs on its own', () => {
    const copy = t.current.sandbox.path('copy-check.mts');
    copyFileSync(SCRIPT, copy);
    assert.equal(spawnScript(copy, ['plan', t.current.qa.dir], { cwd: t.current.root }).code, 0);
  });
});

describe('LinearRead: a long run of spaces on a heading, a field line, a list item or a table cell must be read in linear time', () => {
  // A time limit, not a timing comparison: a quadratic pattern needs minutes for the size used here, a linear one a
  // few milliseconds. The check runs in-process, so a regression shows as a failed time assertion. A regex that never finishes blocks the process:
  // scripts/run-tests stops a test file after its per-file timeout (120 s by default), a direct `node --test` run
  // has no timeout.
  const t = withCase();
  const SPACES = 300000;
  const LIMIT_MS = 10000;

  function guarded(mode: string): RunResult {
    const started = performance.now();
    const result = t.current.runCheck(mode);
    const elapsed = performance.now() - started;
    assert.ok(elapsed < LIMIT_MS, `no answer in ${LIMIT_MS} ms for a line with ${SPACES} spaces (took ${Math.round(elapsed)} ms)`);
    return result;
  }

  test('a scenario heading with inner spaces', () => {
    t.current.edit('plan.md', '### Q-4 Look around the catalog', `### Q-4 a${' '.repeat(SPACES)}b`);
    assert.equal(guarded('plan').code, 0);
  });

  test('a scenario heading of only spaces after the id', () => {
    t.current.edit('plan.md', '### Q-4 Look around the catalog', `### Q-4 ${' '.repeat(SPACES)}`);
    assert.equal(guarded('plan').code, 1);
  });

  test('a field line with spaces before its value', () => {
    t.current.edit('plan.md', 'Traces: AC-3', `Traces:${' '.repeat(SPACES)}AC-3`);
    assert.equal(guarded('plan').code, 0);
  });

  test('a kind line with a long run of spaces', () => {
    t.current.replaceQ1(scenarioBlock({ kind: 'debug' }).replace('Kind: debug', () => `Kind:${' '.repeat(SPACES)}debug`));
    assert.equal(guarded('plan').code, 0);
  });

  test('a field line with spaces then a value of two words', () => {
    t.current.edit('plan.md', 'Traces: AC-3', `Traces:${' '.repeat(SPACES)}x y`);
    assert.equal(guarded('plan').code, 1);
  });

  test('a step with a long run of spaces', () => {
    t.current.edit('plan.md', '1. Open `/cart` with one item in it.', `1.${' '.repeat(SPACES)}Open it`);
    assert.equal(guarded('plan').code, 0);
  });

  test('a step number of only digits', () => {
    t.current.edit('plan.md', '1. Open `/cart` with one item in it.', `${'9'.repeat(SPACES)}. Open it`);
    assert.equal(guarded('plan').code, 1);
  });

  test('a risk line with a long run of commas and spaces', () => {
    t.current.edit('plan.md', 'Risk: 4 writes data', `Risk: ${', '.repeat(SPACES / 2)}`);
    assert.equal(guarded('plan').code, 1);
  });

  test('a table cell with a long run of spaces', () => {
    t.current.edit('report.md', '| retried once after a timeout |', `| a${' '.repeat(SPACES)}b |`);
    assert.equal(guarded('report').code, 0);
  });

  test('a failure field with spaces then a value of two words', () => {
    t.current.edit('report.md', 'Severity: major', `Severity:${' '.repeat(SPACES)}x y`);
    assert.equal(guarded('report').code, 1);
  });

  test('an evidence cell with a long run of commas', () => {
    t.current.edit('report.md', '| Q-2-fail.png, Q-2-console.txt |', `| Q-2-fail.png${','.repeat(SPACES)} |`);
    assert.equal(guarded('report').code, 1);
  });

  test('an evidence cell with 200000 distinct names', () => {
    const names = Array.from({ length: 200000 }, (_, n) => `n${n}.png`).join(', ');
    t.current.edit('report.md', '| Q-1-expected.png | |', `| ${names} | |`);
    const result = guarded('report');
    assert.equal(result.code, 0, result.stdout.slice(0, 300));
  });

  test('an evidence cell with 200000 names that repeat', () => {
    const names = Array(200000).fill('a.png').join(', ');
    t.current.edit('report.md', '| Q-1-expected.png | |', `| ${names} | |`);
    assert.equal(guarded('report').code, 1);
  });

  test('a failure evidence line with 200000 names', () => {
    const names = Array.from({ length: 200000 }, (_, n) => `n${n}.png`).join(', ');
    t.current.edit('report.md', 'Evidence: Q-2-fail.png, Q-2-console.txt', `Evidence: ${names}`);
    assert.equal(guarded('report').code, 1);
  });

  test('a bug candidate line with a long run of spaces', () => {
    t.current.edit('report.md', '- Q-2 [AC-3] The order', `- Q-2${' '.repeat(SPACES)}[AC-3] The order`);
    assert.equal(guarded('report').code, 0);
  });

  test('a bug candidate line with a long run before the closing bracket', () => {
    t.current.edit('report.md', '- Q-2 [AC-3] The order', `- Q-2 [AC-3${' '.repeat(SPACES)} The order`);
    assert.equal(guarded('report').code, 1);
  });
});

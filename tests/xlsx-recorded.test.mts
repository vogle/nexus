// The hand-made and the generated workbooks of tests/xlsx-oracle.test.mts, read against the output the old reader (openpyxl)
// gave for them, which is recorded under tests/fixtures/arch/xlsx/recorded/. This runs without git, uv or openpyxl, so a
// regression is caught on a machine where the oracle test skips.
//
// `<slug>.expected/` holds exit.txt, stdout.txt and the CSV files. Where the new reader differs on purpose, the folder holds
// what the new reader gives and a reason.txt (the release and the reason); everywhere else it is the old reader's output.
// The generated workbooks are kept as `<slug>.xlsx` (the hand-made ones are built by tests/helpers/xlsx-cases.mts).
// Record again: NEXUS_XLSX_ORACLE_RECORD=1 node --test tests/xlsx-oracle.test.mts
// Run: node --test tests/xlsx-recorded.test.mts

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { run } from '../skills/nexus-arch/scripts/xlsx.mts';
import { GENERATED_NAMES, MADE, RECORDED, slugOf, type Case } from './helpers/xlsx-cases.mts';
import { Work } from './helpers/xlsx.mts';
import { withoutFolder } from './helpers/platform.mts';

const CASES: Case[] = [...MADE, ...GENERATED_NAMES.map((name) => ({ id: `generated:${name}`, bytes: () => readFileSync(join(RECORDED, `${slugOf(`generated:${name}`)}.xlsx`)) }))];

describe('hand-made and generated workbooks read to the recorded output', () => {
  test('every case has its record, and the folder holds nothing else', () => {
    const slugs = CASES.map((item) => slugOf(item.id));
    for (const slug of slugs) assert.ok(existsSync(join(RECORDED, `${slug}.expected`, 'exit.txt')), `no record for ${slug}`);
    for (const name of GENERATED_NAMES) assert.ok(existsSync(join(RECORDED, `${slugOf(`generated:${name}`)}.xlsx`)), `no workbook for ${name}`);
    const expected = new Set([...slugs.map((slug) => `${slug}.expected`), ...GENERATED_NAMES.map((name) => `${slugOf(`generated:${name}`)}.xlsx`)]);
    assert.deepEqual(readdirSync(RECORDED).filter((name) => !expected.has(name)), []);
  });

  for (const item of CASES) {
    const folder = join(RECORDED, `${slugOf(item.id)}.expected`);
    test(item.id, (t) => {
      const made = new Work();
      t.after(() => made.done());
      writeFileSync(made.path('in.xlsx'), item.bytes());
      const result = run(['read', made.path('in.xlsx'), made.path('out.csv')]);
      assert.equal(result.code, Number(readFileSync(join(folder, 'exit.txt'), 'utf8').trim()), result.stderr);
      assert.equal(withoutFolder(result.stdout, made.dir), readFileSync(join(folder, 'stdout.txt'), 'utf8'));
      const expected = readdirSync(folder).filter((name) => name.endsWith('.csv')).sort();
      assert.deepEqual(made.csvNames(), expected);
      for (const name of expected) {
        const got = readFileSync(made.path(name));
        const want = readFileSync(join(folder, name));
        assert.ok(got.equals(want), `${name}\n got ${JSON.stringify(got.toString().slice(0, 300))}\nwant ${JSON.stringify(want.toString().slice(0, 300))}`);
      }
      const reason = join(folder, 'reason.txt');
      if (existsSync(reason)) assert.match(readFileSync(reason, 'utf8'), /^since 1\.\d+\.\d+: .{20,}/);
    });
  }
});

// Workbooks made by other software (tests/fixtures/arch/xlsx/corpus/, from the test suite of calamine, MIT) read to the
// recorded CSV, stdout lines and exit code, byte for byte. The README of that folder says which expected output is the
// old reader's and which was written by hand, and why.
// Run: node --test tests/xlsx-corpus.test.mts

import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { run } from '../skills/nexus-arch/scripts/xlsx.mts';
import { FIXTURES, Work } from './helpers/xlsx.mts';
import { withoutFolder } from './helpers/platform.mts';

const CORPUS = join(FIXTURES, 'corpus');
const folders = readdirSync(CORPUS).filter((name) => name.endsWith('.expected')).sort();

describe('the corpus of workbooks from other software', () => {
  test('the corpus is there, each workbook with its expected output', () => {
    assert.ok(folders.length >= 5, `${folders.length} workbooks`);
    for (const folder of folders) assert.ok(existsSync(join(CORPUS, folder.replace('.expected', '.xlsx'))), folder);
    for (const name of readdirSync(CORPUS).filter((entry) => entry.endsWith('.xlsx'))) assert.ok(folders.includes(name.replace('.xlsx', '.expected')), name);
  });

  for (const folder of folders) {
    const stem = folder.replace('.expected', '');
    test(`${stem} reads to the recorded output`, (t) => {
      const made = new Work();
      t.after(() => made.done());
      copyFileSync(join(CORPUS, `${stem}.xlsx`), made.path('in.xlsx'));
      const result = run(['read', made.path('in.xlsx'), made.path('out.csv')]);
      assert.equal(result.code, Number(readFileSync(join(CORPUS, folder, 'exit.txt'), 'utf8').trim()), result.stderr);
      assert.equal(withoutFolder(result.stdout, made.dir), readFileSync(join(CORPUS, folder, 'stdout.txt'), 'utf8'));
      const expected = readdirSync(join(CORPUS, folder)).filter((name) => name.endsWith('.csv')).sort();
      assert.deepEqual(made.csvNames(), expected);
      for (const name of expected) {
        const got = readFileSync(made.path(name));
        const want = readFileSync(join(CORPUS, folder, name));
        assert.ok(got.equals(want), `${name}\n got ${JSON.stringify(got.toString().slice(0, 400))}\nwant ${JSON.stringify(want.toString().slice(0, 400))}`);
      }
    });
  }
});

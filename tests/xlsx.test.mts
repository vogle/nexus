// Tests for the arch pack's Excel script: skills/nexus-arch/scripts/xlsx.mts.
// SPEC-20261214-arch-pack AC-3 (REQ-12) and SPEC-20261216-xlsx-ts AC-1 (REQ-1 to REQ-4).
//
// The script writes a Markdown table to XLSX (or CSV) and reads every sheet of an XLSX to CSV. It ported xlsx.py, which
// used openpyxl, so the reader is held to what that did:
//   - tests/fixtures/arch/xlsx/<name>.xlsx are workbooks made before the port (most with openpyxl, a few written by
//     hand for what openpyxl cannot write: cached formula values, shared strings with runs, type d, odd layouts, other
//     epochs and number formats), and <name>.expected/ holds what `xlsx.py read` printed and wrote for each: the CSV
//     files (byte for byte), the stdout lines and the exit code. cli.expected.json does the same for the command-line
//     cases (arguments, exit codes, stdout, which files were created). table.expected.csv is `write --csv` of table.md.
//     One deliberate difference from openpyxl: the built-in East Asian date formats (numFmtId 27-36 and 50-58) read as
//     dates, so the rows of date_formats.expected for ids 27, 30, 36, 50 and 58 were updated; east_asian_dates is new.
//   - Tests that need a workbook build one with tests/helpers/xlsx.mts, so they run without a spreadsheet library.
//   - The written XLSX is read back with openpyxl under `uv run --offline` and skipped, with the reason, when uv or an
//     offline openpyxl is not available; the same facts are also checked from the XML, which runs everywhere.
// The commands run in-process (`run`); a few tests start the script as a program for the command line itself.
// Run: node --test tests/xlsx.test.mts

import assert from 'node:assert/strict';
import { closeSync, copyFileSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';
import { describe, mock, test, type TestContext } from 'node:test';

import { run, type RunResult } from '../skills/nexus-arch/scripts/xlsx.mts';
import { checkTarget, confirmTemp, createTemp, csvLine, csvSafe, InputError, removeQuietly, replaceFile, shownPath, testHooks, type Temp, writeCsv } from '../skills/nexus-arch/scripts/lib/xlsx-common.mts';
import { buildZip, ZipArchive } from '../skills/nexus-arch/scripts/lib/xlsx-zip.mts';
import { decodeXml, parseXml, workCounter } from '../skills/nexus-arch/scripts/lib/xlsx-xml.mts';
import { floatText } from '../skills/nexus-arch/scripts/lib/xlsx-cells.mts';
import { Budget, checkUnpackedSize, DEFAULT_LIMITS, RowStream, safeSheetName, shownName, writeRows } from '../skills/nexus-arch/scripts/lib/xlsx-read.mts';
import { buildXlsx, parseTable } from '../skills/nexus-arch/scripts/lib/xlsx-write.mts';
import {
  BOM, buildWorkbook, columnLetters, digest, FIXTURES, inspect, OPENPYXL_GAP, oneSheet, readCsv, REPO, SCRIPT, spawnXlsx, Work,
  type Cell,
} from './helpers/xlsx.mts';

const TABLE = `# Register

Some text before the table.

| ID | Requirement | Priority |
| --- | --- | :---: |
| SFR-001 | 사용자 로그인 | 필수 |
| SFR-002 | ログイン画面を表示する | 必須 |
|  SFR-003  | a \\| b, "quoted" | Must |
| SFR-004 | short row |
`;

const TABLE_ROWS = [
  ['ID', 'Requirement', 'Priority'],
  ['SFR-001', '사용자 로그인', '필수'],
  ['SFR-002', 'ログイン画面を表示する', '必須'],
  ['SFR-003', 'a | b, "quoted"', 'Must'],
  ['SFR-004', 'short row', ''],
];

// TABLE_ROWS as `read` gives them back: a row ends at its last value.
const TRAILING_EMPTIES_DROPPED = TABLE_ROWS.map((row) => (row[row.length - 1] === '' ? row.slice(0, -1) : row));
const ERROR_LINE = /^xlsx\.mts: /m;

function work(t: TestContext): Work {
  const made = new Work();
  t.after(() => made.done());
  return made;
}

function assertRefused(made: Work, result: RunResult, absent: readonly string[] = []): void {
  assert.equal(result.code, 2, result.stderr);
  assert.match(result.stderr, ERROR_LINE);
  assert.equal(result.stdout, '');
  for (const name of absent) assert.equal(existsSync(made.path(name)), false, `${name} must not be created`);
}

/** Where `read` puts sheet number `index`: <out stem>.<index>-<name>.csv next to the requested file. */
const sheetCsv = (made: Work, stem: string, index = 1, name = 'Sheet'): string => made.path(`${stem}.${index}-${name}.csv`);

/** Build a one-sheet workbook, read it, and return the rows of its CSV. */
function readOne(made: Work, rows: readonly (readonly Cell[])[], name = 'S', out = 'out'): string[][] {
  const source = made.write('in.xlsx', oneSheet(rows, name));
  const result = run(['read', source, made.path(`${out}.csv`)]);
  assert.equal(result.code, 0, result.stderr);
  return readCsv(sheetCsv(made, out, 1, name));
}

function tempFiles(made: Work): string[] {
  return readdirSync(made.dir).filter((name) => name.startsWith('.'));
}

describe('write xlsx', () => {
  test('a table round-trips through XLSX to the same rows', (t) => {
    const made = work(t);
    const table = made.write('table.md', TABLE);
    const out = made.path('trace.xlsx');
    const written = run(['write', table, out]);
    assert.equal(written.code, 0, written.stderr);
    assert.equal(written.stdout, `xlsx.mts: wrote ${out} (4 rows)\n`);
    assert.equal(readFileSync(out).subarray(0, 2).toString(), 'PK');
    const back = run(['read', out, made.path('back.csv')]);
    assert.equal(back.code, 0, back.stderr);
    // `read` ends a row at its last value, so the padded empty cell of the short row is not read back.
    assert.deepEqual(readCsv(sheetCsv(made, 'back')), TRAILING_EMPTIES_DROPPED);
  });

  test('one sheet, a bold frozen header and a plain body (checked in the XML)', (t) => {
    const made = work(t);
    const out = made.path('trace.xlsx');
    assert.equal(run(['write', made.write('table.md', TABLE), out]).code, 0);
    const zip = ZipArchive.open(readFileSync(out));
    const workbook = zip.read('xl/workbook.xml').toString();
    assert.equal(workbook.match(/<sheet /g)?.length, 1);
    assert.match(workbook, /<sheet name="Sheet"/);
    const sheet = zip.read('xl/worksheets/sheet1.xml').toString();
    assert.match(sheet, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
    const rows = [...sheet.matchAll(/<row r="(\d+)">(.*?)<\/row>/g)];
    assert.equal(rows.length, 5);
    for (const [, number, cells] of rows) {
      const styled = [...cells!.matchAll(/<c r="[A-Z]+\d+"( s="1")?/g)].map((match) => match[1] !== undefined);
      assert.deepEqual(styled.every(Boolean), number === '1', `row ${number}`);
      assert.deepEqual(styled.some(Boolean), number === '1', `row ${number}`);
    }
    assert.match(zip.read('xl/styles.xml').toString(), /<font><b\/>/);
  });

  test('one sheet with a bold frozen header and a plain body, as openpyxl sees it', { skip: OPENPYXL_GAP ?? false }, (t) => {
    const made = work(t);
    const out = made.path('trace.xlsx');
    assert.equal(run(['write', made.write('table.md', TABLE), out]).code, 0);
    const info = inspect(out);
    assert.equal(info.sheets.length, 1);
    assert.equal(info.freeze, 'A2');
    assert.deepEqual(info.header_bold, [true, true, true]);
    assert.ok(!info.body_bold.includes(true));
    assert.deepEqual(info.cells.map((row) => row.map(([value]) => value ?? '')), TABLE_ROWS);
  });

  test('cells are stored as text and a formula-looking cell is not a formula (checked in the XML)', (t) => {
    const made = work(t);
    const table = made.write('t.md', '| ID | Text |\n| --- | --- |\n| R-1 | =1+1 |\n| R-2 | 12 |\n| R-3 | @SUM(A1) |\n');
    const out = made.path('t.xlsx');
    assert.equal(run(['write', table, out]).code, 0);
    const sheet = ZipArchive.open(readFileSync(out)).read('xl/worksheets/sheet1.xml').toString();
    assert.ok(!sheet.includes('<f>') && !sheet.includes('<f '));
    assert.equal(sheet.match(/<c [^>]*>/g)!.every((tag) => tag.includes('t="inlineStr"') || !tag.includes('t=')), true);
    assert.equal(sheet.match(/t="inlineStr"/g)!.length, 8);
    assert.match(sheet, /<c r="B2" t="inlineStr"><is><t xml:space="preserve">=1\+1<\/t><\/is><\/c>/);
    assert.match(sheet, /<c r="B3" t="inlineStr"><is><t xml:space="preserve">12<\/t><\/is><\/c>/);
  });

  test('cells are stored as text and a formula-looking cell is not a formula, as openpyxl sees it', { skip: OPENPYXL_GAP ?? false }, (t) => {
    const made = work(t);
    const table = made.write('t.md', '| ID | Text |\n| --- | --- |\n| R-1 | =1+1 |\n| R-2 | 12 |\n| R-3 | @SUM(A1) |\n');
    const out = made.path('t.xlsx');
    assert.equal(run(['write', table, out]).code, 0);
    const cells = inspect(out).cells;
    assert.deepEqual(cells[1], [['R-1', 's'], ['=1+1', 's']]);
    assert.deepEqual(cells[2], [['R-2', 's'], ['12', 's']]);
    assert.deepEqual(cells[3]![1], ['@SUM(A1)', 's']);
  });

  test('a header-only table writes just the header', (t) => {
    const made = work(t);
    const table = made.write('t.md', '| A | B |\n| --- | --- |\n');
    const out = made.path('t.xlsx');
    assert.equal(run(['write', table, out]).code, 0);
    assert.equal(run(['read', out, made.path('t.csv')]).code, 0);
    assert.deepEqual(readCsv(sheetCsv(made, 't')), [['A', 'B']]);
  });

  test('a header-only table writes just the header, as openpyxl sees it', { skip: OPENPYXL_GAP ?? false }, (t) => {
    const made = work(t);
    const out = made.path('t.xlsx');
    assert.equal(run(['write', made.write('t.md', '| A | B |\n| --- | --- |\n'), out]).code, 0);
    assert.deepEqual(inspect(out).cells, [[['A', 's'], ['B', 's']]]);
  });

  test('a row longer than the header is refused with its line and leaves no file', (t) => {
    const made = work(t);
    const table = made.write('t.md', '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 1 | 2 | 3 |\n');
    const result = run(['write', table, made.path('t.xlsx')]);
    assertRefused(made, result, ['t.xlsx', 't.csv']);
    assert.ok(result.stderr.includes('t.md:4'));
    assert.ok(result.stderr.includes('3 cells'));
    assert.deepEqual(tempFiles(made), []);
  });

  test('a control character in a cell is refused and leaves no file', (t) => {
    const made = work(t);
    const table = made.write('t.md', '| A |\n| --- |\n| bad\x01cell |\n');
    assertRefused(made, run(['write', table, made.path('t.xlsx')]), ['t.xlsx']);
    assert.deepEqual(tempFiles(made), []);
  });

  test('writing again replaces an earlier output', (t) => {
    const made = work(t);
    const out = made.path('t.xlsx');
    assert.equal(run(['write', made.write('a.md', '| A |\n| --- |\n| 1 |\n'), out]).code, 0);
    assert.equal(run(['write', made.write('b.md', '| A |\n| --- |\n| 2 |\n'), out]).code, 0);
    assert.equal(run(['read', out, made.path('t.csv')]).code, 0);
    assert.deepEqual(readCsv(sheetCsv(made, 't')), [['A'], ['2']]);
    assert.deepEqual(tempFiles(made), []);
  });

  test('the --csv flag writes CSV with a BOM and no XLSX', (t) => {
    const made = work(t);
    const table = made.write('table.md', TABLE);
    const result = run(['write', table, made.path('trace.xlsx'), '--csv']);
    assert.equal(result.code, 0, result.stderr);
    assert.ok(result.stderr.includes('--csv'));
    assert.equal(existsSync(made.path('trace.xlsx')), false);
    const raw = readFileSync(made.path('trace.csv'));
    assert.ok(raw.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), 'Excel needs the BOM to open Korean and Japanese text');
    assert.equal(raw.toString('utf8').split(BOM).length - 1, 1);
    assert.deepEqual(readCsv(made.path('trace.csv'), true), TABLE_ROWS);
  });

  test('CSV output prefixes a quote to cells that start like a formula', (t) => {
    // Untrusted RFP text must not become a formula when someone opens the CSV (OWASP CSV injection).
    const made = work(t);
    const cells = ['=HEAD', '=1+1', '+cmd', '-2', '@SUM(A1)', 'SFR-001', 'a - b = c + d @ e'];
    const table = made.write('t.md', `| ${[cells[0], '---', ...cells.slice(1)].join(' |\n| ')} |\n`);
    const result = run(['write', table, made.path('t.xlsx'), '--csv']);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('t.csv'), true), [["'=HEAD"], ["'=1+1"], ["'+cmd"], ["'-2"], ["'@SUM(A1)"], ['SFR-001'], ['a - b = c + d @ e']]);
  });

  test('XLSX output keeps a formula-looking cell as typed', (t) => {
    const made = work(t);
    const table = made.write('t.md', '| A |\n| --- |\n| =1+1 |\n');
    assert.equal(run(['write', table, made.path('t.xlsx')]).code, 0);
    assert.equal(run(['read', made.path('t.xlsx'), made.path('t.csv')]).code, 0);
    assert.deepEqual(readCsv(sheetCsv(made, 't')), [['A'], ['=1+1']]);
  });
});

describe('read xlsx', () => {
  test('reads every sheet into its own CSV and lists each', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', buildWorkbook([
      { name: 'First', rows: [['ID', 'Text', 'Qty'], ['R-1', '한글', 3], ['R-2', null, 2.5]] },
      { name: 'Second', rows: [['other']] },
      { name: '한글 시트', rows: [] },
    ]));
    const result = run(['read', source, made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    const [first, second, third] = ['out.1-First.csv', 'out.2-Second.csv', 'out.3-한글_시트.csv'].map((name) => made.path(name)) as [string, string, string];
    assert.deepEqual(result.stdout.split('\n').slice(0, -1), [`sheet 1 First: ${first} (3 rows)`, `sheet 2 Second: ${second} (1 rows)`, `sheet 3 한글 시트: ${third} (0 rows)`]);
    assert.deepEqual(readCsv(first), [['ID', 'Text', 'Qty'], ['R-1', '한글', '3'], ['R-2', '', '2.5']]);
    assert.deepEqual(readCsv(second), [['other']]);
    assert.deepEqual(readCsv(third), []);
    assert.deepEqual(made.csvNames(), ['out.1-First.csv', 'out.2-Second.csv', 'out.3-한글_시트.csv']);
  });

  test('a sheet name is never a path and never a forged output line', (t) => {
    // Sheet names come from the file, so they are cleaned for the file name and escaped on screen.
    const made = work(t);
    const names = ['../../evil', 'a/b\\c', 'x\nsheet 9 forged: /etc/passwd (1 rows)', '..', 't\u202eexe', 'y'.repeat(300)];
    const source = made.write('in.xlsx', buildWorkbook(names.map((name, number) => ({ name, rows: [[String(number)]] }))));
    const result = run(['read', source, made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    const lines = result.stdout.split('\n').slice(0, -1);
    assert.equal(lines.length, names.length, result.stdout);
    lines.forEach((line, index) => {
      assert.match(line, new RegExp(`^sheet ${index + 1} .+: .*out\\.${index + 1}-[^/\\\\]+\\.csv \\(1 rows\\)$`));
      assert.ok(!/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u.test(line.replaceAll(' ', '')), JSON.stringify(line));
    });
    assert.ok(lines[2]!.includes('\\u000a'));
    const files = made.csvNames();
    assert.equal(files.length, names.length, files.join());
    for (const name of files) assert.match(name, /^out\.\d+-[\p{L}\p{N}_-]{1,40}\.csv$/u);
    assert.deepEqual(made.names().filter((name) => !name.endsWith('.csv')), ['in.xlsx']);
    assert.equal(existsSync(join(made.dir, '..', 'evil.csv')), false);
  });

  test('CSV output is UTF-8 without a BOM', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', oneSheet([['ID'], ['한글']]));
    assert.equal(run(['read', source, made.path('out.csv')]).code, 0);
    const raw = readFileSync(sheetCsv(made, 'out', 1, 'S'));
    assert.ok(!raw.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
    assert.ok(raw.includes(Buffer.from('한글')));
  });

  test('a formula is never evaluated and a text formula stays text', (t) => {
    const made = work(t);
    // A formula with no stored value reads as an empty cell, not as 2.
    assert.deepEqual(readOne(made, [['a', 'b'], [{ formula: '=1+1' }, { formula: '=HYPERLINK("x")' }], ['end', 'end']]), [['a', 'b'], ['', ''], ['end', 'end']]);
    // A text cell that merely starts with = is text and comes back as typed.
    const table = made.write('t.md', '| a |\n| --- |\n| =1+1 |\n');
    assert.equal(run(['write', table, made.path('t.xlsx')]).code, 0);
    assert.equal(run(['read', made.path('t.xlsx'), made.path('t.csv')]).code, 0);
    assert.deepEqual(readCsv(sheetCsv(made, 't')), [['a'], ['=1+1']]);
  });

  test('read stays faithful to a text cell that starts with a formula character', (t) => {
    const made = work(t);
    assert.deepEqual(readOne(made, [['a'], ['-2'], ['+cmd']]), [['a'], ['-2'], ['+cmd']]);
    const table = made.write('t.md', '| a |\n| --- |\n| =1+1 |\n');
    assert.equal(run(['write', table, made.path('t.xlsx')]).code, 0);
    assert.equal(run(['read', made.path('t.xlsx'), made.path('t.csv')]).code, 0);
    assert.deepEqual(readCsv(sheetCsv(made, 't')), [['a'], ['=1+1']]);
  });

  test('a date cell reads as ISO text', (t) => {
    assert.deepEqual(readOne(work(t), [['when'], [{ date: '2026-12-14T09:30:00' }]]), [['when'], ['2026-12-14T09:30:00']]);
  });

  test('blank rows inside are kept and formatted empty rows at the end are dropped', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', buildWorkbook([{ name: 'S', rows: [['a', 'x'], [], ['b', 'y']], styled: [[10, 1]] }]));
    assert.equal(run(['read', source, made.path('out.csv')]).code, 0);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'S')), [['a', 'x'], ['', ''], ['b', 'y']]);
  });

  test('the input is not modified and a repeat run gives the same CSV', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', oneSheet([['a', 'b'], ['1', '2']]));
    const before = digest(source);
    assert.equal(run(['read', source, made.path('one.csv')]).code, 0);
    assert.equal(run(['read', source, made.path('two.csv')]).code, 0);
    assert.equal(digest(source), before);
    assert.equal(digest(sheetCsv(made, 'one', 1, 'S')), digest(sheetCsv(made, 'two', 1, 'S')));
  });

  test('a zip that is not a workbook is refused', (t) => {
    const made = work(t);
    const broken = made.write('broken.xlsx', buildZip([{ name: 'hello.txt', data: Buffer.from('not a workbook') }]));
    assertRefused(made, run(['read', broken, made.path('out.csv')]), ['out.csv']);
  });

  test('a cell text never runs anything', (t) => {
    const made = work(t);
    const marker = made.path('ran');
    const payload = `$(touch ${marker}); \`touch ${marker}\`; ; touch ${marker}`;
    assert.deepEqual(readOne(made, [['a'], [payload]]), [['a'], [payload]]);
    assert.equal(existsSync(marker), false);
  });

  test('a symlink where a later sheet would go is refused and nothing is written', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', buildWorkbook([{ name: 'First', rows: [['a']] }, { name: 'Second', rows: [['b']] }]));
    const victim = made.write('victim.txt', 'keep me');
    if (!made.link('out.2-Second.csv', victim)) return t.skip('cannot make a symlink here');
    assertRefused(made, run(['read', source, made.path('out.csv')]), ['out.1-First.csv']);
    assert.equal(readFileSync(victim, 'utf8'), 'keep me');
    assert.deepEqual(tempFiles(made), []);
  });
});

describe('read limits', () => {
  // What `read` writes is bounded; a workbook over a bound is refused (exit 2), never cut short. Each limit is tested
  // at the limit (passes) and one over (refused).
  function refusedNothingWritten(made: Work, result: RunResult, ...words: string[]): void {
    assertRefused(made, result);
    for (const word of words) assert.ok(result.stderr.includes(word), `${word} in ${result.stderr}`);
    assert.deepEqual(made.csvNames(), [], 'a refused read leaves no CSV');
    assert.deepEqual(tempFiles(made), [], 'no temp file');
  }

  test('the documented limits are the constants', () => {
    const header = readFileSync(SCRIPT, 'utf8').split('\nimport ')[0]!;
    for (const text of [`${DEFAULT_LIMITS.maxColumns} columns`, `${DEFAULT_LIMITS.maxCells.toLocaleString('en-US')} cells`, `${DEFAULT_LIMITS.maxSheets} sheets`, `${DEFAULT_LIMITS.maxCsvBytes / 2 ** 20} MiB`, `${DEFAULT_LIMITS.maxUnpackedBytes / 2 ** 20} MiB`]) {
      assert.ok(header.includes(text), text);
    }
    assert.ok(DEFAULT_LIMITS.maxColumns >= 50, 'a real register is wider than a few columns');
  });

  test('columns at the limit pass and one over is refused', (t) => {
    const made = work(t);
    const passing = made.write('ok.xlsx', oneSheet([['a', 'b', 'c'], ['1', '2', '3']]));
    const result = run(['read', passing, made.path('ok.csv')], { maxColumns: 3 });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'ok', 1, 'S')), [['a', 'b', 'c'], ['1', '2', '3']]);
    const over = made.write('over.xlsx', oneSheet([['a', 'b', 'c', 'd'], ['1', '2', '3', '4']]));
    const refused = run(['read', over, made.path('over.csv')], { maxColumns: 3 });
    assertRefused(made, refused);
    assert.ok(refused.stderr.includes('4 columns'));
    assert.ok(refused.stderr.includes('more than the 3'));
    assert.equal(existsSync(sheetCsv(made, 'over', 1, 'S')), false);
  });

  test('the default column limit is hit by a workbook one column over', (t) => {
    const made = work(t);
    const width = DEFAULT_LIMITS.maxColumns;
    const ok = made.write('ok.xlsx', oneSheet([Array<string>(width).fill('x')]));
    assert.equal(run(['read', ok, made.path('ok.csv')]).code, 0);
    const over = made.write('over.xlsx', oneSheet([Array<string>(width + 1).fill('x')]));
    assertRefused(made, run(['read', over, made.path('over.csv')]));
    assert.equal(existsSync(sheetCsv(made, 'over', 1, 'S')), false);
  });

  test('a small sparse wide sheet is refused, not expanded into a huge CSV', (t) => {
    // One far cell (XFD, column 16384) used to turn a few KB into rows of 16384 commas.
    const made = work(t);
    const rows: Cell[][] = [['x']];
    while (rows.length < 39) rows.push([]);
    rows.push([...Array<null>(16383).fill(null), 'y']);
    const source = made.write('sparse.xlsx', oneSheet(rows));
    assert.ok(statSync(source).size < 20000);
    refusedNothingWritten(made, run(['read', source, made.path('out.csv')]), 'columns');
  });

  test('cells at the limit pass and one over is refused', (t) => {
    const made = work(t);
    const passing = made.write('ok.xlsx', oneSheet([['a', 'b', 'c'], ['d', 'e', 'f']]));
    assert.equal(run(['read', passing, made.path('ok.csv')], { maxCells: 6 }).code, 0);
    const over = made.write('over.xlsx', oneSheet([['a', 'b', 'c'], ['d', 'e', 'f'], ['g']]));
    const result = run(['read', over, made.path('over.csv')], { maxCells: 6 });
    assertRefused(made, result);
    assert.ok(result.stderr.includes('cells'));
    assert.equal(existsSync(sheetCsv(made, 'over', 1, 'S')), false);
  });

  test('the cell limit counts every sheet together', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', buildWorkbook([{ name: 'A', rows: [['a', 'b', 'c']] }, { name: 'B', rows: [['d', 'e', 'f']] }]));
    assert.equal(run(['read', source, made.path('ok.csv')], { maxCells: 6 }).code, 0);
    assertRefused(made, run(['read', source, made.path('over.csv')], { maxCells: 5 }));
    assert.equal(existsSync(sheetCsv(made, 'over', 1, 'A')), false, 'the first sheet is not kept when the second fails');
    assert.equal(existsSync(sheetCsv(made, 'over', 2, 'B')), false);
    assert.deepEqual(tempFiles(made), []);
  });

  test('blank rows between cells count as written cells', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', oneSheet([['a', 'b'], [], [], ['c', 'd']]));
    assert.equal(run(['read', source, made.path('ok.csv')], { maxCells: 8 }).code, 0);
    assertRefused(made, run(['read', source, made.path('over.csv')], { maxCells: 7 }));
  });

  test('CSV bytes at the limit pass and one over is refused', (t) => {
    // One row is its text plus the two characters of the row end: 8 + 2 = 10 bytes.
    const made = work(t);
    const ok = made.write('ok.xlsx', oneSheet([['abcdefgh']]));
    const result = run(['read', ok, made.path('ok.csv')], { maxCsvBytes: 10 });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(statSync(sheetCsv(made, 'ok', 1, 'S')).size, 10);
    const over = made.write('over.xlsx', oneSheet([['abcdefghi']]));
    const refused = run(['read', over, made.path('over.csv')], { maxCsvBytes: 10 });
    assertRefused(made, refused);
    assert.ok(refused.stderr.includes('bytes'));
    assert.equal(existsSync(sheetCsv(made, 'over', 1, 'S')), false);
  });

  test('the byte limit counts UTF-8 bytes, not characters', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', oneSheet([['한글']])); // 6 bytes + 2
    assert.equal(run(['read', source, made.path('ok.csv')], { maxCsvBytes: 8 }).code, 0);
    assertRefused(made, run(['read', source, made.path('over.csv')], { maxCsvBytes: 7 }));
  });

  test('sheets at the limit pass and one over is refused', (t) => {
    const made = work(t);
    const two = made.write('two.xlsx', buildWorkbook([{ name: 'A', rows: [['a']] }, { name: 'B', rows: [['b']] }]));
    const result = run(['read', two, made.path('ok.csv')], { maxSheets: 2 });
    assert.equal(result.code, 0, result.stderr);
    const three = made.write('three.xlsx', buildWorkbook([{ name: 'A', rows: [['a']] }, { name: 'B', rows: [['b']] }, { name: 'C', rows: [['c']] }]));
    const refused = run(['read', three, made.path('over.csv')], { maxSheets: 2 });
    assertRefused(made, refused);
    assert.ok(refused.stderr.includes('3 sheets'));
    assert.equal(existsSync(sheetCsv(made, 'over', 1, 'A')), false);
  });

  test('a refused read keeps the files of an earlier read', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', oneSheet([['a', 'b', 'c', 'd']]));
    const earlier = made.write('out.1-S.csv', 'earlier\n');
    assertRefused(made, run(['read', source, made.path('out.csv')], { maxColumns: 3 }));
    assert.equal(readFileSync(earlier, 'utf8'), 'earlier\n');
  });
});

describe('trailing empty cells', () => {
  // The column limit counts the cells a row holds up to its last value. An empty cell with only a format, far to the
  // right, is not a column; a value there still is.
  test('a formatting-only cell far to the right does not count', (t) => {
    const made = work(t);
    const source = made.write('fmt.xlsx', buildWorkbook([{ name: 'S', rows: [['a', 'b'], ['1', '2']], styled: [[2, 250]] }]));
    const result = run(['read', source, made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'S')), [['a', 'b'], ['1', '2']]);
  });

  test('a real value far to the right is still refused', (t) => {
    const made = work(t);
    const far: Cell[] = ['x', ...Array<null>(248).fill(null), 'y']; // a value in column 250
    const source = made.write('far.xlsx', oneSheet([['a', 'b'], far]));
    const result = run(['read', source, made.path('out.csv')]);
    assertRefused(made, result, ['out.1-S.csv']);
    assert.ok(result.stderr.includes('250 columns'));
  });

  test("a far value in a sparse sheet (column XFD) is still refused", (t) => {
    const made = work(t);
    const rows: Cell[][] = [['x']];
    while (rows.length < 39) rows.push([]);
    rows.push([...Array<null>(16383).fill(null), 'y']);
    assertRefused(made, run(['read', made.write('sparse.xlsx', oneSheet(rows)), made.path('out.csv')]), ['out.1-S.csv']);
  });

  test('an empty cell in the middle of a row stays', (t) => {
    const made = work(t);
    assert.deepEqual(readOne(made, [['a', null, 'c'], ['1', '2', null]]), [['a', '', 'c'], ['1', '2']]);
  });
});

describe('RowStream', () => {
  // Trailing empty cells are dropped from each row; blank rows follow the rule of the rows around them.
  function rowsOf(...raw: (string | null)[][]): string[][] {
    const rows: string[][] = [];
    const stream = new RowStream((row) => rows.push(row));
    for (const row of raw) stream.add(row.map((value) => value ?? ''));
    return rows;
  }

  test('trailing empty cells are dropped and inner ones kept', () => {
    assert.deepEqual(rowsOf(['a', 'b', null, ''], ['a', null, 'c', null, null]), [['a', 'b'], ['a', '', 'c']]);
  });

  test('a blank row between rows is as wide as the row after it', () => {
    assert.deepEqual(rowsOf(['a', 'x', null], [null, null, null], ['b', 'y', null]), [['a', 'x'], ['', ''], ['b', 'y']]);
  });

  test('blank rows at the end are left out and a far value is kept', () => {
    const wide: (string | null)[] = ['x', ...Array<null>(248).fill(null), 'y'];
    const rows = rowsOf(wide, Array<null>(300).fill(null), Array<null>(300).fill(null));
    assert.deepEqual([rows.length, rows[0]!.length], [1, 250]);
  });

  test('blank rows counted in bulk come out one by one before the next row', () => {
    const rows: string[][] = [];
    const stream = new RowStream((row) => rows.push(row));
    stream.addBlank(3);
    stream.add(['a', 'b']);
    assert.deepEqual(rows, [['', ''], ['', ''], ['', ''], ['a', 'b']]);
  });
});

describe('write rows within limits', () => {
  // The same limits without a workbook: writeRows takes any rows, so the edges run directly.
  function rowsFile(made: Work, rows: string[][], limits: { maxColumns: number; maxCells: number; maxBytes: number }, label = "sheet 1 'S'"): { count: number; target: string } {
    const target = made.path('o.csv');
    return { count: writeRows(rows, target, label, new Budget(limits)), target };
  }

  test('columns edge', (t) => {
    const made = work(t);
    const { count, target } = rowsFile(made, [['a', 'b', 'c']], { maxColumns: 3, maxCells: 100, maxBytes: 1000 });
    assert.equal(count, 1);
    assert.equal(readFileSync(target, 'utf8'), 'a,b,c\r\n');
    assert.throws(() => rowsFile(made, [['a', 'b', 'c', 'd']], { maxColumns: 3, maxCells: 100, maxBytes: 1000 }), /sheet 1 'S'.*4 columns.*more than the 3/);
  });

  test('cells edge', (t) => {
    const made = work(t);
    rowsFile(made, [['a', 'b'], ['c', 'd']], { maxColumns: 2, maxCells: 4, maxBytes: 1000 });
    assert.throws(() => rowsFile(made, [['a', 'b'], ['c', 'd'], ['e']], { maxColumns: 2, maxCells: 4, maxBytes: 1000 }), /cells/);
  });

  test('bytes edge', (t) => {
    const made = work(t);
    rowsFile(made, [['abcdefgh']], { maxColumns: 2, maxCells: 100, maxBytes: 10 });
    assert.throws(() => rowsFile(made, [['abcdefghi']], { maxColumns: 2, maxCells: 100, maxBytes: 10 }), /bytes/);
  });

  test('an empty sheet is an empty file and zero rows', (t) => {
    const made = work(t);
    const { count, target } = rowsFile(made, [], { maxColumns: 2, maxCells: 0, maxBytes: 0 });
    assert.deepEqual([count, readFileSync(target).length], [0, 0]);
  });

  test('the budget is shared between calls', (t) => {
    const made = work(t);
    const budget = new Budget({ maxColumns: 3, maxCells: 5, maxBytes: 1000 });
    writeRows([['a', 'b', 'c']], made.path('1.csv'), "sheet 1 'A'", budget);
    assert.throws(() => writeRows([['d', 'e', 'f']], made.path('2.csv'), "sheet 2 'B'", budget), /cells/);
  });

  test('safeSheetName', () => {
    const cases: Record<string, string> = {
      First: 'First', '한글 시트': '한글_시트', '../../evil': 'evil', 'a/b\\c': 'a_b_c', '..': 'sheet', '': 'sheet', 'a  b\t\nc': 'a_b_c',
      't\u202eexe': 't_exe', ['y'.repeat(300)]: 'y'.repeat(40), '-x-': 'x', 'Sheet-1_a': 'Sheet-1_a', '😀 smile': 'smile',
    };
    for (const [name, safe] of Object.entries(cases)) assert.equal(safeSheetName(name), safe, JSON.stringify(name));
  });

  test('shownName escapes what cannot be printed', () => {
    assert.equal(shownName('a\nb'), 'a\\u000ab');
    assert.equal(shownName('한글 시트 1'), '한글 시트 1');
    assert.equal(shownName('t\u202eexe'), 't\\u202eexe');
    assert.equal(shownName('a\u{e0001}b'), 'a\\U000e0001b');
    assert.ok(!/[\p{Cc}\p{Cf}]/u.test(shownName('x\x1b[31m\x7f')));
    const long = shownName('y'.repeat(300));
    assert.ok(long.endsWith('...') && long.length < 100, long);
  });
});

describe('input checks', () => {
  test('write refuses bad paths and tables', (t) => {
    const made = work(t);
    const table = made.write('table.md', TABLE);
    made.write('empty.md', 'no table here, | just a pipe\n');
    made.write('nosep.md', '| A | B |\n| 1 | 2 |\n');
    made.write('adir/keep.txt', 'x');
    const cases: Record<string, [string[], string[]]> = {
      'missing input': [['write', made.path('nothere.md'), made.path('o.xlsx')], ['o.xlsx']],
      'input is a directory': [['write', made.path('adir'), made.path('o.xlsx')], ['o.xlsx']],
      'no table': [['write', made.path('empty.md'), made.path('o.xlsx')], ['o.xlsx']],
      'header without separator': [['write', made.path('nosep.md'), made.path('o.xlsx')], ['o.xlsx']],
      'output is a directory': [['write', table, made.path('adir')], []],
      'output would overwrite the input': [['write', table, table], []],
      'output parent is missing': [['write', table, made.path('nope', 'o.xlsx')], ['nope']],
    };
    for (const [label, [args, absent]] of Object.entries(cases)) {
      const before = digest(table);
      assertRefused(made, run(args), absent);
      assert.equal(digest(table), before, label);
    }
    assert.deepEqual(tempFiles(made), []);
  });

  test('a CSV that would overwrite the input leaves it untouched', (t) => {
    const made = work(t);
    const source = made.write('t.csv', TABLE);
    const before = digest(source);
    assertRefused(made, run(['write', source, made.path('t.xlsx'), '--csv']));
    assert.equal(digest(source), before);
  });

  test('a symlink as output is refused even to another file', (t) => {
    const made = work(t);
    const table = made.write('table.md', TABLE);
    const victim = made.write('victim.txt', 'keep me');
    if (!made.link('link.csv', victim)) return t.skip('cannot make a symlink here');
    assertRefused(made, run(['write', table, made.path('link.xlsx'), '--csv']));
    assert.equal(readFileSync(victim, 'utf8'), 'keep me');
  });

  test('read refuses bad paths', (t) => {
    const made = work(t);
    made.write('plain.xlsx', 'this is text, not a zip');
    made.write('adir/keep.txt', 'x');
    const source = made.write('real.xlsx', buildZip([{ name: 'x', data: Buffer.from('y') }]));
    const cases: Record<string, [string[], string[]]> = {
      'missing input': [['read', made.path('nothere.xlsx'), made.path('o.csv')], ['o.csv']],
      'input is a directory': [['read', made.path('adir'), made.path('o.csv')], ['o.csv']],
      'input is not a zip': [['read', made.path('plain.xlsx'), made.path('o.csv')], ['o.csv']],
      'output is a directory': [['read', source, made.path('adir')], []],
      'output would overwrite the input': [['read', source, source], []],
      'output parent is missing': [['read', source, made.path('nope', 'o.csv')], ['nope']],
    };
    for (const [label, [args, absent]] of Object.entries(cases)) {
      const before = digest(source);
      assertRefused(made, run(args), absent);
      assert.equal(digest(source), before, label);
    }
  });

  test('an output that is a symlink to the input is refused', (t) => {
    const made = work(t);
    const source = made.write('real.xlsx', buildZip([{ name: 'x', data: Buffer.from('y') }]));
    if (!made.link('link.csv', source)) return t.skip('cannot make a symlink here');
    const before = digest(source);
    assertRefused(made, run(['read', source, made.path('link.csv')]));
    assert.equal(digest(source), before);
  });

  test('usage errors exit 2', () => {
    for (const args of [[], ['write'], ['write', 'a.md'], ['read', 'a.xlsx'], ['convert', 'a', 'b'], ['write', 'a.md', 'b.xlsx', '--nope'], ['read', 'a.xlsx', 'b.csv', '--csv']]) {
      const result = run(args);
      assert.equal(result.code, 2, JSON.stringify(args));
      assert.match(result.stderr.toLowerCase(), /usage/);
      assert.equal(result.stdout, '');
    }
  });

  test('the help text is printed on stdout with exit 0', () => {
    for (const args of [['-h'], ['--help'], ['write', '-h'], ['read', '--help']]) {
      const result = run(args);
      assert.equal(result.code, 0);
      assert.match(result.stdout, /^usage: xlsx\.mts/);
      assert.equal(result.stderr, '');
    }
  });

  test('the unpacked size guard at the limit and one over', (t) => {
    const made = work(t);
    const bomb = made.write('bomb.xlsx', buildZip([{ name: 'a', data: Buffer.alloc(600) }, { name: 'b', data: Buffer.alloc(400) }]));
    checkUnpackedSize(bomb, 1000); // exactly the limit passes
    assert.throws(() => checkUnpackedSize(bomb, 999), /unpacks to 1000 bytes, more than the 999 allowed/);
    const result = run(['read', bomb, made.path('out.csv')], { maxUnpackedBytes: 999 });
    assertRefused(made, result, ['out.csv']);
    assert.ok(result.stderr.includes('unpacks to'));
  });

  test('csvSafe prefixes every formula start, including tab and carriage return', () => {
    // A tab or CR cannot survive the trimming of a Markdown cell, so the guard is tested on the function.
    for (const start of ['=', '+', '-', '@', '\t', '\r']) assert.equal(csvSafe(`${start}x`), `'${start}x`, JSON.stringify(start));
    for (const text of ['', 'SFR-001', 'a=b', ' =1', "'=1", 'x\t']) assert.equal(csvSafe(text), text, JSON.stringify(text));
  });

  test('writeCsv applies csvSafe to every row including the header', (t) => {
    const made = work(t);
    writeCsv([['=h', 'ok'], ['\tx', '-1']], made.path('o.csv'));
    assert.deepEqual(readCsv(made.path('o.csv'), true), [["'=h", 'ok'], ["'\tx", "'-1"]]);
    assert.ok(readFileSync(made.path('o.csv'), 'utf8').startsWith(BOM));
  });

  test('csvLine quotes the way Python csv does', () => {
    assert.equal(csvLine(['a', 'b']), 'a,b\r\n');
    assert.equal(csvLine(['a,b', 'c"d', 'e\nf', 'g\rh', ' i ']), '"a,b","c""d","e\nf","g\rh", i \r\n');
    assert.equal(csvLine(['']), '""\r\n');
    assert.equal(csvLine(['', '']), ',\r\n');
    assert.equal(csvLine(['x', '']), 'x,\r\n');
  });

  test('shownPath prints a path as it was typed, minus empty and . parts', () => {
    assert.equal(shownPath('./a//b.csv'), 'a/b.csv');
    assert.equal(shownPath('sub/../out.csv'), 'sub/../out.csv');
    assert.equal(shownPath(''), '.');
    assert.equal(shownPath('/tmp/x/'), '/tmp/x');
  });
});

describe('one table per file', () => {
  // A file holds one table. A second table, or a table row after the first table has ended, is bad input (exit 2, with
  // the file and line), not rows that are silently left out. The table is read before the choice of output.
  const FRONT_MATTER = '---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n';
  const ONE = '| A | B |\n| --- | --- |\n| 1 | 2 |\n';

  function writeCsvOf(made: Work, text: string): RunResult {
    return run(['write', made.write('t.md', text), made.path('o.xlsx'), '--csv']);
  }

  test('a second table is refused and names the file and its line', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, `${ONE}\nMore.\n\n| C | D |\n| --- | --- |\n| 3 | 4 |\n`);
    assertRefused(made, result, ['o.csv', 'o.xlsx']);
    assert.ok(result.stderr.includes('t.md:7'));
  });

  test('table rows after a blank line are refused', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, `${ONE}\n| 3 | 4 |\n`);
    assertRefused(made, result, ['o.csv']);
    assert.ok(result.stderr.includes('t.md:5'));
  });

  test('a second table without outer pipes is refused', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, `${ONE}\nC | D\n--- | ---\n3 | 4\n`);
    assertRefused(made, result, ['o.csv']);
    assert.ok(result.stderr.includes('t.md:5'));
  });

  test('a fenced table after the first table is ignored', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, `${ONE}\n\`\`\`\n| C | D |\n| --- | --- |\n| 3 | 4 |\n\`\`\`\n`);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('o.csv'), true), [['A', 'B'], ['1', '2']]);
  });

  test('a fenced table before the real table is skipped', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, `~~~\n| X | Y |\n| - | - |\n| no | no |\n~~~\n\n${ONE}`);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('o.csv'), true), [['A', 'B'], ['1', '2']]);
  });

  test('prose with a pipe after the table is ignored', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, `${ONE}\nUse a | b | c here.\nA | B\n`);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('o.csv'), true), [['A', 'B'], ['1', '2']]);
  });

  test('front matter above the table is not a table', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, FRONT_MATTER + ONE);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('o.csv'), true), [['A', 'B'], ['1', '2']]);
  });

  test('front matter and a second table are still refused', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, `${FRONT_MATTER}${ONE}\n| C |\n| --- |\n`);
    assertRefused(made, result, ['o.csv']);
    assert.ok(result.stderr.includes('t.md:'));
  });

  test('a table that ends at the end of the file without a newline is read', (t) => {
    const made = work(t);
    const result = writeCsvOf(made, '| A | B |\n| --- | --- |\n| 1 | 2 |');
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('o.csv'), true), [['A', 'B'], ['1', '2']]);
  });

  test('a line that starts with | and does not end with | is refused wherever it stands', () => {
    assert.throws(() => parseTable('intro\n| A | B |\n| --- | --- |\n| 1 | 2\n', 't.md'), /t\.md:4: a line that starts with \|/);
    assert.throws(() => parseTable('| A |\n| --- |\n| 1 \\|\n', 't.md'), /t\.md:3/);
  });

  test('every Python line end splits a line, like splitlines()', () => {
    assert.deepEqual(parseTable('| A | B |\r\n| --- | --- |\r\n| 1 | 2 |\r\n'), [['A', 'B'], ['1', '2']]);
    assert.deepEqual(parseTable('| A |\r| --- |\r| 1 |'), [['A'], ['1']]);
    assert.deepEqual(parseTable('| A |\u2028| --- |\u2028| x |'), [['A'], ['x']]);
  });
});

describe('wide rows', () => {
  // Rows are as wide as the header; a shorter row is padded, a wider one is bad input.
  test('a wider row is refused with its line', (t) => {
    const made = work(t);
    const table = made.write('t.md', 'intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 1 | 2 | 3 |\n');
    const result = run(['write', table, made.path('o.xlsx'), '--csv']);
    assertRefused(made, result, ['o.csv']);
    assert.ok(result.stderr.includes('t.md:6'));
    assert.match(result.stderr, /3 cells.*header has 2/);
  });

  test('a row as wide as the header and a shorter one are read', (t) => {
    const made = work(t);
    const table = made.write('t.md', '| A | B |\n| --- | --- |\n| 1 | 2 |\n| only |\n');
    const result = run(['write', table, made.path('o.xlsx'), '--csv']);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('o.csv'), true), [['A', 'B'], ['1', '2'], ['only', '']]);
  });

  test('an escaped pipe does not widen a row', (t) => {
    const made = work(t);
    const table = made.write('t.md', '| A | B |\n| --- | --- |\n| a \\| b | 2 |\n');
    const result = run(['write', table, made.path('o.xlsx'), '--csv']);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(made.path('o.csv'), true), [['A', 'B'], ['a | b', '2']]);
  });
});

describe('needs only Node', () => {
  // What the old tests checked as the CSV fallback without uv or openpyxl: now no tool is needed at all.
  test('write and read run with an empty PATH', (t) => {
    const made = work(t);
    const table = made.write('table.md', TABLE);
    const env = { PATH: '' };
    const written = spawnXlsx(['write', table, made.path('trace.xlsx')], { env, cwd: made.dir });
    assert.equal(written.status, 0, written.stderr);
    const back = spawnXlsx(['read', made.path('trace.xlsx'), made.path('back.csv')], { env, cwd: made.dir });
    assert.equal(back.status, 0, back.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'back')), TRAILING_EMPTIES_DROPPED);
  });

  test('the script and its parts import only Node built-ins and each other', () => {
    const lib = join(REPO, 'skills', 'nexus-arch', 'scripts', 'lib');
    const files = [SCRIPT, ...readdirSync(lib).map((name) => join(lib, name))];
    assert.ok(files.length >= 7);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const imported = [...source.matchAll(/^import (?:[^'"]*from )?['"]([^'"]+)['"]/gm)].map((match) => match[1]!);
      for (const name of imported) assert.ok(name.startsWith('node:') || /^\.\/(lib\/)?xlsx-[a-z]+\.mts$/.test(name), `${file}: ${name}`);
      assert.ok(source.split('\n').length <= 800, `${file} is longer than 800 lines`);
    }
  });

  test('it is a program when run and a module when imported', (t) => {
    const made = work(t);
    const result = spawnXlsx([], { cwd: made.dir });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^usage: xlsx\.mts/);
    assert.equal(result.stdout, '');
    const imported = spawnXlsx(['--help']);
    assert.equal(imported.status, 0);
  });
});

describe('workbooks made before the port read to the recorded CSV', () => {
  // SPEC-20261216-xlsx-ts REQ-3: byte-identical CSV, the same stdout lines and exit code.
  const folders = readdirSync(FIXTURES).filter((name) => name.endsWith('.expected')).sort();

  test('the fixtures are there', () => {
    assert.ok(folders.length >= 20, `${folders.length} fixture folders`);
    for (const folder of folders) assert.ok(existsSync(join(FIXTURES, folder.replace('.expected', '.xlsx'))), folder);
  });

  for (const folder of folders) {
    const stem = folder.replace('.expected', '');
    test(`${stem} reads the same`, (t) => {
      const made = work(t);
      copyFileSync(join(FIXTURES, `${stem}.xlsx`), made.path('in.xlsx'));
      const result = run(['read', made.path('in.xlsx'), made.path('out.csv')]);
      const expectedStdout = readFileSync(join(FIXTURES, folder, 'stdout.txt'), 'utf8');
      assert.equal(result.code, Number(readFileSync(join(FIXTURES, folder, 'exit.txt'), 'utf8').trim()), result.stderr);
      assert.equal(result.stdout.split(`${made.dir}/`).join(''), expectedStdout);
      const expected = readdirSync(join(FIXTURES, folder)).filter((name) => name.endsWith('.csv')).sort();
      assert.deepEqual(made.csvNames(), expected);
      for (const name of expected) {
        const got = readFileSync(made.path(name));
        const want = readFileSync(join(FIXTURES, folder, name));
        assert.ok(got.equals(want), `${name}\n got ${JSON.stringify(got.toString().slice(0, 400))}\nwant ${JSON.stringify(want.toString().slice(0, 400))}`);
      }
      assert.deepEqual(tempFiles(made), []);
    });
  }

  test('write --csv of the sample table gives the recorded bytes', (t) => {
    const made = work(t);
    copyFileSync(join(FIXTURES, 'table.md'), made.path('table.md'));
    assert.equal(run(['write', made.path('table.md'), made.path('out.xlsx'), '--csv']).code, 0);
    assert.ok(readFileSync(made.path('out.csv')).equals(readFileSync(join(FIXTURES, 'table.expected.csv'))));
  });

  test('the XLSX written for the sample table reads back to the same rows with this script and with openpyxl', { skip: OPENPYXL_GAP ?? false }, (t) => {
    const made = work(t);
    copyFileSync(join(FIXTURES, 'table.md'), made.path('table.md'));
    const out = made.path('out.xlsx');
    assert.equal(run(['write', made.path('table.md'), out]).code, 0);
    const info = inspect(out);
    assert.equal(info.freeze, 'A2');
    assert.deepEqual(info.header_bold, [true, true, true]);
    assert.deepEqual(info.cells.map((row) => row.map(([value]) => value ?? '')), TABLE_ROWS);
    assert.deepEqual(info.cells.slice(1).flat().map(([, type]) => type).filter((type) => type !== 's' && type !== 'n'), []);
  });
});

interface CliCase {
  name: string;
  setup: string[][];
  args: string[];
  exit: number;
  stdout: string;
  stderrStarts: string;
  created: string[];
}

describe('command-line cases recorded from xlsx.py', () => {
  // cli.expected.json: for each case the arguments, the exit code, stdout and the files that appeared, as the old script
  // gave them. Only the program name in front of a message changed (xlsx.py -> xlsx.mts).
  const cases = JSON.parse(readFileSync(join(FIXTURES, 'cli.expected.json'), 'utf8')) as CliCase[];
  const rename = (text: string): string => text.replaceAll('xlsx.py: ', 'xlsx.mts: ');

  function listing(made: Work, folder = ''): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(made.path(folder), { withFileTypes: true })) {
      const relative = join(folder, entry.name);
      found.push(relative);
      if (entry.isDirectory()) found.push(...listing(made, relative));
    }
    return found.sort();
  }

  test('there are cases', () => {
    assert.ok(cases.length >= 30);
  });

  // Since 1.3.1 an output name must end in .csv (read) and the files go under the working or the temporary folder, so
  // these recorded cases, which the old script accepted, are refused now: nothing is written.
  const refusedSince131 = new Set(['read-output-without-suffix', 'read-output-hidden-name', 'read-output-trailing-dot']);

  for (const recorded of cases) {
    const spec: CliCase = refusedSince131.has(recorded.name) ? { ...recorded, exit: 2, stdout: '', stderrStarts: 'xlsx.py: ', created: [] } : recorded;
    test(spec.name, (t) => {
      const made = work(t);
      for (const [kind, name, extra] of spec.setup as [string, string, string][]) {
        if (kind === 'copy') copyFileSync(join(FIXTURES, name), made.path(extra));
        else if (kind === 'text') made.write(name, extra);
        else if (kind === 'mkdir') made.mkdir(name);
        else if (kind === 'symlink') {
          if (!made.link(name, extra)) return t.skip('cannot make a symlink here');
        } else if (kind === 'zip') made.write(name, buildZip([{ name: 'hello.txt', data: Buffer.from('not a workbook') }]));
      }
      const before = listing(made);
      const result = spawnXlsx(spec.args, { cwd: made.dir });
      assert.equal(result.status, spec.exit, result.stderr);
      assert.equal(result.stdout, rename(spec.stdout));
      const first = result.stderr.trim().split('\n')[0] ?? '';
      if (spec.stderrStarts) assert.ok(first.startsWith(rename(spec.stderrStarts)), first);
      else assert.equal(first, '');
      const created = listing(made).filter((name) => !before.includes(name));
      assert.deepEqual(created.sort(), [...spec.created].sort());
      if (existsSync(made.path('victim.txt'))) assert.equal(readFileSync(made.path('victim.txt'), 'utf8'), 'keep me');
      assert.deepEqual(readdirSync(made.dir).filter((name) => name.startsWith('.') && name !== '.csv' && !name.startsWith('.csv.')), []);
    });
  }
});

/** The position of a part's entry in the central directory of a zip built by `buildZip`. */
function centralEntry(zip: Buffer, name: string): number {
  let at = zip.readUInt32LE(zip.length - 22 + 16);
  const count = zip.readUInt16LE(zip.length - 22 + 10);
  for (let n = 0; n < count; n++) {
    const length = zip.readUInt16LE(at + 28);
    if (zip.subarray(at + 46, at + 46 + length).toString() === name) return at;
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error(`no entry ${name}`);
}

/** A zip with one stored (not deflated) part, written by hand. */
function storedZip(name: string, data: Buffer, crc: number): Buffer {
  const nameBytes = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + nameBytes.length, 12);
  end.writeUInt32LE(local.length + nameBytes.length + data.length, 16);
  return Buffer.concat([local, nameBytes, data, central, nameBytes, end]);
}

describe('zip reader', () => {
  const sheetRows: Cell[][] = [['a', 'b'], ['1', '2']];

  test('reads deflated parts, empty ones too', () => {
    const archive = ZipArchive.open(buildZip([{ name: 'a.txt', data: Buffer.from('hello hello hello hello') }, { name: 'dir/b.txt', data: Buffer.alloc(0) }]));
    assert.equal(archive.read('a.txt').toString(), 'hello hello hello hello');
    assert.equal(archive.read('dir/b.txt').length, 0);
    assert.equal(archive.unpackedBytes, 23);
  });

  test('reads a stored part, and refuses one with a wrong CRC', () => {
    const data = Buffer.from('plain');
    assert.equal(ZipArchive.open(storedZip('s.txt', data, crc32(data))).read('s.txt').toString(), 'plain');
    assert.throws(() => ZipArchive.open(storedZip('s.txt', data, crc32(data) ^ 1)).read('s.txt'), /CRC/);
  });

  test('a part that is not there is an error', () => {
    assert.throws(() => ZipArchive.open(buildZip([{ name: 'a', data: Buffer.from('x') }])).read('b'), /no part b/);
  });

  test('a part that inflates to more than its declared size is refused (the size is checked as it is inflated)', () => {
    const zip = buildZip([{ name: 'a', data: Buffer.alloc(100_000) }]);
    zip.writeUInt32LE(10, centralEntry(zip, 'a') + 24);
    assert.throws(() => ZipArchive.open(zip).read('a'), /does not inflate to its declared 10 bytes/);
  });

  test('a part that inflates to less than its declared size is refused', () => {
    const zip = buildZip([{ name: 'a', data: Buffer.alloc(1000) }]);
    zip.writeUInt32LE(5000, centralEntry(zip, 'a') + 24);
    assert.throws(() => ZipArchive.open(zip).read('a'), /1000 bytes, its header says 5000/);
  });

  test('a wrong CRC is refused', () => {
    const zip = buildZip([{ name: 'a', data: Buffer.from('hello') }]);
    const at = centralEntry(zip, 'a');
    zip.writeUInt32LE(zip.readUInt32LE(at + 16) ^ 1, at + 16);
    assert.throws(() => ZipArchive.open(zip).read('a'), /CRC/);
  });

  test('encrypted parts, unknown compression and zip64 are refused', () => {
    const encrypted = buildZip([{ name: 'a', data: Buffer.from('hello') }]);
    encrypted.writeUInt16LE(encrypted.readUInt16LE(centralEntry(encrypted, 'a') + 8) | 1, centralEntry(encrypted, 'a') + 8);
    assert.throws(() => ZipArchive.open(encrypted).read('a'), /encrypted/);
    const odd = buildZip([{ name: 'a', data: Buffer.from('hello') }]);
    odd.writeUInt16LE(9, centralEntry(odd, 'a') + 10);
    assert.throws(() => ZipArchive.open(odd).read('a'), /compression method 9/);
    const big = buildZip([{ name: 'a', data: Buffer.from('hello') }]);
    big.writeUInt32LE(0xffffffff, big.length - 22 + 16);
    assert.throws(() => ZipArchive.open(big), /zip64/);
    const many = buildZip([{ name: 'a', data: Buffer.from('hello') }]);
    many.writeUInt16LE(0xffff, many.length - 22 + 10);
    assert.throws(() => ZipArchive.open(many), /zip64/);
  });

  test('a cut-off or garbled file is not a zip or a damaged one', () => {
    const zip = buildZip([{ name: 'a', data: Buffer.from('hello') }]);
    assert.equal(ZipArchive.isZip(zip.subarray(0, zip.length - 10)), false);
    assert.equal(ZipArchive.isZip(Buffer.from('plain text')), false);
    const garbled = Buffer.from(zip);
    garbled.writeUInt32LE(0, garbled.readUInt32LE(garbled.length - 22 + 16));
    assert.throws(() => ZipArchive.open(garbled), /central directory/);
    const cut = Buffer.from(zip);
    cut.writeUInt32LE(cut.length, cut.length - 22 + 16);
    assert.throws(() => ZipArchive.open(cut));
  });

  test('a workbook whose sheet part lies about its size is refused as a whole, with nothing written', (t) => {
    const made = work(t);
    const bytes = oneSheet(sheetRows);
    bytes.writeUInt32LE(5, centralEntry(bytes, 'xl/worksheets/sheet1.xml') + 24);
    const source = made.write('lie.xlsx', bytes);
    assertRefused(made, run(['read', source, made.path('out.csv')]), ['out.1-S.csv']);
    assert.deepEqual(tempFiles(made), []);
  });

  test('a declared size over the limit is refused before anything is inflated', (t) => {
    const made = work(t);
    const bytes = oneSheet(sheetRows);
    bytes.writeUInt32LE(300 * 2 ** 20, centralEntry(bytes, 'xl/worksheets/sheet1.xml') + 24);
    const result = run(['read', made.write('big.xlsx', bytes), made.path('out.csv')]);
    assertRefused(made, result, ['out.1-S.csv']);
    assert.match(result.stderr, /unpacks to \d+ bytes, more than the 268435456 allowed/);
  });

  test('a file that is too big to read into memory is refused', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', oneSheet(sheetRows));
    assertRefused(made, run(['read', source, made.path('out.csv')], { maxInputBytes: 100 }));
  });

  test('a truncated workbook is refused, not a crash', (t) => {
    const made = work(t);
    const bytes = oneSheet(sheetRows);
    for (const cut of [10, 100, bytes.length - 30, bytes.length - 1]) {
      const source = made.write('cut.xlsx', bytes.subarray(0, cut));
      assertRefused(made, run(['read', source, made.path('out.csv')]), ['out.1-S.csv']);
    }
  });

  test('a file whose name does not end in .xlsx, .xlsm, .xltx or .xltm is refused, as openpyxl did', (t) => {
    const made = work(t);
    const source = made.write('in.dat', oneSheet(sheetRows));
    assertRefused(made, run(['read', source, made.path('out.csv')]), ['out.1-S.csv']);
    for (const name of ['in.XLSX', 'in.xlsm', 'in.xltx', 'in.xltm']) {
      const ok = made.write(name, oneSheet(sheetRows));
      assert.equal(run(['read', ok, made.path('out.csv')]).code, 0, name);
    }
  });
});

describe('xml reader', () => {
  function events(xml: string): string[] {
    const seen: string[] = [];
    parseXml(xml, {
      start: (name, attributes) => seen.push(`<${name}${attributes.map(([key, value]) => ` ${key}=${JSON.stringify(value)}`).join('')}>`),
      end: (name) => seen.push(`</${name}>`),
      text: (text) => seen.push(JSON.stringify(text)),
    });
    return seen;
  }

  test('elements, attributes, text and prefixes', () => {
    assert.deepEqual(events('<?xml version="1.0"?>\n<!-- c --><x:a xmlns:x="u" k=\'v\' n="1 &amp; 2"><b/>t<x:c>u</x:c></x:a>\n'), [
      '<a xmlns:x="u" k="v" n="1 & 2">', '<b>', '</b>', '"t"', '<c>', '"u"', '</c>', '</a>',
    ]);
  });

  test('entities, character references and CDATA', () => {
    assert.deepEqual(events('<a>&lt;&#65;&#x42;&amp;&quot;&apos;&gt;&#x1F600;<![CDATA[<b> & ]]></a>'), ['<a>', '"<AB&\\"\'>😀"', '"<b> & "', '</a>']);
  });

  test('line ends are normalised in text and white space in attribute values, as an XML parser does', () => {
    assert.deepEqual(events('<a k="x\ty\nz">p\r\nq\rr&#13;s</a>'), ['<a k="x y z">', '"p\\nq\\nr\\rs"', '</a>']);
  });

  test('a DOCTYPE is skipped, unless it declares entities', () => {
    assert.deepEqual(events('<!DOCTYPE a [<!ELEMENT a ANY>]><a/>'), ['<a>', '</a>']);
    assert.throws(() => events('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'), /entity declarations/);
    assert.throws(() => events('<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]><lolz>&lol2;</lolz>'), /entity declarations/);
  });

  test('a document that is not well formed throws', () => {
    for (const xml of ['<a><b></a>', '<a>', '</a>', '<a/><b/>', 'text<a/>', '<a/>text', '<a k=v/>', '<a k="1" k="2"/>', '<a k="<"/>', '<a>&foo;</a>', '<a>&</a>', '<a>&#0;</a>',
      '<a>\u0001</a>', '<a k="1"j="2"/>', '<!-- never closed <a/>', '<a><![CDATA[x</a>', '', '   ', '<a k="1/>', '< a/>']) {
      assert.throws(() => events(xml), /not well formed|entity|character|an & in/, JSON.stringify(xml));
    }
  });

  test('decodeXml reads UTF-8 with or without a BOM, UTF-16, and Latin-1 when declared', () => {
    assert.equal(decodeXml(Buffer.from('<a>한글</a>')), '<a>한글</a>');
    assert.equal(decodeXml(Buffer.from('\ufeff<a>한글</a>')).replace(/^\ufeff/, ''), '<a>한글</a>');
    assert.equal(decodeXml(Buffer.from('\ufeff<a>한글</a>', 'utf16le')).replace(/^\ufeff/, ''), '<a>한글</a>');
    assert.equal(decodeXml(Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><a>é</a>', 'latin1')), '<?xml version="1.0" encoding="ISO-8859-1"?><a>é</a>');
    assert.throws(() => decodeXml(Buffer.from('<?xml version="1.0" encoding="EBCDIC"?><a/>')), /encoding/);
    assert.throws(() => decodeXml(Buffer.from([0x3c, 0x61, 0x3e, 0xff, 0x3c, 0x2f, 0x61, 0x3e])), /valid utf-8/);
  });

  test('a workbook may use prefixes for the main and relationship namespaces', (t) => {
    const made = work(t);
    const text = (data: string): Buffer => Buffer.from(data);
    const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
    const bytes = buildZip([
      { name: '[Content_Types].xml', data: text(`${head}<ct:Types xmlns:ct="http://schemas.openxmlformats.org/package/2006/content-types"><ct:Default Extension="xml" ContentType="application/xml"/><ct:Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><ct:Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></ct:Types>`) },
      { name: 'xl/workbook.xml', data: text(`${head}<x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="P" sheetId="1" rel:id="rId9"/></x:sheets></x:workbook>`) },
      { name: 'xl/_rels/workbook.xml.rels', data: text(`${head}<r:Relationships xmlns:r="http://schemas.openxmlformats.org/package/2006/relationships"><r:Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/s.xml"/></r:Relationships>`) },
      { name: 'xl/sharedStrings.xml', data: text(`${head}<x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:si><x:t>prefixed</x:t></x:si></x:sst>`) },
      { name: 'xl/worksheets/s.xml', data: text(`${head}<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c></x:row></x:sheetData></x:worksheet>`) },
    ]);
    const result = run(['read', made.write('p.xlsx', bytes), made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'P')), [['prefixed']]);
  });

  test('an XML bomb in a part is refused, not expanded', (t) => {
    const made = work(t);
    const bomb = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">]><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="str"><v>&lol2;</v></c></row></sheetData></worksheet>`;
    const base = oneSheet([['x']]);
    const archive = ZipArchive.open(base);
    const parts = [...archive.entries.keys()].map((name) => ({ name, data: name === 'xl/worksheets/sheet1.xml' ? Buffer.from(bomb) : archive.read(name) }));
    const result = run(['read', made.write('bomb.xlsx', buildZip(parts)), made.path('out.csv')]);
    assertRefused(made, result, ['out.1-S.csv']);
    assert.match(result.stderr, /entity/);
  });
});

describe('numbers and dates in text', () => {
  test('floatText is the shortest repr, the way Python prints a float', () => {
    const cases: [number, string][] = [
      [0.1, '0.1'], [3, '3.0'], [100, '100.0'], [1e16, '1e+16'], [1e15, '1000000000000000.0'], [1.5e-5, '1.5e-05'], [0.0001, '0.0001'],
      [0.00001, '1e-05'], [-0, '-0.0'], [0, '0.0'], [123456789.12345679, '123456789.12345679'], [1.7976931348623157e308, '1.7976931348623157e+308'],
      [5e-324, '5e-324'], [Infinity, 'inf'], [-Infinity, '-inf'], [NaN, 'nan'], [1e22, '1e+22'], [12345678901234567, '1.2345678901234568e+16'],
      [0.30000000000000004, '0.30000000000000004'], [-2.25, '-2.25'], [2.5e-10, '2.5e-10'], [1.5e300, '1.5e+300'], [1234.5678, '1234.5678'],
    ];
    for (const [value, text] of cases) assert.equal(floatText(value), text, String(value));
  });

  test('an integer in the file keeps every digit, a number with . or e is a float', (t) => {
    const made = work(t);
    const sheet = (cells: string[]): string =>
      `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${cells.map((value, index) => `<row r="${index + 1}"><c r="A${index + 1}"><v>${value}</v></c></row>`).join('')}</sheetData></worksheet>`;
    const base = oneSheet([['x']]);
    const archive = ZipArchive.open(base);
    const values = ['9007199254740993', '12345678901234567890', '3.0', '1E3', ' 12 ', '+5', '007', '-0', '1e999', '.5', '5.'];
    const parts = [...archive.entries.keys()].map((name) => ({ name, data: name === 'xl/worksheets/sheet1.xml' ? Buffer.from(sheet(values)) : archive.read(name) }));
    assert.equal(run(['read', made.write('n.xlsx', buildZip(parts)), made.path('out.csv')]).code, 0);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'S')).flat(), ['9007199254740993', '12345678901234567890', '3.0', '1000.0', '12', '5', '7', '0', 'inf', '0.5', '5.0']);
  });

  test('a number that is not a number refuses the sheet, with the sheet named', (t) => {
    const made = work(t);
    const base = oneSheet([['x']]);
    const archive = ZipArchive.open(base);
    const sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>twelve</v></c></row></sheetData></worksheet>';
    const parts = [...archive.entries.keys()].map((name) => ({ name, data: name === 'xl/worksheets/sheet1.xml' ? Buffer.from(sheet) : archive.read(name) }));
    const result = run(['read', made.write('n.xlsx', buildZip(parts)), made.path('out.csv')]);
    assertRefused(made, result, ['out.1-S.csv']);
    assert.match(result.stderr, /cannot read sheet 1 \(S\)/);
  });
});

describe('what the writer produces', () => {
  test('random tables written to XLSX read back to the same rows', (t) => {
    const made = work(t);
    let seed = 20261216;
    const next = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 2 ** 32;
    };
    const pieces = ['a', 'B', '0', '한글', 'ログイン', '😀', '&', '<', '>', '"', "'", ' ', '  ', '=', '+', '@', '-', ',', '\t', 'x005F_', '_x000D_', '|', ' ', 'é', ''];
    const trim = (text: string): string => text.replace(/^[\s ]+|[\s ]+$/g, '');
    const word = (): string => {
      let text = '';
      for (let n = Math.floor(next() * 6); n > 0; n--) text += pieces[Math.floor(next() * pieces.length)];
      return trim(text);
    };
    // What `read` gives for a table: a row ends at its last value, a blank row inside is as wide as the next row with a
    // value, blank rows at the end are left out.
    const readBack = (rows: string[][]): string[][] => {
      const out: string[][] = [];
      let blank = 0;
      for (const row of rows) {
        let end = row.length;
        while (end > 0 && row[end - 1] === '') end--;
        if (end === 0) {
          blank++;
          continue;
        }
        for (; blank > 0; blank--) out.push(Array<string>(end).fill(''));
        out.push(row.slice(0, end));
      }
      return out;
    };
    for (let round = 0; round < 80; round++) {
      const width = 1 + Math.floor(next() * 5);
      const rows = Array.from({ length: 1 + Math.floor(next() * 6) }, () => Array.from({ length: width }, word));
      const lines = rows.map((row) => `| ${row.map((cell) => cell.replaceAll('|', '\\|')).join(' | ')} |`);
      lines.splice(1, 0, `|${' --- |'.repeat(width)}`);
      const source = made.write('t.md', `${lines.join('\n')}\n`);
      assert.deepEqual(parseTable(readFileSync(source, 'utf8')), rows, lines.join('\n'));
      assert.equal(run(['write', source, made.path('t.xlsx')]).code, 0, lines.join('\n'));
      assert.equal(run(['read', made.path('t.xlsx'), made.path('back.csv')]).code, 0, lines.join('\n'));
      assert.deepEqual(readCsv(sheetCsv(made, 'back')), readBack(rows), lines.join('\n'));
    }
  });

  test('the XLSX has the parts and relationships Excel needs', () => {
    const zip = ZipArchive.open(buildXlsx([['ID', 'Text'], ['R-1', 'a & b <c>']]));
    assert.deepEqual([...zip.entries.keys()], ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']);
    for (const name of zip.entries.keys()) parseXml(zip.read(name).toString(), {});
    assert.match(zip.read('xl/worksheets/sheet1.xml').toString(), /<dimension ref="A1:B2"\/>/);
    assert.match(zip.read('xl/worksheets/sheet1.xml').toString(), /a &amp; b &lt;c&gt;/);
  });

  test('the same table gives the same bytes', () => {
    assert.ok(buildXlsx(TABLE_ROWS).equals(buildXlsx(TABLE_ROWS)));
  });

  test('a cell with a character XLSX cannot store is refused with its code point', () => {
    assert.throws(() => buildXlsx([['A'], ['bad\u0007cell']]), /U\+0007/);
    assert.throws(() => buildXlsx([['A'], ['bad\uffffcell']]), /U\+FFFF/);
    assert.doesNotThrow(() => buildXlsx([['A'], ['tab\there', 'new\nline', 'cr\rhere']]));
  });

  test('the written file is read back by openpyxl with the same text, also for hard cells', { skip: OPENPYXL_GAP ?? false }, (t) => {
    const made = work(t);
    const rows = [['H1', 'H2'], ['a & b <c> "d"', '  two  spaces'], ['한글😀', 'line1\nline2'], ['=1+1', "'quoted"]];
    const out = made.path('hard.xlsx');
    made.write('hard.xlsx', buildXlsx(rows));
    assert.deepEqual(inspect(out).cells.map((row) => row.map(([value]) => value)), rows);
    assert.deepEqual(columnLetters(28), 'AB');
  });
});

test('the repository holds no copy of the Python script', () => {
  assert.equal(existsSync(join(REPO, 'skills', 'nexus-arch', 'scripts', 'xlsx.py')), false);
  assert.equal(existsSync(join(REPO, 'tests', 'test_arch_xlsx.py')), false);
  assert.ok(lstatSync(SCRIPT).isFile());
});

describe('hostile and odd input, found in review', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  /** The workbook of `oneSheet` with some parts replaced (by text) or added. */
  function withParts(replace: Record<string, string | ((old: string) => string)>, rows: Cell[][] = [['a']]): Buffer {
    const base = ZipArchive.open(oneSheet(rows));
    const parts = [...base.entries.keys()].map((name) => {
      const old = base.read(name).toString();
      const change = replace[name];
      return { name, data: Buffer.from(change === undefined ? old : typeof change === 'function' ? change(old) : change) };
    });
    for (const [name, content] of Object.entries(replace)) {
      if (!base.has(name)) parts.push({ name, data: Buffer.from(typeof content === 'function' ? content('') : content) });
    }
    return buildZip(parts);
  }

  function readBack(made: Work, bytes: Buffer, limits = {}): { result: RunResult; csv: string[][] } {
    const result = run(['read', made.write('in.xlsx', bytes), made.path('out.csv')], limits);
    return { result, csv: result.code === 0 && existsSync(sheetCsv(made, 'out', 1, 'S')) ? readCsv(sheetCsv(made, 'out', 1, 'S')) : [] };
  }

  function seconds(body: () => void): number {
    const start = process.hrtime.bigint();
    body();
    return Number(process.hrtime.bigint() - start) / 1e9;
  }

  test('a relationship to another file (TargetMode External) does not stop the sheets that are in the workbook', (t) => {
    const made = work(t);
    const bytes = withParts({
      'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/><sheet name="Linked" sheetId="2" r:id="rId9"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': (old) => old.replace('</Relationships>', `<Relationship Id="rId9" Type="${REL}/worksheet" Target="http://example.invalid/other.xlsx" TargetMode="External"/></Relationships>`),
    });
    const { result, csv } = readBack(made, bytes);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout.split('\n').filter(Boolean).length, 1);
    assert.deepEqual(csv, [['a']]);
  });

  test('a part may declare windows-1252 or any other encoding the platform knows; an unknown one is refused', () => {
    assert.equal(decodeXml(Buffer.from('<?xml version="1.0" encoding="windows-1252"?><a>\x93q\x94 €</a>'.replace('€', '\x80'), 'latin1')), '<?xml version="1.0" encoding="windows-1252"?><a>“q” €</a>');
    assert.equal(decodeXml(Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><a>\xe9</a>', 'latin1')), '<?xml version="1.0" encoding="ISO-8859-1"?><a>\xe9</a>');
    // 한글 in EUC-KR: 한 = C7 D1, 글 = B1 DB
    const euckr = Buffer.concat([Buffer.from('<?xml version="1.0" encoding="euc-kr"?><a>', 'latin1'), Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]), Buffer.from('</a>', 'latin1')]);
    assert.equal(decodeXml(euckr).endsWith('<a>한글</a>'), true);
    assert.throws(() => decodeXml(Buffer.from('<?xml version="1.0" encoding="no-such-charset"?><a/>')), /encoding/);
  });

  test('a local file header whose name differs from the directory entry is refused', () => {
    const zip = buildZip([{ name: 'a.txt', data: Buffer.from('hello') }]);
    zip.write('b', 30); // the local header starts at 0, its name at 30
    assert.throws(() => ZipArchive.open(zip).read('a.txt'), /differ/);
  });

  test('digits of other scripts in a number are read as Python int() and float() read them', (t) => {
    const made = work(t);
    const sheet = `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>١٢٣</v></c><c r="B1"><v>١.٥</v></c><c r="C1"><v>１０e２</v></c></row><row r="٢"><c r="A٢" t="b"><v>١</v></c></row></sheetData></worksheet>`;
    const { result, csv } = readBack(made, withParts({ 'xl/worksheets/sheet1.xml': sheet }));
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(csv, [['123', '1.5', '1000.0'], ['TRUE']]);
  });

  test('a comment with -- inside is not well formed', () => {
    assert.doesNotThrow(() => parseXml('<a><!-- fine - really --></a>', {}));
    assert.throws(() => parseXml('<a><!-- a -- b --></a>', {}), /not well formed/);
    assert.throws(() => parseXml('<a><!-- a ---></a>', {}), /not well formed/);
  });

  test('sheets that point to one part inflate it once and still count their cells one by one', (t) => {
    const made = work(t);
    const names = ['A', 'B', 'C'];
    const workbook = `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${names.map((name, n) => `<sheet name="${name}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join('')}</sheets></workbook>`;
    const bytes = withParts({
      'xl/workbook.xml': workbook,
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, n) => `<Relationship Id="rId${n + 1}" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>`).join('')}</Relationships>`,
    }, [['a', 'b'], ['c', 'd']]);
    const original = ZipArchive.prototype.read;
    const calls: string[] = [];
    t.mock.method(ZipArchive.prototype, 'read', function (this: ZipArchive, name: string) {
      calls.push(name);
      return original.call(this, name);
    });
    const source = made.write('in.xlsx', bytes);
    const result = run(['read', source, made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(calls.filter((name) => name === 'xl/worksheets/sheet1.xml').length, 1);
    for (const [index, name] of names.entries()) assert.deepEqual(readCsv(made.path(`out.${index + 1}-${name}.csv`)), [['a', 'b'], ['c', 'd']]);
    const refused = run(['read', source, made.path('over.csv')], { maxCells: 11 });
    assertRefused(made, refused);
    assert.ok(refused.stderr.includes('cells'));
  });

  test('the zip reader counts what it inflated and refuses to go past the limit', () => {
    const zip = buildZip([{ name: 'a', data: Buffer.alloc(600) }, { name: 'b', data: Buffer.alloc(600) }]);
    const archive = ZipArchive.open(zip, 1000);
    archive.read('a');
    assert.throws(() => archive.read('b'), /more than the 1000/);
  });

  test('an integer of 4300 digits is read and one of 4301 digits is refused, as Python limits int()', (t) => {
    const made = work(t);
    const sheet = (digits: number): string => `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>1${'0'.repeat(digits - 1)}</v></c></row></sheetData></worksheet>`;
    const ok = readBack(made, withParts({ 'xl/worksheets/sheet1.xml': sheet(4300) }));
    assert.equal(ok.result.code, 0, ok.result.stderr);
    assert.equal(ok.csv[0]![0]!.length, 4300);
    const over = run(['read', made.write('over.xlsx', withParts({ 'xl/worksheets/sheet1.xml': sheet(4301) })), made.path('over.csv')]);
    assertRefused(made, over, ['over.1-S.csv']);
    assert.match(over.stderr, /4300 digits/);
    assert.ok(over.stderr.length < 400);
  });

  test('a hundred million digits are refused at once, not converted', (t) => {
    const made = work(t);
    const sheet = `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>${'7'.repeat(100_000_000)}</v></c></row></sheetData></worksheet>`;
    const bytes = withParts({ 'xl/worksheets/sheet1.xml': sheet });
    let result: RunResult | undefined;
    const took = seconds(() => (result = run(['read', made.write('big.xlsx', bytes), made.path('out.csv')])));
    assertRefused(made, result!, ['out.1-S.csv']);
    assert.ok(took < 20, `${took}s`);
  });
});

describe('where the script writes (1.3.1)', () => {
  // The skill lets an agent run the script without asking, so the script itself keeps the output to a file of the right
  // kind in the working folder or the temporary folder.
  interface Place {
    made: Work;
    work: string;
    tmp: string;
    outside: string;
    env: NodeJS.ProcessEnv;
  }

  function place(t: TestContext): Place {
    const made = work(t);
    for (const name of ['work', 'tmp', 'outside']) made.mkdir(name);
    const tmp = made.path('tmp');
    return { made, work: made.path('work'), tmp, outside: made.path('outside'), env: { ...process.env, TMPDIR: tmp } };
  }

  const go = (p: Place, args: string[]) => spawnXlsx(args, { cwd: p.work, env: p.env });

  function table(p: Place): string {
    return p.made.write('work/t.md', TABLE);
  }

  function refused(result: { status: number | null; stdout: string; stderr: string }, pattern: RegExp): void {
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, pattern);
  }

  test('write: an XLSX goes to a .xlsx file in the working folder or the temporary folder', (t) => {
    const p = place(t);
    const source = table(p);
    for (const out of [join(p.work, 'o.xlsx'), join(p.tmp, 'o.xlsx'), 'o2.XLSX', 'sub/o.xlsx']) {
      if (out === 'sub/o.xlsx') p.made.mkdir('work/sub');
      const result = go(p, ['write', source, out]);
      assert.equal(result.status, 0, result.stderr);
    }
    assert.ok(existsSync(join(p.work, 'sub', 'o.xlsx')));
  });

  test('write: another kind of file is refused, whatever the folder', (t) => {
    const p = place(t);
    const source = table(p);
    p.made.write('work/keep.sh', 'echo keep');
    for (const out of ['.zshrc', 'keep.sh', 'o.csv', 'o.xlsx.txt', 'o', '.xlsx', 'o.xlsx.']) refused(go(p, ['write', source, out]), /\.xlsx/);
    assert.equal(readFileSync(join(p.work, 'keep.sh'), 'utf8'), 'echo keep');
    assert.equal(existsSync(join(p.work, '.zshrc')), false);
  });

  test('write: a folder outside the working and the temporary folders is refused, a link out of them too', (t) => {
    const p = place(t);
    const source = table(p);
    refused(go(p, ['write', source, join(p.outside, 'o.xlsx')]), /working folder|temporary folder/);
    refused(go(p, ['write', source, '../outside/o.xlsx']), /working folder|temporary folder/);
    if (p.made.link('work/link', p.outside)) refused(go(p, ['write', source, 'link/o.xlsx']), /working folder|temporary folder/);
    assert.deepEqual(readdirSync(p.outside), []);
  });

  test('write --csv: the CSV goes beside the requested path, under the same rules', (t) => {
    const p = place(t);
    const source = table(p);
    assert.equal(go(p, ['write', source, 'o.xlsx', '--csv']).status, 0);
    assert.ok(existsSync(join(p.work, 'o.csv')));
    refused(go(p, ['write', source, join(p.outside, 'o.xlsx'), '--csv']), /working folder|temporary folder/);
    assert.deepEqual(readdirSync(p.outside), []);
  });

  test('write: an existing file is replaced only when it is a regular file of that name', (t) => {
    const p = place(t);
    const source = table(p);
    p.made.write('work/o.xlsx', 'old');
    assert.equal(go(p, ['write', source, 'o.xlsx']).status, 0);
    assert.ok(readFileSync(join(p.work, 'o.xlsx')).subarray(0, 2).toString() === 'PK');
    p.made.mkdir('work/dir.xlsx');
    refused(go(p, ['write', source, 'dir.xlsx']), /folder/);
    if (p.made.link('work/l.xlsx', join(p.work, 'o.xlsx'))) refused(go(p, ['write', source, 'l.xlsx']), /symlink/);
  });

  test('read: the output name ends in .csv and the CSV files go under the working or the temporary folder', (t) => {
    const p = place(t);
    const book = p.made.write('work/in.xlsx', oneSheet([['a']]));
    assert.equal(go(p, ['read', book, 'out.csv']).status, 0);
    assert.equal(go(p, ['read', book, join(p.tmp, '1.csv')]).status, 0);
    assert.ok(existsSync(join(p.tmp, '1.1-S.csv')));
    refused(go(p, ['read', book, 'out.txt']), /\.csv/);
    refused(go(p, ['read', book, 'out']), /\.csv/);
    refused(go(p, ['read', book, join(p.outside, 'out.csv')]), /working folder|temporary folder/);
    refused(go(p, ['read', book, '../outside/out.csv']), /working folder|temporary folder/);
    assert.deepEqual(readdirSync(p.outside), []);
  });

  test('the paths the workflows use pass: <docs_dir>/<id>/ under the project, and <work> made by mktemp -d', (t) => {
    const p = place(t);
    const source = p.made.write('work/docs/arch/rfp-1/trace.md', TABLE);
    for (const [out, extra] of [['docs/arch/rfp-1/trace.xlsx', []], [join(p.work, 'docs/arch/rfp-1/requirements.xlsx'), []], ['docs/arch/rfp-1/trace.xlsx', ['--csv']]] as [string, string[]][]) {
      const result = go(p, ['write', source, out, ...extra]);
      assert.equal(result.status, 0, result.stderr);
    }
    const intake = mkdtempIn(p.tmp);
    const book = p.made.write('work/rfp.xlsx', buildWorkbook([{ name: 'First', rows: [['x']] }, { name: 'Second', rows: [['y']] }]));
    const result = go(p, ['read', book, join(intake, '1.csv')]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(intake).sort(), ['1.1-First.csv', '1.2-Second.csv']);
  });

  function mkdtempIn(parent: string): string {
    return mkdtempSync(join(parent, 'nexus-arch-'));
  }
});

describe('column bounds before allocation (1.3.1)', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

  function sheetOf(cells: string): Buffer {
    const base = ZipArchive.open(oneSheet([['a']]));
    const parts = [...base.entries.keys()].map((name) => ({
      name,
      data: name === 'xl/worksheets/sheet1.xml' ? Buffer.from(`<worksheet xmlns="${MAIN}"><sheetData><row r="1">${cells}</row></sheetData></worksheet>`) : base.read(name),
    }));
    return buildZip(parts);
  }

  test('a cell reference past XFD (column 16384) is a bad coordinate', (t) => {
    const made = work(t);
    for (const reference of ['XFE1', 'ZZZ1', 'ZZZZZZZ1', 'AAAA1']) {
      const result = run(['read', made.write('in.xlsx', sheetOf(`<c r="${reference}" t="str"><v>x</v></c>`)), made.path('out.csv')]);
      assertRefused(made, result, ['out.1-S.csv']);
      assert.match(result.stderr, /not a valid cell coordinate/, reference);
    }
    const last = run(['read', made.write('in.xlsx', sheetOf('<c r="XFD1" t="str"><v>x</v></c>')), made.path('out.csv')], { maxColumns: 20_000 });
    assert.equal(last.code, 0, last.stderr);
  });

  test('a row whose last value is in column XFD is refused before a row of that width is made', (t) => {
    const made = work(t);
    const widths: number[] = [];
    const original = Array.prototype.fill;
    Array.prototype.fill = function (this: unknown[], ...args: Parameters<typeof original>) {
      widths.push(this.length);
      return original.apply(this, args);
    } as typeof original;
    t.after(() => {
      Array.prototype.fill = original;
    });
    const result = run(['read', made.write('in.xlsx', sheetOf('<c r="A1" t="str"><v>a</v></c><c r="XFD1" t="str"><v>y</v></c>')), made.path('out.csv')]);
    assertRefused(made, result, ['out.1-S.csv']);
    assert.match(result.stderr, /16384 columns, more than the 200 allowed/);
    assert.equal(widths.some((width) => width > DEFAULT_LIMITS.maxColumns), false, `an array of ${widths.reduce((a, b) => Math.max(a, b), 0)} was made`);
  });

  test('a row at the column limit is read, one column over is refused', (t) => {
    const made = work(t);
    const row = (last: number): string => `<c r="A1" t="str"><v>a</v></c><c r="${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor((last - 1) / 26) - 1] ?? ''}${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[(last - 1) % 26]}1" t="str"><v>z</v></c>`;
    assert.equal(run(['read', made.write('in.xlsx', sheetOf(row(52))), made.path('out.csv')], { maxColumns: 52 }).code, 0);
    assertRefused(made, run(['read', made.write('in.xlsx', sheetOf(row(53))), made.path('out.csv')], { maxColumns: 52 }));
  });
});

describe('the folder that was checked is the folder written to', () => {
  // The place check and the write used to resolve the folder twice, so a link put in the folder's place in between
  // could send the write elsewhere. The folder is now resolved once, the temporary file is made inside it, and the
  // result is moved to a name inside it.
  function sandbox(t: TestContext): Work {
    const made = work(t);
    for (const name of ['tmp', 'outside']) made.mkdir(name);
    const before = process.env.TMPDIR;
    process.env.TMPDIR = made.path('tmp');
    t.after(() => {
      if (before === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = before;
    });
    return made;
  }

  test('the temporary file is made in the resolved folder and the target is a name inside it', (t) => {
    const made = sandbox(t);
    made.mkdir('tmp/real');
    if (!made.link('tmp/via', made.path('tmp/real'))) return t.skip('no symlinks here');
    const real = realpathSync(made.path('tmp/real'));
    const temp = createTemp(made.path('tmp/via/o.csv'));
    try {
      assert.equal(dirname(temp.path), real);
      assert.equal(temp.target, join(real, 'o.csv'));
      assert.equal(existsSync(temp.path), true);
    } finally {
      closeSync(temp.fd);
      removeQuietly(temp.path);
    }
  });

  test('a read through a linked folder puts its files in the folder the link leads to', (t) => {
    const made = sandbox(t);
    made.mkdir('tmp/real');
    if (!made.link('tmp/via', made.path('tmp/real'))) return t.skip('no symlinks here');
    const book = made.write('tmp/in.xlsx', oneSheet([['a']]));
    const result = run(['read', book, made.path('tmp/via/out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readdirSync(made.path('tmp/real')), ['out.1-S.csv']);
    assert.equal(result.stdout.includes('via/out.1-S.csv'), true, result.stdout);
  });

  test('a folder replaced by a link out of the allowed folders after the check is refused, and nothing is written', (t) => {
    const made = sandbox(t);
    made.mkdir('tmp/d');
    const source = made.write('tmp/in.xlsx', oneSheet([['a']]));
    const target = made.path('tmp/d/o.csv');
    checkTarget(target, source, '.csv');
    rmSync(made.path('tmp/d'), { recursive: true });
    if (!made.link('tmp/d', made.path('outside'))) return t.skip('no symlinks here');
    assert.throws(() => createTemp(target), (error: unknown) => error instanceof InputError && /refusing to write outside/.test(error.message));
    assert.deepEqual(readdirSync(made.path('outside')), []);
  });

  test('a temporary file that is not in the checked folder is removed and refused', (t) => {
    const made = sandbox(t);
    made.mkdir('tmp/a');
    made.mkdir('tmp/b');
    const temp = createTemp(made.path('tmp/a/o.csv'));
    assert.throws(() => confirmTemp(temp, realpathSync(made.path('tmp/b'))), (error: unknown) => error instanceof InputError);
    assert.equal(existsSync(temp.path), false);
    assert.throws(() => closeSync(temp.fd), /EBADF/, 'confirmTemp closes the file it refuses');
  });
});

describe('what a row keeps while its cells are read', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

  function sheetOf(cells: string): Buffer {
    const base = ZipArchive.open(oneSheet([['a']]));
    const parts = [...base.entries.keys()].map((name) => ({
      name,
      data: name === 'xl/worksheets/sheet1.xml' ? Buffer.from(`<worksheet xmlns="${MAIN}"><sheetData><row r="1">${cells}</row></sheetData></worksheet>`) : base.read(name),
    }));
    return buildZip(parts);
  }

  function readRow(made: Work, cells: string, limits = {}): { result: RunResult; csv: string[][] } {
    const result = run(['read', made.write('in.xlsx', sheetOf(cells)), made.path('out.csv')], limits);
    const csvPath = sheetCsv(made, 'out', 1, 'S');
    return { result, csv: result.code === 0 && existsSync(csvPath) ? readCsv(csvPath) : [] };
  }

  test('a valued cell past the column limit is refused when the row ends there, with the widest column named', (t) => {
    const made = work(t);
    const { result } = readRow(made, '<c r="A1" t="str"><v>a</v></c><c r="E1" t="str"><v>x</v></c><c r="G1" t="str"><v>y</v></c>', { maxColumns: 3 });
    assertRefused(made, result, ['out.1-S.csv']);
    assert.match(result.stderr, /row 1 has 7 columns, more than the 3 allowed/);
  });

  test('a valued cell past the limit that lies right of the last cell is left out, as it always was', (t) => {
    const made = work(t);
    // GZ is column 208; the row ends at A1, so the row is one column wide.
    const { result, csv } = readRow(made, '<c r="GZ1"><v>1</v></c><c r="A1"><v>2</v></c>');
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(csv, [['2']]);
  });

  test('a cell with no value past XFD still counts as the last cell of the row', (t) => {
    const made = work(t);
    const { result, csv } = readRow(made, '<c r="B1"><v>1</v></c><c r="A1"><v>2</v></c><c r="XFE1" s="1"/>');
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(csv, [['2', '1']]);
  });

  test('cells without a reference count their columns one by one: 300 valued cells are 300 columns', (t) => {
    const made = work(t);
    const { result } = readRow(made, '<c t="str"><v>x</v></c>'.repeat(300));
    assertRefused(made, result, ['out.1-S.csv']);
    assert.match(result.stderr, /row 1 has 300 columns, more than the 200 allowed/);
  });

  test('a million valued cells past the limit are refused at the end of the row without being kept', (t) => {
    const made = work(t);
    let kept = 0;
    const set = Map.prototype.set;
    Map.prototype.set = function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
      kept++;
      return set.call(this, key, value);
    } as typeof set;
    t.after(() => {
      Map.prototype.set = set;
    });
    const { result } = readRow(made, '<c t="str"><v>x</v></c>'.repeat(1_000_000));
    Map.prototype.set = set;
    assertRefused(made, result, ['out.1-S.csv']);
    assert.match(result.stderr, /row 1 has 1000000 columns, more than the 200 allowed/);
    assert.ok(kept < 1000, `${kept} cells were kept`);
  });

  test('a valued cell at the column limit is read', (t) => {
    const made = work(t);
    const bytes = sheetOf(`${'<c t="str"><v>x</v></c>'.repeat(200)}`);
    const result = run(['read', made.write('in.xlsx', bytes), made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(readCsv(sheetCsv(made, 'out', 1, 'S'))[0]!.length, 200);
  });

  test('empty cells are not kept: a row of two million of them is read without keeping a cell for each', (t) => {
    const made = work(t);
    const bytes = sheetOf(`<c r="A1" t="str"><v>a</v></c><c r="C1" t="str"><v>c</v></c>${'<c/>'.repeat(2_000_000)}`);
    let kept = 0;
    const push = Array.prototype.push;
    Array.prototype.push = function (this: unknown[], ...items: unknown[]) {
      for (const item of items) if (typeof item === 'object' && item !== null && 'column' in item) kept++;
      return push.apply(this, items);
    } as typeof push;
    t.after(() => {
      Array.prototype.push = push;
    });
    const result = run(['read', made.write('in.xlsx', bytes), made.path('out.csv')]);
    Array.prototype.push = push;
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'S')), [['a', '', 'c']]);
    assert.ok(kept < 100, `${kept} cells were kept`);
  });

  test('a later empty cell in the same column still blanks an earlier value, and a cell right of the last cell is left out', (t) => {
    const made = work(t);
    const bytes = sheetOf('<c r="A1" t="str"><v>a</v></c><c r="B1" t="str"><v>b</v></c><c r="B1"/><c r="D1" t="str"><v>d</v></c><c r="C1" t="str"><v>c</v></c>');
    const result = run(['read', made.write('in.xlsx', bytes), made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'S')), [['a', '', 'c']]);
  });
});

describe('a formatting-only cell past XFD (follow-up 3)', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

  function sheetOf(cells: string): Buffer {
    const base = ZipArchive.open(oneSheet([['a']]));
    const parts = [...base.entries.keys()].map((name) => ({
      name,
      data: name === 'xl/worksheets/sheet1.xml' ? Buffer.from(`<worksheet xmlns="${MAIN}"><sheetData><row r="1">${cells}</row></sheetData></worksheet>`) : base.read(name),
    }));
    return buildZip(parts);
  }

  test('cells with no value past XFD are ignored and the workbook is read', (t) => {
    const made = work(t);
    const cells =
      '<c r="A1" t="str"><v>a</v></c><c r="XFE1" s="1"/><c r="ZZZ1" t="inlineStr"><is><t></t></is></c><c r="AAA1" t="str"><v></v></c><c r="B1" t="str"><v>b</v></c>';
    const result = run(['read', made.write('in.xlsx', sheetOf(cells)), made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'S')), [['a', 'b']]);
  });

  test('a row with only such a cell is an empty row', (t) => {
    const made = work(t);
    const result = run(['read', made.write('in.xlsx', sheetOf('<c r="XFE1" s="1"/>')), made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readCsv(sheetCsv(made, 'out', 1, 'S')), []);
  });

  test('a cell with a value past XFD is still refused, whatever kind of value it holds', (t) => {
    const made = work(t);
    for (const cell of ['<c r="XFE1" t="str"><v>x</v></c>', '<c r="XFE1"><v>7</v></c>', '<c r="ZZZ1" t="inlineStr"><is><t>x</t></is></c>', '<c r="XFE1" t="b"><v>1</v></c>']) {
      const result = run(['read', made.write('in.xlsx', sheetOf(`<c r="A1" t="str"><v>a</v></c>${cell}`)), made.path('out.csv')]);
      assertRefused(made, result, ['out.1-S.csv']);
      assert.match(result.stderr, /not a valid cell coordinate \(columns end at XFD\)/, cell);
    }
  });

  test('a reference that is not a coordinate at all is refused even when the cell is empty', (t) => {
    const made = work(t);
    for (const reference of ['ZZZZZZZ1', '1', 'A']) {
      const result = run(['read', made.write('in.xlsx', sheetOf(`<c r="${reference}" s="1"/>`)), made.path('out.csv')]);
      assertRefused(made, result, ['out.1-S.csv']);
      assert.match(result.stderr, /not a valid cell coordinate/, reference);
    }
  });
});

describe('East Asian built-in date formats (follow-up 4)', () => {
  // numFmtId 27 to 36 and 50 to 58 are the built-in formats of the Chinese, Japanese and Korean locales. openpyxl read
  // them as plain numbers; the script reads them as dates, like the other date formats.
  const ids = [27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58];
  const NUMBERS = ['45000.5', '45000', '0.25', '1.75', '60'];
  const DATES = ['2023-03-15T12:00:00', '2023-03-15T00:00:00', '06:00:00', '1900-01-01T18:00:00', '1900-02-28T00:00:00'];

  test('every id of both ranges reads as a date, in the Korean and the Japanese sheet of the fixture', (t) => {
    const made = work(t);
    copyFileSync(join(FIXTURES, 'east_asian_dates.xlsx'), made.path('in.xlsx'));
    const result = run(['read', made.path('in.xlsx'), made.path('out.csv')]);
    assert.equal(result.code, 0, result.stderr);
    const sheets = [
      ['날짜', '형식'],
      ['日付', '書式'],
    ] as const;
    sheets.forEach(([name, word], index) => {
      const rows = readCsv(made.path(`out.${index + 1}-${name}.csv`));
      assert.deepEqual(rows[0]!.slice(0, 2), [name, word]);
      assert.deepEqual(rows.slice(1, 1 + ids.length), ids.map((id) => [`${word} ${id}`, ...DATES]));
      assert.deepEqual(rows[1 + ids.length], [`${word} 0`, ...NUMBERS]);
    });
  });

  test('the neighbouring ids stay numbers', (t) => {
    const made = work(t);
    copyFileSync(join(FIXTURES, 'east_asian_dates.xlsx'), made.path('in.xlsx'));
    run(['read', made.path('in.xlsx'), made.path('out.csv')]);
    const rows = readCsv(made.path('out.1-날짜.csv'));
    const found = new Map(rows.map((row) => [row[0], row.slice(1)]));
    for (const id of [26, 37, 49, 59]) assert.deepEqual(found.get(`형식 ${id}`), NUMBERS, String(id));
  });
});

describe('linear time is judged by counting work (follow-up 5)', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function withParts(replace: Record<string, string | ((old: string) => string)>): Buffer {
    const base = ZipArchive.open(oneSheet([['a']]));
    const parts = [...base.entries.keys()].map((name) => {
      const old = base.read(name).toString();
      const change = replace[name];
      return { name, data: Buffer.from(change === undefined ? old : typeof change === 'function' ? change(old) : change) };
    });
    for (const [name, content] of Object.entries(replace)) {
      if (!base.has(name)) parts.push({ name, data: Buffer.from(typeof content === 'function' ? content('') : content) });
    }
    return buildZip(parts);
  }

  /** The units of work `body` did, as the parser and the readers count them. */
  function steps(body: () => void): number {
    workCounter.steps = 0;
    body();
    return workCounter.steps;
  }

  /** The work for `n` and for `2n`, which must grow about twice (a quadratic one would grow four times). */
  function assertLinear(small: number, large: number, what: string): void {
    assert.ok(small > 0, `${what}: no work was counted`);
    const ratio = large / small;
    assert.ok(ratio > 1.5 && ratio < 2.6, `${what}: ${small} steps for n, ${large} for 2n (x${ratio.toFixed(2)})`);
  }

  // A generous wall-time guard stays as a fallback for what the counter cannot see.
  const GUARD_SECONDS = 60;

  function readWithin(made: Work, bytes: Buffer): { result: RunResult; csv: string[][] } {
    const start = process.hrtime.bigint();
    const result = run(['read', made.write('in.xlsx', bytes), made.path('out.csv')]);
    const took = Number(process.hrtime.bigint() - start) / 1e9;
    assert.ok(took < GUARD_SECONDS, `${took}s`);
    const csvPath = sheetCsv(made, 'out', 1, 'S');
    return { result, csv: result.code === 0 && existsSync(csvPath) ? readCsv(csvPath) : [] };
  }

  function nestedNamespaces(depth: number): Buffer {
    const workbook = `<workbook xmlns="${MAIN}" xmlns:r="${REL}">${Array.from({ length: depth }, (_, n) => `<x xmlns:p${n}="u${n}">`).join('')}${'</x>'.repeat(depth)}<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    return withParts({ 'xl/workbook.xml': workbook });
  }

  function nestedStrings(depth: number): Buffer {
    const deep = `${'<a>'.repeat(depth)}x${'</a>'.repeat(depth)}`;
    return withParts({
      'xl/sharedStrings.xml': `<sst xmlns="${MAIN}"><si><t>one</t>${deep}</si></sst>`,
      '[Content_Types].xml': (old) => old.replace('</Types>', '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'),
      'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>two</t>${deep}</is></c></row></sheetData></worksheet>`,
    });
  }

  test('namespace declarations (all different) nested deep in the workbook part cost work in proportion to the depth', (t) => {
    const made = work(t);
    let result: RunResult | undefined;
    const small = steps(() => (result = readWithin(made, nestedNamespaces(20_000)).result));
    assert.equal(result!.code, 0, result!.stderr);
    const large = steps(() => (result = readWithin(made, nestedNamespaces(40_000)).result));
    assert.equal(result!.code, 0, result!.stderr);
    assertLinear(small, large, 'nested namespaces');
  });

  test('elements nested deep inside a shared string or an inline string cost work in proportion to the depth', (t) => {
    const made = work(t);
    let out: ReturnType<typeof readWithin> | undefined;
    const small = steps(() => (out = readWithin(made, nestedStrings(150_000))));
    assert.deepEqual(out!.csv, [['one', 'two']], out!.result.stderr);
    const large = steps(() => (out = readWithin(made, nestedStrings(300_000))));
    assert.deepEqual(out!.csv, [['one', 'two']], out!.result.stderr);
    assertLinear(small, large, 'nested strings');
  });

  test('attributes on one element are checked for repeats in work in proportion to their number, and a repeat among them is still refused', () => {
    const attributes = (n: number): string => Array.from({ length: n }, (_, k) => `k${k}="1"`).join(' ');
    const small = steps(() => parseXml(`<a ${attributes(100_000)}/>`, {}));
    const large = steps(() => parseXml(`<a ${attributes(200_000)}/>`, {}));
    assertLinear(small, large, 'attributes');
    assert.throws(() => parseXml(`<a ${attributes(200_000)} k7="2"/>`, {}), /given twice/);
    assert.throws(() => parseXml('<a k="1" j="1" k="2"/>', {}), /given twice/);
  });

  test('the counter counts: a quadratic check would show as four times the work', () => {
    assertLinear(100, 200, 'a linear count');
    assert.throws(() => assertLinear(100, 400, 'a quadratic count'), /x4\.00/);
  });
});

describe('the file that was written is the file that is moved into place', () => {
  // replaceFile used to close the checked file and open its path again to write, and the sheets of a read were moved
  // without a look; a link put in the temporary file's place in between could make the write land in another file. The
  // content is now written through the file that was checked, and the path is looked at once more just before the move.
  const OUTSIDE_TEXT = 'outside file, must not change';

  function sandbox(t: TestContext): Work {
    const made = work(t);
    for (const name of ['tmp', 'outside']) made.mkdir(name);
    made.write('outside/victim.txt', OUTSIDE_TEXT);
    const before = process.env.TMPDIR;
    process.env.TMPDIR = made.path('tmp');
    t.after(() => {
      if (before === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = before;
      delete testHooks.beforeWrite;
      delete testHooks.beforeMove;
    });
    return made;
  }

  const swaps: [string, (made: Work, temp: Temp) => void][] = [
    ['a link to a file outside', (made, temp) => {
      unlinkSync(temp.path);
      symlinkSync(made.path('outside/victim.txt'), temp.path);
    }],
    ['another regular file', (made, temp) => {
      unlinkSync(temp.path);
      writeFileSync(temp.path, 'someone else');
    }],
  ];

  function assertClean(made: Work): void {
    assert.equal(readFileSync(made.path('outside/victim.txt'), 'utf8'), OUTSIDE_TEXT);
    assert.deepEqual(readdirSync(made.path('outside')), ['victim.txt']);
    assert.deepEqual(readdirSync(made.path('tmp')).filter((name) => name.endsWith('.tmp')), [], 'no temporary file is left');
  }

  for (const [what, swap] of swaps) {
    test(`replaceFile refuses a temporary file swapped for ${what} while it is written, and writes nothing through it`, (t) => {
      const made = sandbox(t);
      testHooks.beforeWrite = (temp) => swap(made, temp);
      const target = made.path('tmp/o.csv');
      assert.throws(() => replaceFile(target, 'new content'), (error: unknown) => error instanceof InputError);
      assert.equal(existsSync(target), false);
      assertClean(made);
    });

    test(`write and write --csv refuse a temporary file swapped for ${what}`, (t) => {
      const made = sandbox(t);
      const table = made.write('tmp/t.md', TABLE);
      testHooks.beforeWrite = (temp) => swap(made, temp);
      for (const args of [['write', table, made.path('tmp/o.xlsx')], ['write', table, made.path('tmp/o.xlsx'), '--csv']]) {
        const result = run(args);
        assertRefused(made, result, ['tmp/o.xlsx', 'tmp/o.csv']);
        assertClean(made);
      }
    });

    test(`read refuses a sheet file swapped for ${what} just before the move, and leaves no file`, (t) => {
      const made = sandbox(t);
      const book = made.write('tmp/in.xlsx', oneSheet([['a']]));
      testHooks.beforeMove = (temp) => swap(made, temp);
      const result = run(['read', book, made.path('tmp/out.csv')]);
      assertRefused(made, result, ['tmp/out.1-S.csv']);
      assertClean(made);
    });
  }

  test('without a swap the content is written and moved as before', (t) => {
    const made = sandbox(t);
    const target = made.path('tmp/o.csv');
    replaceFile(target, 'one');
    replaceFile(target, Buffer.from('two'));
    assert.equal(readFileSync(target, 'utf8'), 'two');
    assert.deepEqual(readdirSync(made.path('tmp')).filter((name) => name.endsWith('.tmp')), []);
  });

  test('a large content is written whole', (t) => {
    const made = sandbox(t);
    const target = made.path('tmp/big.csv');
    const big = Buffer.alloc(5_000_000, 'abc');
    replaceFile(target, big);
    assert.ok(readFileSync(target).equals(big));
  });

  test('the output is written through the open file, never by opening its path again', () => {
    const source = readFileSync(join(REPO, 'skills', 'nexus-arch', 'scripts', 'lib', 'xlsx-common.mts'), 'utf8');
    assert.doesNotMatch(source, /writeFileSync/);
  });
});

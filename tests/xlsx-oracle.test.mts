// A differential test of the arch pack's Excel reader against the reader it replaced. Development only: nothing here is
// shipped or needed to use the script.
//
// `xlsx.mts read` took over from `xlsx.py read` (openpyxl), which last stood in commit 29b3433. This test takes the old script
// out of git (`git show 29b3433:skills/nexus-arch/scripts/xlsx.py`) into a temporary folder, runs it with openpyxl under
// `uv run --offline`, and compares what it prints, writes and exits with against the new reader on:
//   - every workbook under tests/fixtures/arch/xlsx/ (made before the port) and its corpus/ (made by other software),
//   - workbooks generated now with openpyxl and with XlsxWriter, which lay the XML out differently (shared strings and
//     inline strings, styles, dates, the 1904 system, several sheets, rich text, formulas with cached values, escapes),
//   - small packages written by hand for the cases a library will not write (other encodings, cells past column XFD).
// Compared: the exit code, the stdout lines, the names of the CSV files and their bytes. Error text is not compared
// (the two readers word a refusal differently); only that both refuse.
//
// Where the new reader differs on purpose, the case is in DELIBERATE with the exact differences and the reason. The test
// fails when a case differs in any other way, and also when a listed difference is gone, so the list stays true.
//
// Needs git (with the history of 29b3433), uv, and openpyxl (XlsxWriter too, for the generated cases) in uv's cache, since
// it runs offline: otherwise each part skips with the reason. NEXUS_XLSX_ORACLE_ONLINE=1 lets uv fetch what is missing.
// It runs by default: about 60 workbooks, eight at a time, a few seconds on a laptop.
// NEXUS_XLSX_ORACLE_RECORD=1 also writes tests/fixtures/arch/xlsx/recorded/: for each hand-made and generated workbook, the
// old reader's output (exit code, stdout, CSV), or the new reader's output with a reason.txt where the difference is
// deliberate, and the generated workbooks themselves. tests/xlsx-recorded.test.mts compares the new reader with that record,
// so a regression is caught where the old reader cannot run.
// Run: node --test tests/xlsx-oracle.test.mts

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { run } from '../skills/nexus-arch/scripts/xlsx.mts';
import { FIXTURES, REPO } from './helpers/xlsx.mts';
import { type Case, GENERATED_NAMES, MADE, RECORDED, slugOf } from './helpers/xlsx-cases.mts';
import { withoutFolder } from './helpers/platform.mts';

const OLD_COMMIT = '29b3433';
const OLD_PATH = 'skills/nexus-arch/scripts/xlsx.py';
const ONLINE = process.env.NEXUS_XLSX_ORACLE_ONLINE === '1';
const ROOT = mkdtempSync(join(tmpdir(), 'nexus-xlsx-oracle-'));

// ---------------------------------------------------------------------------------------------------------------------
// What is deliberately different

interface Deliberate {
  /** The release that made the difference. */
  since: string;
  reason: string;
  /** Exactly where the two outputs differ: `exit`, `stdout`, `file:<name>` for a file only one has, `<name>:<row>` (rows from 1) for a CSV row. */
  differences: readonly string[];
}

const rows = (name: string, from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, index) => `${name}:${from + index}`);
const EAST_ASIAN = 'the built-in East Asian date formats (numFmtId 27-36 and 50-58) are dates; openpyxl read their cells as plain numbers';

const DELIBERATE: Readonly<Record<string, Deliberate>> = {
  // the rows of ids 27, 30, 36, 50 and 58 (the other ids of the sheet are not East Asian formats)
  'fixture:date_formats': { since: '1.3.2', reason: EAST_ASIAN, differences: [18, 19, 20, 27, 28].map((row) => `out.1-D.csv:${row}`) },
  // a Korean sheet and a Japanese sheet, one row for each id after the header row
  'fixture:east_asian_dates': { since: '1.3.2', reason: EAST_ASIAN, differences: [...rows('out.1-날짜.csv', 2, 20), ...rows('out.2-日付.csv', 2, 20)] },
  'corpus:date_east_asian': { since: '1.3.2', reason: EAST_ASIAN, differences: rows('out.1-Sheet1.csv', 1, 19) },
  'corpus:strict_iso_paths': {
    since: '1.3.0',
    reason: 'a Strict OOXML workbook (purl.oclc.org namespaces) reads; openpyxl looks for the Transitional namespace only and found no sheet (exit 2)',
    differences: ['exit', 'stdout', 'file:out.1-ml_out.csv'],
  },
  'made:euc-kr shared strings': {
    since: '1.3.0',
    reason: 'a part that declares EUC-KR is decoded with the platform decoder; the Python XML parser has no multi-byte codec for it and refused the file (exit 2)',
    differences: ['exit', 'stdout', 'file:out.1-S.csv'],
  },
  'made:shift_jis shared strings': {
    since: '1.3.0',
    reason: 'a part that declares Shift_JIS is decoded with the platform decoder; the Python XML parser refused the file (exit 2)',
    differences: ['exit', 'stdout', 'file:out.1-S.csv'],
  },
  'made:a 1904 workbookPr that declares another namespace than its workbook': {
    since: '1.3.3',
    reason: 'a workbookPr in a namespace other than main, Strict, none or that of its workbook (declared on it or inherited) is another element, as x15:workbookPr is, and is not the workbook property; openpyxl matched by name only',
    differences: ['out.1-S.csv:1'],
  },
  'made:East Asian date format by id': { since: '1.3.2', reason: EAST_ASIAN, differences: ['out.1-S.csv:1'] },
};

// ---------------------------------------------------------------------------------------------------------------------
// The oracle: the old script out of git, run under uv

function probe(packages: readonly string[]): string | null {
  const result = spawnSync('uv', uvArgs(packages, ['-c', packages.map((name) => `import ${name}`).join(';')]), { encoding: 'utf8' });
  if (result.error) return 'uv is not on PATH';
  if (result.status !== 0) {
    const lines = result.stderr.trim().split('\n');
    return `uv cannot load ${packages.join(' and ')}${ONLINE ? '' : ' offline (NEXUS_XLSX_ORACLE_ONLINE=1 lets it fetch)'}: ${lines[lines.length - 1] ?? 'no message'}`;
  }
  return null;
}

function uvArgs(packages: readonly string[], python: readonly string[]): string[] {
  return ['run', ...(ONLINE ? [] : ['--offline']), '--no-project', ...packages.flatMap((name) => ['--with', name]), 'python', '-I', ...python];
}

function extractOldScript(): { script: string | null; gap: string | null } {
  const shown = spawnSync('git', ['show', `${OLD_COMMIT}:${OLD_PATH}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (shown.error) return { script: null, gap: 'git is not on PATH' };
  if (shown.status !== 0) return { script: null, gap: `git cannot show ${OLD_COMMIT}:${OLD_PATH} (is the history complete?): ${shown.stderr.trim().split('\n').pop()}` };
  mkdirSync(join(ROOT, 'oracle'));
  const script = join(ROOT, 'oracle', 'xlsx.py');
  writeFileSync(script, shown.stdout);
  return { script, gap: null };
}

const OLD = extractOldScript();
const OPENPYXL_GAP = OLD.gap ?? probe(['openpyxl']);
const WRITER_GAP = OPENPYXL_GAP ?? probe(['openpyxl', 'xlsxwriter']);

interface Observed {
  code: number;
  stdout: string;
  files: ReadonlyMap<string, Buffer>;
}

function observe(dir: string, code: number, stdout: string): Observed {
  const files = new Map<string, Buffer>();
  for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.csv')).sort()) files.set(name, readFileSync(join(dir, name)));
  return { code, stdout, files };
}

let counter = 0;
function freshDir(label: string): string {
  const dir = join(ROOT, `${label}-${counter++}`);
  mkdirSync(dir);
  return dir;
}

/** `xlsx.py read` on the workbook, in a folder of its own, with relative names as the old fixtures were recorded. */
function runOld(bytes: Buffer): Promise<Observed> {
  const dir = freshDir('old');
  writeFileSync(join(dir, 'in.xlsx'), bytes);
  return new Promise((resolve, reject) => {
    const child = spawn('uv', uvArgs(['openpyxl'], [OLD.script!, 'read', 'in.xlsx', 'out.csv']), { cwd: dir });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.resume();
    child.on('error', reject);
    child.on('close', (code) => resolve(observe(dir, code ?? -1, stdout)));
  });
}

function runNew(bytes: Buffer): Observed {
  const dir = freshDir('new');
  writeFileSync(join(dir, 'in.xlsx'), bytes);
  const result = run(['read', join(dir, 'in.xlsx'), join(dir, 'out.csv')]);
  return observe(dir, result.code, withoutFolder(result.stdout, dir));
}

/** Where two observations differ, as the tokens DELIBERATE uses. */
function differences(old: Observed, now: Observed): string[] {
  const found: string[] = [];
  if (old.code !== now.code) found.push('exit');
  if (old.stdout !== now.stdout) found.push('stdout');
  for (const name of [...new Set([...old.files.keys(), ...now.files.keys()])].sort()) {
    const a = old.files.get(name);
    const b = now.files.get(name);
    if (a === undefined || b === undefined) {
      found.push(`file:${name}`);
    } else if (!a.equals(b)) {
      const left = a.toString('latin1').split('\r\n');
      const right = b.toString('latin1').split('\r\n');
      for (let row = 0; row < Math.max(left.length, right.length); row++) if (left[row] !== right[row]) found.push(`${name}:${row + 1}`);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------------------------------------
// The workbooks to compare on

function fromFolder(kind: 'fixture' | 'corpus', folder: string): Case[] {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.xlsx'))
    .sort()
    .map((name) => ({ id: `${kind}:${name.replace(/\.xlsx$/, '')}`, bytes: () => readFileSync(join(folder, name)) }));
}

// What openpyxl and XlsxWriter write for a spread of workbooks, made once under uv (the names are in helpers/xlsx-cases.mts).
const GENERATOR = String.raw`
import datetime as dt
import sys
from pathlib import Path

import openpyxl
import xlsxwriter
from openpyxl.styles import Font, numbers

out = Path(sys.argv[1])
D = dt.datetime(2026, 12, 14, 9, 30, 15)
TEXTS = ["plain", "  padded  ", "line1\nline2", "tab\there", "=1+1", "-5", "@x", '"quoted", comma', "한국어 텍스트", "日本語のテキスト", "emoji \U0001F600", "a&b<c>d", "_x000D_ literal", "x005F_ odd"]


def op_basic():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Basic"
    for i, text in enumerate(TEXTS, 1):
        ws.cell(i, 1, text)
        ws.cell(i, 2, i * 1.5)
        ws.cell(i, 3, i % 2 == 0)
    ws.cell(2, 5, "gap")
    ws.cell(20, 1, "far row")
    ws["D5"] = 10**15
    ws["D6"] = 0.1 + 0.2
    ws["D7"] = -0.0
    ws["D8"] = 1e300
    ws["D9"] = 123456789012345678
    ws["D10"] = 1.0
    wb.save(out / "op_basic.xlsx")


def op_dates(epoch1904):
    wb = openpyxl.Workbook()
    if epoch1904:
        wb.epoch = openpyxl.utils.datetime.CALENDAR_MAC_1904
    ws = wb.active
    ws.title = "Dates"
    values = [D, D.date(), D.time(), dt.datetime(1900, 3, 1), dt.datetime(2100, 1, 1, 23, 59, 59, 999000), dt.timedelta(days=1, hours=2, minutes=3, seconds=4), dt.datetime(1904, 1, 1), dt.time(0, 0), dt.time(23, 59, 59)]
    for i, value in enumerate(values, 1):
        ws.cell(i, 1, value)
    for cell, value, fmt in [("B1", 45000.75, "yyyy-mm-dd hh:mm"), ("B2", 0.5, "h:mm AM/PM"), ("B3", 1.25, "[h]:mm:ss"), ("B4", 45000, "0.00"), ("B5", 45000, "d-mmm-yy"), ("B6", 45000, numbers.FORMAT_DATE_XLSX14)]:
        ws[cell] = value
        ws[cell].number_format = fmt
    wb.save(out / ("op_dates1904.xlsx" if epoch1904 else "op_dates.xlsx"))


def op_multi():
    wb = openpyxl.Workbook()
    first = wb.active
    first.title = "First sheet"
    first["A1"] = "one"
    wb.create_sheet("Empty")
    third = wb.create_sheet("日本語 シート")
    third["A1"] = "three"
    third["C3"] = "c3"
    hidden = wb.create_sheet("Hidden")
    hidden.sheet_state = "hidden"
    hidden["A1"] = "secret"
    wb.create_sheet("it's odd-name_1")["B2"] = "odd"
    merged = wb.create_sheet("Merged")
    merged["A1"] = "m"
    merged.merge_cells("A1:C2")
    merged["A4"] = "after"
    bold = wb.create_sheet("Styled")
    bold["A1"] = "bold"
    bold["A1"].font = Font(bold=True)
    bold["F1"].font = Font(bold=True)
    wb.save(out / "op_multi.xlsx")


def op_formulas():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws["A1"] = 5
    ws["A2"] = 7
    ws["A3"] = "=A1+A2"
    ws["A4"] = '="text"&A1'
    ws["A5"] = "=1/0"
    wb.save(out / "op_formulas.xlsx")


def xw(name, **options):
    return xlsxwriter.Workbook(str(out / name), options)


def xw_basic(inline):
    wb = xw("xw_inline.xlsx" if inline else "xw_shared.xlsx", constant_memory=inline)
    ws = wb.add_worksheet("Basic")
    for i, text in enumerate(TEXTS):
        ws.write_string(i, 0, text)
        ws.write_number(i, 1, (i + 1) * 1.5)
        ws.write_boolean(i, 2, i % 2 == 0)
    ws.write_string(19, 0, "far row")
    for row, value in [(4, 10**15), (5, 0.1 + 0.2), (7, 1e300), (9, 1.0), (10, 123456789012345678)]:
        ws.write_number(row, 3, value)
    ws.write_blank(12, 4, None, wb.add_format({"bold": True}))
    ws2 = wb.add_worksheet("Second")
    ws2.write_string(0, 0, "two")
    ws2.write_string(2, 2, "c3")
    wb.close()


def xw_escapes():
    wb = xw("xw_escapes.xlsx")
    ws = wb.add_worksheet("Escapes")
    texts = ["cr\rhere", "tab\there", "bell\x07x", "_x000D_ typed", "a_x005F_b", "_x0041_ literal", "x005F_", "nul-ish \x01 x", "crlf\r\nz", "nbsp x", "line sep"]
    for i, text in enumerate(texts):
        ws.write_string(i, 0, text)
    wb.close()


def xw_dates(epoch1904):
    wb = xw("xw_dates1904.xlsx" if epoch1904 else "xw_dates.xlsx", date_1904=epoch1904)
    ws = wb.add_worksheet("Dates")
    formats = ["yyyy-mm-dd", "yyyy-mm-dd hh:mm:ss", "hh:mm:ss", "d mmm yyyy", "m/d/yy", "mmmm d, yyyy", "[h]:mm:ss", "yyyy/mm/dd", "dd/mm/yyyy hh:mm"]
    for i, fmt in enumerate(formats):
        f = wb.add_format({"num_format": fmt})
        ws.write_datetime(i, 0, D, f)
        ws.write_number(i, 1, 45000.125 + i, f)
        ws.write_number(i, 2, 0.5, f)
    ws.write_number(10, 0, 1, wb.add_format({"num_format": 14}))
    ws.write_number(10, 1, 61, wb.add_format({"num_format": 14}))
    ws.write_number(10, 2, 59.5, wb.add_format({"num_format": 22}))
    ws.write_number(10, 3, 0, wb.add_format({"num_format": 22}))
    wb.close()


def xw_formulas():
    wb = xw("xw_formulas.xlsx")
    ws = wb.add_worksheet("Formulas")
    ws.write_number(0, 0, 5)
    ws.write_number(1, 0, 7)
    ws.write_formula(2, 0, "=A1+A2", None, 12)
    ws.write_formula(3, 0, '="text"&A1', None, "text5")
    ws.write_formula(4, 0, "=1/0", None, "#DIV/0!")
    ws.write_formula(5, 0, "=TRUE()", None, True)
    ws.write_formula(6, 0, "=A1+A2")
    ws.write_formula(7, 0, "=NOW()", wb.add_format({"num_format": "yyyy-mm-dd"}), 45000)
    ws.write_array_formula("B1:B2", "{=A1:A2*2}", None, 10)
    wb.close()


def xw_rich():
    wb = xw("xw_rich.xlsx")
    ws = wb.add_worksheet("Rich")
    bold = wb.add_format({"bold": True})
    red = wb.add_format({"font_color": "red"})
    ws.write_rich_string("A1", "plain ", bold, "bold", " mid ", red, "red", " end")
    ws.write_rich_string("A2", bold, "only bold", " tail")
    ws.write_rich_string("A3", "a", bold, "b")
    ws.write_string("A4", "normal")
    ws.write_rich_string("A5", " lead", bold, " space ", "trail ")
    wb.close()


def xw_styles():
    wb = xw("xw_styles.xlsx")
    ws = wb.add_worksheet("Styles")
    formats = ["0.00", "0%", "#,##0", "$#,##0.00", "0.00E+00", "# ?/?", "@", "General", "[Red]-0.0", "0.000", "\"x\"0"]
    for i, fmt in enumerate(formats):
        f = wb.add_format({"num_format": fmt, "bold": i % 2 == 0, "bg_color": "#FFFF00" if i % 3 == 0 else "white"})
        ws.write_number(i, 0, 1234.5678, f)
        ws.write_string(i, 1, "text", f)
        ws.write_number(i, 2, -0.5, f)
    ws.write_number(0, 4, 1)
    ws.set_column("A:A", 20)
    ws.set_row(3, 40)
    ws.merge_range("G1:I2", "merged", wb.add_format({"align": "center"}))
    ws.freeze_panes(1, 1)
    wb.close()


def xw_multi():
    wb = xw("xw_multi.xlsx")
    for index in range(5):
        ws = wb.add_worksheet("Sheet %d" % (index + 1) if index != 3 else "시트 넷")
        ws.write_string(index, index, "s%d" % index)
        if index == 2:
            ws.hide()
    chart = wb.add_chart({"type": "line"})
    chart.add_series({"values": "='Sheet 1'!$A$1:$A$3"})
    wb.add_chartsheet("Chart1").set_chart(chart)
    wb.add_worksheet("After chart").write_string(0, 0, "after")
    wb.close()


def xw_errors():
    wb = xw("xw_errors.xlsx")
    ws = wb.add_worksheet("Errors")
    ws.write_boolean(0, 0, True)
    ws.write_boolean(0, 1, False)
    for i, err in enumerate(["#DIV/0!", "#N/A", "#NAME?", "#NULL!", "#NUM!", "#REF!", "#VALUE!"]):
        ws.write_formula(1 + i, 0, "=1", None, err)
    ws.write_url(10, 0, "https://example.com", string="link text")
    ws.write_comment(11, 0, "a note")
    ws.write_string(12, 0, "x")
    wb.close()


def xw_wide():
    wb = xw("xw_wide.xlsx")
    ws = wb.add_worksheet("Wide")
    for column in range(200):
        ws.write_number(0, column, column)
    ws.write_string(1, 0, "end")
    wb.close()


def xw_sparse():
    wb = xw("xw_sparse.xlsx")
    ws = wb.add_worksheet("Sparse")
    ws.write_string(0, 0, "top")
    ws.write_string(500, 3, "row 501")
    ws.write_string(1000, 0, "row 1001")
    wb.close()


op_basic()
op_dates(False)
op_dates(True)
op_multi()
op_formulas()
xw_basic(False)
xw_basic(True)
xw_escapes()
xw_dates(False)
xw_dates(True)
xw_formulas()
xw_rich()
xw_styles()
xw_multi()
xw_errors()
xw_wide()
xw_sparse()
`;

function generate(): Case[] {
  if (WRITER_GAP !== null) return [];
  const dir = join(ROOT, 'generated');
  mkdirSync(dir);
  const result = spawnSync('uv', uvArgs(['openpyxl', 'xlsxwriter'], ['-c', GENERATOR, dir]), { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return GENERATED_NAMES.map((name) => ({ id: `generated:${name}`, bytes: () => readFileSync(join(dir, `${name}.xlsx`)) }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Recording (NEXUS_XLSX_ORACLE_RECORD=1)

const RECORD = process.env.NEXUS_XLSX_ORACLE_RECORD === '1';

/** Write what `xlsx.mts read` is held to for this case: the old reader's output, or the new one's where it differs on purpose. */
function record(id: string, input: Buffer, old: Observed, now: Observed, listed: Deliberate | undefined): void {
  const slug = slugOf(id);
  const folder = join(RECORDED, `${slug}.expected`);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const kept = listed ? now : old;
  writeFileSync(join(folder, 'exit.txt'), `${kept.code}\n`);
  writeFileSync(join(folder, 'stdout.txt'), kept.stdout);
  for (const [name, bytes] of kept.files) writeFileSync(join(folder, name), bytes);
  if (listed) writeFileSync(join(folder, 'reason.txt'), `since ${listed.since}: ${listed.reason}\n`);
  if (id.startsWith('generated:')) writeFileSync(join(RECORDED, `${slug}.xlsx`), input);
}

// ---------------------------------------------------------------------------------------------------------------------
// The tests

const GENERATED = generate();
const CASES: Case[] = [...fromFolder('fixture', FIXTURES), ...fromFolder('corpus', join(FIXTURES, 'corpus')), ...MADE, ...GENERATED];

after(() => rmSync(ROOT, { recursive: true, force: true }));

describe('the new reader against the old one', { concurrency: 8, skip: OPENPYXL_GAP ?? false }, () => {
  for (const { id, bytes } of CASES) {
    test(id, async () => {
      const input = bytes();
      const old = await runOld(input);
      const now = runNew(input);
      const found = differences(old, now);
      const listed = DELIBERATE[id];
      assert.deepEqual(found, listed ? listed.differences : [], listed ? `${id}: ${listed.reason}` : id);
      if (RECORD && (id.startsWith('made:') || id.startsWith('generated:'))) record(id, input, old, now, listed);
    });
  }
});

describe('the generated workbooks', { skip: WRITER_GAP ?? false }, () => {
  test('openpyxl and XlsxWriter wrote them, as shared and as inline strings', () => {
    assert.equal(GENERATED.length, GENERATED_NAMES.length);
    const zip = (name: string): string => readFileSync(join(ROOT, 'generated', `${name}.xlsx`)).toString('latin1');
    // inline strings leave no shared strings part, so the reader's two string paths both ran
    assert.ok(zip('xw_shared').includes('sharedStrings.xml'));
    assert.ok(!zip('xw_inline').includes('sharedStrings.xml'));
  });
});

describe('the list of deliberate differences', () => {
  test('names only cases that exist, each with a reason and the release that made it', { skip: OPENPYXL_GAP ?? false }, () => {
    const ids = new Set(CASES.map((item) => item.id));
    for (const [id, entry] of Object.entries(DELIBERATE)) {
      assert.ok(ids.has(id), `${id} is not a case`);
      assert.ok(entry.reason.length > 20, `${id}: no reason`);
      assert.match(entry.since, /^1\.\d+\.\d+$/);
      assert.ok(entry.differences.length > 0, `${id}: nothing listed`);
    }
  });
});

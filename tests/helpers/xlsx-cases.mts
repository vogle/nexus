// The workbooks that tests/xlsx-oracle.test.mts compares with the old reader and that tests/xlsx-recorded.test.mts reads
// against the output the old reader gave, so the second runs where the old reader cannot.

import { join } from 'node:path';

import { FIXTURES, MAIN_NS, packageOf, sheetXml } from './xlsx.mts';

export interface Case {
  id: string;
  bytes: () => Buffer;
}

/** Where the recorded output is: `<slug>.expected/` for each case, and `<slug>.xlsx` for a generated workbook. */
export const RECORDED = join(FIXTURES, 'recorded');

/** A folder name for a case id (`made:a name` -> `made-a-name`). */
export const slugOf = (id: string): string => id.replace(':', '-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const sstBytes = (encoding: string, body: number[]): Buffer =>
  Buffer.concat([
    Buffer.from(`<?xml version="1.0" encoding="${encoding}"?>\n<sst xmlns="${MAIN_NS}" count="1" uniqueCount="1"><si><t>`, 'latin1'),
    Buffer.from(body),
    Buffer.from('</t></si></sst>', 'latin1'),
  ]);

const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DATE_CELL = '<row r="1"><c r="A1" s="2"><v>40000</v></c></row>';
const workbookWith = (root: string, pr: string): string => `<?xml version="1.0"?>${root}${pr}<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const ONE_SHARED = sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c></row>');
const STYLED = (id: number): string => `<?xml version="1.0"?><styleSheet xmlns="${MAIN_NS}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="${id}"/></cellXfs></styleSheet>`;

export const MADE: Case[] = (
  [
    // 한글 in EUC-KR (C7 D1 B1 DB), 日本 in Shift_JIS (93 FA 96 7B), “q” € in windows-1252, é in ISO-8859-1
    ['euc-kr shared strings', { sheet: ONE_SHARED, sharedStrings: sstBytes('euc-kr', [0xc7, 0xd1, 0xb1, 0xdb]) }],
    ['shift_jis shared strings', { sheet: ONE_SHARED, sharedStrings: sstBytes('Shift_JIS', [0x93, 0xfa, 0x96, 0x7b]) }],
    ['windows-1252 shared strings', { sheet: ONE_SHARED, sharedStrings: sstBytes('windows-1252', [0x93, 0x71, 0x94, 0x80]) }],
    ['ISO-8859-1 shared strings', { sheet: ONE_SHARED, sharedStrings: sstBytes('ISO-8859-1', [0xe9]) }],
    ['a format-only cell past column XFD', { sheet: sheetXml('<row r="1"><c r="A1"><v>1</v></c><c r="XFE1" s="1"/></row>') }],
    ['a cell with a value past column XFD', { sheet: sheetXml('<row r="1"><c r="A1"><v>1</v></c><c r="XFE1"><v>2</v></c></row>') }],
    ['an empty inline string past column XFD', { sheet: sheetXml('<row r="1"><c r="A1"><v>1</v></c><c r="XFE1" t="inlineStr"><is><t></t></is></c></row>') }],
    ['East Asian date format by id', { sheet: sheetXml('<row r="1"><c r="A1" s="1"><v>45306</v></c></row>'), styles: STYLED(30) }],
    ['the same cell with the id defined as a plain number format', { sheet: sheetXml('<row r="1"><c r="A1" s="1"><v>45306</v></c></row>'), styles: STYLED(30).replace('<cellXfs', '<numFmts count="1"><numFmt numFmtId="30" formatCode="0.0"/></numFmts><cellXfs') }],
    ['a UTF-8 shared strings part with a BOM', { sheet: ONE_SHARED, sharedStrings: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${MAIN_NS}"><si><t>bom</t></si></sst>`)]) }],
    ['_x000D_, _x0009_ and _x005F_ in shared and inline strings', {
      sheet: sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>a_x000D_b</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>a_x005F_x0009_b</t></is></c></row>'),
      sharedStrings: `<?xml version="1.0"?><sst xmlns="${MAIN_NS}"><si><t>a_x000D_b</t></si><si><t>a_x005F_x0009_b</t></si></sst>`,
    }],
    ['a 1904 workbook with no namespace', { sheet: sheetXml(DATE_CELL), workbook: workbookWith('<workbook xmlns:r="' + RELS + '">', '<workbookPr date1904="1"/>') }],
    ['a 1904 workbook and workbookPr in one other default namespace', { sheet: sheetXml(DATE_CELL), workbook: workbookWith(`<workbook xmlns="urn:other" xmlns:r="${RELS}">`, '<workbookPr date1904="1"/>') }],
    ['a 1904 workbookPr that declares another namespace than its workbook', { sheet: sheetXml(DATE_CELL), workbook: workbookWith(`<workbook xmlns="${MAIN_NS}" xmlns:r="${RELS}">`, '<workbookPr xmlns="urn:other" date1904="1"/>') }],
    ['a 1904 workbook with an x15:workbookPr in its extLst', {
      sheet: sheetXml('<row r="1"><c r="A1" s="2"><v>40000</v></c></row>'),
      workbook: `<?xml version="1.0"?><workbook xmlns="${MAIN_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><extLst><ext uri="{1}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:workbookPr chartTrackingRefBase="1"/></ext></extLst></workbook>`,
    }],
  ] as const
).map(([name, options]) => ({ id: `made:${name}`, bytes: () => packageOf(options) }));

// What openpyxl and XlsxWriter write for a spread of workbooks (the generator is in tests/xlsx-oracle.test.mts). The names are
// fixed here so the tests can be defined before it runs.
export const GENERATED_NAMES = [
  'op_basic', 'op_dates', 'op_dates1904', 'op_formulas', 'op_multi', 'xw_shared', 'xw_inline', 'xw_escapes', 'xw_dates', 'xw_dates1904',
  'xw_formulas', 'xw_rich', 'xw_styles', 'xw_multi', 'xw_errors', 'xw_wide', 'xw_sparse',
];

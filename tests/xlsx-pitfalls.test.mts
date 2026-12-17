// Tests for the pitfalls other spreadsheet readers met, against the arch pack's Excel reader (skills/nexus-arch/scripts/
// lib/xlsx-read.mts, xlsx-xml.mts). One group for each item of the checklist at the top of xlsx-read.mts, which came from
// the changelog of calamine (a Rust spreadsheet reader, MIT) and from a read of the same files with the Python reader this
// one replaced (openpyxl, commit 29b3433). Where this reader refuses or reads differently on purpose, the test says so.
// Run: node --test tests/xlsx-pitfalls.test.mts

import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';

import { run } from '../skills/nexus-arch/scripts/xlsx.mts';
import { FormatError } from '../skills/nexus-arch/scripts/lib/xlsx-common.mts';
import { parseXml } from '../skills/nexus-arch/scripts/lib/xlsx-xml.mts';
import { MAIN_NS, packageOf, readCsv, sheetXml, sstXml, STRICT_NS, Work } from './helpers/xlsx.mts';

const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function work(t: TestContext): Work {
  const made = new Work();
  t.after(() => made.done());
  return made;
}

/** Read a package and return the rows of its first sheet. */
function rowsOf(t: TestContext, bytes: Buffer): string[][] {
  const made = work(t);
  const source = made.write('in.xlsx', bytes);
  const result = run(['read', source, made.path('out.csv')]);
  assert.equal(result.code, 0, result.stderr);
  const [first] = made.csvNames();
  assert.ok(first, 'a CSV was written');
  return readCsv(made.path(first));
}

/** The text of one cell in a workbook whose only sheet has this cell in A1, as a shared string or an inline string. */
const oneCell = (t: TestContext, how: 'shared' | 'inline', item: string): string => {
  const bytes =
    how === 'shared'
      ? packageOf({ sheet: sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c></row>'), sharedStrings: sstXml(`<si>${item}</si>`) })
      : packageOf({ sheet: sheetXml(`<row r="1"><c r="A1" t="inlineStr"><is>${item}</is></c></row>`) });
  return rowsOf(t, bytes)[0]![0]!;
};

// A date and time cell (style 2 of the package helper, numFmtId 22) holding serial 40000: 2009-07-06 in the 1900 system and
// 2013-07-07 in the 1904 system (1904-01-01 plus 40000 days), four years and a day apart.
const DATE_ROW = '<row r="1"><c r="A1" s="2"><v>40000</v></c></row>';
const IN_1900 = '2009-07-06T00:00:00';
const IN_1904 = '2013-07-07T00:00:00';

function dateWith(t: TestContext, workbook: string, flavor?: 'strict'): string {
  return rowsOf(t, packageOf({ sheet: sheetXml(DATE_ROW), workbook, flavor }))[0]![0]!;
}

const workbookOf = (inside: string, root = `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">`): string =>
  `${HEAD}${root}${inside}<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;

describe('pitfall: x15:workbookPr in extLst must not reset date1904 (calamine #706)', () => {
  const X15 = 'xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"';
  const EXT = `<extLst><ext ${X15} uri="{140A7094-0E35-4892-8432-C4D2E57EDEB5}"><x15:workbookPr chartTrackingRefBase="1"/></ext></extLst>`;
  // extLst comes last in a workbook, so the element sits after <sheets>.
  const withExt = (pr: string): string =>
    `${HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">${pr}<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets>${EXT}</workbook>`;

  test('a 1904 workbook with an x15:workbookPr after its sheets still reads in the 1904 system', (t) => {
    assert.equal(dateWith(t, withExt('<workbookPr date1904="1"/>')), IN_1904);
  });

  test('without the extension element the same workbook reads in the 1904 system too', (t) => {
    assert.equal(dateWith(t, workbookOf('<workbookPr date1904="1"/>')), IN_1904);
  });

  test('a 1900 workbook stays in the 1900 system, with or without the extension element', (t) => {
    assert.equal(dateWith(t, withExt('<workbookPr/>')), IN_1900);
    assert.equal(dateWith(t, workbookOf('')), IN_1900);
  });

  test('a main-namespace workbookPr below another element is not the workbook property', (t) => {
    const nested = `${HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><extLst><ext uri="{1}"><workbookPr date1904="0"/></ext></extLst></workbook>`;
    assert.equal(dateWith(t, nested), IN_1904);
    const only = `${HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><extLst><ext uri="{1}"><workbookPr date1904="1"/></ext></extLst></workbook>`;
    assert.equal(dateWith(t, only), IN_1900);
  });

  test('a workbookPr of another namespace as a child of workbook is not read', (t) => {
    assert.equal(dateWith(t, workbookOf('<o:workbookPr xmlns:o="urn:other" date1904="1"/>')), IN_1900);
  });

  test('the main namespace under a prefix, and the Strict namespace, are read', (t) => {
    const prefixed = `${HEAD}<x:workbook xmlns:x="${MAIN_NS}" xmlns:r="${REL_NS}"><x:workbookPr date1904="true"/><x:sheets><x:sheet name="S" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`;
    assert.equal(dateWith(t, prefixed), IN_1904);
    const strict = `${HEAD}<workbook xmlns="${STRICT_NS}" xmlns:r="http://purl.oclc.org/ooxml/officeDocument/relationships"><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    assert.equal(dateWith(t, strict, 'strict'), IN_1904);
  });

  // What the old reader (openpyxl) did with a workbook that is not in the main namespace is kept: it matched workbookPr by
  // name only. The reader refuses only a workbookPr that names another namespace on purpose (x15 and the like).
  test('a workbook with no namespace at all reads its workbookPr', (t) => {
    const bare = `${HEAD}<workbook xmlns:r="${REL_NS}"><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    assert.equal(dateWith(t, bare), IN_1904);
  });

  test('a workbook and its workbookPr in one other default namespace are read', (t) => {
    const other = `${HEAD}<workbook xmlns="urn:other" xmlns:r="${REL_NS}"><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    assert.equal(dateWith(t, other), IN_1904);
  });

  test('a workbookPr that declares another namespace than its workbook is not read', (t) => {
    const declared = `${HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><workbookPr xmlns="urn:other" date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    assert.equal(dateWith(t, declared), IN_1900);
  });

  test('a workbookPr nested below another element is not read, whatever its namespace', (t) => {
    const nested = `${HEAD}<workbook xmlns:r="${REL_NS}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets><extLst><ext uri="{1}"><p:workbookPr date1904="1"/></ext></extLst></workbook>`;
    assert.equal(dateWith(t, nested), IN_1900);
  });
});

describe('pitfall: an entity the XML does not define is refused, even one named like an Object property', () => {
  const names = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'prototype'];

  for (const name of names) {
    test(`&${name}; in text is refused as an undefined entity`, () => {
      assert.throws(() => parseXml(`<a>x &${name}; y</a>`, { text: () => {} }), (error: unknown) => error instanceof FormatError && error.message.includes(`&${name};`));
    });

    test(`&${name}; in an attribute value is refused too`, () => {
      assert.throws(() => parseXml(`<a b="&${name};"/>`, {}), (error: unknown) => error instanceof FormatError && error.message.includes(`&${name};`));
    });
  }

  test('the five predefined entities and character references still decode', () => {
    let seen = '';
    parseXml('<a>&lt;&gt;&amp;&quot;&apos;&#65;&#x42;</a>', { text: (text) => (seen += text) });
    assert.equal(seen, '<>&"\'AB');
  });

  test('a workbook cell holding &constructor; is refused, not read as function source', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', packageOf({ sheet: sheetXml('<row r="1"><c r="A1" t="inlineStr"><is><t>&constructor;</t></is></c></row>') }));
    const result = run(['read', source, made.path('out.csv')]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /&constructor;/);
    assert.deepEqual(made.csvNames(), []);
  });
});

describe('pitfall: _xHHHH_ escapes in strings', () => {
  // Excel writes a character XML cannot hold as _xHHHH_ (a carriage return as _x000D_). openpyxl, the reader this one
  // replaced, did not decode them: its shared-string reader only deleted "x005F_" (so the escaped underscore _x005F_
  // became "_" and a following "x000D_" stayed text) and its inline-string reader changed nothing. This reader matches
  // that byte for byte, so `_x000D_` and `_x0009_` read as they are written. Decided against the old reader's output
  // (tests/xlsx-oracle.test.mts compares the two on the same cells), not from the specification; decoding them would be
  // a change of every CSV read before.
  const CASES: readonly [written: string, shared: string, inline: string][] = [
    ['a_x000D_b', 'a_x000D_b', 'a_x000D_b'],
    ['a_x0009_b', 'a_x0009_b', 'a_x0009_b'],
    ['a_x005F_x000D_b', 'a_x000D_b', 'a_x005F_x000D_b'],
    ['a_x005F_b', 'a_b', 'a_x005F_b'],
    ['_x0041_', '_x0041_', '_x0041_'],
    ['_xZZZZ_', '_xZZZZ_', '_xZZZZ_'],
  ];

  for (const [written, shared, inline] of CASES) {
    test(`${written} reads as ${JSON.stringify(shared)} in a shared string and ${JSON.stringify(inline)} in an inline string`, (t) => {
      assert.equal(oneCell(t, 'shared', `<t>${written}</t>`), shared);
      assert.equal(oneCell(t, 'inline', `<t>${written}</t>`), inline);
    });
  }

  test('the same escapes in the runs of a rich text read the same as in a plain text', (t) => {
    assert.equal(oneCell(t, 'shared', '<r><t>a_x005F_x000D_b</t></r>'), 'a_x000D_b');
    assert.equal(oneCell(t, 'inline', '<r><t>a_x005F_x000D_b</t></r>'), 'a_x005F_x000D_b');
  });
});

describe('pitfall: rich text runs next to a plain <t>', () => {
  test('a plain text and its runs read as one text, the runs after the plain text, in a shared string', (t) => {
    assert.equal(oneCell(t, 'shared', '<t>ab</t><r><rPr><b/></rPr><t>cd</t></r><r><t xml:space="preserve"> ef</t></r>'), 'abcd ef');
  });

  test('a run written before the plain text still comes after it (the order openpyxl gave)', (t) => {
    assert.equal(oneCell(t, 'shared', '<r><t>run</t></r><t>plain</t>'), 'plainrun');
    assert.equal(oneCell(t, 'inline', '<r><t>run</t></r><t>plain</t>'), 'plainrun');
  });

  test('runs alone are joined', (t) => {
    assert.equal(oneCell(t, 'shared', '<r><t>one</t></r><r><t>two</t></r>'), 'onetwo');
  });

  test('a plain text and a run in an inline string', (t) => {
    assert.equal(oneCell(t, 'inline', '<t>plain</t><r><t>run</t></r>'), 'plainrun');
  });

  test('phonetic text is left out', (t) => {
    assert.equal(oneCell(t, 'shared', '<t>x</t><rPh sb="0" eb="1"><t>PHON</t></rPh><phoneticPr fontId="1"/>'), 'x');
    assert.equal(oneCell(t, 'inline', '<t>x</t><rPh sb="0" eb="1"><t>PHON</t></rPh>'), 'x');
  });
});

describe('pitfall: CDATA in a string', () => {
  test('CDATA in an inline string is its text, markup characters and all', (t) => {
    assert.equal(oneCell(t, 'inline', '<t><![CDATA[a<b & c]]></t>'), 'a<b & c');
  });

  test('CDATA in a shared string is its text', (t) => {
    assert.equal(oneCell(t, 'shared', '<t><![CDATA[x<y & z]]></t>'), 'x<y & z');
  });

  test('CDATA beside plain text and entities joins them in order', (t) => {
    assert.equal(oneCell(t, 'inline', '<t>a &amp; <![CDATA[<b>]]> &lt;c</t>'), 'a & <b> <c');
  });

  test('CDATA in a value of a number cell is the number', (t) => {
    const rows = rowsOf(t, packageOf({ sheet: sheetXml('<row r="1"><c r="A1"><v><![CDATA[42]]></v></c></row>') }));
    assert.deepEqual(rows, [['42']]);
  });
});

describe('pitfall: Strict OOXML', () => {
  const STRICT_SHEET = `${HEAD}<worksheet xmlns="${STRICT_NS}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>2.5</v></c></row></sheetData></worksheet>`;
  const STRICT_SST = `${HEAD}<sst xmlns="${STRICT_NS}" count="1" uniqueCount="1"><si><t>strict text</t></si></sst>`;

  test('a Strict package (purl.oclc.org namespaces and relationship types) reads', (t) => {
    const workbook = `${HEAD}<workbook xmlns="${STRICT_NS}" xmlns:r="http://purl.oclc.org/ooxml/officeDocument/relationships" conformance="strict"><workbookPr dateCompatibility="0"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    assert.deepEqual(rowsOf(t, packageOf({ flavor: 'strict', workbook, sheet: STRICT_SHEET, sharedStrings: STRICT_SST })), [['strict text', '2.5']]);
  });

  test('a Strict workbook lists its sheets under their relationship ids, whatever the prefix', (t) => {
    const workbook = `${HEAD}<workbook xmlns="${STRICT_NS}" xmlns:q="http://purl.oclc.org/ooxml/officeDocument/relationships"><sheets><sheet name="S" sheetId="1" q:id="rId1"/></sheets></workbook>`;
    assert.deepEqual(rowsOf(t, packageOf({ flavor: 'strict', workbook, sheet: STRICT_SHEET, sharedStrings: STRICT_SST })), [['strict text', '2.5']]);
  });

  test('a sheet whose relationship is not in the package is refused, not skipped', (t) => {
    const made = work(t);
    const workbook = `${HEAD}<workbook xmlns="${STRICT_NS}" xmlns:r="http://purl.oclc.org/ooxml/officeDocument/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId9"/></sheets></workbook>`;
    const source = made.write('in.xlsx', packageOf({ flavor: 'strict', workbook, sheet: STRICT_SHEET, sharedStrings: STRICT_SST }));
    const result = run(['read', source, made.path('out.csv')]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /relationship that is not there/);
  });
});

describe('pitfall: the workbook part is not xl/workbook.xml', () => {
  for (const path of ['xl/workbook2.xml', 'xl/book.xml', 'docs/main/book.xml', 'book.xml']) {
    test(`a workbook part at ${path} is found by its content type`, (t) => {
      const rows = rowsOf(t, packageOf({ workbookPath: path, sheet: sheetXml('<row r="1"><c r="A1" t="inlineStr"><is><t>found</t></is></c></row>') }));
      assert.deepEqual(rows, [['found']]);
    });
  }

  test('a macro-enabled workbook content type is read', (t) => {
    const rows = rowsOf(t, packageOf({ workbookType: 'application/vnd.ms-excel.sheet.macroEnabled.main+xml', sheet: sheetXml('<row r="1"><c r="A1"><v>7</v></c></row>') }));
    assert.deepEqual(rows, [['7']]);
  });

  test('a package with no workbook content type is refused', (t) => {
    const made = work(t);
    const source = made.write('in.xlsx', packageOf({ workbookType: 'application/xml' }));
    const result = run(['read', source, made.path('out.csv')]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /no workbook part/);
  });
});

describe('pitfall: East Asian built-in date formats (deliberate difference from openpyxl)', () => {
  // numFmtId 27-36 and 50-58 are dates in the Chinese, Japanese and Korean locales. openpyxl read them as plain numbers;
  // this reader reads them as dates (a change in 1.3.2, listed in tests/xlsx-oracle.test.mts).
  const styles = (id: number): string =>
    `${HEAD}<styleSheet xmlns="${MAIN_NS}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="${id}" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  const cell = '<row r="1"><c r="A1" s="1"><v>45306</v></c></row>';

  for (const id of [27, 30, 36, 50, 58]) {
    test(`numFmtId ${id} reads as a date`, (t) => {
      assert.deepEqual(rowsOf(t, packageOf({ styles: styles(id), sheet: sheetXml(cell) })), [['2024-01-15T00:00:00']]);
    });
  }

  for (const id of [26, 37, 49, 59]) {
    test(`numFmtId ${id}, next to the two ranges, is not a date`, (t) => {
      assert.deepEqual(rowsOf(t, packageOf({ styles: styles(id), sheet: sheetXml(cell) })), [['45306']]);
    });
  }

  test('a file that defines the id itself as a number format keeps its own format', (t) => {
    const own = `${HEAD}<styleSheet xmlns="${MAIN_NS}"><numFmts count="1"><numFmt numFmtId="30" formatCode="0.00"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="30"/></cellXfs></styleSheet>`;
    assert.deepEqual(rowsOf(t, packageOf({ styles: own, sheet: sheetXml(cell) })), [['45306']]);
  });
});

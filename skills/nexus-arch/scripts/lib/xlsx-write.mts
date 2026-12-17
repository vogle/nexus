// Writing: the Markdown table, the XLSX of its rows, and the `write` command. See ../xlsx.mts.

import { readFileSync } from 'node:fs';
import { buildZip } from './xlsx-zip.mts';
import { shownName } from './xlsx-read.mts';
import { PROG, InputError, strip, shownPath, withCsvSuffix, checkSource, checkTarget, replaceFile, writeCsv } from './xlsx-common.mts';
const SEPARATOR_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const UNESCAPED_PIPE = /(?<!\\)\|/;
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const LINE_END = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/;
const CELL_ILLEGAL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;

// ---------------------------------------------------------------------------------------------------------------------
// The Markdown table
function splitRow(line: string): string[] {
  let body = strip(line);
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  return body.split(UNESCAPED_PIPE).map((cell) => strip(cell.replaceAll('\\|', '|')));
}

/** One flag per line: true for the lines of a fenced code block, fence lines included; an unclosed fence runs on. */
function fencedLines(lines: readonly string[]): boolean[] {
  const flags: boolean[] = [];
  let opened: { char: string; length: number } | null = null;
  for (const line of lines) {
    const fence = FENCE.exec(line);
    if (opened === null) {
      if (fence && !(fence[1]![0] === '`' && fence[2]!.includes('`'))) {
        opened = { char: fence[1]![0]!, length: fence[1]!.length };
        flags.push(true);
      } else {
        flags.push(false);
      }
      continue;
    }
    if (fence && fence[1]![0] === opened.char && fence[1]!.length >= opened.length && strip(fence[2]!) === '') opened = null;
    flags.push(true);
  }
  return flags;
}

/** A whole table row: starts with `|` and ends with an unescaped `|`. */
function isRow(line: string): boolean {
  const text = strip(line);
  return text.length >= 2 && text.startsWith('|') && text.endsWith('|') && !text.endsWith('\\|');
}

/** The first header row at or after line `start` that a separator row follows, outside fenced code. */
function findHeader(lines: readonly string[], fenced: readonly boolean[], start: number): { index: number; header: string[] } | null {
  for (let index = start; index < lines.length - 1; index++) {
    const headerLine = lines[index]!;
    const separator = lines[index + 1]!;
    if (fenced[index] || fenced[index + 1]) continue;
    if (!headerLine.includes('|') || !separator.includes('|') || !SEPARATOR_ROW.test(separator)) continue;
    const header = splitRow(headerLine);
    if (splitRow(separator).length === header.length) return { index, header };
  }
  return null;
}

function splitLines(text: string): string[] {
  const lines = text.split(LINE_END);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * The header and body rows of the Markdown table in text, every row as wide as the header.
 *
 * The text holds one table. A body row wider than the header, a second table and a table row after the table has
 * ended are bad input; `name` and the line number go into the message.
 */
export function parseTable(text: string, name = 'table'): string[][] {
  const lines = splitLines(text);
  const fenced = fencedLines(lines);
  for (let number = 1; number <= lines.length; number++) {
    const line = lines[number - 1]!;
    if (!fenced[number - 1] && strip(line).startsWith('|') && !isRow(line)) {
      throw new InputError(`${name}:${number}: a line that starts with | must also end with | (a | inside a cell is written \\|)`);
    }
  }
  const found = findHeader(lines, fenced, 0);
  if (found === null) throw new InputError('no Markdown table (a header row followed by a --- separator row) found');
  const { index, header } = found;
  const rows: string[][] = [header];
  let end = index + 2;
  while (end < lines.length && !fenced[end] && strip(lines[end]!) !== '' && lines[end]!.includes('|')) {
    const cells = splitRow(lines[end]!);
    if (cells.length > header.length) {
      throw new InputError(`${name}:${end + 1}: the row has ${cells.length} cells, the header has ${header.length}`);
    }
    rows.push([...cells, ...Array<string>(header.length - cells.length).fill('')]);
    end += 1;
  }
  const laterHeader = findHeader(lines, fenced, end);
  let laterRow: number | null = null;
  for (let n = end; n < lines.length; n++) {
    if (!fenced[n] && strip(lines[n]!).startsWith('|')) {
      laterRow = n;
      break;
    }
  }
  const strays = [laterHeader ? laterHeader.index : null, laterRow].filter((n): n is number => n !== null);
  if (strays.length > 0) {
    throw new InputError(
      `${name}:${Math.min(...strays) + 1}: a second table, or a table row after the first table has ended; ` +
        'the file must hold one table with no blank line between its rows',
    );
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------------------
// Writing an XLSX: the smallest set of parts Excel, LibreOffice and openpyxl open
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const xmlText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');

function columnLetters(column: number): string {
  let letters = '';
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

function sheetXml(rows: readonly (readonly string[])[]): string {
  const width = rows[0]!.length;
  const body = rows
    .map((row, rowIndex) => {
      const number = rowIndex + 1;
      const cells = row
        .map((text, columnIndex) => {
          const reference = `${columnLetters(columnIndex + 1)}${number}`;
          const style = number === 1 ? ' s="1"' : '';
          if (text === '') return number === 1 ? `<c r="${reference}"${style}/>` : '';
          return `<c r="${reference}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlText(text)}</t></is></c>`;
        })
        .join('');
      return `<row r="${number}">${cells}</row>`;
    })
    .join('');
  return (
    `${XML_HEAD}<worksheet xmlns="${MAIN_NS}"><dimension ref="A1:${columnLetters(width)}${rows.length}"/>` +
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
    `<sheetData>${body}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`
  );
}

const STYLES_XML =
  `${XML_HEAD}<styleSheet xmlns="${MAIN_NS}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** The bytes of an XLSX with one sheet named Sheet: every cell text, the first row bold and frozen. */
export function buildXlsx(rows: readonly (readonly string[])[]): Buffer {
  for (const row of rows) {
    for (const text of row) {
      if (CELL_ILLEGAL_CHARS.test(text)) {
        const bad = CELL_ILLEGAL_CHARS.exec(text)![0].charCodeAt(0);
        throw new InputError(`a cell holds a character XLSX cannot store: U+${bad.toString(16).toUpperCase().padStart(4, '0')} in "${shownName(text)}"`);
      }
    }
  }
  const text = (data: string): Buffer => Buffer.from(data, 'utf8');
  return buildZip([
    {
      name: '[Content_Types].xml',
      data: text(
        `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      ),
    },
    {
      name: '_rels/.rels',
      data: text(
        `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: text(`${XML_HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets><sheet name="Sheet" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: text(
        `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="${REL_NS}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`,
      ),
    },
    { name: 'xl/styles.xml', data: text(STYLES_XML) },
    { name: 'xl/worksheets/sheet1.xml', data: text(sheetXml(rows)) },
  ]);
}

export function runWrite(args: readonly string[], csv: boolean): { stdout: string; stderr: string } {
  const source = args[0]!;
  const requested = args[1]!;
  checkSource(source);
  let rows: string[][];
  try {
    rows = parseTable(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(source)), shownPath(source));
  } catch (error) {
    if (error instanceof TypeError) throw new InputError(`cannot read ${shownPath(source)} as UTF-8 text: ${error.message}`);
    throw error;
  }
  const count = rows.length - 1;
  if (!csv) {
    checkTarget(requested, source, '.xlsx');
    replaceFile(requested, buildXlsx(rows));
    return { stdout: `${PROG}: wrote ${shownPath(requested)} (${count} rows)\n`, stderr: '' };
  }
  const target = withCsvSuffix(requested);
  checkTarget(target, source, '.csv');
  writeCsv(rows, target);
  return {
    stdout: `${PROG}: wrote ${target} (${count} rows)\n`,
    stderr: `${PROG}: XLSX was not made: --csv was given; wrote CSV ${target} instead\n`,
  };
}

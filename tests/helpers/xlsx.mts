// Helpers for the tests of the arch pack's Excel script (tests/xlsx.test.mts).
//
// `buildWorkbook` makes a small XLSX from rows of values, so a test needs no spreadsheet library to get a workbook
// to read. The tests that check the written XLSX against openpyxl run it through `uv` and skip, with the reason,
// when uv or an offline openpyxl is not there.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildZip } from '../../skills/nexus-arch/scripts/lib/xlsx-zip.mts';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCRIPT = join(REPO, 'skills', 'nexus-arch', 'scripts', 'xlsx.mts');
export const FIXTURES = join(REPO, 'tests', 'fixtures', 'arch', 'xlsx');
export const BOM = '﻿';

export interface RunLike {
  code: number;
  stdout: string;
  stderr: string;
}

/** A temporary folder for one test; `done` removes it. */
export class Work {
  readonly dir: string;

  constructor() {
    this.dir = mkdtempSync(join(tmpdir(), 'nexus-xlsx-'));
  }

  path(...parts: string[]): string {
    return join(this.dir, ...parts);
  }

  write(name: string, content: string | Buffer): string {
    const target = this.path(name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    return target;
  }

  mkdir(name: string): void {
    mkdirSync(this.path(name), { recursive: true });
  }

  link(name: string, to: string): boolean {
    try {
      symlinkSync(to, this.path(name));
      return true;
    } catch {
      return false;
    }
  }

  names(): string[] {
    return readdirSync(this.dir).sort();
  }

  csvNames(): string[] {
    return this.names().filter((name) => name.endsWith('.csv'));
  }

  done(): void {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export function digest(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** The rows of a CSV text, the way Python's csv.reader reads it (RFC 4180, any line end). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let started = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"' && field === '') {
      quoted = true;
      started = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
      started = true;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      if (started || field !== '') {
        row.push(field);
        rows.push(row);
      } else {
        rows.push([]);
      }
      row = [];
      field = '';
      started = false;
    } else {
      field += c;
    }
  }
  if (started || field !== '') {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function readCsv(path: string, bom = false): string[][] {
  const text = readFileSync(path, 'utf8');
  return csvRows(bom && text.startsWith(BOM) ? text.slice(1) : text);
}

// ---------------------------------------------------------------------------------------------------------------------
// Building a workbook

export type Cell = string | number | boolean | null | { date: string } | { formula: string };

export interface SheetSpec {
  name: string;
  rows: readonly (readonly Cell[])[];
  /** Cells (row, column, both from 1) that hold no value but have the bold style. */
  styled?: readonly (readonly [number, number])[];
}

const attributeText = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;');
const elementText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');

export function columnLetters(column: number): string {
  let letters = '';
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

/** The Excel serial number of an ISO date or date and time (after 1900-03-01). */
export function serialOf(iso: string): number {
  const [datePart, timePart = '00:00:00'] = iso.split('T') as [string, string?];
  const [y, m, d] = datePart.split('-').map(Number) as [number, number, number];
  const [h, mi, s] = timePart.split(':').map(Number) as [number, number, number];
  return (Date.UTC(y, m - 1, d, h, mi, s) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

function cellXml(reference: string, value: Cell): string {
  if (value === null) return '';
  if (typeof value === 'string') return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${elementText(value)}</t></is></c>`;
  if (typeof value === 'number') return `<c r="${reference}"><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c r="${reference}" t="b"><v>${value ? 1 : 0}</v></c>`;
  if ('date' in value) return `<c r="${reference}" s="2"><v>${serialOf(value.date)}</v></c>`;
  return `<c r="${reference}"><f>${elementText(value.formula.replace(/^=/, ''))}</f></c>`;
}

function sheetBody(sheet: SheetSpec): string {
  const rows = new Map<number, string[]>();
  sheet.rows.forEach((cells, rowIndex) => {
    const found = cells.map((value, columnIndex) => cellXml(`${columnLetters(columnIndex + 1)}${rowIndex + 1}`, value)).filter((xml) => xml !== '');
    if (found.length > 0) rows.set(rowIndex + 1, found);
  });
  for (const [row, column] of sheet.styled ?? []) {
    const cells = rows.get(row) ?? [];
    cells.push(`<c r="${columnLetters(column)}${row}" s="1"/>`);
    rows.set(row, cells);
  }
  const body = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([number, cells]) => `<row r="${number}">${cells.join('')}</row>`).join('');
  return `<sheetData>${body}</sheetData>`;
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
// cellXfs: 0 general, 1 bold, 2 date and time (numFmtId 22)
const STYLES =
  `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** The bytes of an XLSX holding these sheets (text as inline strings, numbers, booleans, dates, formulas without a value). */
export function buildWorkbook(sheets: readonly SheetSpec[]): Buffer {
  const text = (data: string): Buffer => Buffer.from(data, 'utf8');
  const overrides = sheets
    .map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');
  return buildZip([
    {
      name: '[Content_Types].xml',
      data: text(
        `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          `${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
      ),
    },
    {
      name: '_rels/.rels',
      data: text(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    },
    {
      name: 'xl/workbook.xml',
      data: text(
        `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>` +
          sheets.map((sheet, index) => `<sheet name="${attributeText(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('') +
          '</sheets></workbook>',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: text(
        `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('') +
          `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
      ),
    },
    { name: 'xl/styles.xml', data: text(STYLES) },
    ...sheets.map((sheet, index) => ({ name: `xl/worksheets/sheet${index + 1}.xml`, data: text(`${HEAD}<worksheet xmlns="${MAIN}">${sheetBody(sheet)}</worksheet>`) })),
  ]);
}

/** A workbook with one sheet. */
export function oneSheet(rows: readonly (readonly Cell[])[], name = 'S'): Buffer {
  return buildWorkbook([{ name, rows }]);
}

// ---------------------------------------------------------------------------------------------------------------------
// A package written part by part, for the tests of what other software writes (namespaces, part names, string layouts)

export const MAIN_NS = MAIN;
export const STRICT_NS = 'http://purl.oclc.org/ooxml/spreadsheetml/main';

export interface PackageOptions {
  /** The text (or the bytes, for a part in another encoding) of the one sheet part. Default: an empty sheet. */
  sheet?: string | Buffer;
  /** The text (or bytes) of xl/sharedStrings.xml; when given, the part is declared and related. */
  sharedStrings?: string | Buffer;
  /** The whole workbook part. Default: one sheet "S" (r:id="rId1") in the main namespace. */
  workbook?: string;
  /** The whole styles part. Default: the styles buildWorkbook uses (xf 2 is a date and time). */
  styles?: string;
  /** Where the workbook part lives. Default: xl/workbook.xml. */
  workbookPath?: string;
  /** The content type declared for the workbook part. Default: the main type of a workbook. */
  workbookType?: string;
  /** The relationship type URIs: `transitional` (the default) or `strict`. */
  flavor?: 'transitional' | 'strict';
}

const STRICT_REL = 'http://purl.oclc.org/ooxml/officeDocument/relationships';

/** A workbook package from the parts a test names; the rest is the plainest that reads. */
export function packageOf(options: PackageOptions = {}): Buffer {
  const strict = options.flavor === 'strict';
  const rel = strict ? STRICT_REL : REL;
  const ns = strict ? STRICT_NS : MAIN;
  const workbookPath = options.workbookPath ?? 'xl/workbook.xml';
  const folder = workbookPath.includes('/') ? workbookPath.slice(0, workbookPath.lastIndexOf('/') + 1) : '';
  const file = workbookPath.slice(folder.length);
  const text = (data: string | Buffer): Buffer => (typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
  const shared = options.sharedStrings !== undefined;
  const workbook = options.workbook ?? `${HEAD}<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels =
    `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/>` +
    (shared ? `<Relationship Id="rId3" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/>` : '') +
    '</Relationships>';
  return buildZip([
    {
      name: '[Content_Types].xml',
      data: text(
        `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/><Override PartName="/${workbookPath}" ContentType="${options.workbookType ?? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'}"/>` +
          `<Override PartName="/${folder}worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
          `<Override PartName="/${folder}styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
          (shared ? `<Override PartName="/${folder}sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` : '') +
          '</Types>',
      ),
    },
    { name: '_rels/.rels', data: text(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="${workbookPath}"/></Relationships>`) },
    { name: workbookPath, data: text(workbook) },
    { name: `${folder}_rels/${file}.rels`, data: text(rels) },
    { name: `${folder}styles.xml`, data: text(options.styles ?? STYLES) },
    ...(shared ? [{ name: `${folder}sharedStrings.xml`, data: text(options.sharedStrings!) }] : []),
    { name: `${folder}worksheets/sheet1.xml`, data: text(options.sheet ?? `${HEAD}<worksheet xmlns="${ns}"><sheetData/></worksheet>`) },
  ]);
}

/** A sheet part with the rows given as XML (`<row>` elements) in the main namespace. */
export const sheetXml = (rows: string): string => `${HEAD}<worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`;

/** A shared strings part from the XML of its `<si>` items. */
export const sstXml = (...items: string[]): string => `${HEAD}<sst xmlns="${MAIN}" count="${items.length}" uniqueCount="${items.length}">${items.join('')}</sst>`;

// ---------------------------------------------------------------------------------------------------------------------
// Running the script, and openpyxl for the checks that need it

export function spawnXlsx(args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: options.cwd, env: options.env, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const UV_ARGS = ['run', '--offline', '--no-project', '--with', 'openpyxl', 'python', '-I'];

/** Why openpyxl cannot be run here (no uv, or no copy of it in uv's cache), or null when it can. */
function findOpenpyxlGap(): string | null {
  const probe = spawnSync('uv', [...UV_ARGS, '-c', 'import openpyxl'], { encoding: 'utf8' });
  if (probe.error) return 'uv is not on PATH';
  if (probe.status !== 0) {
    const lines = probe.stderr.trim().split('\n');
    return `uv cannot load openpyxl offline: ${lines[lines.length - 1] ?? 'no message'}`;
  }
  return null;
}

export const OPENPYXL_GAP: string | null = findOpenpyxlGap();

/** Run Python code under uv with openpyxl; its stdout. */
export function openpyxl(code: string, ...args: string[]): string {
  const result = spawnSync('uv', [...UV_ARGS, '-c', code, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

/** What openpyxl sees in the first sheet of a workbook: the sheet names, frozen cell, bold flags and the cells. */
export const INSPECT = `
import json, sys
from openpyxl import load_workbook
wb = load_workbook(sys.argv[1])
ws = wb.worksheets[0]
print(json.dumps({
    "sheets": wb.sheetnames,
    "freeze": ws.freeze_panes,
    "header_bold": [bool(c.font.b) for c in ws[1]],
    "body_bold": [bool(c.font.b) for row in ws.iter_rows(min_row=2) for c in row],
    "cells": [[[c.value, c.data_type] for c in row] for row in ws.iter_rows()],
}))
`;

export interface Inspected {
  sheets: string[];
  freeze: string | null;
  header_bold: boolean[];
  body_bold: boolean[];
  cells: [string | number | null, string][][];
}

export function inspect(path: string): Inspected {
  return JSON.parse(openpyxl(INSPECT, path)) as Inspected;
}

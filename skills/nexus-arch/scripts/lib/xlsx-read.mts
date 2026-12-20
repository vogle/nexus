// Reading a workbook: its parts, its sheets as rows of text, and the CSV files of a read within their bounds.
// See ../xlsx.mts.
//
// Pitfalls other spreadsheet readers met (calamine's changelog), and what this reader does; each has a test in
// tests/xlsx-pitfalls.test.mts, and tests/xlsx-oracle.test.mts compares the reader with the Python reader it replaced:
//   1. `<x15:workbookPr chartTrackingRefBase="1"/>` in the workbook's extLst (Excel 2013 and later) is not the workbook
//      property: only a `workbookPr` that is a direct child of `workbook`, and is in the SpreadsheetML main namespace
//      (Transitional or Strict), in no namespace, or in the namespace of its workbook, sets the 1904 date system.
//      Matching the local name alone reset date1904 and shifted every date by four years and a day (calamine #706).
//   2. Rich text: the plain `<t>` of an item and the text of its `<r>` runs are joined, plain text first, whatever the
//      order they are written in; phonetic text (`<rPh>`) is left out. (RichText below.)
//   3. CDATA in an inline or shared string is the text of the string, markup characters included. (xlsx-xml.mts.)
//   4. `_xHHHH_` escapes (a carriage return is written `_x000D_`) are not decoded: the old reader did not either, and the
//      CSV of a workbook must not change under it. Shared strings lose "x005F_" (so `_x005F_` reads as `_`), inline
//      strings are left as written, as in openpyxl. See readSharedStrings and the test of the same name.
//   5. Strict OOXML (purl.oclc.org namespaces and relationship types): the relationship that names a sheet is found by
//      the namespace of its prefix ending in /relationships, and its target is resolved the same way, so both forms read.
//   6. The workbook part need not be xl/workbook.xml: it is the part whose content type says it is the workbook main
//      part, and its relationships file sits next to it.
//   7. The built-in East Asian date formats (numFmtId 27-36 and 50-58) are dates, unless the file defines the id.
//   8. An entity the XML does not define (&constructor; included) is refused, never looked up on an object.

import { closeSync, fsyncSync, openSync, readFileSync, statSync, writeSync } from 'node:fs';
import { posix } from 'node:path';
import { ZipArchive } from './xlsx-zip.mts';
import { type Attribute, parseXml, decodeXml, workCounter } from './xlsx-xml.mts';
import { castNumber, parseInt10, storedText, durationFromExcel, dateFromExcel, isoCellText, BUILTIN_FORMATS, isDateFormat, isDurationFormat, parseRowNumber, MAX_SHEET_COLUMN, referenceColumn, isEastAsianDateId } from './xlsx-cells.mts';
import { InputError, FormatError, shownPath, nameOf, stemOf, withName, checkSource, checkTarget, createTemp, moveIntoPlace, removeQuietly, closeQuietly, csvLine, type Temp } from './xlsx-common.mts';
export interface Limits {
  /** What the parts of a workbook unpack to, all together. */
  maxUnpackedBytes: number;
  maxSheets: number;
  maxColumns: number;
  maxCells: number;
  maxCsvBytes: number;
  /** The size of the workbook file itself; it is read into memory whole. */
  maxInputBytes: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxUnpackedBytes: 256 * 1024 * 1024,
  maxSheets: 100,
  maxColumns: 200,
  maxCells: 2_000_000,
  maxCsvBytes: 32 * 1024 * 1024,
  maxInputBytes: 512 * 1024 * 1024,
};

const SHEET_NAME_CHARS = 40;
const SHOWN_NAME_CHARS = 80;
const UNSAFE_NAME_CHARS = /[^\p{L}\p{N}_-]+/gu;
const NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

// ---------------------------------------------------------------------------------------------------------------------
// The workbook: which parts hold what
const MAIN_TYPES = [
  'application/vnd.ms-excel.template.macroEnabled.main+xml',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml',
  'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
];
// The namespaces of the elements of a workbook part: Transitional and Strict SpreadsheetML.
const MAIN_NAMESPACES: ReadonlySet<string> = new Set(['http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'http://purl.oclc.org/ooxml/spreadsheetml/main']);
const SHARED_STRINGS_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml';
const READABLE_SUFFIXES = ['.xlsx', '.xlsm', '.xltx', '.xltm'];

interface Workbook {
  archive: ZipArchive;
  epoch1904: boolean;
  sheets: { title: string; path: string }[];
  sharedStrings: string[];
  dateStyles: ReadonlySet<number>;
  durationStyles: ReadonlySet<number>;
}

export const attribute = (attributes: readonly Attribute[], name: string): string | undefined => attributes.find(([key]) => key === name)?.[1];

/**
 * The text of an inline or shared string item (`<is>` or `<si>`): its plain text, then the text of its runs. Phonetic
 * text and formatting are left out.
 */
class RichText {
  private plain: string | null = null;
  private readonly runs: string[] = [];
  private capturing: 'plain' | 'run' | null = null;
  private captured: string | null = null;

  // `depth` is the depth below the item (the item itself is 1) and `parent` the name of the element above the current one.
  private kind(depth: number, name: string, parent: string): 'plain' | 'run' | null {
    if (name !== 't') return null;
    if (depth === 2) return 'plain';
    if (depth === 3 && parent === 'r') return 'run';
    return null;
  }

  start(depth: number, name: string, parent: string): void {
    workCounter.steps++;
    const kind = this.kind(depth, name, parent);
    if (kind === null) return;
    this.capturing = kind;
    this.captured = null;
  }

  text(text: string): void {
    if (this.capturing !== null) this.captured = (this.captured ?? '') + text;
  }

  end(depth: number, name: string, parent: string): void {
    workCounter.steps++;
    if (this.capturing === null || this.kind(depth, name, parent) !== this.capturing) return;
    if (this.capturing === 'plain') this.plain = this.captured;
    else if (this.captured !== null) this.runs.push(this.captured);
    this.capturing = null;
  }

  content(): string {
    return (this.plain ?? '') + this.runs.join('');
  }
}

function readSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const elements: string[] = [];
  let item: RichText | null = null;
  let itemAt = -1;
  parseXml(xml, {
    start(name) {
      elements.push(name);
      if (item === null && name === 'si') {
        item = new RichText();
        itemAt = elements.length - 1;
      } else if (item !== null) {
        item.start(elements.length - itemAt, name, elements[elements.length - 2]!);
      }
    },
    text(text) {
      if (item !== null) item.text(text);
    },
    end(name) {
      if (item !== null) {
        if (name === 'si' && elements.length - 1 === itemAt) {
          strings.push(item.content().replaceAll('x005F_', ''));
          item = null;
        } else {
          item.end(elements.length - itemAt, name, elements[elements.length - 2]!);
        }
      }
      elements.pop();
    },
  });
  return strings;
}

function readStyles(xml: string): { date: Set<number>; duration: Set<number> } {
  const custom = new Map<number, string>();
  const formats: (number | null)[] = [];
  let inCellXfs = false;
  parseXml(xml, {
    start(name, attributes) {
      if (name === 'numFmt') {
        const id = attribute(attributes, 'numFmtId');
        const code = attribute(attributes, 'formatCode');
        if (id !== undefined && code !== undefined) custom.set(parseInt(id, 10), code);
      } else if (name === 'cellXfs') {
        inCellXfs = true;
      } else if (name === 'xf' && inCellXfs) {
        const id = attribute(attributes, 'numFmtId');
        formats.push(id === undefined ? 0 : parseInt(id, 10));
      }
    },
    end(name) {
      if (name === 'cellXfs') inCellXfs = false;
    },
  });
  const date = new Set<number>();
  const duration = new Set<number>();
  formats.forEach((id, index) => {
    const code = id === null ? undefined : (custom.get(id) ?? BUILTIN_FORMATS[id]);
    // the built-in formats of the Chinese, Japanese and Korean locales (27 to 36, 50 to 58) are dates, unless the file defines the id itself
    if (isDateFormat(code) || (id !== null && !custom.has(id) && isEastAsianDateId(id))) date.add(index);
    if (isDurationFormat(code)) duration.add(index);
  });
  return { date, duration };
}

/** The `r:id` of a <sheet>: the attribute `id` in the relationships namespace, whatever its prefix. */
function relationshipId(attributes: readonly Attribute[], scope: ReadonlyMap<string, string>): string | undefined {
  for (const [name, value] of attributes) {
    const colon = name.indexOf(':');
    if (colon > 0 && name.slice(colon + 1) === 'id' && (scope.get(name.slice(0, colon)) ?? '').endsWith('/relationships')) return value;
  }
  return undefined;
}

function readWorkbookPart(xml: string): { epoch1904: boolean; sheets: { name: string; id: string | undefined }[] } {
  let epoch1904 = false;
  const sheets: { name: string; id: string | undefined }[] = [];
  // The prefixes in scope are kept in one map (the default namespace under ''); an element that declares prefixes puts
  // back what it replaced when it ends, so the work is linear however deep the elements nest.
  const prefixes = new Map<string, string>();
  const undo: ([string, string | undefined][] | null)[] = [];
  // The elements that are open: the namespace of each ('' when it has none) and its local name.
  const open: { namespace: string; name: string }[] = [];
  parseXml(xml, {
    start(name, attributes, qualified) {
      let saved: [string, string | undefined][] | null = null;
      workCounter.steps += 1 + attributes.length;
      for (const [key, value] of attributes) {
        if (key !== 'xmlns' && !key.startsWith('xmlns:')) continue;
        const prefix = key.slice(6);
        (saved ??= []).push([prefix, prefixes.get(prefix)]);
        prefixes.set(prefix, value);
      }
      undo.push(saved);
      workCounter.steps += saved?.length ?? 0;
      const colon = qualified.indexOf(':');
      const namespace = prefixes.get(colon < 0 ? '' : qualified.slice(0, colon)) ?? '';
      // workbookPr counts only as a direct child of the workbook element. It is the workbook property when it is in the
      // SpreadsheetML main namespace (either form), in no namespace at all, or in its workbook's own namespace (the old
      // reader matched the name only, so a workbook of another kind still reads); a workbookPr that names another
      // namespace is another element: the x15:workbookPr that Excel writes into extLst is one.
      if (name === 'workbookPr' && open.length === 1 && open[0]!.name === 'workbook' && (namespace === '' || MAIN_NAMESPACES.has(namespace) || namespace === open[0]!.namespace)) {
        const flag = attribute(attributes, 'date1904');
        epoch1904 = flag !== undefined && flag !== '' && !['false', 'f', '0'].includes(flag);
      } else if (name === 'sheet') {
        const title = attribute(attributes, 'name');
        if (title === undefined) throw new FormatError('a sheet in the workbook has no name');
        sheets.push({ name: title, id: relationshipId(attributes, prefixes) });
      }
      open.push({ namespace, name });
    },
    end() {
      open.pop();
      const saved = undo.pop();
      if (!saved) return;
      workCounter.steps += saved.length;
      for (let n = saved.length - 1; n >= 0; n--) {
        const [prefix, before] = saved[n]!;
        if (before === undefined) prefixes.delete(prefix);
        else prefixes.set(prefix, before);
      }
    },
  });
  return { epoch1904, sheets };
}

function readRelationships(archive: ZipArchive, partName: string): Map<string, { type: string; target: string }> {
  const slash = partName.lastIndexOf('/');
  const folder = slash >= 0 ? partName.slice(0, slash) : '';
  const relsPath = posix.join(folder, '_rels', `${partName.slice(slash + 1)}.rels`);
  const parent = posix.dirname(posix.dirname(relsPath));
  const found = new Map<string, { type: string; target: string }>();
  parseXml(decodeXml(archive.read(relsPath)), {
    start(name, attributes) {
      if (name !== 'Relationship') return;
      const id = attribute(attributes, 'Id');
      const target = attribute(attributes, 'Target');
      if (id === undefined || target === undefined) return;
      // a link to another file keeps its target as written, which is no part of this one, so its sheet is left out
      const external = attribute(attributes, 'TargetMode') === 'External';
      const resolved = external ? target : target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join(parent === '.' ? '' : parent, target));
      found.set(id, { type: attribute(attributes, 'Type') ?? '', target: resolved });
    },
  });
  return found;
}

function suffixOfFile(path: string): string {
  const base = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || /^\.+$/.test(base.slice(0, dot))) return '';
  return base.slice(dot).toLowerCase();
}

/** Read the parts of the workbook that are not sheets: manifest, strings, sheet list and styles. */
function openWorkbook(archive: ZipArchive, path: string): Workbook {
  if (!READABLE_SUFFIXES.includes(suffixOfFile(path))) {
    throw new FormatError(`the file name does not end in ${READABLE_SUFFIXES.join(', ')}`);
  }
  const overrides: { part: string; type: string }[] = [];
  const defaults = new Set<string>();
  parseXml(decodeXml(archive.read('[Content_Types].xml')), {
    start(name, attributes) {
      const type = attribute(attributes, 'ContentType');
      if (type === undefined) return;
      if (name === 'Override') overrides.push({ part: attribute(attributes, 'PartName') ?? '', type });
      else if (name === 'Default') defaults.add(type);
    },
  });
  const sharedPart = overrides.find((item) => item.type === SHARED_STRINGS_TYPE)?.part;
  const sharedStrings = sharedPart ? readSharedStrings(decodeXml(archive.read(sharedPart.slice(1)))) : [];
  let workbookPart: string | undefined;
  for (const type of MAIN_TYPES) {
    workbookPart = overrides.find((item) => item.type === type)?.part;
    if (workbookPart) break;
  }
  if (!workbookPart && MAIN_TYPES.some((type) => defaults.has(type))) workbookPart = '/xl/workbook.xml';
  if (!workbookPart) throw new FormatError('the file contains no workbook part');
  const partName = workbookPart.slice(1);
  const { epoch1904, sheets: listed } = readWorkbookPart(decodeXml(archive.read(partName)));
  const relationships = readRelationships(archive, partName);
  const sheets: { title: string; path: string }[] = [];
  for (const sheet of listed) {
    if (!sheet.id) continue;
    const relationship = relationships.get(sheet.id);
    if (!relationship) throw new FormatError(`the sheet ${shownName(sheet.name)} points to a relationship that is not there`);
    if (!archive.has(relationship.target) || relationship.type.includes('chartsheet')) continue;
    sheets.push({ title: sheet.name, path: relationship.target });
  }
  const styles = archive.has('xl/styles.xml') ? readStyles(decodeXml(archive.read('xl/styles.xml'))) : { date: new Set<number>(), duration: new Set<number>() };
  return { archive, epoch1904, sheets, sharedStrings, dateStyles: styles.date, durationStyles: styles.duration };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sheets: the rows of one sheet as lists of text
/** The rows of a sheet as lists of text, each up to its last value; blank rows inside are kept (as wide as the next
 *  row with a value), blank rows at the end are left out. */
export class RowStream {
  private readonly emit: (row: string[]) => void;
  private blank = 0;

  constructor(emit: (row: string[]) => void) {
    this.emit = emit;
  }

  addBlank(count: number): void {
    this.blank += count;
  }

  /** One row; the empty cells after its last value are not part of it. */
  add(values: readonly string[]): void {
    let width = values.length;
    while (width > 0 && values[width - 1] === '') width--;
    if (width === 0) {
      this.blank += 1;
      return;
    }
    const row = values.slice(0, width);
    while (this.blank > 0) {
      this.emit(Array<string>(width).fill(''));
      this.blank -= 1;
    }
    this.emit(row);
  }
}

interface CellState {
  column: number;
  type: string;
  style: number;
  value: string | null;
  inline: string | null;
  /** A cell whose column is past XFD: its reference and column. It is ignored when it holds no value, else refused. */
  pastEnd: { reference: string; column: number } | null;
}

/** The text of one cell, from its type, style and stored value. */
function cellValueText(book: Workbook, cell: CellState): string {
  if (cell.type === 'inlineStr') return cell.inline ?? '';
  const value = cell.value;
  if (value === null) return '';
  switch (cell.type) {
    case 'n': {
      const stored = castNumber(value);
      if (book.dateStyles.has(cell.style)) {
        const text = book.durationStyles.has(cell.style) ? durationFromExcel(stored) : dateFromExcel(stored, book.epoch1904);
        return text ?? '#VALUE!';
      }
      return storedText(stored);
    }
    case 's': {
      const given = parseInt10(value, 'a shared string index');
      const index = given < 0n ? given + BigInt(book.sharedStrings.length) : given;
      const text = index >= 0n && index < BigInt(book.sharedStrings.length) ? book.sharedStrings[Number(index)] : undefined;
      if (text === undefined) throw new FormatError(`shared string ${given} does not exist`);
      return text;
    }
    case 'b':
      return parseInt10(value, 'a boolean') !== 0n ? 'TRUE' : 'FALSE';
    case 'd':
      return isoCellText(value);
    default:
      return value;
  }
}

/** Read one sheet part, handing each row (up to its last value) to `emit`. `checkWidth` refuses a row wider than `columnLimit`. */
function readSheet(book: Workbook, path: string, emit: (row: string[]) => void, checkWidth: (width: number) => void, columnLimit: number): void {
  const rows = new RowStream(emit);
  const elements: string[] = [];
  let rowNumber = 0;
  let columnCounter = 0;
  let expected = 1;
  // What the row holds so far, kept as the cells are read: the value of each column that has one (a later cell of the
  // same column replaces it, an empty one blanks it), and the column of the last cell. A cell with no value is never
  // kept, and nor is one past the column limit (only the widest such column is remembered), so a row of millions of
  // cells costs no memory; the row is refused at its end if it turns out to be wider than the limit.
  let values = new Map<number, string>();
  let lastColumn = 0;
  let overColumn = 0;
  let skipRow = false;
  let inRow = false;
  let cell: CellState | null = null;
  let cellAt = -1;
  let valueSeen = false;
  let capturingValue = false;
  let inline: RichText | null = null;
  let inlineAt = -1;
  let inlineDone = false;

  function addCell(column: number, text: string): void {
    lastColumn = column;
    if (text !== '') {
      if (column > columnLimit) overColumn = Math.max(overColumn, column);
      else values.set(column, text);
    } else if (values.has(column)) {
      values.set(column, '');
    }
  }

  function finishRow(index: number): void {
    if (expected < index) {
      rows.addBlank(index - expected);
      expected = index;
    }
    if (expected > index) return;
    expected += 1;
    // A row is as wide as its last cell: a cell further right than that one is left out.
    let width = 0;
    for (const [column, text] of values) if (text !== '' && column <= lastColumn && column > width) width = column;
    if (overColumn > 0 && overColumn <= lastColumn && overColumn > width) width = overColumn;
    checkWidth(width);
    const row = Array<string>(width).fill('');
    for (const [column, text] of values) if (column >= 1 && column <= width) row[column - 1] = text;
    rows.add(row);
  }

  parseXml(decodeXml(book.archive.read(path)), {
    start(name, attributes) {
      elements.push(name);
      const depth = elements.length - 1;
      if (name === 'row' && !inRow) {
        const given = attribute(attributes, 'r');
        rowNumber = given === undefined ? rowNumber + 1 : parseRowNumber(given);
        columnCounter = 0;
        values = new Map();
        lastColumn = 0;
        overColumn = 0;
        // a row that comes after a later row number is left out whole, so its width is not looked at
        skipRow = rowNumber < expected;
        inRow = true;
      } else if (name === 'c' && inRow && cell === null) {
        const reference = attribute(attributes, 'r');
        let pastEnd: { reference: string; column: number } | null = null;
        if (reference) {
          const column = referenceColumn(reference);
          if (column > MAX_SHEET_COLUMN) pastEnd = { reference, column };
          else columnCounter = column;
        } else {
          columnCounter += 1;
        }
        const style = attribute(attributes, 's');
        cell = { column: columnCounter, type: attribute(attributes, 't') ?? 'n', style: style ? Number(parseInt10(style, 'a style index')) : 0, value: null, inline: null, pastEnd };
        cellAt = depth;
        valueSeen = false;
        capturingValue = false;
        inline = null;
        inlineDone = false;
      } else if (cell !== null) {
        if (name === 'v' && depth === cellAt + 1 && !valueSeen) {
          valueSeen = true;
          capturingValue = true;
        } else if (name === 'is' && depth === cellAt + 1 && cell.type === 'inlineStr' && !inlineDone && inline === null) {
          inline = new RichText();
          inlineAt = depth;
        } else if (inline !== null && !inlineDone) {
          inline.start(elements.length - inlineAt, name, elements[elements.length - 2]!);
        }
      }
    },
    text(text) {
      if (cell === null) return;
      if (capturingValue) cell.value = (cell.value ?? '') + text;
      else if (inline !== null && !inlineDone) inline.text(text);
    },
    end(name) {
      const depth = elements.length - 1;
      if (cell !== null) {
        if (depth === cellAt) {
          cell.inline = inline === null ? null : inline.content();
          if (cell.pastEnd !== null) {
            // past the last column of a sheet: formatting only is ignored, a value is bad input
            const empty = cell.type === 'inlineStr' ? (cell.inline ?? '') === '' : cell.value === null;
            if (!empty) throw new FormatError(`${cell.pastEnd.reference} is not a valid cell coordinate (columns end at XFD)`);
            // with no value it is not a column of the row, but it is still the row's last cell
            if (!skipRow) lastColumn = cell.pastEnd.column;
          } else {
            const text = cellValueText(book, cell);
            if (!skipRow) addCell(cell.column, text);
          }
          cell = null;
        } else if (name === 'v' && capturingValue && depth === cellAt + 1) {
          capturingValue = false;
          if (cell.value === '') cell.value = null;
        } else if (inline !== null && !inlineDone) {
          if (name === 'is' && depth === inlineAt) inlineDone = true;
          else inline.end(elements.length - inlineAt, name, elements[elements.length - 2]!);
        }
      }
      if (name === 'row' && inRow && cell === null) {
        inRow = false;
        finishRow(rowNumber);
      }
      elements.pop();
    },
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The CSV files of a read, within their bounds
/** A sheet name as a part of a file name: letters, digits, _ and -, at most 40 of them, never empty. */
export function safeSheetName(name: string): string {
  const safe = Array.from(name.replace(UNSAFE_NAME_CHARS, '_')).slice(0, SHEET_NAME_CHARS).join('').replace(/^[_-]+|[_-]+$/g, '');
  return safe || 'sheet';
}

/** A sheet name for one line of output: what cannot be printed is escaped, and a long name is cut. */
export function shownName(name: string): string {
  const chars = Array.from(name);
  const shown = chars
    .slice(0, SHOWN_NAME_CHARS)
    .map((char) => {
      if (char === ' ' || !NOT_PRINTABLE.test(char)) return char;
      const code = char.codePointAt(0)!;
      return code <= 0xffff ? `\\u${code.toString(16).padStart(4, '0')}` : `\\U${code.toString(16).padStart(8, '0')}`;
    })
    .join('');
  return chars.length > SHOWN_NAME_CHARS ? `${shown}...` : shown;
}

/** What the CSV files of one read may hold: columns in a row, and cells and bytes in all the sheets together. */
export class Budget {
  readonly maxColumns: number;
  readonly maxCells: number;
  readonly maxBytes: number;
  cells = 0;
  bytes = 0;

  constructor(limits: { maxColumns: number; maxCells: number; maxBytes: number }) {
    this.maxColumns = limits.maxColumns;
    this.maxCells = limits.maxCells;
    this.maxBytes = limits.maxBytes;
  }

  /** Refuse a row of `width` columns, before any room is made for it. */
  checkColumns(label: string, number: number, width: number): void {
    if (width > this.maxColumns) throw new InputError(`${label}: row ${number} has ${width} columns, more than the ${this.maxColumns} allowed`);
  }

  takeRow(label: string, number: number, width: number): void {
    this.checkColumns(label, number, width);
    if (this.cells + width > this.maxCells) {
      throw new InputError(`${label}: row ${number} would make more than the ${this.maxCells} cells allowed in all the sheets together`);
    }
    this.cells += width;
  }

  takeText(label: string, text: string): void {
    const size = Buffer.byteLength(text, 'utf8');
    if (this.bytes + size > this.maxBytes) {
      throw new InputError(`${label}: the CSV would hold more than the ${this.maxBytes} bytes allowed in all the sheets together`);
    }
    this.bytes += size;
  }
}

const FLUSH_AT = 1 << 20;

/** Write the rows that `feed` hands over to the open file `fd` as CSV within the budget; return the number of rows. */
function streamRows(fd: number, label: string, budget: Budget, feed: (emit: (row: string[]) => void, checkWidth: (width: number) => void, columnLimit: number) => void): number {
  let count = 0;
  let pending: string[] = [];
  let pendingSize = 0;
  const flush = (): void => {
    if (pending.length > 0) writeSync(fd, pending.join(''));
    pending = [];
    pendingSize = 0;
  };
  const checkWidth = (width: number): void => budget.checkColumns(label, count + 1, width);
  feed((row) => {
    budget.takeRow(label, count + 1, row.length);
    const line = csvLine(row);
    budget.takeText(label, line);
    pending.push(line);
    pendingSize += line.length;
    count += 1;
    if (pendingSize >= FLUSH_AT) flush();
  }, checkWidth, budget.maxColumns);
  flush();
  return count;
}

/** Write rows (lists of text) to a CSV file within the budget; return the number of rows written. */
export function writeRows(rows: Iterable<readonly string[]>, target: string, label: string, budget: Budget): number {
  const fd = openSync(target, 'w');
  try {
    return streamRows(fd, label, budget, (emit) => {
      for (const row of rows) emit([...row]);
    });
  } finally {
    closeSync(fd);
  }
}

function sheetTarget(requested: string, number: number, title: string): string {
  return withName(requested, `${stemOf(nameOf(requested))}.${number}-${safeSheetName(title)}.csv`);
}

/** Write each sheet of the plan to a temp file next to its target, then move them all into place. A failure leaves no
 *  temp file and no new target. Returns (title, target, rows written) for each sheet. */
function writeSheets(book: Workbook, plan: { title: string; path: string; target: string }[], budget: Budget): { title: string; target: string; count: number }[] {
  const written: Temp[] = [];
  const results: { title: string; target: string; count: number }[] = [];
  // Sheets that point to the same part read it once; the rows are kept for the later ones (they are within the budget,
  // as every row is counted when it is first written).
  const uses = new Map<string, number>();
  for (const { path } of plan) uses.set(path, (uses.get(path) ?? 0) + 1);
  const kept = new Map<string, string[][]>();
  try {
    plan.forEach((sheet, index) => {
      const number = index + 1;
      const temp = createTemp(sheet.target);
      written.push(temp);
      const label = `sheet ${number} (${shownName(sheet.title)})`;
      try {
        const count = streamRows(temp.fd, label, budget, (emit, checkWidth, columnLimit) => {
          const again = kept.get(sheet.path);
          if (again) {
            for (const row of again) emit(row);
            return;
          }
          const rows: string[][] = [];
          const share = (uses.get(sheet.path) ?? 0) > 1;
          readSheet(book, sheet.path, (row) => {
            emit(row);
            if (share) rows.push(row);
          }, checkWidth, columnLimit);
          if (share) kept.set(sheet.path, rows);
        });
        fsyncSync(temp.fd);
        results.push({ title: sheet.title, target: sheet.target, count });
      } catch (error) {
        closeQuietly(temp.fd);
        if (error instanceof InputError) throw error;
        throw new InputError(`cannot read ${label}: ${(error as Error).message}`);
      }
    });
    // Each fd stays open until its file is moved (moveIntoPlace closes it), so no inode is reused before the check.
    for (const temp of written) moveIntoPlace(temp);
    return results;
  } catch (error) {
    for (const temp of written) {
      closeQuietly(temp.fd);
      removeQuietly(temp.path);
    }
    throw error;
  }
}

/** Refuse a workbook that unpacks to more than `limit` bytes (the sizes its zip directory declares). */
export function checkUnpackedSize(path: string, limit: number): void {
  let archive: ZipArchive;
  try {
    archive = ZipArchive.open(readFileSync(path));
  } catch (error) {
    if (error instanceof FormatError) throw new InputError(`not a readable XLSX (zip) file: ${error.message}`);
    throw error;
  }
  if (archive.unpackedBytes > limit) throw new InputError(`workbook unpacks to ${archive.unpackedBytes} bytes, more than the ${limit} allowed`);
}

export function runRead(args: readonly string[], limits: Limits): string[] {
  const source = args[0]!;
  const requested = args[1]!;
  checkSource(source);
  checkTarget(requested, source, '.csv');
  const size = statSync(source).size;
  if (size > limits.maxInputBytes) throw new InputError(`the workbook file is ${size} bytes, more than the ${limits.maxInputBytes} allowed`);
  const bytes = readFileSync(source);
  if (!ZipArchive.isZip(bytes)) throw new InputError(`not an XLSX file (not a zip archive): ${shownPath(source)}`);
  let archive: ZipArchive;
  try {
    archive = ZipArchive.open(bytes, limits.maxUnpackedBytes);
  } catch (error) {
    if (error instanceof FormatError) throw new InputError(`not a readable XLSX (zip) file: ${error.message}`);
    throw error;
  }
  if (archive.unpackedBytes > limits.maxUnpackedBytes) {
    throw new InputError(`workbook unpacks to ${archive.unpackedBytes} bytes, more than the ${limits.maxUnpackedBytes} allowed`);
  }
  // The file comes from a customer: it is read as data only, nothing in it is run and no link in it is followed.
  let book: Workbook;
  try {
    book = openWorkbook(archive, source);
  } catch (error) {
    if (error instanceof FormatError) throw new InputError(`not a readable XLSX workbook: ${error.message}`);
    throw error;
  }
  if (book.sheets.length === 0) throw new InputError('the workbook has no sheet');
  if (book.sheets.length > limits.maxSheets) {
    throw new InputError(`the workbook has ${book.sheets.length} sheets, more than the ${limits.maxSheets} allowed`);
  }
  const plan = book.sheets.map((sheet, index) => ({ ...sheet, target: sheetTarget(requested, index + 1, sheet.title) }));
  for (const { target } of plan) checkTarget(target, source, '.csv');
  const budget = new Budget({ maxColumns: limits.maxColumns, maxCells: limits.maxCells, maxBytes: limits.maxCsvBytes });
  const results = writeSheets(book, plan, budget);
  return results.map(({ title, target, count }, index) => `sheet ${index + 1} ${shownName(title)}: ${target} (${count} rows)`);
}

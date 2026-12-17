#!/usr/bin/env node
// Write a Markdown table to XLSX (or CSV), or read every sheet of an XLSX to CSV files, for the arch pack.
//
//   xlsx.mts write <table.md> <out.xlsx> [--csv]
//   xlsx.mts read  <in.xlsx>  <out.csv>
//
// `write` takes the Markdown table in table.md (a header row, a separator row, then body rows; `\|` is a pipe inside a
// cell; cells are trimmed, nothing else of Markdown is read). The file holds one table and text around it, fenced code
// aside: a second table, or a table row after the first table has ended (after a blank line, say), is bad input, and so
// is a line that starts with `|` and does not end with `|`, and a body row with more cells than the header. These are
// the inputs trace-check.mts refuses too, so a row is never exported that the check did not see. A row with fewer cells
// is padded with empty cells. The XLSX has one sheet, a bold frozen header row and every cell stored as text, so a cell
// that starts with `=` is text and never a formula. With --csv it writes CSV instead, next to the requested path with
// the suffix .csv (UTF-8 with a BOM so Excel opens Korean and Japanese text correctly; a cell that starts with = + - @
// or a tab or carriage return gets a single quote in front so a spreadsheet does not run it as a formula), says so on
// stderr and exits 0.
//
// `read` writes the values of every sheet (never formulas: the value Excel stored last time) as UTF-8 CSV without a BOM
// and without the quote prefix, so a program reads every cell as it is: one file for each sheet, named
// `<out stem>.<n>-<sheet name>.csv` next to the requested file (the stem is the requested name without its last suffix,
// n counts the sheets from 1, and the sheet name is cut down to letters, digits, `_` and `-`, at most 40 of them,
// because a sheet name comes from the file). It prints one line for each sheet, `sheet <n> <name>: <file> (<rows>
// rows)`, with the name as the file gave it, characters that cannot be printed escaped as \uXXXX. Shared and inline
// strings (rich text read as plain text), numbers, booleans, errors and dates are read; a number whose cell format is a
// date or a time (the built-in East Asian date formats, numFmtId 27-36 and 50-58, too) is written in ISO form
// (2026-12-14T09:30:00, or 09:30:00 for a time of day), a duration format as
// `1 day, 2:03:04`. The workbook is parsed as data only: nothing in it is evaluated or run, and nothing is fetched.
// The CSV is bounded, and a workbook over a bound is refused with exit 2 and a message, never cut short; nothing is
// written then, and the files of an earlier read are left as they were. The bounds are 100 sheets, 200 columns in a row,
// 2,000,000 cells and 32 MiB of CSV in all the sheets together (the cells of blank rows between data rows count, as
// they are written, and a row's columns are counted up to its last value), 256 MiB for what the zip unpacks to, which is
// checked before each part is inflated and again after. Only the zip features an XLSX uses are read: stored and
// deflated parts; zip64, encrypted and other archives are refused as not a workbook.
//
// Where it writes: the skill lets an agent run this script without asking, so the script keeps its output to a file of
// the right kind in a safe place. `write` makes a file whose name ends in .xlsx (the CSV of --csv ends in .csv), `read`
// takes an output name ending in .csv and writes only .csv files, and the folder (links followed) must be the working
// folder, the temporary folder or below one of them. An existing file is replaced only if it is a regular file; a
// link, a folder or another kind of file is refused. A cell with a value in a column past XFD is bad input; one with no value (only a format) is ignored.
//
// Needs only Node (no packages): it has its own small zip reader and writer and reads the XML without a library.
// Exit code: 0 done, 2 bad input or a usage error.

import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { PROG, InputError } from './lib/xlsx-common.mts';
import { DEFAULT_LIMITS, type Limits, runRead } from './lib/xlsx-read.mts';
import { runWrite } from './lib/xlsx-write.mts';

/** The command line is wrong: usage on stderr, exit 2. */
class UsageError extends Error {
  readonly usage: string;
  readonly program: string;
  constructor(usage: string, message: string, program = PROG) {
    super(message);
    this.usage = usage;
    this.program = program;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The command line

const MAIN_USAGE = `usage: ${PROG} [-h] {write,read} ...`;
const WRITE_USAGE = `usage: ${PROG} write [-h] [--csv] table out`;
const READ_USAGE = `usage: ${PROG} read [-h] workbook out`;
const MAIN_HELP =
  `${MAIN_USAGE}\n\nMarkdown table to XLSX or CSV, and every sheet of an XLSX to CSV.\n\n` +
  'positional arguments:\n  {write,read}\n    write       write the Markdown table of a file as XLSX (or CSV)\n' +
  '    read        read every sheet of an XLSX into one CSV file each\n\noptions:\n  -h, --help    show this help message and exit\n';
const WRITE_HELP =
  `${WRITE_USAGE}\n\npositional arguments:\n  table       Markdown file holding the table\n  out         XLSX file to write\n\n` +
  'options:\n  -h, --help  show this help message and exit\n  --csv       write CSV next to OUT (suffix .csv) instead of XLSX\n';
const READ_HELP =
  `${READ_USAGE}\n\npositional arguments:\n  workbook    XLSX file to read\n  out         names the CSV files: <OUT stem>.<n>-<sheet name>.csv\n\n` +
  'options:\n  -h, --help  show this help message and exit\n';

type Parsed =
  | { command: 'help'; text: string }
  | { command: 'write'; positional: string[]; csv: boolean }
  | { command: 'read'; positional: string[] };

function parseArguments(argv: readonly string[]): Parsed {
  const first = argv[0];
  if (first === undefined) throw new UsageError(MAIN_USAGE, 'the following arguments are required: command');
  if (first === '-h' || first === '--help') return { command: 'help', text: MAIN_HELP };
  if (first !== 'write' && first !== 'read') {
    throw new UsageError(MAIN_USAGE, `argument command: invalid choice: '${first}' (choose from 'write', 'read')`);
  }
  const usage = first === 'write' ? WRITE_USAGE : READ_USAGE;
  const positional: string[] = [];
  const unknown: string[] = [];
  let csv = false;
  let optionsEnded = false;
  for (const arg of argv.slice(1)) {
    if (!optionsEnded && arg === '--') optionsEnded = true;
    else if (!optionsEnded && (arg === '-h' || arg === '--help')) return { command: 'help', text: first === 'write' ? WRITE_HELP : READ_HELP };
    else if (!optionsEnded && first === 'write' && arg.length >= 3 && '--csv'.startsWith(arg)) csv = true;
    else if (!optionsEnded && arg.startsWith('-') && arg !== '-') unknown.push(arg);
    else positional.push(arg);
  }
  const names = first === 'write' ? ['table', 'out'] : ['workbook', 'out'];
  if (positional.length < names.length) {
    throw new UsageError(usage, `the following arguments are required: ${names.slice(positional.length).join(', ')}`, `${PROG} ${first}`);
  }
  const extra = [...positional.slice(names.length), ...unknown];
  if (extra.length > 0) throw new UsageError(MAIN_USAGE, `unrecognized arguments: ${extra.join(' ')}`);
  return first === 'write' ? { command: 'write', positional, csv } : { command: 'read', positional };
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run the command line (without `node` and the script): what it prints and its exit code. `limits` replace the defaults. */
export function run(argv: readonly string[], limits: Partial<Limits> = {}): RunResult {
  const bounds: Limits = { ...DEFAULT_LIMITS, ...limits };
  try {
    const parsed = parseArguments(argv);
    if (parsed.command === 'help') return { code: 0, stdout: parsed.text, stderr: '' };
    if (parsed.command === 'write') {
      const done = runWrite(parsed.positional, parsed.csv);
      return { code: 0, stdout: done.stdout, stderr: done.stderr };
    }
    const lines = runRead(parsed.positional, bounds);
    return { code: 0, stdout: lines.map((line) => `${line}\n`).join(''), stderr: '' };
  } catch (error) {
    if (error instanceof UsageError) return { code: 2, stdout: '', stderr: `${error.usage}\n${error.program}: error: ${error.message}\n` };
    if (error instanceof InputError) return { code: 2, stdout: '', stderr: `${PROG}: ${error.message}\n` };
    if (error instanceof Error && typeof (error as NodeJS.ErrnoException).code === 'string') {
      return { code: 2, stdout: '', stderr: `${PROG}: ${error.message}\n` };
    }
    throw error;
  }
}

// True when this file is the entry point. An argv[1] that is not a real file (a program started as `node runner`)
// means it is not.
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const result = run(process.argv.slice(2));
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.code;
}

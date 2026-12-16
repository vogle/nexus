#!/usr/bin/env python3
"""Write a Markdown table to XLSX (or CSV), or read every sheet of an XLSX to CSV files, for the arch pack.

Usage:
    xlsx.py write <table.md> <out.xlsx> [--csv]
    xlsx.py read  <in.xlsx>  <out.csv>

`write` takes the Markdown table in table.md (a header row, a separator row, then body rows; `\\|` is a pipe inside a
cell; cells are trimmed, nothing else of Markdown is read). The file holds one table and text around it, fenced code
aside: a second table, or a table row after the first table has ended (after a blank line, say), is bad input, and so
is a line that starts with `|` and does not end with `|`, and a body row with more cells than the header. These are
the inputs trace-check.mts refuses too, so a row is never exported that the check did not see. A row with fewer cells
is padded with empty cells. The XLSX has one sheet, a bold frozen header row and every cell stored as text, so a cell
that starts with `=` is text and never a formula. With --csv, or when openpyxl cannot be imported, it writes CSV
instead, next to the requested path with the suffix .csv (UTF-8 with a BOM so Excel opens Korean and Japanese text
correctly; a cell that starts with = + - @ or a tab or carriage return gets a single quote in front so a spreadsheet
does not run it as a formula), says why on stderr and exits 0.

`read` writes the values of every sheet (never formulas) as UTF-8 CSV without a BOM and without the quote prefix, so a
program reads every cell as it is: one file for each sheet, named `<out stem>.<n>-<sheet name>.csv` next to the
requested file (the stem is the requested name without its last suffix, n counts the sheets from 1, and the sheet name
is cut down to letters, digits, `_` and `-`, at most 40 of them, because a sheet name comes from the file). It prints
one line for each sheet, `sheet <n> <name>: <file> (<rows> rows)`, with the name as the file gave it, characters that
cannot be printed escaped as \\uXXXX. The workbook is opened read-only and nothing in it is evaluated or run.
The CSV is bounded, and a workbook over a bound is refused with exit 2 and a message, never cut short; nothing is
written then, and the files of an earlier read are left as they were. The bounds are 100 sheets, 200 columns in a row,
2,000,000 cells and 32 MiB of CSV in all the sheets together (the cells of blank rows between data rows count, as
they are written, and a row's columns are counted up to its last value). Reading needs openpyxl.

Run it with openpyxl through uv: `uv run --no-project --with openpyxl python xlsx.py ...`. It runs under
`python3 -I` and uses the standard library apart from openpyxl, which is imported only when needed.

Exit code: 0 done (a CSV fallback counts), 1 `read` without openpyxl, 2 bad input or a usage error.
"""

from __future__ import annotations

import argparse
import csv
import datetime
import os
import re
import sys
import tempfile
import zipfile
from pathlib import Path

PROG = "xlsx.py"
# A workbook whose parts unpack to more than this is refused before openpyxl opens it (zip bomb).
MAX_UNPACKED_BYTES = 256 * 1024 * 1024
# What `read` writes is bounded too (a small sparse sheet can unpack into a huge CSV).
MAX_SHEETS = 100
MAX_COLUMNS = 200
MAX_CELLS = 2_000_000
MAX_CSV_BYTES = 32 * 1024 * 1024
SHEET_NAME_CHARS = 40
SHOWN_NAME_CHARS = 80
SEPARATOR_ROW = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")
# A CSV cell that starts with one of these can run as a formula when opened in a spreadsheet (OWASP CSV injection).
CSV_FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")
UNESCAPED_PIPE = re.compile(r"(?<!\\)\|")
FENCE = re.compile(r"^[ \t]*(`{3,}|~{3,})(.*)$")
UNSAFE_NAME_CHARS = re.compile(r"[^\w-]+")
READ_NEEDS_OPENPYXL = (
    "reading an XLSX needs openpyxl, which cannot be imported here; run it as "
    'uv run --no-project --with openpyxl python "{script}" read <in.xlsx> <out.csv>'
)


class InputError(Exception):
    """The input, an output path or the table is not usable: exit 2."""


class ToolMissing(Exception):
    """A tool the command needs is not available: exit 1."""


def split_row(line: str) -> list[str]:
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    return [cell.replace("\\|", "|").strip() for cell in UNESCAPED_PIPE.split(body)]


def fenced_lines(lines: list[str]) -> list[bool]:
    """One flag per line: True for the lines of a fenced code block, fence lines included; an unclosed fence runs on."""
    flags: list[bool] = []
    opened: tuple[str, int] | None = None
    for line in lines:
        fence = FENCE.match(line)
        if opened is None:
            if fence and not (fence.group(1)[0] == "`" and "`" in fence.group(2)):
                opened = (fence.group(1)[0], len(fence.group(1)))
                flags.append(True)
            else:
                flags.append(False)
            continue
        if fence and fence.group(1)[0] == opened[0] and len(fence.group(1)) >= opened[1] and not fence.group(2).strip():
            opened = None
        flags.append(True)
    return flags


def is_row(line: str) -> bool:
    """A whole table row: starts with `|` and ends with an unescaped `|`."""
    text = line.strip()
    return len(text) >= 2 and text.startswith("|") and text.endswith("|") and not text.endswith("\\|")


def find_header(lines: list[str], fenced: list[bool], start: int) -> tuple[int, list[str]] | None:
    """The first header row at or after line `start` that a separator row follows, outside fenced code."""
    for index in range(start, len(lines) - 1):
        header_line, separator = lines[index], lines[index + 1]
        if fenced[index] or fenced[index + 1]:
            continue
        if "|" not in header_line or "|" not in separator or not SEPARATOR_ROW.match(separator):
            continue
        header = split_row(header_line)
        if len(split_row(separator)) == len(header):
            return index, header
    return None


def parse_table(text: str, name: str = "table") -> list[list[str]]:
    """The header and body rows of the Markdown table in text, every row as wide as the header.

    The text holds one table. A body row wider than the header, a second table and a table row after the table has
    ended are bad input; `name` and the line number go into the message.
    """
    lines = text.splitlines()
    fenced = fenced_lines(lines)
    for number, line in enumerate(lines, start=1):
        if not fenced[number - 1] and line.strip().startswith("|") and not is_row(line):
            raise InputError(f"{name}:{number}: a line that starts with | must also end with | "
                             "(a | inside a cell is written \\|)")
    found = find_header(lines, fenced, 0)
    if found is None:
        raise InputError("no Markdown table (a header row followed by a --- separator row) found")
    index, header = found
    rows = [header]
    end = index + 2
    while end < len(lines) and not fenced[end] and lines[end].strip() and "|" in lines[end]:
        cells = split_row(lines[end])
        if len(cells) > len(header):
            raise InputError(f"{name}:{end + 1}: the row has {len(cells)} cells, the header has {len(header)}")
        rows.append(cells + [""] * (len(header) - len(cells)))
        end += 1
    later_header = find_header(lines, fenced, end)
    later_row = next((n for n in range(end, len(lines)) if not fenced[n] and lines[n].lstrip().startswith("|")), None)
    strays = [n for n in (later_header[0] if later_header else None, later_row) if n is not None]
    if strays:
        raise InputError(f"{name}:{min(strays) + 1}: a second table, or a table row after the first table has "
                         "ended; the file must hold one table with no blank line between its rows")
    return rows


def check_source(path: Path) -> None:
    if not path.exists():
        raise InputError(f"input not found: {path}")
    if not path.is_file():
        raise InputError(f"input is not a file: {path}")


def check_target(target: Path, source: Path) -> None:
    """Refuse an output that is a folder, a symlink, in a missing folder, or the input itself."""
    if target.is_symlink():
        raise InputError(f"refusing to write through a symlink: {target}")
    if target.is_dir():
        raise InputError(f"output is a folder: {target}")
    if not target.parent.is_dir():
        raise InputError(f"folder of the output does not exist: {target.parent}")
    if target.exists() and not target.is_file():
        raise InputError(f"output is not a regular file: {target}")
    if target.resolve() == source.resolve() or (target.exists() and os.path.samefile(target, source)):
        raise InputError(f"output would overwrite the input: {target}")


def check_unpacked_size(path: Path, limit: int) -> None:
    try:
        with zipfile.ZipFile(path) as archive:
            unpacked = sum(info.file_size for info in archive.infolist())
    except (zipfile.BadZipFile, OSError) as error:
        raise InputError(f"not a readable XLSX (zip) file: {error}") from error
    if unpacked > limit:
        raise InputError(f"workbook unpacks to {unpacked} bytes, more than the {limit} allowed")


def replace_file(target: Path, produce) -> None:
    """Call produce(temp_path) on a temp file next to target, then move it into place; leave nothing on a failure."""
    handle, name = tempfile.mkstemp(dir=target.parent, prefix=".xlsx-py-", suffix=".tmp")
    os.close(handle)
    temp = Path(name)
    try:
        produce(temp)
        os.replace(temp, target)
    except BaseException:
        temp.unlink(missing_ok=True)
        raise


def csv_safe(text: str) -> str:
    """The cell with a single quote in front when a spreadsheet could read it as a formula."""
    return "'" + text if text.startswith(CSV_FORMULA_STARTS) else text


def write_csv(rows: list[list[str]], target: Path) -> None:
    def produce(temp: Path) -> None:
        with open(temp, "w", encoding="utf-8-sig", newline="") as handle:
            csv.writer(handle).writerows([csv_safe(cell) for cell in row] for row in rows)

    replace_file(target, produce)


def write_xlsx(openpyxl, rows: list[list[str]], target: Path) -> None:
    from openpyxl.styles import Font
    from openpyxl.utils.exceptions import IllegalCharacterError

    workbook = openpyxl.Workbook()
    sheet = workbook.active
    try:
        for row_number, row in enumerate(rows, start=1):
            for column, text in enumerate(row, start=1):
                cell = sheet.cell(row=row_number, column=column)
                cell.value = text
                cell.data_type = "s"  # text, never a formula, even when it starts with =
                if row_number == 1:
                    cell.font = Font(bold=True)
    except IllegalCharacterError as error:
        raise InputError(f"a cell holds a character XLSX cannot store: {error}") from error
    sheet.freeze_panes = "A2"
    replace_file(target, lambda temp: workbook.save(temp))


def run_write(args: argparse.Namespace) -> None:
    source, requested = Path(args.table), Path(args.out)
    check_source(source)
    try:
        rows = parse_table(source.read_text(encoding="utf-8-sig"), str(source))
    except (OSError, UnicodeDecodeError) as error:
        raise InputError(f"cannot read {source} as UTF-8 text: {error}") from error

    reason = "--csv was given" if args.csv else None
    openpyxl = None
    if reason is None:
        check_target(requested, source)
        try:
            import openpyxl
        except ImportError as error:
            reason = f"openpyxl cannot be imported ({error})"
    if reason is None:
        write_xlsx(openpyxl, rows, requested)
        print(f"{PROG}: wrote {requested} ({len(rows) - 1} rows)")
        return

    target = requested.with_suffix(".csv")
    check_target(target, source)
    write_csv(rows, target)
    print(f"{PROG}: XLSX was not made: {reason}; wrote CSV {target} instead", file=sys.stderr)
    print(f"{PROG}: wrote {target} ({len(rows) - 1} rows)")


def cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, (datetime.datetime, datetime.date, datetime.time)):
        return value.isoformat()
    return str(value)


def sheet_rows(sheet):
    """The rows of a sheet as lists of text, each up to its last value; empty rows at the end are left out, empty
    rows between are kept. Empty cells after the last value (a cell that only has a format) are not part of a row."""
    blank_rows = 0
    for raw in sheet.iter_rows(values_only=True):
        row = [cell_text(value) for value in raw]
        while row and not row[-1]:
            row.pop()
        if not row:
            blank_rows += 1
            continue
        while blank_rows:
            yield [""] * len(row)
            blank_rows -= 1
        yield row


def safe_sheet_name(name: str) -> str:
    """A sheet name as a part of a file name: letters, digits, _ and -, at most SHEET_NAME_CHARS, never empty."""
    safe = UNSAFE_NAME_CHARS.sub("_", name)[:SHEET_NAME_CHARS].strip("_-")
    return safe or "sheet"


def shown_name(name: str) -> str:
    """A sheet name for one line of output: what cannot be printed is escaped, and a long name is cut."""
    cut = name[:SHOWN_NAME_CHARS]
    shown = "".join(
        char if char.isprintable() else f"\\u{ord(char):04x}" if ord(char) <= 0xFFFF else f"\\U{ord(char):08x}"
        for char in cut)
    return shown + "..." if len(name) > SHOWN_NAME_CHARS else shown


class Budget:
    """What the CSV files of one read may hold: columns in a row, and cells and bytes in all the sheets together."""

    def __init__(self, *, max_columns: int, max_cells: int, max_bytes: int) -> None:
        self.max_columns, self.max_cells, self.max_bytes = max_columns, max_cells, max_bytes
        self.cells = 0
        self.bytes = 0

    def take_row(self, label: str, number: int, width: int) -> None:
        if width > self.max_columns:
            raise InputError(f"{label}: row {number} has {width} columns, more than the {self.max_columns} allowed")
        if self.cells + width > self.max_cells:
            raise InputError(f"{label}: row {number} would make more than the {self.max_cells} cells allowed "
                             "in all the sheets together")
        self.cells += width

    def take_text(self, label: str, text: str) -> None:
        size = len(text.encode("utf-8"))
        if self.bytes + size > self.max_bytes:
            raise InputError(f"{label}: the CSV would hold more than the {self.max_bytes} bytes allowed "
                             "in all the sheets together")
        self.bytes += size


class CountedFile:
    """A text file that tells the budget about every write before it is made."""

    def __init__(self, handle, budget: Budget, label: str) -> None:
        self.handle, self.budget, self.label = handle, budget, label

    def write(self, text: str) -> int:
        self.budget.take_text(self.label, text)
        return self.handle.write(text)


def write_rows(rows, target: Path, label: str, budget: Budget) -> int:
    """Write rows (lists of text) to target as CSV within the budget; return the number of rows written."""
    count = 0
    with open(target, "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(CountedFile(handle, budget, label))
        for row in rows:
            budget.take_row(label, count + 1, len(row))
            writer.writerow(row)
            count += 1
    return count


def sheet_target(requested: Path, number: int, title: str) -> Path:
    return requested.with_name(f"{requested.stem}.{number}-{safe_sheet_name(title)}.csv")


def write_sheets(plan: list[tuple], budget: Budget) -> list[tuple[str, Path, int]]:
    """Write each (sheet, target) of the plan to a temp file next to its target, then move them all into place.

    Returns (title, target, rows written) for each sheet. A failure leaves no temp file and no new target.
    """
    written: list[tuple[Path, Path]] = []  # (temp, target)
    results: list[tuple[str, Path, int]] = []
    try:
        for number, (sheet, target) in enumerate(plan, start=1):
            handle, name = tempfile.mkstemp(dir=target.parent, prefix=".xlsx-py-", suffix=".tmp")
            os.close(handle)
            temp = Path(name)
            written.append((temp, target))
            label = f"sheet {number} ({shown_name(sheet.title)})"
            try:
                count = write_rows(sheet_rows(sheet), temp, label, budget)
            except InputError:
                raise
            except Exception as error:  # the sheet XML is read while the rows stream out
                raise InputError(f"cannot read {label}: {type(error).__name__}: {error}") from error
            results.append((sheet.title, target, count))
        for temp, target in written:
            os.replace(temp, target)
        return results
    except BaseException:
        for temp, _ in written:
            temp.unlink(missing_ok=True)
        raise


def run_read(args: argparse.Namespace) -> None:
    source, requested = Path(args.workbook), Path(args.out)
    check_source(source)
    check_target(requested, source)
    if not zipfile.is_zipfile(source):
        raise InputError(f"not an XLSX file (not a zip archive): {source}")
    check_unpacked_size(source, MAX_UNPACKED_BYTES)
    try:
        import openpyxl
    except ImportError as error:
        raise ToolMissing(READ_NEEDS_OPENPYXL.format(script=Path(__file__).resolve())) from error

    # The file comes from a customer: open it read-only for its stored values, follow no external link.
    try:
        workbook = openpyxl.load_workbook(source, read_only=True, data_only=True, keep_links=False)
    except Exception as error:  # a damaged or hostile file can fail in many ways inside openpyxl and zipfile
        raise InputError(f"not a readable XLSX workbook: {type(error).__name__}: {error}") from error
    try:
        sheets = list(workbook.worksheets)
        if not sheets:
            raise InputError("the workbook has no sheet")
        if len(sheets) > MAX_SHEETS:
            raise InputError(f"the workbook has {len(sheets)} sheets, more than the {MAX_SHEETS} allowed")
        for sheet in sheets:
            sheet.reset_dimensions()
        plan = [(sheet, sheet_target(requested, number, sheet.title)) for number, sheet in enumerate(sheets, start=1)]
        for _, target in plan:
            check_target(target, source)
        budget = Budget(max_columns=MAX_COLUMNS, max_cells=MAX_CELLS, max_bytes=MAX_CSV_BYTES)
        results = write_sheets(plan, budget)
    finally:
        workbook.close()
    for number, (title, target, count) in enumerate(results, start=1):
        print(f"sheet {number} {shown_name(title)}: {target} ({count} rows)")


def build_parser() -> argparse.ArgumentParser:
    description = "Markdown table to XLSX or CSV, and every sheet of an XLSX to CSV."
    parser = argparse.ArgumentParser(prog=PROG, description=description)
    commands = parser.add_subparsers(dest="command", required=True)
    write = commands.add_parser("write", help="write the Markdown table of a file as XLSX (or CSV)")
    write.add_argument("table", help="Markdown file holding the table")
    write.add_argument("out", help="XLSX file to write")
    write.add_argument("--csv", action="store_true", help="write CSV next to OUT (suffix .csv) instead of XLSX")
    write.set_defaults(run=run_write)
    read = commands.add_parser("read", help="read every sheet of an XLSX into one CSV file each")
    read.add_argument("workbook", help="XLSX file to read")
    read.add_argument("out", help="names the CSV files: <OUT stem>.<n>-<sheet name>.csv")
    read.set_defaults(run=run_read)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        args.run(args)
    except InputError as error:
        print(f"{PROG}: {error}", file=sys.stderr)
        return 2
    except ToolMissing as error:
        print(f"{PROG}: {error}", file=sys.stderr)
        return 1
    except OSError as error:
        print(f"{PROG}: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

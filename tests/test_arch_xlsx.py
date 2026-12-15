"""skills/nexus-arch/scripts/xlsx.py writes a Markdown table to XLSX (or CSV) and reads every sheet of an XLSX to CSV.

SPEC-20261214-arch-pack AC-3 (REQ-12). Tests that need openpyxl run the script as
`uv run --offline --no-project --with openpyxl python -I xlsx.py ...` and are skipped, with the reason, when uv or an
offline openpyxl is not available. The input checks and the CSV fallback run the script with `sys.executable -I`
only: the fallback test puts a stand-in `openpyxl` that raises ImportError first on the import path and leaves uv
off PATH.

Run: python3 -m unittest tests/test_arch_xlsx.py
"""

import csv
import hashlib
import importlib.util
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stderr
from functools import lru_cache
from pathlib import Path
from unittest import mock
from xml.sax.saxutils import quoteattr

SCRIPT = Path(__file__).resolve().parent.parent / "skills" / "nexus-arch" / "scripts" / "xlsx.py"
UV_PREFIX = ("uv", "run", "--offline", "--no-project", "--with", "openpyxl", "python", "-I")
BOM = b"\xef\xbb\xbf"
ERROR_LINE = r"(?m)^xlsx\.py: "

TABLE = """# Register

Some text before the table.

| ID | Requirement | Priority |
| --- | --- | :---: |
| SFR-001 | 사용자 로그인 | 필수 |
| SFR-002 | ログイン画面を表示する | 必須 |
|  SFR-003  | a \\| b, "quoted" | Must |
| SFR-004 | short row |
"""

TABLE_ROWS = [
    ["ID", "Requirement", "Priority"],
    ["SFR-001", "사용자 로그인", "필수"],
    ["SFR-002", "ログイン画面を表示する", "必須"],
    ["SFR-003", 'a | b, "quoted"', "Must"],
    ["SFR-004", "short row", ""],
]

# TABLE_ROWS as `read` gives them back: a row ends at its last value.
TRAILING_EMPTIES_DROPPED = [row[:-1] if row[-1] == "" else row for row in TABLE_ROWS]

# Run under uv with openpyxl: build a workbook from a JSON spec on stdin.
BUILD = """
import json, sys
from datetime import datetime
from openpyxl import Workbook
from openpyxl.styles import Font
spec = json.load(sys.stdin)
wb = Workbook()
for index, sheet in enumerate(spec["sheets"]):
    ws = wb.active if index == 0 else wb.create_sheet()
    ws.title = sheet["name"]
    for row, cells in enumerate(sheet["rows"], start=1):
        for col, value in enumerate(cells, start=1):
            if isinstance(value, dict) and "date" in value:
                value = datetime.fromisoformat(value["date"])
            ws.cell(row=row, column=col).value = value
    for row, col in sheet.get("styled", []):
        ws.cell(row=row, column=col).font = Font(bold=True)
wb.save(sys.argv[1])
"""

# Run under uv with openpyxl: print what a workbook holds as JSON.
INSPECT = """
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
"""

# Run under uv with openpyxl: load the script, set module constants from JSON, then run main with the arguments.
PATCHED_MAIN = """
import importlib.util, json, sys
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("patched_xlsx", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
for name, value in json.loads(sys.argv[2]).items():
    setattr(module, name, value)
sys.exit(module.main(sys.argv[3:]))
"""

SHADOW_IMPORT = "raise ImportError('openpyxl is not available in this test')\n"


def rename_sheet(path, old, new):
    """Rewrite a sheet name in xl/workbook.xml, so a test can hold names openpyxl itself refuses."""
    with zipfile.ZipFile(path) as archive:
        parts = [(info, archive.read(info.filename)) for info in archive.infolist()]
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        for info, data in parts:
            if info.filename == "xl/workbook.xml":
                before = f'name="{old}"'.encode()
                assert before in data, before
                data = data.replace(before, ("name=" + quoteattr(new)).encode())
            archive.writestr(info, data)


@lru_cache(maxsize=1)
def load_module():
    spec = importlib.util.spec_from_file_location("arch_xlsx", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    with mock.patch.object(sys, "dont_write_bytecode", True):  # leave no __pycache__ in the skill folder
        spec.loader.exec_module(module)
    return module


@lru_cache(maxsize=1)
def openpyxl_gap():
    """Why the uv + openpyxl tests cannot run here, or None when they can."""
    if shutil.which("uv") is None:
        return "uv is not on PATH"
    probe = subprocess.run([*UV_PREFIX, "-c", "import openpyxl"], capture_output=True, text=True)
    if probe.returncode != 0:
        lines = probe.stderr.strip().splitlines()
        return "uv cannot load openpyxl offline: " + (lines[-1] if lines else "no message")
    return None


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def path(self, name):
        return self.tmp / name

    def write_text(self, name, text):
        target = self.path(name)
        target.write_text(text, encoding="utf-8")
        return target

    def plain(self, *args, env=None):
        """Run the script with the interpreter only (no uv, no openpyxl needed)."""
        return subprocess.run([sys.executable, "-I", str(SCRIPT), *map(str, args)], capture_output=True, text=True,
                              cwd=self.tmp, env=env)

    def assert_refused(self, result, names=()):
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertRegex(result.stderr, ERROR_LINE)
        self.assertEqual(result.stdout, "")
        for name in names:
            self.assertFalse(self.path(name).exists(), name + " must not be created")


class XlsxBase(Base):
    """Tests that run the script with openpyxl through uv."""

    def setUp(self):
        super().setUp()
        gap = openpyxl_gap()
        if gap:
            self.skipTest(gap)

    def xlsx(self, *args):
        return subprocess.run([*UV_PREFIX, str(SCRIPT), *map(str, args)], capture_output=True, text=True,
                              cwd=self.tmp)

    def uv_code(self, code, *args, stdin=None):
        result = subprocess.run([*UV_PREFIX, "-c", code, *map(str, args)], input=stdin, capture_output=True,
                                text=True, cwd=self.tmp)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def build(self, name, sheets):
        target = self.path(name)
        self.uv_code(BUILD, target, stdin=json.dumps({"sheets": sheets}))
        return target

    def inspect(self, target):
        return json.loads(self.uv_code(INSPECT, target))

    def read_csv(self, target, encoding="utf-8"):
        with open(target, encoding=encoding, newline="") as handle:
            return list(csv.reader(handle))

    def sheet_csv(self, stem, index=1, name="Sheet"):
        """Where `read` puts sheet number `index`: <out stem>.<index>-<name>.csv next to the requested file."""
        return self.path(f"{stem}.{index}-{name}.csv")

    def patched(self, patches, *args):
        """Run main() under uv with openpyxl and some module constants (the limits) replaced."""
        return subprocess.run([*UV_PREFIX, "-c", PATCHED_MAIN, str(SCRIPT), json.dumps(patches), *map(str, args)],
                              capture_output=True, text=True, cwd=self.tmp)

    def csv_files(self):
        return sorted(item.name for item in self.tmp.iterdir() if item.suffix == ".csv")


class WriteXlsxTest(XlsxBase):
    def test_table_round_trips_through_xlsx_to_the_same_rows(self):
        """SPEC-20261214-arch-pack AC-3: xlsx.py writes an XLSX that reads back to the same rows."""
        table = self.write_text("table.md", TABLE)
        out = self.path("trace.xlsx")
        written = self.xlsx("write", table, out)
        self.assertEqual(written.returncode, 0, written.stderr)
        self.assertTrue(zipfile.is_zipfile(out))
        back = self.xlsx("read", out, self.path("back.csv"))
        self.assertEqual(back.returncode, 0, back.stderr)
        # `read` ends a row at its last value (review 2 R2), so the padded empty cell of the short row is not read back.
        self.assertEqual(self.read_csv(self.sheet_csv("back")), TRAILING_EMPTIES_DROPPED)

    def test_one_sheet_with_bold_frozen_header_and_plain_body(self):
        out = self.path("trace.xlsx")
        self.assertEqual(self.xlsx("write", self.write_text("table.md", TABLE), out).returncode, 0)
        info = self.inspect(out)
        self.assertEqual(len(info["sheets"]), 1)
        self.assertEqual(info["freeze"], "A2")
        self.assertEqual(info["header_bold"], [True, True, True])
        self.assertNotIn(True, info["body_bold"])

    def test_cells_are_stored_as_text_and_a_formula_looking_cell_is_not_a_formula(self):
        table = self.write_text(
            "t.md", "| ID | Text |\n| --- | --- |\n| R-1 | =1+1 |\n| R-2 | 12 |\n| R-3 | @SUM(A1) |\n")
        out = self.path("t.xlsx")
        self.assertEqual(self.xlsx("write", table, out).returncode, 0)
        cells = self.inspect(out)["cells"]
        self.assertEqual(cells[1], [["R-1", "s"], ["=1+1", "s"]])
        self.assertEqual(cells[2], [["R-2", "s"], ["12", "s"]])
        self.assertEqual(cells[3][1], ["@SUM(A1)", "s"])

    def test_header_only_table_writes_just_the_header(self):
        table = self.write_text("t.md", "| A | B |\n| --- | --- |\n")
        out = self.path("t.xlsx")
        self.assertEqual(self.xlsx("write", table, out).returncode, 0)
        self.assertEqual(self.inspect(out)["cells"], [[["A", "s"], ["B", "s"]]])

    def test_row_longer_than_the_header_is_refused_with_its_line_and_leaves_no_file(self):
        """Review 1 N2: a row wider than the header departs from the table form, so it is bad input (exit 2)."""
        table = self.write_text("t.md", "| A | B |\n| --- | --- |\n| 1 | 2 |\n| 1 | 2 | 3 |\n")
        result = self.xlsx("write", table, self.path("t.xlsx"))
        self.assert_refused(result, names=["t.xlsx", "t.csv"])
        self.assertIn("t.md:4", result.stderr)
        self.assertIn("3 cells", result.stderr)

    def test_a_control_character_in_a_cell_is_refused_and_leaves_no_file(self):
        table = self.write_text("t.md", "| A |\n| --- |\n| bad\x01cell |\n")
        result = self.xlsx("write", table, self.path("t.xlsx"))
        self.assert_refused(result, names=["t.xlsx"])

    def test_writing_again_replaces_an_earlier_output(self):
        out = self.path("t.xlsx")
        self.assertEqual(self.xlsx("write", self.write_text("a.md", "| A |\n| --- |\n| 1 |\n"), out).returncode, 0)
        self.assertEqual(self.xlsx("write", self.write_text("b.md", "| A |\n| --- |\n| 2 |\n"), out).returncode, 0)
        self.assertEqual(self.inspect(out)["cells"][1], [["2", "s"]])

    def test_csv_flag_writes_csv_with_a_bom_and_no_xlsx(self):
        table = self.write_text("table.md", TABLE)
        result = self.xlsx("write", table, self.path("trace.xlsx"), "--csv")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("--csv", result.stderr)
        self.assertFalse(self.path("trace.xlsx").exists())
        raw = self.path("trace.csv").read_bytes()
        self.assertTrue(raw.startswith(BOM), "Excel needs the BOM to open Korean and Japanese text")
        self.assertEqual(raw.count(BOM), 1)
        self.assertEqual(self.read_csv(self.path("trace.csv"), "utf-8-sig"), TABLE_ROWS)

    def test_csv_output_prefixes_a_quote_to_cells_that_start_like_a_formula(self):
        """Untrusted RFP text must not become a formula when someone opens the CSV (OWASP CSV injection)."""
        cells = ["=HEAD", "=1+1", "+cmd", "-2", "@SUM(A1)", "SFR-001", "a - b = c + d @ e"]
        table = self.write_text("t.md", "| " + " |\n| ".join([cells[0], "---", *cells[1:]]) + " |\n")
        result = self.xlsx("write", table, self.path("t.xlsx"), "--csv")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.read_csv(self.path("t.csv"), "utf-8-sig"), [
            ["'=HEAD"], ["'=1+1"], ["'+cmd"], ["'-2"], ["'@SUM(A1)"], ["SFR-001"], ["a - b = c + d @ e"]])

    def test_xlsx_output_keeps_a_formula_looking_cell_as_typed(self):
        table = self.write_text("t.md", "| A |\n| --- |\n| =1+1 |\n")
        self.assertEqual(self.xlsx("write", table, self.path("t.xlsx")).returncode, 0)
        self.assertEqual(self.inspect(self.path("t.xlsx"))["cells"][1], [["=1+1", "s"]])


class ReadXlsxTest(XlsxBase):
    def read_one(self, rows, name="S", out="out"):
        """Build a one-sheet workbook, read it, and return the rows of its CSV."""
        source = self.build("in.xlsx", [{"name": name, "rows": rows}])
        result = self.xlsx("read", source, self.path(out + ".csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        return self.read_csv(self.sheet_csv(out, 1, name))

    def test_reads_every_sheet_into_its_own_csv_and_lists_each(self):
        """Review 1 B1: intake reads every sheet. SPEC-20261214-arch-pack AC-3 (REQ-12)."""
        source = self.build("in.xlsx", [
            {"name": "First", "rows": [["ID", "Text", "Qty"], ["R-1", "한글", 3], ["R-2", None, 2.5]]},
            {"name": "Second", "rows": [["other"]]},
            {"name": "한글 시트", "rows": []},
        ])
        result = self.xlsx("read", source, self.path("out.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        names = ("out.1-First.csv", "out.2-Second.csv", "out.3-한글_시트.csv")
        first, second, third = (self.path(name) for name in names)
        self.assertEqual(result.stdout.splitlines(), [
            f"sheet 1 First: {first} (3 rows)", f"sheet 2 Second: {second} (1 rows)",
            f"sheet 3 한글 시트: {third} (0 rows)"])
        self.assertEqual(self.read_csv(first), [["ID", "Text", "Qty"], ["R-1", "한글", "3"], ["R-2", "", "2.5"]])
        self.assertEqual(self.read_csv(second), [["other"]])
        self.assertEqual(self.read_csv(third), [])
        self.assertEqual(self.csv_files(), sorted(item.name for item in (first, second, third)))

    def test_a_sheet_name_is_never_a_path_and_never_a_forged_output_line(self):
        """Review 1 B1: sheet names come from the file, so they are cleaned for the file name and escaped on screen."""
        names = ["../../evil", "a/b\\c", "x\nsheet 9 forged: /etc/passwd (1 rows)", "..", "t‮exe", "y" * 300]
        source = self.build("in.xlsx", [{"name": f"S{n}", "rows": [[str(n)]]} for n in range(len(names))])
        for number, name in enumerate(names):
            rename_sheet(source, f"S{number}", name)
        result = self.xlsx("read", source, self.path("out.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        lines = result.stdout.splitlines()
        self.assertEqual(len(lines), len(names), result.stdout)
        for number, line in enumerate(lines, start=1):
            self.assertRegex(line, rf"^sheet {number} .+: .*out\.{number}-[^/\\]+\.csv \(1 rows\)$")
            self.assertTrue(line.isprintable(), repr(line))
        self.assertIn("\\u000a", lines[2])
        files = self.csv_files()
        self.assertEqual(len(files), len(names), files)
        for name in files:
            self.assertRegex(name, r"^out\.\d+-[\w-]{1,40}\.csv$")
        self.assertEqual(sorted(item.name for item in self.tmp.iterdir() if item.suffix != ".csv"), ["in.xlsx"])
        self.assertFalse((self.tmp.parent / "evil.csv").exists())

    def test_csv_output_is_utf8_without_a_bom(self):
        source = self.build("in.xlsx", [{"name": "S", "rows": [["ID"], ["한글"]]}])
        self.assertEqual(self.xlsx("read", source, self.path("out.csv")).returncode, 0)
        raw = self.sheet_csv("out", 1, "S").read_bytes()
        self.assertFalse(raw.startswith(BOM))
        self.assertIn("한글".encode(), raw)

    def test_a_formula_is_never_evaluated_and_a_text_formula_stays_text(self):
        # openpyxl stores both as formulas with no cached value: reading values gives empty cells, not 2.
        rows = [["a", "b"], ["=1+1", "=HYPERLINK(\"x\")"], ["end", "end"]]
        self.assertEqual(self.read_one(rows), [["a", "b"], ["", ""], ["end", "end"]])
        # A text cell that merely starts with = is text and comes back as typed.
        table = self.write_text("t.md", "| a |\n| --- |\n| =1+1 |\n")
        self.assertEqual(self.xlsx("write", table, self.path("t.xlsx")).returncode, 0)
        self.assertEqual(self.xlsx("read", self.path("t.xlsx"), self.path("t.csv")).returncode, 0)
        self.assertEqual(self.read_csv(self.sheet_csv("t")), [["a"], ["=1+1"]])

    def test_read_stays_faithful_to_a_text_cell_that_starts_with_a_formula_character(self):
        self.assertEqual(self.read_one([["a"], ["-2"], ["+cmd"]]), [["a"], ["-2"], ["+cmd"]])
        table = self.write_text("t.md", "| a |\n| --- |\n| =1+1 |\n")
        self.assertEqual(self.xlsx("write", table, self.path("t.xlsx")).returncode, 0)
        self.assertEqual(self.xlsx("read", self.path("t.xlsx"), self.path("t.csv")).returncode, 0)
        self.assertEqual(self.read_csv(self.sheet_csv("t")), [["a"], ["=1+1"]])

    def test_a_date_cell_reads_as_iso_text(self):
        rows = [["when"], [{"date": "2026-12-14T09:30:00"}]]
        self.assertEqual(self.read_one(rows), [["when"], ["2026-12-14T09:30:00"]])

    def test_blank_rows_inside_are_kept_and_formatted_empty_rows_at_the_end_are_dropped(self):
        source = self.build("in.xlsx", [{"name": "S", "rows": [["a", "x"], [], ["b", "y"]], "styled": [[10, 1]]}])
        self.assertEqual(self.xlsx("read", source, self.path("out.csv")).returncode, 0)
        self.assertEqual(self.read_csv(self.sheet_csv("out", 1, "S")), [["a", "x"], ["", ""], ["b", "y"]])

    def test_input_is_not_modified_and_a_repeat_run_gives_the_same_csv(self):
        source = self.build("in.xlsx", [{"name": "S", "rows": [["a", "b"], ["1", "2"]]}])
        before = digest(source)
        self.assertEqual(self.xlsx("read", source, self.path("one.csv")).returncode, 0)
        self.assertEqual(self.xlsx("read", source, self.path("two.csv")).returncode, 0)
        self.assertEqual(digest(source), before)
        self.assertEqual(digest(self.sheet_csv("one", 1, "S")), digest(self.sheet_csv("two", 1, "S")))

    def test_a_zip_that_is_not_a_workbook_is_refused(self):
        broken = self.path("broken.xlsx")
        with zipfile.ZipFile(broken, "w") as archive:
            archive.writestr("hello.txt", "not a workbook")
        result = self.xlsx("read", broken, self.path("out.csv"))
        self.assert_refused(result, names=["out.csv"])

    def test_a_cell_text_never_runs_anything(self):
        marker = self.path("ran")
        payload = "$(touch {0}); `touch {0}`; ; touch {0}".format(marker)
        self.assertEqual(self.read_one([["a"], [payload]]), [["a"], [payload]])
        self.assertFalse(marker.exists())

    def test_a_symlink_where_a_later_sheet_would_go_is_refused_and_nothing_is_written(self):
        source = self.build("in.xlsx", [{"name": "First", "rows": [["a"]]}, {"name": "Second", "rows": [["b"]]}])
        victim = self.write_text("victim.txt", "keep me")
        try:
            self.path("out.2-Second.csv").symlink_to(victim)
        except OSError as error:
            self.skipTest("cannot make a symlink here: " + str(error))
        result = self.xlsx("read", source, self.path("out.csv"))
        self.assert_refused(result, names=["out.1-First.csv"])
        self.assertEqual(victim.read_text(), "keep me")


class ReadLimitsTest(XlsxBase):
    """Review 1 B4: what `read` writes is bounded; a workbook over a bound is refused (exit 2), never cut short.
    Limits are tested at the limit (passes) and one over (refused) by lowering the module constant."""

    def sheet(self, name, rows):
        return {"name": name, "rows": rows}

    def refused_nothing_written(self, result, *words):
        self.assert_refused(result)
        for word in words:
            self.assertIn(word, result.stderr)
        self.assertEqual(self.csv_files(), [], "a refused read leaves no CSV")
        self.assertEqual([item.name for item in self.tmp.iterdir() if item.name.startswith(".")], [], "no temp file")

    def test_the_documented_limits_are_the_constants(self):
        module = load_module()
        doc = module.__doc__
        for text in (f"{module.MAX_COLUMNS} columns", f"{module.MAX_CELLS:,} cells", f"{module.MAX_SHEETS} sheets",
                     f"{module.MAX_CSV_BYTES // 2**20} MiB"):
            self.assertIn(text, doc)
        self.assertGreaterEqual(module.MAX_COLUMNS, 50, "a real register is wider than a few columns")

    def test_columns_at_the_limit_pass_and_one_over_is_refused(self):
        passing = self.build("ok.xlsx", [self.sheet("S", [["a", "b", "c"], ["1", "2", "3"]])])
        result = self.patched({"MAX_COLUMNS": 3}, "read", passing, self.path("ok.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.read_csv(self.sheet_csv("ok", 1, "S")), [["a", "b", "c"], ["1", "2", "3"]])
        over = self.build("over.xlsx", [self.sheet("S", [["a", "b", "c", "d"], ["1", "2", "3", "4"]])])
        result = self.patched({"MAX_COLUMNS": 3}, "read", over, self.path("over.csv"))
        self.assert_refused(result)
        self.assertIn("4 columns", result.stderr)
        self.assertIn("more than the 3", result.stderr)
        self.assertFalse(self.sheet_csv("over", 1, "S").exists())

    def test_the_default_column_limit_is_hit_by_a_workbook_one_column_over(self):
        module = load_module()
        width = module.MAX_COLUMNS
        ok = self.build("ok.xlsx", [self.sheet("S", [["x"] * width])])
        self.assertEqual(self.xlsx("read", ok, self.path("ok.csv")).returncode, 0)
        over = self.build("over.xlsx", [self.sheet("S", [["x"] * (width + 1)])])
        self.assert_refused(self.xlsx("read", over, self.path("over.csv")))
        self.assertFalse(self.sheet_csv("over", 1, "S").exists())

    def test_a_small_sparse_wide_sheet_is_refused_not_expanded_into_a_huge_csv(self):
        """The reviewer's case: one far cell (XFD, column 16384) used to turn a few KB into rows of 16384 commas."""
        source = self.path("sparse.xlsx")
        self.uv_code("from openpyxl import Workbook\nimport sys\nwb = Workbook()\nws = wb.active\nws.title = 'S'\n"
                     "ws['A1'] = 'x'\nws['XFD40'] = 'y'\nwb.save(sys.argv[1])\n", source)
        self.assertLess(source.stat().st_size, 20000)
        result = self.xlsx("read", source, self.path("out.csv"))
        self.refused_nothing_written(result, "columns")

    def test_cells_at_the_limit_pass_and_one_over_is_refused(self):
        passing = self.build("ok.xlsx", [self.sheet("S", [["a", "b", "c"], ["d", "e", "f"]])])
        result = self.patched({"MAX_CELLS": 6}, "read", passing, self.path("ok.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        over = self.build("over.xlsx", [self.sheet("S", [["a", "b", "c"], ["d", "e", "f"], ["g"]])])
        result = self.patched({"MAX_CELLS": 6}, "read", over, self.path("over.csv"))
        self.assert_refused(result)
        self.assertIn("cells", result.stderr)
        self.assertFalse(self.sheet_csv("over", 1, "S").exists())

    def test_the_cell_limit_counts_every_sheet_together(self):
        sheets = [self.sheet("A", [["a", "b", "c"]]), self.sheet("B", [["d", "e", "f"]])]
        source = self.build("in.xlsx", sheets)
        result = self.patched({"MAX_CELLS": 6}, "read", source, self.path("ok.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.patched({"MAX_CELLS": 5}, "read", source, self.path("over.csv"))
        self.assert_refused(result)
        self.assertFalse(self.sheet_csv("over", 1, "A").exists(), "the first sheet is not kept when the second fails")
        self.assertFalse(self.sheet_csv("over", 2, "B").exists())

    def test_blank_rows_between_cells_count_as_written_cells(self):
        source = self.build("in.xlsx", [self.sheet("S", [["a", "b"], [], [], ["c", "d"]])])
        self.assertEqual(self.patched({"MAX_CELLS": 8}, "read", source, self.path("ok.csv")).returncode, 0)
        result = self.patched({"MAX_CELLS": 7}, "read", source, self.path("over.csv"))
        self.assert_refused(result)

    def test_csv_bytes_at_the_limit_pass_and_one_over_is_refused(self):
        # One row is its text plus the two characters of the row end: 8 + 2 = 10 bytes.
        ok = self.build("ok.xlsx", [self.sheet("S", [["abcdefgh"]])])
        result = self.patched({"MAX_CSV_BYTES": 10}, "read", ok, self.path("ok.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.sheet_csv("ok", 1, "S").stat().st_size, 10)
        over = self.build("over.xlsx", [self.sheet("S", [["abcdefghi"]])])
        result = self.patched({"MAX_CSV_BYTES": 10}, "read", over, self.path("over.csv"))
        self.assert_refused(result)
        self.assertIn("bytes", result.stderr)
        self.assertFalse(self.sheet_csv("over", 1, "S").exists())

    def test_the_byte_limit_counts_utf8_bytes_not_characters(self):
        source = self.build("in.xlsx", [self.sheet("S", [["한글"]])])  # 6 bytes + 2
        self.assertEqual(self.patched({"MAX_CSV_BYTES": 8}, "read", source, self.path("ok.csv")).returncode, 0)
        self.assert_refused(self.patched({"MAX_CSV_BYTES": 7}, "read", source, self.path("over.csv")))

    def test_sheets_at_the_limit_pass_and_one_over_is_refused(self):
        two = self.build("two.xlsx", [self.sheet("A", [["a"]]), self.sheet("B", [["b"]])])
        result = self.patched({"MAX_SHEETS": 2}, "read", two, self.path("ok.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        three = self.build("three.xlsx", [self.sheet("A", [["a"]]), self.sheet("B", [["b"]]), self.sheet("C", [["c"]])])
        result = self.patched({"MAX_SHEETS": 2}, "read", three, self.path("over.csv"))
        self.assert_refused(result)
        self.assertIn("3 sheets", result.stderr)
        self.assertFalse(self.sheet_csv("over", 1, "A").exists())

    def test_a_refused_read_keeps_the_files_of_an_earlier_read(self):
        source = self.build("in.xlsx", [self.sheet("S", [["a", "b", "c", "d"]])])
        earlier = self.write_text("out.1-S.csv", "earlier\n")
        result = self.patched({"MAX_COLUMNS": 3}, "read", source, self.path("out.csv"))
        self.assert_refused(result)
        self.assertEqual(earlier.read_text(), "earlier\n")


class TrailingEmptyCellsTest(XlsxBase):
    """Review 2 R2: the column limit counts the cells a row holds up to its last value. An empty cell with only a
    format, far to the right, is not a column; a value there still is."""

    def test_a_formatting_only_cell_far_to_the_right_does_not_count(self):
        source = self.build("fmt.xlsx", [{"name": "S", "rows": [["a", "b"], ["1", "2"]], "styled": [[2, 250]]}])
        result = self.xlsx("read", source, self.path("out.csv"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.read_csv(self.sheet_csv("out", 1, "S")), [["a", "b"], ["1", "2"]])

    def test_a_real_value_far_to_the_right_is_still_refused(self):
        far = ["x"] + [None] * 248 + ["y"]  # a value in column 250
        source = self.build("far.xlsx", [{"name": "S", "rows": [["a", "b"], far]}])
        result = self.xlsx("read", source, self.path("out.csv"))
        self.assert_refused(result, names=["out.1-S.csv"])
        self.assertIn("250 columns", result.stderr)

    def test_the_reviewers_sparse_sheet_with_a_far_value_is_still_refused(self):
        source = self.path("sparse.xlsx")
        self.uv_code("from openpyxl import Workbook\nimport sys\nwb = Workbook()\nws = wb.active\nws.title = 'S'\n"
                     "ws['A1'] = 'x'\nws['XFD40'] = 'y'\nwb.save(sys.argv[1])\n", source)
        self.assert_refused(self.xlsx("read", source, self.path("out.csv")), names=["out.1-S.csv"])

    def test_an_empty_cell_in_the_middle_of_a_row_stays(self):
        source = self.build("mid.xlsx", [{"name": "S", "rows": [["a", None, "c"], ["1", "2", None]]}])
        self.assertEqual(self.xlsx("read", source, self.path("out.csv")).returncode, 0)
        self.assertEqual(self.read_csv(self.sheet_csv("out", 1, "S")), [["a", "", "c"], ["1", "2"]])


class FakeSheet:
    """Stands in for an openpyxl sheet: iter_rows(values_only=True) gives the tuples it was made with."""

    def __init__(self, rows):
        self.rows = rows

    def iter_rows(self, values_only=True):
        return iter(self.rows)


class SheetRowsTest(Base):
    """sheet_rows without openpyxl: trailing empty cells are dropped from each row."""

    def rows_of(self, *raw):
        return list(load_module().sheet_rows(FakeSheet(list(raw))))

    def test_trailing_empty_cells_are_dropped_and_inner_ones_kept(self):
        self.assertEqual(self.rows_of(("a", "b", None, ""), ("a", None, "c", None, None)),
                         [["a", "b"], ["a", "", "c"]])

    def test_a_blank_row_between_rows_is_as_wide_as_the_row_after_it(self):
        self.assertEqual(self.rows_of(("a", "x", None), (None, None, None), ("b", "y", None)),
                         [["a", "x"], ["", ""], ["b", "y"]])

    def test_blank_rows_at_the_end_are_left_out_and_a_far_value_is_kept(self):
        wide = ("x",) + (None,) * 248 + ("y",)
        rows = self.rows_of(wide, (None,) * 300, (None,) * 300)
        self.assertEqual((len(rows), len(rows[0])), (1, 250))


class WriteRowsLimitsTest(Base):
    """The same limits without openpyxl: write_rows takes any rows, so the edges run in plain Python."""

    def run_rows(self, rows, **limits):
        module = load_module()
        budget = module.Budget(**limits)
        target = self.path("o.csv")
        count = module.write_rows(iter(rows), target, "sheet 1 'S'", budget)
        return module, count, target

    def test_columns_edge(self):
        _, count, target = self.run_rows([["a", "b", "c"]], max_columns=3, max_cells=100, max_bytes=1000)
        self.assertEqual(count, 1)
        self.assertEqual(target.read_bytes(), b"a,b,c\r\n")
        module = load_module()
        with self.assertRaises(module.InputError) as caught:
            self.run_rows([["a", "b", "c", "d"]], max_columns=3, max_cells=100, max_bytes=1000)
        self.assertRegex(str(caught.exception), r"sheet 1 'S'.*4 columns.*more than the 3")

    def test_cells_edge(self):
        self.run_rows([["a", "b"], ["c", "d"]], max_columns=2, max_cells=4, max_bytes=1000)
        with self.assertRaisesRegex(load_module().InputError, "cells"):
            self.run_rows([["a", "b"], ["c", "d"], ["e"]], max_columns=2, max_cells=4, max_bytes=1000)

    def test_bytes_edge(self):
        self.run_rows([["abcdefgh"]], max_columns=2, max_cells=100, max_bytes=10)
        with self.assertRaisesRegex(load_module().InputError, "bytes"):
            self.run_rows([["abcdefghi"]], max_columns=2, max_cells=100, max_bytes=10)

    def test_an_empty_sheet_is_an_empty_file_and_zero_rows(self):
        _, count, target = self.run_rows([], max_columns=2, max_cells=0, max_bytes=0)
        self.assertEqual((count, target.read_bytes()), (0, b""))

    def test_the_budget_is_shared_between_calls(self):
        module = load_module()
        budget = module.Budget(max_columns=3, max_cells=5, max_bytes=1000)
        module.write_rows(iter([["a", "b", "c"]]), self.path("1.csv"), "sheet 1 'A'", budget)
        with self.assertRaisesRegex(module.InputError, "cells"):
            module.write_rows(iter([["d", "e", "f"]]), self.path("2.csv"), "sheet 2 'B'", budget)

    def test_safe_sheet_name(self):
        module = load_module()
        cases = {"First": "First", "한글 시트": "한글_시트", "../../evil": "evil", "a/b\\c": "a_b_c", "..": "sheet",
                 "": "sheet", "a  b\t\nc": "a_b_c", "t‮exe": "t_exe", "y" * 300: "y" * 40, "-x-": "x",
                 "Sheet-1_a": "Sheet-1_a"}
        for name, safe in cases.items():
            with self.subTest(name=name):
                self.assertEqual(module.safe_sheet_name(name), safe)

    def test_shown_name_escapes_what_cannot_be_printed(self):
        module = load_module()
        self.assertEqual(module.shown_name("a\nb"), "a\\u000ab")
        self.assertEqual(module.shown_name("한글 시트 1"), "한글 시트 1")
        self.assertEqual(module.shown_name("t‮exe"), "t\\u202eexe")
        self.assertTrue(module.shown_name("x\x1b[31m\x7f").isprintable())
        long = module.shown_name("y" * 300)
        self.assertTrue(long.endswith("...") and len(long) < 100, long)


class InputChecksTest(Base):
    """These run without openpyxl: the checks come before the import."""

    def test_write_refuses_bad_paths_and_tables(self):
        table = self.write_text("table.md", TABLE)
        self.write_text("empty.md", "no table here, | just a pipe\n")
        self.write_text("nosep.md", "| A | B |\n| 1 | 2 |\n")
        (self.tmp / "adir").mkdir()
        cases = {
            "missing input": (["write", "nothere.md", "o.xlsx"], ["o.xlsx"]),
            "input is a directory": (["write", "adir", "o.xlsx"], ["o.xlsx"]),
            "no table": (["write", "empty.md", "o.xlsx"], ["o.xlsx"]),
            "header without separator": (["write", "nosep.md", "o.xlsx"], ["o.xlsx"]),
            "output is a directory": (["write", table, "adir"], []),
            "output would overwrite the input": (["write", table, table], []),
            "output parent is missing": (["write", table, "nope/o.xlsx"], ["nope"]),
        }
        for label, (args, absent) in cases.items():
            with self.subTest(label):
                before = digest(table)
                self.assert_refused(self.plain(*args), names=absent)
                self.assertEqual(digest(table), before)

    def test_csv_that_would_overwrite_the_input_leaves_it_untouched(self):
        source = self.write_text("t.csv", TABLE)
        before = digest(source)
        result = self.plain("write", source, "t.xlsx", "--csv")
        self.assert_refused(result)
        self.assertEqual(digest(source), before)

    def test_a_symlink_as_output_is_refused_even_to_another_file(self):
        table = self.write_text("table.md", TABLE)
        victim = self.write_text("victim.txt", "keep me")
        link = self.path("link.csv")
        try:
            link.symlink_to(victim)
        except OSError as error:
            self.skipTest("cannot make a symlink here: " + str(error))
        self.assert_refused(self.plain("write", table, "link.xlsx", "--csv"))
        self.assertEqual(victim.read_text(), "keep me")

    def test_read_refuses_bad_paths(self):
        self.write_text("plain.xlsx", "this is text, not a zip")
        (self.tmp / "adir").mkdir()
        source = self.path("real.xlsx")
        with zipfile.ZipFile(source, "w") as archive:
            archive.writestr("x", "y")
        cases = {
            "missing input": (["read", "nothere.xlsx", "o.csv"], ["o.csv"]),
            "input is a directory": (["read", "adir", "o.csv"], ["o.csv"]),
            "input is not a zip": (["read", "plain.xlsx", "o.csv"], ["o.csv"]),
            "output is a directory": (["read", source, "adir"], []),
            "output would overwrite the input": (["read", source, source], []),
            "output parent is missing": (["read", source, "nope/o.csv"], ["nope"]),
        }
        for label, (args, absent) in cases.items():
            with self.subTest(label):
                before = digest(source)
                self.assert_refused(self.plain(*args), names=absent)
                self.assertEqual(digest(source), before)

    def test_output_that_is_a_symlink_to_the_input_is_refused(self):
        source = self.path("real.xlsx")
        with zipfile.ZipFile(source, "w") as archive:
            archive.writestr("x", "y")
        link = self.path("link.csv")
        try:
            link.symlink_to(source)
        except OSError as error:
            self.skipTest("cannot make a symlink here: " + str(error))
        before = digest(source)
        self.assert_refused(self.plain("read", source, link))
        self.assertEqual(digest(source), before)

    def test_usage_errors_exit_2(self):
        for args in ([], ["write"], ["write", "a.md"], ["read", "a.xlsx"], ["convert", "a", "b"],
                     ["write", "a.md", "b.xlsx", "--nope"]):
            with self.subTest(args=args):
                result = self.plain(*args)
                self.assertEqual(result.returncode, 2)
                self.assertIn("usage", result.stderr.lower())
                self.assertEqual(result.stdout, "")

    def test_unpacked_size_guard_at_the_limit_and_one_over(self):
        module = load_module()
        bomb = self.path("bomb.xlsx")
        with zipfile.ZipFile(bomb, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("a", b"\0" * 600)
            archive.writestr("b", b"\0" * 400)
        module.check_unpacked_size(bomb, 1000)  # exactly the limit passes
        with self.assertRaises(module.InputError):
            module.check_unpacked_size(bomb, 999)
        with mock.patch.object(module, "MAX_UNPACKED_BYTES", 999), redirect_stderr(io.StringIO()) as err:
            code = module.main(["read", str(bomb), str(self.path("out.csv"))])
        self.assertEqual(code, 2)
        self.assertRegex(err.getvalue(), ERROR_LINE)
        self.assertFalse(self.path("out.csv").exists())

    def test_csv_safe_prefixes_every_formula_start_including_tab_and_carriage_return(self):
        """A tab or CR cannot survive the trimming of a Markdown cell, so the guard is tested on the function."""
        module = load_module()
        for start in "=+-@\t\r":
            with self.subTest(start=repr(start)):
                self.assertEqual(module.csv_safe(start + "x"), "'" + start + "x")
        for text in ("", "SFR-001", "a=b", " =1", "'=1", "x\t"):
            with self.subTest(text=text):
                self.assertEqual(module.csv_safe(text), text)

    def test_write_csv_applies_csv_safe_to_every_row_including_the_header(self):
        module = load_module()
        module.write_csv([["=h", "ok"], ["\tx", "-1"]], self.path("o.csv"))
        with open(self.path("o.csv"), encoding="utf-8-sig", newline="") as handle:
            self.assertEqual(list(csv.reader(handle)), [["'=h", "ok"], ["'\tx", "'-1"]])


class OneTableTest(Base):
    """Review 1 B2: a file holds one table. A second table, or a table row after the first table has ended, is bad
    input (exit 2, with the file and line), not rows that are silently left out. These run without openpyxl: the
    table is read before the choice of output. SPEC-20261214-arch-pack AC-3 (REQ-12)."""

    FRONT_MATTER = "---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n"
    ONE = "| A | B |\n| --- | --- |\n| 1 | 2 |\n"

    def write_csv(self, text):
        table = self.write_text("t.md", text)
        return self.plain("write", table, "o.xlsx", "--csv")

    def csv_rows(self):
        with open(self.path("o.csv"), encoding="utf-8-sig", newline="") as handle:
            return list(csv.reader(handle))

    def test_a_second_table_is_refused_and_names_the_file_and_its_line(self):
        result = self.write_csv(self.ONE + "\nMore.\n\n| C | D |\n| --- | --- |\n| 3 | 4 |\n")
        self.assert_refused(result, names=["o.csv", "o.xlsx"])
        self.assertIn("t.md:7", result.stderr)

    def test_table_rows_after_a_blank_line_are_refused(self):
        result = self.write_csv(self.ONE + "\n| 3 | 4 |\n")
        self.assert_refused(result, names=["o.csv"])
        self.assertIn("t.md:5", result.stderr)

    def test_a_second_table_without_outer_pipes_is_refused(self):
        result = self.write_csv(self.ONE + "\nC | D\n--- | ---\n3 | 4\n")
        self.assert_refused(result, names=["o.csv"])
        self.assertIn("t.md:5", result.stderr)

    def test_a_fenced_table_after_the_first_table_is_ignored(self):
        result = self.write_csv(self.ONE + "\n```\n| C | D |\n| --- | --- |\n| 3 | 4 |\n```\n")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.csv_rows(), [["A", "B"], ["1", "2"]])

    def test_a_fenced_table_before_the_real_table_is_skipped(self):
        result = self.write_csv("~~~\n| X | Y |\n| - | - |\n| no | no |\n~~~\n\n" + self.ONE)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.csv_rows(), [["A", "B"], ["1", "2"]])

    def test_prose_with_a_pipe_after_the_table_is_ignored(self):
        result = self.write_csv(self.ONE + "\nUse a | b | c here.\nA | B\n")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.csv_rows(), [["A", "B"], ["1", "2"]])

    def test_front_matter_above_the_table_is_not_a_table(self):
        result = self.write_csv(self.FRONT_MATTER + self.ONE)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.csv_rows(), [["A", "B"], ["1", "2"]])

    def test_front_matter_and_a_second_table_are_still_refused(self):
        result = self.write_csv(self.FRONT_MATTER + self.ONE + "\n| C |\n| --- |\n")
        self.assert_refused(result, names=["o.csv"])
        self.assertIn("t.md:", result.stderr)

    def test_a_table_that_ends_at_the_end_of_the_file_without_a_newline_is_read(self):
        result = self.write_csv("| A | B |\n| --- | --- |\n| 1 | 2 |")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.csv_rows(), [["A", "B"], ["1", "2"]])


class WideRowTest(Base):
    """Review 1 N2: rows are as wide as the header; a shorter row is padded, a wider one is bad input."""

    def test_a_wider_row_is_refused_with_its_line(self):
        table = self.write_text("t.md", "intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 1 | 2 | 3 |\n")
        result = self.plain("write", table, "o.xlsx", "--csv")
        self.assert_refused(result, names=["o.csv"])
        self.assertIn("t.md:6", result.stderr)
        self.assertRegex(result.stderr, r"3 cells.*header has 2")

    def test_a_row_as_wide_as_the_header_and_a_shorter_one_are_read(self):
        table = self.write_text("t.md", "| A | B |\n| --- | --- |\n| 1 | 2 |\n| only |\n")
        result = self.plain("write", table, "o.xlsx", "--csv")
        self.assertEqual(result.returncode, 0, result.stderr)
        with open(self.path("o.csv"), encoding="utf-8-sig", newline="") as handle:
            self.assertEqual(list(csv.reader(handle)), [["A", "B"], ["1", "2"], ["only", ""]])

    def test_an_escaped_pipe_does_not_widen_a_row(self):
        table = self.write_text("t.md", "| A | B |\n| --- | --- |\n| a \\| b | 2 |\n")
        result = self.plain("write", table, "o.xlsx", "--csv")
        self.assertEqual(result.returncode, 0, result.stderr)


class CsvFallbackTest(Base):
    """AC-3: the CSV fallback works without uv and without openpyxl."""

    def shadowed(self):
        shadow = self.tmp / "shadow"
        shadow.mkdir()
        (shadow / "openpyxl.py").write_text(SHADOW_IMPORT, encoding="utf-8")
        return shadow

    def run_without_openpyxl(self, *args):
        """sys.executable -I with a stand-in openpyxl first on the path and no uv on PATH."""
        bare = self.tmp / "bare-path"
        bare.mkdir(exist_ok=True)
        code = ("import runpy, sys; sys.path.insert(0, {shadow!r}); sys.argv = [{script!r}] + sys.argv[1:]; "
                "runpy.run_path({script!r}, run_name='__main__')").format(shadow=str(self.shadowed()),
                                                                           script=str(SCRIPT))
        env = {"PATH": str(bare)}
        return subprocess.run([sys.executable, "-I", "-c", code, *map(str, args)], capture_output=True, text=True,
                              cwd=self.tmp, env=env)

    def test_write_falls_back_to_csv_next_to_the_requested_path(self):
        table = self.write_text("table.md", TABLE)
        result = self.run_without_openpyxl("write", table, self.path("trace.xlsx"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("openpyxl", result.stderr)
        self.assertIn("XLSX was not made", result.stderr)
        self.assertIn("trace.csv", result.stderr)
        self.assertFalse(self.path("trace.xlsx").exists())
        raw = self.path("trace.csv").read_bytes()
        self.assertTrue(raw.startswith(BOM))
        with open(self.path("trace.csv"), encoding="utf-8-sig", newline="") as handle:
            self.assertEqual(list(csv.reader(handle)), TABLE_ROWS)

    def test_fallback_csv_that_would_overwrite_the_input_is_refused(self):
        source = self.write_text("trace.csv", TABLE)
        before = digest(source)
        result = self.run_without_openpyxl("write", source, self.path("trace.xlsx"))
        self.assert_refused(result)
        self.assertEqual(digest(source), before)

    def test_read_without_openpyxl_says_how_to_run_it_and_exits_1(self):
        source = self.path("real.xlsx")
        with zipfile.ZipFile(source, "w") as archive:
            archive.writestr("x", "y")
        result = self.run_without_openpyxl("read", source, self.path("out.csv"))
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertRegex(result.stderr, ERROR_LINE)
        self.assertIn("uv run", result.stderr)
        self.assertFalse(self.path("out.csv").exists())


if __name__ == "__main__":
    unittest.main()

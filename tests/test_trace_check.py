"""Tests for the arch pack's trace check: skills/nexus-arch/scripts/trace-check.mjs (Node).

SPEC-20261214-arch-pack, AC-2 (REQ-9, REQ-10).

The script reads requirements.md, design.md and trace.md from the folder it is given. Each test copies the script
into a temporary folder, copies the sample files from tests/fixtures/arch/trace into a folder of its own, edits
them there and runs the script on that folder, so no test depends on another and nothing is written in the repository.
Run: python3 -m unittest tests/test_trace_check.py
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "skills" / "nexus-arch" / "scripts" / "trace-check.mjs"
XLSX_SCRIPT = REPO / "skills" / "nexus-arch" / "scripts" / "xlsx.py"
FIXTURE = REPO / "tests" / "fixtures" / "arch" / "trace"
NODE = shutil.which("node")
ALLOWED_IMPORTS = {"node:fs", "node:path", "node:url", "node:process"}
FILES = ("requirements.md", "design.md", "trace.md")
REGISTER_COLUMNS = ["id", "generated", "source file", "page or section", "category", "priority", "statement",
                    "design requirement", "reason"]
MATRIX_COLUMNS = ["requirement id", "source", "statement summary", "priority", "design elements",
                  "verification method", "acceptance", "status"]
METHODS = ["Analysis", "Demonstration", "Inspection", "Test"]


def header_of(path: Path) -> list[str]:
    """The cells of the first table header in a Markdown file."""
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("|"):
            return [cell.strip() for cell in line.strip().strip("|").split("|")]
    return []


@unittest.skipIf(NODE is None, "node is not installed")
class TraceCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / "scripts").mkdir()
        self.script = self.root / "scripts" / "trace-check.mjs"
        shutil.copy(SCRIPT, self.script)
        self.docs = self.root / "docs"
        self.docs.mkdir()
        for name in FILES:
            shutil.copy(FIXTURE / name, self.docs / name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def read(self, name: str) -> str:
        return (self.docs / name).read_text(encoding="utf-8")

    def write(self, name: str, text: str) -> None:
        (self.docs / name).write_text(text, encoding="utf-8")

    def edit(self, name: str, old: str, new: str) -> None:
        """Replace one text in a sample file; fails when the text is not there exactly once."""
        text = self.read(name)
        self.assertEqual(text.count(old), 1, f"{old!r} must occur once in {name}")
        self.write(name, text.replace(old, new))

    def drop_line(self, name: str, containing: str) -> None:
        lines = self.read(name).splitlines(keepends=True)
        kept = [line for line in lines if containing not in line]
        self.assertEqual(len(lines) - len(kept), 1, f"{containing!r} must be on one line of {name}")
        self.write(name, "".join(kept))

    def run_check(self, *args: str, folder: Path | None = None) -> subprocess.CompletedProcess:
        return subprocess.run(
            [NODE, str(self.script), str(folder or self.docs), *args], capture_output=True, text=True,
            encoding="utf-8", cwd=self.root, check=False,
        )

    def snapshot(self) -> dict:
        return {str(p.relative_to(self.root)): (p.stat().st_size, p.stat().st_mtime_ns)
                for p in sorted(self.root.rglob("*")) if p.is_file()}

    def assert_gap(self, result: subprocess.CompletedProcess, kind: str, *needles: str) -> None:
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        lines = [line for line in result.stdout.splitlines() if f" {kind} " in line]
        self.assertTrue(lines, f"no {kind} line in:\n{result.stdout}")
        for needle in needles:
            self.assertTrue(any(needle in line for line in lines),
                            f"{needle!r} not on a {kind} line in:\n{result.stdout}")

    def assert_only_kinds(self, result: subprocess.CompletedProcess, *kinds: str) -> None:
        found = {line.split()[1] for line in result.stdout.splitlines() if re.match(r"^\S+\.md:\d+ ", line)}
        self.assertEqual(found, set(kinds), result.stdout)

    def assert_refused(self, result: subprocess.CompletedProcess, *needles: str) -> None:
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertNotEqual(result.stderr.strip(), "")
        for needle in needles:
            self.assertIn(needle, result.stderr)


class FormatDocumentationTest(unittest.TestCase):
    """The formats are documented in the script header and the sample files follow them."""

    def setUp(self) -> None:
        self.source = SCRIPT.read_text(encoding="utf-8")
        self.header = "\n".join(line for line in self.source.splitlines()[:120] if line.startswith("//"))

    def test_script_imports_only_node_fs_path_url_and_process(self) -> None:
        imported = set(re.findall(r"""from\s+['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""import\(\s*['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""require\(\s*['"]([^'"]+)['"]""", self.source))
        self.assertTrue(imported, "the script imports nothing, so it reads nothing")
        self.assertLessEqual(imported, ALLOWED_IMPORTS)

    def test_script_has_no_write_or_network_call(self) -> None:
        for word in ("writeFile", "appendFile", "mkdir", "unlink", "rename", "fetch(", "http", "child_process"):
            self.assertNotIn(word, self.source)

    def test_header_names_every_register_and_matrix_column(self) -> None:
        for column in REGISTER_COLUMNS + MATRIX_COLUMNS:
            self.assertIn(f"`{column}`", self.header)

    def test_header_names_the_four_methods_and_the_two_explanations(self) -> None:
        for word in METHODS + ["not covered:", "added:", "Traces:", "### D-"]:
            self.assertIn(word, self.header)

    def test_sample_headers_are_the_documented_columns(self) -> None:
        self.assertEqual(header_of(FIXTURE / "requirements.md"), REGISTER_COLUMNS)
        self.assertEqual(header_of(FIXTURE / "trace.md"), MATRIX_COLUMNS)

    def test_sample_holds_every_form_the_formats_allow(self) -> None:
        register = (FIXTURE / "requirements.md").read_text(encoding="utf-8")
        design = (FIXTURE / "design.md").read_text(encoding="utf-8")
        trace = (FIXTURE / "trace.md").read_text(encoding="utf-8")
        self.assertRegex(register, r"\| R-\d+ \| yes \|")  # a generated id
        self.assertRegex(register, r"\| no \| (evaluation-only|bidder instruction): ")  # a not-design row with reason
        self.assertRegex(design, r"(?m)^Traces: \S")
        self.assertRegex(design, r"(?m)^added: \S")
        self.assertRegex(trace, r"\| not covered: \S")
        for method in METHODS:
            if method != "Analysis":
                self.assertIn(f"| {method} |", trace)


@unittest.skipIf(NODE is None, "node is not installed")
class CompleteSampleTest(TraceCase):
    """AC-2: a complete sample passes."""

    def test_the_sample_passes_with_exit_0_and_no_gap_line(self) -> None:
        result = self.run_check()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertNotRegex(result.stdout, r"(?m)^\S+\.md:\d+ ")
        self.assertIn("0 gaps", result.stdout)

    def test_the_summary_counts_requirements_and_elements(self) -> None:
        result = self.run_check()
        self.assertIn("6 design requirements", result.stdout)
        self.assertIn("8 in the register", result.stdout)
        self.assertIn("5 design elements", result.stdout)

    def test_the_real_repository_sample_folder_passes_in_place(self) -> None:
        result = subprocess.run([NODE, str(SCRIPT), str(FIXTURE)], capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_json_output_is_one_object_with_no_gaps(self) -> None:
        result = self.run_check("--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(result.stdout)
        self.assertEqual(data["gaps"], [])
        self.assertFalse(data["failed"])

    def test_a_run_writes_nothing(self) -> None:
        before = self.snapshot()
        self.run_check()
        self.assertEqual(self.snapshot(), before)


@unittest.skipIf(NODE is None, "node is not installed")
class UncoveredRequirementTest(TraceCase):
    """AC-2, REQ-9: a design requirement is covered by an element or carries `not covered: <reason>`."""

    def test_a_design_requirement_with_no_matrix_row_is_uncovered(self) -> None:
        self.drop_line("trace.md", "| SFR-002 |")
        result = self.run_check()
        self.assert_gap(result, "uncovered", "SFR-002")
        self.assert_only_kinds(result, "uncovered")

    def test_a_row_with_an_empty_design_elements_cell_is_uncovered(self) -> None:
        self.edit("trace.md", "| Must | D-2 | Test |", "| Must |  | Test |")
        result = self.run_check()
        self.assert_gap(result, "uncovered", "SFR-002")

    def test_the_uncovered_line_points_at_the_matrix_row_or_the_register_row(self) -> None:
        self.edit("trace.md", "| Must | D-2 | Test |", "| Must |  | Test |")
        row = next(n for n, line in enumerate(self.read("trace.md").splitlines(), 1) if "| SFR-002 |" in line)
        self.assertIn(f"trace.md:{row} uncovered", self.run_check().stdout)
        self.drop_line("trace.md", "| SFR-001 |")
        register_row = next(n for n, line in enumerate(self.read("requirements.md").splitlines(), 1)
                            if "| SFR-001 |" in line)
        self.assertIn(f"requirements.md:{register_row} uncovered", self.run_check().stdout)

    def test_not_covered_with_a_reason_is_explained_and_passes(self) -> None:
        self.assertIn("| not covered: hosting", self.read("trace.md"))
        self.assertEqual(self.run_check().returncode, 0)

    def test_not_covered_without_a_reason_is_a_gap(self) -> None:
        self.edit("trace.md", "not covered: hosting is set by the customer's cloud contract, outside this design",
                  "not covered:")
        result = self.run_check()
        self.assert_gap(result, "empty-reason", "COR-001")
        self.assert_only_kinds(result, "empty-reason")

    def test_not_covered_is_read_in_any_case(self) -> None:
        self.edit("trace.md", "not covered: hosting", "Not Covered: hosting")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_row_for_a_requirement_that_is_not_a_design_requirement_is_not_expected(self) -> None:
        self.assertNotIn("| R-1 |", self.read("trace.md"))
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_design_requirement_added_to_the_register_with_no_row_is_found(self) -> None:
        self.edit("requirements.md", "| R-1 | yes |",
                  "| SER-002 | no | rfp-sample.pdf | p.16 | Security | Must | Sessions end after 30 minutes. "
                  "| yes | |\n"
                  "| R-1 | yes |")
        self.assert_gap(self.run_check(), "uncovered", "SER-002")


@unittest.skipIf(NODE is None, "node is not installed")
class DesignElementTest(TraceCase):
    """AC-2, REQ-9, REQ-10: every named element exists, and every element is traced or explained."""

    def test_a_matrix_row_naming_an_element_that_design_md_lacks_is_unknown(self) -> None:
        self.edit("trace.md", "| Must | D-2 | Test |", "| Must | D-9 | Test |")
        result = self.run_check()
        self.assert_gap(result, "unknown-element", "D-9", "SFR-002")

    def test_every_unknown_element_in_a_cell_is_named(self) -> None:
        self.edit("trace.md", "| Must | D-2 | Test |", "| Must | D-2, D-8; D-9 | Test |")
        result = self.run_check()
        self.assert_gap(result, "unknown-element", "D-8", "D-9")

    def test_a_token_that_is_not_an_element_id_is_unknown(self) -> None:
        self.edit("trace.md", "| Must | D-2 | Test |", "| Must | D-2, search | Test |")
        self.assert_gap(self.run_check(), "unknown-element", "search")

    def test_an_element_with_neither_traces_nor_added_is_untraced(self) -> None:
        self.edit("design.md", "## Decisions",
                  "### D-6 Mail notices\n\nSends a mail when a reservation is ready.\n\n## Decisions")
        result = self.run_check()
        self.assert_gap(result, "untraced-element", "D-6")
        self.assert_only_kinds(result, "untraced-element")

    def test_an_element_with_an_empty_traces_line_is_untraced(self) -> None:
        self.edit("design.md", "Traces: SER-001", "Traces:")
        result = self.run_check()
        self.assert_gap(result, "untraced-element", "D-3")

    def test_added_with_a_reason_is_explained(self) -> None:
        self.assertRegex(self.read("design.md"), r"(?m)^added: \S")
        self.assertEqual(self.run_check().returncode, 0)

    def test_added_without_a_reason_is_a_gap(self) -> None:
        self.edit("design.md", "added: operators need a record of staff changes, and no requirement asks for it",
                  "added:")
        result = self.run_check()
        self.assert_gap(result, "empty-reason", "D-5")
        self.assert_only_kinds(result, "empty-reason")

    def test_traces_and_added_are_read_in_any_case(self) -> None:
        self.edit("design.md", "Traces: SER-001", "traces: SER-001")
        self.edit("design.md", "added: operators", "Added: operators")
        self.assertEqual(self.run_check().returncode, 0)

    def test_traces_may_use_semicolons(self) -> None:
        self.edit("design.md", "Traces: SFR-001, PER-001", "Traces: SFR-001; PER-001")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_traces_id_missing_from_the_register_is_unknown(self) -> None:
        self.edit("design.md", "Traces: SER-001", "Traces: SER-001, SER-077")
        self.assert_gap(self.run_check(), "unknown-requirement", "SER-077", "D-3")

    def test_a_traces_id_that_is_not_a_design_requirement_is_flagged(self) -> None:
        self.edit("design.md", "Traces: SER-001", "Traces: SER-001, R-1")
        self.assert_gap(self.run_check(), "not-design-requirement", "R-1", "D-3")

    def test_the_element_line_in_a_finding_is_the_heading_line(self) -> None:
        self.edit("design.md", "## Decisions", "### D-6 Mail notices\n\n## Decisions")
        row = next(n for n, line in enumerate(self.read("design.md").splitlines(), 1) if line.startswith("### D-6"))
        self.assertIn(f"design.md:{row} untraced-element", self.run_check().stdout)

    def test_a_fenced_block_in_design_md_holds_no_element(self) -> None:
        self.write("design.md", self.read("design.md") + "\n```text\n### D-9 Fenced\nTraces: SFR-001\n```\n")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_traces_line_inside_a_fence_is_not_read(self) -> None:
        self.edit("design.md", "Traces: SFR-002\n", "```text\nTraces: SFR-002\n```\n")
        self.assert_gap(self.run_check(), "untraced-element", "D-2")

    def test_a_tilde_fence_hides_headings_too(self) -> None:
        self.write("design.md", self.read("design.md") + "\n~~~\n### D-9 Fenced\n~~~\n")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_level_four_heading_is_not_an_element(self) -> None:
        self.write("design.md", self.read("design.md") + "\n#### D-9 Not an element\n")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_traces_line_after_the_next_heading_belongs_to_that_heading(self) -> None:
        self.edit("design.md", "Traces: SFR-002\n", "\n## Interlude\n\nTraces: SFR-002\n")
        self.assert_gap(self.run_check(), "untraced-element", "D-2")


@unittest.skipIf(NODE is None, "node is not installed")
class MatrixAgainstRegisterTest(TraceCase):
    """AC-2, REQ-10: the matrix is checked against the register and the design document."""

    def test_a_matrix_row_for_an_id_not_in_the_register_is_unknown(self) -> None:
        self.edit("trace.md", "| SFR-001 |", "| SFR-900 |")
        result = self.run_check()
        self.assert_gap(result, "unknown-requirement", "SFR-900")
        self.assert_gap(result, "uncovered", "SFR-001")

    def test_a_matrix_row_for_a_row_marked_not_a_design_requirement_is_flagged(self) -> None:
        self.write("trace.md", self.read("trace.md").rstrip("\n") +
                   "\n| R-1 | rfp-sample.pdf p.3 | Past performance | 30 points | D-1 | Inspection | n/a | open |\n")
        self.assert_gap(self.run_check(), "not-design-requirement", "R-1")

    def test_a_matrix_row_naming_an_element_that_does_not_trace_back_is_a_mismatch(self) -> None:
        self.edit("trace.md", "| Must | D-3 | Inspection |", "| Must | D-3, D-4 | Inspection |")
        result = self.run_check()
        self.assert_gap(result, "mismatch", "SER-001", "D-4")

    def test_an_element_tracing_a_requirement_whose_row_omits_it_is_a_mismatch(self) -> None:
        self.edit("design.md", "Traces: SER-001", "Traces: SER-001, SFR-002")
        result = self.run_check()
        self.assert_gap(result, "mismatch", "SFR-002", "D-3")

    def test_an_element_tracing_a_requirement_marked_not_covered_is_a_mismatch(self) -> None:
        self.edit("design.md", "Traces: SER-001", "Traces: SER-001, COR-001")
        self.assert_gap(self.run_check(), "mismatch", "COR-001", "D-3")

    def test_a_matrix_row_naming_an_added_element_is_a_mismatch(self) -> None:
        self.edit("trace.md", "| Must | D-3 | Inspection |", "| Must | D-3, D-5 | Inspection |")
        self.assert_gap(self.run_check(), "mismatch", "SER-001", "D-5")

    def test_a_missing_row_is_reported_once_not_as_a_mismatch_too(self) -> None:
        self.drop_line("trace.md", "| SFR-002 |")
        self.assert_only_kinds(self.run_check(), "uncovered")

    def test_a_method_outside_the_four_is_a_gap(self) -> None:
        self.edit("trace.md", "| D-2 | Test |", "| D-2 | Review |")
        self.assert_gap(self.run_check(), "bad-method", "SFR-002", "Review")

    def test_methods_are_case_sensitive(self) -> None:
        self.edit("trace.md", "| D-2 | Test |", "| D-2 | test |")
        self.assert_gap(self.run_check(), "bad-method", "SFR-002")

    def test_two_methods_may_be_listed(self) -> None:
        self.edit("trace.md", "| D-2 | Test |", "| D-2 | Test, Inspection |")
        self.assertEqual(self.run_check().returncode, 0)

    def test_an_empty_method_is_a_gap_on_a_covered_row_only(self) -> None:
        self.edit("trace.md", "| D-2 | Test |", "| D-2 |  |")
        self.assert_gap(self.run_check(), "bad-method", "SFR-002")
        self.edit("trace.md", "| D-2 |  |", "| D-2 | Test |")
        self.edit("trace.md", "outside this design | Inspection |", "outside this design |  |")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_not_design_row_without_a_reason_is_a_gap(self) -> None:
        self.edit("requirements.md", "| no | evaluation-only: point-rated criterion for choosing the bidder |",
                  "| no |  |")
        self.assert_gap(self.run_check(), "missing-reason", "R-1")

    def test_a_design_row_needs_no_reason(self) -> None:
        self.assertRegex(self.read("requirements.md"), r"\| yes \| \|\n")
        self.assertEqual(self.run_check().returncode, 0)

    def test_an_escaped_pipe_stays_inside_its_cell(self) -> None:
        self.edit("requirements.md", "search the catalog by title, author or ISBN.",
                  r"search by title \| author or ISBN.")
        self.edit("trace.md", "Search the catalog by title, author or ISBN", r"Search by title \| author")
        self.assertEqual(self.run_check().returncode, 0)

    def test_crlf_files_are_read_the_same(self) -> None:
        for name in FILES:
            self.write(name, self.read(name).replace("\n", "\r\n"))
        self.assertEqual(self.run_check().returncode, 0)

    def test_text_around_the_table_is_ignored(self) -> None:
        self.write("trace.md", "Notes before.\n\n" + self.read("trace.md") + "\nNotes after | with a pipe.\n")
        self.assertEqual(self.run_check().returncode, 0)

    def test_row_order_and_status_text_do_not_matter(self) -> None:
        lines = self.read("trace.md").splitlines()
        self.write("trace.md", "\n".join(lines[:6] + list(reversed(lines[6:]))).replace("designed", "anything") + "\n")
        self.assertEqual(self.run_check().returncode, 0)


@unittest.skipIf(NODE is None, "node is not installed")
class DuplicateIdTest(TraceCase):
    """AC-2: ids are unique in the register, in design.md and in the matrix."""

    def test_a_repeated_register_id_is_a_gap(self) -> None:
        self.edit("requirements.md", "| SFR-002 | no |", "| SFR-001 | no |")
        result = self.run_check()
        self.assert_gap(result, "duplicate-id", "SFR-001")
        self.assertIn("requirements.md", next(line for line in result.stdout.splitlines() if " duplicate-id " in line))

    def test_a_repeated_element_id_is_a_gap(self) -> None:
        self.edit("design.md", "### D-2 Reservation service", "### D-1 Reservation service")
        self.assert_gap(self.run_check(), "duplicate-id", "D-1")

    def test_a_repeated_matrix_row_is_a_gap(self) -> None:
        text = self.read("trace.md")
        row = next(line for line in text.splitlines() if line.startswith("| SFR-001 |"))
        self.write("trace.md", text.rstrip("\n") + "\n" + row + "\n")
        result = self.run_check()
        self.assert_gap(result, "duplicate-id", "SFR-001")
        self.assertIn("trace.md", next(line for line in result.stdout.splitlines() if " duplicate-id " in line))

    def test_ids_are_compared_as_written_so_case_differs(self) -> None:
        self.edit("requirements.md", "| SFR-002 | no |", "| sfr-001 | no |")
        self.assertNotIn(" duplicate-id ", self.run_check().stdout)

    def test_the_duplicate_line_is_the_second_occurrence(self) -> None:
        self.edit("requirements.md", "| SFR-002 | no |", "| SFR-001 | no |")
        second = [n for n, line in enumerate(self.read("requirements.md").splitlines(), 1)
                  if line.startswith("| SFR-001 |")][1]
        self.assertIn(f"requirements.md:{second} duplicate-id", self.run_check().stdout)


@unittest.skipIf(NODE is None, "node is not installed")
class OutputTest(TraceCase):
    """The text and JSON outputs of a failing run."""

    def setUp(self) -> None:
        super().setUp()
        self.drop_line("trace.md", "| SFR-002 |")

    def test_each_gap_line_is_file_line_kind_then_a_message(self) -> None:
        lines = [line for line in self.run_check().stdout.splitlines() if " uncovered " in line]
        self.assertEqual(len(lines), 1)
        self.assertRegex(lines[0], r"^requirements\.md:\d+ uncovered .*SFR-002")

    def test_the_summary_line_counts_the_gaps(self) -> None:
        last = self.run_check().stdout.splitlines()[-1]
        self.assertRegex(last, r"^trace-check: .*\b1 gap\b")

    def test_json_lists_the_gaps(self) -> None:
        result = self.run_check("--json")
        self.assertEqual(result.returncode, 1)
        data = json.loads(result.stdout)
        self.assertTrue(data["failed"])
        self.assertEqual([gap["kind"] for gap in data["gaps"]], ["uncovered"])
        gap = data["gaps"][0]
        self.assertEqual((gap["file"], gap["id"]), ("requirements.md", "SFR-002"))
        self.assertIsInstance(gap["line"], int)
        self.assertTrue(gap["message"])

    def test_gaps_are_listed_in_file_then_line_order(self) -> None:
        self.edit("design.md", "## Decisions", "### D-6 Mail notices\n\n## Decisions")
        self.edit("trace.md", "| Must | D-1 | Test | A search", "| Must | D-9 | Test | A search")
        found = [line.split()[0] for line in self.run_check().stdout.splitlines() if re.match(r"^\S+\.md:\d+ ", line)]
        keys = [(name.split(":")[0], int(name.split(":")[1])) for name in found]
        self.assertEqual(keys, sorted(keys))

    def test_many_gaps_are_all_reported_in_one_run(self) -> None:
        self.edit("design.md", "## Decisions", "### D-6 Mail notices\n\n## Decisions")
        self.edit("trace.md", "| D-4 | Demonstration |", "| D-8 | Demonstration |")
        result = self.run_check()
        for kind in ("uncovered", "untraced-element", "unknown-element"):
            self.assertIn(f" {kind} ", result.stdout)
        self.assertEqual(result.returncode, 1)


@unittest.skipIf(NODE is None, "node is not installed")
class BadInputTest(TraceCase):
    """AC-2, REQ-10: bad input exits 2 with the reason on stderr, nothing on stdout, and writes nothing."""

    def test_no_folder_exits_2(self) -> None:
        result = subprocess.run([NODE, str(self.script)], capture_output=True, text=True, cwd=self.root, check=False)
        self.assert_refused(result)

    def test_two_folders_exit_2(self) -> None:
        result = subprocess.run([NODE, str(self.script), str(self.docs), str(self.docs)], capture_output=True,
                                text=True, cwd=self.root, check=False)
        self.assert_refused(result)

    def test_an_unknown_flag_exits_2(self) -> None:
        self.assert_refused(self.run_check("--bogus"))

    def test_a_folder_that_does_not_exist_exits_2(self) -> None:
        self.assert_refused(self.run_check(folder=self.root / "absent"), "absent")

    def test_a_file_in_place_of_the_folder_exits_2(self) -> None:
        self.assert_refused(self.run_check(folder=self.docs / "trace.md"))

    def test_each_missing_file_exits_2_and_is_named(self) -> None:
        for name in FILES:
            with self.subTest(name=name):
                backup = self.read(name)
                (self.docs / name).unlink()
                self.assert_refused(self.run_check(), name)
                self.write(name, backup)

    def test_a_register_with_the_wrong_header_exits_2(self) -> None:
        self.edit("requirements.md", "| id | generated |", "| id | made |")
        self.assert_refused(self.run_check(), "requirements.md", "generated")

    def test_a_register_with_columns_in_another_order_exits_2(self) -> None:
        self.edit("requirements.md", "| category | priority |", "| priority | category |")
        self.assert_refused(self.run_check(), "requirements.md")

    def test_a_matrix_with_a_missing_column_exits_2(self) -> None:
        self.edit("trace.md", " | acceptance |", "")
        self.assert_refused(self.run_check(), "trace.md")

    def test_header_names_are_read_without_regard_to_case_or_spacing(self) -> None:
        self.edit("trace.md", "| requirement id | source |", "|  Requirement ID |   Source |")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_file_with_no_table_exits_2(self) -> None:
        self.write("trace.md", "# Matrix\n\nNothing yet.\n")
        self.assert_refused(self.run_check(), "trace.md")

    def test_a_table_without_a_separator_line_exits_2(self) -> None:
        text = self.read("trace.md")
        self.write("trace.md", "\n".join(line for line in text.splitlines() if not line.startswith("| ---")) + "\n")
        self.assert_refused(self.run_check(), "trace.md")

    def test_a_row_with_too_few_cells_exits_2_and_names_its_line(self) -> None:
        self.edit("trace.md", "| Must | D-2 | Test | A reservation", "| Must | D-2 | A reservation")
        row = next(n for n, line in enumerate(self.read("trace.md").splitlines(), 1) if "| SFR-002 |" in line)
        self.assert_refused(self.run_check(), f"trace.md:{row}")

    def test_a_row_with_too_many_cells_exits_2(self) -> None:
        self.edit("trace.md", "| Must | D-2 | Test |", "| Must | D-2 | Test | extra |")
        self.assert_refused(self.run_check(), "trace.md")

    def test_a_yes_or_no_cell_with_another_value_exits_2(self) -> None:
        self.edit("requirements.md", "| SFR-002 | no |", "| SFR-002 | maybe |")
        self.assert_refused(self.run_check(), "requirements.md", "generated")
        self.edit("requirements.md", "| SFR-002 | maybe |", "| SFR-002 | no |")
        self.edit("requirements.md", "is on loan. | yes |", "is on loan. | true |")
        self.assert_refused(self.run_check(), "requirements.md", "design requirement")

    def test_yes_and_no_are_read_in_any_case(self) -> None:
        self.edit("requirements.md", "| SFR-002 | no |", "| SFR-002 | NO |")
        self.edit("requirements.md", "is on loan. | yes |", "is on loan. | Yes |")
        self.assertEqual(self.run_check().returncode, 0)

    def test_an_empty_id_in_the_register_exits_2(self) -> None:
        self.edit("requirements.md", "| SFR-002 | no |", "|  | no |")
        self.assert_refused(self.run_check(), "requirements.md")

    def test_an_empty_requirement_id_in_the_matrix_exits_2(self) -> None:
        self.edit("trace.md", "| SFR-002 |", "|  |")
        self.assert_refused(self.run_check(), "trace.md")

    def test_a_register_with_no_rows_exits_2(self) -> None:
        text = self.read("requirements.md")
        self.write("requirements.md", "\n".join(line for line in text.splitlines()
                                                 if not line.startswith("| ") or line.startswith("| id")
                                                 or line.startswith("| ---")) + "\n")
        self.assert_refused(self.run_check(), "requirements.md")

    def test_an_element_heading_without_a_name_exits_2(self) -> None:
        self.edit("design.md", "### D-2 Reservation service", "### D-2")
        self.assert_refused(self.run_check(), "design.md")

    def test_an_element_heading_with_a_bad_number_exits_2(self) -> None:
        self.edit("design.md", "### D-2 Reservation service", "### D-two Reservation service")
        self.assert_refused(self.run_check(), "design.md")

    def test_a_matrix_with_no_rows_is_not_bad_input(self) -> None:
        text = self.read("trace.md")
        self.write("trace.md", "\n".join(line for line in text.splitlines()
                                         if not line.startswith("| ") or line.startswith("| requirement id")
                                         or line.startswith("| ---")) + "\n")
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout.count(" uncovered "), 6)

    def test_a_design_with_no_elements_is_not_bad_input(self) -> None:
        self.write("design.md", "# Design\n\nNothing yet.\n")
        result = self.run_check()
        self.assertEqual(result.returncode, 1)
        self.assertIn(" unknown-element ", result.stdout)

    def test_a_refused_call_writes_nothing(self) -> None:
        self.edit("trace.md", "| requirement id |", "| wrong |")
        before = self.snapshot()
        self.run_check()
        self.run_check("--bogus")
        self.run_check(folder=self.root / "absent")
        self.assertEqual(self.snapshot(), before)

    def test_a_failing_check_writes_nothing(self) -> None:
        self.drop_line("trace.md", "| SFR-002 |")
        before = self.snapshot()
        self.run_check()
        self.run_check("--json")
        self.assertEqual(self.snapshot(), before)


@unittest.skipIf(NODE is None, "node is not installed")
class OneTableTest(TraceCase):
    """Review 1 B2: a file holds one table; a second table or rows after the first one ends are bad input, not
    rows that are silently dropped. SPEC-20261214-arch-pack AC-2 (REQ-9)."""

    FRONT_MATTER = "---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n"

    def line_of(self, name: str, containing: str) -> int:
        return next(n for n, line in enumerate(self.read(name).splitlines(), 1) if containing in line)

    def test_rows_after_a_blank_line_are_refused_with_the_file_and_line(self) -> None:
        self.write("trace.md", self.read("trace.md") + "\n| FAKE-001 | s | summary | Must | D-1 | Test | a | open |\n")
        line = self.line_of("trace.md", "| FAKE-001 |")
        result = self.run_check()
        self.assert_refused(result, f"trace.md:{line}")

    def test_a_second_table_is_refused_and_names_its_first_line(self) -> None:
        second = "\nA second table.\n\n| id | note |\n| --- | --- |\n| X | Y |\n"
        self.write("requirements.md", self.read("requirements.md") + second)
        line = self.line_of("requirements.md", "| id | note |")
        self.assert_refused(self.run_check(), f"requirements.md:{line}")

    def test_a_row_cut_off_from_the_table_by_a_blank_line_is_refused(self) -> None:
        """The reviewer's case: one blank line in the middle drops every row after it."""
        text = self.read("trace.md").replace("| SER-001 |", "\n| SER-001 |", 1)
        self.write("trace.md", text)
        self.assert_refused(self.run_check(), f"trace.md:{self.line_of('trace.md', '| SER-001 |')}")

    def test_a_table_inside_a_fence_after_the_first_table_is_ignored(self) -> None:
        for fence in ("```", "~~~~"):
            with self.subTest(fence=fence):
                example = f"\nExample:\n\n{fence}\n| a | b |\n| - | - |\n{fence}\n"
                self.write("trace.md", self.read("trace.md") + example)
                self.assertEqual(self.run_check().returncode, 0)

    def test_a_table_inside_a_fence_before_the_first_table_is_ignored(self) -> None:
        text = self.read("trace.md")
        self.write("trace.md", "```\n| a | b |\n| - | - |\n```\n\n" + text)
        self.assertEqual(self.run_check().returncode, 0)

    def test_text_after_the_table_that_is_not_a_row_is_still_ignored(self) -> None:
        self.write("trace.md", self.read("trace.md") + "\nNote | one pipe\nA line with | in the middle |\n")
        self.assertEqual(self.run_check().returncode, 0)

    # Review 2 R1: a line that starts with `|` is a table line. When it does not also end with `|` the row is
    # malformed, and it must not end the table quietly: the file is refused with the line, wherever it stands.
    OPEN_ROW = "| SFR-009 | no | f.pdf | p.3 | Functional | Must | A must-have function. | yes | see SFR-001"

    def test_a_register_row_without_its_closing_pipe_after_the_table_is_refused(self) -> None:
        """The reviewer's repro: it used to end the table, drop the row and exit 0 with 0 gaps."""
        self.write("requirements.md", self.read("requirements.md").rstrip("\n") + "\n" + self.OPEN_ROW + "\n")
        self.assert_refused(self.run_check(), f"requirements.md:{self.line_of('requirements.md', 'SFR-009')}")

    def test_a_matrix_row_without_its_closing_pipe_after_a_blank_line_is_refused(self) -> None:
        self.write("trace.md", self.read("trace.md") + "\n| SFR-009 | s | x | Must | D-1 | Test | a | open\n")
        self.assert_refused(self.run_check(), f"trace.md:{self.line_of('trace.md', 'SFR-009')}")

    def test_a_row_in_the_middle_of_the_table_without_its_closing_pipe_is_refused(self) -> None:
        lines = self.read("trace.md").splitlines()
        row = next(n for n, line in enumerate(lines) if "| SFR-002 |" in line)
        lines[row] = lines[row].rstrip().rstrip("|").rstrip()
        self.write("trace.md", "\n".join(lines) + "\n")
        self.assert_refused(self.run_check(), f"trace.md:{row + 1}")

    def test_a_line_that_starts_with_a_pipe_before_the_table_is_refused(self) -> None:
        self.write("trace.md", "| a note, not a row\n\n" + self.read("trace.md"))
        self.assert_refused(self.run_check(), "trace.md:1")

    def test_a_row_that_ends_with_an_escaped_pipe_is_not_closed(self) -> None:
        self.write("trace.md", self.read("trace.md") + "| a | b \\|\n")
        self.assert_refused(self.run_check(), f"trace.md:{len(self.read('trace.md').splitlines())}")

    def test_an_unclosed_line_inside_a_fence_is_ignored(self) -> None:
        self.write("trace.md", self.read("trace.md") + "\n```\n| open\n```\n")
        self.assertEqual(self.run_check().returncode, 0)

    def test_the_front_matter_of_the_register_is_not_a_table(self) -> None:
        self.write("requirements.md", self.FRONT_MATTER + self.read("requirements.md"))
        result = self.run_check()
        self.assertEqual((result.returncode, result.stderr), (0, ""), result.stdout)

    def test_front_matter_and_a_second_table_together_are_still_refused(self) -> None:
        text = self.FRONT_MATTER + self.read("requirements.md") + "\n| id | note |\n| --- | --- |\n| X | Y |\n"
        self.write("requirements.md", text)
        self.assert_refused(self.run_check(), "requirements.md:")

    def test_the_table_and_a_clean_file_with_one_table_still_pass_and_write_nothing(self) -> None:
        before = self.snapshot()
        self.assertEqual(self.run_check().returncode, 0)
        self.assertEqual(self.snapshot(), before)


@unittest.skipIf(NODE is None, "node is not installed")
class LinearReadTest(TraceCase):
    """Review 1 N1: a line with a long run of spaces must not be read in quadratic time. The patterns are tested
    with a hang guard, not a timing assertion: the old heading pattern needs about 40 seconds for the size used
    here (0.67 s for 40,000 spaces, and the work grows with the square), the linear one a few milliseconds, so the
    10 second limit separates them by a wide margin on any machine."""

    SPACES = 300000
    LIMIT = 10

    def check_with_guard(self, text: str, expect_name: str) -> subprocess.CompletedProcess:
        self.write("design.md", text)
        try:
            return subprocess.run([NODE, str(self.script), str(self.docs)], capture_output=True, text=True,
                                  encoding="utf-8", cwd=self.root, check=False, timeout=self.LIMIT)
        except subprocess.TimeoutExpired:
            self.fail(f"{expect_name}: no answer in {self.LIMIT} s for a line with {self.SPACES} spaces")

    def test_a_heading_with_a_long_run_of_inner_spaces_is_read_in_linear_time(self) -> None:
        heading = "### D-1 a" + " " * self.SPACES + "b"
        result = self.check_with_guard(self.read("design.md").replace("### D-1 Catalog search service", heading),
                                       "heading")
        self.assertIn(result.returncode, (0, 1), result.stderr)
        self.assertEqual(result.stderr, "")

    def test_a_heading_with_trailing_spaces_keeps_its_name_without_them(self) -> None:
        """The name loses its trailing blanks: the id is what the other files use."""
        self.write("design.md", self.read("design.md").replace("### D-1 Catalog search service",
                                                               "### D-1 Catalog search service \t  "))
        result = self.run_check("--json")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_heading_of_only_spaces_after_the_id_is_still_bad_input(self) -> None:
        self.write("design.md", self.read("design.md").replace("### D-1 Catalog search service", "### D-1 " + " " * 50))
        self.assert_refused(self.run_check(), "design.md:")

    def test_a_traces_line_with_spaces_then_a_line_separator_is_read_in_linear_time(self) -> None:
        line = "Traces:" + " " * self.SPACES + "x\u2028y"
        result = self.check_with_guard(self.read("design.md").replace("Traces: SFR-001, PER-001", line), "Traces:")
        self.assertIn(result.returncode, (0, 1), result.stderr)

    def test_an_added_line_with_spaces_then_a_line_separator_is_read_in_linear_time(self) -> None:
        line = "added:" + " " * self.SPACES + "x\u2028y"
        result = self.check_with_guard(self.read("design.md").replace("Traces: SFR-001, PER-001", line), "added:")
        self.assertIn(result.returncode, (0, 1), result.stderr)

    def test_a_not_covered_cell_with_spaces_then_a_line_separator_is_read_in_linear_time(self) -> None:
        self.write("trace.md", self.read("trace.md").replace("not covered: hosting", "not covered:" + " " * self.SPACES
                                                             + "x\u2028y hosting"))
        try:
            result = subprocess.run([NODE, str(self.script), str(self.docs)], capture_output=True, text=True,
                                    encoding="utf-8", cwd=self.root, check=False, timeout=self.LIMIT)
        except subprocess.TimeoutExpired:
            self.fail(f"no answer in {self.LIMIT} s for a not covered cell with {self.SPACES} spaces")
        self.assertIn(result.returncode, (0, 1), result.stderr)


def open_the_row_of(text: str, containing: str) -> str:
    """The table text with the closing pipe taken off the one row that holds `containing`."""
    lines = text.splitlines()
    index = next(n for n, line in enumerate(lines) if containing in line)
    lines[index] = lines[index].rstrip().rstrip("|").rstrip()
    return "\n".join(lines) + "\n"


NEW_ROW = "| SFR-009 | s | x | Must | D-1 | Test | a | open |"
OPEN_ROW = "| SFR-009 | s | x | Must | D-1 | Test | a | open"
# Tables that depart from the form: the check and `xlsx.py write` must both refuse each (exit 2). Each entry maps
# the text of a valid trace.md to the text of a malformed one.
MALFORMED_TABLES = {
    "unclosed row right after the table": lambda text: text + OPEN_ROW + "\n",
    "unclosed row after a blank line": lambda text: text + "\n" + OPEN_ROW + "\n",
    "unclosed row in the middle": lambda text: open_the_row_of(text, "| SFR-002 |"),
    "unclosed row before the table": lambda text: "| a note, not a row\n\n" + text,
    "row that ends with an escaped pipe": lambda text: text + "| a | b \\|\n",
    "a lone pipe after the table": lambda text: text + "|\n",
    "closed row after a blank line": lambda text: text + "\n" + NEW_ROW + "\n",
    "second table": lambda text: text + "\nMore.\n\n| id | note |\n| --- | --- |\n| X | Y |\n",
}
# Tables both must accept: text around the table, anything in fenced code, a front matter block.
WELL_FORMED_TABLES = {
    "the table alone": lambda text: text,
    "prose with a pipe that does not start with one": lambda text: text + "\nNote | one pipe\nEnds with a pipe |\n",
    "an unclosed row inside a fence": lambda text: text + "\n```\n| open\n```\n",
    "a second table inside a fence": lambda text: text + "\n~~~\n| a | b |\n| - | - |\n~~~\n",
    "front matter above": lambda text: "---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n" + text,
}


@unittest.skipIf(NODE is None, "node is not installed")
class AgreementTest(TraceCase):
    """Review 2 R1: trace-check and `xlsx.py write` read a table the same way: what one refuses the other refuses,
    so a row cannot be exported that the check never saw. SPEC-20261214-arch-pack AC-2, AC-3 (REQ-9, REQ-12)."""

    def export(self) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, "-I", str(XLSX_SCRIPT), "write", str(self.docs / "trace.md"),
             str(self.root / "out.xlsx"), "--csv"], capture_output=True, text=True, encoding="utf-8",
            cwd=self.root, check=False)

    def test_both_refuse_every_malformed_table(self) -> None:
        valid = self.read("trace.md")
        for label, make in MALFORMED_TABLES.items():
            with self.subTest(label):
                self.write("trace.md", make(valid))
                check, export = self.run_check(), self.export()
                self.assertEqual((check.returncode, check.stdout), (2, ""), f"trace-check: {check.stderr}")
                self.assertRegex(check.stderr, r"trace\.md:\d+")
                self.assertEqual(export.returncode, 2, f"xlsx.py write: {export.stderr}")
                self.assertRegex(export.stderr, r"trace\.md:\d+|trace\.md.*:\d+")
                self.assertFalse((self.root / "out.csv").exists(), "a refused table writes no file")

    def test_both_name_the_same_line(self) -> None:
        valid = self.read("trace.md")
        for label, make in MALFORMED_TABLES.items():
            with self.subTest(label):
                self.write("trace.md", make(valid))
                check, export = self.run_check(), self.export()
                line = re.search(r"trace\.md:(\d+)", check.stderr).group(1)
                self.assertRegex(export.stderr, rf"trace\.md:{line}\b", f"{check.stderr} / {export.stderr}")

    def test_both_accept_every_well_formed_table(self) -> None:
        valid = self.read("trace.md")
        for label, make in WELL_FORMED_TABLES.items():
            with self.subTest(label):
                self.write("trace.md", make(valid))
                check, export = self.run_check(), self.export()
                self.assertEqual(check.returncode, 0, f"trace-check: {check.stdout}{check.stderr}")
                self.assertEqual(export.returncode, 0, f"xlsx.py write: {export.stderr}")
                (self.root / "out.csv").unlink()


if __name__ == "__main__":
    unittest.main()

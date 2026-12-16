"""Tests for the qa pack's plan and report check: skills/nexus-qa/scripts/report-check.mjs (Node).

SPEC-20261215-qa-pack, AC-2 (REQ-10).

The script reads plan.md (and report.md) from the folder it is given. Each test copies the script into a temporary
folder, copies the sample plan and report from tests/fixtures/qa/sample and the evidence files from
tests/fixtures/qa/sample-evidence into folders of its own, edits them there and runs the script, so no test depends
on another and nothing is written in the repository.
Run: python3 -m unittest tests.test_report_check
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "skills" / "nexus-qa" / "scripts" / "report-check.mjs"
FORMATS = REPO / "skills" / "nexus-qa" / "references" / "formats.md"
FIXTURE = REPO / "tests" / "fixtures" / "qa"
NODE = shutil.which("node")
ALLOWED_IMPORTS = {"node:fs", "node:path", "node:process"}
REPORT_COLUMNS = ["scenario", "result", "tool", "viewport", "evidence", "note"]
PLAN_FIELDS = ["Traces", "Target", "Viewport", "Kind", "Risk", "Steps", "Expected"]
FAILURE_FIELDS = ["Steps to reproduce", "Expected", "Actual", "Evidence", "Severity"]
RESULTS = ["pass", "fail", "blocked", "not_run"]
RISK_KINDS = ["writes data", "sends message", "pays", "deletes", "logs in"]
GAP_KINDS = [
    "front-matter", "bad-heading", "duplicate-id", "no-scenarios", "missing-field", "repeated-field", "field-order",
    "empty-field", "bad-field-value", "bad-steps", "risk-step", "unapproved", "missing-row", "unknown-scenario",
    "repeated-row", "bad-result", "missing-tool", "bad-evidence-name", "pass-no-evidence", "missing-note",
    "fail-no-evidence", "missing-failure-section", "stray-failure", "failure-evidence", "missing-bug-candidate",
    "stray-bug-candidate", "evidence-missing", "evidence-symlink", "bad-bug-candidate",
    "repeated-bug-candidate", "bad-script-form", "script-outside-debug",
]
Q4_ROW = "| Q-4 | pass | agent-browser | desktop | | no evidence: exploratory pass, nothing looked wrong |\n"
GAP_LINE = re.compile(r"^(\S+\.md):(\d+): ([a-z-]+): (.+)$")


def header_of(path: Path) -> list[str]:
    """The cells of the first table header in a Markdown file."""
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("|"):
            return [cell.strip() for cell in line.strip().strip("|").split("|")]
    return []


def scenario_block(traces: str | None = "AC-1", target: str | None = "local", viewport: str | None = "desktop",
                   risk: str | None = "none", steps: str | None = "1. Open `/`.\n2. Click it.",
                   expected: str | None = "It works.", kind: str | None = None) -> str:
    """The field lines of one plan scenario, in the canonical order; None leaves a field out (Kind is optional)."""
    parts = []
    fields = (("Traces", traces), ("Target", target), ("Viewport", viewport), ("Kind", kind), ("Risk", risk))
    for label, value in fields:
        if value is not None:
            parts.append(f"{label}: {value}")
    if steps is not None:
        parts.append(f"\nSteps:\n{steps}\n")
    if expected is not None:
        parts.append(f"Expected: {expected}")
    return "\n".join(parts)


@unittest.skipIf(NODE is None, "node is not installed")
class CheckCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / "scripts").mkdir()
        self.script = self.root / "scripts" / "report-check.mjs"
        shutil.copy(SCRIPT, self.script)
        self.qa = self.root / "qa" / "sample"
        shutil.copytree(FIXTURE / "sample", self.qa)
        self.evidence = self.root / "evidence" / "sample"
        shutil.copytree(FIXTURE / "sample-evidence", self.evidence)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def read(self, name: str) -> str:
        return (self.qa / name).read_text(encoding="utf-8")

    def write(self, name: str, text: str) -> None:
        (self.qa / name).write_text(text, encoding="utf-8")

    def edit(self, name: str, old: str, new: str) -> None:
        """Replace one text in a sample file; fails when the text is not there exactly once."""
        text = self.read(name)
        self.assertEqual(text.count(old), 1, f"{old!r} must occur once in {name}")
        self.write(name, text.replace(old, new))

    def line_of(self, name: str, needle: str) -> int:
        """The 1-based number of the first line of a sample file that contains `needle`."""
        for number, line in enumerate(self.read(name).splitlines(), 1):
            if needle in line:
                return number
        self.fail(f"{needle!r} is not in {name}")

    def replace_q1(self, block: str) -> None:
        """Replace the field lines and steps of scenario Q-1 in the plan with `block`."""
        text = self.read("plan.md")
        head = "### Q-1 Guest adds an item to the cart\n\n"
        start = text.index(head) + len(head)
        end = text.index("### Q-2 ")
        self.write("plan.md", text[:start] + block + "\n\n" + text[end:])

    def run_check(self, mode: str, *args: str, folder: Path | None = None) -> subprocess.CompletedProcess:
        return subprocess.run(
            [NODE, str(self.script), mode, str(folder or self.qa), *args], capture_output=True, text=True,
            encoding="utf-8", cwd=self.root, check=False,
        )

    def plan(self, *args: str) -> subprocess.CompletedProcess:
        return self.run_check("plan", *args)

    def report(self, *args: str, evidence: bool = False) -> subprocess.CompletedProcess:
        return self.run_check("report", *args, *(["--evidence", str(self.evidence)] if evidence else []))

    def snapshot(self) -> dict:
        return {str(p.relative_to(self.root)): (p.stat().st_size, p.stat().st_mtime_ns)
                for p in sorted(self.root.rglob("*")) if p.is_file()}

    @staticmethod
    def gaps_of(result: subprocess.CompletedProcess) -> list[tuple[str, int, str, str]]:
        found = []
        for line in result.stdout.splitlines():
            match = GAP_LINE.match(line)
            if match:
                found.append((match.group(1), int(match.group(2)), match.group(3), match.group(4)))
        return found

    def assert_gap(self, result: subprocess.CompletedProcess, kind: str, *needles: str,
                   file: str | None = None) -> list[tuple[str, int, str, str]]:
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        lines = [g for g in self.gaps_of(result) if g[2] == kind and (file is None or g[0] == file)]
        self.assertTrue(lines, f"no {kind} line in:\n{result.stdout}")
        for needle in needles:
            self.assertTrue(any(needle in g[3] for g in lines), f"{needle!r} not on a {kind} line in:\n{result.stdout}")
        return lines

    def assert_only_kinds(self, result: subprocess.CompletedProcess, *kinds: str) -> None:
        self.assertEqual({g[2] for g in self.gaps_of(result)}, set(kinds), result.stdout)

    def assert_refused(self, result: subprocess.CompletedProcess, *needles: str) -> None:
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertNotEqual(result.stderr.strip(), "")
        for needle in needles:
            self.assertIn(needle, result.stderr)


class FormatDocumentationTest(unittest.TestCase):
    """The formats are documented in the script header and in references/formats.md, and the sample follows them."""

    def setUp(self) -> None:
        self.source = SCRIPT.read_text(encoding="utf-8")
        self.header = "\n".join(line for line in self.source.splitlines()[:140] if line.startswith("//"))

    def test_script_imports_only_node_fs_path_and_process(self) -> None:
        imported = set(re.findall(r"""from\s+['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""import\(\s*['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""require\(\s*['"]([^'"]+)['"]""", self.source))
        self.assertTrue(imported, "the script imports nothing, so it reads nothing")
        self.assertLessEqual(imported, ALLOWED_IMPORTS)

    def test_script_has_no_write_or_network_call(self) -> None:
        for word in ("writeFile", "appendFile", "mkdir", "unlink", "rename", "fetch(", "http", "child_process"):
            self.assertNotIn(word, self.source)

    def test_header_names_every_gap_kind(self) -> None:
        for kind in GAP_KINDS:
            self.assertIn(f"`{kind}`", self.header)

    def test_header_names_every_column_field_result_and_risk_kind(self) -> None:
        for word in REPORT_COLUMNS + PLAN_FIELDS + FAILURE_FIELDS + RESULTS + RISK_KINDS:
            self.assertIn(word, self.header)

    def test_formats_reference_names_every_gap_kind(self) -> None:
        text = FORMATS.read_text(encoding="utf-8")
        for kind in GAP_KINDS:
            self.assertIn(f"`{kind}`", text)

    def test_formats_reference_names_the_columns_fields_and_results(self) -> None:
        text = FORMATS.read_text(encoding="utf-8")
        for word in REPORT_COLUMNS + PLAN_FIELDS + FAILURE_FIELDS + RESULTS + RISK_KINDS:
            self.assertIn(word, text)

    def test_sample_report_header_is_the_documented_columns(self) -> None:
        self.assertEqual(header_of(FIXTURE / "sample" / "report.md"), REPORT_COLUMNS)

    def test_sample_holds_every_result_and_every_plan_form(self) -> None:
        plan = (FIXTURE / "sample" / "plan.md").read_text(encoding="utf-8")
        report = (FIXTURE / "sample" / "report.md").read_text(encoding="utf-8")
        for result in RESULTS[:3]:
            self.assertIn(f"| {result} |", report)
        self.assertIn("no evidence:", report)
        self.assertIn("Traces: exploratory", plan)
        self.assertRegex(plan, r"Viewport: \d+x\d+")
        self.assertRegex(plan, r"Risk: \d+ (writes data|logs in)")


@unittest.skipIf(NODE is None, "node is not installed")
class CompleteSampleTest(CheckCase):
    """AC-2: a complete sample passes in both modes."""

    def test_plan_mode_passes_with_exit_0_and_no_gap_line(self) -> None:
        result = self.plan()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertEqual(self.gaps_of(result), [])
        self.assertIn("report-check: 4 scenarios, 0 gaps", result.stdout)

    def test_report_mode_passes_with_the_counts_in_the_summary(self) -> None:
        result = self.report()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertEqual(self.gaps_of(result), [])
        self.assertIn("report-check: 4 scenarios (2 pass, 1 fail, 1 blocked, 0 not_run), 0 gaps", result.stdout)

    def test_report_mode_with_the_evidence_folder_passes(self) -> None:
        result = self.report(evidence=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.gaps_of(result), [])

    def test_the_real_repository_sample_passes_in_place(self) -> None:
        for mode, extra in (("plan", []), ("report", ["--evidence", str(FIXTURE / "sample-evidence")])):
            result = subprocess.run([NODE, str(SCRIPT), mode, str(FIXTURE / "sample"), *extra],
                                    capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_plan_json_has_the_documented_keys(self) -> None:
        result = self.plan("--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(result.stdout)
        self.assertEqual(set(data), {"mode", "scenarios", "counts", "gaps", "notes"})
        self.assertEqual((data["mode"], data["scenarios"], data["gaps"], data["notes"]), ("plan", 4, [], []))
        self.assertIsNone(data["counts"])

    def test_report_json_has_the_counts(self) -> None:
        result = self.report("--json")
        data = json.loads(result.stdout)
        self.assertEqual(data["mode"], "report")
        self.assertEqual(data["scenarios"], 4)
        self.assertEqual(data["counts"], {"pass": 2, "fail": 1, "blocked": 1, "not_run": 0})
        self.assertEqual(data["gaps"], [])

    def test_json_gaps_carry_file_line_kind_and_message(self) -> None:
        self.edit("report.md", "| Q-1 | pass |", "| Q-1 | maybe |")
        result = self.report("--json")
        self.assertEqual(result.returncode, 1, result.stderr)
        gap = json.loads(result.stdout)["gaps"][0]
        self.assertEqual(set(gap), {"file", "line", "kind", "message"})
        self.assertEqual((gap["file"], gap["kind"]), ("report.md", "bad-result"))
        self.assertIsInstance(gap["line"], int)

    def test_a_run_writes_nothing(self) -> None:
        before = self.snapshot()
        self.plan()
        self.report(evidence=True)
        self.assertEqual(self.snapshot(), before)

    def test_a_crlf_file_and_a_byte_order_mark_are_read(self) -> None:
        for name in ("plan.md", "report.md"):
            text = self.read(name)
            (self.qa / name).write_bytes(("﻿" + text.replace("\n", "\r\n")).encode("utf-8"))
        self.assertEqual(self.report().returncode, 0)

    def test_an_unclosed_fence_hides_the_rest_without_failing(self) -> None:
        self.write("plan.md", self.read("plan.md") + "\n```\n### Q-9 hidden\n")
        self.assertEqual(self.plan().returncode, 0)


@unittest.skipIf(NODE is None, "node is not installed")
class PlanFrontMatterTest(CheckCase):
    def test_a_missing_id_is_a_front_matter_gap(self) -> None:
        self.edit("plan.md", "id: checkout-smoke\n", "")
        self.assert_gap(self.plan(), "front-matter", "id", file="plan.md")

    def test_an_id_that_is_not_a_slug_is_a_front_matter_gap(self) -> None:
        for bad in ("Checkout Smoke", "-x", "a" * 65, "../x"):
            with self.subTest(bad=bad):
                self.edit("plan.md", "id: checkout-smoke", f"id: {bad}")
                self.assert_gap(self.plan(), "front-matter", "id", file="plan.md")
                self.edit("plan.md", f"id: {bad}", "id: checkout-smoke")

    def test_a_missing_or_empty_target_is_a_front_matter_gap(self) -> None:
        self.edit("plan.md", "target: local\n", "target:\n")
        self.assert_gap(self.plan(), "front-matter", "target", file="plan.md")

    def test_a_missing_source_is_a_front_matter_gap(self) -> None:
        self.edit("plan.md", "source: docs/specs/SPEC-20261201-checkout.md\n", "")
        self.assert_gap(self.plan(), "front-matter", "source", file="plan.md")

    def test_an_approved_line_in_another_form_is_a_front_matter_gap(self) -> None:
        for bad in ("yes", "2026-12-15", "2026-13-40, by user", "2026-12-15, by Claude", "15.12.2026, by user",
                    " 2026-12-15, by user", "2026-12-15,  by user", "2026-12-15 , by user", "2026-12-15, by user ",
                    "2026-12-15, By user", "2026-12-15, by user."):
            with self.subTest(bad=bad):
                self.edit("plan.md", "approved: 2026-12-15, by user", f"approved: {bad}")
                self.assert_gap(self.plan(), "front-matter", "approved", file="plan.md")
                self.edit("plan.md", f"approved: {bad}", "approved: 2026-12-15, by user")

    def test_the_approved_key_must_be_written_exactly_as_approved(self) -> None:
        for key in ("Approved", "APPROVED", " approved", "approved ", "approved  "):
            with self.subTest(key=key):
                original = self.read("plan.md")
                self.write("plan.md", original.replace("approved: 2026-12-15", f"{key}: 2026-12-15"))
                result = self.report()
                self.assert_gap(result, "front-matter", "approved", file="plan.md")
                self.assertNotEqual(result.returncode, 0)
                self.write("plan.md", original)

    def test_an_exact_approved_line_with_the_sample_text_is_accepted(self) -> None:
        self.assertRegex(self.read("plan.md"), r"(?m)^approved: \d{4}-\d{2}-\d{2}, by user$")
        self.assertEqual(self.report().returncode, 0)

    def test_a_bad_approved_line_never_counts_as_approved(self) -> None:
        self.edit("plan.md", "approved: 2026-12-15, by user", "approved: 2026-12-15,  by user")
        result = self.report("--json")
        self.assertEqual(result.returncode, 1)
        self.assertEqual({g["kind"] for g in json.loads(result.stdout)["gaps"]}, {"front-matter"})

    def test_an_unapproved_plan_is_a_note_in_plan_mode_not_a_gap(self) -> None:
        original = self.read("plan.md")
        for label, text in (("empty", original.replace("approved: 2026-12-15, by user", "approved:")),
                            ("absent", original.replace("approved: 2026-12-15, by user\n", ""))):
            with self.subTest(case=label):
                self.write("plan.md", text)
                result = self.plan("--json")
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                data = json.loads(result.stdout)
                self.assertEqual(data["gaps"], [])
                self.assertEqual(len(data["notes"]), 1)
                self.assertIn("not approved", data["notes"][0])
                self.assertIn("not approved", self.plan().stdout)

    def test_an_unapproved_plan_is_a_gap_in_report_mode(self) -> None:
        self.edit("plan.md", "approved: 2026-12-15, by user\n", "")
        lines = self.assert_gap(self.report(), "unapproved", "approved", file="plan.md")
        self.assertEqual(len(lines), 1)
        self.assert_only_kinds(self.report(), "unapproved")

    def test_an_empty_approved_value_is_a_gap_in_report_mode(self) -> None:
        self.edit("plan.md", "approved: 2026-12-15, by user", "approved:")
        self.assert_gap(self.report(), "unapproved", file="plan.md")


@unittest.skipIf(NODE is None, "node is not installed")
class PlanScenarioTest(CheckCase):
    def test_no_scenario_is_a_gap(self) -> None:
        text = self.read("plan.md")
        self.write("plan.md", text[:text.index("### Q-1 ")])
        result = self.plan()
        self.assert_gap(result, "no-scenarios", file="plan.md")
        self.assert_only_kinds(result, "no-scenarios")

    def test_a_duplicate_scenario_id_is_a_gap_on_the_second_heading(self) -> None:
        self.edit("plan.md", "### Q-2 Guest places an order", "### Q-1 Guest places an order")
        lines = self.assert_gap(self.plan(), "duplicate-id", "Q-1", file="plan.md")
        self.assertEqual(len(lines), 1)
        self.assertGreater(lines[0][1], 12)

    def test_a_heading_in_another_form_is_a_gap(self) -> None:
        for bad in ("### Q-0 Zero", "### Q-01 Padded", "### Q-1", "### Q-x Letters", "### Q-1.5 Dotted"):
            with self.subTest(bad=bad):
                original = self.read("plan.md")
                self.edit("plan.md", "### Q-4 Look around the catalog", bad)
                self.assert_gap(self.plan(), "bad-heading", file="plan.md")
                self.write("plan.md", original)

    def test_a_heading_that_looks_like_a_scenario_heading_is_a_gap_in_any_case(self) -> None:
        for bad in ("### q-4 Lower case", "### Q 4 Spaced", "### Q-x Letters", "### q - 4 Spaced dash", "### Q-",
                    "### Q-4Foo", "### Q -4 Dash", "### Q4 Look around", "### q4 lower"):
            with self.subTest(bad=bad):
                original = self.read("plan.md")
                self.edit("plan.md", "### Q-4 Look around the catalog", bad)
                result = self.plan()
                self.assert_gap(result, "bad-heading", file="plan.md")
                self.assertEqual(json.loads(self.plan("--json").stdout)["scenarios"], 3)
                self.write("plan.md", original)

    def test_a_heading_that_only_starts_with_q_is_free_text(self) -> None:
        self.write("plan.md", self.read("plan.md") + "\n### Quick notes\n\n### Q and A later\n\nText.\n")
        result = self.plan("--json")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(json.loads(result.stdout)["scenarios"], 4)

    def test_a_heading_inside_fenced_code_is_not_a_scenario(self) -> None:
        self.write("plan.md", self.read("plan.md") + "\n```\n### Q-9 shown as an example\nTraces: AC-9\n```\n")
        result = self.plan("--json")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(json.loads(result.stdout)["scenarios"], 4)

    def test_every_missing_field_is_a_gap_on_the_scenario_heading(self) -> None:
        cases = {
            "Traces": scenario_block(traces=None), "Target": scenario_block(target=None),
            "Viewport": scenario_block(viewport=None), "Risk": scenario_block(risk=None),
            "Steps": scenario_block(steps=None), "Expected": scenario_block(expected=None),
        }
        for label, block in cases.items():
            with self.subTest(field=label):
                self.replace_q1(block)
                result = self.plan()
                lines = self.assert_gap(result, "missing-field", label, file="plan.md")
                self.assertEqual(len(lines), 1)
                self.assertEqual(lines[0][1], 12)
                self.assert_only_kinds(result, "missing-field")

    def test_a_repeated_field_is_a_gap_on_the_second_line(self) -> None:
        for label in ("Traces", "Target", "Viewport", "Risk", "Expected"):
            with self.subTest(field=label):
                block = scenario_block()
                line = next(x for x in block.splitlines() if x.startswith(label + ":"))
                self.replace_q1(block.replace(line, line + "\n" + line))
                lines = self.assert_gap(self.plan(), "repeated-field", label, file="plan.md")
                self.assertEqual(len(lines), 1)

    def test_a_repeated_steps_field_is_a_gap(self) -> None:
        self.replace_q1(scenario_block().replace("Expected:", "Steps:\n1. Again.\n\nExpected:"))
        self.assert_gap(self.plan(), "repeated-field", "Steps", file="plan.md")

    def test_fields_in_another_order_are_a_gap(self) -> None:
        self.replace_q1(
            "Target: local\nTraces: AC-1\nViewport: desktop\nRisk: none\n\nSteps:\n1. Open it.\n\nExpected: ok")
        result = self.plan()
        self.assert_gap(result, "field-order", "Target", file="plan.md")
        self.assert_only_kinds(result, "field-order")

    def test_field_labels_are_read_in_any_case(self) -> None:
        self.replace_q1(
            "TRACES: AC-1\ntarget: local\nViewport: desktop\nRISK: none\n\nsteps:\n1. Open it.\n\nexpected: ok")
        self.assertEqual(self.plan().returncode, 0)

    def test_an_empty_field_is_a_gap(self) -> None:
        cases = {
            "Traces": scenario_block(traces=""), "Target": scenario_block(target=""),
            "Viewport": scenario_block(viewport=""), "Risk": scenario_block(risk=""),
            "Expected": scenario_block(expected=""),
        }
        for label, block in cases.items():
            with self.subTest(field=label):
                self.replace_q1(block)
                self.assert_gap(self.plan(), "empty-field", label, file="plan.md")

    def test_expected_text_may_follow_on_the_next_lines(self) -> None:
        self.replace_q1(scenario_block(expected="").rstrip() + "\nThe cart badge shows 1.\nThe page lists it.")
        self.assertEqual(self.plan().returncode, 0)

    def test_traces_take_ids_or_the_word_exploratory(self) -> None:
        for good in ("AC-1", "AC-1, AC-2", "REQ-2,SFR-001", "R-12", "exploratory"):
            with self.subTest(good=good):
                self.replace_q1(scenario_block(traces=good))
                self.assertEqual(self.plan().returncode, 0)
        for bad in ("AC1", "AC-1 AC-2", "exploratory, AC-1", "AC-1,", "see the spec", "-1", "AC--1"):
            with self.subTest(bad=bad):
                self.replace_q1(scenario_block(traces=bad))
                self.assert_gap(self.plan(), "bad-field-value", "Traces", file="plan.md")

    def test_target_is_one_name(self) -> None:
        for bad in ("two words", "-x", "a/b", "x" * 65):
            with self.subTest(bad=bad):
                self.replace_q1(scenario_block(target=bad))
                self.assert_gap(self.plan(), "bad-field-value", "Target", file="plan.md")

    def test_viewport_is_desktop_mobile_or_width_x_height(self) -> None:
        for good in ("desktop", "mobile", "390x844", "1280x800"):
            with self.subTest(good=good):
                self.replace_q1(scenario_block(viewport=good))
                self.assertEqual(self.plan().returncode, 0)
        for bad in ("tablet", "390 x 844", "390x", "x844", "0x0", "390*844", "Desktop2"):
            with self.subTest(bad=bad):
                self.replace_q1(scenario_block(viewport=bad))
                self.assert_gap(self.plan(), "bad-field-value", "Viewport", file="plan.md")

    def test_risk_takes_none_or_step_and_kind_pairs(self) -> None:
        steps = "1. a\n2. b\n3. c\n4. d"
        for good in ("none", "1 writes data", "2 sends message, 3 pays", "4 deletes, 4 logs in", "1 logs in"):
            with self.subTest(good=good):
                self.replace_q1(scenario_block(risk=good, steps=steps))
                self.assertEqual(self.plan().returncode, 0)
        for bad in ("maybe", "writes data", "1 writes", "1 writes data and pays", "x pays", "1 pays,", "none, 1 pays"):
            with self.subTest(bad=bad):
                self.replace_q1(scenario_block(risk=bad, steps=steps))
                self.assert_gap(self.plan(), "bad-field-value", "Risk", file="plan.md")

    def test_a_risk_step_that_is_not_a_step_is_a_gap(self) -> None:
        for bad in ("3 pays", "0 pays", "9 deletes, 1 writes data"):
            with self.subTest(bad=bad):
                self.replace_q1(scenario_block(risk=bad, steps="1. a\n2. b"))
                result = self.plan()
                self.assert_gap(result, "risk-step", file="plan.md")
                self.assert_only_kinds(result, "risk-step")

    def test_steps_must_be_a_numbered_list_from_1(self) -> None:
        cases = {
            "none": scenario_block(steps=""),
            "bullets": scenario_block(steps="- one\n- two"),
            "from 2": scenario_block(steps="2. one\n3. two"),
            "gap": scenario_block(steps="1. one\n3. two"),
            "repeat": scenario_block(steps="1. one\n1. two"),
            "prose": scenario_block(steps="Open the page and click."),
            "on the label line": scenario_block().replace("Steps:", "Steps: 1. open it"),
        }
        for label, block in cases.items():
            with self.subTest(case=label):
                self.replace_q1(block)
                self.assert_gap(self.plan(), "bad-steps", file="plan.md")

    def test_text_between_the_steps_that_is_not_an_item_is_a_gap_of_its_own(self) -> None:
        self.replace_q1(scenario_block(steps="1. one\nstray text\n2. two"))
        result = self.plan()
        lines = self.assert_gap(result, "bad-steps", "stray text", file="plan.md")
        self.assertEqual(len(lines), 1)
        self.assert_only_kinds(result, "bad-steps")

    def test_kind_is_optional_and_takes_flow_or_debug(self) -> None:
        for good in (None, "flow", "debug"):
            with self.subTest(good=good):
                self.replace_q1(scenario_block(kind=good))
                result = self.plan()
                self.assertEqual(result.returncode, 0, result.stdout)

    def test_a_kind_line_without_the_field_is_not_a_missing_field(self) -> None:
        self.replace_q1(scenario_block(kind=None))
        self.assertNotIn("Kind", self.plan().stdout)

    def test_a_kind_value_in_another_form_is_a_gap(self) -> None:
        for bad in ("Flow", "DEBUG", "e2e", "debug, flow", "debug flow", "flow."):
            with self.subTest(bad=bad):
                self.replace_q1(scenario_block(kind=bad))
                result = self.plan()
                self.assert_gap(result, "bad-field-value", "Kind", file="plan.md")
                self.assert_only_kinds(result, "bad-field-value")

    def test_an_empty_kind_is_a_gap(self) -> None:
        self.replace_q1(scenario_block(kind=""))
        self.assert_gap(self.plan(), "empty-field", "Kind", file="plan.md")

    def test_a_repeated_kind_is_a_gap_on_the_second_line(self) -> None:
        self.replace_q1(scenario_block(kind="debug").replace("Kind: debug", "Kind: debug\nKind: flow"))
        lines = self.assert_gap(self.plan(), "repeated-field", "Kind", file="plan.md")
        self.assertEqual(len(lines), 1)

    def test_kind_out_of_order_is_a_gap(self) -> None:
        after_risk = "Traces: AC-1\nTarget: local\nViewport: desktop\nRisk: none\nKind: debug"
        before_traces = "Kind: debug\nTraces: AC-1\nTarget: local\nViewport: desktop\nRisk: none"
        before_viewport = "Traces: AC-1\nTarget: local\nKind: debug\nViewport: desktop\nRisk: none"
        for label, head in (("after Risk", after_risk), ("before Traces", before_traces),
                            ("before Viewport", before_viewport)):
            with self.subTest(case=label):
                self.replace_q1(head + "\n\nSteps:\n1. Open it.\n\nExpected: ok")
                result = self.plan()
                self.assert_gap(result, "field-order", file="plan.md")
                self.assert_only_kinds(result, "field-order")

    def test_kind_sits_between_viewport_and_risk(self) -> None:
        self.replace_q1("Traces: AC-1\nTarget: local\nViewport: desktop\nkind: debug\nRisk: none\n\nSteps:\n"
                        "1. Open it.\n\nExpected: ok")
        self.assertEqual(self.plan().returncode, 0)

    def test_a_debug_step_may_hold_a_script_in_an_inline_code_span(self) -> None:
        steps = ("1. Open `/cart`.\n"
                 "2. Run `js: document.querySelectorAll('.item').length` and note the number.\n"
                 "3. Run ``js: window.__errors.length`` and `js: location.pathname`.\n"
                 "4. Click it.")
        self.replace_q1(scenario_block(kind="debug", steps=steps))
        result = self.plan("--json")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(json.loads(result.stdout)["scenarios"], 4)

    def test_a_fenced_block_in_the_steps_that_holds_a_script_is_a_gap(self) -> None:
        forms = ("```js\n   js: window.__errors\n   ```", "```javascript\n   window.__errors\n   ```",
                 "```JS\n   x\n   ```", "```js title=\"x\"\n   x\n   ```", "~~~js\n   x\n   ~~~",
                 "```\n   js: window.__errors\n   ```", "```text\n   js: window.__errors\n   ```",
                 "```{.js}\n   x\n   ```")
        for kind in ("debug", "flow", None):
            for form in forms:
                with self.subTest(kind=kind, form=form):
                    steps = f"1. Open `/cart`.\n2. Run this in the page:\n   {form}\n3. Click it."
                    self.replace_q1(scenario_block(kind=kind, steps=steps))
                    result = self.plan()
                    lines = self.assert_gap(result, "bad-script-form", "js:", file="plan.md")
                    self.assertEqual(len(lines), 1)
                    self.assertEqual(lines[0][1], self.line_of("plan.md", "   " + form.split("\n")[0]))
                    self.assert_only_kinds(result, "bad-script-form")

    def test_a_fenced_block_in_the_steps_that_holds_no_script_is_fine(self) -> None:
        forms = ("```text\n   Expected: not a field\n   ### Q-9 not a scenario\n   ```",
                 "```json\n   {\"js\": 1}\n   ```", "```\n   some js: text here\n   ```", "~~~\n   x\n   ~~~")
        for form in forms:
            with self.subTest(form=form):
                steps = f"1. Open `/cart`.\n2. Type this:\n   {form}\n3. Click it."
                self.replace_q1(scenario_block(kind="debug", steps=steps))
                result = self.plan("--json")
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertEqual(json.loads(result.stdout)["scenarios"], 4)

    def test_a_js_fenced_block_outside_the_steps_is_not_read_as_a_script_form_gap(self) -> None:
        self.replace_q1(scenario_block(kind="debug", expected="It works.\n```js\nwindow.x\n```"))
        self.assertEqual(self.plan().returncode, 0)
        self.write("plan.md", self.read("plan.md").replace("Four scenarios", "```js\njs: x\n```\nFour scenarios"))
        self.assertEqual(self.plan().returncode, 0)

    def test_a_steps_label_under_a_free_heading_is_not_a_scenario_steps_field(self) -> None:
        text = self.read("plan.md") + "\n### Notes\n\nSteps:\n```js\nx\n```\n\n## Other\n\nSteps:\n```js\ny\n```\n"
        self.write("plan.md", text)
        self.assertEqual(self.plan().returncode, 0)

    def test_a_fence_with_an_info_string_inside_a_fence_does_not_close_it(self) -> None:
        self.write("plan.md", self.read("plan.md") + "\n```\n```js\n### Q-9 hidden\n```\n")
        result = self.plan("--json")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(json.loads(result.stdout)["scenarios"], 4)

    def test_a_script_fenced_block_in_a_later_scenario_is_named_by_its_scenario(self) -> None:
        self.edit("plan.md", "1. Open `/cart` with one item in it.", "1. Open it.\n   ```js\n   x\n   ```")
        lines = self.assert_gap(self.plan(), "bad-script-form", "Q-2", file="plan.md")
        self.assertEqual(len(lines), 1)

    def test_an_inline_script_outside_a_debug_scenario_is_a_gap(self) -> None:
        steps = "1. Open `/cart`.\n2. Run `js: window.__errors.length`.\n3. Run `js: location.href`."
        for kind in (None, "flow", "Debug", "x"):
            with self.subTest(kind=kind):
                self.replace_q1(scenario_block(kind=kind, steps=steps))
                lines = self.assert_gap(self.plan(), "script-outside-debug", "Q-1", file="plan.md")
                self.assertEqual(len(lines), 1)
                self.assertEqual(lines[0][1], self.line_of("plan.md", "`js: window.__errors.length`"))

    def test_an_inline_script_in_the_expected_text_of_a_flow_scenario_is_a_gap(self) -> None:
        self.replace_q1(scenario_block(expected="The count in `js: document.title` is 1."))
        self.assert_gap(self.plan(), "script-outside-debug", file="plan.md")

    def test_a_code_span_that_only_looks_like_a_script_is_fine_in_a_flow_scenario(self) -> None:
        steps = "1. Open `/cart`.\n2. Click `js` and `js :` and `javascript: void(0)` and `Add js: later`."
        self.replace_q1(scenario_block(steps=steps))
        self.assertEqual(self.plan().returncode, 0)

    def test_a_script_outside_a_debug_scenario_is_a_gap_in_report_mode_too(self) -> None:
        self.edit("plan.md", "2. Click \"Add to cart\".", "2. Run `js: window.x`.")
        self.assert_gap(self.report(), "script-outside-debug", file="plan.md")

    def test_a_step_that_is_only_a_script_line_is_still_a_numbered_item(self) -> None:
        self.replace_q1(scenario_block(kind="debug", steps="1. `js: location.pathname`\n2. `js: document.title`"))
        self.assertEqual(self.plan().returncode, 0)

    def test_a_step_script_with_colons_and_labels_is_not_read_as_a_field(self) -> None:
        self.replace_q1(scenario_block(kind="debug", steps="1. Run `js: ({Traces: 1, Kind: 'x'}).Kind`."))
        self.assertEqual(self.plan().returncode, 0)

    def test_a_step_may_run_over_indented_lines_and_use_a_paren(self) -> None:
        self.replace_q1(scenario_block(steps="1) Open the page,\n   then wait.\n2) Click it."))
        self.assertEqual(self.plan().returncode, 0)

    def test_many_gaps_are_all_reported_in_one_run(self) -> None:
        self.replace_q1(scenario_block(traces="x y", viewport=None, risk="9 pays"))
        self.edit("plan.md", "### Q-3 Member signs in and sees past orders", "### Q-2 Member signs in")
        result = self.plan()
        kinds = {g[2] for g in self.gaps_of(result)}
        self.assertLessEqual({"bad-field-value", "missing-field", "risk-step", "duplicate-id"}, kinds)
        self.assertIn(f"{len(self.gaps_of(result))} gaps", result.stdout)

    def test_gap_lines_are_sorted_by_line(self) -> None:
        self.replace_q1(scenario_block(traces="x y", viewport=None))
        self.edit("plan.md", "Traces: AC-3", "Traces: nope")
        lines = [g[1] for g in self.gaps_of(self.plan())]
        self.assertEqual(lines, sorted(lines))
        self.assertGreater(len(lines), 2)


@unittest.skipIf(NODE is None, "node is not installed")
class ReportFrontMatterTest(CheckCase):
    def test_a_plan_line_other_than_plan_md_is_a_gap(self) -> None:
        self.edit("report.md", "plan: plan.md", "plan: other.md")
        self.assert_gap(self.report(), "front-matter", "plan", file="report.md")

    def test_a_missing_plan_line_is_a_gap(self) -> None:
        self.edit("report.md", "plan: plan.md\n", "")
        self.assert_gap(self.report(), "front-matter", "plan", file="report.md")

    def test_a_run_date_that_is_not_a_date_is_a_gap(self) -> None:
        for bad in ("today", "2026-02-30", "15/12/2026", ""):
            with self.subTest(bad=bad):
                self.edit("report.md", "run: 2026-12-15", f"run: {bad}")
                self.assert_gap(self.report(), "front-matter", "run", file="report.md")
                self.edit("report.md", f"run: {bad}", "run: 2026-12-15")

    def test_empty_tools_is_a_gap(self) -> None:
        self.edit("report.md", "tools: agent-browser (aside skipped: not running)", "tools:")
        self.assert_gap(self.report(), "front-matter", "tools", file="report.md")

    def test_plan_mode_does_not_read_the_report(self) -> None:
        (self.qa / "report.md").unlink()
        self.assertEqual(self.plan().returncode, 0)


@unittest.skipIf(NODE is None, "node is not installed")
class ReportRowTest(CheckCase):
    def test_a_plan_scenario_with_no_row_is_a_gap_naming_it(self) -> None:
        self.edit("report.md", Q4_ROW, "")
        result = self.report()
        lines = self.assert_gap(result, "missing-row", "Q-4", file="report.md")
        self.assertEqual(len(lines), 1)
        self.assert_only_kinds(result, "missing-row")

    def test_a_row_for_an_unknown_scenario_is_a_gap_on_its_line(self) -> None:
        self.edit("report.md", "| Q-3 | blocked |", "| Q-9 | blocked |")
        result = self.report()
        lines = self.assert_gap(result, "unknown-scenario", "Q-9", file="report.md")
        self.assertEqual(len(lines), 1)
        self.assert_gap(result, "missing-row", "Q-3", file="report.md")

    def test_a_scenario_cell_that_is_not_an_id_is_an_unknown_scenario(self) -> None:
        self.edit("report.md", "| Q-3 | blocked |", "| login | blocked |")
        self.assert_gap(self.report(), "unknown-scenario", "login", file="report.md")

    def test_a_repeated_row_is_a_gap_on_the_second_row(self) -> None:
        row = "| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |\n"
        self.edit("report.md", row, row + row)
        result = self.report()
        lines = self.assert_gap(result, "repeated-row", "Q-1", file="report.md")
        self.assertEqual(len(lines), 1)
        self.assert_only_kinds(result, "repeated-row")

    def test_a_result_outside_the_four_is_a_gap(self) -> None:
        for bad in ("Pass", "ok", "passed", "skipped", "not run", ""):
            with self.subTest(bad=bad):
                self.edit("report.md", "| Q-1 | pass |", f"| Q-1 | {bad} |")
                self.assert_gap(self.report(), "bad-result", file="report.md")
                self.edit("report.md", f"| Q-1 | {bad} |", "| Q-1 | pass |")

    def test_a_pass_or_fail_row_without_a_tool_is_a_gap(self) -> None:
        self.edit("report.md", "| Q-1 | pass | agent-browser |", "| Q-1 | pass | |")
        self.assert_gap(self.report(), "missing-tool", "Q-1", file="report.md")
        self.edit("report.md", "| Q-1 | pass | |", "| Q-1 | pass | agent-browser |")
        self.edit("report.md", "| Q-2 | fail | agent-browser |", "| Q-2 | fail | |")
        self.assert_gap(self.report(), "missing-tool", "Q-2", file="report.md")

    def test_a_blocked_row_needs_no_tool(self) -> None:
        self.assertEqual(self.report().returncode, 0)

    def test_a_pass_without_evidence_or_a_reason_is_a_gap(self) -> None:
        self.edit("report.md", "| Q-1-expected.png | |", "| | |")
        result = self.report()
        self.assert_gap(result, "pass-no-evidence", "Q-1", file="report.md")
        self.assert_only_kinds(result, "pass-no-evidence")

    def test_a_pass_with_a_note_that_is_not_a_no_evidence_reason_is_a_gap(self) -> None:
        for note in ("looked fine", "no evidence:", "no evidence:   ", "evidence: none"):
            with self.subTest(note=note):
                self.edit("report.md", "| Q-1-expected.png | |", f"| | {note} |")
                self.assert_gap(self.report(), "pass-no-evidence", file="report.md")
                self.edit("report.md", f"| | {note} |", "| Q-1-expected.png | |")

    def test_a_pass_with_a_no_evidence_reason_passes_in_any_case(self) -> None:
        self.edit("report.md", "| Q-1-expected.png | |", "| | No Evidence: the page has nothing to show |")
        self.assertEqual(self.report().returncode, 0)

    def test_blocked_and_not_run_need_a_reason_in_the_note(self) -> None:
        self.edit("report.md", "| the sign-in needs the user to type the password |", "| |")
        self.assert_gap(self.report(), "missing-note", "Q-3", file="report.md")
        self.edit("report.md", "| Q-3 | blocked | | | | |", "| Q-3 | not_run | | | | |")
        self.assert_gap(self.report(), "missing-note", "Q-3", file="report.md")
        self.edit("report.md", "| Q-3 | not_run | | | | |", "| Q-3 | not_run | | | | the server was down |")
        self.assertEqual(self.report().returncode, 0)

    def test_a_fail_without_evidence_is_a_gap(self) -> None:
        self.edit("report.md", "| Q-2-fail.png, Q-2-console.txt |", "| |")
        self.assert_gap(self.report(), "fail-no-evidence", "Q-2", file="report.md")

    def test_evidence_names_follow_the_name_rule(self) -> None:
        bad_names = ("../x.png", "a b.png", "x.exe", "x", ".hidden.png", "dir/x.png", "a..b.png", "x.png.",
                     "-x.png", "a" * 100 + ".png", "x.PNG.sh")
        for bad in bad_names:
            with self.subTest(bad=bad):
                self.edit("report.md", "| Q-1-expected.png | |", f"| {bad} | |")
                self.assert_gap(self.report(), "bad-evidence-name", file="report.md")
                self.edit("report.md", f"| {bad} | |", "| Q-1-expected.png | |")

    def test_every_allowed_extension_is_accepted(self) -> None:
        names = ", ".join(f"e.{ext}" for ext in ("png", "jpg", "jpeg", "webp", "txt", "json", "log", "PNG"))
        self.edit("report.md", "| Q-1-expected.png | |", f"| {names} | |")
        self.assertEqual(self.report().returncode, 0)

    def test_an_empty_item_in_the_evidence_cell_is_a_gap(self) -> None:
        self.edit("report.md", "| Q-1-expected.png | |", "| Q-1-expected.png,, a.png | |")
        self.assert_gap(self.report(), "bad-evidence-name", file="report.md")

    def test_the_same_evidence_name_twice_in_one_cell_is_a_gap(self) -> None:
        self.edit("report.md", "| Q-1-expected.png | |", "| Q-1-expected.png, Q-1-expected.png | |")
        self.assert_gap(self.report(), "bad-evidence-name", "twice", file="report.md")

    def test_each_row_bad_result_still_counts_the_others(self) -> None:
        self.edit("report.md", "| Q-1 | pass |", "| Q-1 | maybe |")
        self.assertIn("(1 pass, 1 fail, 1 blocked, 0 not_run)", self.report().stdout)


@unittest.skipIf(NODE is None, "node is not installed")
class ReportFailureSectionTest(CheckCase):
    def test_a_fail_without_a_failure_section_is_a_gap(self) -> None:
        text = self.read("report.md")
        start = text.index("## Failures")
        end = text.index("## Bug candidates")
        self.write("report.md", text[:start] + text[end:])
        result = self.report()
        self.assert_gap(result, "missing-failure-section", "Q-2", file="report.md")
        self.assert_only_kinds(result, "missing-failure-section")

    def test_a_failure_section_for_a_row_that_is_not_a_fail_is_a_gap(self) -> None:
        self.edit("report.md", "| Q-1 | pass |", "| Q-1 | fail |")
        self.assert_gap(self.report(), "missing-failure-section", "Q-1", file="report.md")
        self.edit("report.md", "| Q-2 | fail |", "| Q-2 | pass |")
        self.assert_gap(self.report(), "stray-failure", "Q-2", file="report.md")

    def test_a_failure_section_for_an_unknown_scenario_is_a_stray_failure(self) -> None:
        self.edit("report.md", "### Q-2 Guest places an order", "### Q-8 Guest places an order")
        result = self.report()
        self.assert_gap(result, "stray-failure", "Q-8", file="report.md")
        self.assert_gap(result, "missing-failure-section", "Q-2", file="report.md")

    def test_a_failure_heading_that_looks_like_a_scenario_heading_is_a_gap_in_any_case(self) -> None:
        for bad in ("### q-2 Guest places an order", "### Q 2 Guest places an order", "### Q-x Guest",
                    "### Q-02 Guest places an order", "### Q-2", "### Q2 Guest places an order", "### q2 lower"):
            with self.subTest(bad=bad):
                original = self.read("report.md")
                self.edit("report.md", "### Q-2 Guest places an order", bad)
                result = self.report()
                self.assert_gap(result, "bad-heading", file="report.md")
                self.assert_gap(result, "missing-failure-section", "Q-2", file="report.md")
                self.write("report.md", original)

    def test_a_failure_heading_that_only_starts_with_q_is_free_text(self) -> None:
        self.edit("report.md", "Severity: major\n", "Severity: major\n\n### Quick note\n\nText.\n")
        self.assertEqual(self.report().returncode, 0)

    def test_two_failure_sections_for_one_scenario_are_a_gap(self) -> None:
        text = self.read("report.md")
        start = text.index("### Q-2 ")
        end = text.index("## Bug candidates")
        self.write("report.md", text[:end] + text[start:end] + text[end:])
        lines = self.assert_gap(self.report(), "duplicate-id", "Q-2", file="report.md")
        self.assertEqual(len(lines), 1)

    def test_a_missing_failure_field_is_a_gap_on_the_section_heading(self) -> None:
        for label in FAILURE_FIELDS:
            with self.subTest(field=label):
                text = self.read("report.md")
                kept = [x for x in text.splitlines(keepends=True) if not x.startswith(label + ":")]
                self.assertEqual(len(kept), len(text.splitlines()) - 1, label)
                self.write("report.md", "".join(kept))
                result = self.report()
                lines = self.assert_gap(result, "missing-field", label, file="report.md")
                self.assertEqual(len(lines), 1)
                self.write("report.md", text)

    def test_a_failure_field_given_twice_is_a_gap(self) -> None:
        self.edit("report.md", "Severity: major\n", "Severity: major\nSeverity: minor\n")
        self.assert_gap(self.report(), "repeated-field", "Severity", file="report.md")

    def test_an_empty_failure_field_is_a_gap(self) -> None:
        for label in ("Expected", "Actual", "Evidence", "Severity"):
            with self.subTest(field=label):
                text = self.read("report.md")
                self.write("report.md", re.sub(rf"(?m)^{label}:.*$", f"{label}:", text))
                self.assert_gap(self.report(), "empty-field", label, file="report.md")
                self.write("report.md", text)

    def test_severity_is_critical_major_or_minor(self) -> None:
        for good in ("critical", "major", "minor"):
            with self.subTest(good=good):
                self.edit("report.md", "Severity: major", f"Severity: {good}")
                self.assertEqual(self.report().returncode, 0)
                self.edit("report.md", f"Severity: {good}", "Severity: major")
        for bad in ("high", "Major", "blocker", "major, minor"):
            with self.subTest(bad=bad):
                self.edit("report.md", "Severity: major", f"Severity: {bad}")
                self.assert_gap(self.report(), "bad-field-value", "Severity", file="report.md")
                self.edit("report.md", f"Severity: {bad}", "Severity: major")

    def test_steps_to_reproduce_must_be_a_numbered_list(self) -> None:
        text = self.read("report.md")
        for label, steps in (("empty", ""), ("bullets", "- one\n- two"), ("from 2", "2. one\n3. two")):
            with self.subTest(case=label):
                self.write("report.md", re.sub(r"(?s)(Steps to reproduce:\n).*?(\n\nExpected: The order)",
                                               lambda m, s=steps: m.group(1) + s + m.group(2), text))
                self.assert_gap(self.report(), "bad-steps", file="report.md")

    def test_failure_evidence_names_must_be_in_the_row_cell(self) -> None:
        self.edit("report.md", "Evidence: Q-2-fail.png, Q-2-console.txt", "Evidence: Q-2-fail.png, Q-2-other.png")
        result = self.report()
        self.assert_gap(result, "failure-evidence", "Q-2-other.png", file="report.md")
        self.assert_only_kinds(result, "failure-evidence")

    def test_failure_evidence_may_name_a_part_of_the_row_cell(self) -> None:
        self.edit("report.md", "Evidence: Q-2-fail.png, Q-2-console.txt", "Evidence: Q-2-fail.png")
        self.assertEqual(self.report().returncode, 0)

    def test_failure_text_may_run_over_several_lines(self) -> None:
        self.edit("report.md", "Actual: The button does nothing",
                  "Actual: The button does nothing\nand then the page stays")
        self.assertEqual(self.report().returncode, 0)

    def test_a_fail_row_needs_a_bug_candidate_line(self) -> None:
        self.edit("report.md", "- Q-2 [AC-3] The order button does nothing on a 390px screen.\n", "")
        result = self.report()
        self.assert_gap(result, "missing-bug-candidate", "Q-2", file="report.md")
        self.assert_only_kinds(result, "missing-bug-candidate")

    def test_a_bug_candidate_line_for_a_row_that_did_not_fail_is_a_gap(self) -> None:
        self.edit("report.md", "- Q-2 [AC-3]", "- Q-1 [AC-1] x\n- Q-2 [AC-3]")
        self.assert_gap(self.report(), "stray-bug-candidate", "Q-1", file="report.md")

    def test_a_bug_candidate_must_start_with_the_id_and_a_space(self) -> None:
        self.edit("report.md", "- Q-2 [AC-3]", "- Q-22 [AC-3]")
        result = self.report()
        self.assert_gap(result, "missing-bug-candidate", "Q-2", file="report.md")
        self.assert_gap(result, "stray-bug-candidate", "Q-22", file="report.md")

    def test_a_bug_candidate_must_carry_the_trace_ids_of_its_scenario(self) -> None:
        bad_lines = ("- Q-2 [AC-9] The button does nothing.", "- Q-2 The button does nothing.", "- Q-2 [] The button.",
                     "- Q-2 [AC-3, AC-4] The button.", "- Q-2 [exploratory] The button.", "- Q-2 AC-3 The button.",
                     "- Q-2 [AC-3]", "- Q-2 [AC-3 The button.")
        for bad in bad_lines:
            with self.subTest(bad=bad):
                original = self.read("report.md")
                self.edit("report.md", "- Q-2 [AC-3] The order button does nothing on a 390px screen.", bad)
                result = self.report()
                self.assert_gap(result, "bad-bug-candidate", "Q-2", file="report.md")
                self.assert_only_kinds(result, "bad-bug-candidate")
                self.write("report.md", original)

    def test_the_ids_in_a_bug_candidate_are_compared_as_a_set(self) -> None:
        self.edit("plan.md", "Traces: AC-3", "Traces: AC-3, AC-5")
        for good in ("[AC-5, AC-3]", "[AC-3,AC-5]", "[ AC-3 , AC-5 ]"):
            with self.subTest(good=good):
                original = self.read("report.md")
                self.edit("report.md", "[AC-3]", good)
                self.assertEqual(self.report().returncode, 0)
                self.write("report.md", original)
        self.assert_gap(self.report(), "bad-bug-candidate", "Q-2", file="report.md")

    def test_an_exploratory_scenario_takes_the_word_exploratory_in_its_bug_candidate(self) -> None:
        self.edit("report.md", Q4_ROW, "| Q-4 | fail | agent-browser | desktop | Q-4-fail.png | |\n")
        section = ("\n### Q-4 Look around the catalog\n\nSteps to reproduce:\n1. Open `/products`.\n\n"
                   "Expected: No error.\nActual: An error page.\nEvidence: Q-4-fail.png\nSeverity: minor\n")
        text = self.read("report.md").replace("\n## Bug candidates", section + "\n## Bug candidates")
        self.write("report.md", text + "- Q-4 [exploratory] The filter shows an error page.\n")
        self.assertEqual(self.report().returncode, 0)
        self.write("report.md", text + "- Q-4 [AC-1] The filter shows an error page.\n")
        self.assert_gap(self.report(), "bad-bug-candidate", "Q-4", file="report.md")

    def test_a_second_bug_candidate_line_for_one_scenario_is_a_gap(self) -> None:
        line = "- Q-2 [AC-3] The order button does nothing on a 390px screen.\n"
        self.edit("report.md", line, line + "- Q-2 [AC-3] Another thing.\n")
        result = self.report()
        lines = self.assert_gap(result, "repeated-bug-candidate", "Q-2", file="report.md")
        self.assertEqual(len(lines), 1)
        self.assert_only_kinds(result, "repeated-bug-candidate")

    def test_a_star_bullet_is_a_bug_candidate_too(self) -> None:
        self.edit("report.md", "- Q-2 [AC-3]", "* Q-2 [AC-3]")
        self.assertEqual(self.report().returncode, 0)

    def test_a_report_with_no_fail_needs_no_failure_or_bug_sections(self) -> None:
        text = self.read("report.md")
        text = text[:text.index("## Failures")]
        fail_row = ("| Q-2 | fail | agent-browser | mobile | Q-2-fail.png, Q-2-console.txt "
                    "| retried once after a timeout |")
        text = text.replace(fail_row, "| Q-2 | pass | agent-browser | mobile | Q-2-fail.png | |")
        self.write("report.md", text)
        self.assertEqual(self.report().returncode, 0)

    def test_failure_text_in_fenced_code_is_ignored(self) -> None:
        self.write("report.md", self.read("report.md") + "\n```\n### Q-7 example\nSeverity: huge\n- Q-7 x\n```\n")
        self.assertEqual(self.report().returncode, 0)


@unittest.skipIf(NODE is None, "node is not installed")
class ReportPlanAgreementTest(CheckCase):
    def test_plan_gaps_show_in_report_mode_under_plan_md(self) -> None:
        self.edit("plan.md", "Traces: AC-3", "Traces: nope")
        self.assert_gap(self.report(), "bad-field-value", "Traces", file="plan.md")

    def test_a_plan_with_a_bad_heading_still_lets_the_report_be_checked(self) -> None:
        self.edit("plan.md", "### Q-4 Look around the catalog", "### Q-04 Look around the catalog")
        result = self.report()
        self.assert_gap(result, "bad-heading", file="plan.md")
        self.assert_gap(result, "unknown-scenario", "Q-4", file="report.md")

    def test_gaps_are_sorted_by_line_even_when_found_out_of_order(self) -> None:
        self.edit("plan.md", "Traces: AC-3", "Traces: nope")
        self.edit("plan.md", "approved: 2026-12-15, by user", "approved:")
        self.edit("report.md", "| Q-1 | pass |", "| Q-1 | maybe |")
        self.edit("report.md", Q4_ROW, "")
        gaps = self.gaps_of(self.report())
        self.assertEqual([g[2] for g in gaps], ["unapproved", "bad-field-value", "missing-row", "bad-result"])
        self.assertEqual([g[1] for g in gaps], sorted(g[1] for g in gaps if g[0] == "plan.md")
                         + sorted(g[1] for g in gaps if g[0] == "report.md"))

    def test_gaps_of_both_files_are_listed_plan_first_then_by_line(self) -> None:
        self.edit("plan.md", "Traces: AC-3", "Traces: nope")
        self.edit("report.md", "| Q-1 | pass |", "| Q-1 | maybe |")
        gaps = self.gaps_of(self.report())
        self.assertEqual([g[0] for g in gaps], ["plan.md", "report.md"])


@unittest.skipIf(NODE is None, "node is not installed")
class EvidenceFolderTest(CheckCase):
    def test_a_named_file_that_is_missing_is_a_gap(self) -> None:
        (self.evidence / "Q-2-console.txt").unlink()
        result = self.report(evidence=True)
        self.assert_gap(result, "evidence-missing", "Q-2-console.txt", file="report.md")
        self.assert_only_kinds(result, "evidence-missing")

    def test_a_missing_evidence_folder_gives_a_gap_for_each_named_file(self) -> None:
        shutil.rmtree(self.evidence)
        lines = self.assert_gap(self.report(evidence=True), "evidence-missing", file="report.md")
        self.assertEqual(len(lines), 3)

    def test_without_the_option_the_files_are_not_looked_for(self) -> None:
        shutil.rmtree(self.evidence)
        self.assertEqual(self.report().returncode, 0)

    def test_a_symlink_is_a_gap(self) -> None:
        target = self.root / "elsewhere.png"
        target.write_bytes(b"x")
        (self.evidence / "Q-1-expected.png").unlink()
        os.symlink(target, self.evidence / "Q-1-expected.png")
        self.assert_gap(self.report(evidence=True), "evidence-symlink", "Q-1-expected.png", file="report.md")

    def test_a_dangling_symlink_is_a_symlink_gap(self) -> None:
        (self.evidence / "Q-1-expected.png").unlink()
        os.symlink(self.root / "nowhere.png", self.evidence / "Q-1-expected.png")
        self.assert_gap(self.report(evidence=True), "evidence-symlink", file="report.md")

    def test_a_folder_in_place_of_a_file_is_a_gap(self) -> None:
        (self.evidence / "Q-1-expected.png").unlink()
        (self.evidence / "Q-1-expected.png").mkdir()
        self.assert_gap(self.report(evidence=True), "evidence-missing", "regular file", file="report.md")

    def test_a_name_with_a_bad_form_is_not_looked_up(self) -> None:
        self.edit("report.md", "| Q-1-expected.png | |", "| ../escape.png | |")
        (self.root / "escape.png").write_bytes(b"x")
        result = self.report(evidence=True)
        self.assert_gap(result, "bad-evidence-name", file="report.md")
        self.assertEqual([g for g in self.gaps_of(result) if g[2].startswith("evidence-")], [])

    def test_a_row_with_a_bad_name_is_not_looked_up_at_all(self) -> None:
        self.edit("report.md", "| Q-1-expected.png | |", "| gone.png, ../x.png | |")
        result = self.report(evidence=True)
        self.assert_only_kinds(result, "bad-evidence-name")

    def test_a_file_that_no_row_names_is_not_a_gap(self) -> None:
        (self.evidence / "extra.png").write_bytes(b"x")
        self.assertEqual(self.report(evidence=True).returncode, 0)

    def test_the_option_works_before_the_folder_and_with_json(self) -> None:
        result = subprocess.run([NODE, str(self.script), "report", "--json", "--evidence", str(self.evidence),
                                 str(self.qa)], capture_output=True, text=True, cwd=self.root, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["gaps"], [])


@unittest.skipIf(NODE is None, "node is not installed")
class BadInputTest(CheckCase):
    def test_no_arguments_exit_2_with_usage(self) -> None:
        result = subprocess.run([NODE, str(self.script)], capture_output=True, text=True, cwd=self.root, check=False)
        self.assert_refused(result, "usage")

    def test_an_unknown_mode_exits_2(self) -> None:
        self.assert_refused(self.run_check("check"), "mode")

    def test_a_mode_with_no_folder_exits_2(self) -> None:
        result = subprocess.run([NODE, str(self.script), "plan"], capture_output=True, text=True, cwd=self.root,
                                check=False)
        self.assert_refused(result, "usage")

    def test_two_folders_exit_2(self) -> None:
        self.assert_refused(self.run_check("plan", str(self.qa)))

    def test_an_unknown_flag_exits_2(self) -> None:
        self.assert_refused(self.plan("--fast"), "--fast")

    def test_evidence_with_no_folder_exits_2(self) -> None:
        result = subprocess.run([NODE, str(self.script), "report", str(self.qa), "--evidence"], capture_output=True,
                                text=True, cwd=self.root, check=False)
        self.assert_refused(result, "--evidence")

    def test_evidence_in_plan_mode_exits_2(self) -> None:
        self.assert_refused(self.plan("--evidence", str(self.evidence)), "--evidence")

    def test_a_folder_that_does_not_exist_exits_2(self) -> None:
        self.assert_refused(self.run_check("plan", folder=self.root / "nope"), "plan.md")

    def test_a_missing_plan_exits_2_and_names_it(self) -> None:
        (self.qa / "plan.md").unlink()
        self.assert_refused(self.plan(), "plan.md")

    def test_a_missing_report_exits_2_in_report_mode_and_names_it(self) -> None:
        (self.qa / "report.md").unlink()
        self.assert_refused(self.report(), "report.md")

    def test_a_folder_in_place_of_plan_md_exits_2(self) -> None:
        (self.qa / "plan.md").unlink()
        (self.qa / "plan.md").mkdir()
        self.assert_refused(self.plan(), "plan.md")

    def test_a_file_over_the_size_limit_exits_2(self) -> None:
        with (self.qa / "plan.md").open("ab") as handle:
            handle.write(b"x" * (5 * 1024 * 1024))
        self.assert_refused(self.plan(), "plan.md", "too large")

    def test_a_file_at_the_size_limit_is_read(self) -> None:
        text = self.read("plan.md").encode()
        pad = 5 * 1024 * 1024 - len(text) - 5
        (self.qa / "plan.md").write_bytes(text + b"\n\n" + b"x" * (pad - 2) + b"\n\n\n")
        self.assertLessEqual((self.qa / "plan.md").stat().st_size, 5 * 1024 * 1024)
        self.assertEqual(self.plan().returncode, 0)

    def test_a_plan_with_no_front_matter_exits_2(self) -> None:
        self.write("plan.md", self.read("plan.md").split("---\n", 2)[2])
        self.assert_refused(self.plan(), "plan.md:1", "front matter")

    def test_a_plan_with_unclosed_front_matter_exits_2(self) -> None:
        self.write("plan.md", "---\nid: x\n\n# Title\n")
        self.assert_refused(self.plan(), "plan.md", "front matter")

    def test_a_front_matter_line_that_is_not_a_key_exits_2_and_names_its_line(self) -> None:
        self.edit("plan.md", "target: local\n", "target local\n")
        self.assert_refused(self.plan(), "plan.md:3")

    def test_a_repeated_front_matter_key_exits_2(self) -> None:
        self.edit("plan.md", "target: local\n", "target: local\ntarget: other\n")
        self.assert_refused(self.plan(), "plan.md:4", "target")

    def test_a_report_with_no_front_matter_exits_2(self) -> None:
        self.write("report.md", self.read("report.md").split("---\n", 2)[2])
        self.assert_refused(self.report(), "report.md:1", "front matter")

    def test_a_report_with_no_table_exits_2(self) -> None:
        text = self.read("report.md")
        self.write("report.md", "".join(x for x in text.splitlines(keepends=True) if not x.startswith("|")))
        self.assert_refused(self.report(), "report.md", "no table")

    def test_a_report_with_the_wrong_header_exits_2(self) -> None:
        self.edit("report.md", "| scenario | result |", "| scenario | outcome |")
        self.assert_refused(self.report(), "report.md:", "header")

    def test_a_report_with_columns_in_another_order_exits_2(self) -> None:
        self.edit("report.md", "| scenario | result | tool |", "| result | scenario | tool |")
        self.assert_refused(self.report(), "report.md:", "header")

    def test_header_names_are_read_without_regard_to_case_or_spacing(self) -> None:
        self.edit("report.md", "| scenario | result | tool | viewport |", "|  Scenario |   RESULT | Tool |  Viewport |")
        self.assertEqual(self.report().returncode, 0)

    def test_a_table_without_a_separator_line_exits_2(self) -> None:
        self.edit("report.md", "| --- | --- | --- | --- | --- | --- |\n", "")
        self.assert_refused(self.report(), "report.md:", "separator")

    def test_a_row_with_too_few_or_too_many_cells_exits_2_and_names_its_line(self) -> None:
        self.edit("report.md", "| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |",
                  "| Q-1 | pass | agent-browser | desktop | Q-1-expected.png |")
        self.assert_refused(self.report(), "report.md:11", "6 cells")
        self.edit("report.md", "| Q-1 | pass | agent-browser | desktop | Q-1-expected.png |",
                  "| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | | x |")
        self.assert_refused(self.report(), "report.md:11", "6 cells")

    def test_an_escaped_pipe_in_a_cell_is_one_cell(self) -> None:
        self.edit("report.md", "| retried once after a timeout |", "| retried once \\| twice |")
        self.assertEqual(self.report().returncode, 0)

    def test_rows_after_a_blank_line_are_refused_with_the_file_and_line(self) -> None:
        self.edit("report.md", "| Q-3 | blocked |", "\n| Q-3 | blocked |")
        self.assert_refused(self.report(), "report.md:14", "one table")

    def test_a_second_table_is_refused(self) -> None:
        self.write("report.md", self.read("report.md") + "\n| a | b |\n| --- | --- |\n| 1 | 2 |\n")
        self.assert_refused(self.report(), "report.md:")

    def test_a_table_inside_a_fence_is_ignored(self) -> None:
        self.write("report.md", self.read("report.md") + "\n```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```\n")
        self.assertEqual(self.report().returncode, 0)

    def test_a_line_that_starts_with_a_pipe_and_does_not_end_with_one_is_refused_anywhere(self) -> None:
        for where in ("inside", "after"):
            with self.subTest(where=where):
                text = (FIXTURE / "sample" / "report.md").read_text(encoding="utf-8")
                if where == "inside":
                    text = text.replace("| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | |",
                                        "| Q-1 | pass | agent-browser | desktop | Q-1-expected.png | oops")
                else:
                    text += "\n| cut off\n"
                self.write("report.md", text)
                self.assert_refused(self.report(), "report.md:", "end with")

    def test_a_row_ending_with_an_escaped_pipe_is_not_closed(self) -> None:
        self.edit("report.md", "| Q-1-expected.png | |", "| Q-1-expected.png | x\\|")
        self.assert_refused(self.report(), "report.md:", "end with")

    def test_a_pipe_line_in_the_front_matter_free_text_of_the_plan_is_refused(self) -> None:
        self.write("plan.md", self.read("plan.md") + "\n| cut off\n")
        self.assert_refused(self.plan(), "plan.md:", "end with")

    def test_a_pipe_table_in_the_plan_is_allowed(self) -> None:
        table = "| a | b |\n| --- | --- |\n\nFour scenarios"
        self.write("plan.md", self.read("plan.md").replace("Four scenarios", table))
        self.assertEqual(self.plan().returncode, 0)

    def test_a_refused_call_writes_nothing(self) -> None:
        before = self.snapshot()
        self.assert_refused(self.plan("--fast"))
        self.assertEqual(self.snapshot(), before)

    def test_a_failing_check_writes_nothing(self) -> None:
        self.edit("report.md", "| Q-1 | pass |", "| Q-1 | maybe |")
        before = self.snapshot()
        self.assertEqual(self.report(evidence=True).returncode, 1)
        self.assertEqual(self.snapshot(), before)


@unittest.skipIf(NODE is None, "node is not installed")
class LinearReadTest(CheckCase):
    """A long run of spaces on a heading, a field line, a list item or a table cell must be read in linear time.
    A hang guard, not a timing assertion: a quadratic pattern needs minutes for the size used here, a linear one a
    few milliseconds."""

    SPACES = 300000
    LIMIT = 10

    def guarded(self, mode: str) -> subprocess.CompletedProcess:
        try:
            return subprocess.run([NODE, str(self.script), mode, str(self.qa)], capture_output=True, text=True,
                                  encoding="utf-8", cwd=self.root, check=False, timeout=self.LIMIT)
        except subprocess.TimeoutExpired:
            self.fail(f"no answer in {self.LIMIT} s for a line with {self.SPACES} spaces")

    def test_a_scenario_heading_with_inner_spaces(self) -> None:
        self.edit("plan.md", "### Q-4 Look around the catalog", "### Q-4 a" + " " * self.SPACES + "b")
        self.assertEqual(self.guarded("plan").returncode, 0)

    def test_a_scenario_heading_of_only_spaces_after_the_id(self) -> None:
        self.edit("plan.md", "### Q-4 Look around the catalog", "### Q-4 " + " " * self.SPACES)
        self.assertEqual(self.guarded("plan").returncode, 1)

    def test_a_field_line_with_spaces_before_its_value(self) -> None:
        self.edit("plan.md", "Traces: AC-3", "Traces:" + " " * self.SPACES + "AC-3")
        self.assertEqual(self.guarded("plan").returncode, 0)

    def test_a_kind_line_with_a_long_run_of_spaces(self) -> None:
        self.replace_q1(scenario_block(kind="debug").replace("Kind: debug", "Kind:" + " " * self.SPACES + "debug"))
        self.assertEqual(self.guarded("plan").returncode, 0)

    def test_a_field_line_with_spaces_then_a_line_separator(self) -> None:
        self.edit("plan.md", "Traces: AC-3", "Traces:" + " " * self.SPACES + "x y")
        self.assertEqual(self.guarded("plan").returncode, 1)

    def test_a_step_with_a_long_run_of_spaces(self) -> None:
        self.edit("plan.md", "1. Open `/cart` with one item in it.", "1." + " " * self.SPACES + "Open it")
        self.assertEqual(self.guarded("plan").returncode, 0)

    def test_a_step_number_of_only_digits(self) -> None:
        self.edit("plan.md", "1. Open `/cart` with one item in it.", "9" * self.SPACES + ". Open it")
        self.assertEqual(self.guarded("plan").returncode, 1)

    def test_a_risk_line_with_a_long_run_of_commas_and_spaces(self) -> None:
        self.edit("plan.md", "Risk: 4 writes data", "Risk: " + ", " * (self.SPACES // 2))
        self.assertEqual(self.guarded("plan").returncode, 1)

    def test_a_table_cell_with_a_long_run_of_spaces(self) -> None:
        self.edit("report.md", "| retried once after a timeout |", "| a" + " " * self.SPACES + "b |")
        self.assertEqual(self.guarded("report").returncode, 0)

    def test_a_failure_field_with_spaces_then_a_line_separator(self) -> None:
        self.edit("report.md", "Severity: major", "Severity:" + " " * self.SPACES + "x y")
        self.assertEqual(self.guarded("report").returncode, 1)

    def test_an_evidence_cell_with_a_long_run_of_commas(self) -> None:
        self.edit("report.md", "| Q-2-fail.png, Q-2-console.txt |", "| Q-2-fail.png" + "," * self.SPACES + " |")
        self.assertEqual(self.guarded("report").returncode, 1)

    def test_an_evidence_cell_with_200000_distinct_names(self) -> None:
        names = ", ".join(f"n{n}.png" for n in range(200000))
        self.edit("report.md", "| Q-1-expected.png | |", f"| {names} | |")
        result = self.guarded("report")
        self.assertEqual(result.returncode, 0, result.stdout[:300])

    def test_an_evidence_cell_with_200000_names_that_repeat(self) -> None:
        names = ", ".join(["a.png"] * 200000)
        self.edit("report.md", "| Q-1-expected.png | |", f"| {names} | |")
        self.assertEqual(self.guarded("report").returncode, 1)

    def test_a_failure_evidence_line_with_200000_names(self) -> None:
        names = ", ".join(f"n{n}.png" for n in range(200000))
        self.edit("report.md", "Evidence: Q-2-fail.png, Q-2-console.txt", f"Evidence: {names}")
        self.assertEqual(self.guarded("report").returncode, 1)

    def test_a_bug_candidate_line_with_a_long_run_of_spaces(self) -> None:
        self.edit("report.md", "- Q-2 [AC-3] The order", "- Q-2" + " " * self.SPACES + "[AC-3] The order")
        self.assertEqual(self.guarded("report").returncode, 0)

    def test_a_bug_candidate_line_with_a_long_run_before_the_closing_bracket(self) -> None:
        self.edit("report.md", "- Q-2 [AC-3] The order", "- Q-2 [AC-3" + " " * self.SPACES + " The order")
        self.assertEqual(self.guarded("report").returncode, 1)


if __name__ == "__main__":
    unittest.main()

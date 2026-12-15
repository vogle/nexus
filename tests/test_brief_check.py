"""Tests for the idea pack's brief check: skills/nexus-idea/scripts/brief-check.mjs (Node).

SPEC-20261215-idea-pack, AC-2 (REQ-9, REQ-10, REQ-11).

The script reads brief.md and evidence.md from the folder it is given. Each test copies the script into a temporary
folder, copies the samples from tests/fixtures/idea into folders of its own, edits them there and runs the script,
so no test depends on another and nothing is written in the repository.
Run: python3 -m unittest tests.test_brief_check
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "skills" / "nexus-idea" / "scripts" / "brief-check.mjs"
TEMPLATE = REPO / "skills" / "nexus-idea" / "references" / "brief-template.md"
FIXTURE = REPO / "tests" / "fixtures" / "idea"
NODE = shutil.which("node")
ALLOWED_IMPORTS = {"node:fs", "node:path", "node:process"}
SECTIONS = [
    "Bottom line", "Problem", "Target user and wedge", "Status quo", "Premises", "Evidence for",
    "Counter-evidence", "Judgements", "Open questions", "Riskiest assumption and test", "For the design",
]
COLUMNS = ["id", "claim", "kind", "source", "tier", "date", "confidence", "question"]
KINDS = ["fact", "estimate", "assumption", "opinion"]
CONFIDENCES = ["established", "likely", "emerging", "contested", "speculative"]
TERMS = ["almost no chance", "very unlikely", "unlikely", "roughly even chance", "likely", "very likely",
         "almost certain"]
HEDGES = ["probably", "maybe", "might", "perhaps", "possibly", "could well", "most likely", "highly likely"]
GAP_KINDS = [
    "front-matter", "premises-unconfirmed", "bad-heading", "missing-section", "section-order", "duplicate-section",
    "extra-section", "empty-section", "bad-bottom-line", "no-premises", "bad-premise", "bad-question",
    "duplicate-id", "unknown-question", "unknown-evidence", "bad-citation", "uncited-claim", "open-question",
    "answer-mismatch", "bad-evidence-id", "empty-claim", "bad-kind", "bad-source", "fact-no-source",
    "estimate-no-arithmetic", "bad-tier", "bad-date", "bad-confidence", "tier-confidence", "established-support",
    "stale",
]
CHECK_COMMAND = 'node "${CLAUDE_SKILL_DIR}/scripts/brief-check.mjs" <ideas_dir>/<id>'
BOTTOM = ("Continue — 2026-12-16. Test: 5 of 10 team leads we contact agree to a paid two-week pilot by 2027-01-31; "
          "fewer than 2 means Kill.")
P1 = "- P-1 (user): Remote teams skip standups when meetings run long."
Q1 = "- Q-1: How many remote teams of 5 to 20 people run a daily standup? — answered [E-1] [E-2] [E-3] [E-10]"
GAP_LINE = re.compile(r"^(\S+\.md):(\d+): ([a-z-]+): (.+)$")


def header_of(path: Path) -> list[str]:
    """The cells of the first table header in a Markdown file."""
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("|"):
            return [cell.strip() for cell in line.strip().strip("|").split("|")]
    return []


def headings_of(path: Path) -> list[str]:
    return [line[3:].strip() for line in path.read_text(encoding="utf-8").splitlines() if line.startswith("## ")]


@unittest.skipIf(NODE is None, "node is not installed")
class CheckCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / "scripts").mkdir()
        self.script = self.root / "scripts" / "brief-check.mjs"
        shutil.copy(SCRIPT, self.script)
        self.folder = self.root / "ideas" / "sample"
        shutil.copytree(FIXTURE / "sample", self.folder)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def use_reviewed(self) -> None:
        self.folder = self.root / "ideas" / "reviewed"
        shutil.copytree(FIXTURE / "reviewed", self.folder)

    def read(self, name: str = "brief.md") -> str:
        return (self.folder / name).read_text(encoding="utf-8")

    def write(self, name: str, text: str) -> None:
        (self.folder / name).write_text(text, encoding="utf-8")

    def edit(self, name: str, old: str, new: str) -> None:
        """Replace one text in a sample file; fails when the text is not there exactly once."""
        text = self.read(name)
        self.assertEqual(text.count(old), 1, f"{old!r} must occur once in {name}")
        self.write(name, text.replace(old, new))

    def line_of(self, needle: str, name: str = "brief.md") -> int:
        for number, line in enumerate(self.read(name).splitlines(), 1):
            if needle in line:
                return number
        raise AssertionError(f"{needle!r} is not in {name}")

    def section(self, name: str) -> str:
        """The text of a `## name` section of the brief, heading included."""
        match = re.search(rf"^## {re.escape(name)}\n.*?(?=^## |\Z)", self.read(), re.S | re.M)
        self.assertIsNotNone(match, name)
        return match.group(0)

    def drop_section(self, name: str) -> None:
        self.write("brief.md", self.read().replace(self.section(name), ""))

    def set_cell(self, eid: str, column: str, value: str) -> None:
        """Set one cell of an evidence row (the sample rows hold no escaped pipe)."""
        lines = self.read("evidence.md").split("\n")
        for n, line in enumerate(lines):
            if line.startswith(f"| {eid} |"):
                cells = [cell.strip() for cell in line.strip()[1:-1].split("|")]
                cells[COLUMNS.index(column)] = value
                lines[n] = "| " + " | ".join(cells) + " |"
                self.write("evidence.md", "\n".join(lines))
                return
        raise AssertionError(f"no row {eid}")

    def add_row(self, eid: str = "E-11", claim: str = "Another claim", kind: str = "fact",
                source: str = "https://other.example.org/page", tier: str = "2", date: str = "2026-10",
                confidence: str = "likely", question: str = "Q-1") -> None:
        cells = [eid, claim, kind, source, tier, date, confidence, question]
        self.write("evidence.md", self.read("evidence.md").rstrip("\n") + "\n| " + " | ".join(cells) + " |\n")

    def run_check(self, *args: str, folder: Path | None = None, today: bool = True,
                  timeout: int = 60) -> subprocess.CompletedProcess:
        extra = ["--today", "2026-12-15"] if today else []
        return subprocess.run(
            [NODE, str(self.script), str(folder or self.folder), *extra, *args], capture_output=True, text=True,
            encoding="utf-8", cwd=self.root, check=False, timeout=timeout,
        )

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

    def assert_gap(self, result: subprocess.CompletedProcess, kind: str, *needles: str, file: str | None = None,
                   line: int | None = None) -> list[tuple[str, int, str, str]]:
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        found = [g for g in self.gaps_of(result)
                 if g[2] == kind and (file is None or g[0] == file) and (line is None or g[1] == line)]
        self.assertTrue(found, f"no {kind} line (file={file}, line={line}) in:\n{result.stdout}")
        for needle in needles:
            self.assertTrue(any(needle in g[3] for g in found), f"{needle!r} not on a {kind} line in:\n{result.stdout}")
        return found

    def assert_only_kinds(self, result: subprocess.CompletedProcess, *kinds: str) -> None:
        self.assertEqual({g[2] for g in self.gaps_of(result)}, set(kinds), result.stdout)

    def assert_refused(self, result: subprocess.CompletedProcess, *needles: str) -> None:
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertNotEqual(result.stderr.strip(), "")
        for needle in needles:
            self.assertIn(needle, result.stderr)

    def assert_clean(self, result: subprocess.CompletedProcess) -> None:
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.gaps_of(result), [])

    def notes_of(self, result: subprocess.CompletedProcess) -> list[str]:
        return [line[len("note: "):] for line in result.stdout.splitlines() if line.startswith("note: ")]


class FormatDocumentationTest(unittest.TestCase):
    """The formats are documented in the script header and in references/brief-template.md; the samples follow."""

    def setUp(self) -> None:
        self.source = SCRIPT.read_text(encoding="utf-8")
        head = []
        for line in self.source.splitlines()[1:]:
            if not line.startswith("//"):
                break
            head.append(line)
        self.header = "\n".join(head)
        self.template = TEMPLATE.read_text(encoding="utf-8")

    def test_script_imports_only_node_fs_path_and_process(self) -> None:
        imported = set(re.findall(r"""from\s+['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""import\(\s*['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""require\(\s*['"]([^'"]+)['"]""", self.source))
        self.assertTrue(imported, "the script imports nothing, so it reads nothing")
        self.assertLessEqual(imported, ALLOWED_IMPORTS)

    def test_script_has_no_write_or_network_call(self) -> None:
        for word in ("writeFile", "appendFile", "mkdir", "unlink", "rename", "fetch(", "node:http", "node:net",
                     "child_process", "XMLHttpRequest", "WebSocket"):
            self.assertNotIn(word, self.source)

    def test_header_names_every_gap_kind(self) -> None:
        for kind in GAP_KINDS:
            self.assertIn(f"`{kind}`", self.header)

    def test_header_names_the_sections_columns_kinds_and_confidences(self) -> None:
        for word in SECTIONS + COLUMNS + KINDS + CONFIDENCES + ["DATA GAP", "--stale-months", "--today", "--json"]:
            self.assertIn(word, self.header)

    def test_template_names_every_gap_kind(self) -> None:
        for kind in GAP_KINDS:
            self.assertIn(f"`{kind}`", self.template)

    def test_template_names_the_sections_columns_kinds_and_confidences(self) -> None:
        for word in SECTIONS + COLUMNS + KINDS + CONFIDENCES:
            self.assertIn(word, self.template)

    def test_template_names_the_seven_probability_terms_and_the_tiers(self) -> None:
        for term in TERMS:
            self.assertIn(f"`{term}`", self.template)
        for tier in ("primary", "curated secondary", "community"):
            self.assertIn(tier, self.template)

    def test_template_names_the_data_gap_line_and_the_check_command(self) -> None:
        self.assertIn("DATA GAP: <why>; closest proxy: <text>", self.template)
        self.assertIn(CHECK_COMMAND, self.template)

    def test_samples_follow_the_documented_sections_and_columns(self) -> None:
        for name in ("sample", "reviewed"):
            self.assertEqual(headings_of(FIXTURE / name / "brief.md"), SECTIONS)
            self.assertEqual(header_of(FIXTURE / name / "evidence.md"), COLUMNS)

    def test_sample_holds_every_question_status_kind_and_confidence(self) -> None:
        brief = (FIXTURE / "sample" / "brief.md").read_text(encoding="utf-8")
        evidence = (FIXTURE / "sample" / "evidence.md").read_text(encoding="utf-8")
        for word in ("— answered [E-", "— DATA GAP:", "— for the user:", "proposal:", "(user)"):
            self.assertIn(word, brief)
        for word in KINDS + ["Estimate:", "not found", "| user |", "contested", "speculative", "established"]:
            self.assertIn(word, evidence)
        self.assertIn("— open", (FIXTURE / "reviewed" / "brief.md").read_text(encoding="utf-8"))


@unittest.skipIf(NODE is None, "node is not installed")
class CompleteSampleTest(CheckCase):
    """AC-2: a complete sample passes."""

    def test_the_researched_sample_passes_with_exit_0_and_no_gap_or_note(self) -> None:
        result = self.run_check()
        self.assert_clean(result)
        self.assertEqual(result.stderr, "")
        self.assertEqual(self.notes_of(result), [])
        self.assertIn("brief-check: 2 premises, 3 questions (1 answered, 1 data gap, 1 for the user, 0 open), "
                      "10 evidence rows, 0 gaps", result.stdout)

    def test_the_reviewed_sample_passes_with_an_empty_evidence_table(self) -> None:
        self.use_reviewed()
        result = self.run_check()
        self.assert_clean(result)
        self.assertEqual(self.notes_of(result), [])
        self.assertIn("brief-check: 2 premises, 3 questions (0 answered, 0 data gaps, 1 for the user, 2 open), "
                      "0 evidence rows, 0 gaps", result.stdout)

    def test_the_real_repository_samples_pass_in_place(self) -> None:
        for name in ("sample", "reviewed"):
            result = subprocess.run([NODE, str(SCRIPT), str(FIXTURE / name), "--today", "2026-12-15"],
                                    capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_the_default_date_is_accepted(self) -> None:
        result = self.run_check(today=False)
        self.assertIn(result.returncode, (0, 1), result.stdout + result.stderr)
        self.assertEqual(result.stderr, "")

    def test_json_has_the_documented_keys(self) -> None:
        result = self.run_check("--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(result.stdout)
        self.assertEqual(set(data), {"status", "premises", "questions", "evidence_rows", "gaps", "notes"})
        self.assertEqual(data["status"], "researched")
        self.assertEqual((data["premises"], data["evidence_rows"], data["gaps"], data["notes"]), (2, 10, [], []))
        self.assertEqual(data["questions"], {"total": 3, "answered": 1, "data_gap": 1, "for_the_user": 1, "open": 0})

    def test_json_gaps_and_notes_carry_file_line_kind_and_message(self) -> None:
        self.set_cell("E-1", "kind", "rumour")
        self.add_row()
        result = self.run_check("--json")
        self.assertEqual(result.returncode, 1, result.stderr)
        data = json.loads(result.stdout)
        gap = data["gaps"][0]
        self.assertEqual(set(gap), {"file", "line", "kind", "message"})
        self.assertEqual((gap["file"], gap["kind"]), ("evidence.md", "bad-kind"))
        self.assertIsInstance(gap["line"], int)
        self.assertTrue(any("E-11" in note for note in data["notes"]))

    def test_a_run_writes_nothing(self) -> None:
        before = self.snapshot()
        self.run_check()
        self.run_check("--json")
        self.assertEqual(self.snapshot(), before)

    def test_a_crlf_file_and_a_byte_order_mark_are_read(self) -> None:
        for name in ("brief.md", "evidence.md"):
            text = self.read(name)
            (self.folder / name).write_bytes(("﻿" + text.replace("\n", "\r\n")).encode("utf-8"))
        self.assert_clean(self.run_check())

    def test_an_unclosed_fence_hides_the_rest_without_failing(self) -> None:
        self.write("brief.md", self.read() + "\n```\n## Hidden\n- Q-9: lost\n")
        self.assert_clean(self.run_check())

    def test_headings_bullets_and_citations_in_fenced_code_are_ignored(self) -> None:
        self.edit("brief.md", "## Status quo\n", "## Status quo\n\n```\n## Fake\n- Q-8: x\n[E-99]\n| broken\n```\n")
        self.assert_clean(self.run_check())


@unittest.skipIf(NODE is None, "node is not installed")
class FrontMatterTest(CheckCase):
    def test_a_missing_or_bad_id_is_a_front_matter_gap(self) -> None:
        original = self.read()
        self.edit("brief.md", "id: team-standup-bot\n", "")
        self.assert_gap(self.run_check(), "front-matter", "id", file="brief.md")
        for bad in ("Team Bot", "-x", "a" * 65, "../x"):
            with self.subTest(bad=bad):
                self.write("brief.md", original)
                self.edit("brief.md", "id: team-standup-bot", f"id: {bad}")
                self.assert_gap(self.run_check(), "front-matter", "id", file="brief.md")

    def test_a_missing_or_unknown_status_is_a_front_matter_gap(self) -> None:
        self.edit("brief.md", "status: researched", "status: finished")
        self.assert_gap(self.run_check(), "front-matter", "status", file="brief.md")
        self.edit("brief.md", "status: finished\n", "")
        self.assert_gap(self.run_check(), "front-matter", "status", file="brief.md")

    def test_a_premises_line_in_another_form_is_a_front_matter_gap(self) -> None:
        for bad in ("yes", "2026-12-15", "confirmed 2026-13-40, by user", "confirmed 2026-12-15, by Claude",
                    "confirmed  2026-12-15, by user", "confirmed 2026-12-15, by user.",
                    "Confirmed 2026-12-15, by user"):
            with self.subTest(bad=bad):
                original = self.read()
                self.edit("brief.md", "premises: confirmed 2026-12-15, by user", f"premises: {bad}")
                result = self.run_check()
                self.assert_gap(result, "front-matter", "premises", file="brief.md")
                self.assert_only_kinds(result, "front-matter")
                self.write("brief.md", original)

    def test_an_approved_line_in_another_form_is_a_front_matter_gap(self) -> None:
        for bad in ("yes", "2026-12-16", "2026-13-40, by user", "2026-12-16, by Claude", "2026-12-16,  by user",
                    " 2026-12-16, by user", "2026-12-16, by user ", "2026-12-16, By user", "2026-12-16, by user."):
            with self.subTest(bad=bad):
                original = self.read()
                self.edit("brief.md", "approved: 2026-12-16, by user", f"approved: {bad}")
                self.assert_gap(self.run_check(), "front-matter", "approved", file="brief.md")
                self.write("brief.md", original)

    def test_a_key_in_another_case_does_not_count(self) -> None:
        for old, new in (("approved:", "Approved:"), ("premises:", "PREMISES:")):
            with self.subTest(key=old):
                original = self.read()
                self.edit("brief.md", old, new)
                result = self.run_check()
                self.assertEqual(result.returncode, 1, result.stdout)
                self.assert_gap(result, "front-matter", file="brief.md")
                self.write("brief.md", original)

    def test_a_researched_brief_without_confirmed_premises_is_a_gap(self) -> None:
        for edit in (lambda: self.edit("brief.md", "premises: confirmed 2026-12-15, by user\n", ""),
                     lambda: self.edit("brief.md", "premises: confirmed 2026-12-15, by user", "premises:")):
            original = self.read()
            edit()
            result = self.run_check()
            self.assert_gap(result, "premises-unconfirmed", "premises", file="brief.md")
            self.assert_only_kinds(result, "premises-unconfirmed")
            self.write("brief.md", original)

    def test_unconfirmed_premises_in_a_reviewed_brief_are_a_note_not_a_gap(self) -> None:
        self.use_reviewed()
        self.edit("brief.md", "premises: confirmed 2026-12-15, by user\n", "")
        result = self.run_check()
        self.assert_clean(result)
        self.assertTrue(any("premises" in note and "brief.md" in note for note in self.notes_of(result)))

    def test_a_researched_brief_that_is_not_approved_is_a_note_not_a_gap(self) -> None:
        self.edit("brief.md", "approved: 2026-12-16, by user\n", "")
        result = self.run_check()
        self.assert_clean(result)
        self.assertTrue(any("approved" in note for note in self.notes_of(result)))

    def test_structural_front_matter_faults_are_bad_input(self) -> None:
        original = self.read()
        cases = {
            "no block": original.split("---\n", 2)[2],
            "unclosed": original.replace("approved: 2026-12-16, by user\n---\n", "approved: 2026-12-16, by user\n"),
            "no colon": original.replace("status: researched", "status researched"),
            "twice": original.replace("status: researched\n", "status: researched\nstatus: reviewed\n"),
        }
        for label, text in cases.items():
            with self.subTest(case=label):
                self.write("brief.md", text)
                self.assert_refused(self.run_check(), "brief.md")


@unittest.skipIf(NODE is None, "node is not installed")
class SectionsTest(CheckCase):
    def test_a_missing_section_is_a_gap(self) -> None:
        for name in SECTIONS:
            with self.subTest(section=name):
                original = self.read()
                self.drop_section(name)
                self.assert_gap(self.run_check(), "missing-section", name, file="brief.md")
                self.write("brief.md", original)

    def test_sections_out_of_order_are_a_gap(self) -> None:
        design = self.section("For the design")
        self.write("brief.md", self.read().replace(design, "").replace("## Problem\n", design + "## Problem\n"))
        found = self.assert_gap(self.run_check(), "section-order", "Problem", file="brief.md")
        self.assertEqual(found[0][1], self.line_of("## Problem"))

    def test_a_section_given_twice_is_a_gap_on_the_second(self) -> None:
        self.write("brief.md", self.read() + "\n## Problem\n\nAgain.\n")
        found = self.assert_gap(self.run_check(), "duplicate-section", "Problem", file="brief.md")
        self.assertEqual(found[0][1], len(self.read().splitlines()) - 2)

    def test_an_unknown_level_2_heading_is_a_gap(self) -> None:
        self.write("brief.md", self.read() + "\n## Appendix\n\nNotes.\n")
        self.assert_gap(self.run_check(), "extra-section", "Appendix", file="brief.md")

    def test_a_section_with_no_text_is_a_gap(self) -> None:
        self.edit("brief.md", "## Status quo\n\nTeams use a recurring video call or a chat thread. "
                  "Two free tools cover part of the need.\n", "## Status quo\n")
        self.assert_gap(self.run_check(), "empty-section", "Status quo", file="brief.md")

    def test_a_heading_that_looks_like_a_section_is_a_bad_heading_gap(self) -> None:
        cases = {
            "## Bottom line": ["## Bottom Line", "## Bottom line:", "## bottom line", "## Bottom  line",
                               "## Bottom-line"],
            "## Premises": ["## Premise", "### Premises", "# Premises", "## PREMISES"],
            "## Open questions": ["## Open question", "## Open Questions", "## Open questions."],
            "## For the design": ["## For the Design", "#### For the design"],
        }
        for good, bads in cases.items():
            for bad in bads:
                with self.subTest(bad=bad):
                    original = self.read()
                    self.edit("brief.md", good + "\n", bad + "\n")
                    found = self.assert_gap(self.run_check(), "bad-heading", file="brief.md")
                    self.assertEqual(found[0][1], self.line_of(bad))
                    self.write("brief.md", original)

    def test_a_lookalike_heading_still_has_its_text_checked(self) -> None:
        self.edit("brief.md", "## Premises\n", "## Premise\n")
        self.edit("brief.md", P1, "- P-1 remote teams skip standups")
        result = self.run_check()
        self.assert_gap(result, "bad-heading", file="brief.md")
        self.assert_gap(result, "bad-premise", file="brief.md")
        self.assertNotIn("missing-section", {g[2] for g in self.gaps_of(result)})

    def test_a_lookalike_next_to_the_real_heading_is_a_gap_and_opens_nothing(self) -> None:
        self.edit("brief.md", "## Status quo\n", "## Status quo\n\n### Problem\n\nAn inner note.\n")
        result = self.run_check()
        self.assert_gap(result, "bad-heading", "Problem", file="brief.md")
        self.assert_only_kinds(result, "bad-heading")

    def test_other_level_3_headings_inside_a_section_are_fine(self) -> None:
        self.edit("brief.md", "## Status quo\n", "## Status quo\n\n### Free tools\n\nThey cover chat only.\n")
        self.assert_clean(self.run_check())


@unittest.skipIf(NODE is None, "node is not installed")
class BottomLineTest(CheckCase):
    def test_the_three_verdicts_pass(self) -> None:
        for verdict in ("Kill", "Continue", "Pivot"):
            with self.subTest(verdict=verdict):
                original = self.read()
                self.edit("brief.md", BOTTOM, BOTTOM.replace("Continue", verdict))
                self.assert_clean(self.run_check())
                self.write("brief.md", original)

    def test_a_bottom_line_in_another_form_is_a_gap(self) -> None:
        bads = [
            "Continue - 2026-12-16. Test: x", "Continue — 2026-12-16 Test: x", "Continue — 2026-12-16. Test:",
            "Continue — 2026-12-16. Test: ", "Continue — 2026-13-40. Test: x", "Continue — 16 Dec. Test: x",
            "Maybe — 2026-12-16. Test: x", "continue — 2026-12-16. Test: x", "Continue — 2026-12-16.",
            "Continue — 2026-12-16. Test x", "Not decided — 2026-12-15. Test: x", "Continue",
        ]
        for bad in bads:
            with self.subTest(bad=bad):
                original = self.read()
                self.edit("brief.md", BOTTOM, bad)
                self.assert_gap(self.run_check(), "bad-bottom-line", file="brief.md", line=self.line_of(bad))
                self.write("brief.md", original)

    def test_the_verdict_is_read_from_the_first_line_of_the_section(self) -> None:
        self.edit("brief.md", BOTTOM, "Some words first.\n\n" + BOTTOM)
        self.assert_gap(self.run_check(), "bad-bottom-line", file="brief.md")

    def test_not_decided_is_allowed_only_while_reviewed(self) -> None:
        self.use_reviewed()
        self.assert_clean(self.run_check())
        self.edit("brief.md", "status: reviewed", "status: researched")
        self.assert_gap(self.run_check(), "bad-bottom-line", "verdict", file="brief.md")

    def test_not_decided_needs_a_date_and_a_needs_text(self) -> None:
        self.use_reviewed()
        for bad in ("Not decided — 2026-12-15. Needs:", "Not decided — 2026-12-15.", "Not decided — soon. Needs: x",
                    "Not decided — 2026-12-15 Needs: x"):
            with self.subTest(bad=bad):
                original = self.read()
                self.edit("brief.md", "Not decided — 2026-12-15. Needs: research on Q-1, Q-2", bad)
                self.assert_gap(self.run_check(), "bad-bottom-line", file="brief.md")
                self.write("brief.md", original)

    def test_a_needs_text_that_names_an_unknown_question_is_a_gap(self) -> None:
        self.use_reviewed()
        self.edit("brief.md", "Needs: research on Q-1, Q-2", "Needs: research on Q-1, Q-7")
        self.assert_gap(self.run_check(), "unknown-question", "Q-7", file="brief.md")


@unittest.skipIf(NODE is None, "node is not installed")
class PremisesTest(CheckCase):
    def test_a_premise_in_another_form_is_a_gap_on_its_line(self) -> None:
        bads = [
            "- P-1: Remote teams skip standups.", "- P1 (user): Remote teams skip standups.",
            "- P-1 (the user): Remote teams skip standups.", "- P-1 (proposal): Remote teams skip standups.",
            "- P-1 (proposal: ): Remote teams skip standups.", "- P-1 (user) Remote teams skip standups.",
            "- P-1 (user):", "- P-0 (user): Remote teams skip standups.", "- Remote teams skip standups.",
            "- p-1 (user): Remote teams skip standups.", "- P-01 (user): Remote teams skip standups.",
        ]
        for bad in bads:
            with self.subTest(bad=bad):
                original = self.read()
                self.edit("brief.md", P1, bad)
                self.assert_gap(self.run_check(), "bad-premise", file="brief.md", line=self.line_of(bad))
                self.write("brief.md", original)

    def test_a_section_with_no_premise_is_a_gap(self) -> None:
        text = self.section("Premises")
        self.write("brief.md", self.read().replace(text, "## Premises\n\nWe have none.\n\n"))
        self.assert_gap(self.run_check(), "no-premises", file="brief.md")

    def test_a_premise_id_used_twice_is_a_gap_on_the_second(self) -> None:
        self.edit("brief.md", "- P-2 (proposal:", "- P-1 (proposal:")
        found = self.assert_gap(self.run_check(), "duplicate-id", "P-1", file="brief.md")
        self.assertEqual(found[0][1], self.line_of("- P-1 (proposal:"))

    def test_a_premise_may_continue_on_the_next_line(self) -> None:
        self.edit("brief.md", P1, P1[:-12] + "\n  meetings run long.")
        self.assert_clean(self.run_check())

    def test_both_premise_forms_are_counted(self) -> None:
        result = self.run_check("--json")
        self.assertEqual(json.loads(result.stdout)["premises"], 2)


@unittest.skipIf(NODE is None, "node is not installed")
class QuestionsTest(CheckCase):
    def test_a_question_in_another_form_is_a_gap_on_its_line(self) -> None:
        bads = [
            "- Q-1: How many? answered [E-1]", "- Q-1 How many? — answered [E-1]", "- Q-1: How many? — answered",
            "- Q-1: How many? — answered [E-1] and more", "- Q-1: How many? — answered E-1",
            "- Q-1: How many? — DATA GAP: no source", "- Q-1: How many? — DATA GAP: ; closest proxy: x",
            "- Q-1: How many? — DATA GAP:   ; closest proxy: x",
            "- Q-1: How many? — DATA GAP: why; closest proxy:", "- Q-1: How many? — for the user:",
            "- Q-1: How many? — for the user", "- Q-1: How many? — done", "- Q-1: How many? — Open",
            "- Q-0: How many? — open", "- Q-1: — open", "- How many? — open",
        ]
        for bad in bads:
            with self.subTest(bad=bad):
                original = self.read()
                self.edit("brief.md", Q1, bad)
                self.assert_gap(self.run_check(), "bad-question", file="brief.md", line=self.line_of(bad))
                self.write("brief.md", original)

    def test_a_question_that_holds_a_dash_is_split_at_its_status(self) -> None:
        self.edit("brief.md", Q1, Q1.replace("How many remote teams", "How many — roughly — remote teams"))
        result = self.run_check("--json")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(json.loads(result.stdout)["questions"]["answered"], 1)

    def test_a_question_id_used_twice_is_a_gap_on_the_second(self) -> None:
        self.edit("brief.md", "- Q-3: Would", "- Q-1: Would")
        found = self.assert_gap(self.run_check(), "duplicate-id", "Q-1", file="brief.md")
        self.assertEqual(found[0][1], self.line_of("- Q-1: Would"))

    def test_an_open_question_is_a_gap_in_a_researched_brief(self) -> None:
        self.edit("brief.md", "— for the user: ask five team leads whether they would try a two-week pilot", "— open")
        found = self.assert_gap(self.run_check(), "open-question", "Q-3", file="brief.md")
        self.assertEqual(found[0][1], self.line_of("- Q-3:"))

    def test_open_questions_are_fine_in_a_reviewed_brief(self) -> None:
        self.use_reviewed()
        self.assert_clean(self.run_check())

    def test_answered_by_an_unknown_evidence_id_is_a_gap(self) -> None:
        self.edit("brief.md", "answered [E-1] [E-2] [E-3] [E-10]", "answered [E-1] [E-2] [E-3] [E-33]")
        self.assert_gap(self.run_check(), "unknown-evidence", "E-33", file="brief.md", line=self.line_of("- Q-1:"))

    def test_a_proxy_that_cites_an_unknown_evidence_id_is_a_gap(self) -> None:
        self.edit("brief.md", "meeting tools [E-5]", "meeting tools [E-55]")
        self.assert_gap(self.run_check(), "unknown-evidence", "E-55", file="brief.md")

    def test_an_answer_citing_a_row_for_another_question_is_a_gap(self) -> None:
        self.edit("brief.md", "answered [E-1] [E-2] [E-3] [E-10]", "answered [E-1] [E-2] [E-3] [E-5]")
        self.assert_gap(self.run_check(), "answer-mismatch", "E-5", "Q-1", file="brief.md",
                        line=self.line_of("- Q-1:"))

    def test_the_counts_of_each_status_are_in_the_summary(self) -> None:
        self.edit("brief.md", "— for the user: ask five team leads whether they would try a two-week pilot",
                  "— answered [E-1]")
        self.assertIn("3 questions (2 answered, 1 data gap, 0 for the user, 0 open)", self.run_check().stdout)

    def test_a_for_the_user_line_may_cite_evidence(self) -> None:
        self.edit("brief.md", "ask five team leads whether they would try a two-week pilot",
                  "ask five team leads, see [E-4]")
        self.assert_clean(self.run_check())


@unittest.skipIf(NODE is None, "node is not installed")
class CitationsTest(CheckCase):
    def test_an_unknown_evidence_id_in_a_section_is_a_gap_on_its_line(self) -> None:
        self.edit("brief.md", "That makes roughly 15,600 teams in the first market [E-3]",
                  "That makes roughly 15,600 teams in the first market [E-3] [E-12]")
        found = self.assert_gap(self.run_check(), "unknown-evidence", "E-12", file="brief.md")
        self.assertEqual(found[0][1], self.line_of("first market"))

    def test_a_citation_in_another_form_is_a_gap(self) -> None:
        for bad in ("[E1]", "[e-1]", "[E-01]", "[E-1, E-2]", "[E 1]", "[E-0]", "[E-1x]"):
            with self.subTest(bad=bad):
                original = self.read()
                self.edit("brief.md", "in the first market [E-3]", f"in the first market [E-3] {bad}")
                self.assert_gap(self.run_check(), "bad-citation", file="brief.md", line=self.line_of("first market"))
                self.write("brief.md", original)

    def test_an_ordinary_bracket_or_link_is_not_a_citation(self) -> None:
        self.edit("brief.md", "in the first market [E-3]", "in the first market [E-3] [E-mail](https://example.org)")
        self.assert_clean(self.run_check())

    def test_a_claim_bullet_with_no_citation_is_a_gap_in_a_researched_brief(self) -> None:
        for bullet in ("- That makes roughly 15,600 teams in the first market [E-3]",
                       "- Community posts say free tools already cover standups [E-6] (contested)",
                       "- It is likely that some of the first ten contacts would try a paid pilot [E-4]"):
            with self.subTest(bullet=bullet):
                original = self.read()
                self.edit("brief.md", bullet, re.sub(r" \[E-\d+\]", "", bullet))
                self.assert_gap(self.run_check(), "uncited-claim", file="brief.md",
                                line=self.line_of(re.sub(r" \[E-\d+\]", "", bullet)))
                self.write("brief.md", original)

    def test_a_citation_on_a_continuation_line_counts(self) -> None:
        self.edit("brief.md", "first market [E-3]", "first market\n  [E-3]")
        self.assert_clean(self.run_check())

    def test_uncited_bullets_are_fine_in_a_reviewed_brief(self) -> None:
        self.use_reviewed()
        self.edit("brief.md", "None yet: research has not run.\n\n## Counter-evidence",
                  "- Teams already skip standups.\n\n## Counter-evidence")
        self.assert_clean(self.run_check())

    def test_a_fact_row_that_nothing_cites_is_a_note_not_a_gap(self) -> None:
        self.add_row()
        result = self.run_check()
        self.assert_clean(result)
        notes = [n for n in self.notes_of(result) if "E-11" in n]
        self.assertEqual(len(notes), 1, result.stdout)
        self.assertIn("evidence.md:", notes[0])

    def test_a_contested_row_cited_outside_counter_evidence_is_a_note(self) -> None:
        self.add_row(confidence="contested", tier="3", source="https://forum.example.com/thread/other")
        self.edit("brief.md", "in the first market [E-3]", "in the first market [E-3] [E-11]")
        result = self.run_check()
        self.assert_clean(result)
        self.assertTrue(any("E-11" in n and "Counter-evidence" in n for n in self.notes_of(result)), result.stdout)

    def test_a_hedge_word_in_the_judgements_is_a_note_not_a_gap(self) -> None:
        for word in HEDGES:
            with self.subTest(word=word):
                original = self.read()
                self.edit("brief.md", "It is likely that some", f"It is {word} true that some")
                result = self.run_check()
                self.assert_clean(result)
                self.assertTrue(any(word in n and "brief.md" in n for n in self.notes_of(result)), result.stdout)
                self.write("brief.md", original)

    def test_the_seven_probability_terms_raise_no_note(self) -> None:
        bullets = "".join(f"- It is {term} that the pilot starts [E-4]\n" for term in TERMS)
        self.edit("brief.md", "- It is likely that some of the first ten contacts would try a paid pilot [E-4]\n",
                  bullets)
        result = self.run_check()
        self.assert_clean(result)
        self.assertEqual(self.notes_of(result), [])

    def test_a_hedge_word_outside_the_judgements_is_not_noted(self) -> None:
        self.edit("brief.md", "nobody notices until a task slips.", "nobody probably notices until a task slips.")
        self.assertEqual(self.notes_of(self.run_check()), [])


@unittest.skipIf(NODE is None, "node is not installed")
class EvidenceTableTest(CheckCase):
    def test_a_missing_evidence_file_or_brief_is_bad_input(self) -> None:
        (self.folder / "evidence.md").unlink()
        self.assert_refused(self.run_check(), "evidence.md")
        (self.folder / "brief.md").unlink()
        self.assert_refused(self.run_check(), "brief.md")

    def test_a_missing_folder_or_a_folder_in_place_of_a_file_is_bad_input(self) -> None:
        self.assert_refused(self.run_check(folder=self.root / "nowhere"))
        (self.folder / "evidence.md").unlink()
        (self.folder / "evidence.md").mkdir()
        self.assert_refused(self.run_check(), "evidence.md")

    def test_a_file_over_5_mib_is_bad_input(self) -> None:
        for name in ("brief.md", "evidence.md"):
            with self.subTest(name=name):
                original = self.read(name)
                self.write(name, original + "x" * (5 * 1024 * 1024 + 1))
                self.assert_refused(self.run_check(), "5 MiB")
                self.write(name, original)

    def test_a_file_with_no_table_is_bad_input(self) -> None:
        self.write("evidence.md", "# Evidence\n\nNothing yet.\n")
        self.assert_refused(self.run_check(), "evidence.md", "table")

    def test_a_header_other_than_the_columns_is_bad_input(self) -> None:
        for old, new in (("| id | claim |", "| id | text |"),
                         ("| confidence | question |", "| question | confidence |"),
                         (" | question |\n| ---", " |\n| ---")):
            with self.subTest(new=new):
                original = self.read("evidence.md")
                self.edit("evidence.md", old, new)
                self.assert_refused(self.run_check(), "header")
                self.write("evidence.md", original)

    def test_a_header_with_no_separator_line_is_bad_input(self) -> None:
        self.edit("evidence.md", "| --- | --- | --- | --- | --- | --- | --- | --- |\n", "")
        self.assert_refused(self.run_check(), "separator")

    def test_a_row_with_another_number_of_cells_is_bad_input(self) -> None:
        self.edit("evidence.md", "| fact | user | | 2026-12-15 |", "| fact | user | 2026-12-15 |")
        self.assert_refused(self.run_check(), "cells")

    def test_a_second_table_or_a_row_after_a_blank_line_is_bad_input(self) -> None:
        self.write("evidence.md", self.read("evidence.md") + "\n| a | b |\n| - | - |\n| 1 | 2 |\n")
        self.assert_refused(self.run_check(), "evidence.md")
        self.write("evidence.md", self.read("evidence.md").replace("| E-8 |", "\n| E-8 |"))
        self.assert_refused(self.run_check(), "evidence.md")

    def test_a_line_that_starts_with_a_pipe_and_does_not_end_with_one_is_bad_input(self) -> None:
        for where, text in (("inside", "| E-9 | broken row | fact | user | | 2026-12 | likely | Q-1\n"),
                            ("outside", "\nSome text\n| not closed\n"), ("escaped", "\n| ends escaped \\|\n")):
            with self.subTest(where=where):
                original = self.read("evidence.md")
                self.write("evidence.md", original + text)
                result = self.run_check()
                self.assert_refused(result, "evidence.md")
                self.write("evidence.md", original)

    def test_an_open_pipe_line_in_the_brief_is_bad_input_but_not_inside_a_fence(self) -> None:
        self.edit("brief.md", "## Status quo\n", "## Status quo\n\n| open row\n")
        self.assert_refused(self.run_check(), "brief.md")
        self.edit("brief.md", "| open row\n", "```\n| open row\n```\n")
        self.assert_clean(self.run_check())

    def test_a_pipe_inside_a_cell_is_written_with_a_backslash(self) -> None:
        self.set_cell("E-1", "claim", "About 41% run a daily standup \\| or a chat thread")
        self.assert_clean(self.run_check())

    def test_header_matching_ignores_case_and_spacing(self) -> None:
        self.edit("evidence.md", "| id | claim | kind |", "|  ID  |  Claim  |  KIND |")
        self.assert_clean(self.run_check())


@unittest.skipIf(NODE is None, "node is not installed")
class EvidenceRowTest(CheckCase):
    def assert_row_gap(self, kind: str, eid: str, *needles: str) -> None:
        found = self.assert_gap(self.run_check(), kind, *needles, file="evidence.md")
        self.assertIn(self.line_of(f"| {eid} |", "evidence.md"), [g[1] for g in found])

    def test_an_evidence_id_in_another_form_is_a_gap(self) -> None:
        for bad in ("E1", "e-1", "E-01", "E-0", "F-1", ""):
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-8", "id", bad)
                found = self.assert_gap(self.run_check(), "bad-evidence-id", file="evidence.md")
                self.assertEqual(found[0][1], self.line_of("2024 vendor survey", "evidence.md"))
                self.write("evidence.md", original)

    def test_an_evidence_id_used_twice_is_a_gap_on_the_second(self) -> None:
        self.set_cell("E-8", "id", "E-7")
        found = self.assert_gap(self.run_check(), "duplicate-id", "E-7", file="evidence.md")
        self.assertEqual(found[0][1], self.line_of("2024 vendor survey", "evidence.md"))

    def test_an_empty_claim_is_a_gap(self) -> None:
        self.set_cell("E-1", "claim", "")
        self.assert_row_gap("empty-claim", "E-1")

    def test_a_kind_that_is_not_listed_is_a_gap(self) -> None:
        for bad in ("rumour", "Fact", ""):
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-5", "kind", bad)
                self.assert_row_gap("bad-kind", "E-5")
                self.write("evidence.md", original)

    def test_a_source_in_another_form_is_a_gap(self) -> None:
        bads = ["see the report", "ftp://files.example.org/a.pdf", "https://", "http://exa mple.org/a", "",
                "[report](https://example.org/a)", "User", "Not found", "https://me:secret@example.org/a",
                "www.example.org/report"]
        for bad in bads:
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-5", "source", bad)
                self.assert_row_gap("bad-source", "E-5")
                self.write("evidence.md", original)

    def test_an_http_and_an_https_url_are_both_fine(self) -> None:
        self.set_cell("E-5", "source", "http://pricing.example.org/meeting-tools?plan=team#prices")
        self.assert_clean(self.run_check())

    def test_a_fact_needs_a_url_or_user(self) -> None:
        for source in ("Estimate: 2 × 3", "not found"):
            with self.subTest(source=source):
                original = self.read("evidence.md")
                self.set_cell("E-1", "source", source)
                self.set_cell("E-1", "tier", "")
                self.set_cell("E-1", "confidence", "likely")
                self.assert_row_gap("fact-no-source", "E-1")
                self.write("evidence.md", original)

    def test_a_fact_with_user_as_its_source_passes(self) -> None:
        self.assertIn("| fact | user |", self.read("evidence.md"))
        self.assert_clean(self.run_check())

    def test_not_found_is_allowed_for_an_assumption_and_for_a_data_gap_question(self) -> None:
        self.assertIn("| assumption | not found |", self.read("evidence.md"))
        self.set_cell("E-7", "kind", "fact")
        self.assert_clean(self.run_check())
        self.set_cell("E-7", "question", "Q-1")
        self.assert_row_gap("fact-no-source", "E-7")

    def test_not_found_on_an_opinion_or_an_estimate_outside_a_data_gap_is_a_gap(self) -> None:
        for kind in ("opinion", "estimate"):
            with self.subTest(kind=kind):
                original = self.read("evidence.md")
                self.set_cell("E-7", "kind", kind)
                self.set_cell("E-7", "question", "Q-1")
                self.assert_row_gap("bad-source", "E-7")
                self.write("evidence.md", original)

    def test_an_estimate_needs_the_estimate_form_and_arithmetic(self) -> None:
        self.set_cell("E-3", "source", "https://example.org/a")
        self.set_cell("E-3", "tier", "2")
        self.assert_row_gap("bad-source", "E-3", "Estimate:")
        self.set_cell("E-3", "source", "Estimate: about a third of them")
        self.set_cell("E-3", "tier", "")
        self.assert_row_gap("estimate-no-arithmetic", "E-3")
        self.set_cell("E-3", "source", "Estimate:")
        self.assert_row_gap("estimate-no-arithmetic", "E-3")

    def test_each_arithmetic_operator_between_numbers_is_accepted(self) -> None:
        for text in ("38,000 × 41%", "38000 * 0.41", "38000 x 0.41", "38000x0.41", "38,000 / 4", "38 + 4", "38 - 4",
                     "38000 = 15580", "40,000 × 10% × 5", "(1 + 2) * 3",
                     "40,000 companies × 10% remote × 5% likely buyers"):
            with self.subTest(text=text):
                self.set_cell("E-3", "source", f"Estimate: {text}")
                self.assert_clean(self.run_check())

    def test_numbers_without_an_operator_are_not_arithmetic(self) -> None:
        for text in ("38,000 companies 41 percent", "a box 4 times", "many companies", "40-5 companies"):
            with self.subTest(text=text):
                self.set_cell("E-3", "source", f"Estimate: {text}")
                self.assert_row_gap("estimate-no-arithmetic", "E-3")

    def test_a_date_or_a_year_range_is_not_arithmetic(self) -> None:
        for text in ("based on data from 2026-03", "from the 2024-2026 survey", "data of 2026-03-15",
                     "the 2026/03 survey"):
            with self.subTest(text=text):
                self.set_cell("E-3", "source", f"Estimate: {text}")
                self.assert_row_gap("estimate-no-arithmetic", "E-3")

    def test_a_date_next_to_real_arithmetic_still_passes(self) -> None:
        for text in ("2026-03 users × 5", "from the 2024-2026 survey: 40 - 5", "2026-03 count / 4"):
            with self.subTest(text=text):
                self.set_cell("E-3", "source", f"Estimate: {text}")
                self.assert_clean(self.run_check())

    def test_a_url_needs_a_tier_and_other_sources_have_none(self) -> None:
        self.set_cell("E-5", "tier", "")
        self.assert_row_gap("bad-tier", "E-5")
        self.set_cell("E-5", "tier", "4")
        self.assert_row_gap("bad-tier", "E-5")
        self.set_cell("E-5", "tier", "2")
        for eid in ("E-4", "E-3", "E-7"):
            with self.subTest(eid=eid):
                original = self.read("evidence.md")
                self.set_cell(eid, "tier", "1")
                self.assert_row_gap("bad-tier", eid)
                self.write("evidence.md", original)

    def test_a_date_in_another_form_is_a_gap(self) -> None:
        for bad in ("", "26-01", "2026-13", "2026-02-30", "2026/03", "March 2026", "2026-3", "2026-12-15T10:00",
                    "0900"):
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-5", "date", bad)
                self.assert_row_gap("bad-date", "E-5")
                self.write("evidence.md", original)

    def test_a_year_a_month_and_a_day_are_all_dates(self) -> None:
        for good in ("2026", "2026-03", "2026-03-31", "2024-02-29"):
            with self.subTest(good=good):
                self.set_cell("E-5", "date", good)
                self.assertNotIn("bad-date", {g[2] for g in self.gaps_of(self.run_check())})

    def test_a_date_after_today_is_a_gap(self) -> None:
        for bad in ("2027", "2027-01", "2026-12-16"):
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-5", "date", bad)
                self.assert_row_gap("bad-date", "E-5", "future")
                self.write("evidence.md", original)
        self.set_cell("E-5", "date", "2026-12")
        self.assert_clean(self.run_check())

    def test_a_confidence_that_is_not_listed_is_a_gap(self) -> None:
        for bad in ("certain", "Likely", ""):
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-5", "confidence", bad)
                self.assert_row_gap("bad-confidence", "E-5")
                self.write("evidence.md", original)

    def test_a_question_cell_that_names_nothing_in_the_brief_is_a_gap(self) -> None:
        for bad in ("Q-9", "P-9"):
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-5", "question", bad)
                self.assert_row_gap("unknown-question", "E-5", bad)
                self.write("evidence.md", original)

    def test_a_question_cell_in_another_form_is_a_gap(self) -> None:
        for bad in ("", "X-1", "Q1", "Q-0", "q-1", "Q-1, Q-2"):
            with self.subTest(bad=bad):
                original = self.read("evidence.md")
                self.set_cell("E-5", "question", bad)
                self.assert_row_gap("bad-question", "E-5")
                self.write("evidence.md", original)

    def test_a_premise_or_a_question_may_be_the_question_of_a_row(self) -> None:
        self.set_cell("E-5", "question", "P-1")
        self.assert_clean(self.run_check())
        self.set_cell("E-5", "question", "Q-3")
        self.assert_clean(self.run_check())


@unittest.skipIf(NODE is None, "node is not installed")
class ConfidenceRulesTest(CheckCase):
    def test_a_tier_3_row_cannot_be_established_or_likely(self) -> None:
        for confidence in ("established", "likely"):
            with self.subTest(confidence=confidence):
                original = self.read("evidence.md")
                self.set_cell("E-6", "confidence", confidence)
                found = self.assert_gap(self.run_check(), "tier-confidence", "tier 3", file="evidence.md")
                self.assertEqual(found[0][1], self.line_of("| E-6 |", "evidence.md"))
                self.write("evidence.md", original)

    def test_a_tier_3_row_may_be_emerging_contested_or_speculative(self) -> None:
        for confidence in ("emerging", "contested", "speculative"):
            with self.subTest(confidence=confidence):
                self.set_cell("E-6", "confidence", confidence)
                self.assert_clean(self.run_check())

    def test_an_established_tier_3_row_is_reported_once(self) -> None:
        self.set_cell("E-6", "confidence", "established")
        result = self.run_check()
        self.assertEqual(len([g for g in self.gaps_of(result) if "E-6" in g[3]]), 1, result.stdout)

    def test_established_needs_two_distinct_sites_of_tier_1_or_2(self) -> None:
        self.set_cell("E-2", "source", "https://survey.example.org/other-page")
        result = self.run_check()
        for eid in ("E-1", "E-2"):
            self.assert_gap(result, "established-support", "two", file="evidence.md",
                            line=self.line_of(f"| {eid} |", "evidence.md"))

    def test_the_www_prefix_does_not_make_another_site(self) -> None:
        self.set_cell("E-2", "source", "https://www.survey.example.org/other-page")
        self.assert_gap(self.run_check(), "established-support", file="evidence.md")
        self.set_cell("E-2", "source", "https://survey.example.org/a")
        self.set_cell("E-1", "source", "https://www.survey.example.org/b")
        self.assert_gap(self.run_check(), "established-support", file="evidence.md")

    def test_another_host_of_the_same_domain_is_another_site(self) -> None:
        self.set_cell("E-2", "source", "https://data.survey.example.org/other-page")
        self.assert_clean(self.run_check())

    def test_the_host_is_compared_without_case_and_port(self) -> None:
        self.set_cell("E-2", "source", "https://SURVEY.example.org/other-page")
        self.assert_gap(self.run_check(), "established-support", file="evidence.md")

    def test_a_trailing_dot_on_the_host_does_not_make_another_site(self) -> None:
        for source in ("https://survey.example.org./other-page", "https://www.survey.example.org./other-page"):
            with self.subTest(source=source):
                original = self.read("evidence.md")
                self.set_cell("E-2", "source", source)
                self.assert_gap(self.run_check(), "established-support", file="evidence.md")
                self.write("evidence.md", original)

    def test_an_opinion_on_another_site_does_not_corroborate_a_fact(self) -> None:
        self.set_cell("E-2", "kind", "opinion")
        self.set_cell("E-2", "confidence", "likely")
        self.assert_gap(self.run_check(), "established-support", file="evidence.md",
                        line=self.line_of("| E-1 |", "evidence.md"))

    def test_established_with_one_source_only_is_a_gap(self) -> None:
        self.set_cell("E-2", "question", "Q-3")
        result = self.run_check()
        self.assert_gap(result, "established-support", file="evidence.md", line=self.line_of("| E-1 |", "evidence.md"))
        self.assert_gap(result, "established-support", file="evidence.md", line=self.line_of("| E-2 |", "evidence.md"))

    def test_tier_3_sites_do_not_count_toward_established(self) -> None:
        self.set_cell("E-2", "tier", "3")
        self.set_cell("E-2", "confidence", "emerging")
        self.assert_gap(self.run_check(), "established-support", file="evidence.md",
                        line=self.line_of("| E-1 |", "evidence.md"))

    def test_a_third_source_of_the_question_may_back_a_row_that_is_not_established(self) -> None:
        self.set_cell("E-2", "confidence", "likely")
        self.assert_clean(self.run_check())

    def test_a_user_row_cannot_be_established(self) -> None:
        self.set_cell("E-4", "confidence", "established")
        self.assert_gap(self.run_check(), "established-support", "user", file="evidence.md",
                        line=self.line_of("| E-4 |", "evidence.md"))

    def test_an_assumption_or_an_opinion_with_a_url_cannot_be_established(self) -> None:
        for kind in ("assumption", "opinion"):
            with self.subTest(kind=kind):
                original = self.read("evidence.md")
                self.add_row(eid="E-11", kind=kind, source="https://third.example.org/page", tier="1",
                             confidence="established", question="Q-1")
                self.assert_gap(self.run_check(), "established-support", kind, file="evidence.md",
                                line=self.line_of("| E-11 |", "evidence.md"))
                self.write("evidence.md", original)

    def test_a_fact_with_a_url_and_two_sites_may_still_be_established(self) -> None:
        self.add_row(eid="E-11", kind="fact", source="https://third.example.org/page", tier="1",
                     confidence="established", question="Q-1")
        self.assert_clean(self.run_check())

    def test_an_estimate_or_an_assumption_cannot_be_established(self) -> None:
        for eid in ("E-3", "E-7"):
            with self.subTest(eid=eid):
                original = self.read("evidence.md")
                self.set_cell(eid, "confidence", "established")
                self.assert_gap(self.run_check(), "established-support", file="evidence.md",
                                line=self.line_of(f"| {eid} |", "evidence.md"))
                self.write("evidence.md", original)


@unittest.skipIf(NODE is None, "node is not installed")
class StaleTest(CheckCase):
    def stale_row(self, date: str, confidence: str = "likely", kind: str = "fact") -> subprocess.CompletedProcess:
        self.set_cell("E-5", "kind", kind)
        self.set_cell("E-5", "date", date)
        self.set_cell("E-5", "confidence", confidence)
        return self.run_check()

    def test_a_fact_older_than_18_months_is_stale_by_default(self) -> None:
        result = self.stale_row("2024-05")
        found = self.assert_gap(result, "stale", "E-5", "18", file="evidence.md")
        self.assertEqual(found[0][1], self.line_of("| E-5 |", "evidence.md"))
        self.assert_only_kinds(result, "stale")

    def test_the_boundary_is_the_end_of_the_period_against_today_minus_the_months(self) -> None:
        for date, stale in (("2025-06-15", False), ("2025-06-14", True), ("2025-06", False), ("2025-05", True),
                            ("2025", False), ("2024", True)):
            with self.subTest(date=date):
                result = self.stale_row(date)
                if stale:
                    self.assert_gap(result, "stale", file="evidence.md")
                else:
                    self.assert_clean(result)

    def test_the_months_can_be_changed(self) -> None:
        self.stale_row("2024-05")
        self.assert_clean(self.run_check("--stale-months", "40"))
        self.assert_gap(self.run_check("--stale-months", "3"), "stale", "3", file="evidence.md")

    def test_the_date_can_be_changed(self) -> None:
        self.assert_clean(self.run_check())
        later = subprocess.run([NODE, str(self.script), str(self.folder), "--today", "2028-12-15"],
                               capture_output=True, text=True, check=False)
        self.assertEqual(later.returncode, 1, later.stdout)
        self.assertIn("stale", later.stdout)

    def test_a_contested_or_speculative_fact_is_not_flagged(self) -> None:
        self.assertEqual(self.stale_row("2024-05", "contested").returncode, 0)
        self.assertEqual(self.stale_row("2024-05", "speculative").returncode, 0)

    def test_old_rows_that_are_not_facts_are_not_flagged(self) -> None:
        for kind in ("estimate", "opinion", "assumption"):
            with self.subTest(kind=kind):
                result = self.stale_row("2024-05", "likely", kind)
                self.assertNotIn("stale", {g[2] for g in self.gaps_of(result)})

    def test_the_sample_row_dated_2024_is_contested_and_so_not_flagged(self) -> None:
        self.assertIn("| 2024-05 | contested |", self.read("evidence.md"))
        self.assert_clean(self.run_check())


@unittest.skipIf(NODE is None, "node is not installed")
class OptionsTest(CheckCase):
    def test_a_bad_call_is_refused_with_exit_2_and_a_reason(self) -> None:
        cases = [
            [], ["--json"], [str(self.folder), str(self.folder)], [str(self.folder), "--frobnicate"],
            [str(self.folder), "--stale-months"], [str(self.folder), "--stale-months", "0"],
            [str(self.folder), "--stale-months", "abc"], [str(self.folder), "--stale-months", "-3"],
            [str(self.folder), "--stale-months", "1.5"], [str(self.folder), "--stale-months", "1201"],
            [str(self.folder), "--stale-months", "6", "--stale-months", "7"], [str(self.folder), "--today"],
            [str(self.folder), "--today", "tomorrow"], [str(self.folder), "--today", "2026-02-30"],
            [str(self.folder), "--today", "2026-12-15", "--today", "2026-12-16"],
            [str(self.folder), "--today", "1800-01-01"],
        ]
        for args in cases:
            with self.subTest(args=args):
                result = subprocess.run([NODE, str(self.script), *args], capture_output=True, text=True, check=False)
                self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertNotEqual(result.stderr.strip(), "")

    def test_the_options_may_come_before_the_folder(self) -> None:
        result = subprocess.run([NODE, str(self.script), "--json", "--today", "2026-12-15", str(self.folder)],
                                capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)


@unittest.skipIf(NODE is None, "node is not installed")
class HostileInputTest(CheckCase):
    """Long odd lines finish quickly: the patterns are linear."""

    def finishes(self, name: str, old: str, new: str) -> None:
        self.edit(name, old, new)
        started = time.monotonic()
        result = self.run_check(timeout=40)
        self.assertLess(time.monotonic() - started, 20)
        self.assertIn(result.returncode, (0, 1, 2), result.stderr)

    def test_a_question_with_many_dashes_and_no_status(self) -> None:
        self.finishes("brief.md", Q1, "- Q-1: " + "a — " * 60000)

    def test_a_line_of_citation_openers(self) -> None:
        self.finishes("brief.md", "That makes roughly", "- " + "[E-" * 50000 + " That makes roughly")

    def test_a_premise_with_a_long_reason(self) -> None:
        self.finishes("brief.md", P1, "- P-1 (proposal: " + "x" * 300000 + "): text")

    def test_a_very_long_heading(self) -> None:
        self.finishes("brief.md", "## Status quo\n", "## " + "x" * 300000 + "\n")

    def test_a_long_estimate_and_long_cells(self) -> None:
        self.finishes("evidence.md", "Estimate: 38,000 companies × 41% = about 15,600 teams",
                      "Estimate: " + "1 " * 100000 + "z")
        self.set_cell("E-1", "claim", "c" * 300000)
        self.set_cell("E-2", "source", "https://" + "a" * 300000 + ".example.net/x")
        self.assertIn(self.run_check(timeout=40).returncode, (0, 1))

    def test_a_long_run_of_blanks_after_a_digit(self) -> None:
        self.finishes("evidence.md", "Estimate: 38,000 companies × 41% = about 15,600 teams",
                      "Estimate: 1" + " " * 300000 + "z")

    def test_many_rows(self) -> None:
        rows = "".join(f"| E-{n} | claim {n} | opinion | user | | 2026-10 | speculative | Q-3 |\n"
                       for n in range(100, 6000))
        self.write("evidence.md", self.read("evidence.md").rstrip("\n") + "\n" + rows)
        self.assertIn(self.run_check(timeout=40).returncode, (0, 1))


if __name__ == "__main__":
    unittest.main()

"""Shape of the eval suite in evals/ (SPEC-20261213-eval-suite).

The suite itself runs by hand with `claude plugin eval`, since it costs model calls;
these tests only check that its files are well formed.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
EVALS = REPO / "evals"
GRADER_TYPES = {"regex", "tool_used", "tool_order", "file_exists", "llm", "baseline"}
DETERMINISTIC = {"regex", "tool_used", "tool_order", "file_exists"}
PROMPT_KEYS = {"schema_version", "name", "description", "tags", "plugins", "runs", "expected_outcome", "model",
               "max_turns", "timeout_seconds", "allowed_tools", "disallowed_tools", "append_system_prompt", "env"}
KEY_SHAPES = re.compile(
    r"AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,}|gh[pous]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY"
)


def frontmatter(text: str) -> dict[str, str]:
    """Top-level `key: value` lines of a `---` frontmatter block."""
    match = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not match:
        return {}
    pairs = (re.match(r"^(\w+):\s*(.*)$", line) for line in match.group(1).splitlines())
    return {m.group(1): m.group(2).strip() for m in pairs if m}


def case_yaml(case: Path) -> dict[str, str]:
    """Top-level and `context:` keys of case.yaml, flattened (`context.scaffold_script`)."""
    path = case / "case.yaml"
    if not path.exists():
        return {}
    values, section = {}, ""
    for line in path.read_text(encoding="utf-8").splitlines():
        top = re.match(r"^(\w+):\s*(.*)$", line)
        nested = re.match(r"^  (\w+):\s*(.*)$", line)
        if top:
            section = top.group(1)
            values[section] = top.group(2).strip()
        elif nested and section:
            values[f"{section}.{nested.group(1)}"] = nested.group(2).strip()
    return values


def tags(case: Path) -> set[str]:
    raw = case_yaml(case).get("tags") or frontmatter(read(case / "prompt.md")).get("tags", "")
    return {t.strip() for t in raw.strip("[]").split(",") if t.strip()}


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8") if path.exists() else ""


def cases() -> list[Path]:
    return sorted(d for d in EVALS.iterdir() if (d / "prompt.md").exists() or (d / "case.yaml").exists())


def grader_types(case: Path) -> list[str]:
    return [frontmatter(read(g)).get("type", "") for g in sorted((case / "graders").glob("*.md"))]


def case_problems(case: Path) -> list[str]:
    """Every way a case folder breaks REQ-1, REQ-6 or REQ-7; empty when it is well formed."""
    problems = []
    if (case / "case.yaml").exists():
        meta = case_yaml(case)
        if meta.get("schema_version") != '"1.1"' or not meta.get("name"):
            problems.append('case.yaml needs schema_version: "1.1" and a name')
    unknown = set(frontmatter(read(case / "prompt.md"))) - PROMPT_KEYS
    if unknown:
        problems.append(f"prompt.md has keys the runner rejects: {sorted(unknown)}")
    types = grader_types(case)
    if not types:
        problems.append("no grader in graders/")
    problems += [f"grader type {t!r} is not a documented type" for t in types if t not in GRADER_TYPES]
    script = case_yaml(case).get("context.scaffold_script")
    if script:
        path = case / script
        if not path.exists():
            problems.append(f"scaffold script {script} is missing")
        elif subprocess.run(["sh", "-n", str(path)], capture_output=True).returncode != 0:
            problems.append(f"{script} does not pass sh -n")
    for path in sorted(p for p in case.rglob("*") if p.is_file()):
        if KEY_SHAPES.search(read(path)):
            problems.append(f"{path.name} holds something shaped like a key")
    return problems


class ShapeTest(unittest.TestCase):
    """SPEC-20261213-eval-suite AC-1."""

    def test_there_are_cases(self):
        self.assertGreaterEqual(len(cases()), 7)

    def test_every_case_is_well_formed(self):
        for case in cases():
            with self.subTest(case=case.name):
                self.assertEqual(case_problems(case), [])

    def test_a_case_without_a_grader_is_caught(self):
        with tempfile.TemporaryDirectory() as temp:
            copy = Path(temp) / "case"
            shutil.copytree(cases()[0], copy)
            shutil.rmtree(copy / "graders")
            self.assertIn("no grader in graders/", case_problems(copy))

    def test_broken_files_and_a_key_are_caught(self):
        with tempfile.TemporaryDirectory() as temp:
            copy = Path(temp) / "case"
            shutil.copytree(cases()[0], copy)
            (copy / "fixture.sh").write_text("if then fi\n", encoding="utf-8")
            (copy / "notes.txt").write_text("AKIA" + "Q" * 16 + "\n", encoding="utf-8")
            (copy / "case.yaml").write_text("tags: [x]\ncontext:\n  scaffold_script: fixture.sh\n", encoding="utf-8")
            prompt = read(copy / "prompt.md")
            (copy / "prompt.md").write_text(prompt.replace("max_turns:", "turns:", 1), encoding="utf-8")
            problems = case_problems(copy)
            self.assertIn('case.yaml needs schema_version: "1.1" and a name', problems)
            self.assertIn("prompt.md has keys the runner rejects: ['turns']", problems)
            self.assertIn("fixture.sh does not pass sh -n", problems)
            self.assertIn("notes.txt holds something shaped like a key", problems)

    def test_the_readme_names_every_case(self):
        readme = read(EVALS / "README.md")
        for case in cases():
            with self.subTest(case=case.name):
                self.assertIn(f"`{case.name}`", readme)

    def test_every_case_is_tuning_or_held_out(self):
        for case in cases():
            with self.subTest(case=case.name):
                self.assertEqual(len(tags(case) & {"tuning", "held-out"}), 1)


class CasesTest(unittest.TestCase):
    """SPEC-20261213-eval-suite AC-2 and AC-3."""

    def by_tag(self, tag: str) -> list[Path]:
        return [c for c in cases() if tag in tags(c)]

    def test_reviewer_cases(self):
        reviewer = self.by_tag("reviewer")
        defects = [c for c in reviewer if "defect" in tags(c)]
        controls = [c for c in reviewer if "control" in tags(c)]
        self.assertEqual(len(defects), 3)
        self.assertGreaterEqual(len(controls), 1)
        for case in reviewer:
            with self.subTest(case=case.name):
                self.assertTrue(case_yaml(case).get("context.scaffold_script"), "a reviewer case needs a fixture")
                self.assertIn("regex", grader_types(case))

    def test_skill_cases_are_deterministic(self):
        skill = self.by_tag("skill")
        self.assertEqual(len(skill), 3)
        for case in skill:
            with self.subTest(case=case.name):
                types = grader_types(case)
                self.assertTrue(types)
                self.assertLessEqual(set(types), DETERMINISTIC)


if __name__ == "__main__":
    unittest.main()

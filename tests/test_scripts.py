"""Tests for scripts/render-agents, scripts/check-names and scripts/check-private-names.

Each test copies packs/ and scripts/ into a temporary folder, changes the copy,
and runs the script there, so the real tree is never touched.
Run: python3 -m unittest discover -s tests
"""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
AGENTS = Path("packs/dev/skills/dev/references/agents")


class Sandbox(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        shutil.copytree(REPO / "packs", self.tmp / "packs")
        shutil.copytree(REPO / "scripts", self.tmp / "scripts", ignore=shutil.ignore_patterns("__pycache__"))
        self.env = {**os.environ, "CODEX_HOME": str(self.tmp / "no-codex")}

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_script(self, name, *args, stdin=None):
        return subprocess.run(
            (sys.executable, str(self.tmp / "scripts" / name), *args),
            cwd=self.tmp, env=self.env, input=stdin, capture_output=True, text=True, check=False,
        )

    def write(self, rel, text):
        path = self.tmp / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path


def skill(name):
    return f"---\nname: {name}\ndescription: test\n---\n\n# {name}\n"


class RenderAgentsTest(Sandbox):
    def test_clean_tree_is_up_to_date(self):
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_dotfiles_and_folders_in_generated_dirs_are_not_orphans(self):
        self.write(AGENTS / "claude/.DS_Store", "x")
        (self.tmp / AGENTS / "codex/sub").mkdir()
        self.assertEqual(self.run_script("render-agents", "--check").returncode, 0)
        self.assertEqual(self.run_script("render-agents").returncode, 0)
        self.assertTrue((self.tmp / AGENTS / "claude/.DS_Store").exists())

    def test_removed_source_leaves_an_orphan(self):
        (self.tmp / AGENTS / "finisher.md").unlink()
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("orphaned: packs/dev/skills/dev/references/agents/claude/dev-finisher.md", result.stdout)

    def test_two_skills_cannot_produce_the_same_agent_name(self):
        shutil.copytree(self.tmp / "packs/dev/skills/dev", self.tmp / "packs/dev/skills/dev-extra")
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 2)
        self.assertIn("is also produced by", result.stderr)

    def test_name_must_match_pack_and_role(self):
        path = self.tmp / AGENTS / "builder.md"
        text = path.read_text(encoding="utf-8").replace("name: dev-builder", "name: nexus-builder")
        path.write_text(text, encoding="utf-8")
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 2)
        self.assertIn("name must be dev-builder", result.stderr)


class CheckNamesTest(Sandbox):
    def assert_error(self, text):
        result = self.run_script("check-names")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn(text, result.stderr)

    def test_clean_tree_passes(self):
        result = self.run_script("check-names")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_skill_without_pack_prefix(self):
        self.write("packs/dev/skills/review/SKILL.md", skill("review"))
        self.assert_error("name review must be dev or dev-<skill>")

    def test_repeated_pack_name(self):
        self.write("packs/dev/skills/dev-dev/SKILL.md", skill("dev-dev"))
        self.assert_error("name dev-dev must be dev or dev-<skill>")

    def test_skill_missing_from_pack_json(self):
        self.write("packs/dev/skills/dev-extra/SKILL.md", skill("dev-extra"))
        self.assert_error("not listed in packs/dev/pack.json")

    def test_quoted_name_is_read_without_quotes(self):
        path = self.tmp / "packs/dev/skills/dev/SKILL.md"
        path.write_text(path.read_text(encoding="utf-8").replace("name: dev\n", 'name: "dev"\n', 1), encoding="utf-8")
        self.assertEqual(self.run_script("check-names").returncode, 0)

    def test_pack_folder_without_pack_json(self):
        (self.tmp / "packs/blog/pack.json").unlink()
        self.assert_error("packs/blog: no pack.json")

    def test_skill_entry_without_path(self):
        self.write("packs/blog/pack.json", '{"id": "blog", "skills": {"flow": {"name": "blog"}}}')
        self.assert_error("skill flow needs a relative path inside the pack")

    def test_malformed_skills_does_not_crash(self):
        self.write("packs/blog/pack.json", '{"id": "blog", "skills": []}')
        self.assert_error("must be an object whose skills is an object")

    def test_catalog_row_for_a_missing_pack(self):
        catalog = self.tmp / "packs/core/skills/nexus/references/packs.md"
        text = catalog.read_text(encoding="utf-8")
        extra = "| `dev` | `dev` |\n| `qa` | `qa` | x | x |\n| `dev` | `dev` |"
        catalog.write_text(text.replace("| `dev` | `dev` |", extra, 1), encoding="utf-8")
        result = self.run_script("check-names")
        self.assertEqual(result.returncode, 1)
        self.assertIn("row for pack qa, which has no entry skill", result.stderr)
        self.assertIn("pack dev has more than one row", result.stderr)

    def test_catalog_missing_a_pack(self):
        catalog = self.tmp / "packs/core/skills/nexus/references/packs.md"
        lines = [line for line in catalog.read_text(encoding="utf-8").splitlines() if not line.startswith("| `dev` |")]
        catalog.write_text("\n".join(lines) + "\n", encoding="utf-8")
        self.assert_error("no row for pack dev (entry skill dev)")


class CheckPrivateNamesTest(Sandbox):
    def setUp(self):
        super().setUp()
        subprocess.run(("git", "init", "-q"), cwd=self.tmp, check=True)
        self.write(".git/info/private-names", "# test list\nAcme Pilot\n")

    def test_text_with_a_name_fails(self):
        result = self.run_script("check-private-names", "--text", stdin="tested on acme pilot today\n")
        self.assertEqual(result.returncode, 1)
        self.assertIn("stdin:1: Acme Pilot", result.stderr)

    def test_commit_message_comment_lines_are_skipped(self):
        message = self.write("msg", "feat: add a thing\n# Acme Pilot\n")
        self.assertEqual(self.run_script("check-private-names", "--message", str(message)).returncode, 0)

    def test_staged_lines_under_packs_are_checked(self):
        self.write("packs/dev/skills/dev/note.md", "Used by Acme Pilot.\n")
        subprocess.run(("git", "add", "packs/dev/skills/dev/note.md"), cwd=self.tmp, check=True)
        result = self.run_script("check-private-names", "--staged")
        self.assertEqual(result.returncode, 1)
        self.assertIn("packs/dev/skills/dev/note.md:1: Acme Pilot", result.stderr)

    def test_no_list_skips(self):
        (self.tmp / ".git/info/private-names").unlink()
        self.assertEqual(self.run_script("check-private-names", "--text", stdin="Acme Pilot\n").returncode, 0)


if __name__ == "__main__":
    unittest.main()

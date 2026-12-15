"""Tests for scripts/render-agents, scripts/check-names and scripts/check-private-names.

Each test copies skills/, packs.json, scripts/ and agents/ (when present) into a temporary folder, changes the copy,
and runs the script there, so the real tree is never touched.
Run: python3 -m unittest discover -s tests
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
AGENTS = Path("skills/nexus-dev/references/agents")


class Sandbox(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        shutil.copytree(REPO / "skills", self.tmp / "skills")
        shutil.copy(REPO / "packs.json", self.tmp / "packs.json")
        shutil.copytree(REPO / "scripts", self.tmp / "scripts", ignore=shutil.ignore_patterns("__pycache__"))
        if (REPO / "agents").is_dir():
            shutil.copytree(REPO / "agents", self.tmp / "agents")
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

    def edit_pack(self, pack, change):
        """Rewrite one pack of the sandbox packs.json as change(old pack) returns it."""
        path = self.tmp / "packs.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        packs = {**data["packs"], pack: change(data["packs"][pack])}
        path.write_text(json.dumps({**data, "packs": packs}), encoding="utf-8")


def skill(name):
    return f"---\nname: {name}\ndescription: test\n---\n\n# {name}\n"


class RenderAgentsTest(Sandbox):
    def test_clean_tree_is_up_to_date(self):
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_dotfiles_and_folders_in_generated_dirs_are_not_orphans(self):
        self.write(AGENTS / "claude/.hidden.md", "x")
        (self.tmp / AGENTS / "codex/sub.toml").mkdir()
        self.assertEqual(self.run_script("render-agents", "--check").returncode, 0)
        self.assertEqual(self.run_script("render-agents").returncode, 0)
        self.assertTrue((self.tmp / AGENTS / "claude/.hidden.md").exists())
        self.assertTrue((self.tmp / AGENTS / "codex/sub.toml").is_dir())

    def test_removed_source_leaves_an_orphan(self):
        (self.tmp / AGENTS / "finisher.md").unlink()
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("orphaned: skills/nexus-dev/references/agents/claude/dev-finisher.md", result.stdout)

    def test_missing_root_agent_is_out_of_date(self):
        (self.tmp / "agents/dev-builder.md").unlink(missing_ok=True)
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("out of date: agents/dev-builder.md", result.stdout)

    def test_extra_root_agent_is_an_orphan(self):
        self.write("agents/dev-ghost.md", "x")
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("orphaned: agents/dev-ghost.md", result.stdout)

    def test_dotfiles_and_folders_in_root_agents_are_not_orphans(self):
        self.assertEqual(self.run_script("render-agents").returncode, 0)
        self.write("agents/.hidden.md", "x")
        (self.tmp / "agents/sub.md").mkdir()
        self.assertEqual(self.run_script("render-agents", "--check").returncode, 0)
        self.assertEqual(self.run_script("render-agents").returncode, 0)
        self.assertTrue((self.tmp / "agents/.hidden.md").exists())

    def test_root_file_without_the_marker_survives_a_plain_run(self):
        self.write("agents/README.md", "# Notes written by hand\n")
        check = self.run_script("render-agents", "--check")
        self.assertEqual(check.returncode, 1)
        self.assertIn("orphaned: agents/README.md", check.stdout)
        result = self.run_script("render-agents")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue((self.tmp / "agents/README.md").is_file())
        self.assertIn("left in place", result.stdout)
        self.assertIn("agents/README.md", result.stdout)
        self.assertNotIn("removed: agents/README.md", result.stdout)

    def test_generated_looking_root_orphan_is_removed_by_a_plain_run(self):
        copy = (self.tmp / "agents/dev-builder.md").read_text(encoding="utf-8")
        self.assertIn("<!-- nexus-agent builder v", copy)
        self.write("agents/dev-ghost.md", copy)
        result = self.run_script("render-agents")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("removed: agents/dev-ghost.md", result.stdout)
        self.assertFalse((self.tmp / "agents/dev-ghost.md").exists())
        self.assertTrue((self.tmp / "agents/dev-builder.md").is_file())

    def test_md_file_in_a_root_agents_subfolder_is_an_orphan(self):
        self.write("agents/x/y.md", "x")
        self.write("agents/.hidden/z.md", "x")
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("orphaned: agents/x/y.md", result.stdout)
        self.assertNotIn("z.md", result.stdout)
        self.assertEqual(self.run_script("render-agents").returncode, 0)
        self.assertTrue((self.tmp / "agents/x/y.md").is_file())

    def test_codex_agent_also_names_the_codex_plugin_cache(self):
        self.assertEqual(self.run_script("render-agents").returncode, 0)
        text = (self.tmp / AGENTS / "codex/dev-builder.toml").read_text(encoding="utf-8")
        self.assertIn("`.agents/skills/nexus-dev/`", text)
        self.assertIn("plugins/cache/vogle/nexus/", text)
        claude = (self.tmp / AGENTS / "claude/dev-builder.md").read_text(encoding="utf-8")
        self.assertNotIn("plugins/cache", claude)

    def test_root_agent_names_the_plugin_skill_folder(self):
        self.assertEqual(self.run_script("render-agents").returncode, 0)
        plugin_path = "`${CLAUDE_PLUGIN_ROOT}/skills/nexus-dev/`"
        root = (self.tmp / "agents/dev-builder.md").read_text(encoding="utf-8")
        local = (self.tmp / AGENTS / "claude/dev-builder.md").read_text(encoding="utf-8")
        self.assertIn(f"from the nexus-dev skill folder ({plugin_path}): ", root)
        self.assertNotIn("${CLAUDE_PLUGIN_ROOT}", local)
        root_rest = [line for line in root.splitlines() if not line.startswith("Read these files first")]
        local_rest = [line for line in local.splitlines() if not line.startswith("Read these files first")]
        self.assertEqual(root_rest, local_rest)

    def copy_dev_skill(self, folder):
        """A copy of the dev skill, agent sources included, at skills/<folder>."""
        shutil.copytree(self.tmp / "skills/nexus-dev", self.tmp / f"skills/{folder}")

    def test_two_skills_cannot_produce_the_same_agent_name(self):
        self.copy_dev_skill("nexus-dev-extra")
        entry = {"name": "nexus:dev-extra", "path": "skills/nexus-dev-extra"}
        self.edit_pack("dev", lambda pack: {**pack, "skills": {**pack["skills"], "extra": entry}})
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

    def test_skill_folder_listed_by_no_pack(self):
        self.copy_dev_skill("nexus-dev-extra")
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 2)
        self.assertIn("error: skills/nexus-dev-extra: ", result.stderr)
        self.assertIn("packs.json", result.stderr)
        self.assertNotIn("is also produced by", result.stderr)

    def test_pack_comes_from_packs_json(self):
        data = json.loads((self.tmp / "packs.json").read_text(encoding="utf-8"))
        flow = data["packs"]["dev"]["skills"]["flow"]
        self.edit_pack("dev", lambda pack: {**pack, "skills": {}})
        self.edit_pack("blog", lambda pack: {**pack, "skills": {**pack["skills"], "dev-flow": flow}})
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 2)
        self.assertIn("name must be blog-builder", result.stderr)

    def test_codex_model_names_in_agent_sources_are_checked(self):
        self.write("no-codex/models_cache.json", json.dumps({"models": []}))
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertRegex(result.stderr, rf"(?m)^warning: .* used at (?:\S+, )*{AGENTS.as_posix()}/[a-z]+\.md:[0-9]+")

    def test_missing_packs_json(self):
        (self.tmp / "packs.json").unlink()
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 2)
        self.assertIn("error: packs.json: missing", result.stderr)

    def test_packs_json_is_not_json(self):
        self.write("packs.json", "{")
        result = self.run_script("render-agents", "--check")
        self.assertEqual(result.returncode, 2)
        self.assertIn("error: packs.json: ", result.stderr)


class CheckNamesTest(Sandbox):
    def assert_error(self, text):
        result = self.run_script("check-names")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn(text, result.stderr)

    def test_listed_name_differs_from_skill_md(self):
        self.write("skills/nexus-dev-extra/SKILL.md", skill("nexus:dev-other"))
        entry = {"name": "nexus:dev-extra", "path": "skills/nexus-dev-extra"}
        self.edit_pack("dev", lambda pack: {**pack, "skills": {**pack["skills"], "extra": entry}})
        self.assert_error("names nexus:dev-extra, but its SKILL.md says nexus:dev-other")

    def test_listed_path_outside_skills_folder(self):
        self.write("elsewhere/nexus-dev-extra/SKILL.md", skill("nexus:dev-extra"))
        entry = {"name": "nexus:dev-extra", "path": "elsewhere/nexus-dev-extra"}
        self.edit_pack("dev", lambda pack: {**pack, "skills": {**pack["skills"], "extra": entry}})
        self.assert_error("path elsewhere/nexus-dev-extra must be skills/<folder>")

    def add_dev_skill(self, name, folder=None):
        """A SKILL.md under skills/<folder>, listed under the dev pack; folder defaults to the name with : as -."""
        folder = folder or name.replace(":", "-")
        self.write(f"skills/{folder}/SKILL.md", skill(name))
        entry = {"name": name, "path": f"skills/{folder}"}
        self.edit_pack("dev", lambda pack: {**pack, "skills": {**pack["skills"], name: entry}})

    def test_clean_tree_passes(self):
        result = self.run_script("check-names")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_listed_skill_with_pack_prefix_passes(self):
        self.add_dev_skill("nexus:dev-extra")
        result = self.run_script("check-names")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_skill_without_nexus_prefix(self):
        self.add_dev_skill("review")
        self.assert_error("skills/review/SKILL.md: name review must be nexus:dev or nexus:dev-<skill>")

    def test_skill_of_an_unknown_pack(self):
        self.add_dev_skill("nexus:qa")
        self.assert_error("skills/nexus-qa/SKILL.md: name nexus:qa must be nexus:dev or nexus:dev-<skill>")

    def test_repeated_pack_name(self):
        self.add_dev_skill("nexus:dev-dev")
        self.assert_error("name nexus:dev-dev must be nexus:dev or nexus:dev-<skill>")

    def test_hub_name_outside_the_core_pack(self):
        self.add_dev_skill("nexus", folder="nexus-hub")
        self.assert_error("skills/nexus-hub/SKILL.md: name nexus must be nexus:dev or nexus:dev-<skill>")

    def test_folder_must_be_the_name_with_dashes(self):
        self.add_dev_skill("nexus:dev-extra", folder="dev-extra")
        self.assert_error("skills/dev-extra/SKILL.md: folder dev-extra must be nexus-dev-extra")

    def test_skill_missing_from_packs_json(self):
        self.write("skills/nexus-dev-extra/SKILL.md", skill("nexus:dev-extra"))
        self.assert_error("skills/nexus-dev-extra/SKILL.md: not listed in packs.json")

    def test_quoted_name_is_read_without_quotes(self):
        path = self.tmp / "skills/nexus-dev/SKILL.md"
        text = path.read_text(encoding="utf-8").replace("name: nexus:dev\n", 'name: "nexus:dev"\n', 1)
        self.assertIn('name: "nexus:dev"\n', text)
        path.write_text(text, encoding="utf-8")
        self.assertEqual(self.run_script("check-names").returncode, 0)

    def test_missing_packs_json(self):
        (self.tmp / "packs.json").unlink()
        self.assert_error("packs.json: missing")

    def test_packs_json_is_not_json(self):
        self.write("packs.json", "{")
        try:
            json.loads("{")
        except json.JSONDecodeError as error:
            expected = f"packs.json: {error}"
        self.assert_error(expected)

    def test_packs_is_not_an_object(self):
        self.write("packs.json", '{"packs": []}')
        self.assert_error("packs.json: packs must be an object of pack objects")

    def test_malformed_skills_does_not_crash(self):
        self.edit_pack("blog", lambda pack: {**pack, "skills": []})
        self.assert_error("packs.json: pack blog: skills must be an object")

    def test_skill_entry_without_path(self):
        self.edit_pack("blog", lambda pack: {**pack, "skills": {"flow": {"name": "blog"}}})
        self.assert_error("pack blog: skill flow needs a string name and a safe relative path")

    def test_skill_path_outside_the_repository(self):
        flow = {"name": "blog", "path": "../outside/blog"}
        self.edit_pack("blog", lambda pack: {**pack, "skills": {"flow": flow}})
        self.assert_error("pack blog: skill flow needs a string name and a safe relative path")

    def test_catalog_row_for_a_missing_pack(self):
        catalog = self.tmp / "skills/nexus/references/packs.md"
        text = catalog.read_text(encoding="utf-8")
        row = "| `dev` | `nexus:dev` |"
        self.assertIn(row, text)
        extra = f"{row}\n| `zz` | `nexus:zz` | x | x |\n{row}"
        catalog.write_text(text.replace(row, extra, 1), encoding="utf-8")
        result = self.run_script("check-names")
        self.assertEqual(result.returncode, 1)
        self.assertIn("row for pack zz, which has no entry skill", result.stderr)
        self.assertIn("pack dev has more than one row", result.stderr)

    def test_catalog_missing_a_pack(self):
        catalog = self.tmp / "skills/nexus/references/packs.md"
        lines = [line for line in catalog.read_text(encoding="utf-8").splitlines() if not line.startswith("| `dev` |")]
        catalog.write_text("\n".join(lines) + "\n", encoding="utf-8")
        self.assert_error("no row for pack dev (entry skill nexus:dev)")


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

    def stage(self, path, text):
        self.write(path, text)
        subprocess.run(("git", "add", path), cwd=self.tmp, check=True)

    def test_staged_lines_under_skills_are_checked(self):
        self.stage("skills/nexus-dev/note.md", "Used by Acme Pilot.\n")
        result = self.run_script("check-private-names", "--staged")
        self.assertEqual(result.returncode, 1)
        self.assertIn("skills/nexus-dev/note.md:1: Acme Pilot", result.stderr)

    def test_staged_lines_in_packs_json_are_checked(self):
        self.stage("packs.json", '{\n  "description": "for Acme Pilot"\n}\n')
        result = self.run_script("check-private-names", "--staged")
        self.assertEqual(result.returncode, 1)
        self.assertIn("packs.json:2: Acme Pilot", result.stderr)

    def test_staged_lines_under_root_agents_are_checked(self):
        self.stage("agents/dev-note.md", "Used by Acme Pilot.\n")
        result = self.run_script("check-private-names", "--staged")
        self.assertEqual(result.returncode, 1)
        self.assertIn("agents/dev-note.md:1: Acme Pilot", result.stderr)

    def test_staged_lines_under_claude_plugin_are_checked(self):
        self.stage(".claude-plugin/plugin.json", '{\n  "description": "for Acme Pilot"\n}\n')
        result = self.run_script("check-private-names", "--staged")
        self.assertEqual(result.returncode, 1)
        self.assertIn(".claude-plugin/plugin.json:2: Acme Pilot", result.stderr)

    def test_staged_lines_anywhere_that_ships_are_checked(self):
        # The marketplace installs the whole repository, so every path but the design notes ships.
        for path in ("evals/case/prompt.md", "hooks/hooks.json", "README.md", "THIRD_PARTY_NOTICES", "new/file.txt"):
            with self.subTest(path=path):
                self.stage(path, "Used by Acme Pilot.\n")
                result = self.run_script("check-private-names", "--staged")
                self.assertEqual(result.returncode, 1)
                self.assertIn(f"{path}:1: Acme Pilot", result.stderr)
                subprocess.run(("git", "rm", "-q", "--cached", path), cwd=self.tmp, check=True)

    def test_a_path_with_a_space_is_named_plainly(self):
        self.stage("with space.md", "Used by Acme Pilot.\n")
        result = self.run_script("check-private-names", "--staged")
        self.assertIn("with space.md:1: Acme Pilot", result.stderr)

    def test_a_root_design_file_is_checked_now_that_the_notes_live_in_docs(self):
        self.stage("Nexus_Design.md", "Used by Acme Pilot.\n")
        result = self.run_script("check-private-names", "--staged")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Nexus_Design.md:1: Acme Pilot", result.stderr)

    def test_staged_lines_under_docs_are_checked_now_that_the_repository_is_public(self):
        self.stage("docs/note.md", "Used by Acme Pilot.\n")
        result = self.run_script("check-private-names", "--staged")
        self.assertEqual(result.returncode, 1)
        self.assertIn("docs/note.md:1: Acme Pilot", result.stderr)

    def test_no_list_skips(self):
        (self.tmp / ".git/info/private-names").unlink()
        self.assertEqual(self.run_script("check-private-names", "--text", stdin="Acme Pilot\n").returncode, 0)


if __name__ == "__main__":
    unittest.main()

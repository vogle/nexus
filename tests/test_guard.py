"""Tests for the plugin guard: hooks/hooks.json and skills/nexus/scripts/guard.mjs (SPEC-20261213-plugin-guard)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
GUARD = REPO / "skills" / "nexus" / "scripts" / "guard.mjs"
HOOKS = REPO / "hooks" / "hooks.json"
NODE = shutil.which("node")
COMMAND = 'node "${CLAUDE_PLUGIN_ROOT}/skills/nexus/scripts/guard.mjs"'


class HooksFileTest(unittest.TestCase):
    """SPEC-20261213-plugin-guard AC-1."""

    def test_both_matchers_run_the_guard(self):
        hooks = json.loads(HOOKS.read_text(encoding="utf-8"))["hooks"]["PreToolUse"]
        by_matcher = {entry["matcher"]: entry["hooks"] for entry in hooks}
        self.assertEqual(set(by_matcher), {"Edit|Write|MultiEdit|NotebookEdit", "Bash"})
        for entries in by_matcher.values():
            self.assertEqual([(e["type"], e["command"]) for e in entries], [("command", COMMAND)])


@unittest.skipIf(NODE is None, "node is not installed")
class GuardCase(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name) / "project"
        self.root.mkdir()

    def tearDown(self):
        self.temp.cleanup()

    def run_guard(self, payload, raw=None):
        data = raw if raw is not None else json.dumps({"cwd": str(self.root), **payload})
        started = time.monotonic()
        env = {**os.environ, "CLAUDE_PROJECT_DIR": str(self.root)}
        result = subprocess.run([NODE, str(GUARD)], input=data, capture_output=True, text=True,
                                cwd=self.root, env=env, timeout=10)
        self.assertLess(time.monotonic() - started, 1.0, "the guard took a second or more")
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def decision(self, payload):
        out = self.run_guard(payload)
        if not out.strip():
            return None, ""
        body = json.loads(out)["hookSpecificOutput"]
        self.assertEqual(body["hookEventName"], "PreToolUse")
        return body["permissionDecision"], body["permissionDecisionReason"]

    def edit(self, path, tool="Edit"):
        return self.decision({"tool_name": tool, "tool_input": {"file_path": str(self.root / path)}})

    def bash(self, command):
        return self.decision({"tool_name": "Bash", "tool_input": {"command": command}})


class ProtectedTest(GuardCase):
    """SPEC-20261213-plugin-guard AC-2."""

    def test_default_patterns_ask(self):
        for path in (".env", ".env.local", "config/app-secret.txt", "certs/server.pem", "deploy/id.key",
                     "sub/.env"):
            with self.subTest(path=path):
                decision, reason = self.edit(path)
                self.assertEqual(decision, "ask")
                self.assertIn(path, reason)

    def test_every_file_tool_asks(self):
        for tool in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
            with self.subTest(tool=tool):
                self.assertEqual(self.edit(".env", tool)[0], "ask")

    def test_notebook_path_key(self):
        decision, _ = self.decision({"tool_name": "NotebookEdit",
                                     "tool_input": {"notebook_path": str(self.root / "keys/a.key")}})
        self.assertEqual(decision, "ask")

    def test_patterns_come_from_project_yaml(self):
        (self.root / ".nexus").mkdir()
        (self.root / ".nexus" / "project.yaml").write_text(
            'schema_version: 1\nprotected:                # comment\n  - "data/**"\n  - \'*.sqlite\'\n'
            "decisions:\n  protected: { source: user }\n", encoding="utf-8")
        decision, reason = self.edit("data/raw/x.csv")
        self.assertEqual(decision, "ask")
        self.assertIn("data/**", reason)
        self.assertEqual(self.edit("db/app.sqlite")[0], "ask")
        self.assertIsNone(self.edit(".env")[0], "a project list replaces the defaults")

    def write_project(self, text):
        (self.root / ".nexus").mkdir(exist_ok=True)
        (self.root / ".nexus" / "project.yaml").write_text(text, encoding="utf-8")

    def test_a_list_at_column_zero_is_read(self):
        self.write_project('protected:\n- ".env"\n- "*.pem"\nlanguage:\n  docs: en\n')
        self.assertEqual(self.edit(".env")[0], "ask")
        self.assertEqual(self.edit("a.pem")[0], "ask")

    def test_comments_inside_the_list_are_skipped(self):
        self.write_project('protected:\n  # keep these\n  - ".env"\n# a note\n\n  - "*.pem"\n')
        self.assertEqual(self.edit("a.pem")[0], "ask")

    def test_gitignore_style_patterns(self):
        self.write_project('protected:\n  - "secrets/"\n  - "/config/prod.yaml"\n  - "[Ss]ecret.txt"\n'
                           '  - "certs/*.crt"\n')
        self.assertEqual(self.edit("secrets/a.txt")[0], "ask")
        self.assertEqual(self.edit("config/prod.yaml")[0], "ask")
        self.assertIsNone(self.edit("x/config/prod.yaml")[0])
        self.assertEqual(self.edit("Secret.txt")[0], "ask")
        self.assertEqual(self.edit("certs/a.crt")[0], "ask")

    def test_a_leading_slash_anchors_a_plain_name(self):
        self.write_project('protected:\n  - "/local.cfg"\n')
        self.assertEqual(self.edit("local.cfg")[0], "ask")
        self.assertIsNone(self.edit("sub/local.cfg")[0])

    def test_case_does_not_matter(self):
        for path in (".ENV", "Certs/A.PEM"):
            with self.subTest(path=path):
                self.assertEqual(self.edit(path)[0], "ask")

    def test_a_link_to_a_protected_file_asks(self):
        (self.root / ".env").write_text("A=1\n", encoding="utf-8")
        (self.root / "settings.txt").symlink_to(self.root / ".env")
        self.assertEqual(self.edit("settings.txt")[0], "ask")

    def test_a_nested_repository_is_its_own_root(self):
        tree = self.root / ".claude" / "worktrees" / "w1"
        tree.mkdir(parents=True)
        (tree / ".git").write_text("gitdir: elsewhere\n", encoding="utf-8")
        payload = {"cwd": str(tree), "tool_name": "Edit",
                   "tool_input": {"file_path": str(tree / ".github" / "workflows" / "ci.yml")}}
        self.assertEqual(self.decision(payload)[0], "ask")

    def test_the_project_stays_a_root_from_a_nested_repository(self):
        (self.root / ".git").mkdir()
        nested = self.root / "sub"
        nested.mkdir()
        (nested / ".git").mkdir()
        for path in (".env", ".github/workflows/ci.yml", ".nexus/dev.yaml"):
            with self.subTest(path=path):
                payload = {"cwd": str(nested), "tool_name": "Edit",
                           "tool_input": {"file_path": str(self.root / path)}}
                self.assertEqual(self.decision(payload)[0], "ask")

    def test_the_project_stays_a_root_from_an_outside_repository(self):
        other = Path(self.temp.name) / "other"
        (other / ".git").mkdir(parents=True)
        payload = {"cwd": str(other), "tool_name": "Edit", "tool_input": {"file_path": str(self.root / "REVIEW.md")}}
        self.assertEqual(self.decision(payload)[0], "ask")

    def test_a_repository_above_the_project_is_not_a_root(self):
        (Path(self.temp.name) / ".git").mkdir()
        self.write_project('protected:\n  - "data/**"\n')
        self.assertIsNone(self.edit(".env")[0], "the outer repository's defaults must not apply")

    def test_a_linked_working_folder_still_finds_the_nested_repository(self):
        nested = self.root / "sub"
        (nested / ".git").mkdir(parents=True)
        link = Path(self.temp.name) / "link"
        link.symlink_to(self.root)
        payload = {"cwd": str(link / "sub"), "tool_name": "Edit",
                   "tool_input": {"file_path": str(nested / ".github" / "workflows" / "ci.yml")}}
        self.assertEqual(self.decision(payload)[0], "ask")

    def test_an_outside_repository_is_not_a_root(self):
        other = Path(self.temp.name) / "other"
        (other / ".git").mkdir(parents=True)
        payload = {"cwd": str(other), "tool_name": "Edit", "tool_input": {"file_path": str(other / "tsconfig.json")}}
        self.assertIsNone(self.decision(payload)[0])

    def test_a_link_to_a_missing_protected_file_asks(self):
        (self.root / "d2").symlink_to(self.root / ".env.local")
        self.assertEqual(self.edit("d2")[0], "ask")

    def test_an_empty_list_protects_nothing(self):
        (self.root / ".nexus").mkdir()
        (self.root / ".nexus" / "project.yaml").write_text("protected: []\nlanguage:\n  - x\n", encoding="utf-8")
        self.assertIsNone(self.edit(".env")[0])

    def test_a_flow_list_is_read(self):
        (self.root / ".nexus").mkdir()
        (self.root / ".nexus" / "project.yaml").write_text('protected: [".env", \'*.db\']  # two\n', encoding="utf-8")
        self.assertEqual(self.edit("a/b.db")[0], "ask")
        self.assertEqual(self.edit(".env")[0], "ask")
        self.assertIsNone(self.edit("x.pem")[0])

    def test_plain_files_and_outside_paths_pass(self):
        self.assertIsNone(self.edit("src/main.py")[0])
        self.assertIsNone(self.edit("src/environment.ts")[0])
        outside = Path(self.temp.name) / "elsewhere" / ".env"
        self.assertIsNone(self.decision({"tool_name": "Write", "tool_input": {"file_path": str(outside)}})[0])

    def test_relative_paths_resolve_against_cwd(self):
        decision, _ = self.decision({"tool_name": "Edit", "tool_input": {"file_path": ".env"}})
        self.assertEqual(decision, "ask")


class GateFileTest(GuardCase):
    """SPEC-20261213-plugin-guard AC-3."""

    GATES = (".nexus/dev.yaml", ".nexus/project.yaml", "REVIEW.md", ".github/workflows/ci.yml",
             ".gitlab-ci.yml", ".githooks/pre-commit", ".husky/pre-push", ".pre-commit-config.yaml",
             "lefthook.yml", ".eslintrc.json", "eslint.config.mjs", ".prettierrc", "prettier.config.js",
             "tsconfig.json", "tsconfig.build.json", "biome.json", "ruff.toml", ".ruff.toml", ".flake8",
             "mypy.ini", "pytest.ini", "jest.config.ts", "vitest.config.ts", ".golangci.yml", "clippy.toml",
             ".rubocop.yml", ".swiftlint.yml", "web/.eslintrc.cjs", "packages/a/tsconfig.json")

    def test_gate_files_ask(self):
        for path in self.GATES:
            with self.subTest(path=path):
                decision, reason = self.edit(path)
                self.assertEqual(decision, "ask")
                self.assertIn("checks", reason)

    def test_gate_files_ignore_case_and_cover_git_config(self):
        for path in ("ReView.md", ".GitHub/workflows/ci.yml", ".git/config"):
            with self.subTest(path=path):
                self.assertEqual(self.edit(path)[0], "ask")

    def test_look_alikes_pass(self):
        for path in ("src/eslint_helper.js", "docs/REVIEW-notes.md", "src/tsconfig.ts", "package.json",
                     "pyproject.toml", ".github/ISSUE_TEMPLATE/bug.md"):
            with self.subTest(path=path):
                self.assertIsNone(self.edit(path)[0])


class BashTest(GuardCase):
    """SPEC-20261213-plugin-guard AC-4."""

    DENIED = (
        "git commit --no-verify -m wip",
        "git commit -n -m wip",
        "git commit -anm wip",
        "git push --no-verify",
        "git merge --no-verify topic",
        "git -c core.hooksPath=/dev/null commit -m x",
        "git -c core.hooksPath= commit -m x",
        "git config core.hooksPath /tmp/none",
        "git config --local core.hooksPath .nohooks",
        "git config --unset core.hooksPath",
        "git push --force",
        "git push -f origin main",
        "git push origin main --force-with-lease",
        "git push --force-with-lease=main:abc origin main",
        "git push --mirror backup",
        "git push origin +main",
        "git push origin +HEAD:refs/heads/main",
        "npm test && git commit --no-verify -m x",
        "cd repo; git push -f",
        "git -C sub push -f",
        "git --git-dir=.git --work-tree=. push --force",
        "echo $(git push --force)",
        "true || git commit -n -m x",
        "ls | git push -f",
        "make\ngit push --force",
        "sudo git push -f",
        "GIT_TRACE=1 git push --force",
        "git --config-env=core.hooksPath=HOOKS commit -m x",
        "git --config-env core.hooksPath=HOOKS commit -m x",
        "if true; then git push -f; fi",
        "while true; do git push -f; done",
        "{ git push -f; }",
        "! git push -f",
        "bash -c 'git push -f'",
        'sh -c "git commit --no-verify -m x"',
        'eval "git push -f"',
        "git commit --no-verif -m x",
        "git push --mirro backup",
        "git push --force-w origin topic",
        "git push --forc",
        "sudo -u bob git push -f",
        "env -i git push -f",
        "timeout 10 git push -f",
        "nice git push -f",
        "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x",
        "g\\it push -f",
        "git commit -m x -n",
        "git push -uf origin topic",
        "GIT_CONFIG_PARAMETERS=\"'core.hooksPath'='/dev/null'\" git commit -m x",
        "export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null; git commit -m x",
        "diff <(git push -f) x",
        "exec -a foo git push -f",
        "git commit -uno --no-verify",
        "git commit -am x -n",
        "git commit -mdone --no-verify",
        "git push origin -- +topic",
        "git push -- origin +topic",
        "git config -- core.hooksPath /tmp/none",
        "git config --local -- core.hooksPath x",
        "git config --unset -- core.hooksPath",
        "git config -- core.hooksPath -nohooks",
    )
    ALLOWED = (
        "git push",
        "git push origin main",
        "git commit -m 'skip with --no-verify next time'",
        'git commit -m "do not use git push --force"',
        "echo --no-verify --force",
        "git log --force",
        "git config --get core.hooksPath",
        "git config core.hooksPath",
        "git config --get core.hooksPath '^/'",
        'git commit -m "fix; git push -f now"',
        'git commit -m "a \\" --no-verify"',
        "git commit --allow-empty -mdone",
        'git commit -m"refactoring"',
        "git commit -uno -m x",
        "git commit -m -n",
        "git commit --message -n",
        "git config core.hooksPath 2>/dev/null || echo none",
        "git config core.hooksPath > out.txt",
        "git push -o ci.skip origin topic",
        "git push --follow-tags",
        "echo git push -f",
        "git commit -am -n",
        'git commit -m "x" -- -n',
        "git push origin -- --force",
        "git config -- core.hooksPath",
        "git config --get -- core.hooksPath",
        "git status",
        "grep -- --no-verify docs/notes.md",
        "git push --tags",
        "git add -f build/out.txt",
        "git commit --amend -m x",
    )

    def test_bypasses_are_denied(self):
        for command in self.DENIED:
            with self.subTest(command=command):
                decision, reason = self.bash(command)
                self.assertEqual(decision, "deny")
                self.assertIn("!", reason)

    def test_ordinary_commands_pass(self):
        for command in self.ALLOWED:
            with self.subTest(command=command):
                self.assertIsNone(self.bash(command)[0])


class FailOpenTest(GuardCase):
    """SPEC-20261213-plugin-guard AC-5."""

    def test_bad_input_gives_no_decision(self):
        for raw in ("", "not json", "[]", "null", '{"tool_name": 3}', '{"tool_name": "Edit"}',
                    '{"tool_name": "Bash", "tool_input": {"command": 5}}'):
            with self.subTest(raw=raw):
                self.assertEqual(self.run_guard({}, raw=raw), "")

    def test_unknown_tool_gives_no_decision(self):
        payload = {"tool_name": "Read", "tool_input": {"file_path": str(self.root / ".env")}}
        self.assertEqual(self.run_guard(payload), "")

    def test_unreadable_project_yaml_gives_no_decision(self):
        (self.root / ".nexus").mkdir()
        (self.root / ".nexus" / "project.yaml").mkdir()
        payload = {"tool_name": "Edit", "tool_input": {"file_path": str(self.root / ".env")}}
        self.assertEqual(self.run_guard(payload), "")


if __name__ == "__main__":
    unittest.main()

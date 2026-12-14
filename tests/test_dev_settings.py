"""The dev pack's settings template agrees with its schema."""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REFS = ROOT / "skills" / "nexus-dev" / "references"


def template_block(template_text, name):
    """Return {key: value} for the keys under `<name>:` in the template."""
    values, inside = {}, False
    for line in template_text.splitlines():
        if line.startswith(f"{name}:"):
            inside = True
            continue
        if inside and line and not line.startswith(" "):
            break
        match = re.match(r"^  (\w+):\s*(\S+)", line)
        if inside and match:
            values[match.group(1)] = match.group(2)
    return values


def git_block(template_text):
    """Return {key: value} for the keys under `git:` in the template."""
    return template_block(template_text, "git")


class GitSettingsTest(unittest.TestCase):
    def setUp(self):
        schema = json.loads((REFS / "dev-schema.json").read_text(encoding="utf-8"))
        self.git_schema = schema["properties"]["git"]["properties"]
        self.template = git_block((REFS / "dev-template.yaml").read_text(encoding="utf-8"))

    def test_every_template_git_value_is_allowed_by_the_schema(self):
        for key, value in self.template.items():
            with self.subTest(key=key):
                self.assertIn(key, self.git_schema)
                allowed = self.git_schema[key].get("enum")
                if allowed:
                    self.assertIn(value, allowed)

    def test_commit_and_push_can_run_without_asking(self):
        self.assertEqual(self.git_schema["commit"]["enum"], ["ask", "auto"])
        self.assertEqual(self.git_schema["push"]["enum"], ["ask", "never", "auto"])

    def test_the_template_asks_by_default(self):
        self.assertEqual(self.template.get("commit"), "ask")
        self.assertEqual(self.template.get("push"), "ask")


class ReviewSettingsTest(unittest.TestCase):
    """SPEC-20261213-other-host-review AC-1."""

    def test_other_host_is_a_boolean_that_defaults_to_false(self):
        schema = json.loads((REFS / "dev-schema.json").read_text(encoding="utf-8"))
        other_host = schema["properties"]["review"]["properties"]["other_host"]
        self.assertEqual(other_host["type"], "boolean")
        self.assertIs(other_host["default"], False)
        self.assertIs(schema["properties"]["review"]["additionalProperties"], False)

    def test_the_template_ships_it_off(self):
        template = (REFS / "dev-template.yaml").read_text(encoding="utf-8")
        self.assertEqual(template_block(template, "review").get("other_host"), "false")

    def test_every_template_review_key_is_in_the_schema(self):
        schema = json.loads((REFS / "dev-schema.json").read_text(encoding="utf-8"))
        allowed = schema["properties"]["review"]["properties"]
        template = template_block((REFS / "dev-template.yaml").read_text(encoding="utf-8"), "review")
        self.assertTrue(template)
        for key, value in template.items():
            with self.subTest(key=key):
                self.assertIn(key, allowed)
                self.assertIn(value, ("true", "false"))

    def test_the_schema_keeps_its_inline_style(self):
        text = (REFS / "dev-schema.json").read_text(encoding="utf-8")
        self.assertIn('"enum": ["ask", "auto"]', text)


if __name__ == "__main__":
    unittest.main()

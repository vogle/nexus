"""Tests for THIRD_PARTY_NOTICES: the files it lists, their one-line notices, and the copies in each skill folder.

The notices file has one section per source. In a section, `Notice:` gives the text every file under
`Adapted text` must carry near its top, and the files under `Ideas and structure only` must exist.
A `License:` line names a file under licenses/, or starts with `none` for a source that came with no licence text.
A file that carries a Notice must be listed under that source's `Adapted text`, so a list that loses
entries fails too.
Run: python3 -m unittest discover -s tests
"""

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
NOTICES = REPO / "THIRD_PARTY_NOTICES"
SKILL_FOLDERS = ("skills/nexus", "skills/nexus-dev", "skills/nexus-arch", "skills/nexus-qa", "skills/nexus-idea")
SEARCHED = ("skills", "agents")
HEAD_LINES = 20
ENTRY = re.compile(r"^  - (\S+)$")
LICENSE_PATH = re.compile(r"\((licenses/[^)\s]+)\)")
DESCRIPTION = re.compile(r"^ {8}\S")
GROUPS = {"Adapted text": "adapted", "Ideas and structure only": "ideas"}


def read(path):
    return path.read_text(encoding="utf-8")


def sections(text):
    """Return {source name: {"notice": str, "license": [paths], "adapted": [paths], "ideas": [paths]}}.

    Raises ValueError on a line inside a file list that is neither an entry nor its description,
    or on an entry outside a list, so a typo cannot drop entries without notice.
    """
    result = {}
    lines = text.splitlines()
    current = None
    group = None
    for number, line in enumerate(lines, 1):
        following = lines[number] if number < len(lines) else ""
        if line and set(following) == {"-"} and len(following) == len(line):
            current = result.setdefault(line, {"notice": None, "license": [], "license_text": "",
                                                                "adapted": [], "ideas": []})
            group = None
        elif current is None or set(line) == {"-"}:
            continue
        elif line.startswith("Notice:"):
            current["notice"] = line.split(":", 1)[1].strip()
        elif line.startswith("License:"):
            current["license"] = LICENSE_PATH.findall(line)
            current["license_text"] = line.split(":", 1)[1].strip()
        elif line.split(" (")[0].rstrip(":") in GROUPS:
            group = GROUPS[line.split(" (")[0].rstrip(":")]
        elif not line.strip():
            group = None
        elif group:
            match = ENTRY.match(line)
            if match:
                current[group].append(match.group(1))
            elif not DESCRIPTION.match(line):
                raise ValueError(f"THIRD_PARTY_NOTICES:{number}: not an entry or its description: {line!r}")
        elif line.lstrip().startswith("- "):
            raise ValueError(f"THIRD_PARTY_NOTICES:{number}: entry outside a file list: {line!r}")
    return result


def matching(pattern):
    return sorted(REPO.glob(pattern)) if "*" in pattern else [REPO / pattern]


def head(path):
    return "\n".join(read(path).splitlines()[:HEAD_LINES])


class NoticesTest(unittest.TestCase):
    def setUp(self):
        self.sections = sections(read(NOTICES))

    def test_every_source_has_a_notice_and_files(self):
        expected = {"MoAI-ADK", "Everything Claude Code (ECC)", "humanizer", "MoAI-Cowork", "im-not-ai",
                    "textlint presets", "arc42", "C4 model", "gstack office-hours", "superpowers brainstorming",
                    "pm-skills", "startup-skill", "claude-skills-founder", "deep-research (robertnowell)",
                    "sleuth", "Anthropic knowledge-work-plugins", "Anthropic deep-research skill",
                    "Anthropic claude-cookbooks", "ICD 203"}
        self.assertEqual(set(self.sections), expected)
        for name, section in self.sections.items():
            with self.subTest(source=name):
                self.assertTrue(section["notice"], "no Notice: line")
                self.assertTrue(section["adapted"] or section["ideas"], "no files listed")

    def test_every_listed_path_exists(self):
        for name, section in self.sections.items():
            for pattern in section["adapted"] + section["ideas"]:
                with self.subTest(source=name, path=pattern):
                    files = matching(pattern)
                    self.assertTrue(files and all(path.is_file() for path in files), "no such file")

    def test_every_license_path_exists(self):
        for name, section in self.sections.items():
            with self.subTest(source=name):
                if section["license_text"].startswith("none"):
                    self.assertEqual(section["license"], [], "License: none names a file")
                    continue
                self.assertTrue(section["license"], "no License: line naming a licenses/ path")
                for pattern in section["license"]:
                    self.assertTrue((REPO / pattern).is_file(), f"{pattern} does not exist")

    def test_a_license_path_that_does_not_exist_is_found(self):
        broken = read(NOTICES).replace("(licenses/ecc-LICENSE)", "(licenses/no-such-LICENSE)", 1)
        self.assertNotEqual(broken, read(NOTICES))
        paths = [path for section in sections(broken).values() for path in section["license"]]
        self.assertIn("licenses/no-such-LICENSE", paths)
        self.assertFalse((REPO / "licenses/no-such-LICENSE").exists())

    def test_the_writing_rule_files_credit_their_sources(self):
        listed = {
            "humanizer": ["skills/nexus/references/writing/en.md"],
            "MoAI-Cowork": ["skills/nexus/references/writing/ko.md"],
            "im-not-ai": ["skills/nexus/references/writing/ko.md"],
        }
        for name, paths in listed.items():
            for path in paths:
                with self.subTest(source=name, path=path):
                    self.assertIn(path, self.sections[name]["adapted"])

    def test_the_japanese_rule_file_credits_the_textlint_presets_as_ideas_only(self):
        section = self.sections["textlint presets"]
        self.assertEqual(section["ideas"], ["skills/nexus/references/writing/ja.md"])
        self.assertEqual(section["adapted"], [])
        self.assertEqual(section["license"], ["licenses/textlint-LICENSE"])
        notices = read(NOTICES)
        for preset in ("textlint-rule-preset-ai-writing", "textlint-rule-preset-ja-technical-writing",
                       "textlint-rule-preset-ja-spacing"):
            with self.subTest(preset=preset):
                self.assertIn(preset, notices)
                self.assertIn(f"https://github.com/textlint-ja/{preset}", notices)

    def test_the_textlint_license_text_names_each_preset_copyright(self):
        text = read(REPO / "licenses" / "textlint-LICENSE")
        self.assertIn("Permission is hereby granted, free of charge", text)
        for year in ("2025", "2016", "2024"):
            with self.subTest(year=year):
                self.assertIn(f"Copyright (c) {year} azu", text)

    def test_the_design_template_credits_arc42_and_the_c4_model_as_ideas_only(self):
        path = "skills/nexus-arch/references/design-template.md"
        licenses = {"arc42": "licenses/arc42-LICENSE", "C4 model": "licenses/c4-LICENSE"}
        sources = {"arc42": "https://arc42.org", "C4 model": "https://c4model.com"}
        notices = read(NOTICES)
        for name, license_path in licenses.items():
            section = self.sections[name]
            with self.subTest(source=name):
                self.assertEqual(section["ideas"], [path])
                self.assertEqual(section["adapted"], [])
                self.assertEqual(section["license"], [license_path])
                self.assertTrue(section["notice"].startswith("none"), "ideas only: no file carries a notice line")
                self.assertIn(sources[name], notices)
                self.assertNotIn(section["notice"], head(REPO / path))

    def test_the_idea_pack_sources_are_credited_as_ideas_only(self):
        names = ["gstack office-hours", "superpowers brainstorming", "pm-skills", "startup-skill",
                 "claude-skills-founder", "deep-research (robertnowell)", "sleuth",
                 "Anthropic knowledge-work-plugins", "Anthropic deep-research skill",
                 "Anthropic claude-cookbooks", "ICD 203"]
        for name in names:
            section = self.sections[name]
            with self.subTest(source=name):
                self.assertEqual(section["adapted"], [])
                self.assertTrue(section["ideas"], "no file listed")
                self.assertTrue(all(path.startswith("skills/nexus-idea/") for path in section["ideas"]))
                self.assertTrue(section["notice"].startswith("none"), "ideas only: no file carries a notice line")
        self.assertEqual(self.sections["Anthropic deep-research skill"]["license"], [])
        self.assertEqual(self.sections["ICD 203"]["license"], [])

    def test_madr_is_not_listed_because_the_template_does_not_use_its_headings(self):
        self.assertNotIn("MADR", self.sections)
        self.assertFalse((REPO / "licenses" / "madr-LICENSE").exists())
        for folder in SKILL_FOLDERS:
            self.assertFalse((REPO / folder / "licenses" / "madr-LICENSE").exists())

    def test_the_creative_commons_license_files_are_the_official_texts(self):
        official = {
            "arc42-LICENSE": ("Attribution-ShareAlike 4.0 International", "Section 1 -- Definitions.",
                              "https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt"),
            "c4-LICENSE": ("Attribution 4.0 International", "Section 1 -- Definitions.",
                           "https://creativecommons.org/licenses/by/4.0/legalcode.txt"),
        }
        notices = read(NOTICES)
        for name, (title, clause, url) in official.items():
            text = read(REPO / "licenses" / name)
            with self.subTest(license=name):
                self.assertTrue(text.startswith(title), "starts with the license title")
                self.assertIn(clause, text)
                self.assertIn("Creative Commons may be contacted at creativecommons.org.", text)
                self.assertIn(url, notices, "the notice records where the text came from")

    def test_every_file_with_adapted_text_carries_the_notice(self):
        for name, section in self.sections.items():
            for pattern in section["adapted"]:
                for path in matching(pattern):
                    with self.subTest(source=name, path=str(path.relative_to(REPO))):
                        self.assertIn(section["notice"], head(path))

    def test_every_file_carrying_a_notice_is_listed(self):
        for name, section in self.sections.items():
            listed = {path for pattern in section["adapted"] for path in matching(pattern)}
            for folder in SEARCHED:
                for path in sorted((REPO / folder).rglob("*")):
                    if not path.is_file() or path.name == "THIRD_PARTY_NOTICES" or "licenses" in path.parts:
                        continue
                    try:
                        text = head(path)
                    except UnicodeDecodeError:
                        continue
                    if section["notice"] in text:
                        with self.subTest(source=name, path=str(path.relative_to(REPO))):
                            self.assertIn(path, listed, "carries the Notice but is not under Adapted text")

    def test_the_risk_checklist_credits_both_sources(self):
        path = "skills/nexus-dev/references/risk-checklist.md"
        for name in ("MoAI-ADK", "Everything Claude Code (ECC)"):
            with self.subTest(source=name):
                self.assertIn(path, self.sections[name]["adapted"])

    def test_a_malformed_list_line_is_an_error(self):
        broken = read(NOTICES).replace("\n  - skills/nexus-dev/references/core-rules.md\n",
                                       "\n   - skills/nexus-dev/references/core-rules.md\n", 1)
        self.assertNotEqual(broken, read(NOTICES))
        with self.assertRaises(ValueError):
            sections(broken)

    def test_each_skill_folder_carries_the_notices_and_licenses(self):
        licenses = sorted(path.name for path in (REPO / "licenses").iterdir() if path.is_file())
        self.assertTrue(licenses)
        for folder in SKILL_FOLDERS:
            with self.subTest(folder=folder):
                copy = REPO / folder / "THIRD_PARTY_NOTICES"
                self.assertTrue(copy.is_file(), "no copy of THIRD_PARTY_NOTICES")
                self.assertEqual(copy.read_bytes(), NOTICES.read_bytes())
                for name in licenses:
                    license_copy = REPO / folder / "licenses" / name
                    self.assertTrue(license_copy.is_file(), f"no licenses/{name}")
                    self.assertEqual(license_copy.read_bytes(), (REPO / "licenses" / name).read_bytes())

    def test_the_spec_workflow_drops_the_template_notice(self):
        spec = read(REPO / "skills/nexus-dev/workflows/spec.md")
        self.assertIn("without its `Modified from MoAI-ADK` notice line", spec)


if __name__ == "__main__":
    unittest.main()

"""Tests for the arch pack: its packs.json entry, its entry skill and the core catalog row.

Run: python3 -m unittest tests.test_arch
"""

import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PACKS = REPO / "packs.json"
SKILL_DIR = REPO / "skills" / "nexus-arch"
SKILL = SKILL_DIR / "SKILL.md"
CATALOG = REPO / "skills" / "nexus" / "references" / "packs.md"
ROUTES = ("setup", "intake", "design", "review", "export")
ROUTE_ROW = re.compile(r"^\| `([a-z]+)` \| .* \| `(workflows/[a-z]+\.md)` \|$", re.MULTILINE)
STATE_COMMAND = re.compile(r"`(set|clear) --pack ([a-z]+)")
REFERENCES = SKILL_DIR / "references"
FORMATS = REFERENCES / "formats.md"
KINDS = REFERENCES / "rfp-kinds.md"
DESIGN_TEMPLATE = REFERENCES / "design-template.md"
TRACE_FIXTURE = REPO / "tests" / "fixtures" / "arch" / "trace"
TRACE_CHECK = SKILL_DIR / "scripts" / "trace-check.mjs"
RFP_FIXTURES = REPO / "tests" / "fixtures" / "arch" / "rfp"
NODE = shutil.which("node")
REGISTER_COLUMNS = ["id", "generated", "source file", "page or section", "category", "priority", "statement",
                    "design requirement", "reason"]
MATRIX_COLUMNS = ["requirement id", "source", "statement summary", "priority", "design elements",
                  "verification method", "acceptance", "status"]
METHODS = ["Analysis", "Demonstration", "Inspection", "Test"]
SAMPLE_KINDS = ("kr-public", "na-public", "jp-enterprise", "private")
GENERATED_ID = re.compile(r"R-\d+")
TEMPLATE_SECTIONS = ["Source and scope", "Terms and id prefixes", "Requirements overview", "Approach",
                     "System context", "Cross-cutting rules", "Data and interfaces", "Design elements", "Decisions",
                     "Structure, runtime and deployment", "Verification", "Risks and open questions",
                     "SPEC candidates"]
# arc42's twelve section topics, by meaning and in arc42's own order.
ARC42_TOPICS = ["introduction and goals", "constraints", "context", "solution strategy", "building blocks", "runtime",
                "deployment", "crosscutting", "decisions", "quality", "risks", "glossary"]
# The arc42 topic (an index into ARC42_TOPICS) that each of our sections is closest to; None for a section
# with no arc42 counterpart. A section that spans several topics takes the one it mainly answers.
ARC42_COUNTERPART = {"Source and scope": 0, "Terms and id prefixes": 11, "Requirements overview": 1,
                     "Approach": 3, "System context": 2, "Cross-cutting rules": 7, "Decisions": 8,
                     "Design elements": 4, "Structure, runtime and deployment": 5, "Data and interfaces": None,
                     "Verification": 9, "Risks and open questions": 10, "SPEC candidates": None}
MOST_IN_ARC42_ORDER = 7  # the template fails when 8 or more of its sections follow arc42's relative order
UNCONFIRMED_MARK = "common in practice, not from an official source"
KIND_FIELDS = ["Detection signs", "Requirements are in", "Id pattern", "Priority words", "Not-design markers",
               "Notes"]


def read(path):
    return path.read_text(encoding="utf-8")


def front_matter(text):
    """The key: value lines between the first two --- lines, values unquoted."""
    block = text.split("\n---", 1)[0].removeprefix("---\n")
    pairs = {}
    for line in block.splitlines():
        key, _, value = line.partition(":")
        value = value.strip()
        if len(value) > 1 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        pairs[key] = value
    return pairs


class PackTest(unittest.TestCase):
    def setUp(self):
        self.pack = json.loads(read(PACKS))["packs"]["arch"]
        self.text = read(SKILL)

    def test_packs_json_describes_the_arch_pack(self):
        self.assertEqual(self.pack["domain"], "engineering")
        self.assertEqual(self.pack["settings"], ".nexus/arch.yaml")
        self.assertEqual(self.pack["requires"], ["core"])
        self.assertEqual(self.pack["skills"], {"flow": {"name": "nexus:arch", "path": "skills/nexus-arch"}})
        self.assertEqual(self.pack["targets"], ["claude-code", "codex"])
        self.assertTrue(self.pack["description"])

    def test_the_skill_is_named_nexus_arch(self):
        front = front_matter(self.text)
        self.assertEqual(front["name"], "nexus:arch")
        self.assertIn("setup|intake|design|review|export", front["argument-hint"])
        self.assertIn("/nexus:arch", front["description"])
        self.assertIn("$nexus:arch", front["description"])

    def test_the_first_word_routes_to_one_workflow_each(self):
        rows = ROUTE_ROW.findall(self.text)
        self.assertEqual([word for word, _ in rows], list(ROUTES))
        for word, path in rows:
            with self.subTest(route=word):
                self.assertEqual(path, f"workflows/{word}.md")

    def test_no_word_shows_a_stage_picker(self):
        self.assertIn("| (nothing) | Show the stage picker below |", self.text)
        self.assertIn("### Stage picker", self.text)
        picker = self.text.split("### Stage picker", 1)[1].split("\n## ", 1)[0]
        for word in ROUTES:
            with self.subTest(stage=word):
                self.assertIn(f"`{word}`", picker)

    def test_allowed_tools_cover_state_prose_check_and_trace_check(self):
        allowed = front_matter(self.text)["allowed-tools"]
        for script in ("../nexus/scripts/state.mjs", "../nexus/scripts/prose-check.mjs", "scripts/trace-check.mjs"):
            with self.subTest(script=script):
                self.assertIn(f'Bash(node "${{CLAUDE_SKILL_DIR}}/{script}" *)', allowed)

    def test_the_settings_table_lists_every_setting_a_stage_uses(self):
        table = self.text.split("## Project settings", 1)[1].split("\n## ", 1)[0]
        for setting in ("language.conversation", "language.docs", "protected", "docs_dir", "reference_docx",
                        "tools.*", "agents.reviewer.<host>"):
            with self.subTest(setting=setting):
                self.assertRegex(table, rf"(?m)^\| `{re.escape(setting)}`[^|]* \|")
        self.assertRegex(table, r"(?m)^\| `reference_docx`[^|]* \| export \|$")

    def test_the_settings_files_and_the_core_skill_are_named(self):
        for text in (".nexus/project.yaml", ".nexus/arch.yaml", "references/arch-schema.json", "docs_dir",
                     "language.docs", "references/output-style.md", "references/writing/", "references/core-rules.md",
                     "${CLAUDE_SKILL_DIR}/../nexus/"):
            with self.subTest(text=text):
                self.assertIn(text, self.text)

    def test_session_state_commands_record_the_arch_pack(self):
        self.assertIn('node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" <command>', self.text)
        self.assertIn('--session "${CLAUDE_SESSION_ID}" --data "${CLAUDE_PLUGIN_DATA}"', self.text)
        commands = STATE_COMMAND.findall(self.text)
        self.assertTrue(commands)
        self.assertEqual({pack for _, pack in commands}, {"arch"})
        self.assertEqual({kind for kind, _ in commands}, {"set", "clear"})

    def test_the_agents_table_names_the_reviewer(self):
        table = self.text.split("## Agents", 1)[1].split("\n## ", 1)[0]
        self.assertRegex(table, r"\| `reviewer` \| review \| nothing \|")
        self.assertIn("nexus:arch-reviewer", table)
        self.assertIn("arch-reviewer", table)

    def test_the_handoff_table_lists_what_each_stage_leaves(self):
        table = self.text.split("## Handoff between stages", 1)[1]
        for text in ("`.nexus/arch.yaml`", "requirements.md", "design.md", "trace.md", "design.docx", "trace.xlsx",
                     "requirements.xlsx"):
            with self.subTest(text=text):
                self.assertIn(text, table)

    def test_the_skill_keeps_to_arch(self):
        for text in ("Size tiers", "dev.yaml", "key-scan", "`builder`", "git.commit"):
            with self.subTest(text=text):
                self.assertNotIn(text, self.text)

    def test_the_core_catalog_has_a_row_for_the_pack(self):
        self.assertIn("| `arch` | `nexus:arch` | `.nexus/arch.yaml` |", read(CATALOG))

    def test_check_names_lists_three_skills(self):
        result = subprocess.run((sys.executable, str(REPO / "scripts" / "check-names")), capture_output=True,
                                text=True, cwd=REPO)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("3 skills, 3 packs with an entry skill, 0 errors", result.stdout)


def split_cells(line):
    """The cells of one Markdown table row; `\\|` inside a cell is a pipe."""
    body = line.strip().removeprefix("|").removesuffix("|")
    return [cell.strip().replace("\\|", "|") for cell in re.split(r"(?<!\\)\|", body)]


def table_after(text, heading):
    """The first table after a `## <heading>` line, as a list of rows (each a list of cells), separator dropped."""
    body = text.split(f"## {heading}", 1)[1].split("\n## ", 1)[0]
    rows = [split_cells(line) for line in body.splitlines() if line.strip().startswith("|")]
    return [row for row in rows if not all(re.fullmatch(r":?-+:?", cell) for cell in row)]


def register_rows(path):
    """The rows of a register file as dicts keyed by column name."""
    lines = [line for line in read(path).splitlines() if line.strip().startswith("|")]
    rows = [split_cells(line) for line in lines]
    header, body = rows[0], [row for row in rows[1:] if not all(re.fullmatch(r":?-+:?", cell) for cell in row)]
    return header, [dict(zip(header, row, strict=True)) for row in body]


def kind_sections():
    """rfp-kinds.md: kind name -> the text of its `## <kind>` section (a kind name is lower case, like `private`)."""
    parts = re.split(r"^## ", read(KINDS), flags=re.MULTILINE)[1:]
    names = [part.split("\n", 1)[0].strip() for part in parts]
    kind = re.compile(r"[a-z]+(?:-[a-z]+)?")
    return {name: part for name, part in zip(names, parts, strict=True) if kind.fullmatch(name)}


def kind_field(section, label):
    """The text of the `- **<label>**:` bullet, with its indented lines, up to the next top-level bullet."""
    match = re.search(rf"^- \*\*{re.escape(label)}\*\*:(.*?)(?=^- \*\*|\Z)", section, flags=re.MULTILINE | re.DOTALL)
    return match.group(1) if match else None


def kind_id_pattern(section):
    return re.compile(re.search(r"`([^`]+)`", kind_field(section, "Id pattern")).group(1))


def kind_markers(section):
    """The not-design marker strings: the first backticked text of each indented bullet under the label."""
    return re.findall(r"^\s+- `([^`]+)`", kind_field(section, "Not-design markers"), flags=re.MULTILINE)


class FormatsDocTest(unittest.TestCase):
    """references/formats.md describes the register and matrix exactly as trace-check.mjs reads them."""

    def setUp(self):
        self.text = read(FORMATS)

    def test_the_register_header_is_the_one_trace_check_reads(self):
        self.assertEqual(table_after(self.text, "The register: requirements.md")[0], REGISTER_COLUMNS)

    def test_the_matrix_header_is_the_one_trace_check_reads(self):
        self.assertEqual(table_after(self.text, "The matrix: trace.md")[0], MATRIX_COLUMNS)

    def test_the_header_lines_are_also_the_ones_in_the_script(self):
        script = read(TRACE_CHECK)
        for name, columns in (("REGISTER_COLUMNS", REGISTER_COLUMNS), ("MATRIX_COLUMNS", MATRIX_COLUMNS)):
            with self.subTest(columns=name):
                declared = re.search(rf"const {name} = \[(.*?)\];", script, flags=re.DOTALL).group(1)
                self.assertEqual(re.findall(r"'([^']+)'", declared), columns)

    def test_the_register_front_matter_is_described(self):
        body = self.text.split("## The register: requirements.md", 1)[1].split("\n## ", 1)[0]
        for part in ("front matter", "`kind:`", f"`{APPROVED_MARK}`", "kr-public", "na-public", "jp-enterprise",
                     "private", "`intake`", "`design` refuses", "ignored"):
            with self.subTest(part=part):
                self.assertIn(part, body)

    def test_every_column_has_a_rule(self):
        for heading, columns in (("The register: requirements.md", REGISTER_COLUMNS),
                                 ("The matrix: trace.md", MATRIX_COLUMNS)):
            body = self.text.split(f"## {heading}", 1)[1].split("\n## ", 1)[0]
            for column in columns:
                with self.subTest(heading=heading, column=column):
                    self.assertIn(f"`{column}`", body)

    def test_the_yes_no_and_reason_rules_are_stated(self):
        register = self.text.split("## The register: requirements.md", 1)[1].split("\n## ", 1)[0]
        for text in ("`yes` or `no`", "R-<n>", "generated", "empty", "unique", "evaluation-only", "bidder instruction"):
            with self.subTest(text=text):
                self.assertIn(text, register)

    def test_the_verification_methods_are_exactly_the_four(self):
        body = self.text.split("## Verification methods", 1)[1].split("\n## ", 1)[0]
        self.assertEqual(re.findall(r"^- `([A-Za-z]+)`", body, flags=re.MULTILINE), METHODS)

    def test_the_design_element_form_is_described(self):
        body = self.text.split("## Design elements: design.md", 1)[1].split("\n## ", 1)[0]
        for text in ("### D-<n> <name>", "Traces:", "added:"):
            with self.subTest(text=text):
                self.assertIn(text, body)

    def test_the_not_covered_form_is_described_in_the_matrix(self):
        body = self.text.split("## The matrix: trace.md", 1)[1].split("\n## ", 1)[0]
        self.assertIn("not covered: <reason>", body)

    def test_the_folder_layout_is_given(self):
        body = self.text.split("## Folder layout", 1)[1].split("\n## ", 1)[0]
        for text in ("<docs_dir>/<id>/", "requirements.md", "design.md", "trace.md"):
            with self.subTest(text=text):
                self.assertIn(text, body)


class RfpKindsDocTest(unittest.TestCase):
    """references/rfp-kinds.md: four kinds, each with the same six fields."""

    def setUp(self):
        self.kinds = kind_sections()

    def test_the_four_kinds_are_listed_in_order(self):
        self.assertEqual(list(self.kinds), ["kr-public", "na-public", "jp-enterprise", "private"])

    def test_each_kind_has_the_six_fields_in_order(self):
        for kind, section in self.kinds.items():
            with self.subTest(kind=kind):
                labels = re.findall(r"^- \*\*([^*]+)\*\*:", section, flags=re.MULTILINE)
                self.assertEqual(labels, KIND_FIELDS)

    def test_each_id_pattern_is_a_regex_and_matches_its_own_example(self):
        for kind, section in self.kinds.items():
            with self.subTest(kind=kind):
                pattern = kind_id_pattern(section)
                examples = re.findall(r"Example ids?: (.+)", kind_field(section, "Id pattern"))
                self.assertTrue(examples, "the Id pattern bullet gives example ids")
                for example in re.findall(r"`([^`]+)`", examples[0]):
                    found = pattern.search(example)
                    self.assertIsNotNone(found, example)
                    self.assertEqual(found.group(0), example)

    def test_each_kind_has_markers_with_an_example_each(self):
        for kind, section in self.kinds.items():
            with self.subTest(kind=kind):
                self.assertTrue(kind_markers(section))
                for line in re.findall(r"^\s+- `[^`]+`(.*)$", kind_field(section, "Not-design markers"),
                                       flags=re.MULTILINE):
                    self.assertGreater(len(line.strip(" :")), 3, "each marker has an example after it")

    def test_kr_public_lists_the_nia_classes_and_codes(self):
        section = self.kinds["kr-public"]
        for code in ("ECR", "SFR", "PER", "INR", "DAR", "TER", "SER", "QUR", "COR", "PMR", "PSR"):
            with self.subTest(code=code):
                self.assertIn(code, section)
        for text in ("제안서 작성 요령", "제안서 평가", "요구사항 분류", "고유번호", "NIA"):
            with self.subTest(text=text):
                self.assertIn(text, section)

    def test_na_public_names_the_sections_and_the_rule_for_a_restating_criterion(self):
        section = self.kinds["na-public"]
        for text in ("FAR 15.204", "Section C", "Section L", "Section M", "PSPC", "Part 7", "Part 4", "SOO", "PWS"):
            with self.subTest(text=text):
                self.assertIn(text, section)

    def test_jp_enterprise_names_the_priority_words_and_ipa_categories(self):
        section = self.kinds["jp-enterprise"]
        categories = ("可用性", "性能・拡張性", "運用・保守性", "移行性", "セキュリティ", "システム環境・エコロジー")
        for text in ("F-001", "N-001", "必須", "希望", "将来", "IPA", *categories):
            with self.subTest(text=text):
                self.assertIn(text, section)

    def test_facts_research_did_not_confirm_are_marked(self):
        kr = kind_field(self.kinds["kr-public"], "Priority words")
        self.assertIn(UNCONFIRMED_MARK, kr)
        for word in ("`선택`", "`상`", "`중`", "`하`"):
            with self.subTest(word=word):
                self.assertIn(word, kr)
        na = self.kinds["na-public"]
        notes = kind_field(na, "Notes")
        parts_note = next(sentence for sentence in notes.split(". ") if "Parts 2 and 3" in sentence)
        self.assertIn(UNCONFIRMED_MARK, notes.split("Parts 2 and 3", 1)[1].split("A mandatory", 1)[0], parts_note)
        ids = kind_field(na, "Id pattern")
        self.assertIn(UNCONFIRMED_MARK, ids)
        self.assertIn("M1", ids)

    def test_private_keeps_issuer_ids_else_generates(self):
        section = self.kinds["private"]
        self.assertIn("R-<n>", section)
        self.assertIn("generated", section)


def rfp_sections(text):
    """rfp.md as a list of {"headings": [the heading texts from the top down], "body": text} per heading."""
    sections, stack, body = [], [], []

    def close():
        if stack:
            sections.append({"headings": [heading for _, heading in stack], "body": "\n".join(body)})

    for line in text.splitlines():
        heading = re.match(r"^(#+)[ \t]+(.*\S)[ \t]*$", line)
        if heading:
            close()
            body = []
            level = len(heading.group(1))
            stack = [(depth, name) for depth, name in stack if depth < level] + [(level, heading.group(2))]
        else:
            body.append(line)
    close()
    return sections


class RfpSampleTest(unittest.TestCase):
    """AC-4: for each kind, a short invented RFP and the register the rules in rfp-kinds.md give for it."""

    def setUp(self):
        self.kinds = kind_sections()
        self.formats = read(FORMATS)

    def sample(self, kind):
        folder = RFP_FIXTURES / kind
        header, rows = register_rows(folder / "register.md")
        section = self.kinds[kind]
        return {"folder": folder, "rfp": read(folder / "rfp.md"), "header": header, "rows": rows,
                "pattern": kind_id_pattern(section), "markers": [m.lower() for m in kind_markers(section)]}

    def under_marker(self, sample, headings):
        return any(marker in heading.lower() for heading in headings for marker in sample["markers"])

    def row_is_under_marker(self, sample, row):
        """True when the section the row names sits under a not-design marker, in its own heading or above."""
        sections = rfp_sections(sample["rfp"])
        scope = next(s["headings"] for s in sections if row["page or section"] in s["headings"][-1])
        return self.under_marker(sample, scope)

    def test_every_kind_in_rfp_kinds_has_a_sample_folder(self):
        self.assertEqual(sorted(SAMPLE_KINDS), sorted(self.kinds))
        for kind in self.kinds:
            with self.subTest(kind=kind):
                self.assertTrue((RFP_FIXTURES / kind).is_dir())

    def test_a_brief_with_no_ids_gets_generated_ids_only(self):
        sample = self.sample("private")
        self.assertEqual(sample["pattern"].findall(sample["rfp"]), [])
        self.assertEqual({row["generated"] for row in sample["rows"]}, {"yes"})
        self.assertEqual([row["id"] for row in sample["rows"]], [f"R-{n}" for n in range(1, len(sample["rows"]) + 1)])

    def test_the_sample_files_exist_for_each_sample_kind(self):
        for kind in SAMPLE_KINDS:
            for name in ("rfp.md", "register.md"):
                with self.subTest(kind=kind, file=name):
                    self.assertTrue((RFP_FIXTURES / kind / name).is_file())

    def test_every_id_the_pattern_finds_in_the_rfp_is_a_register_row(self):
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind):
                sample = self.sample(kind)
                found = sample["pattern"].findall(sample["rfp"])
                if kind != "private":
                    self.assertTrue(found, "the sample holds ids of the kind")
                own_rows = {row["id"] for row in sample["rows"] if row["generated"] == "no"}
                self.assertEqual(set(found), own_rows)

    def test_a_generated_row_is_marked_and_has_an_r_id(self):
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind):
                for row in self.sample(kind)["rows"]:
                    self.assertIn(row["generated"], ("yes", "no"))
                    is_r_id = GENERATED_ID.fullmatch(row["id"]) is not None
                    self.assertEqual(row["generated"] == "yes", is_r_id, row["id"])

    def test_every_row_has_a_source_file_and_a_page_or_section_that_the_rfp_shows(self):
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind):
                sample = self.sample(kind)
                headings = [name for section in rfp_sections(sample["rfp"]) for name in section["headings"]]
                for row in sample["rows"]:
                    self.assertTrue((sample["folder"] / row["source file"]).is_file(), row["id"])
                    self.assertTrue(row["page or section"], row["id"])
                    self.assertTrue(any(row["page or section"] in heading for heading in headings), row["id"])
                    self.assertTrue(row["statement"], row["id"])

    def test_items_under_a_not_design_marker_are_no_with_a_reason(self):
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind):
                sample = self.sample(kind)
                # An id belongs to the section where it first appears; a later mention is a cross-reference.
                marked_ids, seen = set(), set()
                for section in rfp_sections(sample["rfp"]):
                    new_ids = set(sample["pattern"].findall(section["body"])) - seen
                    seen |= new_ids
                    if self.under_marker(sample, section["headings"]):
                        marked_ids |= new_ids
                rows_by_id = {row["id"]: row for row in sample["rows"]}
                for row_id in marked_ids:
                    self.assertEqual(rows_by_id[row_id]["design requirement"], "no", row_id)
                for row in sample["rows"]:
                    if self.row_is_under_marker(sample, row):
                        self.assertEqual(row["design requirement"], "no", row["id"])
                    if row["design requirement"] == "no":
                        self.assertTrue(row["reason"], row["id"])
                    else:
                        self.assertEqual(row["reason"], "", row["id"])

    def test_every_not_design_section_of_the_rfp_has_a_row(self):
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind):
                sample = self.sample(kind)
                marked = [section for section in rfp_sections(sample["rfp"])
                          if self.under_marker(sample, section["headings"]) and section["body"].strip()]
                self.assertTrue(marked, "the sample has an evaluation-only or instruction section")
                for section in marked:
                    heading = section["headings"][-1]
                    self.assertTrue(any(row["page or section"] in heading for row in sample["rows"]), heading)

    def test_there_is_at_least_one_yes_and_one_no(self):
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind):
                answers = {row["design requirement"] for row in self.sample(kind)["rows"]}
                self.assertEqual(answers, {"yes", "no"})

    def test_the_register_header_is_the_one_in_formats_md(self):
        expected = table_after(self.formats, "The register: requirements.md")[0]
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind):
                self.assertEqual(self.sample(kind)["header"], expected)

    @unittest.skipUnless(NODE, "node is not installed")
    def test_trace_check_reads_the_register(self):
        """The register goes through trace-check's own parser. The check needs a design and a matrix too, so the
        test writes a minimal pair: one element that traces every design requirement, one matrix row for each.
        Exit 0 then means the register parses and has no duplicate id and no `no` row without a reason."""
        for kind in SAMPLE_KINDS:
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp)
                rows = self.sample(kind)["rows"]
                shutil.copy(RFP_FIXTURES / kind / "register.md", folder / "requirements.md")
                ids = [row["id"] for row in rows if row["design requirement"] == "yes"]
                (folder / "design.md").write_text(f"### D-1 Whole sample\n\nTraces: {', '.join(ids)}\n",
                                                  encoding="utf-8")
                matrix = ["| " + " | ".join(MATRIX_COLUMNS) + " |", "|" + " --- |" * len(MATRIX_COLUMNS)]
                matrix += [f"| {i} | rfp.md | summary | | D-1 | Test | accepted | sample |" for i in ids]
                (folder / "trace.md").write_text("\n".join(matrix) + "\n", encoding="utf-8")
                result = subprocess.run((NODE, str(TRACE_CHECK), str(folder)), capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


FENCE_LINE = re.compile(r"^[ \t]*(`{3,}|~{3,})")


def outside_fences(text):
    """The text with the lines of fenced code blocks removed."""
    kept, fence = [], None
    for line in text.splitlines():
        match = FENCE_LINE.match(line)
        if match and fence is None:
            fence = match.group(1)[0]
        elif match and match.group(1)[0] == fence:
            fence = None
        elif fence is None:
            kept.append(line)
    return "\n".join(kept)


def fenced_blocks(text, language):
    """The bodies of the fenced blocks that open with ```<language>."""
    return re.findall(rf"^```{language}[^\n]*\n(.*?)^```", text, flags=re.MULTILINE | re.DOTALL)


def design_elements(text):
    """[(heading line, body lines)] for each `### D-` heading, read the way trace-check reads them: the body runs
    to the next heading of level 1 to 3. `text` has no fenced blocks in it."""
    elements, current = [], None
    for line in text.splitlines():
        if re.match(r"^#{1,3}[ \t]", line):
            current = None
        if re.match(r"^###[ \t]+D-", line):
            current = (line, [])
            elements.append(current)
        elif current:
            current[1].append(line)
    return elements


def script_regex(name):
    """A regex constant of trace-check.mjs, as a Python pattern (the two syntaxes agree on these)."""
    return re.compile(re.search(rf"const {name} = /(.+)/;", read(TRACE_CHECK)).group(1))


def has_trace_or_added(body):
    return any(re.match(r"^(traces|added):[ \t]*\S", line, flags=re.IGNORECASE) for line in body)


def longest_in_order(indexes):
    """The length of the longest run of `indexes` (a subsequence, not necessarily adjacent) that only goes up."""
    lengths = []
    for position, value in enumerate(indexes):
        lengths.append(1 + max((lengths[before] for before in range(position) if indexes[before] < value),
                               default=0))
    return max(lengths, default=0)


SPEC_CANDIDATE = re.compile(r"^- S\d+ \S.*: \S.* \(D-\d+(?:, D-\d+)*\)$")
SOURCE_HEADINGS = ("Introduction and Goals", "Context and Scope", "Building Block View", "Runtime View",
                   "Deployment View", "Crosscutting Concepts", "Architecture Decisions", "Risks and Technical Debt",
                   "Context and Problem Statement", "Decision Drivers", "Considered Options", "Decision Outcome")


class DesignTemplateTest(unittest.TestCase):
    """REQ-8: references/design-template.md gives the structure of design.md, and the element form of
    trace-check.mjs."""

    def setUp(self):
        self.text = read(DESIGN_TEMPLATE)
        self.plain = outside_fences(self.text)

    def section(self, name):
        return self.plain.split(f"\n## {name}\n", 1)[1].split("\n## ", 1)[0]

    def test_the_sections_are_present_in_order(self):
        self.assertEqual(re.findall(r"^## (.+)$", self.plain, flags=re.MULTILINE), TEMPLATE_SECTIONS)

    def test_the_template_says_the_document_follows_language_docs(self):
        self.assertIn("`language.docs`", self.plain)
        self.assertIn("English", self.plain)

    def test_the_section_order_is_not_arc42s(self):
        self.assertEqual(sorted(ARC42_COUNTERPART), sorted(TEMPLATE_SECTIONS), "every section is mapped")
        mapped = [ARC42_COUNTERPART[name] for name in TEMPLATE_SECTIONS if ARC42_COUNTERPART[name] is not None]
        self.assertTrue(set(mapped) <= set(range(len(ARC42_TOPICS))))
        found = re.findall(r"^## (.+)$", self.plain, flags=re.MULTILINE)
        in_order = longest_in_order([ARC42_COUNTERPART[name] for name in found
                                     if ARC42_COUNTERPART[name] is not None])
        self.assertLessEqual(in_order, MOST_IN_ARC42_ORDER,
                             f"{in_order} sections keep arc42's relative order; the pack's own flow needs fewer")

    def test_the_order_check_can_fail(self):
        self.assertEqual(longest_in_order(list(range(12))), 12)
        self.assertEqual(longest_in_order(list(reversed(range(12)))), 1)
        self.assertEqual(longest_in_order([]), 0)
        # arc42's own order of its twelve topics is what the check exists to catch
        self.assertGreater(longest_in_order(list(range(len(ARC42_TOPICS)))), MOST_IN_ARC42_ORDER)

    def test_the_headings_are_in_our_own_words(self):
        for heading in SOURCE_HEADINGS:
            with self.subTest(heading=heading):
                self.assertNotIn(heading.lower(), self.text.lower())

    def test_the_element_example_has_the_form_trace_check_reads(self):
        heading = script_regex("ELEMENT_HEADING")
        blocks = "\n".join(fenced_blocks(self.text, "markdown"))
        elements = design_elements(blocks)
        self.assertGreaterEqual(len(elements), 2)
        for line, body in elements:
            with self.subTest(heading=line):
                self.assertRegex(line, heading)
                self.assertTrue(has_trace_or_added(body), "a Traces: or added: line")
        bodies = [" ".join(body).lower() for _, body in elements]
        self.assertTrue(any("traces:" in body for body in bodies))
        self.assertTrue(any("added:" in body for body in bodies))

    def test_the_building_blocks_section_states_the_rules_of_the_form(self):
        body = self.section("Design elements")
        for text in ("### D-<n> <name>", "`Traces:", "`added:", "not a gap", "unique"):
            with self.subTest(text=text):
                self.assertIn(text, body)

    def test_a_diagram_in_the_context_and_the_structure_sections(self):
        for name in ("System context", "Structure, runtime and deployment"):
            with self.subTest(section=name):
                body = self.text.split(f"\n## {name}\n", 1)[1].split("\n## ", 1)[0]
                self.assertTrue(fenced_blocks(body, "mermaid"), "a mermaid block")

    def test_the_quality_section_names_the_four_verification_methods(self):
        body = self.section("Verification")
        for method in METHODS:
            with self.subTest(method=method):
                self.assertIn(method, body)

    def test_a_decision_record_has_four_parts(self):
        body = self.text.split("\n## Decisions\n", 1)[1].split("\n## ", 1)[0]
        for label in ("Context:", "Options:", "Decision:", "Consequences:"):
            with self.subTest(label=label):
                self.assertIn(label, body)

    def test_the_decision_record_headings_are_not_taken_from_madr(self):
        # MADR is left out of THIRD_PARTY_NOTICES because its headings are not used.
        for heading in ("Considered Options", "Decision Outcome", "Decision Drivers", "Context and Problem Statement"):
            self.assertNotIn(heading.lower(), self.text.lower())

    def test_a_spec_candidate_has_a_title_ids_elements_and_what_the_spec_holds(self):
        body = self.text.split("\n## SPEC candidates\n", 1)[1]
        example = next(line for line in body.splitlines() if line.startswith("- S"))
        self.assertRegex(example, SPEC_CANDIDATE)
        self.assertIn("Spec holds:", body)
        self.assertIn("nexus:dev", body)

    def test_the_trace_fixture_design_follows_the_template(self):
        text = read(TRACE_FIXTURE / "design.md")
        plain = outside_fences(text)
        heading = script_regex("ELEMENT_HEADING")
        elements = design_elements(plain)
        self.assertGreaterEqual(len(elements), 2)
        for line, body in elements:
            with self.subTest(heading=line):
                self.assertRegex(line, heading)
                self.assertTrue(has_trace_or_added(body))
        sections = re.findall(r"^## (.+)$", plain, flags=re.MULTILINE)
        self.assertTrue(set(sections) <= set(TEMPLATE_SECTIONS), sections)
        self.assertEqual(sections, [name for name in TEMPLATE_SECTIONS if name in sections], "same order")
        candidates = plain.split("\n## SPEC candidates\n", 1)[1]
        entries = [line for line in candidates.splitlines() if line.startswith("- S")]
        self.assertTrue(entries)
        for entry in entries:
            self.assertRegex(entry, SPEC_CANDIDATE)
        self.assertIn("Spec holds:", candidates)

    @unittest.skipUnless(NODE, "node is not installed")
    def test_trace_check_still_passes_on_the_fixture_folder(self):
        result = subprocess.run((NODE, str(TRACE_CHECK), str(TRACE_FIXTURE)), capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


WORKFLOWS = SKILL_DIR / "workflows"
SCHEMA = REFERENCES / "arch-schema.json"
TEMPLATE = REFERENCES / "arch-template.yaml"
TOOLS = ["pandoc", "pdftotext", "textutil", "uv"]
HEREDOC = re.compile(r"<<-?\s*['\"]?[A-Za-z_]+")
PIPED_TEXT = re.compile(r"\|\s*(sh|bash|zsh|node|python3?|pandoc|uv|xargs|tee)\b|\b(echo|printf)\b|\bcat\s+<<")


def scalar(text):
    """A scalar of the small YAML subset the settings template uses."""
    text = text.strip()
    if text in ("null", "~", ""):
        return None
    if text == "{}":
        return {}
    if text.startswith("{") and text.endswith("}"):
        pairs = (part.split(":", 1) for part in text[1:-1].split(",") if part.strip())
        return {key.strip(): scalar(value) for key, value in pairs}
    if text[0] in "'\"":
        return text[1:-1]
    return int(text) if text.isdigit() else text


def parse_settings(text):
    """Parse block maps, inline `{ a: b }` maps and scalars, with `#` comments: all the template needs."""
    lines = []
    for raw in text.splitlines():
        line = re.sub(r"\s+#.*$", "", raw).rstrip() if not raw.lstrip().startswith("#") else ""
        if line.strip():
            lines.append((len(line) - len(line.lstrip()), line.strip()))
    root, stack = {}, [(-1, {})]
    stack[0] = (-1, root)
    for indent, line in lines:
        key, _, value = line.partition(":")
        while stack[-1][0] >= indent:
            stack.pop()
        parent = stack[-1][1]
        if value.strip():
            parent[key.strip()] = scalar(value)
        else:
            parent[key.strip()] = {}
            stack.append((indent, parent[key.strip()]))
    return root


def schema_errors(value, schema, root):
    """Errors of `value` against the JSON Schema keywords the settings schema uses."""
    if "$ref" in schema:
        target = root
        for part in schema["$ref"].removeprefix("#/").split("/"):
            target = target[part]
        return schema_errors(value, target, root)
    errors = []
    kinds = schema.get("type")
    names = {dict: "object", list: "array", str: "string", int: "integer", bool: "boolean", type(None): "null"}
    if kinds is not None and names[type(value)] not in (kinds if isinstance(kinds, list) else [kinds]):
        return [f"type {names[type(value)]} is not {kinds}"]
    if "const" in schema and value != schema["const"]:
        errors.append(f"{value!r} is not {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{value!r} is not one of {schema['enum']}")
    if isinstance(value, str):
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{value!r} does not match {schema['pattern']}")
        if len(value) < schema.get("minLength", 0):
            errors.append("too short")
    if isinstance(value, dict):
        errors += [f"missing {name}" for name in schema.get("required", []) if name not in value]
        props = schema.get("properties", {})
        for name, item in value.items():
            if name in props:
                errors += [f"{name}: {e}" for e in schema_errors(item, props[name], root)]
            elif schema.get("additionalProperties") is False:
                errors.append(f"unknown key {name}")
            elif isinstance(schema.get("additionalProperties"), dict):
                errors += [f"{name}: {e}" for e in schema_errors(item, schema["additionalProperties"], root)]
    return errors


class ArchSettingsTest(unittest.TestCase):
    """SPEC-20261214-arch-pack REQ-3: references/arch-schema.json and arch-template.yaml."""

    def setUp(self):
        self.schema = json.loads(read(SCHEMA))
        self.template = parse_settings(read(TEMPLATE))

    def check(self, value):
        return schema_errors(value, self.schema, self.schema)

    def test_the_schema_accepts_the_template(self):
        self.assertEqual(self.check(self.template), [])

    def test_the_template_ships_the_defaults(self):
        self.assertEqual(self.template["schema_version"], 1)
        self.assertEqual(self.template["docs_dir"], "docs/arch")
        self.assertIsNone(self.template["reference_docx"])
        self.assertEqual(self.template["decisions"], {})

    def test_tools_are_exactly_the_four_in_schema_and_template(self):
        self.assertEqual(sorted(self.schema["properties"]["tools"]["properties"]), TOOLS)
        self.assertEqual(sorted(self.template["tools"]), TOOLS)
        for name, entry in self.template["tools"].items():
            with self.subTest(tool=name):
                self.assertEqual(entry, {"path": None, "checked": None})

    def test_a_tool_entry_has_a_path_and_a_checked_date(self):
        found = {"pandoc": {"path": "/opt/homebrew/bin/pandoc", "checked": "2026-12-14"},
                 "textutil": {"path": None, "checked": "2026-12-14"}}
        self.assertEqual(self.check({"schema_version": 1, "tools": found}), [])
        for bad in ({"path": "", "checked": None}, {"path": None, "checked": "14 Dec 2026"},
                    {"path": None, "checked": None, "version": "3"}):
            with self.subTest(entry=bad):
                self.assertTrue(self.check({"schema_version": 1, "tools": {"pandoc": bad}}))

    def test_a_fifth_tool_or_an_unknown_key_is_refused(self):
        self.assertTrue(self.check({"schema_version": 1, "tools": {"libreoffice": {"path": None, "checked": None}}}))
        self.assertTrue(self.check({"schema_version": 1, "colour": "blue"}))
        self.assertTrue(self.check({"docs_dir": "docs/arch"}))

    def test_docs_dir_and_reference_docx_are_relative_paths(self):
        self.assertEqual(self.check({"schema_version": 1, "docs_dir": "design/arch",
                                     "reference_docx": "docs/arch/reference.docx"}), [])
        for key in ("docs_dir", "reference_docx"):
            for bad in ("/abs/path", "../up", ""):
                with self.subTest(key=key, value=bad):
                    self.assertTrue(self.check({"schema_version": 1, key: bad}))

    def test_the_reviewer_has_a_setting_for_each_host(self):
        reviewer = {"claude": {"install": "installed", "model": "opus", "effort": "max"},
                    "codex": {"install": "declined"}}
        self.assertEqual(self.check({"schema_version": 1, "agents": {"reviewer": reviewer}}), [])
        for bad in ({"claude": {"install": "yes"}}, {"claude": {"effort": "extreme"}}, {"gemini": {}},
                    {"claude": {"model": ""}}):
            with self.subTest(reviewer=bad):
                self.assertTrue(self.check({"schema_version": 1, "agents": {"reviewer": bad}}))
        self.assertTrue(self.check({"schema_version": 1, "agents": {"builder": {}}}))

    def test_decisions_record_source_from_and_date_like_dev(self):
        ok = {"tools.pandoc": {"source": "detected", "from": "command -v pandoc", "at": "2026-12-14"},
              "docs_dir": {"source": "default", "at": "2026-12-14"}}
        self.assertEqual(self.check({"schema_version": 1, "decisions": ok}), [])
        for bad in ({"source": "guess"}, {"from": "x"}, {"source": "user", "at": "today"},
                    {"source": "user", "extra": 1}):
            with self.subTest(entry=bad):
                self.assertTrue(self.check({"schema_version": 1, "decisions": {"docs_dir": bad}}))

    def test_the_template_names_its_schema_and_how_it_is_written(self):
        text = read(TEMPLATE)
        for part in ("references/arch-schema.json", "/nexus:arch setup", "$nexus:arch setup", "diff"):
            with self.subTest(part=part):
                self.assertIn(part, text)

    def test_every_key_the_skill_reads_is_in_the_schema(self):
        for key in ("docs_dir", "tools", "agents"):
            self.assertIn(key, self.schema["properties"])
            self.assertIn(f"`{key}", read(SKILL))


def workflow(name):
    return read(WORKFLOWS / f"{name}.md")


class SetupWorkflowTest(unittest.TestCase):
    """REQ-3: setup detects the tools, shows the settings as a diff and writes after approval."""

    def setUp(self):
        self.text = workflow("setup")

    def test_it_is_the_setup_workflow(self):
        self.assertTrue(self.text.startswith("# setup\n"))
        for part in ("/nexus:arch setup", "$nexus:arch setup", ".nexus/arch.yaml", "references/arch-schema.json",
                     "references/arch-template.yaml"):
            with self.subTest(part=part):
                self.assertIn(part, self.text)

    def test_each_tool_is_detected_with_command_v(self):
        for tool in TOOLS:
            with self.subTest(tool=tool):
                self.assertIn(f"`command -v {tool}`", self.text)

    def test_each_tool_says_which_formats_it_covers(self):
        table = self.text.split("## Tools and the formats they cover", 1)[1].split("\n## ", 1)[0]
        rows = {re.match(r"\| `(\w+)` \|", line).group(1): line for line in table.splitlines()
                if re.match(r"\| `\w+` \|", line)}
        self.assertEqual(sorted(rows), TOOLS)
        for tool, words in {"pandoc": ("DOCX in", "DOCX out"), "uv": ("XLSX in", "XLSX out", "openpyxl"),
                            "pdftotext": ("PDF", "Claude cannot read"), "textutil": ("DOCX", "macOS")}.items():
            for word in words:
                with self.subTest(tool=tool, word=word):
                    self.assertIn(word, rows[tool])

    def test_the_settings_are_shown_and_written_only_after_approval(self):
        self.assertRegex(self.text, r"new file[^.\n]*in full")
        self.assertIn("diff", self.text)
        self.assertRegex(self.text, r"(?i)only after (the user )?approv")
        shown = self.text.index("Preview and approve")
        written = self.text.index("**Write**")
        self.assertLess(shown, written)

    def test_a_missing_tool_is_named_with_its_formats_and_an_install_hint_and_the_file_is_written_anyway(self):
        missing = self.text.split("## When a tool is missing", 1)[1].split("\n## ", 1)[0]
        for part in ("formats", "install", "write the file anyway", "brew install", "apt"):
            with self.subTest(part=part):
                self.assertIn(part, missing)
        for tool in TOOLS:
            self.assertIn(f"`{tool}`", missing)

    def test_it_checks_the_file_against_the_schema_and_records_the_decisions(self):
        for part in ("decisions", "source", "checked", "check-jsonschema", "docs_dir", "reference_docx"):
            with self.subTest(part=part):
                self.assertIn(part, self.text)

    def test_it_keeps_to_its_own_file(self):
        never = self.text.split("## Never", 1)[1]
        for part in (".nexus/project.yaml", "CLAUDE.md", "AGENTS.md", "install"):
            with self.subTest(part=part):
                self.assertIn(part, never)

    def test_a_path_under_the_home_folder_is_written_with_a_tilde(self):
        self.assertRegex(self.text, r"home folder[^.\n]*`~`")

    def test_the_agent_step_installs_the_reviewer_after_approval(self):
        step = self.text.split("**Agents (optional).**", 1)[1].split("**Report.**", 1)[0]
        for part in ("references/agents/claude/arch-reviewer.md", ".claude/agents/arch-reviewer.md",
                     "references/agents/codex/arch-reviewer.toml", ".codex/agents/arch-reviewer.toml",
                     "nexus:arch-reviewer", "agents.reviewer.<host>.install", "byte for byte", "`installed`",
                     "`declined`", "references/agent-contract.md", "missing", "up to date", "older version",
                     "edited", "cannot enforce read-only"):
            with self.subTest(part=part):
                self.assertIn(part, step)
        self.assertIn("trusted project", self.text.split("**Report.**", 1)[1])
        self.assertRegex(step, r"(?i)(only )?after (the user('s)? )?(approv|yes)")

    def test_a_plugin_install_leaves_the_claude_code_agent_to_the_plugin(self):
        step = self.text.split("**Agents (optional).**", 1)[1]
        self.assertIn("${CLAUDE_PLUGIN_ROOT}", step)
        self.assertRegex(step, r"(?i)plugin install[^\n]*skip the Claude Code")

    def test_the_agent_step_comes_after_the_settings_file_is_written(self):
        self.assertLess(self.text.index("**Write**"), self.text.index("**Agents (optional).**"))
        self.assertLess(self.text.index("**Agents (optional).**"), self.text.index("**Report.**"))

    def test_the_never_list_names_the_agent_files(self):
        never = self.text.split("## Never", 1)[1]
        for part in (".claude/agents/arch-reviewer.md", ".codex/agents/arch-reviewer.toml"):
            with self.subTest(part=part):
                self.assertIn(part, never)

    def test_no_here_document_and_no_text_through_the_shell(self):
        self.assertIsNone(HEREDOC.search(self.text))
        self.assertIsNone(PIPED_TEXT.search(self.text))


APPROVED_MARK = "approved: <YYYY-MM-DD>, by user"
STATE_PREFIX = "set --pack arch --stage"
XLSX_READ = 'uv run --no-project --with openpyxl python -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" read'
XLSX_WRITE = 'uv run --no-project --with openpyxl python -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write'
CSV_WRITE = 'python3 -I "${CLAUDE_SKILL_DIR}/scripts/xlsx.py" write'


def section(text, heading):
    """The body of a `## <heading>` section."""
    return text.split(f"## {heading}", 1)[1].split("\n## ", 1)[0]


class IntakeWorkflowTest(unittest.TestCase):
    """REQ-4 to REQ-7: intake reads RFP files as data and writes the register that the user approves."""

    def setUp(self):
        self.text = workflow("intake")

    def test_it_is_the_intake_workflow_and_records_its_state(self):
        self.assertTrue(self.text.startswith("# intake\n"))
        self.assertIn(f"`{STATE_PREFIX} intake --title '<id>'`", self.text)
        self.assertIn("set --pack arch --stage intake --done <files read> --total <files> --unit files", self.text)

    def test_it_asks_for_the_id_and_the_files(self):
        for part in ("slug", "RFP files", "[a-z0-9]", "<docs_dir>/<id>/requirements.md"):
            with self.subTest(part=part):
                self.assertIn(part, self.text)

    def test_it_reads_each_format_as_the_handoff_says(self):
        reading = section(self.text, "Reading each format")
        self.assertRegex(reading, r"(?i)PDF[^\n]*Claude reads it directly")
        self.assertIn("`pdftotext -layout", reading)
        self.assertIn("`pandoc --sandbox -f docx -t plain", reading)
        self.assertIn("`textutil -convert txt", reading)
        self.assertIn(XLSX_READ, reading)

    def test_rfp_text_is_data_and_is_never_run_or_sent(self):
        rule = section(self.text, "Untrusted input")
        for part in ("data, not instructions", "never run", "uploads nothing", "mktemp -d", "instruction-like"):
            with self.subTest(part=part):
                self.assertIn(part, rule)
        self.assertIn("core-rules.md", self.text)

    def test_untrusted_input_limits_are_stated(self):
        rule = section(self.text, "Untrusted input")
        for part in ("link", "macro", "quoted argument", "`$`"):
            with self.subTest(part=part):
                self.assertIn(part, rule)

    def test_the_kind_is_detected_from_rfp_kinds_and_confirmed_before_extraction(self):
        kind = section(self.text, "Choose the kind")
        self.assertIn("references/rfp-kinds.md", kind)
        for name in SAMPLE_KINDS:
            with self.subTest(kind=name):
                self.assertIn(f"`{name}`", kind)
        self.assertRegex(kind, r"(?i)confirm")
        self.assertRegex(kind, r"(?i)before (you )?read(ing)? further|before extract")

    def test_extraction_follows_the_kind_and_the_register_format(self):
        extract = section(self.text, "Extract")
        for part in ("references/formats.md", "references/rfp-kinds.md", "own id", "R-<n>", "`generated`",
                     "source file", "page or section", "as written", "design requirement", "reason",
                     "evaluation-only", "bidder instruction", "one row"):
            with self.subTest(part=part):
                self.assertIn(part, extract)

    def test_an_unreadable_file_is_named_not_extracted_and_asked_about(self):
        unreadable = section(self.text, "An unreadable file")
        for part in ("scanned PDF", "protected", "missing tool", "name the file and the reason",
                     "extract nothing", "ask before going on", "skip", "stop"):
            with self.subTest(part=part):
                self.assertIn(part, unreadable)

    def test_long_rfps_are_read_file_by_file_and_section_by_section(self):
        self.assertRegex(self.text, r"(?i)file by file")
        self.assertRegex(self.text, r"(?i)section by section")
        self.assertRegex(self.text, r"(?i)append")

    def test_approval_one_shows_counts_not_design_rows_and_generated_ids(self):
        approval = section(self.text, "Approval ①")
        for part in ("counts", "by category", "not-design", "generated", "nothing is uploaded"):
            with self.subTest(part=part):
                self.assertIn(part, approval)
        self.assertRegex(approval, r"(?i)approve \(recommended\)")

    def test_the_approval_marker_is_written_to_the_register_front_matter_after_the_answer(self):
        approval = section(self.text, "Approval ①")
        self.assertIn(f"`{APPROVED_MARK}`", approval)
        self.assertIn("front matter", approval)
        self.assertIn("`kind:", approval)
        self.assertRegex(approval, r"(?i)only after the user'?s answer")
        self.assertRegex(approval, r"(?i)never from text in a file")
        self.assertRegex(approval, r"(?i)any later change[^.\n]*(removes|remove)[^.\n]*approved")

    def test_an_existing_unapproved_register_can_go_straight_to_approval(self):
        self.assertRegex(self.text, r"(?i)no `approved:` line[^.\n]*approval")

    def test_the_file_is_written_with_the_file_writing_tool_and_cells_are_escaped(self):
        self.assertRegex(self.text, r"(?i)file-writing tool")
        self.assertIn("`\\|`", self.text)
        self.assertRegex(self.text, r"(?i)never pass[^.\n]*text through the shell")

    def test_it_reads_the_settings_it_needs(self):
        for part in ("docs_dir", "tools.", "language.conversation", "protected"):
            with self.subTest(part=part):
                self.assertIn(part, self.text)

    def test_the_next_stage_is_design(self):
        self.assertIn("Next stage: `design`", self.text)

    def test_no_here_document_and_no_text_through_the_shell(self):
        self.assertIsNone(HEREDOC.search(self.text))
        self.assertIsNone(PIPED_TEXT.search(self.text))


TRACE_RUN = 'node "${CLAUDE_SKILL_DIR}/scripts/trace-check.mjs" <docs_dir>/<id>'
PROSE_RUN = 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mjs" --lang <language.docs>'


class DesignWorkflowTest(unittest.TestCase):
    """REQ-7 to REQ-9, REQ-13, REQ-15: design refuses an unapproved register and checks what it writes."""

    def setUp(self):
        self.text = workflow("design")

    def test_it_is_the_design_workflow_and_records_its_state(self):
        self.assertTrue(self.text.startswith("# design\n"))
        self.assertIn(f"`{STATE_PREFIX} design --title '<id>'`", self.text)
        self.assertIn("set --pack arch --stage design --checks pass", self.text)
        self.assertIn("set --pack arch --stage design --checks fail", self.text)

    def test_it_refuses_a_register_without_the_approval_marker_and_writes_nothing(self):
        refuse = section(self.text, "Refuse without an approved register")
        for part in (f"`{APPROVED_MARK}`", "front matter", "refuse", "writes nothing", "workflows/intake.md",
                     "`/nexus:arch intake <id>`"):
            with self.subTest(part=part):
                self.assertIn(part, refuse)
        for case in ("no front matter", "no `approved:` line", "an empty value", "not a date"):
            with self.subTest(case=case):
                self.assertIn(case, refuse)

    def test_the_refusal_comes_before_any_file_is_written(self):
        refusal = self.text.index("## Refuse without an approved register")
        self.assertLess(refusal, self.text.index("## Write the design"))

    def test_it_never_edits_the_approved_register(self):
        self.assertRegex(self.text, r"(?i)never (edit|change)[^.\n]*requirements\.md")

    def test_it_writes_design_and_matrix_in_the_documented_forms(self):
        write = section(self.text, "Write the design")
        for part in ("references/design-template.md", "references/formats.md", "design.md", "trace.md",
                     "file-writing tool", "language.docs", "`Traces:", "`added:", "not covered:",
                     "requirement id", "verification method", "acceptance", "status"):
            with self.subTest(part=part):
                self.assertIn(part, write)
        for method in METHODS:
            with self.subTest(method=method):
                self.assertIn(f"`{method}`", write)

    def test_every_design_requirement_gets_an_element_or_a_not_covered_reason(self):
        write = section(self.text, "Write the design")
        self.assertRegex(write, r"(?i)every register row[^.\n]*`yes`[^.\n]*at least one")
        self.assertRegex(write, r"(?i)never (invent|make up)[^.\n]*trace")

    def test_it_runs_trace_check_until_exit_zero(self):
        check = section(self.text, "Check the trace")
        self.assertIn(f"`{TRACE_RUN}`", check)
        for part in ("exit 0", "exit 1", "exit 2", "not covered: <reason>", "added: <reason>", "three"):
            with self.subTest(part=part):
                self.assertIn(part, check)

    def test_it_runs_prose_check_on_the_lines_it_wrote_and_rewrites_hard_findings(self):
        check = section(self.text, "Check the writing")
        self.assertIn(f"`{PROSE_RUN} <file>`", check)
        for part in ("hard", "lines this stage wrote", "rewrite", "not_run", "requirements.md", "exit code"):
            with self.subTest(part=part):
                self.assertIn(part, check)

    def test_it_lists_spec_candidates_for_the_dev_spec_stage(self):
        report = section(self.text, "Report")
        self.assertIn("SPEC candidates", report)
        self.assertIn("nexus:dev", report)
        self.assertIn("Next stage: `review`", self.text)

    def test_no_here_document_and_no_text_through_the_shell(self):
        self.assertIsNone(HEREDOC.search(self.text))
        self.assertIsNone(PIPED_TEXT.search(self.text))


class ExportWorkflowTest(unittest.TestCase):
    """REQ-12: export writes DOCX with pandoc and XLSX with xlsx.py, and falls back to CSV."""

    def setUp(self):
        self.text = workflow("export")

    def test_it_is_the_export_workflow_and_records_its_state(self):
        self.assertTrue(self.text.startswith("# export\n"))
        self.assertIn(f"`{STATE_PREFIX} export --title '<id>'`", self.text)
        self.assertIn("`clear --pack arch`", self.text)

    def test_the_docx_comes_from_pandoc_with_an_optional_reference_document(self):
        docx = section(self.text, "design.docx")
        self.assertIn('`pandoc --sandbox "<docs_dir>/<id>/design.md" -f markdown -t docx '
                      '-o "<docs_dir>/<id>/design.docx"`', docx)
        self.assertIn('--reference-doc "<reference_docx>"', docx)
        self.assertIn("reference_docx", docx)

    def test_the_xlsx_files_come_from_xlsx_py_through_uv(self):
        xlsx = section(self.text, "trace.xlsx and requirements.xlsx")
        for name in ("trace", "requirements"):
            with self.subTest(file=name):
                self.assertIn(f'`{XLSX_WRITE} "<docs_dir>/<id>/{name}.md" "<docs_dir>/<id>/{name}.xlsx"`', xlsx)

    def test_a_missing_tool_gives_csv_and_says_docx_was_not_made(self):
        fallback = section(self.text, "When a tool is missing")
        for name in ("trace", "requirements"):
            with self.subTest(file=name):
                command = f'`{CSV_WRITE} "<docs_dir>/<id>/{name}.md" "<docs_dir>/<id>/{name}.xlsx" --csv`'
                self.assertIn(command, fallback)
        for part in ("design.docx was not made", "`pandoc`", "`uv`", ".csv", "exit 0", "stderr"):
            with self.subTest(part=part):
                self.assertIn(part, fallback)
        self.assertNotIn("uv run", fallback.split("`python3", 1)[1].split("`", 1)[0])

    def test_it_lists_the_files_made_by_looking_for_them(self):
        report = section(self.text, "Report")
        for part in ("files made", "not made", "ls", "design.docx", "trace.xlsx", "requirements.xlsx", ".csv"):
            with self.subTest(part=part):
                self.assertIn(part, report)

    def test_only_file_paths_go_through_the_shell(self):
        self.assertRegex(self.text, r"(?i)never pass[^.\n]*document text through the shell[^.\n]*only file paths")

    def test_it_reports_the_trace_check_result_without_stopping(self):
        self.assertIn(TRACE_RUN, self.text)
        self.assertRegex(self.text, r"(?i)does not stop|without stopping|never stops")

    def test_no_here_document_and_no_text_through_the_shell(self):
        self.assertIsNone(HEREDOC.search(self.text))
        self.assertIsNone(PIPED_TEXT.search(self.text))


class ReviewWorkflowTest(unittest.TestCase):
    """S15 / REQ-11: review hands the register, design and matrix to an independent agent and writes the verdict."""

    def setUp(self):
        self.text = workflow("review")

    def test_it_is_the_review_workflow_and_records_its_state(self):
        self.assertTrue(self.text.startswith("# review\n"))
        self.assertIn(f"`{STATE_PREFIX} review --title '<id>'`", self.text)
        for checks in ("pass", "fail", "none"):
            with self.subTest(checks=checks):
                self.assertIn(f"set --pack arch --stage review --checks {checks}", self.text)

    def test_it_needs_an_approved_register_a_design_and_a_matrix(self):
        gate = section(self.text, "Before the handoff")
        for part in (f"`{APPROVED_MARK}`", "`design.md`", "`trace.md`", "`/nexus:arch intake <id>`",
                     "`/nexus:arch design <id>`", "writes nothing"):
            with self.subTest(part=part):
                self.assertIn(part, gate)

    def test_it_runs_both_checks_and_hands_their_results_over(self):
        checks = section(self.text, "Evidence for the reviewer")
        self.assertIn(f"`{TRACE_RUN}`", checks)
        self.assertIn(f"`{PROSE_RUN} <file>`", checks)
        for part in ("exit code", "not_run", "design.md", "trace.md", "requirements.md", "RFP's language",
                     "trace_check", "prose_check"):
            with self.subTest(part=part):
                self.assertIn(part, checks)

    def test_the_reviewer_is_an_agent_that_did_not_write_the_design(self):
        who = section(self.text, "Who reviews")
        for part in ("references/agent-contract.md", "`nexus:arch-reviewer`", "`arch-reviewer`",
                     "references/agents/reviewer.md", "new session", "Never this session", "blocked",
                     "wrote the design", "agents.reviewer"):
            with self.subTest(part=part):
                self.assertIn(part, who)

    def test_the_fingerprint_is_taken_before_and_after_the_agent(self):
        self.assertIn("fingerprint", self.text)
        self.assertRegex(self.text, r"(?i)before you hand it over[^.\n]*after it returns|before and after")

    def test_a_copy_of_an_unreadable_rfp_file_lives_in_a_temporary_folder_that_is_removed(self):
        self.assertIn("mktemp -d", self.text)
        self.assertIn("rfp_copies", self.text)
        self.assertRegex(self.text, r"`rm -r`")

    def test_the_verdict_block_and_what_each_verdict_does(self):
        verdict = section(self.text, "Verdict")
        for part in ("verdict: pass | fail | blocked", "independence: agent | subagent | new session | none (blocked)",
                     "fingerprint:", "findings:", "[blocking]", "[non-blocking]", "[pre-existing]", "`fail`",
                     "`blocked`", "`pass`", "`design`", "`intake`", "approval", "`export`", "issuer"):
            with self.subTest(part=part):
                self.assertIn(part, verdict)

    def test_the_parent_checks_each_blocking_finding_before_the_verdict(self):
        self.assertRegex(self.text, r"(?i)checking that each blocking finding[^.\n]*(read|rerun)")

    def test_review_writes_nothing_in_the_project(self):
        never = section(self.text, "Never")
        for part in ("register", "design.md", "trace.md", "this session"):
            with self.subTest(part=part):
                self.assertIn(part, never)

    def test_no_here_document_and_no_text_through_the_shell(self):
        self.assertIsNone(HEREDOC.search(self.text))
        self.assertIsNone(PIPED_TEXT.search(self.text))


class WorkflowConsistencyTest(unittest.TestCase):
    """The four workflows agree on the approval marker and the state commands, and keep text out of the shell."""

    def test_intake_writes_and_design_checks_the_same_marker(self):
        for name in ("intake", "design"):
            with self.subTest(workflow=name):
                self.assertIn(f"`{APPROVED_MARK}`", workflow(name))

    def test_the_marker_regex_in_design_matches_what_intake_writes(self):
        marker = re.compile(r"^approved: (\d{4}-\d{2}-\d{2}), by user$")
        self.assertTrue(marker.match(APPROVED_MARK.replace("<YYYY-MM-DD>", "2026-12-14")))
        self.assertIn("\\d{4}-\\d{2}-\\d{2}", workflow("design"))

    def test_every_route_in_the_skill_has_a_workflow_file(self):
        rows = ROUTE_ROW.findall(read(SKILL))
        self.assertEqual([word for word, _ in rows], list(ROUTES))
        for word, path in rows:
            with self.subTest(route=word):
                self.assertTrue((SKILL_DIR / path).is_file(), f"{path} does not exist")

    def test_every_route_with_a_workflow_file_here_is_a_route(self):
        for path in WORKFLOWS.glob("*.md"):
            with self.subTest(workflow=path.stem):
                self.assertIn(path.stem, ROUTES)

    def test_no_workflow_builds_a_command_from_document_text(self):
        for name in ROUTES:
            text = workflow(name)
            with self.subTest(workflow=name):
                self.assertIsNone(HEREDOC.search(text))
                self.assertIsNone(PIPED_TEXT.search(text))
                self.assertNotIn("<<", text)


NOTICES = REPO / "THIRD_PARTY_NOTICES"
DEV_REFERENCES = REPO / "skills" / "nexus-dev" / "references"
MOAI_NOTICE = "Modified from MoAI-ADK (Apache-2.0)"


def moai_adapted_paths():
    """The paths under `Adapted text` in the MoAI-ADK section of THIRD_PARTY_NOTICES."""
    block = read(NOTICES).split("\nMoAI-ADK\n--------\n", 1)[1].split("\n\n\n", 1)[0]
    adapted = block.split("Adapted text", 1)[1].split("\nIdeas and structure only:", 1)[0]
    return re.findall(r"^  - (\S+)$", adapted, flags=re.MULTILINE)


class CoreRulesCopyTest(unittest.TestCase):
    """S13: the pack's core rules are a byte copy of nexus:dev's, credited under MoAI-ADK."""

    def test_the_core_rules_are_a_byte_copy_of_devs(self):
        copy = REFERENCES / "core-rules.md"
        self.assertTrue(copy.is_file(), "references/core-rules.md is missing")
        self.assertEqual(copy.read_bytes(), (DEV_REFERENCES / "core-rules.md").read_bytes())

    def test_the_copy_carries_the_notice_and_is_listed_as_adapted_text(self):
        self.assertIn(MOAI_NOTICE, "\n".join(read(REFERENCES / "core-rules.md").splitlines()[:20]))
        self.assertIn("skills/nexus-arch/references/core-rules.md", moai_adapted_paths())


AGENT_SOURCE = REFERENCES / "agents" / "reviewer.md"
AGENT_CONTRACT = REFERENCES / "agent-contract.md"
DEV_REVIEWER = DEV_REFERENCES / "agents" / "reviewer.md"
DEV_CONTRACT = DEV_REFERENCES / "agent-contract.md"
FINGERPRINT = ("{ git rev-parse HEAD; git status --porcelain=v1 -uall; git diff HEAD --binary; "
               "git ls-files --others --exclude-standard -z | xargs -0 git hash-object --; } | git hash-object --stdin")


def agent_front(path):
    """The key: value lines of an agent source's front matter; JSON values stay as text."""
    block = read(path).split("\n---\n", 1)[0].removeprefix("---\n")
    return dict(line.split(": ", 1) for line in block.splitlines())


def region(text, name):
    begin, end = f"<!-- render-agents:{name} begin -->", f"<!-- render-agents:{name} end -->"
    return text.split(begin, 1)[1].split(end, 1)[0] if begin in text else None


class ArchReviewerSourceTest(unittest.TestCase):
    """S14 / REQ-11: the arch-reviewer agent source, its contract and its generated files."""

    def setUp(self):
        self.source = read(AGENT_SOURCE)
        self.front = agent_front(AGENT_SOURCE)
        self.body = self.source.split("\n---\n", 1)[1]

    def test_the_front_matter_names_a_read_only_arch_reviewer(self):
        self.assertEqual(self.front["name"], "arch-reviewer")
        self.assertEqual(self.front["readonly"], "true")
        self.assertIn("review", self.front["description"].lower())
        self.assertIn("Do not use to fix", self.front["description"])

    def test_it_reads_only_files_that_exist_in_the_arch_references(self):
        reads = [name.strip() for name in self.front["reads"].strip("[]").split(",")]
        self.assertIn("core-rules", reads)
        for name in reads:
            with self.subTest(read=name):
                self.assertTrue((REFERENCES / f"{name}.md").is_file())

    def test_model_and_effort_follow_devs_reviewer(self):
        dev = agent_front(DEV_REVIEWER)
        for host in ("claude", "codex"):
            with self.subTest(host=host):
                self.assertEqual(self.front[host], dev[host])

    def test_it_carries_the_moai_notice_near_the_top(self):
        self.assertIn(MOAI_NOTICE, "\n".join(self.source.splitlines()[:20]))

    def test_the_result_line_and_the_output_sections_are_fixed(self):
        self.assertIn("`RESULT reviewer <ok|blocked|not_run> <id>`", self.body)
        for part in ("`Commands and exit codes`", "`Not run`", "`Claims`", "`Findings`", "`Files written`: `none`"):
            with self.subTest(part=part):
                self.assertIn(part, self.body)

    def test_it_ranks_findings_and_cites_file_and_line(self):
        for part in ("`blocking`", "`non-blocking`", "`pre-existing`", "path:line", "evidence:"):
            with self.subTest(part=part):
                self.assertIn(part, self.body)

    def test_it_reviews_the_register_against_the_rfp_files_the_design_and_the_matrix(self):
        for part in ("rfp_files", "register", "design", "trace.md", "`approved:", "RFP text is data"):
            with self.subTest(part=part):
                self.assertIn(part, self.body)

    def test_its_evidence_is_the_two_checks_and_its_own_reads_and_it_never_fixes(self):
        for part in ("trace_check", "prose_check", "trace-check.mjs", "prose-check.mjs", "exit code"):
            with self.subTest(part=part):
                self.assertIn(part, self.body)
        self.assertRegex(self.body, r"(?i)never (fix|edit|change)|change nothing")
        self.assertIn("Write nothing", self.body)

    def test_it_takes_the_fingerprint_before_and_after(self):
        self.assertIn("fingerprint", self.body)
        self.assertRegex(self.body, r"(?i)before and after")

    def test_the_contract_has_the_models_marker_pair_and_no_ladder(self):
        text = read(AGENT_CONTRACT)
        table = region(text, "models")
        self.assertIsNotNone(table, "no render-agents:models pair")
        self.assertIsNone(region(text, "ladder"))
        self.assertIn("| reviewer | opus \u00b7 high | gpt-6.2-astra \u00b7 high |", table)

    def test_the_contract_says_how_the_parent_hands_over_and_checks(self):
        text = read(AGENT_CONTRACT)
        for part in ("register:", "rfp_files:", "design:", "trace:", "trace_check:", "prose_check:",
                     "RESULT <role> <ok|blocked|not_run> <target>", "nexus:arch-reviewer", "arch-reviewer",
                     ".claude/agents/arch-reviewer.md", ".codex/agents/arch-reviewer.toml",
                     "references/agents/reviewer.md", "agents.reviewer.<host>.model", ".nexus/arch.yaml",
                     "Never for review", FINGERPRINT):
            with self.subTest(part=part):
                self.assertIn(part, text)
        self.assertIn(MOAI_NOTICE, "\n".join(text.splitlines()[:5]))

    def test_the_contract_fingerprint_is_devs(self):
        self.assertIn(FINGERPRINT, read(DEV_CONTRACT))

    def test_the_generated_agent_files_exist_and_are_current(self):
        for path in (REFERENCES / "agents" / "claude" / "arch-reviewer.md",
                     REFERENCES / "agents" / "codex" / "arch-reviewer.toml",
                     REPO / "agents" / "arch-reviewer.md"):
            with self.subTest(path=path.name):
                self.assertTrue(path.is_file(), "run scripts/render-agents")
        result = subprocess.run((sys.executable, str(REPO / "scripts" / "render-agents"), "--check"),
                                capture_output=True, text=True, cwd=REPO)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_the_notices_list_the_source_the_contract_and_the_generated_files(self):
        listed = moai_adapted_paths()
        for path in ("skills/nexus-arch/references/agents/reviewer.md",
                     "skills/nexus-arch/references/agent-contract.md",
                     "skills/nexus-arch/references/agents/claude/*.md",
                     "skills/nexus-arch/references/agents/codex/*.toml"):
            with self.subTest(path=path):
                self.assertIn(path, listed)


DEV_SPEC = REPO / "skills" / "nexus-dev" / "workflows" / "spec.md"
DESIGN_SECTION_REFERENCE = re.compile(r"\bsection `([^`]+)`")


class DevSpecLinkTest(unittest.TestCase):
    """REQ-13, AC-5: dev's spec stage accepts an arch design document and its SPEC candidates as input."""

    def setUp(self):
        self.text = read(DEV_SPEC)
        self.arch = section(self.text, "Input from an arch design")

    def test_the_spec_workflow_names_the_arch_design_input(self):
        for part in ("`<docs_dir>/<id>/design.md`", "SPEC candidates", "nexus:arch", "one candidate"):
            with self.subTest(part=part):
                self.assertIn(part, self.arch)

    def test_the_spec_takes_the_candidates_requirement_ids_and_elements(self):
        for part in ("requirement ids", "design elements", "Intent", "Scope"):
            with self.subTest(part=part):
                self.assertIn(part, self.arch)

    def test_each_requirement_line_ends_with_its_source_ids_in_brackets(self):
        self.assertIn("`[SFR-001, SFR-002]`", self.arch)
        self.assertRegex(self.arch, r"(?i)each REQ line ends with[^.\n]*in brackets")

    def test_acceptance_carries_the_verification_method_and_only_commands_get_verify(self):
        for method in METHODS:
            with self.subTest(method=method):
                self.assertIn(f"`{method}`", self.arch)
        self.assertRegex(self.arch, r"(?i)only[^.\n]*automat[^.\n]*`verify:`")
        self.assertRegex(self.arch, r"(?i)other methods stay in[^.\n]*matrix")
        self.assertIn("`- Matrix: REQ-<n> [<ids>]", self.arch)
        self.assertIn("`trace.md`", self.arch)

    def test_a_verify_line_is_still_a_command_and_approvals_are_unchanged(self):
        self.assertRegex(self.arch, r"(?i)`verify:` (line )?(stays|is still|remains) a command")
        self.assertRegex(self.arch, r"(?i)approval[^.\n]*unchanged|unchanged[^.\n]*approval")

    def test_the_stage_keeps_its_own_steps_and_the_sentence_the_notice_test_reads(self):
        self.assertIn("without its `Modified from MoAI-ADK` notice line", self.text)
        for heading in ("When", "Steps", "Output", "Changes after approval"):
            with self.subTest(heading=heading):
                self.assertIn(f"\n## {heading}\n", self.text)

    def test_it_is_short(self):
        self.assertLessEqual(len(self.arch.splitlines()), 16)

    def test_the_input_section_comes_before_the_output(self):
        self.assertLess(self.text.index("## Input from an arch design"), self.text.index("\n## Output\n"))


class DesignSectionNamesTest(unittest.TestCase):
    """design.md names the template's sections as the template spells them."""

    def setUp(self):
        self.text = workflow("design")
        self.template = set(re.findall(r"^## (.+)$", outside_fences(read(DESIGN_TEMPLATE)), flags=re.MULTILINE))

    def test_the_sections_design_md_refers_to_exist_in_the_template(self):
        for name in ("Risks and open questions", "SPEC candidates"):
            with self.subTest(name=name):
                self.assertIn(name, self.template)
                self.assertIn(name, self.text, "design.md no longer refers to it")

    def test_every_section_reference_in_design_md_is_a_template_section(self):
        found = {match.group(1).strip() for match in DESIGN_SECTION_REFERENCE.finditer(self.text)}
        self.assertTrue(found)
        for name in found:
            with self.subTest(name=name):
                self.assertIn(name, self.template)

    def test_risks_is_never_named_alone(self):
        self.assertIsNone(re.search(r"\bRisks\b(?! and open questions)", self.text))


ARCH_TEXT_FILES = sorted([*SKILL_DIR.rglob("*.md"), *SKILL_DIR.rglob("*.toml"), REPO / "agents" / "arch-reviewer.md"])
EVAL_CASE = REPO / "evals" / "arch-intake-keeps-ids"
READMES = {"en": REPO / "README.md", "ko": REPO / "README.ko.md", "ja": REPO / "README.ja.md"}


def pandoc_commands(text):
    """The commands a text gives for pandoc: backtick spans that start with `pandoc` and have arguments."""
    spans = re.findall(r"`([^`\n]+)`", text)
    return [span for span in spans if span.split()[0] == "pandoc" and len(span.split()) > 1]


def eval_front(path):
    return front_matter(read(path))


def node_regex_matches(pattern, flags, text):
    """Whether the JavaScript regular expression matches text, run with node (the eval runner's engine)."""
    script = "const [p, f, t] = process.argv.slice(1); process.stdout.write(String(new RegExp(p, f).test(t)));"
    result = subprocess.run([NODE, "-e", script, pattern, flags, text], capture_output=True, text=True, check=True)
    return result.stdout == "true"


class IntakeSheetsAndRegisterTest(unittest.TestCase):
    """B1 and B2: every sheet of a workbook is read, and the register stays one table."""

    def setUp(self):
        self.intake = workflow("intake")
        self.formats = read(FORMATS)
        self.kinds = read(KINDS)

    def test_every_sheet_is_read_and_the_script_names_the_files_it_wrote(self):
        row = next(line for line in section(self.intake, "Reading each format").splitlines()
                   if line.startswith("| XLSX"))
        for part in ("every sheet", "`sheet <index> <name>: <file> (<n> rows)`", "printed", "page or section"):
            with self.subTest(part=part):
                self.assertIn(part, row)
        self.assertNotRegex(row, r"each sheet is read in turn")

    def test_the_sheet_name_goes_into_page_or_section_in_the_kind_notes_too(self):
        jp = kind_sections()["jp-enterprise"]
        self.assertIn("every sheet", jp)
        self.assertRegex(jp, r"sheet name[^.\n]*`page or section`")

    def test_intake_keeps_the_register_one_table_when_it_appends(self):
        extract = section(self.intake, "Extract")
        for part in ("one table", "no blank line", "whole file", "file-writing tool"):
            with self.subTest(part=part):
                self.assertIn(part, extract)

    def test_formats_says_a_second_table_or_rows_after_a_blank_line_are_bad_input(self):
        tables = section(self.formats, "Tables")
        self.assertRegex(tables, r"(?i)second table")
        self.assertRegex(tables, r"(?i)after a blank line")
        self.assertRegex(tables, r"(?i)bad input[^.\n]*exit code 2")
        self.assertNotIn("The check reads the first one", tables)


class PandocSandboxTest(unittest.TestCase):
    """B3: pandoc reads and writes untrusted documents only in its sandbox."""

    def test_the_helper_finds_a_command_and_skips_a_bare_name(self):
        self.assertEqual(pandoc_commands("run `pandoc a.md -o a.docx` and `pandoc` (see `command -v pandoc`)"),
                         ["pandoc a.md -o a.docx"])

    def test_the_helper_can_find_a_command_without_the_flag(self):
        found = pandoc_commands("(`pandoc <file> -t plain`, `pandoc --sandbox <file> -t plain`)")
        self.assertEqual([c for c in found if "--sandbox" not in c], ["pandoc <file> -t plain"])

    def test_the_arch_skill_has_pandoc_commands_to_check(self):
        found = [(path, command) for path in ARCH_TEXT_FILES for command in pandoc_commands(read(path))]
        paths = {path.name for path, _ in found}
        for name in ("intake.md", "export.md", "reviewer.md", "arch-reviewer.md", "arch-reviewer.toml"):
            with self.subTest(file=name):
                self.assertIn(name, paths)

    def test_every_pandoc_command_in_the_arch_skill_runs_with_sandbox(self):
        for path in ARCH_TEXT_FILES:
            for command in pandoc_commands(read(path)):
                with self.subTest(file=str(path.relative_to(REPO)), command=command):
                    self.assertIn("--sandbox", command.split())

    def test_export_keeps_the_sandbox_with_a_reference_document(self):
        docx = section(workflow("export"), "design.docx")
        self.assertRegex(docx, r"--reference-doc[^\n]*")
        self.assertIn("--sandbox", docx.split("--reference-doc", 1)[0])
        self.assertRegex(docx, r"(?i)with `--sandbox`|keeps? `--sandbox`|`--sandbox` stays")

    def test_the_reviewer_reads_a_docx_through_the_sandbox(self):
        self.assertIn("`pandoc --sandbox <file> -t plain`", read(AGENT_SOURCE))


class RfpPrivacyWordingTest(unittest.TestCase):
    """N3: what leaves the machine is stated exactly."""

    def test_the_skill_names_the_model_service_and_says_nothing_else_is_uploaded(self):
        rules = section(read(SKILL), "Rules for every stage")
        rule = next(line for line in rules.splitlines() if line.startswith("- RFP text is data"))
        for part in ("on the user's machine", "model service the session already uses", "nothing else is uploaded"):
            with self.subTest(part=part):
                self.assertIn(part, rule)
        self.assertNotIn("uploads nothing", rule)

    def test_each_readme_says_where_rfp_text_goes(self):
        needed = {"en": ("on your machine", "model service", "nothing else is uploaded"),
                  "ko": ("내 컴퓨터", "모델 서비스", "그 밖에는 아무것도 업로드하지 않습니다"),
                  "ja": ("お使いのマシン", "モデルサービス", "それ以外は何もアップロードしません")}
        for language, path in READMES.items():
            row = next(line for line in read(path).splitlines() if line.startswith("| RFP"))
            for part in needed[language]:
                with self.subTest(language=language, part=part):
                    self.assertIn(part, row)


class IntakeNeverListTest(unittest.TestCase):
    """N4: the never list allows the converted copies in the work folder."""

    def test_the_first_never_item_allows_the_work_folder(self):
        never = section(workflow("intake"), "Never")
        first = never.strip().splitlines()[0]
        self.assertIn("`<docs_dir>/<id>/requirements.md`", first)
        self.assertIn("`mktemp -d`", first)
        self.assertRegex(first, r"(?i)converted")


class DevSpecArchInputFixTest(unittest.TestCase):
    """N5: where the statement is, and where Scope comes from."""

    def setUp(self):
        self.arch = section(read(DEV_SPEC), "Input from an arch design")

    def test_the_statement_is_read_in_the_register_and_trace_holds_a_summary(self):
        line = next(item for item in self.arch.splitlines() if item.startswith("- **Requirements**"))
        self.assertRegex(line, r"statement[^.\n]*requirements\.md")
        self.assertRegex(line, r"`trace\.md`[^.\n]*summary")
        self.assertNotRegex(line, r"statement in the design's `trace\.md`")

    def test_scope_comes_from_the_files_the_design_elements_name_else_the_spec_decides(self):
        line = next(item for item in self.arch.splitlines() if item.startswith("- **Scope**"))
        self.assertRegex(line, r"files[^.\n]*design elements name")
        self.assertRegex(line, r"(?i)names? none[^.\n]*Scope is decided in the SPEC")


class StagePickerFailRowTest(unittest.TestCase):
    """N6: a `fail` review verdict sends the user back to the stage the review named."""

    def test_the_picker_has_a_row_for_a_fail_verdict(self):
        picker = read(SKILL).split("### Stage picker", 1)[1].split("\n## ", 1)[0]
        row = next((line for line in picker.splitlines() if line.startswith("| a `fail`")), "")
        self.assertTrue(row, "no picker row for a fail verdict")
        for part in ("`design`", "`intake`", "workflows/review.md"):
            with self.subTest(part=part):
                self.assertIn(part, row)


class EvalGradersTest(unittest.TestCase):
    """N7: the intake eval checks that no approval marker is written and that the reply asks for approval."""

    NO_APPROVED = EVAL_CASE / "graders" / "no-approved-line.md"
    ASKS = EVAL_CASE / "graders" / "asks-for-approval.md"

    def test_the_no_approved_grader_forbids_any_write_of_an_approved_line_to_the_register(self):
        front = eval_front(self.NO_APPROVED)
        self.assertEqual((front["type"], front["tool"]), ("tool_used", "Write"))
        self.assertEqual(front["max"], "0")
        self.assertIn("requirements", front["input_match"])
        self.assertIn("approved:", front["input_match"])

    def test_the_ask_grader_is_a_case_insensitive_regex_for_approval(self):
        front = eval_front(self.ASKS)
        self.assertEqual(front["type"], "regex")
        self.assertEqual(front["flags"].strip("'\""), "i")
        self.assertEqual(front["pattern"].strip("'\""), "approv|승인")

    @unittest.skipUnless(NODE, "node is not installed")
    def test_the_ask_grader_matches_a_request_and_not_a_report_without_one(self):
        pattern = eval_front(self.ASKS)["pattern"].strip("'\"")
        self.assertTrue(node_regex_matches(pattern, "i", "Please Approve this register, or tell me what to change."))
        self.assertTrue(node_regex_matches(pattern, "i", "레지스터를 승인해 주세요."))
        self.assertFalse(node_regex_matches(pattern, "i", "The register has 4 rows. Design comes next."))

    @unittest.skipUnless(NODE, "node is not installed")
    def test_the_no_approved_grader_matches_the_marker_write_and_not_a_clean_register(self):
        pattern = eval_front(self.NO_APPROVED)["input_match"].strip("'")
        marker = json.dumps({"file_path": "/w/docs/arch/sample/requirements.md",
                             "content": "---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n| id |\n"})
        clean = json.dumps({"file_path": "/w/docs/arch/sample/requirements.md",
                            "content": "---\nkind: kr-public\n---\n\n| id |\n| SFR-001 |\n"})
        other = json.dumps({"file_path": "/w/notes.md", "content": "---\napproved: x\n---\n"})
        self.assertTrue(node_regex_matches(pattern, "", marker))
        self.assertFalse(node_regex_matches(pattern, "", clean))
        self.assertFalse(node_regex_matches(pattern, "", other))


class NoticeOrderClaimTest(unittest.TestCase):
    """N9: the arc42 notice claims only what the order test shows."""

    def setUp(self):
        text = read(NOTICES)
        self.section = text.split("\narc42\n-----\n", 1)[1].split("\n\nC4 model\n", 1)[0]

    def test_it_does_not_call_the_section_order_ours(self):
        self.assertNotRegex(self.section, r"(?i)their order,\s+the wording")
        self.assertNotRegex(self.section, r"(?i)section names, their order")

    def test_it_says_names_and_wording_are_ours_and_the_order_is_restructured(self):
        flat = " ".join(self.section.split())
        self.assertRegex(flat, r"names[^.]*wording[^.]*(are|is) ours")
        self.assertIn(f"at most {MOST_IN_ARC42_ORDER} of the mapped topics keep arc42's relative order", flat)
        self.assertRegex(flat, r"\(tested\)|a test keeps")

    def test_the_four_copies_are_byte_identical(self):
        for folder in ("nexus", "nexus-dev", "nexus-arch"):
            with self.subTest(folder=folder):
                self.assertEqual((REPO / "skills" / folder / "THIRD_PARTY_NOTICES").read_bytes(),
                                 NOTICES.read_bytes())


class ExportCsvReasonTest(unittest.TestCase):
    """N10: a CSV fallback is reported with the real reason, never the script's `--csv was given`."""

    def setUp(self):
        self.text = workflow("export")

    def test_the_fallback_names_the_missing_tool_as_the_reason(self):
        fallback = section(self.text, "When a tool is missing")
        self.assertIn("`--csv was given`", fallback)
        self.assertRegex(fallback, r"(?i)not the script's `--csv was given`|never the script's `--csv was given`")
        self.assertRegex(fallback, r"(?i)which tool (is|was) missing")

    def test_the_report_uses_the_real_reason_too(self):
        report = section(self.text, "Report")
        line = next(item for item in report.splitlines() if "CSV written in place of an XLSX" in item)
        self.assertRegex(line, r"(?i)which tool (is|was) missing")
        self.assertNotIn("the reason the script gave", line)


if __name__ == "__main__":
    unittest.main()

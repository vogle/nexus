"""Tests for the core skill's prose check: scripts/prose-check.mjs (Node) and references/writing/patterns.json.

SPEC-20261214-writing-rules, AC-2 to AC-4.

The script reads its patterns from ../references/writing/patterns.json, relative to its own folder. Each test
copies the script into a temporary folder, writes sandbox pattern data where the script looks for it and runs it
there, so these tests do not depend on the rules the real file holds.
Run: python3 -m unittest tests/test_prose_check.py
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "skills" / "nexus" / "scripts" / "prose-check.mjs"
PATTERNS = REPO / "skills" / "nexus" / "references" / "writing" / "patterns.json"
NODE = shutil.which("node")
ALLOWED_IMPORTS = {"node:fs", "node:path", "node:url", "node:process"}


def pattern(id_: str, cls: str, regex: str, example: str, **extra) -> dict:
    return {"id": id_, "class": cls, "regex": regex, "example": example, **extra}


EN_HARD = pattern("en-delve", "hard", r"\bdelve\b", "Delve", flags="i")
EN_COUNT = pattern("en-however", "count", r"\bhowever\b", "However", flags="i", threshold=2)
SANDBOX = {
    "ko": [pattern("ko-hard", "hard", "아니라는 점", "아니라는 점"),
           pattern("ko-through", "count", "를 통해", "이를 통해", threshold=2)],
    "ja": [pattern("ja-hard", "hard", "と言えるでしょう", "と言えるでしょう")],
    "en": [EN_HARD,
           pattern("en-exact", "hard", r"\bTapestry\b", "Tapestry"),
           EN_COUNT,
           pattern("en-various", "judgment", r"\bvarious\b", "various")],
}


def only_en(*patterns: dict) -> dict:
    return {"ko": [], "ja": [], "en": list(patterns)}


@unittest.skipIf(NODE is None, "node is not installed")
class ProseCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.work = self.root / "work"
        self.work.mkdir()
        (self.root / "scripts").mkdir()
        self.script = self.root / "scripts" / "prose-check.mjs"
        shutil.copy(SCRIPT, self.script)
        self.patterns_file = self.root / "references" / "writing" / "patterns.json"
        self.patterns_file.parent.mkdir(parents=True)
        self.use_patterns(SANDBOX)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def use_patterns(self, data: dict) -> None:
        self.use_raw(json.dumps(data, ensure_ascii=False))

    def use_raw(self, text: str) -> None:
        self.patterns_file.write_text(text, encoding="utf-8")

    def doc(self, name: str, text: str) -> str:
        (self.work / name).write_text(text, encoding="utf-8")
        return name

    def run_check(self, *args: str, stdin: str = "") -> subprocess.CompletedProcess:
        return subprocess.run(
            [NODE, str(self.script), *args], input=stdin, capture_output=True, text=True, encoding="utf-8",
            cwd=self.work, check=False,
        )

    def snapshot(self) -> dict:
        return {str(p.relative_to(self.root)): (p.stat().st_size, p.stat().st_mtime_ns)
                for p in sorted(self.root.rglob("*")) if p.is_file()}

    def assert_refused(self, result: subprocess.CompletedProcess) -> None:
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertNotEqual(result.stderr.strip(), "")


class CliErrorsTest(ProseCase):
    """SPEC-20261214-writing-rules AC-4 (REQ-6, REQ-7): a bad call exits 2 and writes nothing."""

    def test_missing_lang_exits_2(self) -> None:
        self.assert_refused(self.run_check(stdin="delve"))

    def test_lang_without_a_value_exits_2(self) -> None:
        self.assert_refused(self.run_check("--lang", stdin="delve"))

    def test_unknown_language_exits_2(self) -> None:
        self.assert_refused(self.run_check("--lang", "fr", stdin="delve"))

    def test_unknown_flag_exits_2(self) -> None:
        self.assert_refused(self.run_check("--lang", "en", "--bogus", stdin="delve"))

    def test_missing_file_exits_2_even_after_a_file_with_a_finding(self) -> None:
        first = self.doc("first.md", "We delve into it.\n")
        self.assert_refused(self.run_check("--lang", "en", first, "absent.md"))

    def test_folder_instead_of_file_exits_2(self) -> None:
        (self.work / "folder").mkdir()
        self.assert_refused(self.run_check("--lang", "en", "folder"))

    def test_a_refused_call_writes_nothing(self) -> None:
        before = self.snapshot()
        self.run_check("--lang", "fr", "absent.md")
        self.run_check("--lang", "en", "--bogus")
        self.assertEqual(self.snapshot(), before)

    def test_script_imports_only_node_fs_path_url_and_process(self) -> None:
        source = SCRIPT.read_text(encoding="utf-8")
        imported = set(re.findall(r"""from\s+['"]([^'"]+)['"]""", source))
        imported |= set(re.findall(r"""import\(\s*['"]([^'"]+)['"]""", source))
        imported |= set(re.findall(r"""require\(\s*['"]([^'"]+)['"]""", source))
        self.assertTrue(imported, "the script imports nothing, so it reads nothing")
        self.assertLessEqual(imported, ALLOWED_IMPORTS)
        for word in ("fetch(", "writeFile", "appendFile", "createWriteStream", "mkdirSync", "unlinkSync"):
            self.assertNotIn(word, source)


class PatternsFileTest(ProseCase):
    """SPEC-20261214-writing-rules REQ-3: a malformed patterns file exits 2; a good one is accepted."""

    def assert_data_refused(self, data) -> None:
        self.use_patterns(data)
        self.assert_refused(self.run_check("--lang", "en", stdin="delve"))

    def test_malformed_files_exit_2(self) -> None:
        good = dict(EN_HARD)
        cases = {
            "bad regex": only_en({**good, "regex": "(unclosed"}),
            "unknown class": only_en({**good, "class": "soft"}),
            "threshold on a non-count pattern": only_en({**good, "threshold": 2}),
            "count without a threshold": only_en(pattern("en-c", "count", "x", "x")),
            "threshold of zero": only_en({**EN_COUNT, "threshold": 0}),
            "threshold not an integer": only_en({**EN_COUNT, "threshold": 1.5}),
            "threshold a string": only_en({**EN_COUNT, "threshold": "2"}),
            "missing id": only_en({k: v for k, v in good.items() if k != "id"}),
            "missing class": only_en({k: v for k, v in good.items() if k != "class"}),
            "missing regex": only_en({k: v for k, v in good.items() if k != "regex"}),
            "missing example": only_en({k: v for k, v in good.items() if k != "example"}),
            "example the regex does not match": only_en({**good, "example": "nothing here"}),
            "flags not a string": only_en({**good, "flags": 1}),
            "unknown flag letter": only_en({**good, "flags": "z"}),
            "duplicate id in one language": only_en(good, good),
            "duplicate id across languages": {**only_en(good), "ko": [{**good}]},
            "a language list missing": {"ko": [], "ja": []},
            "a language that is not a list": {"ko": [], "ja": [], "en": {}},
            "an unknown language key": {**only_en(good), "fr": []},
            "a pattern that is not an object": only_en("delve"),
            "top level not an object": [],
        }
        for name, data in cases.items():
            with self.subTest(name):
                self.assert_data_refused(data)

    def test_invalid_json_exits_2(self) -> None:
        self.use_raw("{not json")
        self.assert_refused(self.run_check("--lang", "en", stdin="delve"))

    def test_missing_patterns_file_exits_2(self) -> None:
        self.patterns_file.unlink()
        self.assert_refused(self.run_check("--lang", "en", stdin="delve"))

    def test_a_malformed_file_refuses_every_language(self) -> None:
        self.use_patterns({**SANDBOX, "ja": [{"id": "ja-x", "class": "hard"}]})
        for lang in ("ko", "ja", "en"):
            with self.subTest(lang):
                self.assert_refused(self.run_check("--lang", lang, stdin="delve"))

    def test_optional_flags_and_a_count_threshold_are_accepted(self) -> None:
        self.assertEqual(self.run_check("--lang", "en", stdin="plain text").returncode, 0)

    def test_real_patterns_file_is_accepted_for_every_language(self) -> None:
        self.assertEqual(set(json.loads(PATTERNS.read_text(encoding="utf-8"))), {"ko", "ja", "en"})
        for lang in ("ko", "ja", "en"):
            with self.subTest(lang):
                result = subprocess.run([NODE, str(SCRIPT), "--lang", lang], input="plain text", capture_output=True,
                                        text=True, encoding="utf-8", check=False)
                self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)


class MatchTest(ProseCase):
    """SPEC-20261214-writing-rules AC-2 (REQ-4): each match is reported and a hard match exits 1."""

    def test_hard_match_is_reported_as_path_line_id_class_text_and_exits_1(self) -> None:
        name = self.doc("doc.md", "A plain line.\nAnother plain line.\nWe delve into it.\n")
        result = self.run_check("--lang", "en", name)
        self.assertEqual((result.returncode, result.stdout), (1, "doc.md:3 en-delve hard delve\n"), result.stderr)

    def test_the_path_is_printed_as_given(self) -> None:
        self.doc("doc.md", "delve\n")
        absolute = str(self.work / "doc.md")
        self.assertEqual(self.run_check("--lang", "en", absolute).stdout, f"{absolute}:1 en-delve hard delve\n")
        self.assertEqual(self.run_check("--lang", "en", "./doc.md").stdout, "./doc.md:1 en-delve hard delve\n")

    def test_stdin_is_labelled_with_a_dash(self) -> None:
        result = self.run_check("--lang", "en", stdin="Delve in.\n")
        self.assertEqual((result.returncode, result.stdout), (1, "-:1 en-delve hard Delve\n"))

    def test_a_large_stdin_is_read_whole(self) -> None:
        """A text bigger than the pipe buffer (64 KB) is read to its end, not stopped by an EAGAIN crash.

        Exit 1 here must mean "found delve", and a crash also exits 1, so the finding itself is checked."""
        text = "Plain words about the cache and the queue.\n" * 20000 + "Then we delve.\n"
        self.assertGreater(len(text), 800000)
        result = self.run_check("--lang", "en", stdin=text)
        self.assertEqual((result.returncode, result.stdout.splitlines(), result.stderr),
                         (1, ["-:20001 en-delve hard delve"], ""))

    def test_a_dash_argument_reads_stdin(self) -> None:
        result = self.run_check("--lang", "en", "-", stdin="Delve in.\n")
        self.assertEqual((result.returncode, result.stdout), (1, "-:1 en-delve hard Delve\n"))

    def test_natural_text_exits_0_and_prints_nothing(self) -> None:
        name = self.doc("natural.md", "The build failed on the second test.\nI fixed the import and reran it.\n")
        result = self.run_check("--lang", "en", name)
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)

    def test_empty_input_exits_0(self) -> None:
        self.assertEqual(self.run_check("--lang", "en", stdin="").returncode, 0)

    def test_judgment_match_is_reported_but_exits_0(self) -> None:
        result = self.run_check("--lang", "en", stdin="So various things.\n")
        self.assertEqual((result.returncode, result.stdout), (0, "-:1 en-various judgment various\n"))

    def test_every_match_is_listed_in_reading_order(self) -> None:
        text = "Delve, various, delve.\nTapestry and various.\n"
        result = self.run_check("--lang", "en", stdin=text)
        self.assertEqual(result.stdout.splitlines(), [
            "-:1 en-delve hard Delve",
            "-:1 en-various judgment various",
            "-:1 en-delve hard delve",
            "-:2 en-exact hard Tapestry",
            "-:2 en-various judgment various",
        ])
        self.assertEqual(result.returncode, 1)

    def test_a_pattern_without_the_i_flag_is_case_sensitive(self) -> None:
        self.assertEqual(self.run_check("--lang", "en", stdin="a tapestry of tests\n").returncode, 0)
        self.assertEqual(self.run_check("--lang", "en", stdin="a Tapestry of tests\n").returncode, 1)

    def test_only_the_chosen_language_patterns_run(self) -> None:
        text = "그건 문제가 아니라는 점이 중요하다. delve. と言えるでしょう\n"
        self.assertEqual(self.run_check("--lang", "ko", stdin=text).stdout, "-:1 ko-hard hard 아니라는 점\n")
        self.assertEqual(self.run_check("--lang", "ja", stdin=text).stdout, "-:1 ja-hard hard と言えるでしょう\n")
        self.assertEqual(self.run_check("--lang", "en", stdin=text).stdout, "-:1 en-delve hard delve\n")

    def test_several_files_are_reported_in_argument_order_and_one_finding_fails_the_run(self) -> None:
        clean = self.doc("clean.md", "Nothing here.\n")
        dirty = self.doc("dirty.md", "ok\nTapestry\n")
        result = self.run_check("--lang", "en", clean, dirty, clean)
        self.assertEqual((result.returncode, result.stdout), (1, "dirty.md:2 en-exact hard Tapestry\n"))

    def test_the_regex_is_compiled_with_the_u_flag(self) -> None:
        self.use_patterns(only_en(pattern("en-prop", "hard", r"\p{Script=Hangul}{3}", "한국어")))
        result = self.run_check("--lang", "en", stdin="abc 한국어 abc\n")
        self.assertEqual((result.returncode, result.stdout), (1, "-:1 en-prop hard 한국어\n"))

    def test_a_regex_that_matches_nothing_in_the_text_is_not_reported(self) -> None:
        self.use_patterns(only_en(pattern("en-empty", "hard", "x*", "x")))
        self.assertEqual(self.run_check("--lang", "en", stdin="abc\n").returncode, 0)

    def test_a_successful_run_writes_nothing(self) -> None:
        name = self.doc("doc.md", "We delve into it.\n")
        before = self.snapshot()
        self.assertEqual(self.run_check("--lang", "en", name).returncode, 1)
        self.assertEqual(self.run_check("--lang", "en", "--json", name).returncode, 1)
        self.assertEqual(self.snapshot(), before)


class CountTest(ProseCase):
    """SPEC-20261214-writing-rules AC-2 (REQ-4): a count pattern fails a file only past its threshold (N+1)."""

    @staticmethod
    def however(n: int) -> str:
        return "".join(f"However, point {i}.\n" for i in range(n))

    def test_threshold_matches_pass_and_one_more_fails(self) -> None:
        threshold = EN_COUNT["threshold"]
        for n, code in ((0, 0), (1, 0), (threshold, 0), (threshold + 1, 1), (threshold + 3, 1)):
            with self.subTest(matches=n):
                self.assertEqual(self.run_check("--lang", "en", stdin=self.however(n)).returncode, code)

    def test_matches_under_the_threshold_are_still_reported_with_class_count(self) -> None:
        result = self.run_check("--lang", "en", stdin=self.however(2))
        self.assertEqual((result.returncode, result.stdout.splitlines()),
                         (0, ["-:1 en-however count However", "-:2 en-however count However"]))

    def test_every_match_is_reported_once_the_threshold_is_passed(self) -> None:
        result = self.run_check("--lang", "en", stdin=self.however(3))
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (1, 3))

    def test_a_threshold_of_one(self) -> None:
        self.use_patterns(only_en({**EN_COUNT, "threshold": 1}))
        self.assertEqual(self.run_check("--lang", "en", stdin=self.however(1)).returncode, 0)
        self.assertEqual(self.run_check("--lang", "en", stdin=self.however(2)).returncode, 1)

    def test_the_count_is_per_file_not_per_run(self) -> None:
        one = self.doc("one.md", self.however(2))
        two = self.doc("two.md", self.however(2))
        result = self.run_check("--lang", "en", one, two)
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (0, 4))

    def test_one_file_past_the_threshold_fails_the_run(self) -> None:
        small = self.doc("small.md", self.however(1))
        big = self.doc("big.md", self.however(3))
        self.assertEqual(self.run_check("--lang", "en", small, big).returncode, 1)
        self.assertEqual(self.run_check("--lang", "en", big, small).returncode, 1)

    def test_the_count_is_per_pattern(self) -> None:
        other = pattern("en-moreover", "count", r"\bmoreover\b", "moreover", threshold=2)
        self.use_patterns(only_en(EN_COUNT, other))
        self.assertEqual(self.run_check("--lang", "en", stdin="However. moreover. However. moreover.\n").returncode, 0)

    def test_count_and_hard_patterns_in_one_file(self) -> None:
        under = self.run_check("--lang", "en", stdin=self.however(2) + "delve\n")
        self.assertEqual(under.returncode, 1)
        self.assertEqual(len(under.stdout.splitlines()), 3)

    def test_korean_count_pattern(self) -> None:
        self.assertEqual(self.run_check("--lang", "ko", stdin="이를 통해 보고, 그를 통해 한다.\n").returncode, 0)
        three = "이를 통해 보고, 그를 통해 하고, 저를 통해 한다.\n"
        self.assertEqual(self.run_check("--lang", "ko", stdin=three).returncode, 1)


class JsonTest(ProseCase):
    """SPEC-20261214-writing-rules REQ-4: --json prints one object and keeps the exit code."""

    def run_json(self, *args: str, stdin: str = "") -> tuple[int, dict]:
        result = self.run_check("--lang", "en", "--json", *args, stdin=stdin)
        return result.returncode, json.loads(result.stdout)

    def test_findings_carry_path_line_id_class_and_text(self) -> None:
        name = self.doc("doc.md", "fine\nWe delve in, and various.\n")
        code, data = self.run_json(name)
        self.assertEqual(code, 1)
        self.assertEqual(data, {
            "lang": "en",
            "findings": [
                {"path": "doc.md", "line": 2, "id": "en-delve", "class": "hard", "text": "delve"},
                {"path": "doc.md", "line": 2, "id": "en-various", "class": "judgment", "text": "various"},
            ],
            "failed": True,
        })

    def test_clean_text_gives_no_findings_and_failed_false(self) -> None:
        code, data = self.run_json(stdin="Nothing to see.\n")
        self.assertEqual((code, data), (0, {"lang": "en", "findings": [], "failed": False}))

    def test_judgment_only_is_not_failed(self) -> None:
        code, data = self.run_json(stdin="so various\n")
        self.assertEqual((code, data["failed"], [f["class"] for f in data["findings"]]), (0, False, ["judgment"]))

    def test_count_findings_follow_the_threshold(self) -> None:
        under = "However.\nHowever.\n"
        code, data = self.run_json(stdin=under)
        self.assertEqual((code, data["failed"], len(data["findings"])), (0, False, 2))
        code, data = self.run_json(stdin=under + "However.\n")
        self.assertEqual((code, data["failed"], len(data["findings"])), (1, True, 3))

    def test_stdin_is_labelled_with_a_dash_and_the_lang_is_echoed(self) -> None:
        self.use_patterns({**SANDBOX, "ko": [pattern("ko-hard", "hard", "아니라는 점", "아니라는 점")]})
        result = self.run_check("--json", "--lang", "ko", stdin="그건 아니라는 점이다.\n")
        data = json.loads(result.stdout)
        self.assertEqual((result.returncode, data["lang"], data["findings"][0]["path"]), (1, "ko", "-"))

    def test_several_files_share_one_object(self) -> None:
        first = self.doc("a.md", "Tapestry\n")
        second = self.doc("b.md", "ok\nTapestry\n")
        code, data = self.run_json(first, second)
        self.assertEqual(code, 1)
        self.assertEqual([(f["path"], f["line"]) for f in data["findings"]], [("a.md", 1), ("b.md", 2)])

    def test_line_is_an_integer_and_failed_a_boolean(self) -> None:
        _, data = self.run_json(stdin="delve\n")
        self.assertIs(type(data["findings"][0]["line"]), int)
        self.assertIs(type(data["failed"]), bool)

    def test_output_is_only_the_json_object(self) -> None:
        result = self.run_check("--lang", "en", "--json", stdin="delve\n")
        self.assertTrue(result.stdout.endswith("}\n"), result.stdout)
        self.assertIsInstance(json.loads(result.stdout), dict)
        self.assertEqual(result.stderr, "")

    def test_a_bad_call_still_exits_2_with_nothing_on_stdout(self) -> None:
        self.assert_refused(self.run_check("--lang", "fr", "--json", stdin="delve"))
        self.assert_refused(self.run_check("--lang", "en", "--json", "absent.md"))

    def test_json_and_text_modes_exit_alike(self) -> None:
        cases = ("delve\n", "plain\n", "so various\n", "However.\nHowever.\nHowever.\n")
        for text in cases:
            with self.subTest(text=text):
                plain = self.run_check("--lang", "en", stdin=text).returncode
                self.assertEqual(self.run_check("--lang", "en", "--json", stdin=text).returncode, plain)


class SkipTest(ProseCase):
    """SPEC-20261214-writing-rules AC-3 (REQ-5): code, URLs, paths and quotations are not checked."""

    def assert_skipped(self, text: str) -> None:
        result = self.run_check("--lang", "en", stdin=text)
        self.assertEqual((result.returncode, result.stdout), (0, ""), f"{text!r}: {result.stderr}")

    def assert_found(self, text: str, line: int = 1) -> None:
        result = self.run_check("--lang", "en", stdin=text)
        self.assertEqual((result.returncode, result.stdout.splitlines()), (1, [f"-:{line} en-delve hard delve"]),
                         f"{text!r}: {result.stderr}")

    def test_the_bare_word_is_found(self) -> None:
        self.assert_found("We delve in.\n")

    def test_fenced_code_blocks(self) -> None:
        for fence in ("```", "~~~", "````", "```js", "  ```", "~~~~ text",
                      "    ```", "\t```", "        ~~~", " \t ```js"):
            with self.subTest(fence=fence):
                closing = re.match(r"\s*([`~]+)", fence).group(1)
                self.assert_skipped(f"before\n{fence}\nwe delve here\n{closing}\nafter\n")

    def test_a_fence_inside_a_list_item_is_skipped_at_any_indent(self) -> None:
        """Review 1 N4: a fence indented by any whitespace (as in a list item) still opens a code block."""
        self.assert_skipped("- step one:\n\n      ```\n      we delve here\n      ```\n\n- step two\n")
        self.assert_skipped("1. run:\n   ```sh\n   delve\n   ```\n")
        self.assert_skipped("- a\n\t```\n\tdelve\n\t```\n")

    def test_text_after_an_indented_fence_is_checked_on_the_right_line(self) -> None:
        self.assert_found("- a\n    ```\n    delve\n    ```\n- then we delve\n", line=5)

    def test_text_after_a_closed_fence_is_checked_on_the_right_line(self) -> None:
        self.assert_found("one\n```\ndelve\ndelve\n```\nthen we delve\n", line=6)

    def test_a_shorter_fence_inside_a_longer_one_does_not_close_it(self) -> None:
        self.assert_skipped("````\n```\ndelve\n```\n````\n")

    def test_a_different_fence_character_does_not_close_it(self) -> None:
        self.assert_skipped("```\n~~~\ndelve\n~~~\n```\n")

    def test_an_unclosed_fence_hides_the_rest(self) -> None:
        self.assert_skipped("```\ndelve\nmore delve\n")

    def test_inline_code(self) -> None:
        self.assert_skipped("the word `delve` in backticks\n")
        self.assert_skipped("the word ``delve`` in double backticks\n")
        self.assert_skipped("a `tick` and `delve` on one line\n")

    def test_text_beside_inline_code_is_checked(self) -> None:
        self.assert_found("use `code` and then delve\n")

    def test_urls(self) -> None:
        self.assert_skipped("see https://example.com/delve/page?q=delve for it\n")
        self.assert_skipped("see http://example.com/delve and more\n")
        self.assert_skipped("(https://example.com/delve)\n")

    def test_text_after_a_url_is_checked(self) -> None:
        self.assert_found("see https://example.com/a. We delve.\n")

    def test_file_paths(self) -> None:
        for path in ("docs/delve/notes.md", "delve.md", "./delve", "../delve/x", "~/delve/x", "/usr/delve/x",
                     "src/delve.mjs", "delve/"):
            with self.subTest(path=path):
                self.assert_skipped(f"open {path} now\n")

    def test_a_bare_word_next_to_a_path_is_checked(self) -> None:
        self.assert_found("open docs/a.md and delve\n")

    def test_a_sentence_ending_in_the_word_is_checked(self) -> None:
        self.assert_found("Then we delve.\nNext line.\n")

    def test_quotation_marks(self) -> None:
        for quoted in ('"delve"', "\u201cdelve\u201d", "\u2018delve\u2019", "\u300cdelve\u300d", "\u300edelve\u300f"):
            with self.subTest(quoted=quoted):
                self.assert_skipped(f"the {quoted} word\n")

    def test_an_ascii_single_quote_does_not_skip_in_english(self) -> None:
        """English keeps ASCII single quotes checked, because of apostrophes (don't, the team's)."""
        self.assert_found("the 'delve' word\n")
        self.assert_found("the team's notes say we delve and don't stop\n")

    def test_an_ascii_single_quoted_span_is_skipped_in_korean_and_japanese(self) -> None:
        """Review 1 N4: ko and ja write quotations with '...' too, and have no apostrophe problem."""
        for lang, text in (("ko", "그 문장은 '아니라는 점'이라고 적혀 있다.\n"),
                           ("ja", "この文は 'と言えるでしょう' と書いてあります。\n")):
            with self.subTest(lang=lang):
                result = self.run_check("--lang", lang, stdin=text)
                self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)
        bare = self.run_check("--lang", "ko", stdin="그 문장은 아니라는 점이라고 적혀 있다.\n")
        self.assertEqual(bare.returncode, 1)
        self.assertEqual(self.run_check("--lang", "ja", stdin="これと言えるでしょう。\n").returncode, 1)

    def test_an_ascii_single_quote_that_never_closes_hides_nothing_in_korean(self) -> None:
        result = self.run_check("--lang", "ko", stdin="길이가 ' 아니라는 점이 중요하다.\n그리고 아니라는 점도 있다.\n")
        self.assertEqual(result.stdout.splitlines()[0].split()[:3], ["-:1", "ko-hard", "hard"])
        self.assertEqual(len(result.stdout.splitlines()), 2)

    def test_a_sentence_that_quotes_a_pattern(self) -> None:
        self.assert_skipped('The phrase "we delve into it" is a pattern.\n')

    def test_a_quotation_does_not_cross_a_line_end(self) -> None:
        """Review 1 N4: a quoted span is one line, so a stray mark cannot hide the rest of a paragraph."""
        result = self.run_check("--lang", "en", stdin='He said "we\ndelve into\nit" and left.\nThen delve.\n')
        self.assertEqual((result.returncode, result.stdout.splitlines()),
                         (1, ["-:2 en-delve hard delve", "-:4 en-delve hard delve"]))

    def test_a_stray_quote_does_not_hide_the_next_lines(self) -> None:
        self.assert_found('An unmatched " mark.\nThen we delve here.\nMore text.\n', line=2)
        self.assert_found('An unmatched " mark.\n\nThen we delve here.\n', line=3)
        for quote in ("\u201c", "\u2018", "\u300c", "\u300e"):
            with self.subTest(quote=quote):
                self.assert_found(f"An unmatched {quote} mark.\nThen we delve here.\n", line=2)

    def test_a_quote_on_one_line_still_hides_its_content_with_a_later_stray_mark(self) -> None:
        self.assert_found('He said "no delve" and then "yes.\nThen we delve.\n', line=2)

    # A preload for the next test: it counts the characters every String.prototype.indexOf call passes over and
    # prints the total on stderr when the script exits, so the test counts work, not seconds.
    SCAN_COUNTER = (
        "const indexOf = String.prototype.indexOf;\n"
        "let work = 0;\n"
        "String.prototype.indexOf = function (search, from = 0) {\n"
        "  const found = indexOf.call(this, search, from);\n"
        "  work += (found === -1 ? this.length : found) - Math.min(Math.max(from, 0), this.length);\n"
        "  return found;\n"
        "};\n"
        "process.on('exit', () => process.stderr.write(`SCAN-WORK ${work}\\n`));\n"
    )

    def scan_work(self, text: str) -> int:
        """Characters the script's indexOf calls pass over while it checks `text`."""
        counter = self.root / "scan-counter.cjs"
        counter.write_text(self.SCAN_COUNTER, encoding="utf-8")
        result = subprocess.run(
            [NODE, "-r", str(counter), str(self.script), "--lang", "en"], input=text, capture_output=True,
            text=True, encoding="utf-8", cwd=self.work, check=False, timeout=120,  # the timeout only stops a hang
        )
        self.assertEqual(result.stdout.splitlines()[-1].split()[1:3], ["en-delve", "hard"], result.stderr)
        report = [line for line in result.stderr.splitlines() if line.startswith("SCAN-WORK ")]
        self.assertEqual(len(report), 1, result.stderr)
        return int(report[0].split()[1])

    def test_a_long_run_of_unclosed_quotes_is_scanned_in_linear_time(self) -> None:
        """Review 1 N4: tens of thousands of unclosed marks in one paragraph. A scan that looks for a closing
        mark from every opening mark passes over about n^2 / 2 characters (75 million for 30 KB, four times that
        for 60 KB); a linear one passes over a few times the text, in proportion to its length. The test counts
        the characters passed over, so it does not depend on how fast the machine is."""
        shapes = {
            "one line": lambda n: "\u2018abcd " * n,
            "wrapped": lambda n: ("\u2018abcd " * 12 + "\n") * (n // 12),
            "ascii": lambda n: '"abcd ' * n,
        }
        marks = 25000
        for name, make in shapes.items():
            with self.subTest(shape=name):
                small, large = make(marks) + "\nThen we delve.\n", make(2 * marks) + "\nThen we delve.\n"
                work_small, work_large = self.scan_work(small), self.scan_work(large)
                self.assertGreater(len(large.encode("utf-8")), 150000)
                self.assertLessEqual(work_large, 20 * len(large), f"{name}: {work_large} for {len(large)} chars")
                self.assertLess(work_large, 2.5 * work_small, f"{name}: doubling took {work_small} -> {work_large}")

    def test_text_beside_a_quotation_is_checked(self) -> None:
        self.assert_found('He said "no" and we delve.\n')

    def test_lines_stay_right_after_every_kind_of_skip(self) -> None:
        text = "```\ncode\n```\n`x`\nhttps://a.b/c\n\u300ca\nb\u300d\nfile/a.md\ndelve\n"
        self.assert_found(text, line=9)

    def test_skipped_text_does_not_count_toward_a_threshold(self) -> None:
        text = "However one. `however` \"however\" however two.\n```\nhowever\n```\nhowever three.\n"
        result = self.run_check("--lang", "en", stdin=text)
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (1, 3))
        text = "However one. `however` \"however\" however two.\n```\nhowever\n```\n"
        result = self.run_check("--lang", "en", stdin=text)
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (0, 2))

    def test_a_match_cannot_span_a_skipped_part(self) -> None:
        self.use_patterns(only_en(pattern("en-phrase", "hard", "delve into", "delve into")))
        self.assertEqual(self.run_check("--lang", "en", stdin="delve `into`\n").returncode, 0)
        self.assertEqual(self.run_check("--lang", "en", stdin="delve into\n").returncode, 1)

    def test_korean_known_false_positives_exit_0(self) -> None:
        """SPEC-20261214-writing-rules AC-3: a quoted sentence, one or two `~를 통해`, a plain `~것이다`."""
        self.assertEqual(self.run_check("--lang", "ko", stdin="「그건 문제가 아니라는 점이 중요하다」\n").returncode, 0)
        plain = "이를 통해 알았고 그를 통해 풀었다. 그럴 것이다.\n"
        self.assertEqual(self.run_check("--lang", "ko", stdin=plain).returncode, 0)
        self.assertEqual(self.run_check("--lang", "ko", stdin="그건 문제가 아니라는 점이 중요하다\n").returncode, 1)


RULES_DIR = REPO / "skills" / "nexus" / "references" / "writing"
FIXTURES = REPO / "tests" / "fixtures" / "prose"
SPEC = REPO / "docs" / "specs" / "SPEC-20261214-writing-rules.md"
KO_NOTICES = ("<!-- Modified from MoAI-Cowork (Apache-2.0); see THIRD_PARTY_NOTICES. -->",
              "<!-- Modified from im-not-ai (MIT); see THIRD_PARTY_NOTICES. -->")
EN_NOTICES = ("<!-- Modified from humanizer (MIT); see THIRD_PARTY_NOTICES. -->",)
CLASSES = ("hard", "count", "judgment")


def lang_patterns(lang: str) -> list[dict]:
    return json.loads(PATTERNS.read_text(encoding="utf-8"))[lang]


def rule_sections(path: Path) -> dict[str, str]:
    """The text under each `## <name>` heading of a rules file."""
    found: dict[str, list[str]] = {}
    name = None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            name = line[3:].strip()
            found[name] = []
        elif name is not None:
            found[name].append(line)
    return {key: "\n".join(lines) for key, lines in found.items()}


class LanguageRules:
    """Tests every language's real rules, data and fixtures share (SPEC-20261214-writing-rules AC-1, AC-2).

    A subclass sets LANG, EMOJI_LINE and, for the credit lines, calls assert_credited. It is a plain mixin so
    that unittest collects only the subclasses, each of which also derives from unittest.TestCase.
    """

    LANG = ""
    EMOJI_LINE = ""

    @property
    def rules(self) -> Path:
        return RULES_DIR / f"{self.LANG}.md"

    def patterns(self) -> list[dict]:
        return lang_patterns(self.LANG)

    def check(self, *args: str, stdin: str = "") -> subprocess.CompletedProcess:
        return subprocess.run(
            [NODE, str(SCRIPT), "--lang", self.LANG, *args], input=stdin, capture_output=True, text=True,
            encoding="utf-8", cwd=REPO, check=False,
        )

    @staticmethod
    def ids_in(result: subprocess.CompletedProcess) -> list[str]:
        return [line.split()[1] for line in result.stdout.splitlines()]

    @staticmethod
    def hard_ids(result: subprocess.CompletedProcess) -> list[str]:
        return [line.split()[1] for line in result.stdout.splitlines() if line.split()[2] == "hard"]

    def assert_credited(self, notices: tuple[str, ...]) -> None:
        """REQ-2: each Modified-from line is in the first 20 lines of the rules file."""
        head = self.rules.read_text(encoding="utf-8").splitlines()[:20]
        for notice in notices:
            with self.subTest(notice=notice):
                self.assertIn(notice, head)

    def test_every_pattern_id_is_in_the_rules_file_under_its_class(self) -> None:
        """AC-1 (REQ-1, REQ-3)."""
        patterns = self.patterns()
        self.assertTrue(patterns, f"patterns.json has no {self.LANG} pattern")
        sections = rule_sections(self.rules)
        for entry in patterns:
            with self.subTest(id=entry["id"]):
                self.assertIn(f"`{entry['id']}`", sections[entry["class"]])

    def test_every_class_has_a_pattern_and_a_section_and_there_is_an_exceptions_section(self) -> None:
        """AC-1 (REQ-1)."""
        sections = rule_sections(self.rules)
        for cls in CLASSES:
            with self.subTest(cls=cls):
                self.assertIn(cls, sections)
                self.assertIn(cls, {entry["class"] for entry in self.patterns()})
        self.assertIn("Exceptions", sections)
        self.assertNotEqual(sections["Exceptions"].strip(), "")

    def test_ai_fixture_exits_1_and_lists_every_hard_and_every_exceeded_count_id(self) -> None:
        """AC-2: the expected ids come from patterns.json, so a new pattern needs a line in the fixture."""
        result = self.check(str(FIXTURES / f"{self.LANG}-ai.md"))
        self.assertEqual(result.returncode, 1, result.stderr)
        found = self.ids_in(result)
        for entry in self.patterns():
            if entry["class"] == "hard":
                with self.subTest(id=entry["id"]):
                    self.assertIn(entry["id"], found)
            elif entry["class"] == "count":
                with self.subTest(id=entry["id"]):
                    self.assertGreater(found.count(entry["id"]), entry["threshold"])

    def test_natural_fixture_exits_0(self) -> None:
        """AC-2: natural technical text, written by the author, is not failed."""
        result = self.check(str(FIXTURES / f"{self.LANG}-natural.md"))
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_each_hard_example_exits_1_with_its_id(self) -> None:
        for entry in self.patterns():
            if entry["class"] != "hard":
                continue
            with self.subTest(id=entry["id"]):
                result = self.check(stdin=entry["example"] + "\n")
                self.assertEqual(result.returncode, 1, result.stdout)
                self.assertIn(entry["id"], self.ids_in(result))

    def test_each_count_pattern_passes_at_its_threshold_and_fails_one_past_it(self) -> None:
        """Test-design item 2: N passes, N+1 fails, one example per line."""
        for entry in self.patterns():
            if entry["class"] != "count":
                continue
            with self.subTest(id=entry["id"]):
                at = self.check(stdin=(entry["example"] + "\n") * entry["threshold"])
                self.assertEqual(at.returncode, 0, at.stdout)
                past = self.check(stdin=(entry["example"] + "\n") * (entry["threshold"] + 1))
                self.assertEqual(past.returncode, 1, past.stdout)
                self.assertIn(entry["id"], self.ids_in(past))

    def test_judgment_patterns_never_change_the_exit_code(self) -> None:
        for entry in self.patterns():
            if entry["class"] != "judgment":
                continue
            with self.subTest(id=entry["id"]):
                result = self.check(stdin=(entry["example"] + "\n") * 12)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertIn(entry["id"], self.ids_in(result))

    def test_emoji_are_not_flagged(self) -> None:
        """Nexus uses icons on purpose, so no pattern may match an emoji."""
        result = self.check(stdin=self.EMOJI_LINE)
        self.assertEqual((result.returncode, result.stdout), (0, ""))


@unittest.skipIf(NODE is None, "node is not installed")
class KoreanTest(LanguageRules, unittest.TestCase):
    """SPEC-20261214-writing-rules AC-1 to AC-3 and AC-7 for Korean: the real rules, data and fixtures."""

    LANG = "ko"
    EMOJI_LINE = "✅ 테스트가 통과했다. 🚀 배포를 마쳤다. ⚠️ 경고가 하나 남았다.\n"

    def test_rules_file_credits_both_sources_near_the_top(self) -> None:
        self.assert_credited(KO_NOTICES)

    def test_rules_file_names_the_polite_register(self) -> None:
        self.assertIn("해요체", self.rules.read_text(encoding="utf-8"))

    def test_spec_passes(self) -> None:
        """AC-7 (REQ-9): the approved SPEC passes the Korean check."""
        result = self.check(str(SPEC))
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_known_false_positives_exit_0(self) -> None:
        """AC-3: the bare contrast sentence, one or two `~를 통해`, a plain `~것이다`."""
        cases = {
            "contrast": "그건 문제가 아니라는 점이 중요하다.\n",
            "two through": "이를 통해 원인을 찾았고, 로그를 통해 범위를 좁혔다.\n",
            "plain geosida": "내일이면 배포가 끝날 것이다.\n",
            "pronoun": "그는 어제 리뷰를 남겼고 그녀는 오늘 승인했다.\n",
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 0, result.stdout)

    def test_normal_korean_beside_each_hard_pattern_exits_0(self) -> None:
        """Both directions: plain passives, plain questions and a locative `있어서` are not hard findings."""
        cases = {
            "plain passive": ("값이 승인된다. 파일이 만들어진다. 문이 열린다.\n"
                              "결과가 보인다. 책이 쓰인다. 기록이 잊힌다.\n"),
            "chat words in normal use": ("좋은 질문을 모아 두었다.\n"
                                         "궁금한 점이 있으면 이슈로 남겨 주세요. 이 설정이 도움이 되었다.\n"),
            "locative": "파일이 서버에 있어서 지우지 못했다. 집에 있어서는 안 된다고 했다.\n",
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 0, result.stdout)

    def test_review_1_hard_false_positives_exit_0(self) -> None:
        """Review 1 N1: ordinary sentences that the first hard patterns flagged."""
        cases = {
            "isseo after a process noun": "리뷰 과정에 있어서 아직 병합하지 않았다.\n",
            "isseo-neun an": "두 값이 같은 경우에 있어서는 안 된다.\n",
            "isseo because of a place": "서버가 장애 지점에 있어서 재시작했다.\n",
            "isseo after a point-like noun": "표시한 지점에 있어서 값이 같다고 보았다.\n",
            "isseo-do mot": "이 문서가 폴더에 있어서도 못 찾는다.\n",
            "isseo after a side noun": "차량 측면에 있어서 문이 열리지 않았다.\n",
            "closing in the middle of a sentence": "캐시가 도움이 되었으면 지연이 줄었어야 한다.\n",
            "closing hope with more": "이 설정이 도움이 되었으면 좋겠지만 아직 모른다.\n",
            "closing hope as a reason": "문서가 도움이 되었기를 바라는 마음으로 예시를 늘렸다.\n",
            "passive with a space": "작업이 완료되어 진행 상황을 공유했다. 이미지를 보여 주지 않았다.\n",
            "an ordinary use of 되어 and 보여": ("서버가 재시작되어 지금은 정상이다. "
                                             "그래프가 점점 올라가는 것으로 보여 걱정했다.\n"),
            "single-quoted pattern": "표현 '이 점에 있어서'는 번역투다.\n",
            "praise words as a clause": "질문이 좋은 질문입니다만 범위를 벗어난다.\n",
            "isseo after each point of a graph": "각 점에 있어서 값을 기록했다. 저 점에 있어서 선이 꺾인다.\n",
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                result = self.check(stdin=text)
                self.assertEqual((result.returncode, self.hard_ids(result)), (0, []), result.stdout)

    def test_the_abstract_calque_and_the_closing_are_still_found(self) -> None:
        """Both directions for the narrowed patterns: the calque after a determiner, the closing at a sentence end."""
        cases = {
            "ko-eseo-isseo-abstract": ["이 점에 있어서 차이가 크다.\n", "그 분야에 있어서 우리는 뒤처져 있다.\n",
                                       "이 측면에 있어서 두 방식은 같다.\n", "다른 관점에 있어서 결과가 다르다.\n"],
            "ko-chatbot-closing": ["이 답변이 도움이 되셨길 바랍니다.\n", "이 글이 도움이 되었기를 바랍니다.\n",
                                   "도움이 되었으면 좋겠습니다.\n", "이 설명이 도움이 되셨으면 합니다!\n"],
        }
        for id_, texts in cases.items():
            for text in texts:
                with self.subTest(id=id_, text=text):
                    result = self.check(stdin=text)
                    self.assertEqual(result.returncode, 1, result.stdout)
                    self.assertIn(id_, self.ids_in(result))

    def test_the_judgment_hint_still_reports_every_isseo(self) -> None:
        result = self.check(stdin="리뷰 과정에 있어서 아직 병합하지 않았다. 이 점에 있어서 차이가 크다.\n")
        self.assertEqual(self.ids_in(result).count("ko-eseo-isseo"), 2)


@unittest.skipIf(NODE is None, "node is not installed")
class EnglishTest(LanguageRules, unittest.TestCase):
    """SPEC-20261214-writing-rules AC-1 to AC-3 for English: the real rules, data and fixtures."""

    LANG = "en"
    EMOJI_LINE = "✅ The tests passed. 🚀 The release is out. ⚠️ One warning is left.\n"

    def test_rules_file_credits_humanizer_near_the_top(self) -> None:
        self.assert_credited(EN_NOTICES)

    def test_known_false_positives_exit_0(self) -> None:
        """AC-3: `delve` in backticks, a code block, a sentence that quotes a pattern, plain `let me know`."""
        cases = {
            "backticks": "Run `delve` to attach the debugger to the process.\n",
            "code block": "Use this call:\n\n```\ndelve into the data; I hope this helps\n```\n",
            "quoted pattern": 'The phrase "delve into" is overused, and "Great question!" is chat residue.\n',
            "let me know": "Let me know if the build fails on your machine.\n",
            "path and url": "See docs/delve/pivotal.md and https://example.com/tapestry for the notes.\n",
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 0, result.stdout)

    def test_normal_english_beside_each_hard_pattern_exits_0(self) -> None:
        """Both directions: ordinary uses of the words the hard patterns are built on are not findings."""
        cases = {
            "question and praise": "That is a great question for the design review. Good question, thanks.\n",
            "hope": "I hope to ship this on Friday. We hope the new cache helps with latency.\n",
            "certainly": "The cache will certainly grow. Certainly, the lock is held.\n",
            "ai and cutoff": "As an AI researcher I read the paper. The cutoff for the freeze is Monday.\n",
            "underscore as a character": "Replace the underscores with dashes and keep one underscore as a prefix.\n",
            "hope inside a sentence": "We hope this helps the cache warm up faster.\n",
            "hope that clause": "I hope that helps us ship on Friday, but the load test decides.\n",
            "my last training session": "As of my last training session, the team had no on-call rota.\n",
            "knowledge cutoff of a person": "He said his knowledge was fine and the training was short.\n",
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 0, result.stdout)

    def test_the_hard_chat_residue_is_found_at_a_sentence_start(self) -> None:
        for text in ("Great question! The cache survives a restart.\n",
                     "The cache survives a restart. Certainly! It is on disk.\n",
                     "As of my last training update, the API was stable.\n",
                     "As of my last training, the API was stable.\n",
                     "I hope this helps.\n", "Hope that helps!\n", "I hope this helps you.\n",
                     "The cache survives a restart. I hope this helps. Bye.\n",
                     "I hope this helps\nand more text.\n"):
            with self.subTest(text=text):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 1, result.stdout)

    def test_a_contrast_that_is_not_empty_is_still_counted_only_past_the_threshold(self) -> None:
        """`not only X but also Y` is ordinary English and is not matched; the staged `not just X, but Y` is."""
        plain = "The queue is not only faster but also simpler. It is not only safe but cheap.\n"
        self.assertEqual(self.check(stdin=plain).returncode, 0)
        staged = "It is not just a cache, but a contract.\nIt is not merely a fix, it is a rewrite.\n"
        result = self.check(stdin=staged)
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertEqual(self.ids_in(result), ["en-not-just", "en-not-just"])


@unittest.skipIf(NODE is None, "node is not installed")
class JapaneseTest(LanguageRules, unittest.TestCase):
    """SPEC-20261214-writing-rules AC-1 to AC-3 and AC-6 (REQ-11) for Japanese: the real rules, data and fixtures."""

    LANG = "ja"
    EMOJI_LINE = "✅ テストが通りました。🚀 リリースしました。⚠️ 警告が1件残っています。\n"
    PRESETS = ("@textlint-ja/textlint-rule-preset-ai-writing", "textlint-rule-preset-ja-technical-writing",
               "textlint-rule-preset-ja-spacing")

    def test_rules_file_names_the_three_textlint_presets_and_says_nexus_does_not_install_them(self) -> None:
        """AC-6 (REQ-11)."""
        text = self.rules.read_text(encoding="utf-8")
        for name in self.PRESETS:
            with self.subTest(name=name):
                self.assertIn(f"`{name}`", text)
        self.assertIn("MIT", text)
        self.assertIn("npx textlint", text)
        self.assertIn("Nexus does not install them", text)

    def test_rules_file_gives_the_register_and_spacing_defaults(self) -> None:
        text = self.rules.read_text(encoding="utf-8")
        for phrase in ("です・ます", "JTF", "full-width"):
            with self.subTest(phrase=phrase):
                self.assertIn(phrase, text)

    def test_known_false_positives_exit_0(self) -> None:
        """AC-3: a quoted pattern, a pattern in backticks, one use of a count word, the plain business closing."""
        cases = {
            "quoted pattern": "「この回答がお役に立てれば」や「パラダイムシフト」という言い回しは避けます。\n",
            "backticks": "`この回答がお役に立てれば` という文字列をテストに使います。\n",
            "code block": "例です。\n\n```\nこの回答がお役に立てれば幸いです。\n```\n",
            "one hype word": "この変更はパラダイムシフトを起こしません。\n",
            "two koto-ga-dekiru": "値を変更することができます。履歴を確認することができます。\n",
            "plain business closing": "ご確認のほど、よろしくお願いします。お役に立てれば幸いです。\n",
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 0, result.stdout)

    def test_normal_japanese_beside_the_hard_pattern_exits_0(self) -> None:
        """Both directions: `この回答` alone, and a closing without it, are not a hard finding."""
        cases = {
            "answer word": "この回答は正しいです。この返信にある手順で直ります。\n",
            "closing without the answer": "少しでもお役に立てれば幸いです。参考になれば嬉しいです。\n",
            "answer word with a reason": "この回答が参考になればと思い、手順を追記しました。\n",
            "answer word and a wish for the reply": "この返信がお役に立てればと考えて、ログを添付します。\n",
            "answer word with a condition": "この回答が参考になれば、次のレビューで同じ質問は減ります。\n",
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 0, result.stdout)

    def test_the_chat_closing_is_found_and_fails(self) -> None:
        for text in ("この回答がお役に立てれば幸いです。\n", "この回答が少しでも参考になれば幸いです。\n",
                     "この返信が参考になれば嬉しいです。\n", "この回答がお役に立てましたら幸いでございます。\n"):
            with self.subTest(text=text):
                result = self.check(stdin=text)
                self.assertEqual(result.returncode, 1, result.stdout)
                # The same words can also match the judgment `ja-closing-plain`; only the hard id decides.
                self.assertIn("ja-chatbot-closing", self.ids_in(result))

    def test_phrases_without_a_source_are_never_flagged(self) -> None:
        """The task keeps 「いかがでしたか」, 「することが重要です」 and an overuse of 「において」 out of the list."""
        phrases = ("いかがでしたか。", "設定を確認することが重要です。",
                   "本番環境においては、ログにおいて確認します。")
        for phrase in phrases:
            with self.subTest(phrase=phrase):
                result = self.check(stdin=phrase * 12 + "\n")
                self.assertEqual((result.returncode, result.stdout), (0, ""))


STYLE = REPO / "skills" / "nexus" / "references" / "output-style.md"
CORE_SKILL = REPO / "skills" / "nexus" / "SKILL.md"
DEV = REPO / "skills" / "nexus-dev"
AGENT_SOURCES = DEV / "references" / "agents"
WORKFLOWS = DEV / "workflows"
AISLOP_ENV = "AISLOP_NO_TELEMETRY=1 AISLOP_NO_HISTORY=1 DO_NOT_TRACK=1"
AISLOP_COMMAND = f"{AISLOP_ENV} aislop scan --changes --json"
AISLOP_NPX_COMMAND = f"{AISLOP_ENV} npx --no-install aislop scan --changes --json"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def section(text: str, heading: str) -> str:
    """The text under a `## <heading>` line, up to the next `## ` line."""
    lines = text.splitlines()
    start = lines.index(f"## {heading}") + 1
    end = next((i for i in range(start, len(lines)) if lines[i].startswith("## ")), len(lines))
    return "\n".join(lines[start:end])


class WiringTest(unittest.TestCase):
    """SPEC-20261214-writing-rules AC-6 (REQ-8 to REQ-10): the wording that wires the rules into the product.

    Plain text checks. The generated agent files are kept current by `scripts/render-agents --check`.
    """

    def assert_all_in(self, text: str, *needles: str) -> None:
        for needle in needles:
            with self.subTest(needle=needle):
                self.assertIn(needle, text)

    # S9 (REQ-8): the output style and the core skill's pointers.

    def test_s9_voice_follows_the_writing_file_of_the_conversation_language(self) -> None:
        voice = section(read(STYLE), "Voice")
        self.assert_all_in(voice, "references/writing/<lang>.md", "language.conversation", "ko", "ja", "en",
                           "prose-check")

    def test_s9_voice_names_every_hard_id_of_each_language(self) -> None:
        voice = section(read(STYLE), "Voice")
        for lang in ("ko", "ja", "en"):
            hard = [p["id"] for p in lang_patterns(lang) if p["class"] == "hard"]
            self.assertTrue(hard, lang)
            for id_ in hard:
                with self.subTest(id=id_):
                    self.assertIn(id_, voice)

    def test_s9_voice_names_only_hard_ids_and_each_inline_example_matches_its_pattern(self) -> None:
        voice = section(read(STYLE), "Voice")
        every = {p["id"]: p for lang in ("ko", "ja", "en") for p in lang_patterns(lang)}
        for id_ in re.findall(r"`((?:ko|ja|en)-[a-z-]+)`", voice):
            with self.subTest(id=id_):
                self.assertEqual(every[id_]["class"], "hard")
        for id_, example in re.findall(r"`((?:ko|ja|en)-[a-z-]+)` \(`([^`]+)`\)", voice):
            flags = sum(re.I if f == "i" else re.M for f in every[id_].get("flags", ""))
            with self.subTest(id=id_, example=example):
                self.assertRegex(example, re.compile(every[id_]["regex"], flags))

    def test_s9_voice_says_the_icons_are_not_emoji_decoration(self) -> None:
        voice = section(read(STYLE), "Voice")
        self.assertRegex(voice, r"(?is)banner.{0,40}board.{0,40}check icons.{0,80}not emoji decoration")

    def test_s9_core_skill_points_to_the_rules_and_the_check(self) -> None:
        self.assert_all_in(read(CORE_SKILL), "references/writing/", "scripts/prose-check.mjs")

    # The dev skill may run the check without asking: its allowed-tools holds the same prefix its text tells
    # the parent to write (a rule with `..` matches as written).

    PROSE_PREFIX = 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mjs"'

    def allowed_tools(self) -> list[str]:
        match = re.search(r"(?m)^allowed-tools: (.*)$", read(DEV / "SKILL.md"))
        self.assertIsNotNone(match, "the dev skill has no allowed-tools line")
        return re.findall(r"Bash\((.*?)\)(?:, |$)", match.group(1))

    def test_dev_skill_allows_the_prose_check_prefix(self) -> None:
        self.assertIn(f"{self.PROSE_PREFIX} *", self.allowed_tools())

    def test_dev_skill_keeps_its_other_allowed_prefixes(self) -> None:
        tools = self.allowed_tools()
        self.assertIn('node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" *', tools)
        self.assertIn('sh "${CLAUDE_SKILL_DIR}/scripts/key-scan"', tools)

    def test_dev_skill_allowed_prose_check_path_is_the_real_script(self) -> None:
        # `${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mjs` from skills/nexus-dev is SCRIPT.
        self.assertTrue((DEV / ".." / "nexus" / "scripts" / "prose-check.mjs").resolve().samefile(SCRIPT))

    def test_dev_skill_tells_the_parent_to_write_the_allowed_form(self) -> None:
        core = section(read(DEV / "SKILL.md"), "The core skill")
        self.assertIn(self.PROSE_PREFIX, core)
        self.assertIn("allowed-tools", core)

    def test_finish_workflow_points_the_parent_to_the_allowed_form(self) -> None:
        text = read(WORKFLOWS / "finish.md")
        self.assertIn("scripts/prose-check.mjs", text)
        self.assertRegex(text, r"(?is)Claude Code.{0,200}\$\{CLAUDE_SKILL_DIR\}/\.\./nexus/scripts/prose-check\.mjs")

    # S10 (REQ-9): the documenter runs the check on what it wrote.

    def test_s10_documenter_runs_the_check_and_rewrites_only_hard_findings_on_its_own_lines(self) -> None:
        text = read(AGENT_SOURCES / "documenter.md")
        self.assert_all_in(text, "prose_check", "prose-check", "--lang", "language.docs", "exit code",
                           "`hard`", "lines you changed", "Left as is", "comment lines", "references/writing/")
        self.assertRegex(text, r"(?is)README\.ja\.md.{0,60}ja")

    def test_s10_documenter_finds_its_changed_lines_from_a_copy_made_before_the_edit(self) -> None:
        # B1: `git diff -U0 HEAD` prints nothing for an untracked file, so it cannot be the source of the lines.
        text = read(AGENT_SOURCES / "documenter.md")
        self.assertNotIn("git diff -U0 HEAD", text)
        self.assert_all_in(text, "copy", "outside the repository", "diff -U0", "new file", "all lines",
                           "Changed lines")
        self.assertRegex(text, r"(?is)before the first edit.{0,120}copy")
        self.assertRegex(text, r"(?is)temp(?:orary)? folder.{0,120}(?:delete|remove)")

    def test_s10_documenter_takes_quoted_check_path_and_both_languages_from_the_handoff(self) -> None:
        # N5 and N6.
        text = read(AGENT_SOURCES / "documenter.md")
        self.assert_all_in(text, 'prose_check: node "<path', "language.docs", "language.comments")
        self.assertNotIn("- `language`:", text)

    def test_s10_documenter_reports_not_run_when_the_check_cannot_run(self) -> None:
        text = read(AGENT_SOURCES / "documenter.md")
        self.assert_all_in(text, "prose_check: none", "prose-check: not_run (", "node")

    def test_s10_generated_documenter_files_carry_the_check(self) -> None:
        for path in (AGENT_SOURCES / "claude" / "dev-documenter.md", AGENT_SOURCES / "codex" / "dev-documenter.toml",
                     REPO / "agents" / "dev-documenter.md"):
            with self.subTest(path=path.name):
                self.assertIn("prose_check", read(path))

    # S11 (REQ-9): the finisher only drafts; the parent checks its drafts (the finisher cannot write files).

    def test_s11_finisher_stays_read_only_and_does_not_run_the_check(self) -> None:
        text = read(AGENT_SOURCES / "finisher.md")
        self.assertRegex(text, r"(?m)^readonly: true$")
        for needle in ("prose_check", "prose-check", "mktemp"):
            with self.subTest(needle=needle):
                self.assertNotIn(needle, text)
        self.assertIn("Write nothing. Run only read-only git commands", text)

    def test_s11_no_text_is_passed_through_a_here_document(self) -> None:
        """A draft line equal to the delimiter would end the here-document and run the rest as commands."""
        paths = (AGENT_SOURCES / "finisher.md", WORKFLOWS / "finish.md", WORKFLOWS / "build.md",
                 AGENT_SOURCES / "documenter.md", AGENT_SOURCES / "claude" / "dev-finisher.md",
                 AGENT_SOURCES / "codex" / "dev-finisher.toml", REPO / "agents" / "dev-finisher.md")
        for path in paths:
            with self.subTest(path=path.name):
                text = read(path)
                self.assertNotRegex(text, r"<<-?\s*['\"]?\w+")
                self.assertNotRegex(text, r"(?i)here-?document|heredoc")

    def test_s11_generated_finisher_files_do_not_carry_the_check(self) -> None:
        for path in (AGENT_SOURCES / "claude" / "dev-finisher.md", AGENT_SOURCES / "codex" / "dev-finisher.toml",
                     REPO / "agents" / "dev-finisher.md"):
            with self.subTest(path=path.name):
                text = read(path)
                self.assertNotIn("prose_check", text)
                self.assertNotIn("mktemp", text)

    # S12 (REQ-9): the build and finish workflows hand the check on, or run it.

    def test_s12_build_runs_the_check_itself_for_small_and_passes_it_otherwise(self) -> None:
        sync = section(read(WORKFLOWS / "build.md"), "Steps")
        self.assert_all_in(sync, "prose_check", "prose-check.mjs", "check log", "not_run", "exit code", "small",
                           "standard", "large", "scripts/prose-check.mjs")

    def test_s12_build_fails_the_check_only_for_a_hard_finding_on_a_line_this_change_wrote(self) -> None:
        # B2: count and judgment findings, and findings on untouched lines, never make the check `failed`.
        build = read(WORKFLOWS / "build.md")
        start = build.index("**Prose check**")
        block = build[start:build.index("   - Check its work as for a builder", start)]
        self.assert_all_in(block, "`Changed lines`", "git diff -U0 HEAD", "untracked", "dirty at start",
                           'prose_check: node "<path', "language.docs")
        self.assertRegex(block, r"(?is)`failed` only when a `hard` finding is on a line this change wrote")
        self.assertRegex(block, r"(?is)`count` and `judgment` findings.{0,200}never.{0,40}`failed`")
        self.assertRegex(block, r"(?is)pre-existing")
        self.assertRegex(block, r"(?is)advice")

    def test_s12_build_hands_both_languages_to_the_documenter(self) -> None:
        build = read(WORKFLOWS / "build.md")
        self.assertIn("`language.docs` and `language.comments`", build)

    def test_s12_finish_shows_findings_by_class_and_checks_them_before_an_auto_commit(self) -> None:
        # N2 and B2 for the drafts.
        steps = section(read(WORKFLOWS / "finish.md"), "Steps")
        self.assert_all_in(steps, "template's fixed text", "advice")
        auto = steps[steps.index("**`git.commit: auto`.**"):]
        self.assertRegex(auto, r"(?is)no `hard` prose-check finding is left")
        self.assertRegex(auto, r"(?is)report.{0,200}prose-check line")

    def test_s12_finish_checks_each_draft_in_its_own_file_written_with_a_file_tool(self) -> None:
        steps = section(read(WORKFLOWS / "finish.md"), "Steps")
        self.assert_all_in(steps, "mktemp -d", "file-writing tool", "never through the shell",
                           'node "<the nexus skill folder>/scripts/prose-check.mjs"', "--lang", "language.commits",
                           "exit code", "not_run")
        self.assertRegex(steps, r"(?is)its own file")
        self.assertRegex(steps, r"(?is)exit 2")
        self.assertRegex(steps, r"(?is)finisher.{0,200}(only drafts|returns)")

    def test_s12_finish_commits_and_opens_the_pull_request_from_files(self) -> None:
        steps = section(read(WORKFLOWS / "finish.md"), "Steps")
        self.assert_all_in(steps, "git commit -F <file>", "--body-file", '--title "$(cat <title file>)"')
        self.assertNotIn("git commit -F -", steps)
        self.assertNotIn('--title "<title>"', steps, "a title in double quotes still runs backticks and $(...)")
        self.assertRegex(steps, r"(?is)title.{0,200}newline")
        self.assertRegex(steps, r"(?is)delete the folder")

    def test_s12_build_hands_the_documenter_the_path_the_allow_rule_matches(self) -> None:
        rule_path = "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mjs` with the folder filled in"
        self.assertIn(rule_path, read(WORKFLOWS / "build.md"))

    def test_core_skill_takes_this_session_from_the_live_id_first(self) -> None:
        text = read(REPO / "skills" / "nexus" / "SKILL.md")
        self.assertIn("`list` marks that session's row `this_session: true`", text)
        self.assertIn("this_session: true", read(REPO / "skills" / "nexus" / "workflows" / "status.md"))

    # S13 (REQ-10): setup offers the aislop lint line only when aislop is there.

    def test_s13_setup_offers_the_exact_aislop_command_after_approval(self) -> None:
        text = read(WORKFLOWS / "setup.md")
        self.assert_all_in(text, AISLOP_COMMAND, "command -v aislop", "package.json", "dependencies",
                           "devDependencies", "commands.lint", "&&", "decisions.commands.lint", "source: user",
                           "after approval")

    def test_s13_setup_uses_npx_no_install_when_aislop_is_found_only_in_package_json(self) -> None:
        text = read(WORKFLOWS / "setup.md")
        self.assert_all_in(text, AISLOP_NPX_COMMAND, "npx --no-install aislop", "only in `package.json`")

    def test_s13_setup_says_the_run_sends_nothing_checks_nothing_and_writes_nothing(self) -> None:
        text = read(WORKFLOWS / "setup.md")
        self.assert_all_in(text, "sends no usage data", "makes no update check",
                           "writes nothing in the repository or under `~/.aislop`")

    def test_s13_setup_never_offers_the_command_without_both_telemetry_settings(self) -> None:
        text = read(WORKFLOWS / "setup.md")
        for line in text.splitlines():
            if "aislop scan" in line:
                with self.subTest(line=line[:60]):
                    for var in ("AISLOP_NO_TELEMETRY=1", "AISLOP_NO_HISTORY=1", "DO_NOT_TRACK=1"):
                        self.assertIn(var, line)

    def test_s13_setup_says_nothing_about_aislop_when_it_is_not_found(self) -> None:
        text = read(WORKFLOWS / "setup.md")
        self.assertRegex(text, r"(?is)aislop is not found.{0,80}say nothing")


if __name__ == "__main__":
    unittest.main()

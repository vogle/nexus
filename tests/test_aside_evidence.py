"""Tests for the qa pack's evidence writer: skills/nexus-qa/scripts/aside-evidence.mjs (Node).

SPEC-20261215-qa-pack, AC-3 (REQ-11).

The script reads the JSON that `aside repl --json` prints, from a file or from standard input, and writes each
`EVIDENCE <name> <base64>` line of the output as a file in the evidence folder it is given. Each test copies the
script into a temporary folder and runs it with that folder as its working folder, so no test depends on another
and nothing is written in the repository. The recorded output is tests/fixtures/qa/aside-repl-output.json.
Run: python3 -m unittest tests.test_aside_evidence
"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import signal
import subprocess
import tempfile
import unittest
from pathlib import Path

try:
    import resource
except ImportError:  # not on Windows
    resource = None

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "skills" / "nexus-qa" / "scripts" / "aside-evidence.mjs"
FIXTURE = REPO / "tests" / "fixtures" / "qa"
NODE = shutil.which("node")
ALLOWED_IMPORTS = {"node:fs", "node:path", "node:process"}
MIB = 1024 * 1024
MAX_FILE = 20 * MIB
MAX_TOTAL = 100 * MIB
MAX_INPUT = 150 * MIB


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def envelope(text: str, error: object = None) -> str:
    """The JSON `aside repl --json` prints for a run whose output is `text`."""
    return json.dumps({"run": {"content": [{"type": "text", "text": text}], "error": error, "elapsedMs": 5219}})


def evidence_line(name: str, data: bytes) -> str:
    return f"EVIDENCE {name} {b64(data)}"


@unittest.skipIf(NODE is None, "node is not installed")
class EvidenceCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name).resolve()
        (self.root / "scripts").mkdir()
        self.script = self.root / "scripts" / "aside-evidence.mjs"
        shutil.copy(SCRIPT, self.script)
        self.dir = self.root / "evidence" / "sample"
        self.input = self.root / "input.json"

    def tearDown(self) -> None:
        self.temp.cleanup()

    def run_with(self, text: str, error: object = None, directory: Path | str | None = None, *,
                 stdin: bool = False, cwd: Path | None = None) -> subprocess.CompletedProcess:
        """Run the script on an envelope made from `text`; through a file by default, through stdin when asked."""
        return self.run_json(envelope(text, error), directory, stdin=stdin, cwd=cwd)

    def run_json(self, raw: str | bytes, directory: Path | str | None = None, *, stdin: bool = False,
                 cwd: Path | None = None) -> subprocess.CompletedProcess:
        data = raw.encode("utf-8") if isinstance(raw, str) else raw
        target = str(directory if directory is not None else self.dir)
        if stdin:
            return subprocess.run([NODE, str(self.script), target], input=data, capture_output=True,
                                  cwd=cwd or self.root, check=False)
        self.input.write_bytes(data)
        return subprocess.run([NODE, str(self.script), target, str(self.input)], capture_output=True,
                              cwd=cwd or self.root, check=False)

    def run_args(self, *args: str, cwd: Path | None = None) -> subprocess.CompletedProcess:
        return subprocess.run([NODE, str(self.script), *args], capture_output=True, cwd=cwd or self.root,
                              check=False, input=b"")

    @staticmethod
    def out(result: subprocess.CompletedProcess) -> str:
        return result.stdout.decode("utf-8")

    @staticmethod
    def err(result: subprocess.CompletedProcess) -> str:
        return result.stderr.decode("utf-8")

    def snapshot(self) -> dict:
        return {str(p.relative_to(self.root)): (p.stat().st_size, p.stat().st_mtime_ns)
                for p in sorted(self.root.rglob("*")) if p.is_file() or p.is_symlink()}

    def assert_refused(self, result: subprocess.CompletedProcess, *needles: str) -> None:
        self.assertEqual(result.returncode, 2, self.out(result) + self.err(result))
        self.assertEqual(result.stdout, b"")
        self.assertNotEqual(self.err(result).strip(), "")
        for needle in needles:
            self.assertIn(needle, self.err(result))

    def assert_nothing_written(self) -> None:
        self.assertFalse(self.dir.exists(), f"{self.dir} must not exist")


class ScriptSourceTest(unittest.TestCase):
    def setUp(self) -> None:
        self.source = SCRIPT.read_text(encoding="utf-8")

    def test_script_imports_only_node_fs_path_and_process(self) -> None:
        imported = set(re.findall(r"""from\s+['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""import\(\s*['"]([^'"]+)['"]""", self.source))
        imported |= set(re.findall(r"""require\(\s*['"]([^'"]+)['"]""", self.source))
        self.assertTrue(imported, "the script imports nothing")
        self.assertLessEqual(imported, ALLOWED_IMPORTS)

    def test_script_has_no_network_or_process_call(self) -> None:
        for word in ("fetch(", "http", "child_process", "net.", "dns", "eval" + "(", "new " + "Function"):
            self.assertNotIn(word, self.source)

    def test_header_documents_the_rules(self) -> None:
        header = "\n".join(line for line in self.source.splitlines()[:80] if line.startswith("//"))
        for word in ("EVIDENCE", "base64", "20 MiB", "100 MiB", "150 MiB", "symlink", "exit", "all-or-nothing",
                     "png", "jpeg", "webp", "txt", "json", "log"):
            self.assertIn(word, header)

    def test_the_recorded_output_has_the_shape_the_script_reads(self) -> None:
        data = json.loads((FIXTURE / "aside-repl-output.json").read_text(encoding="utf-8"))
        self.assertEqual(set(data), {"run"})
        self.assertEqual(set(data["run"]), {"content", "error", "elapsedMs"})
        self.assertEqual(data["run"]["content"][0]["type"], "text")


@unittest.skipIf(NODE is None, "node is not installed")
class RecordedOutputTest(EvidenceCase):
    """AC-3: the files are written from a recorded `aside repl --json` output."""

    def run_recorded(self, **kwargs: object) -> subprocess.CompletedProcess:
        raw = (FIXTURE / "aside-repl-output.json").read_bytes()
        return self.run_json(raw, **kwargs)

    def test_the_recorded_output_writes_each_evidence_file_with_its_bytes(self) -> None:
        result = self.run_recorded()
        self.assertEqual(result.returncode, 0, self.out(result) + self.err(result))
        self.assertEqual(self.err(result), "")
        for name in ("Q-1-expected.png", "Q-2-console.txt"):
            self.assertEqual((self.dir / name).read_bytes(), (FIXTURE / "sample-evidence" / name).read_bytes())
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()), ["Q-1-expected.png", "Q-2-console.txt"])

    def test_the_text_lines_come_back_unchanged_then_one_wrote_line_per_file(self) -> None:
        result = self.run_recorded()
        lines = self.out(result).splitlines()
        text = json.loads((FIXTURE / "aside-repl-output.json").read_text(encoding="utf-8"))["run"]["content"][0]["text"]
        expected = [x for x in text.split("\n") if not x.startswith("EVIDENCE ")]
        self.assertEqual(lines[:len(expected)], expected)
        size_png = (FIXTURE / "sample-evidence" / "Q-1-expected.png").stat().st_size
        size_txt = (FIXTURE / "sample-evidence" / "Q-2-console.txt").stat().st_size
        self.assertEqual(lines[len(expected):], [f"wrote Q-1-expected.png ({size_png} bytes)",
                                                 f"wrote Q-2-console.txt ({size_txt} bytes)"])

    def test_no_evidence_line_is_printed(self) -> None:
        self.assertNotIn("EVIDENCE", self.out(self.run_recorded()))

    def test_the_same_output_through_standard_input_gives_the_same_files(self) -> None:
        result = self.run_recorded(stdin=True)
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertEqual((self.dir / "Q-1-expected.png").read_bytes(),
                         (FIXTURE / "sample-evidence" / "Q-1-expected.png").read_bytes())

    def test_the_real_fixture_in_place_writes_into_a_folder_given_as_an_absolute_path(self) -> None:
        result = subprocess.run([NODE, str(SCRIPT), str(self.dir), str(FIXTURE / "aside-repl-output.json")],
                                capture_output=True, cwd=self.root, check=False)
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertTrue((self.dir / "Q-1-expected.png").is_file())


@unittest.skipIf(NODE is None, "node is not installed")
class WriteTest(EvidenceCase):
    def test_the_folder_and_its_parents_are_created_when_missing(self) -> None:
        result = self.run_with(evidence_line("a.png", b"abc"))
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertEqual((self.dir / "a.png").read_bytes(), b"abc")

    def test_an_existing_folder_is_used(self) -> None:
        self.dir.mkdir(parents=True)
        (self.dir / "old.png").write_bytes(b"old")
        result = self.run_with(evidence_line("a.png", b"abc"))
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertEqual((self.dir / "old.png").read_bytes(), b"old")

    def test_a_relative_folder_is_read_from_the_working_folder(self) -> None:
        result = self.run_with(evidence_line("a.png", b"abc"), directory="evidence/sample")
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertTrue((self.dir / "a.png").is_file())

    def test_a_trailing_slash_on_the_folder_is_fine(self) -> None:
        result = self.run_with(evidence_line("a.png", b"abc"), directory=str(self.dir) + "/")
        self.assertEqual(result.returncode, 0, self.err(result))

    def test_every_byte_value_survives(self) -> None:
        data = bytes(range(256)) * 4
        self.assertEqual(self.run_with(evidence_line("all.png", data)).returncode, 0)
        self.assertEqual((self.dir / "all.png").read_bytes(), data)

    def test_a_file_of_exactly_20_mib_is_written(self) -> None:
        data = b"\x01" * MAX_FILE
        result = self.run_with(evidence_line("big.png", data))
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertEqual((self.dir / "big.png").stat().st_size, MAX_FILE)
        self.assertIn(f"wrote big.png ({MAX_FILE} bytes)", self.out(result))

    def test_every_allowed_extension_is_written(self) -> None:
        names = [f"e{n}.{ext}" for n, ext in enumerate(("png", "jpg", "jpeg", "webp", "txt", "json", "log", "PNG"))]
        text = "\n".join(evidence_line(name, b"x") for name in names)
        self.assertEqual(self.run_with(text).returncode, 0)
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()), sorted(names))

    def test_a_name_of_100_characters_is_written(self) -> None:
        name = "a" * 96 + ".png"
        self.assertEqual(self.run_with(evidence_line(name, b"x")).returncode, 0)
        self.assertTrue((self.dir / name).is_file())

    def test_the_wrote_lines_follow_the_order_of_the_evidence_lines(self) -> None:
        text = "\n".join([evidence_line("b.png", b"1"), "middle", evidence_line("a.png", b"22")])
        out = self.out(self.run_with(text)).splitlines()
        self.assertEqual(out, ["middle", "wrote b.png (1 bytes)", "wrote a.png (2 bytes)"])

    def test_text_lines_are_printed_unchanged_including_blank_and_odd_lines(self) -> None:
        text = "first\n\n  indented EVIDENCE a.png x\nEVIDENCE\nevidence a.png x\nEVIDENCE: note\nlast"
        result = self.run_with(text)
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertEqual(self.out(result), text + "\n")

    def test_output_with_no_evidence_prints_the_text_and_creates_no_folder(self) -> None:
        result = self.run_with("hello\nworld")
        self.assertEqual(result.returncode, 0)
        self.assertEqual(self.out(result), "hello\nworld\n")
        self.assert_nothing_written()

    def test_an_empty_text_prints_nothing(self) -> None:
        result = self.run_with("")
        self.assertEqual((result.returncode, result.stdout), (0, b""))

    def test_several_text_blocks_are_joined_by_a_newline_and_other_types_are_ignored(self) -> None:
        raw = json.dumps({"run": {"content": [
            {"type": "text", "text": "one"}, {"type": "image", "data": "xx"},
            {"type": "text", "text": evidence_line("a.png", b"abc")}, {"type": "text", "text": "two"}],
            "error": None}})
        result = self.run_json(raw)
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertEqual(self.out(result), "one\ntwo\nwrote a.png (3 bytes)\n")

    def test_a_line_that_ends_with_a_carriage_return_is_read(self) -> None:
        text = evidence_line("a.png", b"abc") + "\r\nnext\r\n"
        result = self.run_with(text)
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertEqual((self.dir / "a.png").read_bytes(), b"abc")

    def test_only_the_evidence_files_are_written(self) -> None:
        self.run_with(evidence_line("a.png", b"abc"))
        self.assertEqual([p.name for p in self.dir.iterdir()], ["a.png"])
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["evidence", "input.json", "scripts"])


@unittest.skipIf(NODE is None, "node is not installed")
class AllOrNothingTest(EvidenceCase):
    def test_one_bad_line_among_good_ones_writes_nothing_and_exits_2(self) -> None:
        text = "\n".join([evidence_line("a.png", b"1"), evidence_line("b.exe", b"2"), evidence_line("c.png", b"3")])
        self.assert_refused(self.run_with(text), "b.exe")
        self.assert_nothing_written()

    def test_a_bad_line_after_the_good_ones_writes_nothing_in_an_existing_folder(self) -> None:
        self.dir.mkdir(parents=True)
        text = evidence_line("a.png", b"1") + "\nEVIDENCE b.png !!!!"
        self.assert_refused(self.run_with(text))
        self.assertEqual(list(self.dir.iterdir()), [])

    def test_an_existing_file_stops_the_whole_run(self) -> None:
        self.dir.mkdir(parents=True)
        (self.dir / "b.png").write_bytes(b"old")
        text = evidence_line("a.png", b"1") + "\n" + evidence_line("b.png", b"2")
        self.assert_refused(self.run_with(text), "b.png", "exists")
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()), ["b.png"])
        self.assertEqual((self.dir / "b.png").read_bytes(), b"old")

    def test_a_run_error_with_a_bad_line_is_still_exit_2_and_writes_nothing(self) -> None:
        text = evidence_line("a.png", b"1") + "\nEVIDENCE ../x.png eA=="
        self.assert_refused(self.run_with(text, error="boom"))
        self.assert_nothing_written()

    def test_a_refused_run_prints_nothing_on_standard_output(self) -> None:
        result = self.run_with("some text\n" + evidence_line("a.exe", b"1"))
        self.assertEqual(result.stdout, b"")


@unittest.skipIf(NODE is None, "node is not installed")
class NameTest(EvidenceCase):
    def test_unsafe_names_are_refused(self) -> None:
        names = ["../x.png", "..", "a/b.png", "a\\b.png", ".hidden.png", "-x.png", "x", "x.exe", "x.png.exe",
                 "x.png.", "a..b.png", "x.sh", "x.svg", "x.html", "a" * 97 + ".png", "x.png/", "/abs.png",
                 "C:x.png", "ü.png", "a%2e.png", "x.pn g"]
        for name in names:
            with self.subTest(name=name):
                result = self.run_with(f"EVIDENCE {name} {b64(b'x')}")
                self.assert_refused(result)
                self.assert_nothing_written()

    def test_a_refused_name_is_named_in_the_message(self) -> None:
        self.assert_refused(self.run_with(f"EVIDENCE ../x.png {b64(b'x')}"), "../x.png")

    def test_a_name_that_is_nothing_but_an_extension_is_refused(self) -> None:
        self.assert_refused(self.run_with(f"EVIDENCE .png {b64(b'x')}"))

    def test_a_name_used_twice_is_refused(self) -> None:
        text = evidence_line("a.png", b"1") + "\n" + evidence_line("a.png", b"2")
        self.assert_refused(self.run_with(text), "a.png", "twice")
        self.assert_nothing_written()

    def test_a_name_used_twice_in_another_case_is_refused(self) -> None:
        text = evidence_line("a.png", b"1") + "\n" + evidence_line("A.png", b"2")
        self.assert_refused(self.run_with(text))
        self.assert_nothing_written()

    def test_an_existing_file_is_never_overwritten(self) -> None:
        self.dir.mkdir(parents=True)
        (self.dir / "a.png").write_bytes(b"old")
        self.assert_refused(self.run_with(evidence_line("a.png", b"new")), "a.png", "exists")
        self.assertEqual((self.dir / "a.png").read_bytes(), b"old")

    def test_an_existing_symlink_of_that_name_is_refused_and_its_target_untouched(self) -> None:
        self.dir.mkdir(parents=True)
        target = self.root / "target.png"
        target.write_bytes(b"target")
        os.symlink(target, self.dir / "a.png")
        self.assert_refused(self.run_with(evidence_line("a.png", b"new")), "a.png")
        self.assertEqual(target.read_bytes(), b"target")

    def test_a_dangling_symlink_of_that_name_is_refused(self) -> None:
        self.dir.mkdir(parents=True)
        os.symlink(self.root / "nowhere.png", self.dir / "a.png")
        self.assert_refused(self.run_with(evidence_line("a.png", b"new")), "a.png")
        self.assertFalse((self.root / "nowhere.png").exists())

    def test_an_existing_folder_of_that_name_is_refused(self) -> None:
        (self.dir / "a.png").mkdir(parents=True)
        self.assert_refused(self.run_with(evidence_line("a.png", b"new")), "a.png")


@unittest.skipIf(NODE is None, "node is not installed")
@unittest.skipIf(resource is None, "no resource limits on this platform")
class WriteFailureTest(EvidenceCase):
    def test_a_write_that_fails_part_way_removes_the_files_already_written(self) -> None:
        """A file-size limit makes the second write fail; the first file must not stay behind."""
        text = evidence_line("a.png", b"x" * 10) + "\n" + evidence_line("b.png", b"y" * 5000)
        self.input.write_text(envelope(text), encoding="utf-8")

        def limit() -> None:
            signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
            resource.setrlimit(resource.RLIMIT_FSIZE, (1000, 1000))

        result = subprocess.run([NODE, str(self.script), str(self.dir), str(self.input)], capture_output=True,
                                cwd=self.root, check=False, preexec_fn=limit)
        self.assertEqual(result.returncode, 2, self.out(result) + self.err(result))
        self.assertEqual(result.stdout, b"")
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()), [])


@unittest.skipIf(NODE is None, "node is not installed")
class Base64Test(EvidenceCase):
    def test_malformed_payloads_are_refused(self) -> None:
        cases = {
            "no payload": "EVIDENCE a.png",
            "empty payload": "EVIDENCE a.png ",
            "two spaces": "EVIDENCE a.png  YWJj",
            "extra word": "EVIDENCE a.png YWJj more",
            "tab": "EVIDENCE a.png\tYWJj",
            "length": "EVIDENCE a.png YWJjZ",
            "url-safe": "EVIDENCE a.png ab-_",
            "bad padding": "EVIDENCE a.png YWJj=",
            "padding inside": "EVIDENCE a.png YW==YWJj",
            "too much padding": "EVIDENCE a.png Y===",
            "non-canonical bits": "EVIDENCE a.png YR==",
            "not base64": "EVIDENCE a.png !!!!",
            "newline in payload": "EVIDENCE a.png YW\nJj",
            "letters outside the alphabet": "EVIDENCE a.png YWJjé",
        }
        for label, line in cases.items():
            with self.subTest(case=label):
                result = self.run_with(line)
                self.assert_refused(result)
                self.assert_nothing_written()

    def test_a_good_payload_with_and_without_padding_is_accepted(self) -> None:
        for data in (b"a", b"ab", b"abc", b"abcd"):
            with self.subTest(data=data):
                shutil.rmtree(self.dir, ignore_errors=True)
                self.assertEqual(self.run_with(evidence_line("a.png", data)).returncode, 0)
                self.assertEqual((self.dir / "a.png").read_bytes(), data)

    def test_an_empty_file_is_refused(self) -> None:
        self.assert_refused(self.run_with("EVIDENCE a.png"))


@unittest.skipIf(NODE is None, "node is not installed")
class SizeTest(EvidenceCase):
    def test_a_file_over_20_mib_is_refused(self) -> None:
        result = self.run_with(evidence_line("big.png", b"\x00" * (MAX_FILE + 1)))
        self.assert_refused(result, "big.png", "20 MiB")
        self.assert_nothing_written()

    def test_a_total_over_100_mib_is_refused_and_nothing_is_written(self) -> None:
        chunk = b"\x02" * (17 * MIB + MIB // 2)
        text = "\n".join(evidence_line(f"part-{n}.png", chunk) for n in range(6))
        result = self.run_with(text)
        self.assert_refused(result, "100 MiB")
        self.assert_nothing_written()

    def test_an_input_file_over_150_mib_is_refused_without_being_read(self) -> None:
        with self.input.open("wb") as handle:
            handle.truncate(MAX_INPUT + 1)
        result = subprocess.run([NODE, str(self.script), str(self.dir), str(self.input)], capture_output=True,
                                cwd=self.root, check=False)
        self.assert_refused(result, "150 MiB")
        self.assert_nothing_written()

    def test_an_input_file_of_exactly_150_mib_is_not_refused_for_its_size(self) -> None:
        with self.input.open("wb") as handle:
            handle.truncate(MAX_INPUT)
        result = subprocess.run([NODE, str(self.script), str(self.dir), str(self.input)], capture_output=True,
                                cwd=self.root, check=False)
        self.assertEqual(result.returncode, 2)
        self.assertNotIn("150 MiB", self.err(result))

    def test_an_input_over_150_mib_on_standard_input_is_refused(self) -> None:
        proc = subprocess.Popen([NODE, str(self.script), str(self.dir)], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=self.root)
        block = b" " * MIB
        try:
            for _ in range(152):
                proc.stdin.write(block)
            proc.stdin.close()
        except BrokenPipeError:
            pass
        stdout, stderr = proc.communicate(timeout=60)
        self.assertEqual(proc.returncode, 2, stderr.decode())
        self.assertEqual(stdout, b"")
        self.assertIn("150 MiB", stderr.decode())
        self.assert_nothing_written()


@unittest.skipIf(NODE is None, "node is not installed")
class JsonInputTest(EvidenceCase):
    def test_text_that_is_not_json_is_refused(self) -> None:
        for raw in ("", "not json", "{", "[1, 2", "\x00"):
            with self.subTest(raw=raw):
                self.assert_refused(self.run_json(raw), "JSON")
                self.assert_nothing_written()

    def test_json_of_the_wrong_shape_is_refused(self) -> None:
        shapes = ["[]", "null", "3", '"x"', "{}", '{"run": null}', '{"run": []}', '{"run": {}}',
                  '{"run": {"content": null}}', '{"run": {"content": "text"}}', '{"run": {"content": {}}}',
                  '{"run": {"content": [null]}}', '{"run": {"content": [{"type": "text"}]}}',
                  '{"run": {"content": [{"type": "text", "text": 5}]}}']
        for raw in shapes:
            with self.subTest(raw=raw):
                self.assert_refused(self.run_json(raw))
                self.assert_nothing_written()

    def test_a_missing_run_content_is_named(self) -> None:
        self.assert_refused(self.run_json('{"run": {"error": null}}'), "run.content")

    def test_an_input_file_that_does_not_exist_is_refused(self) -> None:
        result = self.run_args(str(self.dir), str(self.root / "missing.json"))
        self.assert_refused(result, "missing.json")

    def test_an_input_that_is_a_folder_is_refused(self) -> None:
        self.assert_refused(self.run_args(str(self.dir), str(self.root)), "not a file")

    def test_no_arguments_exit_2_with_usage(self) -> None:
        self.assert_refused(self.run_args(), "usage")

    def test_three_arguments_exit_2(self) -> None:
        self.assert_refused(self.run_args(str(self.dir), str(self.input), "extra"), "usage")

    def test_an_unknown_flag_exits_2(self) -> None:
        self.assert_refused(self.run_args("--fast", str(self.dir)), "--fast")

    def test_a_json_flag_value_is_not_an_option(self) -> None:
        self.assert_refused(self.run_args(str(self.dir), "--json"), "--json")

    def test_an_empty_folder_argument_exits_2_and_writes_nothing(self) -> None:
        self.input.write_text(envelope(evidence_line("a.png", b"abc")), encoding="utf-8")
        self.assert_refused(self.run_args("", str(self.input)), "usage")
        self.assertFalse((self.root / "a.png").exists())


@unittest.skipIf(NODE is None, "node is not installed")
class RunErrorTest(EvidenceCase):
    def test_a_run_error_exits_1_after_writing_the_evidence_and_printing_the_text(self) -> None:
        text = "before\n" + evidence_line("a.png", b"abc") + "\nafter"
        result = self.run_with(text, error="TypeError: page is null")
        self.assertEqual(result.returncode, 1, self.err(result))
        self.assertEqual((self.dir / "a.png").read_bytes(), b"abc")
        self.assertEqual(self.out(result), "before\nafter\nwrote a.png (3 bytes)\n")
        self.assertIn("TypeError: page is null", self.err(result))

    def test_an_error_object_is_printed_as_json_on_standard_error(self) -> None:
        result = self.run_with("x", error={"name": "TimeoutError", "message": "waited 120 s"})
        self.assertEqual(result.returncode, 1)
        self.assertIn("TimeoutError", self.err(result))
        self.assertIn("waited 120 s", self.err(result))

    def test_an_error_with_no_evidence_still_exits_1_and_creates_no_folder(self) -> None:
        result = self.run_with("hello", error="boom")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.out(result), "hello\n")
        self.assert_nothing_written()

    def test_a_null_or_absent_error_is_a_clean_run(self) -> None:
        raw = json.dumps({"run": {"content": [{"type": "text", "text": "ok"}]}})
        self.assertEqual(self.run_json(raw).returncode, 0)
        self.assertEqual(self.run_with("ok", error=None).returncode, 0)

    def test_a_truthy_error_or_any_object_or_string_is_an_error(self) -> None:
        for error in ("x", " ", 1, {}, [], {"name": "Error"}, ["a"], True):
            with self.subTest(error=error):
                self.assertEqual(self.run_with("ok", error=error).returncode, 1)

    def test_false_empty_string_zero_and_null_are_no_error(self) -> None:
        for error in (False, "", 0, None):
            with self.subTest(error=error):
                result = self.run_with("ok", error=error)
                self.assertEqual(result.returncode, 0, self.err(result))
                self.assertEqual(self.err(result), "")

    def test_an_error_with_no_usable_content_exits_1_and_prints_the_error(self) -> None:
        shapes = ['{"run": {"error": "ReferenceError: x is not defined"}}',
                  '{"run": {"error": "ReferenceError: x is not defined", "content": null}}',
                  '{"run": {"error": "ReferenceError: x is not defined", "content": "text"}}',
                  '{"run": {"error": "ReferenceError: x is not defined", "content": {}}}']
        for raw in shapes:
            with self.subTest(raw=raw):
                result = self.run_json(raw)
                self.assertEqual(result.returncode, 1, self.err(result))
                self.assertEqual(result.stdout, b"")
                self.assertIn("ReferenceError: x is not defined", self.err(result))
                self.assert_nothing_written()

    def test_an_error_object_with_no_content_is_printed_as_json(self) -> None:
        result = self.run_json('{"run": {"error": {"name": "TimeoutError", "message": "waited 120 s"}}}')
        self.assertEqual(result.returncode, 1)
        self.assertIn("TimeoutError", self.err(result))
        self.assertIn("waited 120 s", self.err(result))

    def test_no_error_and_no_content_is_still_exit_2(self) -> None:
        for raw in ('{"run": {"error": false}}', '{"run": {"error": ""}}', '{"run": {"error": null}}',
                    '{"run": {"error": 0}}', '{"run": {}}'):
            with self.subTest(raw=raw):
                self.assert_refused(self.run_json(raw), "run.content")

    def test_an_error_without_a_run_object_is_still_exit_2(self) -> None:
        for raw in ('{"error": "boom"}', '{"run": null, "error": "boom"}', '{"run": "boom"}', '{"run": []}'):
            with self.subTest(raw=raw):
                self.assert_refused(self.run_json(raw), "run")

    def test_an_error_with_bad_json_is_still_exit_2(self) -> None:
        self.assert_refused(self.run_json('{"run": {"error": "boom"'), "JSON")


@unittest.skipIf(NODE is None, "node is not installed")
class SymlinkTest(EvidenceCase):
    def setUp(self) -> None:
        super().setUp()
        self.elsewhere = self.root / "elsewhere"
        self.elsewhere.mkdir()

    def test_a_folder_that_is_a_symlink_is_refused_and_its_target_untouched(self) -> None:
        link = self.root / "link"
        os.symlink(self.elsewhere, link)
        result = self.run_with(evidence_line("a.png", b"abc"), directory=link)
        self.assert_refused(result, "symlink")
        self.assertEqual(list(self.elsewhere.iterdir()), [])

    def test_a_parent_that_is_a_symlink_is_refused(self) -> None:
        os.symlink(self.elsewhere, self.root / "evidence")
        result = self.run_with(evidence_line("a.png", b"abc"), directory="evidence/sample")
        self.assert_refused(result, "symlink")
        self.assertEqual(list(self.elsewhere.iterdir()), [])

    def test_a_parent_that_is_a_symlink_is_refused_when_the_folder_is_given_as_an_absolute_path(self) -> None:
        os.symlink(self.elsewhere, self.root / "evidence")
        result = self.run_with(evidence_line("a.png", b"abc"), directory=self.dir)
        self.assert_refused(result, "symlink")
        self.assertEqual(list(self.elsewhere.iterdir()), [])

    def test_a_deeper_parent_that_is_a_symlink_is_refused(self) -> None:
        (self.root / "evidence").mkdir()
        os.symlink(self.elsewhere, self.root / "evidence" / "sample")
        result = self.run_with(evidence_line("a.png", b"abc"), directory="evidence/sample/inner")
        self.assert_refused(result, "symlink")
        self.assertEqual(list(self.elsewhere.iterdir()), [])

    def test_a_dangling_symlink_as_the_folder_is_refused(self) -> None:
        link = self.root / "dangling"
        os.symlink(self.root / "nowhere", link)
        self.assert_refused(self.run_with(evidence_line("a.png", b"abc"), directory=link), "symlink")
        self.assertFalse((self.root / "nowhere").exists())

    def test_a_symlink_as_the_folder_is_refused_from_another_working_folder(self) -> None:
        link = self.root / "link"
        os.symlink(self.elsewhere, link)
        with tempfile.TemporaryDirectory() as other:
            result = self.run_with(evidence_line("a.png", b"abc"), directory=link, cwd=Path(other).resolve())
        self.assert_refused(result, "symlink")
        self.assertEqual(list(self.elsewhere.iterdir()), [])

    def test_a_folder_that_is_a_file_is_refused(self) -> None:
        (self.root / "evidence").write_bytes(b"x")
        self.assert_refused(self.run_with(evidence_line("a.png", b"abc"), directory="evidence/sample"), "not a folder")
        self.assertEqual((self.root / "evidence").read_bytes(), b"x")

    def test_a_real_folder_inside_the_working_folder_is_fine(self) -> None:
        (self.root / "evidence").mkdir()
        self.assertEqual(self.run_with(evidence_line("a.png", b"abc"), directory="evidence/sample").returncode, 0)

    def test_a_dotdot_path_that_leaves_through_no_symlink_is_resolved(self) -> None:
        result = self.run_with(evidence_line("a.png", b"abc"), directory="evidence/../evidence/sample")
        self.assertEqual(result.returncode, 0, self.err(result))
        self.assertTrue((self.dir / "a.png").is_file())


if __name__ == "__main__":
    unittest.main()

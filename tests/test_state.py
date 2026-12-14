"""Tests for the core skill's session state: scripts/state.mjs (Node) and scripts/statusline.sh (sh)."""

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
SCRIPTS = REPO / "skills" / "nexus" / "scripts"
STATE = SCRIPTS / "state.mjs"
STATUSLINE = SCRIPTS / "statusline.sh"
SESSION = "11111111-2222-3333-4444-555555555555"
LIVE_SESSION = "99999999-8888-7777-6666-555555555555"  # what CLAUDE_CODE_SESSION_ID holds in these tests
NODE = shutil.which("node")
NERD_LEAD, NERD_PASS = "\U000F018C", "\U000F012C"  # Nerd Font md-compass_outline, md-check
RESET = "\x1b[0m"
SEP = f"\x1b[38;5;246m · {RESET}"
VIOLET, SKY, GRAY, AMBER, DIM = (f"\x1b[{code}m" for code in
                                 ("1;38;5;141", "1;38;5;75", "38;5;252", "38;5;179", "38;5;245"))


@unittest.skipIf(NODE is None, "node is not installed")
class StateTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        base = Path(self.temp.name)
        self.home = base / "home"
        self.home.mkdir()
        self.root = base / "project"
        self.root.mkdir()
        self.env = {**os.environ, "HOME": str(self.home), "CLAUDE_PROJECT_DIR": "/somewhere/else"}
        self.env.pop("CLAUDE_CONFIG_DIR", None)
        # The test run inherits the live session id from Claude Code; the tests that need it set it themselves.
        self.env.pop("CLAUDE_CODE_SESSION_ID", None)
        self.git("init", "-q", "-b", "main")

    def tearDown(self) -> None:
        self.temp.cleanup()

    def git(self, *args: str) -> None:
        subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True)

    def run_state(self, *args: str, project: Path | None = None) -> subprocess.CompletedProcess:
        return subprocess.run(
            [NODE, str(STATE), *args, "--project", str(project or self.root)],
            capture_output=True, text=True, cwd=self.root, env=self.env, check=False,
        )

    def set_state(self, *args: str) -> subprocess.CompletedProcess:
        return self.run_state("set", "--session", SESSION, *args)

    def state_file(self, suffix: str = "json", session: str = SESSION) -> Path:
        return self.root / ".nexus" / ".local" / "state" / f"{session}.{suffix}"

    def read_state(self) -> dict:
        return json.loads(self.state_file().read_text(encoding="utf-8"))

    def color_env(self, color: bool) -> dict:
        """The environment with NO_COLOR set (plain text) or removed (colored)."""
        env = {key: value for key, value in self.env.items() if key != "NO_COLOR"}
        return env if color else {**env, "NO_COLOR": "1"}

    def statusline(self, session: str = SESSION, icons: str | None = None, color: bool = False) -> str:
        payload = json.dumps({"session_id": session, "model": {"display_name": "Opus"}}, indent=2)
        env = self.color_env(color)
        if icons:
            env["nexus_icons"] = icons
        result = subprocess.run(["sh", str(STATUSLINE), str(self.root)], input=payload,
                                capture_output=True, text=True, env=env, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout


class SetTest(StateTestCase):
    def test_set_writes_state_line_and_ignores_folder(self) -> None:
        result = self.set_state("--pack", "dev", "--stage", "build", "--title", "Add retries",
                                "--done", "1", "--total", "3", "--unit", "slices")
        self.assertEqual(result.returncode, 0, result.stderr)
        state = self.read_state()
        self.assertEqual((state["pack"], state["stage"], state["title"]), ("dev", "build", "Add retries"))
        self.assertEqual(state["progress"], {"done": 1, "total": 3, "unit": "slices"})
        self.assertEqual(state["branch"], "main")
        lines = self.state_file("line").read_text(encoding="utf-8").split("\n")
        self.assertEqual(len(lines), 9)  # eight values, each ended by a newline
        expires, *values = lines[:8]
        self.assertGreater(int(expires), time.time() + 11 * 3600)
        self.assertEqual(values, ["main", "", "DEV", "BUILD", "Add retries", "1/3 slices", ""])
        self.assertIn("*", (self.root / ".nexus" / ".local" / ".gitignore").read_text(encoding="utf-8"))

    def test_uses_project_option_not_environment(self) -> None:
        self.set_state("--pack", "dev", "--stage", "plan")
        self.assertTrue(self.state_file().exists())
        self.assertFalse(Path("/somewhere/else").exists())

    def test_same_stage_keeps_progress_new_stage_drops_it(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--title", "T", "--done", "1", "--total", "3",
                       "--unit", "slices", "--checks", "pass")
        self.set_state("--pack", "dev", "--stage", "build", "--note", "slow test")
        state = self.read_state()
        self.assertEqual((state["progress"]["done"], state["checks"], state["note"]), (1, "pass", "slow test"))
        self.set_state("--pack", "dev", "--stage", "review")
        state = self.read_state()
        self.assertEqual(state["title"], "T")
        self.assertNotIn("progress", state)
        self.assertNotIn("checks", state)

    def test_other_pack_starts_fresh(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--title", "Code")
        self.set_state("--pack", "blog", "--stage", "draft")
        self.assertNotIn("title", self.read_state())

    def test_unfilled_session_records_nothing(self) -> None:
        for session in ("${CLAUDE_SESSION_ID}", ""):
            with self.subTest(session=session):
                result = self.run_state("set", "--session", session, "--pack", "dev", "--stage", "plan")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("nothing recorded", result.stdout)
        self.assertFalse((self.root / ".nexus").exists())

    def test_bad_input_is_a_usage_error(self) -> None:
        cases = [
            ("--session", "../escape", "--pack", "dev", "--stage", "plan"),
            ("--session", SESSION, "--pack", "Dev", "--stage", "plan"),
            ("--session", SESSION, "--pack", "dev", "--stage", "build", "--done", "1"),
            ("--session", SESSION, "--pack", "dev", "--stage", "build", "--done", "4", "--total", "3",
             "--unit", "slices"),
            ("--session", SESSION, "--pack", "dev", "--stage", "build", "--checks", "maybe"),
            ("--session", SESSION, "--pack", "dev", "--stage", "build", "--colour", "red"),
        ]
        for case in cases:
            with self.subTest(case=case):
                self.assertEqual(self.run_state("set", *case).returncode, 2)
        self.assertFalse(self.state_file().exists())

    def test_control_and_format_characters_are_removed(self) -> None:
        self.set_state("--pack", "dev", "--stage", "plan", "--title", "bad\x1b[31m\ntitle‮")
        self.assertEqual(self.read_state()["title"], "bad [31m title")

    def test_clear_only_matching_pack(self) -> None:
        self.set_state("--pack", "dev", "--stage", "plan")
        self.run_state("clear", "--session", SESSION, "--pack", "blog")
        self.assertTrue(self.state_file().exists())
        self.run_state("clear", "--session", SESSION, "--pack", "dev")
        self.assertFalse(self.state_file().exists())
        self.assertFalse(self.state_file("line").exists())

    def test_set_with_data_replaces_a_different_copy(self) -> None:
        data = Path(self.temp.name) / "data"
        data.mkdir()
        copy = data / "statusline.sh"
        copy.write_text("# an older statusline.sh\n", encoding="utf-8")
        result = self.set_state("--pack", "dev", "--stage", "plan", "--data", str(data))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(copy.read_bytes(), STATUSLINE.read_bytes())

    def test_set_with_data_leaves_an_identical_copy_alone(self) -> None:
        data = Path(self.temp.name) / "data"
        data.mkdir()
        copy = data / "statusline.sh"
        copy.write_bytes(STATUSLINE.read_bytes())
        old = time.time() - 3600
        os.utime(copy, (old, old))
        self.assertEqual(self.set_state("--pack", "dev", "--stage", "plan", "--data", str(data)).returncode, 0)
        self.assertEqual(copy.stat().st_mtime, old)

    def test_set_with_data_never_creates_a_copy_or_fails_on_one(self) -> None:
        data = Path(self.temp.name) / "data"
        cases = {"missing folder": None, "empty folder": data, "data is a file": Path(self.temp.name) / "file"}
        (Path(self.temp.name) / "file").write_text("x", encoding="utf-8")
        for name, folder in cases.items():
            with self.subTest(name):
                if folder == data:
                    data.mkdir()
                target = folder or data
                result = self.set_state("--pack", "dev", "--stage", "plan", "--data", str(target))
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertTrue(self.state_file().exists())
        self.assertFalse((data / "statusline.sh").exists())
        self.assertEqual((Path(self.temp.name) / "file").read_text(encoding="utf-8"), "x")

    @unittest.skipIf(os.name == "nt" or os.geteuid() == 0, "needs POSIX permissions and a non-root user")
    def test_set_with_data_keeps_an_old_copy_it_cannot_replace(self) -> None:
        data = self.root / "data"
        data.mkdir()
        (data / "statusline.sh").write_text("old\n", encoding="utf-8")
        data.chmod(0o555)
        try:
            result = self.set_state("--pack", "dev", "--stage", "plan", "--data", str(data))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual((data / "statusline.sh").read_text(encoding="utf-8"), "old\n")
        finally:
            data.chmod(0o755)

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_set_with_data_does_not_follow_a_symlinked_copy(self) -> None:
        data = Path(self.temp.name) / "data"
        data.mkdir()
        outside = Path(self.temp.name) / "outside.sh"
        outside.write_text("# not ours\n", encoding="utf-8")
        (data / "statusline.sh").symlink_to(outside)
        self.assertEqual(self.set_state("--pack", "dev", "--stage", "plan", "--data", str(data)).returncode, 0)
        self.assertEqual(outside.read_text(encoding="utf-8"), "# not ours\n")
        self.assertTrue((data / "statusline.sh").is_symlink())

    def test_clear_accepts_and_ignores_data(self) -> None:
        self.set_state("--pack", "dev", "--stage", "plan")
        result = self.run_state("clear", "--session", SESSION, "--pack", "dev", "--data", "x")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(self.state_file().exists())
        self.assertFalse((self.root / "x").exists())

    def test_parallel_sets_in_one_session_all_succeed(self) -> None:
        processes = [
            subprocess.Popen([NODE, str(STATE), "set", "--session", SESSION, "--pack", "dev", "--stage", "build",
                              "--note", str(n), "--project", str(self.root)],
                             env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            for n in range(12)
        ]
        self.assertEqual([process.wait() for process in processes], [0] * 12)
        names = sorted(p.name for p in self.state_file().parent.iterdir())
        self.assertEqual(names, [f"{SESSION}.json", f"{SESSION}.line"])

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_symlinked_state_folders_are_refused(self) -> None:
        outside = Path(self.temp.name) / "outside"
        outside.mkdir()
        victim = outside / "old.json"
        victim.write_text("{}", encoding="utf-8")
        old = time.time() - 30 * 24 * 3600
        os.utime(victim, (old, old))
        for link in (self.root / ".nexus", self.root / ".nexus" / ".local" / "state"):
            with self.subTest(link=link):
                nexus = self.root / ".nexus"
                if nexus.is_symlink():
                    nexus.unlink()
                shutil.rmtree(nexus, ignore_errors=True)
                link.parent.mkdir(parents=True, exist_ok=True)
                link.symlink_to(outside, target_is_directory=True)
                result = self.set_state("--pack", "dev", "--stage", "plan")
                self.assertEqual(result.returncode, 1)
                self.assertIn("not a real folder", result.stderr)
                self.assertEqual(sorted(p.name for p in outside.iterdir()), ["old.json"])

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_gitignore_symlink_is_not_followed(self) -> None:
        target = Path(self.temp.name) / "planted"
        local = self.root / ".nexus" / ".local"
        local.mkdir(parents=True)
        (local / ".gitignore").symlink_to(target)
        self.assertEqual(self.set_state("--pack", "dev", "--stage", "plan").returncode, 0)
        self.assertFalse(target.exists())

    def test_prune_removes_only_old_state_files(self) -> None:
        self.set_state("--pack", "dev", "--stage", "plan")
        folder = self.state_file().parent
        old = time.time() - 30 * 24 * 3600
        for name in ("aaa.json", "aaa.line", "keep.txt"):
            (folder / name).write_text("x", encoding="utf-8")
            os.utime(folder / name, (old, old))
        self.set_state("--pack", "dev", "--stage", "plan")
        self.assertEqual(sorted(p.name for p in folder.iterdir()),
                         sorted(["keep.txt", f"{SESSION}.json", f"{SESSION}.line"]))

    def test_list_shows_sessions_newest_first(self) -> None:
        self.run_state("set", "--session", "older", "--pack", "dev", "--stage", "plan")
        time.sleep(1.1)
        self.set_state("--pack", "blog", "--stage", "draft")
        rows = [json.loads(line) for line in self.run_state("list").stdout.splitlines()]
        self.assertEqual([row["session"] for row in rows], [SESSION, "older"])


class LiveSessionTest(StateTestCase):
    """CLAUDE_CODE_SESSION_ID, when set and valid, wins over --session (a stale id after resume or fork)."""

    def with_live(self, value: str = LIVE_SESSION) -> None:
        self.env["CLAUDE_CODE_SESSION_ID"] = value

    def test_list_marks_the_row_of_the_live_session(self) -> None:
        self.run_state("set", "--session", SESSION, "--pack", "dev", "--stage", "plan")
        self.with_live()
        self.set_state("--pack", "dev", "--stage", "build")
        rows = [json.loads(line) for line in self.run_state("list").stdout.splitlines()]
        marks = {row["session"]: row.get("this_session", False) for row in rows}
        self.assertEqual(marks, {LIVE_SESSION: True, SESSION: False})

    def test_list_marks_nothing_without_a_valid_live_id(self) -> None:
        self.set_state("--pack", "dev", "--stage", "plan")
        for value in (None, "../escape"):
            with self.subTest(value=value):
                if value is None:
                    self.env.pop("CLAUDE_CODE_SESSION_ID", None)
                else:
                    self.with_live(value)
                rows = [json.loads(line) for line in self.run_state("list").stdout.splitlines()]
                self.assertTrue(rows)
                self.assertFalse(any(row.get("this_session") for row in rows))

    def test_live_id_wins_over_a_stale_session_argument(self) -> None:
        self.with_live()
        result = self.set_state("--pack", "dev", "--stage", "plan")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(self.state_file(session=LIVE_SESSION).exists())
        self.assertTrue(self.state_file("line", session=LIVE_SESSION).exists())
        self.assertFalse(self.state_file().exists())
        self.assertEqual(result.stdout, "")

    def test_live_id_alone_works_without_the_session_argument(self) -> None:
        self.with_live()
        result = self.run_state("set", "--pack", "dev", "--stage", "plan")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(self.state_file(session=LIVE_SESSION).exists())

    def test_live_id_wins_over_an_unfilled_placeholder(self) -> None:
        self.with_live()
        result = self.run_state("set", "--session", "${CLAUDE_SESSION_ID}", "--pack", "dev", "--stage", "plan")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(self.state_file(session=LIVE_SESSION).exists())

    def test_invalid_live_id_falls_back_to_the_session_argument(self) -> None:
        for bad in ("../escape", "has space", "x" * 129):
            with self.subTest(live=bad):
                self.with_live(bad)
                result = self.set_state("--pack", "dev", "--stage", "plan")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertTrue(self.state_file().exists())
                self.state_file().unlink()
                self.state_file("line").unlink()

    def test_invalid_live_id_without_the_argument_is_a_usage_error(self) -> None:
        self.with_live("../escape")
        self.assertEqual(self.run_state("set", "--pack", "dev", "--stage", "plan").returncode, 2)

    def test_no_live_id_and_no_argument_is_a_usage_error(self) -> None:
        for command in (("set", "--pack", "dev", "--stage", "plan"), ("clear",), ("show",)):
            with self.subTest(command=command):
                result = self.run_state(*command)
                self.assertEqual(result.returncode, 2)
                self.assertIn("needs --session", result.stderr)

    def test_live_id_is_not_a_substitute_for_the_other_required_flags(self) -> None:
        self.with_live()
        result = self.run_state("set", "--pack", "dev")
        self.assertEqual(result.returncode, 2)
        self.assertIn("needs --stage", result.stderr)

    def test_clear_uses_the_live_id(self) -> None:
        self.with_live()
        self.set_state("--pack", "dev", "--stage", "plan")
        self.assertTrue(self.state_file(session=LIVE_SESSION).exists())
        result = self.run_state("clear", "--session", SESSION, "--pack", "dev")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(self.state_file(session=LIVE_SESSION).exists())
        self.assertFalse(self.state_file("line", session=LIVE_SESSION).exists())

    def test_clear_without_the_argument_uses_the_live_id(self) -> None:
        self.with_live()
        self.run_state("set", "--pack", "dev", "--stage", "plan")
        self.assertEqual(self.run_state("clear").returncode, 0)
        self.assertFalse(self.state_file(session=LIVE_SESSION).exists())

    def test_show_uses_the_live_id_and_says_where_it_came_from(self) -> None:
        self.with_live()
        self.set_state("--pack", "dev", "--stage", "plan", "--title", "T")
        shown = json.loads(self.run_state("show", "--session", SESSION).stdout)
        self.assertEqual((shown["pack"], shown["title"]), ("dev", "T"))
        self.assertEqual((shown["session_from"], shown["session_given"]), ("env", SESSION))

    def test_show_does_not_flag_a_matching_or_absent_argument(self) -> None:
        self.with_live()
        self.run_state("set", "--pack", "dev", "--stage", "plan")
        for args in (("--session", LIVE_SESSION), ()):
            with self.subTest(args=args):
                shown = json.loads(self.run_state("show", *args).stdout)
                self.assertNotIn("session_from", shown)
                self.assertNotIn("session_given", shown)

    def test_show_with_the_argument_alone_is_unchanged(self) -> None:
        self.set_state("--pack", "dev", "--stage", "plan")
        shown = json.loads(self.run_state("show", "--session", SESSION).stdout)
        self.assertEqual(shown["pack"], "dev")
        self.assertNotIn("session_from", shown)

    def test_status_line_finds_the_state_written_under_the_live_id(self) -> None:
        self.with_live()
        self.set_state("--pack", "dev", "--stage", "build", "--title", "Live")
        self.assertIn("Live", self.statusline(session=LIVE_SESSION))
        self.assertEqual(self.statusline(session=SESSION), "")


class StatuslineTest(StateTestCase):
    def test_line_for_this_session(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--title", "Add retries", "--done", "2", "--total", "5",
                       "--unit", "slices", "--checks", "pass")
        self.assertEqual(self.statusline(), "🧭 DEV · BUILD · Add retries · 2/5 slices · ✅\n")
        self.assertEqual(self.statusline(icons="nerd"),
                         f"{NERD_LEAD} DEV · BUILD · Add retries · 2/5 slices · {NERD_PASS}\n")

    def test_line_file_has_a_value_per_part(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--title", "Add retries", "--done", "2", "--total", "5",
                       "--unit", "slices", "--checks", "running", "--note", "slow  test")
        values = self.state_file("line").read_text(encoding="utf-8").split("\n")[1:8]
        self.assertEqual(values, ["main", "running", "DEV", "BUILD", "Add retries", "2/5 slices", "slow test"])

    def test_note_comes_after_the_check_result(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--checks", "fail", "--note", "flaky test")
        self.assertEqual(self.statusline(), "🧭 DEV · BUILD · ❌ · flaky test\n")

    def test_each_part_has_its_own_color(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--title", "Add retries", "--done", "2", "--total", "5",
                       "--unit", "slices", "--checks", "pass", "--note", "flaky test")
        parts = [f"{VIOLET}🧭 DEV{RESET}", f"{SKY}BUILD{RESET}", f"{GRAY}Add retries{RESET}",
                 f"{AMBER}2/5 slices{RESET}", f"\x1b[38;5;114m✅{RESET}", f"{DIM}flaky test{RESET}"]
        self.assertEqual(self.statusline(color=True), SEP.join(parts) + "\n")

    def test_check_glyph_color_follows_the_result_in_the_nerd_set(self) -> None:
        marks = {"pass": ("114", NERD_PASS), "fail": ("203", "\U000F0156"), "running": ("221", "\U000F051F")}
        for checks, (code, glyph) in marks.items():
            with self.subTest(checks=checks):
                self.set_state("--pack", "dev", "--stage", "build", "--checks", checks)
                expected = SEP.join([f"{VIOLET}{NERD_LEAD} DEV{RESET}", f"{SKY}BUILD{RESET}",
                                     f"\x1b[38;5;{code}m{glyph}{RESET}"])
                self.assertEqual(self.statusline(icons="nerd", color=True), expected + "\n")

    def test_no_color_removes_every_escape_sequence(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--title", "T", "--checks", "pass", "--note", "n")
        for icons in ("emoji", "nerd"):
            with self.subTest(icons=icons):
                self.assertNotIn("\x1b", self.statusline(icons=icons))
        self.assertIn("\x1b", self.statusline(color=True))

    def test_empty_no_color_still_colors(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build")
        payload = json.dumps({"session_id": SESSION})
        result = subprocess.run(["sh", str(STATUSLINE), str(self.root)], input=payload, capture_output=True,
                                text=True, env={**self.color_env(True), "NO_COLOR": ""}, check=False)
        self.assertEqual(result.stdout, SEP.join([f"{VIOLET}🧭 DEV{RESET}", f"{SKY}BUILD{RESET}"]) + "\n")

    def test_data_with_percent_signs_is_printed_as_is(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build", "--title", "100%s %d done", "--note", "50% %n")
        self.assertEqual(self.statusline(), "🧭 DEV · BUILD · 100%s %d done · 50% %n\n")
        colored = SEP.join([f"{VIOLET}🧭 DEV{RESET}", f"{SKY}BUILD{RESET}", f"{GRAY}100%s %d done{RESET}",
                            f"{DIM}50% %n{RESET}"])
        self.assertEqual(self.statusline(color=True), colored + "\n")

    def test_line_file_in_the_older_five_line_format_prints_nothing(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build")
        line = self.state_file("line")
        line.write_text(f"{int(time.time()) + 600}\nmain\npass\nDEV · BUILD · Old text\n\n", encoding="utf-8")
        self.assertEqual(self.statusline(), "")
        self.assertEqual(self.statusline(color=True), "")

    def test_nothing_for_other_session_stale_or_other_branch(self) -> None:
        self.set_state("--pack", "dev", "--stage", "build")
        self.assertEqual(self.statusline("another-session"), "")
        line = self.state_file("line")
        rest = line.read_text(encoding="utf-8").split("\n", 2)[2]
        line.write_text(f"{int(time.time()) - 1}\nmain\n{rest}", encoding="utf-8")
        self.assertEqual(self.statusline(), "")
        line.write_text(f"{int(time.time()) + 600}\nfeature/other\n{rest}", encoding="utf-8")
        self.assertEqual(self.statusline(), "")

    def test_bad_input_prints_nothing(self) -> None:
        for stdin in ("not json", "", json.dumps({"session_id": "../x"}), json.dumps({"session_id": ".hidden"})):
            with self.subTest(stdin=stdin):
                result = subprocess.run(["sh", str(STATUSLINE), str(self.root)], input=stdin,
                                        capture_output=True, text=True, check=False)
                self.assertEqual((result.returncode, result.stdout), (0, ""))


class InstallTest(StateTestCase):
    def settings(self, name: str) -> Path:
        return self.root / ".claude" / name

    def write(self, path: Path, data: dict) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=4) + "\n", encoding="utf-8")

    def render(self, command: str) -> str:
        payload = json.dumps({"session_id": SESSION})
        result = subprocess.run(["sh", "-c", command], input=payload, capture_output=True, text=True,
                                cwd=self.root, env=self.color_env(False), check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def installed_command(self) -> str:
        return json.loads(self.settings("settings.local.json").read_text())["statusLine"]["command"]

    def test_installed_command_runs_wrapped_line_then_nexus_line(self) -> None:
        wrapped = "read -r json; case $json in *session_id*) echo first;; esac\necho second; exit 0"
        self.write(self.settings("settings.json"), {"statusLine": {"type": "command", "command": wrapped}})
        self.assertEqual(self.run_state("install-statusline").returncode, 0)
        self.set_state("--pack", "dev", "--stage", "plan")
        self.assertEqual(self.render(self.installed_command()), "first\nsecond\n🧭 DEV · PLAN\n")

    def test_icons_follow_a_wrapped_status_line_that_uses_nerd_font(self) -> None:
        script = self.home / "line.sh"
        script.write_text(f"echo '{NERD_LEAD} mine'\n", encoding="utf-8")
        self.write(self.settings("settings.json"), {"statusLine": {"type": "command", "command": f"sh {script}"}})
        dry = json.loads(self.run_state("install-statusline", "--dry-run").stdout)
        self.assertEqual((dry["icons"], dry["suggested_icons"]), ("nerd", "nerd"))
        self.run_state("install-statusline", "--icons", "emoji")
        self.assertIn("nexus_icons='emoji'", self.installed_command())
        changed = json.loads(self.run_state("install-statusline", "--icons", "nerd").stdout)
        self.assertEqual((changed["action"], changed["was"]), ("icons-changed", "emoji"))
        self.set_state("--pack", "dev", "--stage", "plan")
        self.assertEqual(self.render(self.installed_command()), f"{NERD_LEAD} mine\n{NERD_LEAD} DEV · PLAN\n")
        self.assertEqual(self.run_state("install-statusline", "--icons", "fancy").returncode, 2)

    def test_wrapped_line_still_shows_without_the_script(self) -> None:
        self.write(self.settings("settings.json"), {"statusLine": {"type": "command", "command": "echo mine"}})
        self.run_state("install-statusline")
        broken = self.installed_command().replace("statusline.sh", "missing.sh")
        self.assertEqual(self.render(broken), "mine\n")

    def test_install_uses_the_project_option(self) -> None:
        sub = self.root / "sub"
        sub.mkdir()
        result = self.run_state("install-statusline", project=sub)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((sub / ".claude" / "settings.local.json").exists())
        self.assertFalse(self.settings("settings.local.json").exists())

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_symlinked_settings_file_stays_a_symlink(self) -> None:
        real = self.root / "dot" / "real.json"
        self.write(real, {"theme": "dark"})
        self.settings("x").parent.mkdir(parents=True)
        self.settings("settings.local.json").symlink_to(real)
        dry = json.loads(self.run_state("install-statusline", "--dry-run").stdout)
        self.assertEqual((dry["settings_target"], dry["outside_project"]), (str(real.resolve()), False))
        self.run_state("install-statusline")
        self.assertTrue(self.settings("settings.local.json").is_symlink())
        self.assertIn("statusLine", json.loads(real.read_text()))

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_settings_outside_the_project_need_allow_outside(self) -> None:
        outside = Path(self.temp.name) / "outside"
        cases = {
            "file link": lambda: self.settings("settings.local.json").symlink_to(outside / "settings.local.json"),
            "folder link": lambda: (self.root / ".claude").symlink_to(outside, target_is_directory=True),
        }
        for name, make_link in cases.items():
            with self.subTest(name):
                shutil.rmtree(outside, ignore_errors=True)
                claude = self.root / ".claude"
                if claude.is_symlink():
                    claude.unlink()
                shutil.rmtree(claude, ignore_errors=True)
                outside.mkdir()
                (outside / "settings.local.json").write_text('{"theme": "dark"}\n', encoding="utf-8")
                if name == "file link":
                    claude.mkdir()
                make_link()
                dry = json.loads(self.run_state("install-statusline", "--dry-run").stdout)
                self.assertTrue(dry["outside_project"])
                refused = self.run_state("install-statusline")
                self.assertEqual(refused.returncode, 1)
                self.assertIn("--allow-outside", refused.stderr)
                self.assertEqual((outside / "settings.local.json").read_text(), '{"theme": "dark"}\n')
                self.assertEqual(self.run_state("install-statusline", "--allow-outside").returncode, 0)
                self.assertIn("statusLine", json.loads((outside / "settings.local.json").read_text()))

    def test_install_wraps_project_status_line_and_uninstall_restores(self) -> None:
        other = {"type": "command", "command": "other-statusline", "refreshInterval": 10}
        self.write(self.settings("settings.json"), {"statusLine": other})
        self.write(self.settings("settings.local.json"), {"permissions": {"allow": []}})
        dry = self.run_state("install-statusline", "--dry-run")
        self.assertEqual(dry.returncode, 0, dry.stderr)
        self.assertNotIn("statusLine", json.loads(self.settings("settings.local.json").read_text()))
        self.assertEqual(self.run_state("install-statusline").returncode, 0)
        local = json.loads(self.settings("settings.local.json").read_text())
        self.assertEqual(list(local), ["permissions", "statusLine"])
        self.assertIn("other-statusline", local["statusLine"]["command"])
        self.assertEqual(local["statusLine"]["refreshInterval"], 10)
        self.assertIn('    "permissions"', self.settings("settings.local.json").read_text())
        self.assertFalse((self.root / ".nexus").exists())
        self.assertEqual(json.loads(self.run_state("install-statusline").stdout)["action"], "already-installed")
        self.assertEqual(self.run_state("uninstall-statusline").returncode, 0)
        self.assertNotIn("statusLine", json.loads(self.settings("settings.local.json").read_text()))

    def test_uninstall_puts_back_a_local_status_line(self) -> None:
        mine = {"type": "command", "command": "my-line", "padding": 1}
        self.write(self.settings("settings.local.json"), {"statusLine": mine})
        self.run_state("install-statusline")
        self.run_state("uninstall-statusline")
        self.assertEqual(json.loads(self.settings("settings.local.json").read_text())["statusLine"], mine)

    def test_data_folder_gets_a_copy_the_command_points_at(self) -> None:
        data = Path(self.temp.name) / "plugin-data" / "nexus"
        result = self.run_state("install-statusline", "--data", str(data))
        self.assertEqual(result.returncode, 0, result.stderr)
        copy = data / "statusline.sh"
        self.assertEqual(copy.read_bytes(), STATUSLINE.read_bytes())
        self.assertEqual(json.loads(result.stdout)["statusline_copy"], str(copy))
        command = self.installed_command()
        self.assertIn(f"S='{copy}'", command)
        self.assertNotIn(str(STATUSLINE), command)
        self.set_state("--pack", "dev", "--stage", "plan")
        self.assertEqual(self.render(command), "🧭 DEV · PLAN\n")

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_install_replaces_a_symlinked_copy_without_following_it(self) -> None:
        data = Path(self.temp.name) / "data"
        data.mkdir()
        outside = Path(self.temp.name) / "outside.sh"
        outside.write_text("# not ours\n", encoding="utf-8")
        copy = data / "statusline.sh"
        copy.symlink_to(outside)
        self.assertEqual(self.run_state("install-statusline", "--data", str(data)).returncode, 0)
        self.assertEqual(outside.read_text(encoding="utf-8"), "# not ours\n")
        self.assertFalse(copy.is_symlink())
        self.assertEqual(copy.read_bytes(), STATUSLINE.read_bytes())

    def test_empty_data_points_at_the_skill_script(self) -> None:
        result = self.run_state("install-statusline", "--data", "")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"S='{STATUSLINE}'", self.installed_command())
        self.assertNotIn("statusline_copy", json.loads(result.stdout))
        self.assertFalse((self.root / "statusline.sh").exists())

    def test_dry_run_with_data_copies_nothing(self) -> None:
        data = Path(self.temp.name) / "plugin-data"
        result = self.run_state("install-statusline", "--data", str(data), "--dry-run")
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertIn(f"S='{data / 'statusline.sh'}'", report["statusLine"]["command"])
        self.assertFalse(data.exists())
        self.assertFalse(self.settings("settings.local.json").exists())

    def test_broken_settings_file_is_not_written(self) -> None:
        self.settings("settings.local.json").parent.mkdir(parents=True)
        self.settings("settings.local.json").write_text("{ broken", encoding="utf-8")
        result = self.run_state("install-statusline")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.settings("settings.local.json").read_text(), "{ broken")


class AttributionTest(StateTestCase):
    """The `attribution` command: reads and writes only the `attribution` key of a project settings file."""

    def settings(self, name: str = "settings.local.json") -> Path:
        return self.root / ".claude" / name

    def write(self, path: Path, data: dict) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=4) + "\n", encoding="utf-8")

    def read(self, name: str = "settings.local.json") -> dict:
        return json.loads(self.settings(name).read_text(encoding="utf-8"))

    def attribution(self, *args: str) -> subprocess.CompletedProcess:
        return self.run_state("attribution", *args)

    def attribution_json(self, *args: str) -> dict:
        result = self.attribution(*args)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_without_a_mode_it_reports_each_file(self) -> None:
        self.write(self.home / ".claude" / "settings.json", {"attribution": False, "theme": "dark"})
        self.write(self.settings("settings.json"), {"attribution": {"pr": "Drafted with help"}})
        result = self.attribution()
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = json.loads(result.stdout)
        self.assertEqual(shown["action"], "show")
        self.assertEqual(shown["current"], {"local": None, "project": {"pr": "Drafted with help"}, "user": False})
        self.assertEqual(shown["legacy"], {"local": None, "project": None, "user": None})
        self.assertFalse(self.settings().exists())

    def test_the_deprecated_setting_is_reported_too(self) -> None:
        self.write(self.settings(), {"includeCoAuthoredBy": False})
        shown = self.attribution_json()
        self.assertEqual(shown["current"]["local"], None)
        self.assertEqual(shown["legacy"]["local"], False)

    def test_off_writes_empty_texts_and_keeps_other_keys(self) -> None:
        self.write(self.settings(), {"permissions": {"allow": []}})
        result = self.attribution("--mode", "off")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.read(), {"permissions": {"allow": []},
                                       "attribution": {"commit": "", "pr": "", "sessionUrl": False}})
        self.assertIn('    "permissions"', self.settings().read_text())
        self.assertEqual(json.loads(result.stdout)["action"], "set")

    def test_custom_writes_only_the_texts_given(self) -> None:
        result = self.attribution("--mode", "custom", "--pr", "Drafted with AI help", "--scope", "project")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.read("settings.json"), {"attribution": {"pr": "Drafted with AI help"}})
        self.assertFalse(self.settings().exists())

    def test_custom_needs_a_text_and_texts_need_custom(self) -> None:
        self.assertEqual(self.attribution("--mode", "custom").returncode, 2)
        self.assertEqual(self.attribution("--mode", "off", "--commit", "x").returncode, 2)
        self.assertEqual(self.attribution("--mode", "loud").returncode, 2)
        self.assertEqual(self.attribution("--mode", "off", "--scope", "user").returncode, 2)
        self.assertEqual(self.attribution("--commit", "x").returncode, 2)
        self.assertFalse(self.settings().exists())

    def test_an_empty_custom_text_is_written_as_given(self) -> None:
        self.attribution_json("--mode", "custom", "--commit", "")
        self.assertEqual(self.read(), {"attribution": {"commit": ""}})

    def test_default_removes_the_key(self) -> None:
        self.write(self.settings(), {"attribution": False, "theme": "dark"})
        self.assertEqual(self.attribution_json("--mode", "default")["action"], "remove")
        self.assertEqual(self.read(), {"theme": "dark"})
        self.assertEqual(self.attribution_json("--mode", "default")["action"], "unchanged")

    def test_default_removes_a_null_key(self) -> None:
        self.write(self.settings(), {"attribution": None, "theme": "dark"})
        self.assertEqual(self.attribution_json("--mode", "default")["action"], "remove")
        self.assertEqual(self.read(), {"theme": "dark"})

    def test_dry_run_writes_nothing(self) -> None:
        self.write(self.settings(), {"theme": "dark"})
        dry = self.attribution_json("--mode", "off", "--dry-run")
        self.assertTrue(dry["dry_run"])
        self.assertEqual(dry["attribution"], {"commit": "", "pr": "", "sessionUrl": False})
        self.assertEqual(self.read(), {"theme": "dark"})

    def test_a_settings_file_that_is_not_json_is_left_alone(self) -> None:
        self.settings().parent.mkdir(parents=True)
        self.settings().write_text("{ not json", encoding="utf-8")
        result = self.attribution("--mode", "off")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.settings().read_text(), "{ not json")

    def test_an_invalid_user_settings_file_stops_every_write(self) -> None:
        user = self.home / ".claude" / "settings.json"
        user.parent.mkdir(parents=True)
        user.write_text("{ not json", encoding="utf-8")
        result = self.attribution("--mode", "off")
        self.assertEqual(result.returncode, 1)
        self.assertIn("not valid JSON", result.stderr)
        self.assertFalse(self.settings().exists())

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_a_symlinked_claude_folder_inside_the_project_is_written_through(self) -> None:
        real = self.root / "dot"
        real.mkdir()
        (self.root / ".claude").symlink_to(real, target_is_directory=True)
        result = self.attribution_json("--mode", "off")
        self.assertEqual(result["settings_target"], str((real / "settings.local.json").resolve()))
        self.assertFalse(result["outside_project"])
        self.assertIn("attribution", json.loads((real / "settings.local.json").read_text()))

    @unittest.skipIf(os.name == "nt", "symlinks need extra rights on Windows")
    def test_settings_outside_the_project_need_allow_outside(self) -> None:
        outside = Path(self.temp.name) / "outside"
        outside.mkdir()
        (outside / "settings.json").write_text('{"theme": "dark"}\n', encoding="utf-8")
        self.settings().parent.mkdir(parents=True)
        self.settings().symlink_to(outside / "settings.json")
        refused = self.attribution("--mode", "off")
        self.assertEqual(refused.returncode, 1)
        self.assertIn("--allow-outside", refused.stderr)
        self.assertEqual((outside / "settings.json").read_text(), '{"theme": "dark"}\n')
        self.assertEqual(self.attribution("--mode", "off", "--allow-outside").returncode, 0)
        self.assertTrue(self.settings().is_symlink())
        self.assertIn("attribution", json.loads((outside / "settings.json").read_text()))


if __name__ == "__main__":
    unittest.main()

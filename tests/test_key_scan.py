"""scripts/key-scan in the dev skill finds key formats in staged added lines."""

import hashlib
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "skills" / "nexus-dev" / "scripts" / "key-scan"


def token(seed, length, alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"):
    """A key-shaped body built at run time, so no literal key sits in the repo."""
    digest = hashlib.sha256(seed.encode()).digest() * 4
    return "".join(alphabet[b % len(alphabet)] for b in digest[:length])


def keys():
    return {
        "anthropic": "sk-" + "ant-api03-" + token("a", 40).lower(),
        "openai legacy": "sk-" + token("b", 48),
        "openai project": "sk-" + "proj-" + "Ab-" + token("h", 12) + "_" + token("i", 30),
        "openai service account": "sk-" + "svcacct-" + "Ab_cDe-" + token("j", 40),
        "openai admin": "sk-" + "admin-" + token("k", 8) + "-" + token("l", 30),
        "github token": "gh" + "p_" + token("c", 36),
        "github pat": "github" + "_pat_" + token("d", 60),
        "aws access key": "AK" + "IA" + token("e", 16),
        "slack": "xo" + "xb-" + token("f", 24),
        "google": "AI" + "za" + token("g", 35),
        "rsa private key": "-----BEGIN RSA " + "PRIVATE KEY-----",
        "pgp private key": "-----BEGIN PGP " + "PRIVATE KEY BLOCK-----",
    }


class KeyScanTest(unittest.TestCase):
    def setUp(self):
        self.repo = tempfile.mkdtemp()
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env = {**env, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}
        self.git("init", "-q")

    def tearDown(self):
        shutil.rmtree(self.repo)

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, env=self.env, check=True, capture_output=True)

    def stage(self, name, text):
        Path(self.repo, name).write_text(text, encoding="utf-8")
        self.git("add", name)

    def scan(self, cwd=None):
        return subprocess.run(["sh", str(SCRIPT)], cwd=cwd or self.repo, env=self.env,
                              capture_output=True, text=True)

    def test_each_key_format_is_found_with_file_and_line_and_masked(self):
        for name, key in keys().items():
            with self.subTest(key=name):
                self.stage("conf.txt", "first line\nvalue = " + key + "\n")
                result = self.scan()
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn("conf.txt:2:", result.stdout)
                if len(key) > 12:
                    self.assertNotIn(key, result.stdout)

    def test_clean_staged_lines_pass(self):
        self.stage("names.txt", "\n".join([
            "task-list-item-checkbox-container-wrapper",
            "risk-assessment-for-the-checkout-flow.md",
            "desk-reservation-service-timeout-config-v2",
            "the sk-ant- prefix and AKIA are documented here",
            "-----BEGIN PUBLIC KEY-----",
        ]) + "\n")
        result = self.scan()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_only_added_lines_count(self):
        key = keys()["aws access key"]
        self.stage("old.txt", "value = " + key + "\n")
        self.git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "base")
        self.stage("new.txt", "clean\n")
        self.assertEqual(self.scan().returncode, 0)

    def test_colour_settings_do_not_hide_a_key(self):
        self.git("config", "color.diff", "always")
        self.git("config", "color.ui", "always")
        self.stage("conf.txt", "value = " + keys()["github token"] + "\n")
        self.assertEqual(self.scan().returncode, 1)

    def test_a_line_starting_with_plus_signs_is_scanned(self):
        self.stage("conf.txt", "++ " + keys()["aws access key"] + "\n")
        result = self.scan()
        self.assertEqual(result.returncode, 1)
        self.assertIn("conf.txt:1:", result.stdout)

    def test_a_scan_from_a_subfolder_covers_the_whole_change(self):
        self.git("config", "diff.relative", "true")
        Path(self.repo, "sub").mkdir()
        self.stage("sub/clean.txt", "clean\n")
        self.stage("top.txt", "value = " + keys()["github token"] + "\n")
        result = self.scan(cwd=str(Path(self.repo, "sub")))
        self.assertEqual(result.returncode, 1)
        self.assertTrue(result.stdout.startswith("top.txt:1: "), result.stdout)

    def test_paths_print_as_written_whatever_the_prefix_setting(self):
        self.git("config", "diff.mnemonicPrefix", "true")
        self.stage("t\u00e9st.txt", "value = " + keys()["aws access key"] + "\n")
        result = self.scan()
        self.assertEqual(result.returncode, 1)
        self.assertTrue(result.stdout.startswith("t\u00e9st.txt:1: "), result.stdout)

    def test_a_file_git_treats_as_binary_is_still_scanned(self):
        self.stage(".gitattributes", "*.dat -diff\n")
        self.stage("blob.dat", "value = " + keys()["github token"] + "\n")
        result = self.scan()
        self.assertEqual(result.returncode, 1)
        self.assertTrue(result.stdout.startswith("blob.dat:1: "), repr(result.stdout))

    def test_a_textconv_filter_does_not_hide_a_key(self):
        self.stage(".gitattributes", "*.cfg diff=hide\n")
        self.git("config", "diff.hide.textconv", "true")
        self.stage("app.cfg", "value = " + keys()["aws access key"] + "\n")
        self.assertEqual(self.scan().returncode, 1)

    def test_a_line_with_a_nul_byte_is_scanned(self):
        Path(self.repo, "raw.bin").write_bytes(b"\x00\x01 value = " + keys()["aws access key"].encode() + b"\n")
        self.git("add", "raw.bin")
        result = self.scan()
        self.assertEqual(result.returncode, 1)
        self.assertTrue(result.stdout.startswith("raw.bin:1: "), repr(result.stdout))

    def utf8_scan(self):
        try:
            found = subprocess.run(["locale", "-a"], capture_output=True, text=True).stdout.split()
        except FileNotFoundError:
            found = []
        if not {"en_US.UTF-8", "en_US.utf8"} & set(found):
            self.skipTest("the en_US.UTF-8 locale is not installed, so the locale case cannot be shown")
        env = {**self.env, "LC_ALL": "en_US.UTF-8", "LANG": "en_US.UTF-8"}
        return subprocess.run(["sh", str(SCRIPT)], cwd=self.repo, env=env, capture_output=True, text=True,
                              errors="replace")

    def test_a_binary_file_passes_in_a_utf8_locale(self):
        Path(self.repo, "image.png").write_bytes(bytes(range(256)) * 4)
        self.git("add", "image.png")
        result = self.utf8_scan()
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_a_key_after_an_invalid_byte_is_found_in_a_utf8_locale(self):
        Path(self.repo, "latin1.txt").write_bytes(b"caf\xe9 \xff" + keys()["aws access key"].encode() + b"\n")
        self.git("add", "latin1.txt")
        result = self.utf8_scan()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertTrue(result.stdout.startswith("latin1.txt:1: "), repr(result.stdout))

    def test_a_path_with_a_space_prints_clean(self):
        self.stage("my file.txt", "clean\nvalue = " + keys()["aws access key"] + "\n")
        result = self.scan()
        self.assertEqual(result.returncode, 1)
        self.assertTrue(result.stdout.startswith("my file.txt:2: "), repr(result.stdout))

    def test_a_key_shaped_path_alone_is_not_a_hit(self):
        Path(self.repo, "cred").mkdir()
        self.stage("cred/" + keys()["aws access key"] + ".json", "{}\n")
        result = self.scan()
        self.assertEqual(result.returncode, 0, result.stdout)

    def test_a_failed_diff_is_exit_2(self):
        outside = tempfile.mkdtemp()
        try:
            self.assertEqual(self.scan(cwd=outside).returncode, 2)
        finally:
            shutil.rmtree(outside)


if __name__ == "__main__":
    unittest.main()

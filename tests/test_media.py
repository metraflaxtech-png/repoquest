"""The small unit suite is dependency-free. Opt in to a real headless render."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills/repoquest/scripts"
spec = importlib.util.spec_from_file_location("rq_export_media", SCRIPTS / "export_media.py")
media = importlib.util.module_from_spec(spec)
spec.loader.exec_module(media)


class MediaTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name)
        self.html = self.folder / "world.html"
        self.html.write_text("test input", encoding="utf-8")

    def test_encoders_selected_and_bounds_checked(self):
        args, files, out = media.options([str(self.html), "--webm", str(self.folder / "a.webm")])
        self.assertEqual(files, [self.html])
        self.assertEqual((args.width, args.seconds, args.fps), (400, 12, 12))
        self.assertEqual(set(out), {"webm"})
        for invalid in [["--width", "321"], ["--fps", "31"], ["--seconds", "0"]]:
            with self.subTest(invalid=invalid), self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                media.options([str(self.html), "--gif", str(self.folder / "a.gif")] + invalid)

    def test_reject_unrelated_paths_and_invalid_combinations(self):
        for flags in [[], ["--card", str(self.html)], ["--gif", str(self.folder/"a.png")],
                      ["--also", str(self.html), "--card", str(self.folder/"a.png")]]:
            with self.subTest(flags=flags), self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                media.options([str(self.html)] + flags)

    def test_existing_output_refused_without_launching_browser(self):
        dest = self.folder / "card.png"
        dest.write_bytes(b"old output")
        with patch.object(media, "capture") as browser, self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
            media.run([str(self.html), "--card", str(dest)])
        browser.assert_not_called()
        self.assertEqual(dest.read_bytes(), b"old output")

    def test_racing_output_is_never_overwritten(self):
        dest = self.folder / "card.png"
        def finish(args, files, frames, card, animated):
            card.write_bytes(b"staged")
            dest.write_bytes(b"arrived while rendering")
        with patch.object(media, "capture", side_effect=finish):
            with self.assertRaisesRegex(ValueError, "not replaced"):
                media.run([str(self.html), "--card", str(dest)])
        self.assertEqual(dest.read_bytes(), b"arrived while rendering")
        self.assertFalse(list(self.folder.glob(".repoquest-*")))

    def test_capture_failure_cleans_stage(self):
        dest = self.folder / "card.png"
        with patch.object(media, "capture", side_effect=ValueError("no browser")):
            with self.assertRaisesRegex(ValueError, "no browser"):
                media.run([str(self.html), "--card", str(dest)])
        self.assertFalse(dest.exists())
        self.assertFalse(list(self.folder.glob(".repoquest-*")))

    def test_cli_reports_absent_browser(self):
        try:
            from playwright.sync_api import sync_playwright  # noqa: F401
        except ImportError:
            self.skipTest("Playwright not installed")
        p = subprocess.run([sys.executable, str(SCRIPTS/"export_media.py"), str(self.html),
                            "--card", str(self.folder/"bad.png"), "--browser", str(self.folder/"missing")],
                           capture_output=True, text=True)
        self.assertEqual(p.returncode, 1)
        self.assertIn("Chromium executable not found", p.stderr)
        self.assertFalse((self.folder/"bad.png").exists())

    def test_no_non_png_frame(self):
        with self.assertRaises(ValueError):
            media.png_data("data:image/svg+xml;base64,iVBOR")
        with self.assertRaises(ValueError):
            media.png_data("data:image/png;base64,d29ybGQ=")

    @unittest.skipUnless(os.environ.get("REPOQUEST_TEST_MEDIA") == "1", "set REPOQUEST_TEST_MEDIA=1 for installed Chromium/FFmpeg")
    def test_actual_world_to_card_and_animation(self):
        src = self.folder / "src"
        src.mkdir()
        shutil.copyfile(SCRIPTS/"export_media.py", src/"export_media.py")
        world = self.folder/"scan.json"
        subprocess.run([sys.executable, str(SCRIPTS/"scan.py"), str(src), "-o", str(world)], check=True)
        self.html.unlink()
        subprocess.run([sys.executable, str(SCRIPTS/"build.py"), str(world), "-o", str(self.html)], check=True)
        outputs = ["--card", str(self.folder/"card.png"), "--gif", str(self.folder/"clip.gif"),
                   "--webm", str(self.folder/"clip.webm"), "--mp4", str(self.folder/"clip.mp4"),
                   "--webp", str(self.folder/"clip.webp")]
        cmd = [sys.executable, str(SCRIPTS/"export_media.py"), str(self.html), "--width", "320",
               "--seconds", "2", "--fps", "4"] + outputs
        if os.environ.get("REPOQUEST_SLICER"):
            cmd += ["--slicer", os.environ["REPOQUEST_SLICER"]]
        elif os.environ.get("REPOQUEST_CHROMIUM"):
            cmd += ["--browser", os.environ["REPOQUEST_CHROMIUM"]]
        subprocess.run(cmd, check=True)
        self.assertTrue((self.folder/"card.png").read_bytes().startswith(b"\x89PNG"))
        self.assertIn(b"ANIM", (self.folder/"clip.webp").read_bytes()[:64])
        for suffix in ["webm", "mp4", "gif"]:
            out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                          "format=duration:stream=codec_type,width", "-of", "json",
                                          str(self.folder/("clip."+suffix))])
            meta = json.loads(out)
            self.assertEqual(meta["streams"], [{"codec_type": "video", "width": 320}])
            self.assertAlmostEqual(float(meta["format"]["duration"]), 2, places=2)


if __name__ == "__main__":
    unittest.main()

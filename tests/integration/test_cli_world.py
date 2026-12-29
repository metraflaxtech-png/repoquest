"""Exercise the command a user runs; no third-party packages and no network."""
from html.parser import HTMLParser
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]


class WorldHTML(HTMLParser):
    """Pull the actual mount payload out of the built document."""

    def __init__(self):
        super().__init__()
        self.payload = []
        self.capturing = False
        self.payloads = 0
        self.resources = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "script" and a.get("id") == "repoquest-data":
            self.capturing = True
            self.payloads += 1
        if tag in ("script", "img", "iframe", "video", "audio", "source", "link"):
            addr = a.get("src") or a.get("href")
            if addr and not addr.startswith(("data:", "blob:", "#")):
                self.resources.append(addr)

    def handle_data(self, data):
        if self.capturing:
            self.payload.append(data)

    def handle_endtag(self, tag):
        if tag == "script":
            self.capturing = False

    def world(self):
        return json.loads("".join(self.payload))


class StandaloneCLI(unittest.TestCase):
    def test_real_cli_builds_deterministic_self_contained_world(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            source = base / "lantern"
            source.mkdir()
            (source / "lantern.py").write_text(
                "import wick\n# TODO: replace the wick\n", encoding="utf-8")
            (source / "wick.py").write_text(
                "def light():\n    return 'never-copy-this-source-literal'\n", encoding="utf-8")
            before = {p.name: p.read_bytes() for p in source.iterdir()}
            outputs = []
            for name in ("first.html", "second.html"):
                dst = base / name
                ran = subprocess.run([sys.executable, str(ROOT / "cli/repoquest"), str(source),
                                      "--no-history", "--theme", "night", "-o", str(dst)],
                                     cwd=base, capture_output=True, text=True, timeout=60)
                self.assertEqual(ran.returncode, 0, ran.stderr)
                outputs.append(dst.read_bytes())
            self.assertEqual(outputs[0], outputs[1])
            self.assertEqual(before, {p.name: p.read_bytes() for p in source.iterdir()})
            html = outputs[0].decode("utf-8")
            self.assertNotIn("never-copy-this-source-literal", html)
            self.assertNotIn(str(source.resolve()), html)
            page = WorldHTML()
            page.feed(html)
            self.assertEqual(page.resources, [], "world refers to an external asset")
            self.assertEqual(page.payloads, 1)
            payload = page.world()
            self.assertEqual(payload["theme"], "night")
            world = payload["world"]
            self.assertEqual(world["schema_version"], 1)
            self.assertIsNone(world["history"])
            self.assertEqual(world["repo"]["name"], "lantern")
            self.assertEqual(world["repo"]["scanned_files"], 2)
            files = {row["path"]: row for row in world["files"]}
            self.assertEqual(set(files), {"lantern.py", "wick.py"})
            self.assertEqual(files["lantern.py"]["imports"], ["wick.py"])
            self.assertEqual(files["wick.py"]["imported_by"], ["lantern.py"])
            self.assertEqual(files["lantern.py"]["todos"], 1)
            self.assertIn({"name": "light", "kind": "function"}, files["wick.py"]["symbols"])


if __name__ == "__main__":
    unittest.main()

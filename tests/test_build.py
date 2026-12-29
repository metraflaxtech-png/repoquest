import importlib.util
import json
from html.parser import HTMLParser
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/repoquest"
spec = importlib.util.spec_from_file_location("rq_build", SKILL / "scripts/build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


def fixture():
    a, b = "src/main.py", "src/leaf.py"
    def row(path, edges, inbound):
        return {"path": path, "language": "Python", "lines": 2, "todos": 1,
                "symbols": [{"kind": "function", "name": "run"}],
                "imports": edges, "imported_by": inbound}
    return {"schema_version": 1, "repo": {"name": "atlas & ink", "commit": None,
            "scanned_files": 2, "total_files": 2, "truncated": False},
            "files": [row(a, [b], []), row(b, [], [a])],
            "regions": [{"name": "src", "paths": [a, b]}], "cycles": [],
            "history": None, "warnings": []}


class Document(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts, self.src, self.in_data, self.raw = [], [], False, ""

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "script":
            self.scripts.append(a.get("id"))
            self.in_data = a.get("id") == "repoquest-data"
        if "src" in a or (tag == "link" and "href" in a):
            self.src.append(tag)

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_data = False

    def handle_data(self, data):
        if self.in_data:
            self.raw += data


class BuildTests(unittest.TestCase):
    def test_facts_roundtrip_with_markup_and_unicode(self):
        w = fixture()
        dangerous_text = "</ScRiPt> & @@JS@@ 東京\u2028"
        w["history"] = {"contributors": [], "changed": [],
                        "deleted": [{"path": "old.py", "subject": dangerous_text}]}
        w["repo"]["name"] = "Ink <atlas> @@DATA@@"
        data = build.render(w, "night")
        dom = Document()
        dom.feed(data)
        self.assertEqual(dom.scripts, ["repoquest-data", None, None])
        self.assertEqual(dom.src, [])
        self.assertNotIn("<", dom.raw)
        self.assertNotIn("&", dom.raw)
        obj = json.loads(dom.raw)
        self.assertEqual(obj["world"], w)
        self.assertEqual(obj["theme"], "night")
        self.assertIn("Ink &lt;atlas&gt; @@DATA@@", data)
        self.assertEqual(build.render(w, "night"), data)

    def test_latest_commit_subject_roundtrips_escaped_and_bounded(self):
        world=fixture()
        notes=[{'path':'src/main.py','subject':'Add <tag> and </script> 東京'}]
        world['history']={'contributors':[],'changed':[],'deleted':[],'last_changed':notes}
        page=Document();page.feed(build.render(world))
        self.assertEqual(page.scripts,['repoquest-data',None,None])
        self.assertEqual(json.loads(page.raw)['world'],world)
        self.assertNotIn('<',page.raw)
        for bad in (None,[{'path':'else.py','subject':'No'}],
                    [{'path':'src/main.py','subject':7}],
                    [{'path':'src/main.py','subject':'x'*101}],
                    [{'path':'src/main.py','subject':'a\nb'}],
                    notes*2):
            world['history']['last_changed']=bad
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                build.render(world)

    def test_build_wont_embed_unknown_paths(self):
        for bad in ["/tmp/repo/a.py", "C:/tmp/a.py", "../a.py", "dir\\a.py"]:
            w = fixture()
            w["files"][0]["path"] = bad
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                build.render(w)
        w = fixture()
        w["files"][0]["imports"] = ["missing.py"]
        with self.assertRaises(ValueError):
            build.render(w)

    def test_resolved_field_notes(self):
        w = fixture()
        lore = {"npc": {"src/main.py": "The trail from src/main.py leads to src/leaf.py."},
                "quests": [{"path": "src/main.py", "title": "Find the chest at src/main.py"}]}
        p = Document()
        p.feed(build.render(w, lore=lore))
        self.assertEqual(json.loads(p.raw)["lore"], lore)
        for bad in ({"npc": {"else.py": "My sign reads else.py."}},
                    {"npc": {"src/main.py": "Everything depends on me."}},
                    {"quests": [{"path": "src/leaf.py", "title": "Find its database"}]},
                    {"quests": lore["quests"] * 2}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                build.render(w, lore=bad)

    def test_does_not_replace_unrelated_html(self):
        with tempfile.TemporaryDirectory() as d:
            page = Path(d) / "index.html"
            page.write_text("Original", encoding="utf-8")
            with self.assertRaises(ValueError):
                build.save_html(page, "Replacement")
            self.assertEqual(page.read_text(), "Original")

    def test_generated_outputs_never_replace_changed_pages(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "world.html"
            first = build.render(fixture(), "night")
            build.save_html(out, first)
            original = out.stat()
            build.save_html(out, first)
            self.assertEqual((out.stat().st_ino, out.stat().st_mtime_ns), (original.st_ino, original.st_mtime_ns))
            with self.assertRaisesRegex(ValueError, "exists and differs"):
                build.save_html(out, build.render(fixture(), "autumn"))
            self.assertEqual(out.read_bytes(), first.encode())

    def test_simultaneous_creator_keeps_their_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "world.html"
            def concurrent_writer(_src, dest):
                dest.write_text("mine", encoding="utf-8")
                raise FileExistsError
            with patch.object(build.os, "link", side_effect=concurrent_writer):
                with self.assertRaisesRegex(ValueError, "exists and differs"):
                    build.save_html(out, "not mine")
            self.assertEqual(out.read_bytes(), b"mine")
            self.assertEqual(list(out.parent.iterdir()), [out])

    def test_real_cli_build_and_repeat(self):
        with tempfile.TemporaryDirectory() as d:
            src = Path(d) / "demo"
            src.mkdir()
            (src / "main.py").write_text("def main():\n    pass\n", encoding="utf-8")
            out = src / "my-world.html"
            cmd = [sys.executable, str(ROOT / "cli/repoquest"), ".", "--no-history",
                   "--theme", "autumn", "-o", out.name]
            subprocess.run(cmd, cwd=src, check=True, capture_output=True)
            first = out.read_bytes()
            subprocess.run(cmd, cwd=src, check=True, capture_output=True)
            self.assertEqual(first, out.read_bytes())
            self.assertNotIn(str(src).encode(), first)
            self.assertNotIn(src.as_posix().encode(), first)
            p = Document()
            p.feed(first.decode("utf-8"))
            self.assertEqual(json.loads(p.raw)["world"]["files"][0]["path"], "main.py")
            self.assertEqual(json.loads(p.raw)["world"]["repo"]["scanned_files"], 1)


if __name__ == "__main__":
    unittest.main()

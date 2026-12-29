"""Catch a stale command, broken local link, or missing translation in review."""
from html.parser import HTMLParser
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import unittest
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
NAMES = ("README.md", "README.zh-TW.md", "README.zh-CN.md", "README.ja.md", "README.ko.md")


class Anchors(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
        if tag == "img" and a.get("src"):
            self.links.append(a["src"])


class Readmes(unittest.TestCase):
    def test_readme_cli_entry_point(self):
        # Run the documented platform's command, not a Python import of its main.
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / "small project"
            project.mkdir()
            subprocess.run(["git", "init", "-q"], cwd=project, check=True, timeout=20)
            (project / "trail.py").write_text("def walk(): pass\n", encoding="utf-8")
            env = {**os.environ, "PATH": str(ROOT / "cli") + os.pathsep + os.environ["PATH"]}
            if os.name == "nt":
                launcher = shutil.which("py")
                if launcher is None:
                    self.skipTest("Windows Python launcher not installed")
                cmd = [launcher, "-3", str(ROOT / "cli" / "repoquest"), "."]
            else:
                cmd = ["repoquest", "."]
            subprocess.run(cmd, cwd=project, env=env, check=True,
                           capture_output=True, text=True, timeout=60)
            self.assertIn("trail.py", (project / "repoquest.html").read_text("utf-8"))

    def test_legend_and_hero_use_real_linked_assets(self):
        source = json.loads((ROOT / "media/legend/sources.json").read_text("utf-8"))
        slugs = {"region", "file", "import", "boss", "cycle", "todo", "grave", "statue"}
        self.assertEqual(set(source), slugs)
        for slug, info in source.items():
            png = (ROOT / "media/legend" / (slug + ".png")).read_bytes()
            self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack(">II", png[16:24]), (128, 72))
            self.assertEqual(hashlib.sha256(png).hexdigest(), info["image_sha256"])
            self.assertRegex(info["commit"], r"^[a-f0-9]{40}$")
        for slug in ("repoquest", "branchweft", "lsd", "color"):
            webp = (ROOT / "media" / (slug + ".webp")).read_bytes()
            self.assertEqual((webp[:4], webp[8:12]), (b"RIFF", b"WEBP"))
            self.assertEqual(int.from_bytes(webp[4:8], "little") + 8, len(webp))
            self.assertLess(len(webp), 3 * 1024 * 1024)
            count = 0
            offset = 12
            while offset < len(webp):
                size = int.from_bytes(webp[offset+4:offset+8], "little")
                count += webp[offset:offset+4] == b"ANMF"
                offset += 8 + size + size % 2
            self.assertEqual(offset, len(webp))
            self.assertGreater(count, 1, "expected an animated capture of " + slug)
        for name in NAMES:
            parser = Anchors()
            parser.feed((ROOT / name).read_text("utf-8"))
            for slug in slugs:
                self.assertEqual(parser.links.count("media/legend/" + slug + ".png"), 1, name)
            for slug in ("repoquest", "branchweft", "lsd", "color"):
                self.assertEqual(parser.links.count("media/" + slug + ".webp"), 1, name)

    def test_gallery_rows_match_staged_worlds(self):
        entries = json.loads((ROOT / "web/gallery.json").read_text("utf-8"))
        self.assertGreaterEqual(len(entries), 6)
        base = "https://metraflaxtech-png.github.io/repoquest/"
        for name in NAMES:
            text = (ROOT / name).read_text("utf-8")
            for row in entries:
                slug, title = row["slug"], row["title"]
                address = base + "worlds/" + slug + "/index.html"
                archived = "web/worlds/" + slug + "/index.html"
                expected = f"| [{title}]({address}) | {row['files']} | {row['regions']} | [HTML]({archived}) |"
                self.assertIn(expected, text, name)
                self.assertTrue((ROOT / archived).is_file())
            self.assertEqual(text.count(f'href="{base}"'), 2, name)
            self.assertIn('href="media/demo.gif"', text)
            self.assertIn('href="https://github.com/metraflaxtech-png/repoquest/releases/download/v1.0.0/demo.mp4"', text)

    def test_star_history_is_exact_observed_data(self):
        from datetime import datetime
        import xml.etree.ElementTree as ET
        base = ROOT / "media"
        observations = json.loads((base / "star-history.json").read_text("utf-8"))
        self.assertEqual(observations["schema_version"], 1)
        self.assertEqual(observations["source"], "https://api.github.com/repos/metraflaxtech-png/repoquest")
        rows = observations["observations"]
        self.assertTrue(rows)
        stamps = [datetime.strptime(r["observed_at"], "%Y-%m-%dT%H:%MZ") for r in rows]
        self.assertEqual(stamps, sorted(set(stamps)))
        self.assertTrue(all(type(r["stars"]) is int and r["stars"] >= 0 for r in rows))
        self.assertTrue(all(a["stars"] != b["stars"] for a, b in zip(rows, rows[1:])))
        svg = ET.parse(base / "star-history.svg").getroot()
        points = svg.findall(".//{http://www.w3.org/2000/svg}circle")
        self.assertEqual([(p.attrib["data-observed-at"], int(p.attrib["data-stars"])) for p in points],
                         [(r["observed_at"], r["stars"]) for r in rows])
        for name in NAMES:
            text = (ROOT / name).read_text("utf-8")
            self.assertEqual(text.count("](media/star-history.svg)"), 1)
            self.assertIn("](https://github.com/metraflaxtech-png/repoquest/stargazers)", text)

    def test_examples_and_links_in_all_languages(self):
        english = (ROOT / NAMES[0]).read_text("utf-8")
        blocks = re.findall(r"```(?:sh|text)\n(.*?)\n```", english, re.S)
        self.assertTrue(blocks)
        language_line = english.splitlines()[0]
        for name in NAMES:
            with self.subTest(name=name):
                data = (ROOT / name).read_text("utf-8")
                self.assertEqual(data.splitlines()[0], language_line)
                self.assertEqual(re.findall(r"```(?:sh|text)\n(.*?)\n```", data, re.S), blocks)
                parser = Anchors()
                parser.feed(data)
                for link in parser.links + re.findall(r"\]\(([^\s)]+)\)", data):
                    url = urlsplit(link)
                    if url.scheme or url.netloc:
                        continue
                    if url.path:
                        self.assertTrue((ROOT / unquote(url.path)).is_file(), (name, link))
                    elif url.fragment:
                        self.assertIn(unquote(url.fragment), parser.ids, (name, link))


if __name__ == "__main__":
    unittest.main()

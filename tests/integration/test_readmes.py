"""Catch a stale command, broken local link, or missing translation in review."""
from html.parser import HTMLParser
from pathlib import Path
import re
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

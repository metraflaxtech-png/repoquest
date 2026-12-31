import importlib.util
import json
from html.parser import HTMLParser
import os
import shutil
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
scan_spec = importlib.util.spec_from_file_location("rq_scan", SKILL / "scripts/scan.py")
scan = importlib.util.module_from_spec(scan_spec)
scan_spec.loader.exec_module(scan)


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
    def test_scan_language_survives_offline_export(self):
        world = fixture()
        for language in ("JavaScript", "C++", None):
            world["repo"]["primary_language"] = language
            doc = Document()
            doc.feed(build.render(world))
            self.assertEqual(json.loads(doc.raw)["world"], world)
        for language in ([], 4, "", "Go\n", "x" * 65):
            world["repo"]["primary_language"] = language
            with self.assertRaisesRegex(ValueError, "primary language"):
                build.render(world)

    def test_extension_byte_profile_survives_offline_export(self):
        world = fixture()
        world["repo"]["extension_bytes"] = [["", 120], [".py", 250000], [".ts", 9]]
        exact = Document()
        exact.feed(build.render(world))
        self.assertEqual(json.loads(exact.raw)["world"], world)
        for bad in (None, {}, [[".py", 1], [".py", 3]], [[".PY", 42]],
                    [[".py", True]], [[".ts", 0]], [[".ts", 2**53]],
                    [["../x", 4]], [[".py", 0.5]], [[".py"]]):
            with self.subTest(profile=bad), self.assertRaisesRegex(ValueError, "extension byte profile"):
                world["repo"]["extension_bytes"] = bad
                build.render(world)

    def test_offline_runtime_resolves_only_shipped_module_exports(self):
        with tempfile.TemporaryDirectory() as tmp:
            assets = Path(tmp)
            shutil.copytree(build.ASSETS / "runtime", assets / "runtime")
            source = assets / "runtime" / "dialogue.mjs"
            original = source.read_text("utf-8")
            for bad_import in ("import { absent } from './shared.mjs';",
                               "import { read } from 'outside';"):
                with self.subTest(bad_import=bad_import):
                    source.write_text(bad_import + "\n" + original, encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, "unresolved runtime import"):
                        build.runtime_source(assets)
            source.write_text(original, encoding="utf-8")
            js = build.runtime_source(assets)
            self.assertEqual(js, build.runtime_source())
            self.assertIn("<script>" + js + "</script>", build.render(fixture()))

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

    def test_bounded_keeper_note_and_exports(self):
        world = fixture()
        f = world["files"][0]
        f.update(summary="Map paths to handlers.", exports=["route", "Runner"])
        page = Document()
        page.feed(build.render(world))
        self.assertEqual(json.loads(page.raw)["world"], world)
        for field, values in (("summary", [None, "", "a" * 145, "x\ny"]),
                              ("exports", [None, "route", ["<mark>"], ["route"] * 2,
                                           ["a" * 81], [str(i) for i in range(17)]])):
            for value in values:
                with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                    build.render(dict(world, files=[dict(f, **{field: value}), world["files"][1]]))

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

    @unittest.skipUnless(os.name == "posix", "requires POSIX symlinks")
    def test_macos_system_output_aliases(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            for name in ("var", "tmp"):
                real = root / "private" / name
                real.mkdir(parents=True)
                target = "private/var" if name == "var" else str(real)
                alias = root / name
                alias.symlink_to(target, target_is_directory=True)
                for module, save, suffix, data in (
                    (build, build.save_html, ".html", "hello"),
                    (scan, scan.save_world, ".json", b'{}'),
                ):
                    out = alias / ("world" + suffix)
                    canonical = real / out.name
                    with self.subTest(name=name, suffix=suffix), patch.object(
                            module, "_MACOS_ROOT", root, create=True), patch.object(
                                sys, "platform", "darwin"):
                        with patch.object(os, "link", wraps=os.link) as link:
                            save(out, data)
                            self.assertEqual(link.call_args.args[1], canonical)
                        first = canonical.stat()
                        save(out, data)
                        self.assertEqual((canonical.stat().st_ino, canonical.stat().st_mtime_ns),
                                         (first.st_ino, first.st_mtime_ns))
                        self.assertEqual(canonical.read_bytes(),
                                         data.encode() if isinstance(data, str) else data)
                        with self.assertRaisesRegex(ValueError, "exists and differs"):
                            save(out, "other" if isinstance(data, str) else b"other")

    @unittest.skipUnless(os.name == "posix", "requires POSIX symlinks")
    def test_macos_alias_does_not_admit_user_redirects(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            real = root / "private" / "var"
            real.mkdir(parents=True)
            outside = root / "outside"
            outside.mkdir()
            (root / "var").symlink_to("private/var", target_is_directory=True)
            (root / "tmp").symlink_to(outside, target_is_directory=True)
            (real / "redirect").symlink_to(outside, target_is_directory=True)
            # Even the approved readlink value is insufficient if the
            # canonical destination itself has a symlink in its ancestry.
            fake_root = root / "fake"
            fake_root.mkdir()
            (fake_root / "var").symlink_to("private/var", target_is_directory=True)
            (fake_root / "private").symlink_to(root / "private", target_is_directory=True)
            for module, save, suffix, data in (
                (build, build.save_html, ".html", "hello"),
                (scan, scan.save_world, ".json", b'{}'),
            ):
                leaf = "world" + suffix
                original = outside / leaf
                original.write_bytes(b"original")
                (real / leaf).symlink_to(original)
                with patch.object(module, "_MACOS_ROOT", root, create=True):
                    for platform, output in (
                        ("darwin", root / "var" / leaf),
                        ("darwin", root / "var" / "redirect" / leaf),
                        ("darwin", root / "var" / "redirect" / ".." / ("new" + suffix)),
                        ("darwin", root / "tmp" / ("new" + suffix)),
                        ("linux", root / "var" / ("new" + suffix)),
                    ):
                        with self.subTest(platform=platform, output=output), patch.object(
                                sys, "platform", platform), self.assertRaisesRegex(
                                    ValueError, "refusing a symlink output path"):
                            save(output, data)
                self.assertEqual(original.read_bytes(), b"original")
                self.assertFalse((root / ("new" + suffix)).exists())
                self.assertFalse((outside / ("new" + suffix)).exists())
                self.assertFalse((real / ("new" + suffix)).exists())
                with patch.object(module, "_MACOS_ROOT", fake_root, create=True), patch.object(
                        sys, "platform", "darwin"), self.assertRaisesRegex(
                            ValueError, "refusing a symlink output path"):
                    save(fake_root / "var" / ("new" + suffix), data)

    @unittest.skipUnless(os.name == "posix", "requires POSIX symlinks")
    def test_macos_alias_is_not_retraversed_when_publishing(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            real = root / "private" / "var"
            real.mkdir(parents=True)
            outside = root / "outside"
            outside.mkdir()
            alias = root / "var"
            real_link = os.link
            for module, save, suffix, data in (
                (build, build.save_html, ".html", "hello"),
                (scan, scan.save_world, ".json", b'{}'),
            ):
                alias.symlink_to("private/var", target_is_directory=True)
                def redirect_and_publish(source, dest):
                    alias.unlink()
                    alias.symlink_to(outside, target_is_directory=True)
                    return real_link(source, dest)
                leaf = "world" + suffix
                with patch.object(module, "_MACOS_ROOT", root, create=True), patch.object(
                        sys, "platform", "darwin"), patch.object(
                            os, "link", side_effect=redirect_and_publish):
                    save(alias / leaf, data)
                self.assertTrue((real / leaf).is_file())
                self.assertFalse((outside / leaf).exists())
                alias.unlink()

    @unittest.skipUnless(os.name == "posix", "requires POSIX symlinks")
    def test_scanner_cli_alias_excludes_own_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            source = root / "private" / "var" / "source"
            source.mkdir(parents=True)
            (root / "var").symlink_to("private/var", target_is_directory=True)
            (source / "main.py").write_text("pass\n", encoding="utf-8")
            subprocess.run(["git", "init", "-q", "--template=", str(source)], check=True)
            output = root / "var" / "source" / "saved.json"
            args = [str(source), "--no-history", "-o", str(output)]
            with patch.object(scan, "_MACOS_ROOT", root, create=True), patch.object(
                    sys, "platform", "darwin"):
                self.assertEqual(scan.main(args), 0)
                before = output.read_bytes()
                self.assertEqual(scan.main(args), 0)
            self.assertEqual(output.read_bytes(), before)
            self.assertEqual([row["path"] for row in json.loads(before)["files"]], ["main.py"])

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

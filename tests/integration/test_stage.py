"""Fresh Pages indexes must never mix cached module revisions."""
from pathlib import Path
import json
import runpy
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
STAGE = runpy.run_path(str(ROOT / "web" / "stage.py"))


class StageTests(unittest.TestCase):
    def test_version_includes_nested_modules_and_export_template(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            source = base / "source"
            STAGE["stage"](source)
            original = next(source.glob("assets-*")).name
            index = (source / "index.html").read_text("utf-8")
            self.assertIn(original + "/app.mjs", index)
            self.assertNotIn(original + "/runtime/engine.js", index)
            # The worker is loaded by the versioned preview module, not
            # eagerly parsed by a page-thread modulepreload.
            self.assertNotIn(original + "/preview-worker.mjs", index)
            self.assertIn("new URL('./preview-worker.mjs',import.meta.url)",
                          (source / original / "preview.mjs").read_text("utf-8"))
            self.assertEqual((source / original / "preview-worker.mjs").read_bytes(),
                             (source / "preview-worker.mjs").read_bytes())
            self.assertEqual((source / original / "runtime/engine.js").read_bytes(), (source / "runtime/engine.js").read_bytes())
            self.assertIn("import './runtime/engine.js'", (source / original / "preview-worker.mjs").read_text("utf-8"))
            self.assertIn("import('./runtime/engine.js')", (source / original / "app.mjs").read_text("utf-8"))

            def rebuild(name, change=None):
                stage = base / name
                stage.mkdir()
                shutil.copyfile(ROOT / "web" / "index.html", stage / "index.html")
                for asset in STAGE["ASSETS"]:
                    dest = stage / asset
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    content = (source / asset).read_bytes()
                    dest.write_bytes(content + b"\n" if change == asset else content)
                version = STAGE["versioned_assets"](stage)
                self.assertIn(version + "/app.mjs", (stage / "index.html").read_text("utf-8"))
                self.assertEqual((stage / version / "app.mjs").read_bytes(),
                                 (stage / "app.mjs").read_bytes())
                self.assertEqual((stage / version / "runtime" / "pack.mjs").read_bytes(),
                                 (stage / "runtime" / "pack.mjs").read_bytes())
                return version

            self.assertEqual(rebuild("same"), original)
            self.assertNotEqual(rebuild("transport", "github.mjs"), original)
            self.assertNotEqual(rebuild("scanner", "scan.mjs"), original)
            self.assertNotEqual(rebuild("resolver", "import-roots.mjs"), original)
            self.assertNotEqual(rebuild("rank", "rank.mjs"), original)
            self.assertNotEqual(rebuild("reader", "survey.mjs"), original)
            self.assertNotEqual(rebuild("registry", "surveys/manifest.mjs"), original)
            packs = sorted((source / "surveys").glob("*.json.gz"))
            self.assertTrue(packs)
            self.assertNotEqual(rebuild("pack", "surveys/" + packs[0].name), original)
            self.assertEqual({p.name for p in (source / original / "surveys").iterdir()},
                             {"manifest.mjs", *(p.name for p in packs)})
            self.assertNotIn("surveys/", index)
            self.assertNotEqual(rebuild("worker", "scan-worker.mjs"), original)
            self.assertNotEqual(rebuild("worker-client", "scan-client.mjs"), original)
            self.assertNotEqual(rebuild("template", "runtime/pack.mjs"), original)
            self.assertNotEqual(rebuild("hero", "runtime/hero.mjs"), original)
            self.assertNotEqual(rebuild("preview", "preview.mjs"), original)
            self.assertNotEqual(rebuild("preview-worker", "preview-worker.mjs"), original)
            self.assertNotEqual(rebuild("game", "runtime/engine.js"), original)

    def test_featured_scan_is_the_pinned_shelf_world(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp) / "site"
            STAGE["stage"](site)
            module = (site / "runtime/hero.mjs").read_text(encoding="utf-8")
            payload = json.loads(json.loads(module.split("JSON.parse(", 1)[1].rsplit(");", 1)[0]))
            entry = next(row for row in json.loads((site / "gallery.json").read_text(encoding="utf-8"))
                         if row["slug"] == "repoquest")
            world = payload["world"]
            self.assertEqual(world["repo"]["commit"], entry["commit"])
            self.assertEqual(len(world["files"]), entry["files"])
            page = (site / "worlds/repoquest/index.html").read_text(encoding="utf-8")
            self.assertEqual(payload, json.loads(page.split('id="repoquest-data">', 1)[1].split("</script>", 1)[0]))
            self.assertNotIn('wayfinder.svg', (site / "index.html").read_text(encoding="utf-8"))

    def test_empty_gallery_keeps_the_builder_available(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "gallery.json").write_text("[]", encoding="utf-8")
            STAGE["stage"](root / "site", root)
            module = (root / "site/runtime/hero.mjs").read_text(encoding="utf-8")
            self.assertIn('JSON.parse("null")', module)

    def test_featured_validation_rejects_mismatched_pin(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / "worlds/repoquest"
            folder.mkdir(parents=True)
            src = ROOT / "web/worlds/repoquest"
            for name in ("index.html", "card.png"):
                shutil.copyfile(src / name, folder / name)
            row = next(row for row in json.loads((ROOT / "web/gallery.json").read_text(encoding="utf-8"))
                       if row["slug"] == "repoquest")
            row["commit"] = "0" * 40
            (root / "gallery.json").write_text(json.dumps([row]), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "does not match"):
                STAGE["stage"](root / "site", root)
            self.assertFalse((root / "site").exists())


if __name__ == "__main__":
    unittest.main()

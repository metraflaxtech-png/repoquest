"""Fresh Pages indexes must never mix cached module revisions."""
from pathlib import Path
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
            self.assertIn(original + "/runtime/engine.js", index)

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
            self.assertNotEqual(rebuild("template", "runtime/pack.mjs"), original)


if __name__ == "__main__":
    unittest.main()

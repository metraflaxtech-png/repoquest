import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/repoquest"
spec = importlib.util.spec_from_file_location("rq_install", SKILL / "scripts/install_skills.py")
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class InstallTests(unittest.TestCase):
    def test_dry_run_no_changes_and_project_targets(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            for agent, prefix in installer.TARGETS.items():
                dest = p.resolve() / prefix / "repoquest"
                self.assertIn(str(dest), installer.install(p, agent, dry_run=True))
            self.assertEqual(list(p.iterdir()), [])
            for agent, prefix in installer.TARGETS.items():
                installer.install(p, agent)
                self.assertEqual((p / prefix / "repoquest/SKILL.md").read_bytes(), (SKILL / "SKILL.md").read_bytes())
            self.assertIn("Already installed", installer.install(p, "generic"))

    def test_only_writes_into_new_skill_and_leaves_edits_alone(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            dest = p / ".agents/skills/repoquest"
            dest.mkdir(parents=True)
            original = dest / "SKILL.md"
            original.write_text("mine")
            for preview in (True, False):
                with self.assertRaises(ValueError):
                    installer.install(p, "generic", dry_run=preview)
                self.assertEqual(original.read_text(), "mine")
                self.assertEqual(list(dest.iterdir()), [original])

    def test_file_parent_rejected_even_in_preview(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".agents").write_bytes(b"mine")
            for preview in (True, False):
                with self.assertRaisesRegex(ValueError, "non-directory parent"):
                    installer.install(root, "codex", dry_run=preview)
                self.assertEqual((root / ".agents").read_bytes(), b"mine")

    def test_rejects_redirected_skill_location(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project, other = root / "project", root / "outside"
            project.mkdir()
            other.mkdir()
            try:
                (project / ".claude").symlink_to(other, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("directory symlinks unavailable")
            for preview in (True, False):
                with self.assertRaises(ValueError):
                    installer.install(project, "claude", dry_run=preview)
            self.assertEqual(list(other.iterdir()), [])

    def test_installed_scripts_run_without_the_checkout(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "sample.js").write_text("function paint() {}\n")
            src = p / ".agents/skills/repoquest"
            installer.install(p, "codex")
            with tempfile.TemporaryDirectory() as work:
                data = Path(work) / "world.json"
                subprocess.run([sys.executable, "-I", str(src / "scripts/scan.py"), str(p), "-o", str(data)],
                               cwd=work, check=True, capture_output=True)
                self.assertEqual([f["path"] for f in json.loads(data.read_bytes())["files"]], ["sample.js"])
                subprocess.run([sys.executable, "-I", str(src / "scripts/build.py"), str(data), "-o", "map.html"],
                               cwd=work, check=True, capture_output=True)
                self.assertTrue((Path(work) / "map.html").is_file())

    def test_marketplace_points_to_the_skill(self):
        source = json.loads((ROOT / ".claude-plugin/marketplace.json").read_text())["plugins"][0]
        base = ROOT / source["source"]
        manifest = json.loads((base / ".claude-plugin/plugin.json").read_text())
        self.assertEqual(manifest["name"], source["name"])
        self.assertTrue((base / "skills" / manifest["name"] / "SKILL.md").is_file())


if __name__ == "__main__":
    unittest.main()

"""Run all conventional JS test files. Fail if a checkout has none."""
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]


def test_files():
    found = []
    for base in ("web", "tests", "skills"):
        for path in (ROOT / base).rglob("*"):
            if path.suffix not in (".js", ".mjs", ".cjs") or not path.is_file():
                continue
            if (path.name.startswith("test_") or path.stem.endswith(".test")
                    or path.stem.endswith("_test")):
                found.append(path.relative_to(ROOT).as_posix())
    return sorted(found)


if __name__ == "__main__":
    files = test_files()
    if not files:
        sys.exit("No JS test files found")
    sys.exit(subprocess.call(["node", "--test", *files], cwd=ROOT,
                             env={**os.environ, "PYTHON": sys.executable}))

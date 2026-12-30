#!/usr/bin/env python3
"""Install RepoQuest into one project's skill directory without overwriting files."""
import argparse
from pathlib import Path
import sys

SKILL = Path(__file__).resolve().parent.parent
TARGETS = {
    "claude": ".claude/skills",
    "codex": ".agents/skills",
    "gemini": ".gemini/skills",
    "generic": ".agents/skills",
    "grok": ".grok/skills",
}
# Package only runtime inputs. Never copy caches, local worlds or unrelated files.
FILES = tuple(sorted("""
SKILL.md
scripts/scan.py
scripts/build.py
scripts/export_media.py
scripts/qt_capture.py
scripts/install_skills.py
references/world-mapping.md
references/lore-guide.md
references/art-direction.md
references/export.md
assets/template.html
assets/runtime/shared.mjs
assets/runtime/styles.mjs
assets/runtime/layout.mjs
assets/runtime/guardians.mjs
assets/runtime/dialogue.mjs
assets/runtime/render.mjs
assets/runtime/picks.mjs
assets/runtime/expedition.mjs
assets/runtime/game.mjs
assets/runtime/engine.css
""".split()))


def check_chain(root, relative):
    candidate = root
    if candidate.is_symlink():
        raise ValueError("refusing a symlink skill path")
    for part in relative.parts:
        candidate = candidate / part
        if candidate.is_symlink():
            raise ValueError("refusing a symlink skill path")
        if candidate != root / relative and candidate.exists() and not candidate.is_dir():
            raise ValueError("skill path has a non-directory parent")
    return candidate


def install(project, agent, dry_run=False, source=SKILL):
    if not project.is_dir() or project.is_symlink():
        raise ValueError("choose an existing non-symlink project directory")
    project = project.resolve()
    rel = Path(TARGETS[agent]) / "repoquest"
    dest = check_chain(project, rel)
    blobs = {}
    for filename in FILES:
        path = check_chain(source, Path(filename))
        if not path.is_file():
            raise ValueError(f"skill bundle is incomplete: {filename}")
        blobs[filename] = path.read_bytes()
    if dest.exists():
        if not dest.is_dir():
            raise ValueError("skill destination already exists and is not a directory")
        for filename, data in blobs.items():
            path = check_chain(dest, Path(filename))
            if (not path.is_file() or path.stat().st_size != len(data)
                    or path.read_bytes() != data):
                raise ValueError("different skill already exists; choose a clean project or move the old copy yourself")
        return f"Already installed: {dest}"
    if dry_run:
        return f"Would install {len(blobs)} files in {dest}"
    for ancestor in (rel.parent.parent, rel.parent):
        check_chain(project, ancestor).mkdir(exist_ok=True)
    dest.mkdir()  # Exclusive claim: do not merge into an existing skill.
    for filename, data in blobs.items():
        f = check_chain(dest, Path(filename))
        f.parent.mkdir(parents=True, exist_ok=True)
        with f.open("xb") as stream:
            stream.write(data)
    return f"Installed: {dest}"


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--agent", choices=sorted(TARGETS), default="generic",
                   help="project skill location (grok = Terminal UI; generic = .agents/skills)")
    p.add_argument("--project", type=Path, default=Path.cwd(), help="existing target project (default: current directory)")
    p.add_argument("--dry-run", action="store_true", help="check the bundle and destination; write nothing")
    a = p.parse_args(argv)
    try:
        print(install(a.project, a.agent, a.dry_run))
    except (OSError, ValueError) as e:
        p.exit(1, f"repoquest: {e}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())

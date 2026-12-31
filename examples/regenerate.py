#!/usr/bin/env python3
"""Generate actual offline worlds from the pinned, licensed public examples.

Pass existing *clean* checkouts; this script does not fetch or modify them.
An output directory must not already exist, so prior captures are never replaced.
Use --cards to produce a complete Pages-ready gallery with actual canvas cards.
Without it, this produces HTML and a manifest for local inspection only.
Node.js evaluates the actual renderer's landscape signatures for the manifest.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import stat
import zipfile
from pathlib import PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "repoquest" / "scripts"


def run(*args):
    return subprocess.check_output([str(arg) for arg in args], text=True).strip()


def export_snapshot(checkout, commit, directory):
    """Use only verified tracked files from a local commit; ignore symlinks."""
    archive = directory.with_suffix(".zip")
    subprocess.run(["git", "-C", str(checkout), "archive", "--format=zip",
                    "-o", str(archive), commit], check=True)
    directory.mkdir()
    with zipfile.ZipFile(archive) as z:
        if sum(i.file_size for i in z.infolist()) > 128 * 1024 * 1024:
            raise ValueError("Example archive exceeds safe size.")
        for info in z.infolist():
            rel = PurePosixPath(info.filename)
            if (not rel.parts or rel.is_absolute() or ".." in rel.parts
                    or any(p in {".git", ""} for p in rel.parts)
                    or "\\" in info.filename or ":" in rel.parts[0]):
                raise ValueError("Invalid archived path.")
            if info.is_dir() or stat.S_ISLNK(info.external_attr >> 16):
                continue
            target = directory.joinpath(*rel.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(info) as src, target.open("xb") as out:
                out.write(src.read())
    return directory


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", action="append", required=True, metavar="SLUG=CHECKOUT")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--cards", action="store_true")
    renderer = parser.add_mutually_exclusive_group()
    renderer.add_argument("--browser", type=Path)
    renderer.add_argument("--slicer", type=Path, help="optional installed Slicer QtWebEngine renderer")
    args = parser.parse_args()
    entries = json.loads((ROOT / "examples" / "sources.json").read_text("utf-8"))
    by_slug = {e["slug"]: e for e in entries}
    sources = {}
    for entry in args.source:
        slug, sep, path = entry.partition("=")
        if not sep or slug not in by_slug or slug in sources or not path:
            parser.error("Each --source must map a distinct listed slug to a checkout.")
        sources[slug] = Path(path).resolve()
    if args.cards and set(sources) != set(by_slug):
        parser.error("A Pages-ready gallery requires every registered source.")
    if args.output.exists():
        parser.error("Choose a new output directory.")
    for slug, checkout in sources.items():
        entry = by_slug[slug]
        if run("git", "-C", checkout, "rev-parse", "HEAD") != entry["commit"]:
            parser.error("The checkout for %s is not at the pinned commit." % slug)
        if run("git", "-C", checkout, "status", "--porcelain", "--untracked-files=all"):
            parser.error("The checkout for %s has local changes." % slug)
        run("git", "-C", checkout, "cat-file", "-e", "HEAD:" + entry["license_path"])
    args.output.mkdir(parents=True)
    records = []
    with tempfile.TemporaryDirectory(prefix="repoquest-gallery-") as tmp:
        for entry in entries:
            slug = entry["slug"]
            if slug not in sources:
                continue
            dest = args.output / "worlds" / slug
            dest.mkdir(parents=True)
            data = Path(tmp) / (slug + ".json")
            checkout = sources[slug]
            # Linked-worktree metadata is not needed for a gallery world. Extract
            # the exact public commit into a source-only tree instead, with no
            # external gitfile traversal and no fabricated history.
            plain_snapshot = not (checkout / ".git").is_dir() or (checkout / ".git").is_symlink()
            if plain_snapshot:
                checkout = export_snapshot(checkout, entry["commit"], Path(tmp) / slug)
            command = [sys.executable, "-I", str(SCRIPTS / "scan.py"), str(checkout),
                       "--name", entry["title"], "--commit", entry["commit"], "-o", str(data)]
            if entry.get("max_files") is not None:
                command.extend(["--max-files", str(entry["max_files"])])
            if entry.get("max_bytes") is not None:
                command.extend(["--max-bytes", str(entry["max_bytes"])])
            if plain_snapshot:
                command.append("--no-history")
            subprocess.run(command, check=True)
            world = json.loads(data.read_text("utf-8"))
            if world["repo"]["commit"] != entry["commit"]:
                raise ValueError("Scanner returned an unexpected commit.")
            if not world["files"]:
                raise ValueError("Empty scan for " + slug)
            world["repo"]["github"] = {"repository": entry["repo"], "kind": "gallery"}
            data.write_text(json.dumps(world), encoding="utf-8")
            subprocess.run([sys.executable, "-I", str(SCRIPTS / "build.py"), str(data),
                            "-o", str(dest / "index.html"), "--theme", entry["theme"]], check=True)
            if args.cards:
                capture = [sys.executable, "-I", str(SCRIPTS / "export_media.py"),
                           str(dest / "index.html"), "--card", str(dest / "card.png")]
                if args.browser:
                    capture += ["--browser", str(args.browser)]
                elif args.slicer:
                    capture += ["--slicer", str(args.slicer)]
                subprocess.run(capture, check=True)
                if (dest / "card.png").read_bytes()[:8] != b"\x89PNG\r\n\x1a\n":
                    raise ValueError("Capture did not produce a valid PNG.")
            records.append({key: entry[key] for key in ("title", "slug", "repo", "commit")})
            records[-1].update(files=len(world["files"]), regions=len(world["regions"]))
    # Read the signatures from the same renderer that will open these worlds.
    # Never infer their climates from GitHub language labels or a slug table.
    if records:
        facts = run("node", ROOT / "tools/inspect_world_art.mjs",
                    *(args.output / "worlds" / row["slug"] / "index.html" for row in records))
        signatures = [json.loads(line) for line in facts.splitlines()]
        if len(signatures) != len(records):
            raise ValueError("Missing gallery signatures")
        for row, art in zip(records, signatures):
            row["palette"] = art["signature"]["name"]
        if len(records) == len(entries) and len({r["palette"] for r in records}) != len(records):
            raise ValueError("The complete gallery must have distinct landscapes.")
    manifest = args.output / ("gallery.json" if args.cards else "worlds.json")
    manifest.write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    print("Verified source revisions, built %d HTML worlds: %s" % (len(records), manifest.name))


if __name__ == "__main__":
    main()

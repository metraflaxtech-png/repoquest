"""Validate staged static worlds and cards without opening a network connection."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import struct

from test_cli_world import WorldHTML


def check_assets(root):
    page = (root / "index.html").read_text("utf-8")
    paths = re.findall(r'(?:src|href)="\./(assets-[0-9a-f]{24}/[^"]+)"', page)
    folders = {path.split("/", 1)[0] for path in paths}
    if len(folders) != 1:
        raise ValueError("expected a single versioned site asset namespace")
    folder = root / folders.pop()
    required = {"app.mjs", "site.css", "mark.svg",
                "runtime/engine.css", "runtime/hero.mjs", "preview-worker.mjs"}
    if {p.split("/", 1)[1] for p in paths} != required:
        raise ValueError("the index does not use all versioned site assets")
    assets = required | {"github.mjs", "scan.mjs", "scan-facts.mjs", "rank.mjs", "repository.mjs", "scan-client.mjs", "scan-worker.mjs", "session-token.mjs", "export.mjs", "preview.mjs", "runtime/engine.js", "runtime/pack.mjs"}
    digest = hashlib.sha256()
    for asset in sorted(assets):
        src = folder / asset
        if not src.is_file() or src.read_bytes() != (root / asset).read_bytes():
            raise ValueError("versioned and root asset differ: " + asset)
        digest.update(asset.encode("utf-8") + b"\0")
        digest.update(hashlib.sha256(src.read_bytes()).digest())
        if src.suffix != ".mjs":
            continue
        code = src.read_text("utf-8")
        imports = re.findall(r"^\s*import(?:[^\n;]*?\sfrom)?\s+['\"]([^'\"]+)['\"]", code, re.M)
        imports += re.findall(r"\bimport\(\s*['\"]([^'\"]+)['\"]\s*\)", code)
        for spec in imports:
            target = (src.parent / spec).resolve()
            if not spec.startswith("./") or folder.resolve() not in target.parents or not target.is_file():
                raise ValueError("unresolved or mixed-version module import: " + spec)
    if folder.name != "assets-" + digest.hexdigest()[:24]:
        raise ValueError("the asset namespace does not match its content")


def check(root, minimum, strict_current_gallery=False):
    for path in ("index.html", "gallery.json", "runtime/engine.js", "runtime/engine.css"):
        if not (root / path).is_file() or not (root / path).stat().st_size:
            raise ValueError("missing staged file: " + path)
    check_assets(root)
    manifest = json.loads((root / "gallery.json").read_text("utf-8"))
    if not isinstance(manifest, list) or len(manifest) < minimum:
        raise ValueError(f"expected at least {minimum} gallery worlds")
    slugs, repos = set(), set()
    if strict_current_gallery:
        project = Path(__file__).resolve().parents[2]
        pins = json.loads((project / "examples/sources.json").read_text("utf-8"))
        by_slug = {entry["slug"]: entry for entry in pins}
        if len(by_slug) != len(pins) or set(by_slug) != {entry["slug"] for entry in manifest}:
            raise ValueError("the staged gallery differs from the source register")
        builder = runpy.run_path(str(project / "skills/repoquest/scripts/build.py"))

    for item in manifest:
        slug, repo, commit = item["slug"], item["repo"], item["commit"]
        if (not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug)
                or slug in slugs or repo.casefold() in repos
                or not re.fullmatch(r"[0-9a-fA-F]{40}", commit)):
            raise ValueError("duplicate or invalid gallery entry: " + slug)
        slugs.add(slug)
        repos.add(repo.casefold())
        folder = root / "worlds" / slug
        page = WorldHTML()
        source = (folder / "index.html").read_text("utf-8")
        page.feed(source)
        if page.payloads != 1 or page.resources:
            raise ValueError("gallery world is not standalone: " + slug)
        payload = page.world()
        world = payload["world"]
        if (world["repo"]["commit"] != commit or len(world["files"]) != item["files"]
                or len(world["regions"]) != item["regions"] or not world["files"]):
            raise ValueError("gallery world does not match its manifest: " + slug)
        if strict_current_gallery:
            pin = by_slug[slug]
            if (any(pin[key] != item[key] for key in ("slug", "title", "repo", "commit"))
                    or payload["theme"] != pin["theme"] or world["repo"]["name"] != pin["title"]):
                raise ValueError("gallery world differs from its source pin: " + slug)
            rebuilt = builder["render"](world, payload["theme"], payload["lore"])
            if source != rebuilt:
                raise ValueError("gallery world uses stale or modified runtime assets: " + slug)
        with (folder / "card.png").open("rb") as stream:
            header = stream.read(24)
        if (not header.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
                or len(header) != 24 or not all(struct.unpack(">II", header[16:24]))):
            raise ValueError("expected a PNG card for " + slug)
    print(f"Validated staged site with {len(slugs)} playable world(s).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--min-worlds", type=int, default=0)
    parser.add_argument("--strict-current-gallery", action="store_true",
                        help="verify source pins and regenerate every embedded world with the current local renderer")
    args = parser.parse_args()
    check(args.root, args.min_worlds, args.strict_current_gallery)

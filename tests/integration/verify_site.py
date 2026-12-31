"""Validate staged static worlds and cards without opening a network connection."""
import argparse
import hashlib
from html.parser import HTMLParser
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
                "runtime/engine.css", "runtime/hero.mjs", "repository.mjs",
                "scan-client.mjs", "session-token.mjs", "preview.mjs"}
    if {p.split("/", 1)[1] for p in paths} != required:
        raise ValueError("the index does not use all versioned site assets")
    assets = required | {"preview-worker.mjs", "github.mjs", "scan.mjs", "scan-facts.mjs", "import-roots.mjs", "rank.mjs", "scan-worker.mjs", "export.mjs", "runtime/engine.js", "runtime/pack.mjs"}
    # Only ship the public manifest and revision-keyed indexes. Check the
    # staged inventory against the source so a missing copy cannot go unnoticed.
    source = Path(__file__).resolve().parents[2] / "web" / "surveys"
    packs = {p.name for p in source.glob("*.json.gz")}
    if not packs or any(not re.fullmatch(r"[a-f0-9]{40}\.json\.gz", p) for p in packs):
        raise ValueError("expected source indexes named by full commit ID")
    for base in (root, folder):
        if {p.name for p in (base / "surveys").iterdir()} != packs | {"manifest.mjs"}:
            raise ValueError("unexpected source index inventory")
    assets.update({"survey.mjs", "surveys/manifest.mjs"})
    assets.update("surveys/" + name for name in packs)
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
        if asset == "app.mjs":
            # Start all direct imports with the entry point. Workers and
            # the offline export belong to their own, later requests.
            hints = re.findall(r'<link rel="modulepreload" href="\./' + folder.name + r'/([^"]+)"', page)
            if sorted("./" + name for name in hints) != sorted(imports):
                raise ValueError("module preloads do not match the app's startup imports")
        imports += re.findall(r"\bimport\(\s*['\"]([^'\"]+)['\"]\s*\)", code)
        # Worker module URLs are loaded by their owning module, not by
        # a main-thread modulepreload. They must use the same namespace.
        workers = re.findall(r"""new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)""", code)
        if asset == "preview.mjs" and "./preview-worker.mjs" not in workers:
            raise ValueError("preview worker is not linked from its versioned module")
        if asset == "scan-client.mjs" and "./scan-worker.mjs" not in workers:
            raise ValueError("scan worker is not linked from its versioned module")
        imports += workers
        for spec in imports:
            target = (src.parent / spec).resolve()
            if not spec.startswith("./") or folder.resolve() not in target.parents or not target.is_file():
                raise ValueError("unresolved or mixed-version module import: " + spec)
    if folder.name != "assets-" + digest.hexdigest()[:24]:
        raise ValueError("the asset namespace does not match its content")

class ShareHead(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta = {}
        self.canonical = None
        self.fallback = None
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'meta' and ('property' in attrs or 'name' in attrs):
            key = attrs.get('property', attrs.get('name'))
            if key in self.meta:
                raise ValueError('duplicate share metadata: ' + key)
            self.meta[key] = attrs.get('content')
        elif tag == 'link' and attrs.get('rel') == 'canonical':
            self.canonical = attrs.get('href')
        elif tag == 'a' and attrs.get('id') == 'world':
            self.fallback = attrs.get('href')


def check_share_pages(root):
    project = Path(__file__).resolve().parents[2]
    register = runpy.run_path(str(project / 'web/share_cards.py'))
    home, expected = register['HOME'], set(register['CARDS'])
    share = root / 'r'
    observed = {f.relative_to(share).parent.as_posix() for f in share.glob('*/*/index.html')}
    if observed != expected:
        raise ValueError('static share paths differ from repository register')
    digests = set()
    for repo in sorted(expected):
        folder = share / repo
        img = (folder / 'preview.png').read_bytes()
        if (not img.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')
                or struct.unpack('>II', img[16:24]) != (1200, 630)):
            raise ValueError('invalid static share card dimensions: ' + repo)
        digests.add(hashlib.sha256(img).digest())
        page = ShareHead()
        page.feed((folder / 'index.html').read_text('utf-8'))
        url = home + 'r/' + repo + '/'
        if (page.canonical != url or page.meta.get('og:url') != url
                or page.meta.get('og:image') != url + 'preview.png'
                or page.meta.get('twitter:image') != url + 'preview.png'
                or page.meta.get('og:title') != repo + ' · RepoQuest'
                or not page.meta.get('og:description')
                or page.fallback != '../../../?repo=' + repo):
            raise ValueError('missing or incorrect no-JavaScript share metadata: ' + repo)
    if len(digests) != len(expected):
        raise ValueError('static card illustrations must be distinct')
    print(f'Validated {len(expected)} unique static 1200×630 share cards.')


def check(root, minimum, strict_current_gallery=False):
    for path in ("index.html", "gallery.json", "runtime/engine.js", "runtime/engine.css"):
        if not (root / path).is_file() or not (root / path).stat().st_size:
            raise ValueError("missing staged file: " + path)
    check_assets(root)
    check_share_pages(root)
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

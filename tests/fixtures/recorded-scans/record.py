"""Record public trees with small import-fact projections, not upstream file bodies.

Usage: python record.py CHECKOUT_PARENT TREE_JSON_PARENT
The tree JSON must come from the pinned repository's recursive Git trees endpoint.
Regular source files and license files need to be present at their original paths.
The recorder never fetches a URL or executes code from any checkout.
"""
import ast
import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

PINS = [
    ("pallets/click", "fb0a8e1a6283e5267478120a6cc0a01909fff3b0", "LICENSE.txt"),
    ("sindresorhus/is", "ebf76d950e570188d1edb44dffdcb659de12e5ae", "license"),
    ("psf/requests", "c184a0aa7339f34552864ca8adcd1b9b5191e9ea", "LICENSE"),
    ("expressjs/express", "2b40687138943154feb41dbf378b3c795db54c72", "LICENSE"),
    ("BurntSushi/ripgrep", "496a9db8afade4e21334133af92fabff15f7cf4e", "LICENSE-MIT"),
]
OUT = Path(__file__).resolve().parent


def facts(path, src):
    """Module syntax reconstructed from import facts, without implementation text."""
    suffix = Path(path).suffix.lower()
    result = set()
    if suffix in (".py", ".pyi"):
        try:
            tree = ast.parse(src)
        except (SyntaxError, ValueError):
            return []
        for stmt in ast.walk(tree):
            if isinstance(stmt, ast.ImportFrom):
                name = "." * stmt.level + (stmt.module or "")
                result.add("from " + name + " import " + ",".join(n.name for n in stmt.names))
            elif isinstance(stmt, ast.Import):
                result.add("import " + ",".join(n.name for n in stmt.names))
    elif suffix in (".ts", ".js", ".mjs", ".cjs", ".tsx", ".jsx"):
        for line in src.splitlines():
            if line.lstrip().startswith(("//", "*", "/*")):
                continue
            for m in re.finditer(
                r"""(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)["'](\.{1,2}(?:/[^"'\s]*)?)["']""",
                line,
            ):
                result.add("import " + json.dumps(m[1]) + ";")
    elif suffix == ".rs":
        for line in src.splitlines():
            m = re.match(r"^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_]\w*)\s*;", line)
            if m:
                result.add("mod " + m[1] + ";")
            m = re.match(r"^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+((?:crate|super|self)::[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)", line)
            if m:
                result.add("use " + m[1] + ";")
    return sorted(result)


def git(checkout, *args):
    return subprocess.check_output(["git", "-C", str(checkout), *args], text=True).strip()


def checked_bytes(p, entry):
    data = p.read_bytes()
    oid = hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
    if len(data) != entry["size"] or oid != entry["sha"]:
        raise ValueError("Checkout differs from pinned tree: " + str(p))
    return data


def record(repo, commit, license_path, checkout_root, tree_root):
    name = repo.split("/")[1]
    checkout = checkout_root / name
    tree = json.loads((tree_root / (name + ".json")).read_bytes())
    if tree["truncated"] or git(checkout, "rev-parse", "HEAD") != commit or git(checkout, "rev-parse", "HEAD^{tree}") != tree["sha"]:
        raise ValueError("Unpinned or truncated checkout/tree: " + repo)
    # Compare every path/mode/object, not just the advertised root tree ID.
    listing = subprocess.check_output(["git", "-C", str(checkout), "ls-tree", "-r", "-t", "-z", commit])
    local_entries = set()
    for row in listing.rstrip(b"\0").split(b"\0"):
        info, p = row.split(b"\t", 1)
        mode, kind, oid = info.decode().split()
        local_entries.add((p.decode("utf-8"), kind, mode, oid))
    remote_entries = {(e["path"], e["type"], e["mode"], e["sha"]) for e in tree["tree"]}
    if local_entries != remote_entries or len(remote_entries) != len(tree["tree"]):
        raise ValueError("Recorded entry list differs from the pinned checkout: " + repo)
    rows, projections, nontext = [], {}, []
    for entry in tree["tree"]:
        p = entry["path"]
        rows.append([p, entry["type"], entry["mode"], entry["sha"], entry.get("size")])
        if p == license_path:
            license_text = checked_bytes(checkout / p, entry).decode()
        large_click_core = repo == "pallets/click" and p == "src/click/core.py"
        if entry["type"] != "blob" or entry["mode"] not in ("100644", "100755") or (entry["size"] > 131072 and not large_click_core):
            continue
        if Path(p).suffix not in {".py", ".pyi", ".js", ".ts", ".mjs", ".cjs", ".tsx", ".jsx", ".rs"}:
            continue
        data = checked_bytes(checkout / p, entry)
        try:
            src = data.decode("utf-8")
        except UnicodeDecodeError:
            nontext.append(p)
            continue
        if "\0" in src:
            nontext.append(p)
            continue
        if large_click_core:
            from record_core import projection
            items = projection(p, data)
        else:
            items = facts(p, src)
        if items:
            projections[p] = items
    payload = dict(repo=repo, commit=commit, tree=tree["sha"], rows=rows,
                   modules=projections, nontext=nontext, license_path=license_path, license=license_text)
    b = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with (OUT / (name + ".json.gz")).open("wb") as stream:
        with gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as zipped:
            zipped.write(b)
    print(name, len(rows), "entries;", len(projections), "files with module facts")


if __name__ == "__main__":
    for pin in PINS:
        record(*pin, Path(sys.argv[1]), Path(sys.argv[2]))

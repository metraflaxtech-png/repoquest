"""Record source inventories and import facts, not implementation bodies.

Run: python record_layouts.py NAME ARCHIVE.tar.gz (use the pinned Git archive
below). Each row keeps its path, original Git object ID, byte length and
normalized module references. The pinned project's license notice accompanies
the observations. Set REPOQUEST_LAYOUT_SOURCES to a parent directory containing
the original linux, rust and django checkouts to compare every selected path
and import against the untouched blobs in tests/test_layout_replays.mjs.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import runpy
import tarfile

HERE = Path(__file__).resolve().parent
SCAN = runpy.run_path(str(HERE.parents[2] / "skills/repoquest/scripts/scan.py"))
PINS = {
    "linux": ("torvalds/linux", "f69035c81d74357401522b7e4275fa6d7f482a85", "COPYING"),
    "rust": ("rust-lang/rust", "528ecff3ed43d8d150d368469243e80157b8df86", "LICENSE-MIT"),
    "django": ("django/django", "35e539aac40515feacab5a8518b1bb6f41199d2d", "LICENSE"),
}
# Complete source scopes, independent of any particular 80-file sample.
SCOPE = {
    "linux": r"Makefile|(?:(?:init|kernel|mm|fs|net|include|arch|drivers|block|security|lib)/[^/]+|(?:include/linux|net/core)/.+)\.[ch]",
    "rust": r"Cargo\.toml|x\.py|(?:compiler|library)/.+\.rs",
    "django": r"pyproject\.toml|django/.+\.py",
}


def projection(raw, lang):
    if lang not in ("Python", "Rust", "C"):
        return ""
    prefix = raw[:128*1024]
    if len(prefix) < len(raw):
        prefix = prefix[:1+max(prefix.rfind(b"\r"), prefix.rfind(b"\n"))]
    text = prefix.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
    clean, mask, _ = SCAN["lex"](text, lang)
    refs = set()
    for line, bare in zip(clean, mask):
        if lang == "C":
            ref = re.match(r'^\s*#\s*include\s*("[^"]+"|<[A-Za-z_][\w.-]*(?:/[\w.-]+)+>)', line, re.ASCII)
            if ref:
                refs.add("#include" + ref[1])
        elif lang == "Rust":
            item = re.search(r"\bmod\s+([A-Za-z_]\w*)\s*;", bare, re.ASCII)
            if item:
                refs.add("mod " + item[1] + ";")
            use = re.search(r"\buse\s+((?:crate|super|self)::[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)", bare, re.ASCII)
            if use:
                refs.add("use " + use[1] + ";")
        else:
            stmt = re.match(r"^\s*(?:from\s+([.\w]+)\s+)?import\s+(.+)", line, re.ASCII)
            if stmt:
                start = ("from " + stmt[1] + " ") if stmt[1] else ""
                names = [s.strip().split()[0] for s in stmt[2].strip("() ").split(",") if s.strip()]
                # A continued import exposes the base package on this line.
                refs.add(start + "import " + (",".join(names) or "("))
    return "\n".join(sorted(refs))


def record(name, archive):
    repo, commit, notice = PINS[name]
    files, license_text = [], None
    with tarfile.open(archive, "r|gz") as tar:
        for member in tar:
            if tar.pax_headers.get("comment") != commit:
                raise ValueError("Expected an upstream Git archive annotated with " + commit)
            if not member.isfile():
                continue
            path = member.name.partition("/")[2]
            if path == notice:
                license_text = tar.extractfile(member).read().decode()
            lang = SCAN["lang_for"](path)
            if not lang or not re.fullmatch(SCOPE[name], path):
                continue
            raw = tar.extractfile(member).read()
            oid = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
            facts = projection(raw, lang)
            if len(facts.encode()) > min(len(raw), 128*1024):
                raise ValueError("Projection exceeds original budget: " + path)
            files.append([path, oid, len(raw), facts])
    if not license_text or not files:
        raise ValueError("Incomplete recording")
    data = dict(repo=repo, commit=commit, license_path=notice, license=license_text, files=sorted(files))
    with (HERE / (name + ".layout.json.gz")).open("wb") as stream:
        with gzip.GzipFile(filename="", fileobj=stream, mode="wb", mtime=0) as gz:
            gz.write(json.dumps(data, separators=(",", ":")).encode())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name", choices=PINS)
    parser.add_argument("archive")
    args = parser.parse_args()
    record(args.name, args.archive)

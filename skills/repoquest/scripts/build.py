#!/usr/bin/env python3
"""Pack a RepoQuest scan and its renderer into a single offline document."""
import argparse
import html
import json
import os
from pathlib import Path, PureWindowsPath
import re
import sys
import tempfile

ASSETS = Path(__file__).resolve().parent.parent / "assets"
THEMES = ("overworld", "night", "autumn")
MARKER = b"<!doctype html>\n<!-- repoquest:world:v1 -->"
LIMIT = 32 * 1024 * 1024


def read_json(path, limit=LIMIT):
    with Path(path).open("rb") as stream:
        raw = stream.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("JSON exceeds the input size limit")
    return json.loads(raw.decode("utf-8"))


def relative_path(value):
    if (not isinstance(value, str) or not value
            or "\\" in value or PureWindowsPath(value).drive
            or any(p in (".", "..", "") for p in value.split("/"))
            or any(ord(c) < 32 for c in value)):
        raise ValueError("world paths must be relative repository paths")
    return value


def fields(value, required, optional=()):
    if not isinstance(value, dict) or not set(required) <= set(value) <= set(required) | set(optional):
        raise ValueError("unexpected world fields; use the version 1 scan format")


def validate_world(world):
    if not isinstance(world, dict) or world.get("schema_version") != 1:
        raise ValueError("expected a version 1 world from scan.py")
    fields(world, ("schema_version", "repo", "files", "regions", "cycles", "history", "warnings"))
    repo = world.get("repo", {})
    fields(repo, ("name", "commit", "total_files", "scanned_files", "truncated"))
    if not all(type(repo[k]) is int and repo[k] >= 0 for k in ("scanned_files", "total_files")):
        raise ValueError("invalid repository counts")
    if repo["commit"] is not None and not re.fullmatch(r"[a-fA-F0-9]{7,64}", repo["commit"]):
        raise ValueError("invalid repository commit")
    if not isinstance(repo["truncated"], bool) or not isinstance(world["warnings"], list):
        raise ValueError("invalid scan metadata")
    if not all(isinstance(x, str) for x in world["warnings"]):
        raise ValueError("invalid warning")
    if not isinstance(repo, dict) or not isinstance(repo.get("name"), str):
        raise ValueError("missing repository name")
    if "/" in repo["name"] or "\\" in repo["name"] or not repo["name"].strip():
        raise ValueError("expected a repository name, not a path")
    files = world.get("files")
    if not isinstance(files, list) or len(files) > 1000:
        raise ValueError("expected at most 1000 scanned files")
    if repo["scanned_files"] != len(files) or repo["total_files"] < len(files):
        raise ValueError("scan counts do not match the file list")
    indexed = {}
    for f in files:
        if not isinstance(f, dict):
            raise ValueError("invalid scanned file")
        fields(f, ("path", "language", "lines", "todos", "symbols", "imports", "imported_by"), ("bytes",))
        if "bytes" in f and (type(f["bytes"]) is not int or f["bytes"] < 0):
            raise ValueError("invalid file size")
        path = relative_path(f.get("path"))
        if path in indexed:
            raise ValueError("duplicate file path")
        indexed[path] = f
        if not isinstance(f.get("language"), str):
            raise ValueError("missing file language")
        if not all(type(f.get(key)) is int and f[key] >= 0 for key in ("lines", "todos")):
            raise ValueError("invalid file counts")
        if not all(isinstance(f.get(key), list) for key in ("imports", "imported_by", "symbols")):
            raise ValueError("missing file edges or symbols")
        if any(not isinstance(s, dict) or not isinstance(s.get("name"), str)
               or not isinstance(s.get("kind"), str) for s in f["symbols"]):
            raise ValueError("invalid symbol")
        for symbol in f["symbols"]:
            fields(symbol, ("name", "kind"))
    def check_edges(paths):
        if not isinstance(paths, list) or any(relative_path(p) not in indexed for p in paths):
            raise ValueError("world references an unscanned file")
    for f in files:
        check_edges(f["imports"])
        check_edges(f["imported_by"])
    for r in world["regions"]:
        fields(r, ("name", "paths"))
        if r["name"] != ".":
            relative_path(r["name"])
        check_edges(r["paths"])
    for cycle in world["cycles"]:
        check_edges(cycle)
    hist = world.get("history")
    if hist is not None:
        fields(hist, ("deleted", "changed", "contributors"))
        for contributor in hist["contributors"]:
            fields(contributor, ("name", "commits"))
            if not isinstance(contributor["name"], str) or type(contributor["commits"]) is not int:
                raise ValueError("invalid contributor")
        for deletion in hist["deleted"]:
            fields(deletion, ("path", "subject"))
            if not isinstance(deletion["subject"], str):
                raise ValueError("invalid commit subject")
        for change in hist["changed"]:
            fields(change, ("path", "count"))
            if type(change["count"]) is not int:
                raise ValueError("invalid change count")
        for r in hist["deleted"] + hist["changed"]:
            relative_path(r["path"])
    return indexed


def lore_options(f):
    path, lang, lines = f["path"], f["language"], f["lines"]
    npc = [f"My sign reads {path}.", f"Count my steps: {lines} lines of {lang}.",
           f"My map shows {len(f['imports'])} local imports.",
           f"{len(f['imported_by'])} files point this way."]
    quests = [f"Visit {path}", f"Inspect {path}"]
    for p in f["imports"]:
        npc.append(f"The trail from {path} leads to {p}.")
    if f["todos"]:
        quests.append(f"Find the chest at {path}")
        npc.append(f"There are {f['todos']} TODO or FIXME markers here.")
    for s in f["symbols"]:
        npc.append(f"Look for {s['name']} in {path}.")
    # Browser limits are measured in UTF-16 code units, not Python code points.
    def bounded(items, units):
        return [s for s in dict.fromkeys(items) if len(s.encode("utf-16-le")) <= units * 2]
    return bounded(npc, 320), bounded(quests, 120)


def validate_lore(lore, index):
    if lore is None:
        return {"npc": {}, "quests": []}
    if not isinstance(lore, dict) or set(lore) - {"npc", "quests"}:
        raise ValueError("lore must contain only npc and quests")
    npc, quests = lore.get("npc", {}), lore.get("quests", [])
    if not isinstance(npc, dict) or not isinstance(quests, list) or len(quests) > 8:
        raise ValueError("invalid lore; use at most 8 quests")
    for p, msg in npc.items():
        if p not in index or msg not in lore_options(index[p])[0]:
            raise ValueError("NPC line does not match a scanned fact; use --lore-options")
    seen = set()
    for q in quests:
        if not isinstance(q, dict) or set(q) != {"path", "title"}:
            raise ValueError("expected a quest with path and title")
        p = q["path"]
        if p not in index or q["title"] not in lore_options(index[p])[1]:
            raise ValueError("quest does not match a scanned fact; use --lore-options")
        if (p, q["title"]) in seen:
            raise ValueError("duplicate quest")
        seen.add((p, q["title"]))
    return {"npc": npc, "quests": quests}


def script_json(value):
    # A script element is terminated by HTML syntax even if its type is JSON.
    return json.dumps(value, ensure_ascii=True, allow_nan=False, sort_keys=True,
                      separators=(",", ":")).translate({60: r"\u003c", 62: r"\u003e", 38: r"\u0026"})


def render(world, theme="overworld", lore=None, assets=ASSETS):
    if theme not in THEMES:
        raise ValueError("unknown theme")
    index = validate_world(world)
    payload = {"world": world, "lore": validate_lore(lore, index), "theme": theme}
    js = (assets / "runtime/engine.js").read_text("utf-8")
    css = (assets / "runtime/engine.css").read_text("utf-8")
    if re.search(r"</script|<!--|<script", js, re.I) or re.search(r"</style", css, re.I):
        raise ValueError("runtime assets contain an unsafe raw-text delimiter")
    parts = dict(JS=js, CSS=css, THEME=theme, TITLE=html.escape(world["repo"]["name"]), DATA=script_json(payload))
    # One substitution pass: a placeholder-shaped filename is just a filename.
    return re.sub(r"@@(JS|CSS|TITLE|DATA|THEME)@@", lambda m: parts[m[1]],
                  (assets / "template.html").read_text("utf-8"))


def save_html(output, data):
    output = Path(output)
    if output.suffix.lower() not in (".html", ".htm"):
        raise ValueError("use an .html or .htm output path")
    if output.is_symlink():
        raise ValueError("refusing a symlink output")
    replace = output.exists()
    if replace:
        if not output.is_file():
            raise ValueError("output is not a regular file")
        with output.open("rb") as f:
            if f.read(len(MARKER)) != MARKER:
                raise ValueError("refusing to replace an unrelated HTML file")
    encoded = data.encode("utf-8")
    if not replace:
        # A concurrent creator wins; never overwrite a new, unrelated file.
        with output.open("xb") as target:
            target.write(encoded)
        return
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as temp:
        name = Path(temp.name)
        try:
            temp.write(encoded)
        except BaseException:
            temp.close()
            name.unlink()
            raise
    try:
        os.replace(name, output)
    finally:
        name.unlink(missing_ok=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("world", type=Path)
    ap.add_argument("-o", "--output", type=Path, default=Path("repoquest.html"))
    ap.add_argument("--theme", choices=THEMES, default="overworld")
    ap.add_argument("--lore", type=Path, help="optional checked field notes and visit quests")
    ap.add_argument("--lore-options", metavar="SCANNED_PATH", help="print valid lines and quests, without building")
    args = ap.parse_args(argv)
    try:
        world = read_json(args.world)
        if args.lore_options is not None:
            f = validate_world(world).get(args.lore_options)
            if f is None:
                raise ValueError("not a scanned file")
            npc, quests = lore_options(f)
            print(json.dumps({"path": f["path"], "npc": npc, "quests": quests}, ensure_ascii=True, indent=2))
        else:
            lore = read_json(args.lore, 1024 * 1024) if args.lore else None
            save_html(args.output, render(world, args.theme, lore))
            print(f"World: {args.output}")
        return 0
    except (ValueError, OSError, KeyError, TypeError, RecursionError) as e:
        ap.exit(1, f"repoquest: {e}\n")


if __name__ == "__main__":
    sys.exit(main())

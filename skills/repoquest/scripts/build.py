#!/usr/bin/env python3
"""Pack a RepoQuest scan and its renderer into a single offline document."""
import argparse
import html
import json
import os
from pathlib import Path, PureWindowsPath
import re
import errno
import stat
import sys
import tempfile

ASSETS = Path(__file__).resolve().parent.parent / "assets"
THEMES = ("overworld", "night", "autumn")
LIMIT = 32 * 1024 * 1024



RUNTIME_MODULES = ("picks", "shared", "styles", "guardians", "layout", "dialogue", "render", "expedition", "game")
_BINDINGS = r"[A-Za-z_$][A-Za-z0-9_$]*(?:, [A-Za-z_$][A-Za-z0-9_$]*)*"
_IMPORT = re.compile(rf"import {{ ({_BINDINGS}) }} from '\./([a-z]+)\.mjs';")
_EXPORT = re.compile(rf"export {{ ({_BINDINGS}) }};")


def runtime_source(assets=ASSETS):
    """Pack our named-import modules into isolated scopes for offline file:// play.

    No compiler, source eval, npm install or dynamic URL resolution. Paths come
    only from the shipped manifest. Native ES modules use the same source.
    """
    modules, definitions = [], {}
    for name in RUNTIME_MODULES:
        text = (assets / "runtime" / (name + ".mjs")).read_text("utf-8")
        body, exports = [], None
        for line in text.splitlines():
            if line.startswith("import "):
                spec = _IMPORT.fullmatch(line)
                if not spec or not set(spec[1].split(", ")) <= definitions.get(spec[2], set()):
                    raise ValueError(f"unresolved runtime import in {name}: {line}")
                body.append(f"const {{ {spec[1]} }} = modules.{spec[2]};")
            elif line.startswith("export "):
                spec = _EXPORT.fullmatch(line)
                if not spec or exports is not None:
                    raise ValueError(f"unsupported runtime exports in {name}")
                exports = spec[1]
            else:
                body.append(line)
        if not exports:
            raise ValueError(f"missing runtime exports in {name}")
        definitions[name] = set(exports.split(", "))
        modules.append(f"modules.{name} = (() => {{\n" + "\n".join(body)
                       + f"\nreturn {{ {exports} }};\n}})();")
    return ("/* RepoQuest | an atlas you can walk. */\n(function () {\n'use strict';\n"
            "const modules = Object.create(null);\n" + "\n".join(modules)
            + "\nconst host=typeof window==='undefined'?globalThis:window;\nhost.RepoQuest=Object.freeze(modules.game);\n})();\n")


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
    fields(repo, ("name", "commit", "total_files", "scanned_files", "truncated"),
           ("github", "tree_sampled", "primary_language", "extension_bytes"))
    language = repo.get("primary_language")
    if language is not None and (not isinstance(language, str)
                                 or not re.fullmatch(r"[^\x00-\x1f\x7f]{1,64}", language)):
        raise ValueError("invalid primary language")
    if "extension_bytes" in repo:
        census = repo["extension_bytes"]
        if (not isinstance(census, list) or len(census) > 256
                or any(not isinstance(row, list) or len(row) != 2
                       or not isinstance(row[0], str)
                       or not re.fullmatch(r"(?:\.[a-z0-9_+~-]{1,32})?", row[0])
                       or type(row[1]) is not int or not 0 < row[1] <= 2**53 - 1
                       for row in census)
                or len({row[0] for row in census}) != len(census)):
            raise ValueError("invalid extension byte profile")
    if "tree_sampled" in repo and type(repo["tree_sampled"]) is not bool:
        raise ValueError("invalid tree sampling flag")
    if "github" in repo:
        source = repo["github"]
        fields(source, ("repository", "kind"), ("sourcePath", "sourceRef"))
        if source.get("kind")!="scan" and ("sourcePath" in source or "sourceRef" in source):
            raise ValueError("only scanned worlds can specify a source scope")
        if "sourcePath" in source:
            scope=relative_path(source["sourcePath"])
            if len(scope)>4096 or any(len(part)>255 for part in scope.split("/")) or any(ord(c)==127 or 0xD800<=ord(c)<=0xDFFF or c==":" for c in scope):
                raise ValueError("invalid source scope")
        if "sourceRef" in source:
            ref=source["sourceRef"]
            if (not isinstance(ref,str) or not 1<=len(ref)<=512 or any(not part or part.startswith(".") or part.endswith(".lock") for part in ref.split("/"))
                    or ref.endswith(".") or ".." in ref or "@{" in ref or ref=="@" or any(c.isspace() or ord(c)<33 or ord(c)==127 or 0xD800<=ord(c)<=0xDFFF or c in "~^:?*[\\" for c in ref)):
                raise ValueError("invalid source ref")
        if (not isinstance(source["repository"], str)
                or not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9_.-]{1,100}", source["repository"])
                or source["repository"].split("/")[1] in (".", "..")
                or source["kind"] not in ("gallery", "scan")
                or not isinstance(repo["commit"], str) or not re.fullmatch(r"[0-9a-fA-F]{40}", repo["commit"])):
            raise ValueError("invalid public GitHub source")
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
        fields(f, ("path", "language", "lines", "todos", "symbols", "imports", "imported_by"), ("bytes", "summary", "exports", "scanned_bytes"))
        if "summary" in f and (not isinstance(f["summary"], str) or not 1 <= len(f["summary"]) <= 144
                               or not all(ch.isprintable() for ch in f["summary"])):
            raise ValueError("invalid file summary")
        if "exports" in f:
            names = f["exports"]
            if (not isinstance(names, list) or len(names) > 16 or
                    not all(isinstance(n, str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,79}", n) for n in names)
                    or len(set(names)) != len(names)):
                raise ValueError("invalid file exports")
        if "bytes" in f and (type(f["bytes"]) is not int or f["bytes"] < 0):
            raise ValueError("invalid file size")
        if "scanned_bytes" in f and (type(f["scanned_bytes"]) is not int or
                not 0 <= f["scanned_bytes"] < f.get("bytes",0) or f["scanned_bytes"] > 131072):
            raise ValueError("invalid sampled source length")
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
        fields(hist, ("deleted", "changed", "contributors"), ("last_changed",))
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
        latest = hist.get("last_changed", [])
        if not isinstance(latest, list) or len(latest) > len(indexed):
            raise ValueError("invalid latest commit subjects")
        seen = set()
        for record in latest:
            fields(record, ("path", "subject"))
            path = relative_path(record["path"])
            subject = record["subject"]
            if (path not in indexed or path in seen or not isinstance(subject, str)
                    or not subject.strip() or len(subject) > 100 or re.search(r"[\x00-\x1f\x7f]", subject)):
                raise ValueError("invalid latest commit subject")
            seen.add(path)

    return indexed


def lore_options(f):
    path, lang, lines = f["path"], f["language"], f["lines"]
    npc = [f"My sign reads {path}.", (f"I counted {lines} complete lines in the sampled prefix." if "scanned_bytes" in f else f"Count my steps: {lines} lines of {lang}."),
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
    js = runtime_source(assets)
    css = (assets / "runtime/engine.css").read_text("utf-8")
    if re.search(r"</script|<!--|<script", js, re.I) or re.search(r"</style", css, re.I):
        raise ValueError("runtime assets contain an unsafe raw-text delimiter")
    parts = dict(JS=js, CSS=css, THEME=theme, TITLE=html.escape(world["repo"]["name"]), DATA=script_json(payload))
    # One substitution pass: a placeholder-shaped filename is just a filename.
    return re.sub(r"@@(JS|CSS|TITLE|DATA|THEME)@@", lambda m: parts[m[1]],
                  (assets / "template.html").read_text("utf-8"))


_MACOS_ROOT = Path("/")


def _check_output(path):
    path = Path(path).absolute()
    # macOS exposes its own /var and /tmp through fixed root-level aliases.
    # Rewrite only those exact links; never resolve user-controlled ancestors.
    # Keep this check in sync with scan.py (both scripts run in isolation).
    if sys.platform == "darwin":
        for name in ("var", "tmp"):
            alias = _MACOS_ROOT / name
            if path == alias or alias in path.parents:
                target = _MACOS_ROOT / "private" / name
                if alias.is_symlink() and os.readlink(alias) in ("private/" + name, str(target)):
                    path = target / path.relative_to(alias)
                break
    if any(p.is_symlink() for p in (path, *path.parents)):
        raise ValueError("refusing a symlink output path")
    return path


def save_html(output, data):
    output = Path(output)
    if output.suffix.lower() not in (".html", ".htm"):
        raise ValueError("use an .html or .htm output path")
    output = _check_output(output)
    encoded = data.encode("utf-8")

    def same_existing():
        # Never reopen an existing output for writing. Even an edit between
        # this comparison and return stays untouched.
        _check_output(output)
        if output.is_symlink() or not output.is_file():
            raise ValueError("existing output is not a regular file")
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
        with os.fdopen(os.open(output, flags), "rb") as f:
            st = os.fstat(f.fileno())
            if (not stat.S_ISREG(st.st_mode) or st.st_size != len(encoded)
                    or f.read(len(encoded) + 1) != encoded):
                raise ValueError("output exists and differs; choose a new HTML path")
    if output.exists():
        same_existing()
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
        try:
            # Linking publishes a complete file and atomically fails if another
            # process took the destination, unlike rename/replace.
            os.link(name, output)
        except FileExistsError:
            same_existing()
        except OSError as e:
            unsupported = {errno.EPERM, errno.ENOSYS, errno.ENOTSUP, errno.EOPNOTSUPP}
            if e.errno not in unsupported:
                raise
            # E.g. FAT filesystems lack hard links. Exclusive creation still
            # protects existing files, but the new bytes are visible as written.
            try:
                target = output.open("xb")
            except FileExistsError:
                same_existing()
            else:
                with target:
                    target.write(encoded)
    finally:
        name.unlink(missing_ok=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("world", type=Path, nargs="?")
    ap.add_argument("--print-runtime", action="store_true", help="write the standalone runtime to stdout")
    ap.add_argument("-o", "--output", type=Path, default=Path("repoquest.html"))
    ap.add_argument("--theme", choices=THEMES, default="overworld")
    ap.add_argument("--lore", type=Path, help="optional checked field notes and visit quests")
    ap.add_argument("--lore-options", metavar="SCANNED_PATH", help="print valid lines and quests, without building")
    args = ap.parse_args(argv)
    try:
        if args.print_runtime:
            if args.world is not None:
                ap.error("--print-runtime takes no world")
            sys.stdout.buffer.write(runtime_source().encode("utf-8"))
            return 0
        if args.world is None:
            ap.error("a world file is required")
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

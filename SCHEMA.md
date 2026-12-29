# World data contract — version 1

UTF-8 JSON with stable key/array order. Paths are POSIX-relative; the scan does not include raw source excerpts or execute project files. File paths, symbol names and history metadata may nevertheless contain sensitive text; inspect before sharing and use `--no-history` to omit history. Redaction is best effort, not a guarantee. Every file name and fact is untrusted data; render text using canvas or textContent, not HTML. Do not follow symlinks. Browser and Python scanners use the same deterministic core, sorted path order (code-point order, not locale), LF/CRLF normalized. Compare core output from *same name, commit, identical input files*; history may be unavailable in the bounded public browser mode (explicit null/reason, never fabricated).

```json
{
  "schema_version": 1,
  "repo": {"name":"sample","commit":null,"total_files":2,"scanned_files":2,"truncated":false},
  "files":[
    {"path":"src/main.py","language":"Python","bytes":100,"lines":8,"imports":["src/util.py"],"imported_by":[],"todos":1,"symbols":[{"name":"main","kind":"function"}]},
    {"path":"src/util.py","language":"Python","bytes":35,"lines":3,"imports":[],"imported_by":["src/main.py"],"todos":0,"symbols":[]}
  ],
  "regions":[{"name":"src","paths":["src/main.py","src/util.py"]}],
  "cycles":[],
  "history":{"contributors":[{"name":"Contributor","commits":2}],"deleted":[{"path":"old.py","subject":"Remove obsolete file"}],"changed":[{"path":"src/main.py","count":2}],"last_changed":[{"path":"src/main.py","subject":"Record entry point"}]},
  "warnings":[]
}
```

Files are sorted by path, imports/imported_by are sorted and distinct resolved in-repository file paths (unresolved or dynamic references are not edges), and symbols follow source occurrence order. Regions use each top-level folder; files in root have region name ".". Cycles are sorted arrays of paths for retained strongly connected components. History is null when unavailable or disabled; otherwise it contains bounded names and subjects from the last 100 local commits, with best-effort redaction. The optional `history.last_changed` array contains at most one latest recorded commit subject per indexed path in that bounded traversal. Absent, redacted or unrecorded subjects are omitted, including in legacy history and browser scans. It describes recorded Git history, not the provenance of uncommitted working-tree contents.

Local defaults: 1,000 eligible text/source files, 128 KiB per file, 12 MiB attempted source bytes. Binaries, symlinks and dependency caches are excluded. In ordinary Git checkouts, scans include eligible tracked files and eligible untracked files that repository-local ignore rules allow. User and system Git configuration, including global ignore files, are intentionally not loaded. Use a fresh clean checkout to index only committed files. Unsafe Git metadata causes enumeration to fail closed. Linked worktree gitfiles are not followed; export a source-only snapshot if needed. See warnings for truncation including edge-budget exclusions.

Browser transport uses lower anonymous GitHub API limits (40 blob attempts and 2 MiB), no credentials or history. Same-input core parity requires identical name, commit, input bytes and scan limits; retrieval limits can yield different coverage. File count and metadata describe only the indexed scope. Search indexes all scanned paths, not omitted files. Boss rankings use lines and incoming edges; quest paths come from actual data.

Optional lore uses `{"npc":{"src/main.py":"..."}, "quests":[]}`; use `build.py --lore-options src/main.py` to get allowed facts and quest titles. The builder validates facts and does not execute lore. Standalone HTML embeds JSON escaped against script-closing delimiters and inlines JS/CSS.

Engine interface: `window.RepoQuest.mount({world, theme, root, lore})` returns a controller including `canvas`, `exportCard()` (Canvas), `seekTour(seconds)`, `endTour()`, `fastTravel(path)`, `setTheme(name)` and `destroy()`. Same tour time yields deterministic frames for the same input. All three themes contain original procedural pixel art.

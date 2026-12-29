# World data contract — version 1

UTF-8 JSON with stable key/array order. Paths are POSIX-relative, no absolute paths, source excerpts, secrets, or executable HTML. Every file name and fact is untrusted data; render text using canvas or textContent, not HTML. Do not follow symlinks. Browser and Python scanners use the same deterministic core, sorted path order (code-point order, not locale), LF/CRLF normalized. Compare core output from *same name, commit, identical input files*; history may be unavailable in the bounded public browser mode (explicit null/reason, never fabricated).

```json
{
  "schema_version": 1,
  "repo": {"name":"sample","commit":null,"total_files":2,"scanned_files":2,"truncated":false},
  "files":[
    {"path":"src/main.py","language":"Python","lines":8,"imports":["src/util.py"],"imported_by":[],"todos":1,"symbols":[{"name":"main","kind":"function"}]},
    {"path":"src/util.py","language":"Python","lines":3,"imports":[],"imported_by":["src/main.py"],"todos":0,"symbols":[]}
  ],
  "regions":[{"name":"src","paths":["src/main.py","src/util.py"]}],
  "cycles":[],
  "history":{"contributors":[{"name":"Contributor","commits":2}],"deleted":[{"path":"old.py","subject":"Remove obsolete file"}],"changed":[{"path":"src/main.py","count":2}]},
  "warnings":[]
}
```

Files sorted by path, imports/imported_by are sorted and distinct resolved in-repo file paths (unresolved external references not edges), symbols sorted or source occurrence order documented consistently. Regions use each top-level folder; files in root have region name ".". Cycles: sorted arrays of paths for each nontrivial strongly connected component (self-edges allowed if actually detected). History null when unavailable or disabled, otherwise capped sorted arrays, no email addresses, no raw contents. Warnings are strings, may reflect retrieval mode. Deterministic scan limits: scan at most 1000 source/text files with per-file 128 KiB and total 12 MiB cap, skip binaries/symlinks/dependency caches and generated output; record total eligible count/truncation. Cap browser API raw fetch reasonably for anonymous quota; identical core outputs under same limits and supported files, explicitly state limits. Engine may group large regions; search any scanned file; do not claim omitted files are visible. Boss rankings by lines/imported_by, all quests actual file paths. Optional lore mapping `{"npc":{"src/main.py":"..."}, "quests":[]}` only if valid and grounded; never execute. Build embeds JSON escaped against script closing, JS/CSS inline. Engine interface `window.RepoQuest.mount({world, theme, root, lore})`, returns controller with `exportCard()` (Canvas or data URL), `flythrough()` or deterministic demo action for capture; coordinate exact API between lanes.

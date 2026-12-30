# World data contract — version 1

UTF-8 JSON with stable key/array order. Paths are POSIX-relative; the scan never executes project files or embeds their source bodies. It may retain a short description from the file header. File paths, header text, symbol names and history metadata may contain sensitive text; inspect before sharing and use `--no-history` to omit history. Redaction is best effort, not a guarantee. Every file name and fact is untrusted data; render text using canvas or textContent, not HTML. Do not follow symlinks. Browser and Python scanners use the same deterministic core, sorted path order (code-point order, not locale), LF/CRLF normalized. Compare core output from *same name, commit, identical input files*; history may be unavailable in the bounded public browser mode (explicit null/reason, never fabricated).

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

For maps of a known public GitHub repository, optional `repo.github` records `repository` (an explicit `owner/name`) and `kind` (`gallery` or `scan`). Source links use the full pinned commit and encoded Git path; local scans never guess a public owner from a folder name.

Go module imports nominate package files for reading, but the final file links require an observed qualified selector and a unique matching top-level exported declaration in the selected package. Blank/dot imports, grouped declarations, uncaptured files and other indirect relationships can therefore be absent. This is a bounded static map, not a Go type checker. Maven-style source paths similarly nominate Java files; observed package/type declarations determine the final links.

Optional file fields: `summary` holds at most 144 characters from an opening module docstring, header comment or Markdown heading. Only a short plain-text description is kept; suspicious or code-like lines are omitted, not anonymized. `exports` names up to 16 explicitly marked names in common Python (literal single-line `__all__` or same-name re-exports), JS/TS, Rust or Go forms. These are static observations, not a complete public API; declarations in `symbols` need not be exported. Older worlds without either field still work.

Files are sorted by path, imports/imported_by are sorted and distinct resolved in-repository file paths (unresolved or dynamic references are not edges), and symbols follow source occurrence order. Local worlds use each top-level folder; large browser surveys may use actual nested source folders as districts to keep monorepo areas recognizable. Region paths are mapped files under that directory, and files in root have region name ".". Cycles are sorted arrays of paths for retained strongly connected components. History is null when unavailable or disabled; otherwise it contains bounded names and subjects from the last 100 local commits, with best-effort redaction. The optional `history.last_changed` array contains at most one latest recorded commit subject per indexed path in that bounded traversal. Absent, redacted or unrecorded subjects are omitted, including in legacy history and browser scans. It describes recorded Git history, not the provenance of uncommitted working-tree contents.

Local defaults: 1,000 eligible text/source files, 128 KiB per file or source prefix, 12 MiB attempted source bytes. Binaries, symlinks and dependency caches are excluded. In ordinary Git checkouts, scans include eligible tracked files and eligible untracked files that repository-local ignore rules allow. User and system Git configuration, including global ignore files, are intentionally not loaded. Use a fresh clean checkout to index only committed files. Unsafe Git metadata causes enumeration to fail closed. Linked worktree gitfiles are not followed; export a source-only snapshot if needed. See warnings for truncation including edge-budget exclusions.

The browser uses bounded GitHub metadata requests and pinned raw-file reads in a Web Worker. An optional token is stored only for the browser session and sent only to api.github.com; private repositories are refused. Same-input core parity requires identical name, commit, input bytes and scan limits; retrieval limits can yield different coverage. The eligible-file denominator counts path candidates, not necessarily accepted UTF-8 text. Search indexes the mapped paths, not omitted files. Guardian selection uses observed file size, source facts and mapped connections. Each question has four distinct, evidence-backed choices; limited or ambiguous facts are not used to make unsupported questions.

Optional lore uses `{"npc":{"src/main.py":"..."}, "quests":[]}`; use `build.py --lore-options src/main.py` to get allowed facts and quest titles. The builder validates facts and does not execute lore. Standalone HTML embeds JSON escaped against script-closing delimiters and inlines JS/CSS.

Engine interface: `window.RepoQuest.mount({world, theme, root, lore})` returns a controller including `canvas`, `exportCard()` (Canvas), `seekTour(seconds)`, `endTour()`, `captureFrameAt(elapsed)` (Canvas; samples the current real encounter without changing its state), `fastTravel(path)`, `setTheme(name)` and `destroy()`. Same tour time yields deterministic frames for the same input. All three themes contain original procedural pixel art.

<a id="scan-limits-and-privacy"></a>

## Scan limits and privacy

- **Local:** up to 1,000 eligible source/text files, 128 KiB per file or source prefix and 12 MiB attempted bytes overall. Dependency caches, binaries and symlinks are excluded. See the map's warnings; its index is not necessarily the whole repository.
- **Browser:** up to 80 accepted files and 80 pinned raw-file attempts, 128 KiB per file or source prefix, 2 MiB decoded source bytes and an adaptive network budget targeting a fast map, with a hard 15-second limit (building and displaying the verified sample takes additional time). Coverage counts eligible-by-path candidates; unreadable UTF-8 or binary candidates may not become map locations. The separate metadata API has a bounded response size and anonymous quota; a shared network may exhaust it. Token use is optional, public repositories only; the browser does not fetch Git history. Use a local checkout or a prebuilt world if a fresh scan is unavailable or partial.
- **Slow browser reads:** A source request gets up to 2.2 seconds; a dropped request still spends its attempt and reserved bytes. Large surveys can show a still preview from the first readable pinned files. It does not replace a game, export a map or change a share link. Near the time target, a substantial sample may finish without its remaining stragglers. A slowly streaming source tree can start up to eight small reads at a time, only from complete rows under its pinned tree ID. The whole listing is still validated first. If it is truncated, an early file must be confirmed by the bounded fallback listing before it can appear. Missing source is never reported as a mapped file. Slow repository metadata can delay both the preview and the playable map.
- **Partial maps:** when the eligible tree exceeds the file, byte or request budget, sampling starts with entry points in source districts (including individual crates and packages), follows observed local source imports, then fills remaining places by file role. In a large browser map, major areas get a first pass before deeper files compete for places. Literal imports seen in fetched files nominate shared targets; this is not a whole-repository import census. Competing subfolders aim for a quarter of the file budget each; small or sparse areas give unused places back. Tests come before documentation and examples. Paths and edges in the exported map remain sorted; only mapped files become endpoints.
- **Generated output:** in a recognized RepoQuest checkout, known generated gallery worlds and capture metadata are excluded before the eligible-file count and scan budget; ordinary authored HTML is still eligible. This avoids counting prebuilt worlds as the tool's source.
- **Connections:** lightweight static rules resolve common imports. Dynamic paths, aliases and runtime calls can be missed. A missing route does not prove two files are unrelated.
- **Privacy:** maps can reveal paths, short header descriptions, symbols, dependency edges, contributor names and local Git commit subjects. Inspect them before sharing. `--no-history` omits history, not the present file index. Redaction is best effort; paths and commit subjects may themselves be sensitive.
- **Git boundaries:** a normal checkout's repository-local ignore rules apply even when scanning a subfolder. Nested checkouts are skipped. Linked worktrees or inaccessible Git metadata fail closed with an empty partial map. In a regular checkout, history covers at most 100 commits and eligible untracked files may appear. Global Git ignore rules are not loaded. Use a fresh, clean checkout to map committed files only.

Large source locations retain the tree or filesystem size in `bytes`. If
`scanned_bytes` is present, only that many leading bytes ending at a complete
line boundary were analyzed; line, symbol, export, marker and import counts
are observations for this prefix, not whole-file totals. A file whose first
line exceeds the budget may have zero observed lines. Oversize non-source
inputs are omitted. Prefix data is pinned by source revision; a prefix is
not represented as verification of the complete blob.

A scoped browser scan may record the original `repo.github.sourceRef` and
repository-relative `sourcePath`; file paths remain rooted at the repository,
not the selected subfolder. `repo.tree_sampled: true` means `total_files` is
a lower bound on eligible paths discovered, not a repository-wide inventory.

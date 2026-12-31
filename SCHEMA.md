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

A browser scan may include `repo.primary_language`: GitHub’s repository-wide language (a string of 1–64 characters, or `null` if unknown). The biome and palette depend on this value and the canonical repository name, not the files that finish loading.

Go module imports identify candidate packages, but the final file links require an observed qualified selector and a unique matching top-level exported declaration in the selected package. Blank/dot imports, grouped declarations, uncaptured files and other indirect relationships can therefore be absent. This is a bounded static map, not a Go type checker. Maven-style source paths identify candidate Java files; observed package/type declarations determine the final links.

Optional file fields: `summary` holds at most 144 characters from an opening module docstring, header comment or Markdown heading. Only a short plain-text description is kept; suspicious or code-like lines are omitted, not anonymized. `exports` names up to 16 explicitly marked names in common Python (literal single-line `__all__` or same-name re-exports), JS/TS, Rust or Go forms. These are static observations, not a complete public API; declarations in `symbols` need not be exported. Older worlds without either field still work.

Files are sorted by path, imports/imported_by are sorted and distinct resolved in-repository file paths (unresolved or dynamic references are not edges), and symbols follow source occurrence order. Local worlds use each top-level folder; large browser surveys may use actual nested source folders as districts to keep monorepo areas recognizable. Region paths are mapped files under that directory, and files in root have region name ".". Cycles are sorted arrays of paths for retained strongly connected components. History is null when unavailable or disabled; otherwise it contains bounded names and subjects from the last 100 local commits, with best-effort redaction. The optional `history.last_changed` array contains at most one latest recorded commit subject per indexed path in that bounded traversal. Absent, redacted or unrecorded subjects are omitted, including in legacy history and browser scans. It describes recorded Git history, not the provenance of uncommitted working-tree contents.

Local defaults: 1,000 eligible text/source files, 128 KiB per file or source prefix, 12 MiB attempted source bytes. Binaries, symlinks and dependency caches are excluded. In ordinary Git checkouts, scans include eligible tracked files and eligible untracked files that repository-local ignore rules allow. User and system Git configuration, including global ignore files, are intentionally not loaded. Use a fresh clean checkout to index only committed files. Unsafe Git metadata causes enumeration to fail closed. Linked worktree gitfiles are not followed; export a source-only snapshot if needed. See warnings for truncation including edge-budget exclusions.

The browser uses bounded GitHub metadata requests and pinned raw-file reads in a Web Worker. An optional token is stored only for the browser session and sent only to api.github.com; private repositories are refused. Same-input core parity requires identical name, commit, input bytes and scan limits; retrieval limits can yield different coverage. The eligible-file denominator counts path candidates, not necessarily accepted UTF-8 text. Search indexes the mapped paths, not omitted files. Guardian selection uses observed file size, source facts and mapped connections. Each question has four distinct, evidence-backed choices; limited or ambiguous facts are not used to make unsupported questions.

Optional lore uses `{"npc":{"src/main.py":"..."}, "quests":[]}`; use `build.py --lore-options src/main.py` to get allowed facts and quest titles. The builder validates facts and does not execute lore. Standalone HTML embeds JSON escaped against script-closing delimiters and inlines JS/CSS.

Engine interface: `window.RepoQuest.mount({world, theme, root, lore})` returns a controller including `canvas`, `exportCard()` (Canvas), `seekTour(seconds)`, `endTour()`, `captureFrameAt(elapsed)` (Canvas; samples the current real encounter without changing its state), `fastTravel(path)`, `setTheme(name)` and `destroy()`. Same tour time yields deterministic frames for the same input. All three themes contain original procedural pixel art.

<a id="scan-limits-and-privacy"></a>

## Scan limits and privacy

- **Local:** up to 1,000 eligible source/text files, 128 KiB per file or source prefix and 12 MiB attempted bytes overall. Dependency caches, binaries and symlinks are excluded. See the map's warnings; its index is not necessarily the whole repository.
- **Browser:** up to 80 mapped files and 80 pinned file requests, with a 128 KiB per-file limit and a 2 MiB total budget for decoded source fetched during the scan. The 9-second network budget includes worker startup. The page stops waiting for the worker after 9.35 seconds. Coverage counts eligible paths, not just readable text. GitHub metadata has separate size and quota limits; a shared network may exhaust the anonymous quota. Token use is optional, public repositories only; the browser does not build a contributor or change history. Use a local checkout or a prebuilt world if a fresh scan is unavailable or partial.
- **File selection:** large browser scans choose paths before requesting file contents from GitHub. The planner takes turns across source areas, ranking entry points and implementation files first. With four or more top-level source folders, each folder and all its descendants together get at most a quarter of the final sample. This also bounds every nested folder, including `include/linux`. With fewer source roots, the planner can split a shared container such as `src/vs` into its implementation areas. If even those cannot supply four shares, the scan uses the available areas. The cap is determined before file requests and never relaxed because of slow file responses. An incomplete tree missing required sibling areas can stop the scan instead of publishing a misleading map.
- **Slow reads:** a file gets up to 2.2 seconds (up to 5 seconds for a large project’s root `go.mod`), subject to the overall deadline. A cancelled read still counts against both request and byte limits. If fewer files arrive, the planner trims the lowest-ranked files from overrepresented areas first. When too few files arrive from an area, the map can retain confirmed tree paths and sizes with `scanned_bytes: 0` and a warning. Those entries supply no source facts. A still preview is not a playable or exportable map.
- **Source indexes:** for [selected public revisions](web/surveys/pins.json), the site serves a compact index built from a pinned source archive. The browser verifies the index digest and checks the live GitHub commit and root tree IDs. For a newer revision, a bounded [GitHub comparison](web/surveys/README.md) can establish which indexed files are unchanged. Only those unchanged files can supply facts. The same-origin index request contains the commit ID, not a token. For an unverified revision, an invalid or missing index, or a folder-scoped scan, the browser reads the live GitHub tree instead. The index covers selected paths, not the entire repository. It includes file metadata, ranking hints and source observations, not saved worlds or resolved links. The browser still requests source from GitHub and resolves links between mapped files.
- **Indexed observations:** if an index covers more of a file than its live read, import references, line counts and TODO counts can come from that longer observation. The map warns when it uses indexed observations. Symbols, summaries and exports come only from downloaded text and may be incomplete. An index cannot override a failed source integrity check.
- **Generated output:** in a recognized RepoQuest checkout, known generated gallery worlds and capture metadata are excluded before the eligible-file count and scan budget; ordinary authored HTML is still eligible. This avoids counting prebuilt worlds as the tool's source.
- **Connections:** lightweight static rules resolve common imports. Dynamic paths, aliases and runtime calls can be missed. A missing route does not prove two files are unrelated.
- **Privacy:** maps can reveal paths, short header descriptions, symbols, dependency edges, contributor names and local Git commit subjects. Inspect them before sharing. `--no-history` omits history, not the present file index. Redaction is best effort; paths and commit subjects may themselves be sensitive.
- **Git boundaries:** a normal checkout's repository-local ignore rules apply even when scanning a subfolder. Nested checkouts are skipped. Linked worktrees or inaccessible Git metadata fail closed with an empty partial map. In a regular checkout, history covers at most 100 commits and eligible untracked files may appear. Global Git ignore rules are not loaded. Use a fresh, clean checkout to map committed files only.

`bytes` is the file size in the tree or on disk. For a partial file,
`scanned_bytes` gives the byte length of the analyzed prefix through the
last complete line, including any longer indexed observation. It does not
measure network traffic. Counts describe that prefix, not the entire file.
A file whose first line exceeds the budget may have zero observed lines.
Oversize non-source inputs are omitted. A prefix does not verify the complete
blob.

A scoped browser scan may record the original `repo.github.sourceRef` and
repository-relative `sourcePath`; file paths remain rooted at the repository,
not the selected subfolder. `repo.tree_sampled: true` means `total_files` is
a lower bound on eligible paths discovered, not a repository-wide inventory.

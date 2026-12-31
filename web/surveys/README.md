# Source indexes for large public trees

A recursive GitHub tree can take longer to transfer than the whole scan budget.
For a few public revisions, the browser can read a smaller source inventory
instead. It first asks GitHub for the repository and current commit. Both the
commit and its root tree ID match [the manifest](manifest.mjs), or the
scanner independently proves that an indexed path is unchanged. For a known
canonical public repository with a different head, it can request one
bounded GitHub comparison of the indexed and current commit IDs. It checks
both ends and the merge base, the complete ancestry (at most eight linear
commits) and the changed-file list (strictly fewer than 300 files). No branch
names are used in the comparison.

For a default-branch scan, up to three modified entries can be checked
against the new tree, downloaded at the new revision and verified by blob
ID. The browser resolves the imports again and checks how many of the
previous links survive. New paths can also disprove a fallback import: an
unread file never supplies a new edge.

A merge, a large change, a move, a new module boundary or a change that
removes too many links may prevent that repair. In that case, the browser
can show the **original indexed revision** only if GitHub confirms its
commit and root tree. The map says which revision is shown, and links and
exports keep that revision. An explicit branch, commit or folder never
silently switches to the snapshot. Unknown projects and unavailable
indexes still use ordinary tree discovery. Permission and quota errors
are not evidence of a revision.

The index download goes to this site's own `surveys/<commit>.json.gz`.
It sends neither credentials nor a referrer. The host can see which public
revision was requested. The scanner checks the SHA-256 of the response,
bounds decompression, validates the inventory and ranks paths before requesting
file contents. It still reads pinned source files from GitHub.

## What the files contain

Each index covers a pool of candidates, not a particular map. A row contains
the path, Git blob ID, full byte length, file mode, scanned byte count, line and
TODO counts, normalized import syntax and a ranking weight. Counts and import
references use at most the first 128 KiB of each original blob, stopping at
a complete line for a partial read. Go entries also record package, declaration
and unshadowed selector names. The syntax is an input to the resolver, not
verbatim source, and must not be used for descriptions, exports or symbols.
Unmapped Go siblings in `other` prevent incorrect single-file package matches.
JavaScript and TypeScript pools also carry `blockers`: existing archive leaf
paths that can take precedence over a chosen target (including alternate
extensions, directory indexes and nearer manifest boundaries). These names
come from the pinned archive before filtering candidate files. They include
regular files and links, but make no assertion about source content or file
mode. They are never map nodes or source facts. Both reads of full source and
indexed observations honor these paths, so omitting a real `.js` file cannot
redirect its import to a sampled `.ts` sibling. All competing paths are retained
when needed, not just the first one.

The scanner can use these observations for an interrupted read or a shorter
prefix at the same revision, or after a complete comparison has proved the
particular path unchanged at the requested revision. It resolves the imports
again against the selected paths. No edges, completed worlds, art or source
implementations are stored here. The map warns when it uses indexed facts.

The builder filters unsupported files, dependencies, generated output and
most tests. It excludes support folders at every depth when making new inventories.
It finds densely connected neighborhoods across core folders, with
a separate budget per sibling after expanding dominant containers. A few
order hints keep module boundaries, shared definitions and minority language
implementations in contention. Weights only rank candidates and are not
observations of links at the current revision. The inventory preserves alternative
candidates, including less prominent directories, within a 120 KiB compressed
budget. The browser applies its own selection and coverage rules.

## Rebuild and review

[The pin register](pins.json) records each public repository, exact commit,
GitHub root tree ID and archive SHA-256. For each row save the Git archive
from `https://codeload.github.com/<repository>/tar.gz/<commit>` as
`<commit>.tar.gz` in a local directory. Use Python 3.9+ and Node 22+.
From the repository root:

```sh
python web/surveys/build.py /path/to/archives --output /path/to/rebuilt
node --test web/survey.test.mjs
```

Use a separate output directory to compare files before replacing the
checked-in indexes. The builder makes no network calls. It checks the archive
digest and embedded commit annotation, streams regular files without
extracting paths, computes Git blob IDs and runs the scanner's lexical and
resolution helpers. It never runs code from the archive. Compression can
vary by Node and zlib version; compare the decoded SHA-256 values as well.
Unchanged legacy packs (Django, Linux and Rust) were made with the
[previous builder](https://github.com/metraflaxtech-png/repoquest/tree/f6ef4b0404f3698369f0947279b035cd52949e03/web/surveys).
Use that revision to reproduce those three inventories.

For a refresh, obtain the new commit and its tree ID from GitHub, review
the corresponding archive and record its SHA-256. Rebuild all indexes, remove
superseded packs, inspect the changed paths and syntax, and compare replayed
imports with the original blobs before publishing. Do not relabel an older
pack as a different revision.

## Upstream licenses

These projects retain their own licenses. The links point to the original
notices at the indexed revisions. See also [third-party notices](../../THIRD_PARTY_NOTICES.md).

- [django/django at 35e539aac4](https://github.com/django/django/tree/35e539aac40515feacab5a8518b1bb6f41199d2d): [BSD-3-Clause](https://github.com/django/django/blob/35e539aac40515feacab5a8518b1bb6f41199d2d/LICENSE), [Python notices](https://github.com/django/django/blob/35e539aac40515feacab5a8518b1bb6f41199d2d/LICENSE.python)
- [kubernetes/kubernetes at 5ef17c6b4a](https://github.com/kubernetes/kubernetes/tree/5ef17c6b4a149a2794e53b2951490948ed3f6135): [Apache-2.0](https://github.com/kubernetes/kubernetes/blob/5ef17c6b4a149a2794e53b2951490948ed3f6135/LICENSE)
- [microsoft/vscode at 2b340e8284](https://github.com/microsoft/vscode/tree/2b340e82846db589c2575b1aee8aa9edb49c1479): [MIT](https://github.com/microsoft/vscode/blob/2b340e82846db589c2575b1aee8aa9edb49c1479/LICENSE.txt)
- [react/react at 599f5cd016](https://github.com/react/react/tree/599f5cd016e136d27f191af4312be13d20284397): [MIT](https://github.com/react/react/blob/599f5cd016e136d27f191af4312be13d20284397/LICENSE)
- [rust-lang/rust at 16c1e12ad7](https://github.com/rust-lang/rust/tree/16c1e12ad7d2c99998ff054021b22fd862b4ec96): [MIT](https://github.com/rust-lang/rust/blob/16c1e12ad7d2c99998ff054021b22fd862b4ec96/LICENSE-MIT), [Apache-2.0](https://github.com/rust-lang/rust/blob/16c1e12ad7d2c99998ff054021b22fd862b4ec96/LICENSE-APACHE)
- [torvalds/linux at f69035c81d](https://github.com/torvalds/linux/tree/f69035c81d74357401522b7e4275fa6d7f482a85): [GPL-2.0 with Linux syscall note](https://github.com/torvalds/linux/blob/f69035c81d74357401522b7e4275fa6d7f482a85/COPYING)
- [vercel/next.js at 79f98abfd9](https://github.com/vercel/next.js/tree/79f98abfd939604c135813443611706605669e6c): [MIT](https://github.com/vercel/next.js/blob/79f98abfd939604c135813443611706605669e6c/license.md)
- [nodejs/node at 997494d80c](https://github.com/nodejs/node/tree/997494d80c8513290627b6ed54cafb3ebf9c4593): [MIT and bundled notices](https://github.com/nodejs/node/blob/997494d80c8513290627b6ed54cafb3ebf9c4593/LICENSE)
- [angular/angular at cc84d0dcd2](https://github.com/angular/angular/tree/cc84d0dcd204001988a4ff0214d71c4066f46199): [MIT](https://github.com/angular/angular/blob/cc84d0dcd204001988a4ff0214d71c4066f46199/LICENSE)
- [golang/go at 371ba8d4f3](https://github.com/golang/go/tree/371ba8d4f3f1af045923d00f53984f48568b7818): [BSD-3-Clause](https://github.com/golang/go/blob/371ba8d4f3f1af045923d00f53984f48568b7818/LICENSE)
- [microsoft/TypeScript at 89f33179f4](https://github.com/microsoft/TypeScript/tree/89f33179f4362995cc4a9d523e49493f52127b31): [Apache-2.0](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/LICENSE.txt)

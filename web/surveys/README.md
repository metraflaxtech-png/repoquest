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

Files that changed, moved or disappeared never reuse their old source facts.
The scanner discards their candidate rows and resolves imports against the
remaining paths. Changed paths can block ambiguous import fallbacks but
cannot become map nodes from the comparison alone. The scanner falls back
to ordinary discovery for an ambiguous path, an incomplete comparison, a
change to an import-resolution manifest, Go package inventory or ambiguous
direct-path module target, an unknown repository, a folder scan, or a
missing, slow or corrupt index. There is no
nearest-version lookup. Permission and rate-limit errors still apply.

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
most tests. It includes authored automation and example source trees.
It favors well-connected modules within independent source areas and
shared definitions across areas. Weights only rank candidates and are not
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
- [microsoft/vscode at 2408febaae](https://github.com/microsoft/vscode/tree/2408febaae5dc4518a9a6a7fa1d6a3c49c7363e6): [MIT](https://github.com/microsoft/vscode/blob/2408febaae5dc4518a9a6a7fa1d6a3c49c7363e6/LICENSE.txt)
- [react/react at 599f5cd016](https://github.com/react/react/tree/599f5cd016e136d27f191af4312be13d20284397): [MIT](https://github.com/react/react/blob/599f5cd016e136d27f191af4312be13d20284397/LICENSE)
- [rust-lang/rust at 16c1e12ad7](https://github.com/rust-lang/rust/tree/16c1e12ad7d2c99998ff054021b22fd862b4ec96): [MIT](https://github.com/rust-lang/rust/blob/16c1e12ad7d2c99998ff054021b22fd862b4ec96/LICENSE-MIT), [Apache-2.0](https://github.com/rust-lang/rust/blob/16c1e12ad7d2c99998ff054021b22fd862b4ec96/LICENSE-APACHE)
- [torvalds/linux at f69035c81d](https://github.com/torvalds/linux/tree/f69035c81d74357401522b7e4275fa6d7f482a85): [GPL-2.0 with Linux syscall note](https://github.com/torvalds/linux/blob/f69035c81d74357401522b7e4275fa6d7f482a85/COPYING)
- [vercel/next.js at 63358c8c38](https://github.com/vercel/next.js/tree/63358c8c38c4593efb5c4f3bae92b0550f611c24): [MIT](https://github.com/vercel/next.js/blob/63358c8c38c4593efb5c4f3bae92b0550f611c24/license.md)

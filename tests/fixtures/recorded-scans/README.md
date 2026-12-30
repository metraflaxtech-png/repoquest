# Recorded repository scans

These fixtures exercise the browser's real transport, selection and import resolution without making network requests in CI. Each of the five original recordings below contains the entire recursive GitHub tree for a pinned public commit: path, type, mode, original object ID and byte length. Directory entries have no byte length. The license text from the same revision is included in the recording.

| Repository | Commit | Tree entries | Core path |
| --- | --- | ---: | --- |
| [pallets/click](https://github.com/pallets/click/tree/fb0a8e1a6283e5267478120a6cc0a01909fff3b0) | fb0a8e1 | 275 | src/click/ |
| [sindresorhus/is](https://github.com/sindresorhus/is/tree/ebf76d950e570188d1edb44dffdcb659de12e5ae) | ebf76d9 | 23 | source/ |
| [psf/requests](https://github.com/psf/requests/tree/c184a0aa7339f34552864ca8adcd1b9b5191e9ea) | c184a0a | 153 | src/requests/ |
| [expressjs/express](https://github.com/expressjs/express/tree/2b40687138943154feb41dbf378b3c795db54c72) | 2b40687 | 293 | lib/ |
| [BurntSushi/ripgrep](https://github.com/BurntSushi/ripgrep/tree/496a9db8afade4e21334133af92fabff15f7cf4e) | 496a9db | 290 | crates/ |

The default replay is **not a copy of upstream source**. It encodes observed module declarations, pads each projected blob to its original byte length, and calculates its own object ID before it goes through the production verifier. Privacy filters, request limits, path ordering, per-file and aggregate byte limits, and verification of the bytes returned are still active. The projection is for testing selection and roads, not line counts, narrative, or media.

To compare against full, unmodified source offline, set `REPOQUEST_RECORDED_SOURCES` to a directory containing the five pinned checkouts, named `click`, `is`, `requests`, `express` and `ripgrep`. Use unmodified Git blob bytes (no newline conversion). The same tests then use the **original** tree IDs. The fixture harness checks complete original files against their tree IDs, even when the production transport requests only a prefix. A prefix response on its own does not verify the full Git blob.

```sh
node --test tests/test_recorded_scans.mjs
REPOQUEST_RECORDED_SOURCES=/path/to/checkouts node --test tests/test_recorded_scans.mjs
```

The `is` snapshot contains five TypeScript files. There are only **four distinct local file-to-file imports** across the entire revision, including the tests. A repeated import/export of the same target counts once; external package imports are not local roads. The test asserts the four exact pairs rather than manufacturing ten.

To regenerate the recordings, save each pinned tree's GitHub `GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1` response to `TREE_JSON_PARENT/{repo}.json` and run `python tests/fixtures/recorded-scans/record.py CHECKOUT_PARENT TREE_JSON_PARENT`. The recorder checks each commit and root tree against the checkout and verifies blob IDs before extracting facts. Do not replace a recording with current default-branch data.


## Core package recordings

The seven `*.core.json.gz` fixtures are bounded **package slices**, not whole-repository tree captures or network benchmarks. They contain a pinned commit, root tree ID, original license text and path, and up to 112 source paths with each original blob ID, byte length and compact syntax facts. Within each scope, selection orders files by directory depth, then path; the scanner still applies its 80-file and 2 MiB budgets. Source implementations are not copied into the tests.

| Pinned revision | Scope |
| --- | --- |
| [Next.js](https://github.com/vercel/next.js/tree/0197fe2c843eaedd7e39cfef8f8fb9e86351842c/packages/next/src/server/app-render) | `packages/next/src/server/app-render` |
| [VS Code](https://github.com/microsoft/vscode/tree/19d8695c7850ce9de247e151530a3effdb22649f/src/vs/base/common) | `src/vs/base/common` |
| [Rust](https://github.com/rust-lang/rust/tree/b0e6c1421e0f4ff5f5ea58798c3e3448e2353e16/compiler/rustc_ast/src) | `compiler/rustc_ast/src` |
| [Django](https://github.com/django/django/tree/f0c5318930dc1e3ec43fbba909c98e943210189c/django/db/models) | `django/db/models` |
| [Cobra](https://github.com/spf13/cobra/tree/7e347144575b042e329f09a3d14110197f6d293a) | Go source, tests and `go.mod` |
| [Zod](https://github.com/colinhacks/zod/tree/43ef1883df72bf73116cd49c5f9e5be057a6ced1/packages/zod/src/v4/core) | `packages/zod/src/v4/core` |
| [Gson](https://github.com/google/gson/tree/e44a74aa314719656369f5f6773fe0d358f8a8cd/gson/src/main/java/com/google/gson) | `gson/src/main/java/com/google/gson` |

`node --test tests/test_core_slices.mjs` checks exact import witnesses and at least ten distinct local links in each slice. With `REPOQUEST_CORE_SOURCES=/path/to/bare-repositories`, it reads the original blobs instead and verifies every hash and byte length before scanning. Provide `next.js.git`, `vscode.git`, `rust.git`, `django.git`, `cobra.git`, `zod.git` and `gson.git` with each pinned revision and selected blobs already present. Run `python tests/fixtures/recorded-scans/record_core.py /path/to/bare-repositories` to regenerate. For partial clones, `--prefetch` explicitly fetches the selected blobs from their configured origin. Neither mode executes code from the recorded projects.

The ordinary Click tree replay also covers the 173,671-byte `src/click/core.py` (blob `661cbb7b008bd99a91d25630087f734af999409f`). Its bounded prefix includes the import of `help_option` from `.decorators`. The production output preserves the original file size and separately records the observed complete-line bytes.

The VS Code browser regression combines the base/common slice with `vscode.mixed.json.gz` from the same pin. The supplement contains every declaration path under src/typings and src/vscode-dts, boot entry points, and bounded samples from the editor, platform and workbench districts. It records original IDs and sizes; implementation projections contain observed imports, while declaration projections are blank. The transport test synthesizes GitHub-shaped listings and verifies the projected bytes, exercising both recursive and shallow discovery. This is a mixed slice, not a copy of the entire tree. Regenerate it with `python tests/fixtures/recorded-scans/record_vscode.py /path/to/vscode.git --prefetch`.

The separate `vscode.spread.json.gz` cross-section tests breadth and link density
together. It contains the paths, original blob IDs, original byte lengths and
projected relative module specifiers from **whole directories** in the four
core districts at the same VS Code pin (including the previously dominant
observable and contribution folders). The directory selection is fixed in
`record_spread.py`, independently of which files the scanner picks. It is not
an entire upstream checkout or a live network timing. To regenerate, run
`python tests/fixtures/recorded-scans/record_spread.py vscode-19d8695.tar.gz`
with the upstream Git archive for the exact commit. The recorder checks the
archive's commit annotation and includes its licence. The transport replay
verifies projected bytes using their own IDs, not the original Git blob IDs.

The VS Code spread replay also exercises a slow browser scan. It applies the
four recorded metadata durations from a cold v1.3.2 paste (3.108, 0.842,
0.581 and 3.679 seconds) to this projection, then stalls two raw responses.
The unit test uses virtual time. For actual browser-wall timings through the
form, worker, preview frame and playable canvas, stage the site and run
`python web/check_survey_window.py SITE --browser CHROME`. This intercepts
all hosts; raw request delays are controlled, not a recording of the CDN.
Cancellation, an HTTP refusal and a bad blob must remove the preview without
changing the prior game's route or export. CI runs those behavior checks
without a machine-speed assertion. Neither replay replaces live release QA.

The three `*.imports.json.gz` fixtures hold literal import references, local
configuration, Go declaration/selector facts and the discovered path inventory
for 80-file source surveys. They do not contain upstream implementation bodies.
Expected edges were recorded from the original Git blobs with the browser's
128 KiB prefix limit, 2 MiB total source budget and 12-file response waves.
These fixtures check the graph, not network time or a claim that every live run
selects the same files. For an independent byte-for-byte replay, set
`REPOQUEST_IMPORT_SOURCES` to a directory with `next`, `react` and `kube` Git
object stores containing the revisions/blobs in the fixtures. Then run
`node --test tests/test_import_replays.mjs`. No network is used.

The cold streaming variant uses the observed 1.461-second response-start
and 3.679-second completion of the source-tree request. It exposes that
fixture's exact bytes to the real worker in twelve controlled chunks. Use
`--buffered` for the adverse all-at-once response or `--quick` for UI
behavior without wall-clock assertions. Streamed rows never publish a
half-validated tree; the scanner still checks the completed listing and
ordinary blob verification before emitting any preview.

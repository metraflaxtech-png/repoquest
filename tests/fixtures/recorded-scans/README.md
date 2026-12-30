# Recorded repository scans

These fixtures exercise the browser's real transport, selection and import resolution without making network requests in CI. Each gzip JSON contains the entire recursive GitHub tree for a pinned public commit: path, type, mode, original object ID and byte length. Directory entries have no byte length. The license text from the same revision is included in the recording.

| Repository | Commit | Tree entries | Core path |
| --- | --- | ---: | --- |
| [pallets/click](https://github.com/pallets/click/tree/fb0a8e1a6283e5267478120a6cc0a01909fff3b0) | fb0a8e1 | 275 | src/click/ |
| [sindresorhus/is](https://github.com/sindresorhus/is/tree/ebf76d950e570188d1edb44dffdcb659de12e5ae) | ebf76d9 | 23 | source/ |
| [psf/requests](https://github.com/psf/requests/tree/c184a0aa7339f34552864ca8adcd1b9b5191e9ea) | c184a0a | 153 | src/requests/ |
| [expressjs/express](https://github.com/expressjs/express/tree/2b40687138943154feb41dbf378b3c795db54c72) | 2b40687 | 293 | lib/ |
| [BurntSushi/ripgrep](https://github.com/BurntSushi/ripgrep/tree/496a9db8afade4e21334133af92fabff15f7cf4e) | 496a9db | 290 | crates/ |

The default replay is **not a copy of upstream source**. It encodes observed module declarations, pads each projected blob to its original byte length, and calculates its own object ID before it goes through the production verifier. Privacy filters, request limits, path ordering, per-file and aggregate byte limits, and verification of the bytes returned are still active. The projection is for testing selection and roads, not line counts, narrative, or media.

To compare against full, unmodified source offline, set `REPOQUEST_RECORDED_SOURCES` to a directory containing the five pinned checkouts, named `click`, `is`, `requests`, `express` and `ripgrep`. Use unmodified Git blob bytes (no newline conversion). The same tests then use the **original** tree IDs and verify that each read matches.

```sh
node --test tests/test_recorded_scans.mjs
REPOQUEST_RECORDED_SOURCES=/path/to/checkouts node --test tests/test_recorded_scans.mjs
```

The `is` snapshot contains five TypeScript files. There are only **four distinct local file-to-file imports** across the entire revision, including the tests. A repeated import/export of the same target counts once; external package imports are not local roads. The test asserts the four exact pairs rather than manufacturing ten.

To regenerate the recordings, save each pinned tree's GitHub `GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1` response to `TREE_JSON_PARENT/{repo}.json` and run `python tests/fixtures/recorded-scans/record.py CHECKOUT_PARENT TREE_JSON_PARENT`. The recorder checks each commit and root tree against the checkout and verifies blob IDs before extracting facts. Do not replace a recording with current default-branch data.

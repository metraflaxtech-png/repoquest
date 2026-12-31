# Contributing

Start with a small map. If a file has the wrong language, a bridge goes to the
wrong module or a quest can't be finished, the most useful report is the
smallest directory tree that shows it. Include the command, what you expected
to see and what appeared. Don't attach private code or a world from a private
checkout without reviewing its contents.

## Run the checks

From the repository root, with Python 3.9 or later and Node.js 22:

```sh
python3 -m unittest discover -s tests -p "test_*.py"
python3 tests/integration/run_node_tests.py
python3 web/stage.py --output ../repoquest-site
python3 tests/integration/verify_site.py ../repoquest-site --min-worlds 8 --strict-current-gallery
```

If Chrome is installed, run `python3 tests/integration/chromium_probe.py` for the
same browser check as CI. It walks through a complete quest with the actual
controls and exports a PNG at desktop and phone widths. No browser is downloaded.
To check the installed skill against real directories, use
`python3 tests/integration/check_installed.py /path/to/a /path/to/b`.

For the staged web demo (including its real paste, movement and keeper controls),
install Python Playwright and use your installed Chrome:

```sh
python3 -m pip install playwright==1.62.0
python3 web/check_page.py ../repoquest-site --browser /path/to/chrome
```

The tests use local fixtures. Don't add a test that depends on a live GitHub
response or a personal account. To change the scanner, write an example that
fails first. Python and browser scans of identical inputs must agree on the
core world; compare history only when both inputs actually contain it. See
[SCHEMA.md](SCHEMA.md) before changing a field.

## Check your change in the game

Build a world from a real checkout and open the HTML with networking disabled.
For a control or layout change, try both a keyboard and a narrow touch viewport.
For a file fact or quest, compare its text with the file or the scan. An
unresolved import is not a dependency. A folder called `db` alone doesn't
establish that an application connects to a database.

For visual changes, attach a small before/after screenshot or clip from the
running renderer. Don't substitute a mockup. Gallery additions need a public,
permissively licensed source, its exact commit, a source notice, a playable
world and a real PNG card. Never include upstream source, credentials, full
local paths or unreviewed history in an example.

Keep one change per pull request. Describe what a player or maintainer can now
do differently and list the checks you ran. Keep the five READMEs aligned
when changing a command, limit or compatibility note.

## Find the right module

The browser scanner reads repository facts in `web/scan-facts.mjs`.
`web/rank.mjs` chooses which files to read next; `web/scan.mjs` assembles
the mapped world. The runtime lives under `skills/repoquest/assets/runtime/`:
`layout.mjs` places buildings and connects streets, `render.mjs` draws them,
`dialogue.mjs` writes keeper notes, and `guardians.mjs` builds questions.
`game.mjs` connects these pieces to player input and accessible controls.

Edit the ES modules directly. The Python builder reads the shipped modules
and packages them into a single classic script, so opening an exported HTML
file still needs neither a server nor an internet connection. To inspect the
same script used by Pages and offline exports, run:

```sh
python3 skills/repoquest/scripts/build.py --print-runtime
```

## Add a building style

The renderer is in `skills/repoquest/assets/runtime/`. Find the existing
`LANGUAGE_STYLES`, `structure` and roof helpers with `git grep`. A language
palette describes masonry, roof and highlight colours; a folder or file role
chooses the architecture. Neither should change what the scanner reports.

1. Pick a supported language or district role and a silhouette that is easy
   to distinguish from its neighbours. Use the existing pixel primitives and
   deterministic file seed, not a new image, random source or web request.
2. Keep the doorway, collision footprint and roads usable. Exercise the
   overworld, autumn and night palettes, with small adjacent files as well as
   a large core lodge. Do not rely solely on colour to distinguish roles.
3. Add a small regression fixture in `tests/test_runtime.mjs`: assert the
   role/style's drawing behaviour, deterministic captures and unchanged file
   facts and interactions. Verify on a real browser at desktop and phone
   widths; attach before/after screenshots from the actual renderer.
4. If there is a new file language, update both `scan.py` and `web/scan-facts.mjs`
   and prove identical scan facts for a matching fixture. Do not infer an
   import or declaration that the scanner does not know.

The single-file exporter packs the same runtime as the online site. Build and
open a fresh offline world as part of the check.

## Add a guardian question type

Find `bossQuestions` and the guardian tests (`git grep bossQuestions`). Each
question is tied to one scanned file and its recorded facts, not guessed code
behaviour. Use existing question collection, answer, and progress machinery.

1. Write a clear prompt that does not give away the answer. Select the answer
   from the existing world schema; do not expose a new answer key to the UI.
2. Collect candidates of the same category from the same mapped repository
   (for an import question, use plausible same-language file paths). Exclude
   *all* valid answers before choosing three distinct wrong answers. The four
   options must contain exactly one correct value. If there are fewer than
   three plausible decoys, skip the question type for that file; don't
   invent facts or weaken the rule to a short-answer question.
3. Keep guardian rounds distinct, deterministic and independent of new
   network calls. Invalid answers must not earn progress; clearing or
   revisiting a guardian must not award it twice.
4. In `tests/test_runtime.mjs`, add a suitable map, a sparse map where this
   question cannot be asked, and a map with multiple true values that must
   never serve as decoys. Independently derive the answer from fixture facts.
   Verify choices, keyboard and pointer selection, and inspect the full
   text and four options at a narrow viewport.

## Release and recording checks (maintainers)

Do not move an existing tag or publish a release while a required job is
queued or cancelled. The macOS job uses the standard public Intel runner;
its tests remain mandatory, as do both Linux entries and Windows. A runner
allocation failure has no executed test steps and is not a passing run.

- Check the candidate diff, complete tests and local browser/fixture checks.
  Regenerate the eight registered worlds and real captures with the final
  runtime (see [recording guide](media/README.md)). Review every caption and
  the GIF duration. Record actual asset hashes and timing; never use a mockup.
- Land the reviewed candidate and wait for the exact main **push** CI run to
  complete successfully, not just a different commit's pull request checks.
  Create the new, immutable version tag at that same reviewed main commit.
- Wait for the exact tag **push** CI run and run the read-only release gate:

  ```sh
  python3 tools/check_release_ci.py --sha <40-character-sha> --tag v1.3.0 --main-run <run-id> --tag-run <run-id>
  ```

  It requires four real jobs and successful test steps on the correct SHA
  and ref. If any job failed to acquire a runner, keep publication blocked
  and rerun failed jobs once after capacity clears. Do not skip the OS or
  change a failed check to optional. Keep the exact run links with the release.
- Publish the tag's matching release notes and recorded files only after the
  gate passes; the Pages workflow now deploys each checked push to main. Verify
  the public version, gallery routes and `?repo=pallets/click` in a clean browser.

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
python3 tests/integration/verify_site.py ../repoquest-site --min-worlds 6
```

If Chrome is installed, run `python3 tests/integration/chromium_probe.py` for the
same browser check as CI. It walks through a complete quest with the actual
controls and exports a PNG at desktop and phone widths. No browser is downloaded.
To check the installed skill against real directories, use
`python3 tests/integration/check_installed.py /path/to/a /path/to/b`.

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

# Recording the atlas

The eight repository clips and the guardian encounter are recordings from the
game canvas. Each pixel comes from the same renderer used by the playable
worlds. The banner is an illustration.

First generate or stage the eight [registered public worlds](../examples/sources.json)
with the current checkout. The recorder rejects an unexpected source revision
or an HTML world built with an older engine. It does not fetch repositories.

```sh
python3 media/capture_gallery.py --worlds web/worlds \
  --click-checkout /path/to/pallets-click --output ../atlas-recording
```

Use a new output directory. The normal backend is Playwright with Chromium;
pass `--browser /path/to/chrome` to select an installed executable. For an
existing 3D Slicer installation with Qt WebEngine, pass `--slicer /path/to/Slicer`.
The intro and caption checks use Chromium in both modes. If recording the other
clips in Qt, use `--intro-browser` to select a separate Chromium executable.
The recorder also needs Pillow, FFmpeg and ffprobe. None is needed to play or
build a world. See the [single-world export guide](../skills/repoquest/references/export.md)
for setup, headless Qt platform plugins and individual PNG or video exports.

The recording contains:

* **Eight 768×432 map-only animated world tours:** all eight gallery worlds, including Click’s source-prioritized 80-file scan.
* **One 768×432 guardian encounter:** a real wrong answer holds the shield;
  three distinct verified answers break the seals. The recorder checks each against the actual scan, and that
  revisiting the cleared guardian does not award the quest twice.
* **Eight 960×540 gallery cards** exported directly by the game.
* **A 1200×630 social preview:** a frame from the recorded RepoQuest map
  paired with the project’s own wordmark. Its crop and revision are in the manifest.
* **A 75-second silent release film** in MP4 and WebM. Six ten-second chapters
  open with each world's field card, followed by fifteen seconds of the actual
  Click guardian challenge.
* **An eight-second GIF under 2 MB from the staged demo:** see the featured
  world at full frame, then paste Click, open its world,
  walk, talk to a keeper and defeat a guardian. The browser scanner reads real
  pinned Git objects from the supplied Click checkout, without making network
  requests. The edit shows the controls, not a benchmark of scan speed.

The capture rejects cut-off tour captions and measures text bounds at all 900
source frame times, including the repeated title slates and the fight.
FFprobe counts every decoded MP4 and WebM frame; Pillow decodes every GIF frame.

Open the contact sheets and play the decoded files before replacing any media.
The [capture manifest](capture-manifest.json) records the exact input and output
hashes, dimensions, durations and guardian result. Keep the movies with the
GitHub release; copy the GIF, nine WebPs, social preview and gallery cards to their matching
paths. The annotated [legend crops](legend/sources.json) identify their own
source scene and rectangle; they are game renders rather than separate sprite
drawings.

To recapture the eight legend tiles, use the current eight worlds and a clean
Branchweft checkout at the separate archive revision recorded in
[the legend source register](legend/sources.json):

```sh
python3 media/capture_legend.py --checkout . --worlds web/worlds \
  --history-checkout /path/to/clean-branchweft-at-5edb880 \
  --browser /path/to/chrome --output ../legend-captures
```

The archive tiles come from that historical checkout, not invented current
files or contributors. The legend command uses Playwright/Chromium or Slicer, and Pillow.

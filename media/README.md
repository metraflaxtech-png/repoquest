# Recording the atlas

The four repository clips and the guardian encounter are recordings from the
game canvas. Each pixel comes from the same renderer used by the playable
worlds. The banner is an illustration.

First generate or stage the eight [registered public worlds](../examples/sources.json)
with the current checkout. The recorder rejects an unexpected source revision
or an HTML world built with an older engine. It does not fetch repositories.

```sh
python3 media/capture_gallery.py --worlds web/worlds --output ../atlas-recording
```

Use a new output directory. The normal backend is Playwright with Chromium;
pass `--browser /path/to/chrome` to select an installed executable. For an
existing 3D Slicer installation with Qt WebEngine, pass `--slicer /path/to/Slicer`.
The recorder also needs Pillow, FFmpeg and ffprobe. None is needed to play or
build a world. See the [single-world export guide](../skills/repoquest/references/export.md)
for setup, headless Qt platform plugins and individual PNG or video exports.

The recording contains:

* **Four 768×432 animated world tours:** RepoQuest, Click (source-prioritized 80-file scan), LSD and Color.
* **One 768×432 guardian encounter:** a real wrong answer holds the shield;
  three distinct verified answers break the seals. The recorder checks each against the actual scan, and that
  revisiting the cleared guardian does not award the quest twice.
* **Eight 960×540 gallery cards** exported directly by the game.
* **A 75-second silent release film** in MP4 and WebM. Six ten-second chapters
  open with each world's field card, followed by fifteen seconds of the actual
  Click guardian challenge.
* **A short inline GIF** cut from the same film: four repository worlds, then
  the shield and the victory. Sampling adjusts to keep the 768px GIF under
  3 MiB without hiding the fight.

Open the contact sheets and play the decoded files before replacing any media.
The [capture manifest](capture-manifest.json) records the exact input and output
hashes, dimensions, durations and guardian result. Keep the movies with the
GitHub release; copy the GIF, five WebPs and gallery cards to their matching
paths. The annotated [legend crops](legend/sources.json) identify their own
source scene and rectangle; they are game renders rather than separate sprite
drawings.

To recapture the eight legend tiles, use the current eight worlds and a clean
Branchweft checkout at the separate archive revision recorded in
[the legend source register](legend/sources.json):

```sh
python3 media/capture_legend.py --checkout . --worlds web/worlds \
  --history-checkout /path/to/clean-branchweft-at-5edb880 \
  --slicer /path/to/Slicer --output ../legend-captures
```

The archive tiles come from that historical checkout, not invented current
files or contributors. The legend command needs Slicer and Pillow.

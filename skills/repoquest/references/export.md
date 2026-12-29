# Capture a world

Build the HTML first. The local game needs no media tools to play. Headless capture is a separate step: check `python3 scripts/export_media.py --help` for its browser and encoder requirements. Keep outputs outside the scanned tree, or use a clean output folder.

```sh
python3 scripts/export_media.py repoquest.html --card world.png
python3 scripts/export_media.py repoquest.html --gif tour.gif --webm tour.webm
```

Pass `--browser /path/to/chromium` to use a specific Chromium executable with Playwright, or `--slicer /path/to/Slicer` to use an installed 3D Slicer with Qt WebEngine instead. On headless Linux a Slicer installation that lacks a bundled offscreen Qt platform plugin needs the matching plugin directory in `QT_QPA_PLATFORM_PLUGIN_PATH`. The CLI accepts the same backend flags alongside `--gif`, `--webm`, or `--card`. Choose new output filenames; the exporter will not replace existing media.

For a one-minute montage, run the media script on six worlds with five `--also FILE.html` arguments and add `--seconds 10 --intro 1 --width 640 --fps 12 --mp4 demo.mp4`. Each ten-second chapter begins with one second of its real share card.

The PNG is the game's own share card. GIF and WebM capture a tour of the same world. Check that the card opens and play the recording before sharing it. A local HTML path does not work for someone else's browser. Link an existing hosted game from a published README, or distribute the standalone HTML alongside the image. Do not upload a world built from private code without permission.

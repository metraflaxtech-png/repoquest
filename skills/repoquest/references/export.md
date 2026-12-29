# Capture a world

Build the HTML first. The local game needs no media tools to play. Headless capture is a separate step: check `python3 scripts/export_media.py --help` for its browser and encoder requirements. Keep outputs outside the scanned tree, or use a clean output folder.

```sh
python3 scripts/export_media.py repoquest.html --card world.png
python3 scripts/export_media.py repoquest.html --gif tour.gif --webm tour.webm
```

The PNG is the game's own share card. GIF and WebM capture a tour of the same world. Check that the card opens and play the recording before sharing it. A local HTML path does not work for someone else's browser. Link an existing hosted game from a published README, or distribute the standalone HTML alongside the image. Do not upload a world built from private code without permission.

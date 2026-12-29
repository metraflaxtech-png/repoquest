# Recording the worlds

The four README clips are recordings of the game canvas, not mockups. Each
follows one explorer through arrival, a file lodge, a keeper, a route and a
stone warden. The banner is an illustration; rebuild it with
`python3 media/generate_banner.py`.

Build or stage the [pinned gallery worlds](../examples/sources.json) first.
Then run this from the project root, choosing a new output directory:

```sh
python3 media/capture_gallery.py --worlds web/worlds --output ../repoquest-captures
```

The normal renderer is Playwright with Chromium. An existing 3D Slicer
installation with Qt WebEngine is supported via `--slicer PATH`. The exporter
opens each trusted local world in an isolated page. Nothing is downloaded.
Animation encoding requires FFmpeg with WebP, GIF, H.264 and VP9 encoders.
See the [export guide](../skills/repoquest/references/export.md) for single-world
captures and headless setup.

The output contains seven PNG share cards, four 400-pixel animated WebPs, a
silent six-chapter film in MP4 and WebM, and a short GIF cut of that film.
The share cards come from the game's own card exporter. Each ten-second film
chapter begins with its world's card; the remaining nine seconds cover the
walk through that world. Compare the input digests in `captures.json` with
the exact staged HTMLs before publishing. The [recorded capture manifest](capture-manifest.json) pins the included media to those inputs. Check the actual output, then copy
the README media and gallery cards to their destinations. Keep the full films
with the release, rather than in the Git history.

The small [legend crops](legend/sources.json) record the source revision,
file or contributor, canvas and crop rectangle for each sample. They are
nearest-neighbour crops of actual renders, not separate sprite drawings.
The two archive examples use an older Branchweft revision whose local Git
history includes a deletion.

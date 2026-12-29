"""Slicer-side capture driver. It never replaces or writes any game state."""

import json
import os
from pathlib import Path
import sys


def run():
    jobfile = Path(os.environ["REPOQUEST_QT_JOB"])
    job = json.loads(jobfile.read_text("utf-8"))
    sys.path.insert(0, os.environ["REPOQUEST_QT_SCRIPTS"])
    import export_media as media
    import qt_capture

    # Only change the exporter's *host-side* frame collector. The trusted
    # integrated HTML, its visual layers, actions and facts remain unmodified.
    media.FRAME_JS = (Path(job["driver"]) / "encounter.js").read_text("utf-8")
    sys.path.insert(0, job["driver"])
    import encounter

    def collect(reader, src, args, frames, card, animated, i, shape):
        return encounter.collect(job, media, reader, frames)

    media.render_frames = collect
    renderer = qt_capture.run(job)
    return renderer


if __name__ in ("__main__", "__console__"):
    import slicer

    resultfile = Path(os.environ["REPOQUEST_QT_JOB"]).with_name("result.json")
    try:
        result = {"ok": True, "renderer": run()}
    except Exception as exc:
        result = {"ok": False, "error": str(exc)}
    resultfile.write_text(json.dumps(result), "utf-8")
    slicer.app.exit(0 if result["ok"] else 1)

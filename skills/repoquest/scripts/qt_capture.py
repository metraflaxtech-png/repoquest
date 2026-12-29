"""Optional Qt WebEngine driver. Invoked by export_media.py inside 3D Slicer."""
import json
import os
from pathlib import Path
import sys
import time
from types import SimpleNamespace


def run(job):
    import ctk
    import qt
    import slicer

    sys.path.insert(0, os.environ["REPOQUEST_QT_SCRIPTS"])
    import export_media as media

    # Use an ephemeral profile, in-memory documents and a restricted CSP. This
    # integration needs only host-to-page evaluation, never page-to-host Python.
    slicer.app.settings().setValue("WebEngine/AllowPythonExecution", ctk.ctkMessageBox.RejectRole)
    widget = slicer.qSlicerWebWidget()
    widget.resize(960, 640)
    widget.webView().resize(960, 640)
    pending = {}

    def receive(script, value):
        if script in pending:
            pending[script] = (True, value)

    widget.connect("evalResult(QString,QString)", receive)

    def evaluate(script, timeout=20):
        pending[script] = (False, None)
        widget.evalJS(script)
        stop = time.monotonic() + timeout
        while not pending[script][0] and time.monotonic() < stop:
            slicer.app.processEvents()
            time.sleep(.001)
        ok, result = pending.pop(script)
        if not ok:
            raise ValueError("page evaluation timed out")
        return str(result)

    renderer = ""
    i, shape = 0, None
    for n, source in enumerate(job["html"]):
        title = "Offline capture " + str(n)
        widget.setHtml("<!doctype html><meta charset=utf-8><title>" + title + "</title>")
        deadline = time.monotonic() + 5
        while evaluate("document.title") != title:
            if time.monotonic() > deadline:
                raise ValueError("offscreen document did not load")
            time.sleep(.01)
        if evaluate("typeof window.repoquestGame") != "undefined":
            raise ValueError("previous world did not unload")
        renderer = evaluate("navigator.userAgent")
        src = Path(source)
        html = src.read_text("utf-8")
        # Reject unrelated local HTML rather than treating a marker-less page
        # as a trusted RepoQuest build. Insert our restriction before user data.
        if not html.startswith("<!doctype html>\n<!-- repoquest:world:v1 -->") or "<head>" not in html:
            raise ValueError(f"{src.name}: not a single-file RepoQuest build")
        head = ('<head><meta http-equiv="Content-Security-Policy" content="' + media.CSP + '">'
                '<script>window.__rqErrors=[];window.onerror=(m)=>{window.__rqErrors.push(String(m))};</script>')
        html = html.replace("<head>", head, 1)
        # document.write in an in-memory initial page avoids Qt's encoded 2MB
        # limit on setHtml, without granting access to the filesystem.
        evaluate("document.open();document.write(" + json.dumps(html) + ");document.close();'loaded'")
        deadline = time.monotonic() + 3
        while evaluate("typeof window.repoquestGame") != "object" and time.monotonic() < deadline:
            if evaluate("String(window.__rqErrors && window.__rqErrors.length || 0)") != "0":
                break
            time.sleep(.01)
        if evaluate("typeof window.repoquestGame") != "object":
            raise ValueError(f"{src.name}: no working capture API; " + evaluate("JSON.stringify(window.__rqErrors)"))
        def reader(kind, seconds, width):
            argv = json.dumps([kind, seconds, width])
            return evaluate("(" + media.FRAME_JS + ")(" + argv + ")")
        i, shape = media.render_frames(reader, src, SimpleNamespace(**job), Path(job["frames"]),
                                      Path(job["card"]) if n == 0 and job["card"] else None,
                                      job["animated"], i, shape)
        errors = json.loads(evaluate("JSON.stringify(window.__rqErrors)"))
        if errors:
            raise ValueError(f"{src.name}: {errors[0]}")
        evaluate("window.repoquestGame.destroy();'closed'")
    return renderer


if __name__ in ("__main__", "__console__"):
    path = Path(os.environ["REPOQUEST_QT_JOB"])
    try:
        result = {"ok": True, "renderer": run(json.loads(path.read_text("utf-8")))}
    except Exception as exc:
        result = {"ok": False, "error": str(exc)}
    path.with_name("result.json").write_text(json.dumps(result), encoding="utf-8")
    # Slicer's event loop stays alive without an explicit exit after --python-script.
    import slicer
    slicer.app.exit(0 if result["ok"] else 1)

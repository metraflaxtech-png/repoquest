#!/usr/bin/env python3
"""Capture the real canvas in a local RepoQuest HTML file. No server or network.

Optional browser: Python Playwright and Chromium, or 3D Slicer with Qt WebEngine.
For animations, FFmpeg
with GIF, WebP, VP9 or H.264 support, as appropriate. Source files must be
trusted RepoQuest builds. No account, saved browser profile or API key needed.
"""
import argparse
import base64
import binascii
import contextlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile


FORMATS = {"card": ".png", "gif": ".gif", "webp": ".webp", "webm": ".webm", "mp4": ".mp4"}
TOUR = 12.0
ORIGIN = "https://repoquest.invalid/world"
CSP = ("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
       "img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'")

# Resample only for animation. Town labels, speech and art all come from the game.
FRAME_JS = """([kind,t,width]) => {
  const game = window.repoquestGame;
  // The gallery camera follows the viewport. Re-render its chosen tour scene
  // at the native export aspect instead of stretching or cropping the live map.
  let src;
  if (kind === "card" || kind === "slate") src = game.exportCard();
  else {
    src = game.seekTour(t);
    if (typeof game.captureFrameAt === "function") src = game.captureFrameAt(t);
  }
  if (!(src instanceof HTMLCanvasElement) || !src.width || !src.height)
    throw new Error("RepoQuest did not return a canvas for "+kind);
  if (kind === "card") return src.toDataURL("image/png");
  const dst = document.createElement("canvas");
  dst.width=width;
  dst.height=Math.max(2,2*Math.round(width*src.height/src.width/2));
  const g=dst.getContext("2d");
  g.imageSmoothingEnabled=false; g.drawImage(src,0,0,dst.width,dst.height);
  return dst.toDataURL("image/png");
}"""


def number(low, high, even=False):
    def check(s):
        try:
            v = int(s)
        except ValueError:
            raise argparse.ArgumentTypeError("expected a whole number") from None
        if not low <= v <= high or (even and v % 2):
            raise argparse.ArgumentTypeError(
                f"expected {'an even number' if even else 'a number'} from {low} to {high}"
            )
        return v
    return check


def options(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("html", type=Path, help="single-file RepoQuest world")
    p.add_argument("--also", metavar="HTML", type=Path, action="append", default=[],
                   help="append another world's tour; repeat to make a showcase")
    for kind, suffix in FORMATS.items():
        p.add_argument("--" + kind, metavar=suffix[1:].upper(), type=Path)
    p.add_argument("--seconds", type=number(1, 60), default=12, help="duration per world (default 12)")
    p.add_argument("--intro", type=number(0, 3), default=0, help="seconds of the real share card at each chapter start (0–3, included in duration)")
    p.add_argument("--fps", type=number(1, 30), default=12, help="animation frames/second (default 12)")
    p.add_argument("--width", type=number(128, 1920, True), default=400,
                   help="animation width in pixels (default 400); card uses native dimensions")
    browsers = p.add_mutually_exclusive_group()
    browsers.add_argument("--browser", metavar="EXECUTABLE", help="use this Chromium executable with Playwright")
    browsers.add_argument("--slicer", metavar="EXECUTABLE", help="use an installed 3D Slicer Qt WebEngine instead")
    args = p.parse_args(argv)
    files = [args.html, *args.also]
    outs = {k: getattr(args, k) for k in FORMATS if getattr(args, k)}
    if args.intro >= args.seconds:
        p.error("--intro must be shorter than --seconds")
    if not outs:
        p.error("choose --card, --gif, --webp, --webm or --mp4")
    if args.also and len(outs) == 1 and "card" in outs:
        p.error("--also needs an animation output (the card uses the first world)")
    if len(files) > 10 or len(files) * args.seconds * args.fps > 3600:
        p.error("capture up to 10 worlds and 3600 frames per invocation")
    seen = {x.resolve() for x in files}
    for src in files:
        if not src.is_file() or src.suffix.lower() not in (".html", ".htm"):
            p.error(f"not a local HTML file: {src}")
        if src.stat().st_size > 64 * 1024 * 1024:
            p.error(f"world exceeds 64 MiB: {src}")
    for kind, dest in outs.items():
        if dest.suffix.lower() != FORMATS[kind]:
            p.error(f"--{kind} expects a {FORMATS[kind]} path")
        if dest.is_symlink() or dest.exists() or dest.resolve() in seen:
            p.error(f"output already exists or conflicts with an input: {dest}")
        seen.add(dest.resolve())
    return args, files, outs


def png_data(url):
    prefix = "data:image/png;base64,"
    if not isinstance(url, str) or not url.startswith(prefix):
        raise ValueError("capture did not return a PNG")
    raw = base64.b64decode(url[len(prefix):], validate=True)
    if len(raw) < 33 or raw[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
        raise ValueError("invalid PNG capture")
    return raw, struct.unpack(">II", raw[16:24])


def executable(playwright, requested):
    if requested:
        path = shutil.which(requested)
        if not path:
            raise ValueError("Chromium executable not found: " + requested)
        return path
    bundled = Path(playwright.chromium.executable_path)
    if bundled.is_file():
        return str(bundled)
    # Playwright's headless shell can be installed without full Chromium.
    if any(bundled.parents[2].glob("chromium_headless_shell-*/**/chrome-headless-shell")):
        return None
    return shutil.which("chromium") or shutil.which("google-chrome") or shutil.which("chromium-browser")


def render_frames(reader, src, args, frames, card, animated, frame_index, shape):
    if card:
        # A synchronous seek fixes the scene clock before making a card.
        reader("frame", 0, args.width)
        raw, _ = png_data(reader("card", 0, 0))
        card.write_bytes(raw)
    if animated:
        count = args.fps * args.seconds
        first, changed = None, False
        intro = args.intro * args.fps
        slate = None
        if intro:
            reader("frame", 0, args.width)
            slate = png_data(reader("slate", 0, args.width))
        for i in range(count):
            raw, dims = slate if i < intro else png_data(reader("frame", TOUR*(i-intro)/(count-intro), args.width))
            if shape and dims != shape:
                raise ValueError("world canvas aspect ratios differ; export separately")
            shape = dims
            if first is None:
                first = raw
            elif raw != first:
                changed = True
            (frames / f"{frame_index:05d}.png").write_bytes(raw)
            frame_index += 1
        if count > 1 and not changed:
            raise ValueError(f"{src.name}: tour did not produce distinct frames")
    return frame_index, shape


def capture_qt(args, files, frames, card, animated):
    exe = shutil.which(args.slicer)
    if not exe:
        raise ValueError("3D Slicer executable not found: " + args.slicer)
    scripts = Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(prefix="repoquest-qt-") as tmp:
        home = Path(tmp)
        job = {"html": [str(p.resolve()) for p in files], "frames": str(frames),
               "card": str(card) if card else None, "animated": animated,
               "fps": args.fps, "seconds": args.seconds, "width": args.width, "intro": args.intro}
        job_path = home / "job.json"
        job_path.write_text(json.dumps(job), encoding="utf-8")
        env = dict(os.environ, HOME=tmp, USERPROFILE=tmp, XDG_CONFIG_HOME=tmp, XDG_CACHE_HOME=tmp,
                   XDG_DATA_HOME=tmp, REPOQUEST_QT_JOB=str(job_path), REPOQUEST_QT_SCRIPTS=str(scripts),
                   QTWEBENGINE_CHROMIUM_FLAGS="--disable-background-networking --disable-gpu "
                                               "--disable-component-update --disable-sync")
        env.setdefault("QT_QPA_PLATFORM", "offscreen")
        timeout = 60 + len(files) * args.fps * args.seconds * 2
        try:
            res = subprocess.run([exe, "--no-main-window", "--no-splash", "--disable-modules",
                                  "--disable-settings", "--ignore-slicerrc", "--python-script",
                                  str(scripts / "qt_capture.py")], env=env, capture_output=True,
                                 text=True, errors="replace", timeout=timeout)
        except subprocess.TimeoutExpired:
            raise ValueError("Qt WebEngine capture timed out") from None
        response = home / "result.json"
        report = json.loads(response.read_text("utf-8")) if response.is_file() else {}
        if res.returncode or not report.get("ok"):
            raise ValueError("Qt WebEngine: " + str(report.get("error") or res.stderr[-500:] or "capture failed"))
        print("Renderer:", report["renderer"])


def capture(args, files, frames, card, animated):
    if args.slicer:
        return capture_qt(args, files, frames, card, animated)
    try:
        from playwright.sync_api import sync_playwright, Error as BrowserError
    except ImportError:
        raise ValueError("capture requires Python Playwright and Chromium; see references/export.md") from None
    frame_index, shape = 0, None
    with sync_playwright() as pw:
        try:
            browser = pw.chromium.launch(headless=True, executable_path=executable(pw, args.browser))
        except BrowserError as exc:
            raise ValueError("could not start Chromium; install the Playwright browser "
                             "or pass --browser PATH (" + str(exc).splitlines()[0] + ")") from None
        try:
            for n, src in enumerate(files):
                ctx = browser.new_context(viewport={"width": 960, "height": 640}, device_scale_factor=1,
                                          offline=True, service_workers="block", accept_downloads=False)
                try:
                    html = src.read_bytes()
                    # Supply the document from memory. Never give it a file: origin, a
                    # signed-in profile, host files, or access to a real web origin.
                    def route(r):
                        if r.request.url == ORIGIN and r.request.is_navigation_request():
                            return r.fulfill(body=html, content_type="text/html; charset=utf-8",
                                             headers={"Content-Security-Policy": CSP})
                        return r.abort("blockedbyclient")
                    ctx.route("**/*", route)
                    page = ctx.new_page()
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.goto(ORIGIN, wait_until="load", timeout=15000)
                    try:
                        page.wait_for_function(
                            "() => window.repoquestGame && typeof window.repoquestGame.exportCard === 'function' "
                            "&& typeof window.repoquestGame.seekTour === 'function'", timeout=5000
                        )
                    except BrowserError:
                        raise ValueError(f"{src.name}: no working RepoQuest capture API"
                                         + (": " + errors[0] if errors else "")) from None
                    frame_index, shape = render_frames(
                        lambda kind, t, width: page.evaluate(FRAME_JS, [kind, t, width]),
                        src, args, frames, card if n == 0 else None, animated, frame_index, shape)
                    if errors:
                        raise ValueError(f"{src.name}: game error during capture: {errors[0]}")
                finally:
                    ctx.close()
        except BrowserError as exc:
            raise ValueError("browser capture failed: " + str(exc).splitlines()[0]) from None
        finally:
            browser.close()


def encode(ffmpeg, kind, frames, fps, dest):
    cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
           "-filter_threads", "1", "-filter_complex_threads", "1", "-framerate", str(fps),
           "-start_number", "0", "-i", str(frames / "%05d.png"), "-an", "-map_metadata", "-1"]
    codecs = {
        "gif": ["-filter_complex", "[0:v]split[a][b];[a]palettegen=stats_mode=diff[p];"
                                  "[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle",
                "-loop", "0"],
        "webp": ["-c:v", "libwebp_anim", "-lossless", "1", "-compression_level", "4", "-loop", "0"],
        "webm": ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "28", "-row-mt", "1",
                 "-deadline", "good", "-cpu-used", "4", "-pix_fmt", "yuv420p"],
        "mp4": ["-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart"],
    }
    result = subprocess.run(cmd + codecs[kind] + ["-threads", "2", str(dest)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if result.returncode or not dest.is_file() or dest.stat().st_size == 0:
        raise ValueError(f"FFmpeg {kind}: {result.stderr.strip()[-500:] or 'no output'}")


def run(argv=None):
    args, files, outs = options(argv)
    kinds = [k for k in outs if k != "card"]
    ffmpeg = shutil.which("ffmpeg")
    if kinds and not ffmpeg:
        raise ValueError("animated capture requires FFmpeg on PATH; --card does not")
    with tempfile.TemporaryDirectory(prefix="repoquest-frames-") as tmp, contextlib.ExitStack() as cleanup:
        # Stage next to each destination; a browser/encode failure leaves old outputs intact.
        stages = {}
        for k, dest in outs.items():
            dest.parent.mkdir(parents=True, exist_ok=True)
            fd, name = tempfile.mkstemp(prefix=".repoquest-", suffix=FORMATS[k], dir=str(dest.parent))
            os.close(fd)
            stages[k] = Path(name)
            cleanup.callback(stages[k].unlink, missing_ok=True)
        capture(args, files, Path(tmp), stages.get("card"), bool(kinds))
        for k in kinds:
            encode(ffmpeg, k, Path(tmp), args.fps, stages[k])
        for k, dest in outs.items():
            # A same-directory hard link publishes only if the name is still free.
            # Unlike replace(), this never overwrites a file created during capture.
            try:
                os.link(stages[k], dest)
            except FileExistsError:
                raise ValueError(f"output appeared during capture and was not replaced: {dest}") from None
            print(f"{k}: {dest} ({dest.stat().st_size:,} bytes)")


def main():
    try:
        run()
    except (OSError, ValueError, binascii.Error) as exc:
        print("repoquest media: " + str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

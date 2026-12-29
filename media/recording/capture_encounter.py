"""Record the featured guardian fight through the real game controls."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--worlds", type=Path, required=True)
    ap.add_argument("--plan", type=Path, required=True)
    ap.add_argument("--output", type=Path, required=True)
    ap.add_argument("--slug", default="branchweft")
    render = ap.add_mutually_exclusive_group()
    render.add_argument("--slicer")
    render.add_argument("--browser")
    ap.add_argument("--fps", type=int, choices=(8, 10, 12), default=12)
    args = ap.parse_args()
    if args.output.exists() or any(p.is_symlink() for p in (args.output, *args.output.parents)):
        ap.error("choose a new output folder")
    a = Path(__file__).resolve().parents[2]
    s = a / "skills/repoquest/scripts"
    sys.path.insert(0, str(s))
    import export_media as media

    sha = lambda b: hashlib.sha256(b).hexdigest()
    p = json.loads(args.plan.read_text("utf-8"))
    rec = p["worlds"][args.slug]
    world = (args.worlds / args.slug / "index.html").resolve()
    runtime = a / "skills/repoquest/assets"
    actual = {
        f.relative_to(runtime).as_posix(): sha(f.read_bytes()) for f in runtime.rglob("*") if f.is_file()
    }
    if actual != p["runtime_files_sha256"] or sha(world.read_bytes()) != rec["source_html_sha256"]:
        raise ValueError("runtime or world changed after approved preflight")
    exe = shutil.which(args.slicer) if args.slicer else None
    ff = shutil.which("ffmpeg")
    driver = Path(__file__).resolve().parent
    if not ff or (args.slicer and not exe):
        raise ValueError("missing FFmpeg or selected Slicer")
    with tempfile.TemporaryDirectory(prefix="rq-native-encounter-") as tmp:
        home = Path(tmp)
        frames = home / "frames"
        frames.mkdir()
        proof = home / "proof.json"
        job = {
            "html": [str(world)],
            "frames": str(frames),
            "card": None,
            "animated": True,
            "width": 768,
            "intro": 0,
            "fps": args.fps,
            "seconds": 9,
            "driver": str(driver),
            "path": rec["largest"]["path"],
            "proof": str(proof),
        }
        j = home / "job.json"
        j.write_text(json.dumps(job), encoding="utf-8")
        if args.slicer:
            env = dict(
                os.environ,
                HOME=tmp,
                USERPROFILE=tmp,
                XDG_CONFIG_HOME=tmp,
                XDG_CACHE_HOME=tmp,
                XDG_DATA_HOME=tmp,
                REPOQUEST_QT_JOB=str(j),
                REPOQUEST_QT_SCRIPTS=str(s),
                QTWEBENGINE_CHROMIUM_FLAGS="--disable-background-networking --disable-gpu --disable-component-update --disable-sync",
            )
            env.setdefault("QT_QPA_PLATFORM", "offscreen")
            res = subprocess.run(
                [
                    exe,
                    "--no-main-window",
                    "--no-splash",
                    "--disable-modules",
                    "--disable-settings",
                    "--ignore-slicerrc",
                    "--python-script",
                    str(driver / "qt_driver.py"),
                ],
                env=env,
                capture_output=True,
                timeout=360,
            )
            r = (
                json.loads((home / "result.json").read_text("utf-8"))
                if (home / "result.json").is_file()
                else {}
            )
            if res.returncode or not r.get("ok"):
                raise ValueError(
                    r.get("error") or res.stderr[-400:].decode("utf-8", "replace") or "native capture failed"
                )
        else:
            from playwright.sync_api import sync_playwright
            import encounter

            with sync_playwright() as pw:
                browser = pw.chromium.launch(
                    headless=True, executable_path=media.executable(pw, args.browser)
                )
                try:
                    ctx = browser.new_context(
                        offline=True,
                        service_workers="block",
                        accept_downloads=False,
                        viewport={"width": 960, "height": 640},
                    )

                    def route(req):
                        if req.request.url == media.ORIGIN and req.request.is_navigation_request():
                            req.fulfill(
                                body=world.read_bytes(),
                                content_type="text/html; charset=utf-8",
                                headers={"Content-Security-Policy": media.CSP},
                            )
                        else:
                            req.abort("blockedbyclient")

                    ctx.route("**/*", route)
                    page = ctx.new_page()
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.goto(media.ORIGIN, wait_until="load", timeout=15000)
                    page.wait_for_function(
                        "()=>window.repoquestGame && typeof repoquestGame.captureFrameAt==='function'",
                        timeout=5000,
                    )
                    script = (driver / "encounter.js").read_text("utf-8")
                    encounter.collect(
                        job, media, lambda op, arg, width: page.evaluate(script, [op, arg, width]), frames
                    )
                    if errors:
                        raise ValueError("browser page error: " + errors[0])
                    r = {"renderer": page.evaluate("navigator.userAgent")}
                finally:
                    browser.close()
        meta = json.loads(proof.read_text("utf-8"))
        meta["renderer"] = r["renderer"]
        meta["runtime_files_sha256"] = actual
        shots = sorted(frames.glob("*.png"))
        expected = args.fps * 9
        if (
            len(shots) != expected
            or meta["frames"] != expected
            or (meta["width"], meta["height"]) != (768, 432)
        ):
            raise ValueError("frame-count or shape mismatch")
        movie = home / "boss.mp4"
        media.encode(ff, "mp4", frames, args.fps, movie)
        webp = home / "boss.webp"
        media.encode(ff, "webp", frames, args.fps, webp)
        from PIL import Image

        samples = [0, args.fps * 2, args.fps * 3, args.fps * 5, args.fps * 5 + 2, expected - 1]
        sheet = Image.new("RGB", (768 * 2, 432 * 3))
        for i, j in enumerate(samples):
            with Image.open(shots[j]) as im:
                im.load()
                sheet.paste(im, (i % 2 * 768, i // 2 * 432))
        sheet.save(home / "boss-contact.png")
        meta["movie_sha256"] = sha(movie.read_bytes())
        meta["webp_sha256"] = sha(webp.read_bytes())
        meta["contact_frame_numbers"] = samples
        proof.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", "utf-8")
        args.output.mkdir(parents=True)
        for out in (movie, webp, proof, home / "boss-contact.png"):
            with out.open("rb") as source, (args.output / out.name).open("xb") as target:
                shutil.copyfileobj(source, target)
        print("Genuine encounter recorded:", args.output, meta["frames"], "frames")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, ImportError, subprocess.SubprocessError) as exc:
        sys.exit("Boss capture: " + str(exc))

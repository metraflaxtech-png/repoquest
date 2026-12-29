#!/usr/bin/env python3
"""Re-record the gallery into a fresh output directory. Never fetches a world."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

SCRIPTS = Path(__file__).resolve().parents[1] / "skills/repoquest/scripts"
PINS = Path(__file__).resolve().parents[1] / "examples/sources.json"
HERO = ("repoquest", "branchweft", "lsd", "color")
CHAPTERS = ("repoquest", "branchweft", "lsd", "color", "pytest-xdist", "pipenv")
GALLERY = CHAPTERS + ("giget",)
PICKS = (8, 106, 198, 298, 383, 464)


def cut_gif(ffmpeg, movie, target):
    # Six two-second excerpts from the release movie. Keep a single palette
    # across scenes; the eight-fps GIF alternates 13 and 12 centisecond frames.
    selected = "+".join(f"between(n,{start},{start+15})" for start in PICKS)
    filters = ("[0:v]fps=8,select='" + selected + "',setpts=N/(8*TB),scale=320:180:flags=neighbor,"
               "split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:diff_mode=rectangle")
    subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-n", "-filter_complex_threads", "1",
                    "-i", str(movie), "-filter_complex", filters, "-an", "-loop", "0", "-final_delay", "12",
                    "-threads", "2", str(target)], check=True)


def source_hash(path, pin):
    """Reject a renamed, stale or empty world before starting the encoder."""
    if not path.is_file() or path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError(f"missing or oversized local world: {path}")
    raw = path.read_bytes()
    tag = b'<script type="application/json" id="repoquest-data">'
    data = raw.partition(tag)[2].partition(b"</script>")[0]
    try:
        payload = json.loads(data)
        world, repo = payload["world"], payload["world"]["repo"]
        valid = (repo["commit"] == pin["commit"] and repo["name"] == pin["title"] and
                 payload["theme"] == pin["theme"] and len(world["files"]) == repo["scanned_files"] > 0)
    except (ValueError, KeyError, TypeError):
        valid = False
    if not valid:
        raise ValueError(f"{path}: expected a nonempty {pin['title']} world at {pin['commit']}")
    return hashlib.sha256(raw).hexdigest()


def capture(worlds, output, browser_args):
    sources = {slug: worlds / slug / "index.html" for slug in GALLERY}
    pins = {item["slug"]: item for item in json.loads(PINS.read_text("utf-8"))}
    hashes = {slug: source_hash(src, pins[slug]) for slug, src in sources.items()}
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise ValueError("FFmpeg is required to encode the gallery")
    output.mkdir(parents=True, exist_ok=True)
    if output.is_symlink() or any(output.iterdir()):
        raise ValueError("output must be a new or empty directory")
    out = output / "media"
    out.mkdir()
    tool = [sys.executable, "-I", str(SCRIPTS / "export_media.py")]
    for slug, source in sources.items():
        args = ["--card", str(output / "worlds" / slug / "card.png")]
        if slug in HERO:
            args += ["--webp", str(out / (slug + ".webp")), "--fps", "10"]
        subprocess.run(tool + [str(source)] + browser_args + args, check=True)
    movie = out / "demo.mp4"
    chapters = []
    for slug in CHAPTERS[1:]:
        chapters.extend(["--also", str(sources[slug])])
    subprocess.run(tool + [str(sources[CHAPTERS[0]])] + browser_args + chapters +
                   ["--seconds", "10", "--intro", "1", "--fps", "12", "--width", "768",
                    "--mp4", str(movie), "--webm", str(out / "demo.webm")],
                   check=True)
    cut_gif(ffmpeg, movie, out / "demo.gif")
    for asset in [out / (slug + ".webp") for slug in HERO] + [out / "demo.gif"]:
        if asset.stat().st_size >= 3 * 1024 * 1024:
            raise ValueError(f"{asset.name} is above the 3 MiB review target; lower the frame rate or width")
    if hashes != {slug: source_hash(src, pins[slug]) for slug, src in sources.items()}:
        raise ValueError("the input worlds changed during capture; regenerate from stable inputs")
    assets = ([output / "worlds" / slug / "card.png" for slug in GALLERY] +
              [out / (slug + ".webp") for slug in HERO] +
              [movie, out / "demo.webm", out / "demo.gif"])
    manifest = {"chapters": list(CHAPTERS), "chapter_seconds": 10, "hero_worlds": list(HERO),
                "source_html_sha256": hashes,
                "gif_sample_starts_at_8fps": list(PICKS),
                "bytes": {p.relative_to(output).as_posix(): p.stat().st_size for p in sorted(assets)}}
    with (output / "captures.json").open("x", encoding="utf-8") as fp:
        json.dump(manifest, fp, indent=2)
        fp.write("\n")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--worlds", type=Path, required=True, help="folder containing <slug>/index.html")
    p.add_argument("--output", type=Path, required=True, help="new or empty folder; existing media is never replaced")
    group = p.add_mutually_exclusive_group()
    for flag in ("--browser", "--slicer"):
        group.add_argument(flag, metavar="EXECUTABLE")
    args = p.parse_args()
    browser_args = ["--browser", args.browser] if args.browser else ["--slicer", args.slicer] if args.slicer else []
    try:
        capture(args.worlds, args.output, browser_args)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        p.exit(1, f"gallery capture: {exc}\n")


if __name__ == "__main__":
    main()

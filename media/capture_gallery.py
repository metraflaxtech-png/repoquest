"""Record the eight README worlds, real guardian puzzle and release tour offline."""

import argparse
import hashlib
import json
import os
import runpy
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CHAPTERS = ("repoquest", "click", "lsd", "color", "branchweft", "giget")
SLUGS = CHAPTERS + ("pipenv", "pytest-xdist")
HERO = SLUGS
FIGHT_SECONDS = 15
FILM_SECONDS = 10 * len(CHAPTERS) + FIGHT_SECONDS


def sha(path):
    with path.open("rb") as source:
        digest = hashlib.sha256()
        for part in iter(lambda: source.read(256 * 1024), b""):
            digest.update(part)
        return digest.hexdigest()


def source_hash(path, pin):
    """Reject a renamed, stale or empty world before starting the encoder."""
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError(f"missing or oversized local world: {path}")
    raw = path.read_bytes()
    tag = b'<script type="application/json" id="repoquest-data">'
    data = raw.partition(tag)[2].partition(b"</script>")[0]
    try:
        payload = json.loads(data)
        world, repo = payload["world"], payload["world"]["repo"]
        valid = (
            repo["commit"] == pin["commit"]
            and repo["name"] == pin["title"]
            and payload["theme"] == pin["theme"]
            and len(world["files"]) == repo["scanned_files"] > 0
        )
    except (ValueError, KeyError, TypeError):
        valid = False
    if not valid:
        raise ValueError(f"{path}: expected a nonempty {pin['title']} world at {pin['commit']}")
    return hashlib.sha256(raw).hexdigest()


def write_plan(checkout, worlds, output):
    """Only record the exact registered scans packed with this engine."""
    builder = runpy.run_path(str(checkout / "skills/repoquest/scripts/build.py"))
    pins = json.loads((checkout / "examples/sources.json").read_text(encoding="utf-8"))
    if {row["slug"] for row in pins} != set(SLUGS) or len(pins) != len(SLUGS):
        raise ValueError("expected the eight registered gallery sources")
    rows = {}
    for pin in pins:
        slug = pin["slug"]
        source = worlds / slug / "index.html"
        digest = source_hash(source, pin)
        raw = source.read_bytes()
        tag = b'<script type="application/json" id="repoquest-data">'
        if raw.count(tag) != 1:
            raise ValueError("invalid gallery payload count: " + slug)
        payload = json.loads(raw.partition(tag)[2].partition(b"</script>")[0])
        world = payload["world"]
        if raw != builder["render"](world, payload["theme"], payload["lore"]).encode("utf-8"):
            raise ValueError("world uses an older game engine: " + slug)
        biggest = max(world["files"], key=lambda f: f["lines"])
        if slug == "click":
            core = [f for f in world["files"] if f["path"].startswith("src/click/")]
            roads = sum(len(f["imports"]) for f in core)
            if not core or roads < 10 or len(world["files"]) > 80:
                raise ValueError("Click showcase must be a source-first capped real scan with roads")
            biggest = max((f for f in core if f["imports"] or f["imported_by"]), key=lambda f: f["lines"])
            origin = next(f for f in core if f["path"] == "src/click/__init__.py")
            if "src/click/decorators.py" not in origin["imports"] or "src/click/core.py" not in origin["imports"]:
                raise ValueError("expected recorded Click source road witness is absent")
        rows[slug] = {
            "commit": pin["commit"],
            "source_html_sha256": digest,
            "largest": {"path": biggest["path"]},
        }
        if slug=="click":
            rows[slug]["road_witness"]={"origin":origin["path"],"destination":"src/click/decorators.py","core_roads":roads,"selected_files":len(world["files"]),"eligible_files":world["repo"]["total_files"]}
    assets = checkout / "skills/repoquest/assets"
    data = {
        "worlds": rows,
        "runtime_files_sha256": {
            p.relative_to(assets).as_posix(): sha(p) for p in sorted(assets.rglob("*")) if p.is_file()
        },
    }
    output.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def call(*args):
    subprocess.run(list(map(str, args)), check=True)


def probe(p):
    r = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-count_frames",
                "-show_entries",
                "stream=codec_type,codec_name,width,height,nb_read_frames,duration:format=duration",
                "-of",
                "json",
                str(p),
            ]
        )
    )
    if len(r["streams"]) != 1 or r["streams"][0]["codec_type"] != "video":
        raise ValueError("expected exactly one video stream")
    v = r["streams"][0]
    return {
        "codec": v["codec_name"],
        "size": [v["width"], v["height"]],
        "frames": int(v["nb_read_frames"]),
        "seconds": float(r["format"]["duration"]),
    }


def inspect_image(p):
    from PIL import Image

    with Image.open(p) as im:
        frames = []
        duration = 0
        for i in range(im.n_frames):
            im.seek(i)
            rgb = im.convert("RGB")
            frames.append(hashlib.sha256(rgb.tobytes()).hexdigest())
            duration += im.info.get("duration", 0)
        return {
            "size": list(im.size),
            "frames": len(frames),
            "distinct": len(set(frames)),
            "seconds": duration / 1000,
        }


def recording_identity(preflight, battle):
    """Hash the exact renderer assets in a path-delimited canonical order."""
    digest = hashlib.sha256()
    for name, checksum in sorted(preflight["runtime_files_sha256"].items()):
        digest.update(name.encode("utf-8") + b"\0" + bytes.fromhex(checksum))
    return {
        "runtime_sha256": digest.hexdigest(),
        "source_commits": {slug: item["commit"] for slug, item in preflight["worlds"].items()},
        "renderer": battle["renderer"],
    }


def social_preview(clip, commit, output):
    """Frame the scanned RepoQuest map with its own cover lettering."""
    from PIL import Image, ImageDraw, ImageFont

    ink, rim, paper, gold = "#162c2c", "#9caca0", "#fff0d0", "#f4ce79"
    pic = Image.new("RGB", (1200, 630), ink)
    draw = ImageDraw.Draw(pic)
    # At the end of the tour the camera is in the biggest file's district,
    # showing a guardian as well as the buildings and roads. Preserve a
    # three-to-one scale of the game's native pixels.
    frame, crop = 108, (0, 48, 768, 318)
    with Image.open(clip) as frames:
        if frames.size != (768, 432) or frames.n_frames != 120:
            raise ValueError("social preview needs the 12-second gallery capture")
        frames.seek(frame)
        map_image = frames.convert("RGB").crop(crop)
    draw.rectangle((21, 164, 1178, 574), fill=rim)
    pic.paste(map_image.resize((1152, 405), Image.Resampling.NEAREST), (24, 167))
    for x, y in runpy.run_path(str(ROOT / "wordmark.py"))["pixels"]():
        a, b = 56 + x * 9, 63 + y * 9
        draw.rectangle((a, b, a + 8, b + 8), fill=paper)

    def label(x, y, words, size, color):
        try:
            font = ImageFont.load_default(size=size)
        except TypeError:
            font = ImageFont.load_default()
        box = font.getbbox(words)
        glyphs = Image.new("L", (box[2]-box[0], box[3]-box[1]))
        ImageDraw.Draw(glyphs).text((-box[0], -box[1]), words, font=font, fill=255)
        scale = size * .8 / glyphs.height
        mask = glyphs.resize((round(glyphs.width * scale), round(glyphs.height * scale)), Image.Resampling.NEAREST)
        if x + mask.width > 1180 or y + mask.height > 625:
            raise ValueError("social preview label extends beyond the card")
        pic.paste(color, (x, y, x+mask.width, y+mask.height), mask)

    label(56, 26, "CODEBASE FIELD ATLAS", 19, gold)
    draw.line((616, 49, 616, 132), fill=rim, width=2)
    label(648, 49, "Files are buildings.", 37, paper)
    label(648, 99, "Imports are roads.", 37, paper)
    label(43, 591, "MAP  /  metraflaxtech-png/repoquest", 21, paper)
    label(879, 591, "REV  /  " + commit[:8], 21, gold)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("xb") as f:
        pic.save(f, format="PNG", optimize=True)
    return {"source": "media/repoquest.webp", "frame": frame, "crop": crop, "source_commit": commit}


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    for k in ("worlds", "output"):
        parser.add_argument("--" + k, required=True, type=Path)
    render = parser.add_mutually_exclusive_group()
    render.add_argument("--slicer")
    render.add_argument("--browser")
    parser.add_argument("--expected-self-sha", help="optionally require this exact RepoQuest source revision")
    parser.add_argument("--click-checkout", type=Path, required=True, help="local Click clone containing the registered revision")
    parser.add_argument("--intro-browser", help="Chromium for the genuine browser scan and safe-area audit (defaults to --browser)")
    args = parser.parse_args()
    from PIL import Image

    out = args.output.resolve()
    if args.output.exists() or any(p.is_symlink() for p in (args.output, *args.output.parents)):
        parser.error("output must be new")
    checkout = ROOT.parent
    worlds = args.worlds.resolve()
    backend = (
        ["--slicer", args.slicer] if args.slicer else ["--browser", args.browser] if args.browser else []
    )
    py = sys.executable
    tool = checkout / "skills/repoquest/scripts/export_media.py"
    out.parent.mkdir(parents=True, exist_ok=True)
    # Render and validate before reserving the final destination.
    with tempfile.TemporaryDirectory(prefix="repoquest-record-", dir=out.parent) as tmp:
        base = Path(tmp)
        dest = base / "deliverable"
        dest.mkdir()
        media = dest / "media"
        media.mkdir()
        release = dest / "release"
        release.mkdir()
        preflight = dest / "preflight.json"
        write_plan(checkout, worlds, preflight)
        manifest = json.loads(preflight.read_text(encoding="utf-8"))
        meta = manifest["worlds"]
        if args.expected_self_sha and meta["repoquest"]["commit"] != args.expected_self_sha:
            raise ValueError("unexpected RepoQuest self scan; do not release")
        browser = args.intro_browser or args.browser
        render_browser = ["--browser", browser] if browser else []
        # Audit the same six chapter slates and frame times used below, including
        # the post-layout glyph bounds. The encounter checks its actual capture frames.
        command = [py, ROOT / "recording/verify_captions.py", "--worlds", worlds, *render_browser, *CHAPTERS]
        captions = json.loads(subprocess.check_output(list(map(str, command))))
        stage = base / "site"
        call(py, checkout / "web/stage.py", "--gallery-dir", worlds.parent, "--output", stage)
        gif = media / "demo.gif"
        command = [py, ROOT / "recording/capture_intro.py", "--site", stage, "--click-checkout",
                   args.click_checkout, "--output", gif, *render_browser]
        intro = json.loads(subprocess.check_output(list(map(str, command))))
        if intro["gif_sha256"] != sha(gif) or not 6 <= intro["seconds"] <= 10:
            raise ValueError("intro GIF does not match the real scan receipt")
        boss = dest / "encounter"
        call(
            py,
            ROOT / "recording/capture_encounter.py",
            "--worlds",
            worlds,
            "--plan",
            preflight,
            "--output",
            boss,
            *backend,
        )
        images = {}
        shutil.copyfile(boss / "boss.webp", media / "boss.webp")
        images["media/boss.webp"] = fight = inspect_image(media / "boss.webp")
        if (
            fight["size"] != [768, 432]
            or abs(fight["seconds"] - FIGHT_SECONDS) > 0.02
            or fight["distinct"] < 60
            or (media / "boss.webp").stat().st_size >= 3 * 1024**2
        ):
            raise ValueError("boss loop timing/size/frames failed")
        for slug in SLUGS:
            source = worlds / slug / "index.html"
            card = dest / "worlds" / slug / "card.png"
            params = [*backend, "--card", card]
            if slug in HERO:
                params += ["--width", 768, "--fps", 10, "--seconds", 12, "--webp", media / (slug + ".webp")]
            call(py, "-I", tool, source, *params)
            images[f"worlds/{slug}/card.png"] = d = inspect_image(card)
            if d["size"] != [960, 540] or d["frames"] != 1:
                raise ValueError("invalid genuine card " + slug)
            if slug in HERO:
                asset = media / (slug + ".webp")
                images["media/" + asset.name] = d = inspect_image(asset)
                if (
                    d["size"] != [768, 432]
                    or d["frames"] != 120
                    or d["seconds"] != 12
                    or d["distinct"] < 30
                    or asset.stat().st_size >= 3 * 1024**2
                ):
                    raise ValueError("hero clip failed " + slug)
        preview_path = dest / "web/social-preview.png"
        preview = social_preview(media / "repoquest.webp", meta["repoquest"]["commit"], preview_path)
        images["web/social-preview.png"] = inspect_image(preview_path)
        tours = base / "tours.mp4"
        args2 = []
        for slug in CHAPTERS[1:]:
            args2 += ["--also", worlds / slug / "index.html"]
        call(
            py,
            "-I",
            tool,
            worlds / CHAPTERS[0] / "index.html",
            *args2,
            *backend,
            "--width",
            768,
            "--fps",
            12,
            "--intro",
            1,
            "--seconds",
            10,
            "--mp4",
            tours,
        )
        mp4 = release / "demo.mp4"
        webm = release / "demo.webm"
        call(
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-n",
            "-filter_complex_threads",
            "1",
            "-i",
            tours,
            "-i",
            boss / "boss.mp4",
            "-filter_complex",
            "[0:v][1:v]concat=n=2:v=1:a=0[v]",
            "-map",
            "[v]",
            "-map_metadata",
            "-1",
            "-an",
            "-c:v",
            "libx264",
            "-crf",
            "18",
            "-preset",
            "medium",
            "-threads",
            "2",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            mp4,
        )
        call(
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-n",
            "-i",
            mp4,
            "-map",
            "0:v:0",
            "-map_metadata",
            "-1",
            "-an",
            "-c:v",
            "libvpx-vp9",
            "-crf",
            "27",
            "-b:v",
            "0",
            "-deadline",
            "good",
            "-cpu-used",
            "4",
            "-threads",
            "2",
            webm,
        )
        vids = {p.name: probe(p) for p in [mp4, webm]}
        for d in vids.values():
            if d["size"] != [768, 432] or d["frames"] != FILM_SECONDS * 12 or abs(d["seconds"] - FILM_SECONDS) > 0.01:
                raise ValueError("invalid final movie")
        images["media/demo.gif"] = d = inspect_image(gif)
        if (
            d["size"] != [768, 432]
            or abs(d["seconds"] - intro["seconds"]) > 0.035
            or d["distinct"] < 30
            or gif.stat().st_size >= 2_000_000
        ):
            raise ValueError("GIF timing/size/frames failed")
        shutil.copyfile(gif, release / "demo.gif")
        contact = Image.new("RGB", (384 * 4, 216 * len(HERO)))
        for row, slug in enumerate(HERO):
            with Image.open(media / (slug + ".webp")) as im:
                for col, k in enumerate((0, 37, 85, 105) if slug=="click" else (0, 37, 66, 105)):
                    im.seek(k)
                    contact.paste(
                        im.convert("RGB").resize((384, 216), Image.Resampling.NEAREST), (384 * col, 216 * row)
                    )
        contact.save(dest / "eight-worlds-contact.png")
        if any(sha(worlds / k / "index.html") != v["source_html_sha256"] for k, v in meta.items()):
            raise ValueError("input world changed during capture")
        actual = {
            p.relative_to(dest).as_posix(): {"bytes": p.stat().st_size, "sha256": sha(p)}
            for p in sorted(dest.rglob("*"))
            if p.is_file()
        }
        # Portable published proof: no host paths, private command lines or broad DOM dumps.
        battle = json.loads((boss / "proof.json").read_text(encoding="utf-8"))
        safe_frames = sum(v["tour_frames"] + v["slate_frames"] for v in captions.values()) + battle["text_safe_area"]["frames"]
        if safe_frames != FILM_SECONDS * 12:
            raise ValueError("missing release frame safe-area evidence")
        facts = [e["verified_scan_fact"] for e in battle["events"] if "verified_scan_fact" in e]
        if len(facts) != 3 or len({f["field"] for f in facts}) != 3:
            raise ValueError("missing distinct real question proof")
        def state(s):
            arena = s["boss"]
            return {"phase": arena["phase"], "round": arena["round"], "answered": arena["answered"],
                    "xp": s["xp"], "quests_done": s["questsDone"], "guardians_beaten": s["guardiansBeaten"], "attempts": arena["attempts"], "cleared": arena["cleared"]}
        rounds = []
        for f in facts:
            r = {k: f[k] for k in ("round", "field", "values", "choices", "correct_answer", "prompt")}
            r.update(question=state(f["question_state"]), correct=state(f["correct_state"]))
            if "wrong_answer" in f:
                r.update(wrong_answer=f["wrong_answer"], wrong=state(f["wrong_state"]))
            rounds.append(r)
        replay = [e for e in battle["events"] if e.get("action") == "open"][-1]["state"]
        receipt = {
            "slug": "click", "source_commit": battle["revision"], "source_html_sha256": battle["world_sha256"],
            "path": facts[0]["path"], "guardian_quest_target": battle["guardian_quest_target"], "rounds": rounds, "replay": state(replay),
            "frames": battle["frames"], "fps": battle["fps"],
            "size": [battle["width"], battle["height"]], "sha256": sha(media / "boss.webp"),
        }
        public = {k: v for k, v in actual.items() if k.startswith(("media/", "release/", "worlds/", "web/"))}
        portable = {
            "schema_version": 3,
            "safe_area": {"source_frames": safe_frames, "chapters": captions, "encounter": battle["text_safe_area"]},
            "intro": intro,
            "social_preview": preview,
            "hero_worlds": HERO,
            "chapters": CHAPTERS,
            "chapter_seconds": 10,
            "source_html_sha256": {k: v["source_html_sha256"] for k, v in meta.items()},
            "runtime_files_sha256": manifest["runtime_files_sha256"],
            "bytes": {k: v["bytes"] for k, v in public.items()},
            "sha256": {k: v["sha256"] for k, v in public.items()},
            "images": images,
            "videos": vids,
            "boss_receipt": receipt,
            "click_road_witness": meta["click"]["road_witness"],
        }
        portable.update(recording_identity(manifest, battle))
        (media / "capture-manifest.json").write_text(json.dumps(portable, indent=2) + "\n", encoding="utf-8")
        report = {
            "format": 1,
            "chapters": CHAPTERS,
            "tour_seconds": 60,
            "encounter_seconds": FIGHT_SECONDS,
            "intro": intro,
            "safe_area": portable["safe_area"],
            "videos": vids,
            "images": images,
            "assets": actual,
            "source_html_sha256": {k: v["source_html_sha256"] for k, v in meta.items()},
            "runtime_files_sha256": manifest["runtime_files_sha256"],
        }
        (dest / "capture-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        # Reserve with mkdir, not rename: an empty destination created during this
        # long capture must not be silently replaced on POSIX.
        out.mkdir()
        for path in sorted(dest.rglob("*")):
            target = out / path.relative_to(dest)
            if path.is_dir():
                target.mkdir()
            else:
                os.link(path, target)
    print("Finished recording. Review the contact sheets and capture report:", out)


if __name__ == "__main__":
    try:
        run()
    except (ValueError, OSError, KeyError, ImportError, subprocess.CalledProcessError) as exc:
        sys.exit("Capture failed: " + str(exc))

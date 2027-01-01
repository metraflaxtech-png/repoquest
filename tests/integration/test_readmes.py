"""Catch a stale command, broken local link, or missing translation in review."""
from html.parser import HTMLParser
import hashlib
import json
import runpy
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import unittest
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
NAMES = ("README.md", "README.zh-TW.md", "README.zh-CN.md", "README.ja.md", "README.ko.md")
HERO = ("repoquest", "click", "lsd", "color", "branchweft", "giget", "pipenv", "pytest-xdist")
# Take the label and asset path from the same release as the changelog.
VERSION = re.search(r"^## (\d+\.\d+\.\d+)\b", (ROOT / "CHANGELOG.md").read_text("utf-8"), re.M)[1]
RELEASE = f"https://github.com/metraflaxtech-png/repoquest/releases/download/v{VERSION}/demo.mp4"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def world_payload(path):
    text = path.read_text("utf-8")
    marker = '<script type="application/json" id="repoquest-data">'
    if text.count(marker) != 1:
        raise ValueError("unexpected embedded world marker")
    return json.loads(text.partition(marker)[2].partition("</script>")[0])["world"]


def webp_stats(raw):
    """Inspect an animated extended WebP container without native libraries."""
    if raw[:4] != b"RIFF" or raw[8:12] != b"WEBP" or int.from_bytes(raw[4:8],"little")+8 != len(raw):
        raise ValueError("invalid WebP header")
    pos, size, frames, timing, animated = 12, None, 0, 0, False
    while pos < len(raw):
        tag, n = raw[pos:pos+4], int.from_bytes(raw[pos+4:pos+8], "little")
        if pos+8+n+n%2 > len(raw):
            raise ValueError("truncated WebP chunk")
        data = raw[pos+8:pos+8+n]
        if tag == b"VP8X":
            if n != 10 or size is not None: raise ValueError("invalid VP8X chunk")
            animated = bool(data[0] & 2)
            size = tuple(1+int.from_bytes(data[k:k+3], "little") for k in (4,7))
        if tag == b"ANMF":
            if n < 16: raise ValueError("short animation frame")
            frames += 1
            timing += int.from_bytes(data[12:15], "little")
        pos += 8+n+n%2
    if not animated or size is None or frames < 2:
        raise ValueError("not an animated extended WebP")
    return size, frames, timing


def gif_stats(raw):
    """Read logical size, image descriptor count and frame delays (centiseconds)."""
    if raw[:6] not in (b"GIF87a", b"GIF89a") or len(raw)<14:
        raise ValueError("invalid GIF header")
    size = struct.unpack("<HH", raw[6:10])
    pos = 13 + (3*(2 << (raw[10]&7)) if raw[10]&128 else 0)
    frames = total = delay = 0
    def blocks(offset):
        while offset < len(raw):
            n = raw[offset]; offset += 1
            if not n: return offset
            offset += n
        raise ValueError("GIF sub-block missing terminator")
    while pos < len(raw):
        marker = raw[pos]; pos += 1
        if marker == 0x3b:
            if pos != len(raw): raise ValueError("unexpected data after GIF trailer")
            return size, frames, total
        if marker == 0x21:
            kind = raw[pos]; pos += 1
            if kind == 0xf9:
                if raw[pos] != 4 or pos+6 > len(raw): raise ValueError("bad graphic control")
                delay = int.from_bytes(raw[pos+2:pos+4], "little")
            pos = blocks(pos)
        elif marker == 0x2c:
            if pos+9 > len(raw): raise ValueError("bad image descriptor")
            packed = raw[pos+8]; pos+=9
            if packed&128: pos += 3*(2<<(packed&7))
            pos=blocks(pos+1)  # skip LZW code size, then data sub-blocks
            frames+=1; total+=delay; delay=0
        else:
            raise ValueError("unexpected GIF block")
    raise ValueError("GIF trailer missing")



class Anchors(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.images = []
        self.hrefs = []
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
            self.hrefs.append(a["href"])
        if tag == "img" and a.get("src"):
            self.links.append(a["src"])
            self.images.append(a["src"])


class Readmes(unittest.TestCase):
    def test_readme_cli_entry_point(self):
        # Run the documented platform's command, not a Python import of its main.
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / "small project"
            project.mkdir()
            subprocess.run(["git", "init", "-q"], cwd=project, check=True, timeout=20)
            (project / "trail.py").write_text("def walk(): pass\n", encoding="utf-8")
            env = {**os.environ, "PATH": str(ROOT / "cli") + os.pathsep + os.environ["PATH"]}
            if os.name == "nt":
                launcher = shutil.which("py")
                if launcher is None:
                    self.skipTest("Windows Python launcher not installed")
                cmd = [launcher, "-3", str(ROOT / "cli" / "repoquest"), "."]
            else:
                cmd = ["repoquest", "."]
            subprocess.run(cmd, cwd=project, env=env, check=True,
                           capture_output=True, text=True, timeout=60)
            self.assertIn("trail.py", (project / "repoquest.html").read_text("utf-8"))

    def test_legend_and_hero_use_real_linked_assets(self):
        source = json.loads((ROOT / "media/legend/sources.json").read_text("utf-8"))
        slugs = {"region", "file", "import", "boss", "cycle", "todo", "grave", "statue"}
        self.assertEqual(set(source), slugs)
        for slug, info in source.items():
            png = (ROOT / "media/legend" / (slug + ".png")).read_bytes()
            self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack(">II", png[16:24]), (128, 72))
            self.assertEqual(hashlib.sha256(png).hexdigest(), info["image_sha256"])
            self.assertRegex(info["commit"], r"^[a-f0-9]{40}$")
        manifest = json.loads((ROOT/"media/capture-manifest.json").read_text("utf-8"))
        gallery=json.loads((ROOT/"web/gallery.json").read_text("utf-8"))
        runtime=runpy.run_path(str(ROOT/"skills/repoquest/scripts/build.py"))["runtime_source"]()
        runtime_digest=hashlib.sha256(runtime.encode("utf-8")).hexdigest()
        for kind, info in source.items():
            self.assertEqual(info["runtime_sha256"],runtime_digest)
            self.assertRegex(info["source_html_sha256"],r"^[a-f0-9]{64}$")
            if kind in ("grave","statue"):
                self.assertEqual(info["repo"],"metraflaxtech-png/branchweft")
                self.assertEqual(info["commit"],"5edb88044d3747398f7d0c204b95eb13e55f07cc")
                self.assertTrue(info["facts"])
            else:
                row=next(r for r in gallery if r["repo"]==info["repo"] and r["commit"]==info["commit"])
                self.assertEqual(info["source_html_sha256"],manifest["source_html_sha256"][row["slug"]])
                world=world_payload(ROOT/"web/worlds"/row["slug"]/"index.html")
                fact=next(f for f in world["files"] if f["path"]==info["subject"])
                if kind=="region":self.assertEqual(info["facts"]["districts"],len(world["regions"]))
                if kind=="file":self.assertEqual(info["facts"],{"language":fact["language"],"lines":fact["lines"]})
                if kind=="import":self.assertIn(info["facts"]["target"],fact["imports"])
                if kind=="cycle":
                    self.assertTrue(any(fact["path"] in c and info["facts"]["target"] in c for c in world["cycles"]))
                if kind=="todo":self.assertEqual(info["facts"]["markers"],fact["todos"]);self.assertGreater(fact["todos"],0)
                if kind=="boss":
                    self.assertEqual(info["facts"]["phase"], "question")
                    # Neighbours also influence the choice: rerun the allocation
                    # on the complete embedded map, not the target file alone.
                    runtime = ROOT / "skills/repoquest/assets/runtime"
                    script = """
                        import {readFileSync} from 'node:fs';
                        const {makeAtlas}=await import(process.argv[1]);
                        const {guardian,tourChallenges}=await import(process.argv[2]);
                        const w=JSON.parse(readFileSync(0,'utf8')), a=makeAtlas(w);
                        tourChallenges(a,w);
                        const o=a.lookup.get(process.argv[3]);
                        if(!a.guardians.has(o))throw Error('Not a playable encounter');
                        console.log(JSON.stringify({role:o.role,kind:guardian(o).name}));
                    """
                    result = json.loads(subprocess.check_output(
                        ["node", "--input-type=module", "-e", script,
                         (runtime / "layout.mjs").as_uri(), (runtime / "guardians.mjs").as_uri(),fact["path"]],
                        input=json.dumps(world), text=True, encoding="utf-8", timeout=20))
                    self.assertEqual(result, {k: info["facts"][k] for k in ("role", "kind")})
        for slug in (*HERO, "boss"):
            path=ROOT/"media"/(slug+".webp")
            raw=path.read_bytes()
            self.assertLess(len(raw),3*1024*1024)
            shape,frames,time=webp_stats(raw)
            self.assertEqual(shape, (768, 432))
            if slug in HERO:
                self.assertEqual((frames, time), (120, 12_000), "same 12-second framing in every world")
            else:
                self.assertGreaterEqual(frames, 40)
                self.assertGreaterEqual(time, 5000)
            key="media/"+path.name
            self.assertEqual((len(raw),digest(path)),(manifest["bytes"][key],manifest["sha256"][key]))
            stats=manifest["images"]["media/"+path.name]
            self.assertEqual(tuple(stats["size"]),shape)
            self.assertGreaterEqual(stats["distinct"],30)
        gif=ROOT/"media/demo.gif"
        shape,count,time=gif_stats(gif.read_bytes())
        self.assertIn(shape,((768,432),(800,450)))
        self.assertLess(gif.stat().st_size, 2_000_000)
        self.assertGreaterEqual(count,40)
        self.assertTrue(600<=time<=1000)
        self.assertEqual((gif.stat().st_size,digest(gif)),(manifest["bytes"]["media/demo.gif"],manifest["sha256"]["media/demo.gif"]))
        self.assertEqual(manifest["sha256"]["release/demo.gif"],digest(gif))
        for name in NAMES:
            parser = Anchors()
            parser.feed((ROOT / name).read_text("utf-8"))
            for slug in slugs:
                self.assertEqual(parser.links.count("media/legend/" + slug + ".png"), 1, name)
            for slug in (*HERO, "boss"):
                self.assertEqual(parser.images.count("media/" + slug + ".webp"), 1, name)
            self.assertEqual(parser.images.count("media/demo.gif"),1,name)
            self.assertIn(RELEASE,parser.hrefs,name)

    def test_first_screen_badge_and_gallery_links_in_every_translation(self):
        base = "https://metraflaxtech-png.github.io/repoquest/"
        entries = json.loads((ROOT / "web/gallery.json").read_text("utf-8"))
        badge = f"[![Explore in RepoQuest]({base}badge.svg)]({base}?repo=owner/name)"
        self.assertTrue((ROOT / "web/badge.svg").is_file())
        for name in NAMES:
            with self.subTest(name=name):
                data = (ROOT / name).read_text("utf-8")
                intro, _, gallery = data.partition('<a id="gallery"></a>')
                self.assertTrue(gallery)
                self.assertIn('`?repo=owner/name`', intro[:2000])
                self.assertIn(base + "?repo=pallets/click", intro[:2000])
                self.assertIn("```md\n" + badge + "\n```", intro)
                lead = Anchors()
                lead.feed(intro)
                self.assertEqual(lead.images[0], "media/demo.gif")
                self.assertRegex(intro, r'(?s)src="media/demo.gif"[^>]*></a></h1>\s*'
                                 r'<p align="center"><strong>[^<>\n]+</strong></p>\s*'
                                 r'<h2 align="center"><a href="' + re.escape(base) + r'">[^<>\n]+</a></h2>')
                tours = re.findall(r'<a href="([^"]*/releases/download/[^"]+)">([^<]+)</a>', data)
                self.assertEqual(len(tours), 1)
                href, label = tours[0]
                self.assertEqual(href, RELEASE)
                self.assertEqual(re.findall(r"v\d+(?:\.\d+)+", label), ["v" + VERSION])
                self.assertLess(intro.index('src="media/demo.gif"'), intro.index("?repo="))
                grid = gallery.split('<table', 1)[1].split('</table>', 1)[0]
                cells = re.findall(r"<td[^>]*>(.*?)</td>", grid, re.S)
                self.assertEqual(len(cells), len(entries))
                for row, cell in zip(entries, cells):
                    tags = Anchors()
                    tags.feed(cell)
                    self.assertEqual(tags.hrefs, [base + "worlds/" + row["slug"] + "/index.html"])
                    self.assertEqual(len(tags.images), 1)
                    self.assertTrue((ROOT / tags.images[0]).is_file())
                self.assertIn("api.github.com", data)
                for label in ("Copy link", "Copy building link"):
                    self.assertIn(label, data)

    def test_gallery_rows_match_staged_worlds(self):
        entries = json.loads((ROOT / "web/gallery.json").read_text("utf-8"))
        self.assertEqual(len(entries),8)
        self.assertEqual({r["slug"] for r in entries},{*HERO,"branchweft","giget","pipenv","pytest-xdist"})
        base = "https://metraflaxtech-png.github.io/repoquest/"
        for name in NAMES:
            text = (ROOT / name).read_text("utf-8")
            for row in entries:
                slug, title = row["slug"], row["title"]
                address = base + "worlds/" + slug + "/index.html"
                archived = "web/worlds/" + slug + "/index.html"
                expected = f"| [{title}]({address}) | {row['files']} | {row['regions']} | [HTML]({archived}) |"
                self.assertIn(expected, text, name)
                self.assertTrue((ROOT / archived).is_file())
            self.assertEqual(text.count(f'href="{base}"'), 2, name)
            self.assertIn('src="media/demo.gif"', text)
            self.assertIn(f'href="{RELEASE}"', text)
            self.assertNotIn("/releases/download/v1.0.0/",text)
            self.assertNotIn('href="media/demo.gif"',text)

    def test_capture_inputs_match_shipped_worlds_and_runtime(self):
        manifest=json.loads((ROOT/"media/capture-manifest.json").read_text("utf-8"))
        gallery=json.loads((ROOT/"web/gallery.json").read_text("utf-8"))
        self.assertEqual(set(manifest["source_html_sha256"]),{row["slug"] for row in gallery})
        assets=ROOT/"skills/repoquest/assets"
        expected={f.relative_to(assets).as_posix():digest(f) for f in assets.rglob("*") if f.is_file()}
        self.assertEqual(manifest["runtime_files_sha256"],expected)
        for row in gallery:
            slug=row["slug"];html=ROOT/"web/worlds"/slug/"index.html"
            self.assertEqual(digest(html),manifest["source_html_sha256"][slug])
            world=world_payload(html)
            self.assertEqual((world["repo"]["name"],world["repo"]["commit"]),(row["title"],row["commit"]))
            self.assertEqual((len(world["files"]),len(world["regions"])),(row["files"],row["regions"]))
            key=f"worlds/{slug}/card.png"
            card=html.with_name("card.png")
            self.assertEqual((card.stat().st_size,digest(card)),(manifest["bytes"][key],manifest["sha256"][key]))
        self.assertEqual(manifest["schema_version"],3)
        self.assertEqual(set(HERO),set(manifest["hero_worlds"]))
        self.assertEqual(set(HERO[:6]),set(manifest["chapters"]))
        for key in ("demo.mp4","demo.webm"):
            self.assertGreater(manifest["bytes"]["release/"+key],0)
            self.assertRegex(manifest["sha256"]["release/"+key],r"^[a-f0-9]{64}$")
            self.assertEqual(manifest["videos"][key]["size"],[768,432])
            self.assertEqual(manifest["videos"][key]["seconds"],75)
            self.assertEqual(manifest["videos"][key]["frames"],900)
        safe=manifest["safe_area"]; movie=safe["chapters"]; fight=safe["encounter"]
        self.assertEqual(set(movie),set(manifest["chapters"]))
        self.assertTrue(all(c["min_safe_margin"]>=8 and c["tour_frames"]==108 and c["slate_frames"]==12
                            for c in movie.values()))
        self.assertGreaterEqual(fight["min_safe_margin"],8)
        self.assertEqual(fight["frames"],180)
        self.assertEqual(sum(c["tour_frames"]+c["slate_frames"] for c in movie.values())+fight["frames"],safe["source_frames"])
        self.assertEqual(safe["source_frames"],900)
        preview=manifest["social_preview"]
        key="web/social-preview.png"
        card=(ROOT/key).read_bytes()
        self.assertEqual(card[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(struct.unpack(">II", card[16:24]), (1200,630))
        self.assertEqual((len(card),hashlib.sha256(card).hexdigest()),
                         (manifest["bytes"][key],manifest["sha256"][key]))
        self.assertEqual(preview["source"], "media/repoquest.webp")
        self.assertEqual(preview["source_commit"], manifest["source_commits"]["repoquest"])
        self.assertTrue(0 <= preview["frame"] < 120)
        left,top,right,bottom=preview["crop"]
        self.assertTrue(0 <= left < right <= 768 and 0 <= top < bottom <= 432)
        intro=manifest["intro"]; events=intro["events"]
        self.assertEqual((intro["repo"],intro["commit"]),("pallets/click",manifest["source_commits"]["click"]))
        self.assertEqual(intro["gif_sha256"],manifest["sha256"]["media/demo.gif"])
        self.assertEqual(intro["frames"],8*intro["fps"])
        self.assertTrue(6<=intro["seconds"]<=10)
        self.assertEqual([e["phase"] for e in events[:5]],["preview","paste","world","walk","keeper"])
        self.assertEqual(intro["schema_version"], 2)
        self.assertEqual(events[0]["repo"], "metraflaxtech-png/repoquest")
        self.assertEqual(events[0]["commit"], manifest["source_commits"]["repoquest"])
        self.assertEqual(events[0]["frames"], intro["fps"])
        frame=0
        for event in events:
            self.assertEqual(event["start"], frame)
            frame += event["frames"]
        self.assertEqual(frame, intro["frames"])
        self.assertTrue(events[3]["moved"]);self.assertTrue(events[4]["dialogue"])
        self.assertTrue(events[-1]["heading"].startswith("Victory"))
        for i,e in enumerate(events[5:-1],1):
            self.assertEqual(e["phase"],"guardian-"+str(i))
            self.assertEqual(len(set(e["choices"])),4)
            self.assertIn(e["verified_answer"],e["choices"])


    def test_recorded_encounter_receipt_matches_scan(self):
        manifest=json.loads((ROOT/"media/capture-manifest.json").read_text("utf-8"))
        proof=manifest["boss_receipt"]
        rows=json.loads((ROOT/"web/gallery.json").read_text("utf-8"))
        row=next(r for r in rows if r["slug"]==proof["slug"])
        self.assertEqual(row["commit"],proof["source_commit"])
        self.assertEqual(proof["source_html_sha256"],manifest["source_html_sha256"][row["slug"]])
        world=world_payload(ROOT/"web/worlds"/row["slug"]/"index.html")
        f=next(f for f in world["files"] if f["path"]==proof["path"])
        self.assertEqual(proof["slug"],"click")
        self.assertTrue(proof["path"].startswith("src/click/"))
        self.assertLessEqual(len(world["files"]),80)
        core=[r for r in world["files"] if r["path"].startswith("src/click/")]
        self.assertGreaterEqual(sum(len(r["imports"]) for r in core),10)
        witness=manifest["click_road_witness"]
        origin=next(x for x in core if x["path"]==witness["origin"])
        self.assertEqual(witness["origin"],"src/click/__init__.py")
        self.assertEqual(witness["destination"],"src/click/decorators.py")
        self.assertIn(witness["destination"],origin["imports"])
        self.assertEqual(witness["core_roads"],sum(len(x["imports"]) for x in core))
        self.assertEqual((witness["selected_files"],witness["eligible_files"]),(world["repo"]["scanned_files"],world["repo"]["total_files"]))
        rounds=proof["rounds"]
        self.assertEqual([r["round"] for r in rounds],[1,2,3])
        self.assertEqual(len({r["field"] for r in rounds}),3)
        self.assertIn(proof["guardian_quest_target"],{f["path"] for f in world["files"]})
        rewarded = int(proof["guardian_quest_target"] == proof["path"])
        q0=rounds[0]["question"]
        for i,r in enumerate(rounds,1):
            field=r["field"]
            prompts={"imports":"Which file does this one import on the map?","imported_by":"Which file imports this one on the map?","export":"Which name is recorded as an export here?","symbol":"Which declaration is recorded in this file?","folder":"Which folder holds this file? (root = .)","subject":"What is its latest recorded commit subject?","todos":"How many TODO / FIXME markers were recorded?","language":"What language does the atlas assign here?","lines":"How many lines did the scan count?"}
            self.assertEqual(r["prompt"],prompts[field])
            if field in ("imports","imported_by"): actual=set(f[field])-{f["path"]}
            elif field=="export":actual=set(f.get("exports",[]))
            elif field=="symbol":actual={x["name"] for x in f["symbols"]}
            elif field=="folder":actual={f["path"].rsplit("/",1)[0] if "/" in f["path"] else "."}
            elif field=="subject":actual={x["subject"] for x in (world.get("history") or {}).get("last_changed",[]) if x["path"]==f["path"]}
            elif field in ("todos","lines","language"):actual={str(f[field])}
            else:self.fail("unknown recorded question")
            self.assertEqual(set(r["values"]),actual)
            choices=set(r["choices"])
            self.assertEqual(len(choices),4)
            self.assertNotIn(r["correct_answer"].casefold(),r["prompt"].casefold())
            if field in ("imports","imported_by"): universe={r["path"] for r in world["files"]}-{f["path"]}
            elif field=="export":universe={v for x in world["files"] for v in x.get("exports",[])}
            elif field=="symbol":universe={v["name"] for x in world["files"] for v in x.get("symbols",[])}
            elif field=="subject":universe={x["subject"] for x in (world.get("history") or {}).get("last_changed",[])}
            elif field=="folder":universe={x["path"].rsplit("/",1)[0] if "/" in x["path"] else "." for x in world["files"]}
            else:universe={str(x[field]) for x in world["files"]}
            self.assertLessEqual(choices,universe)
            self.assertEqual(choices&actual,{r["correct_answer"]})
            q,correct=r["question"],r["correct"]
            self.assertEqual((q["round"],q["answered"]),(i,i-1))
            self.assertEqual((q["xp"],q["quests_done"]),(q0["xp"],q0["quests_done"]))
            self.assertEqual(correct["answered"],i)
            self.assertEqual(correct["phase"],"victory" if i==3 else "hit")
            self.assertEqual(correct["guardians_beaten"],q0["guardians_beaten"]+int(i==3))
            self.assertEqual((correct["xp"],correct["quests_done"]),(q0["xp"]+25*rewarded*int(i==3),q0["quests_done"]+rewarded*int(i==3)))
            if i==1:
                self.assertIn(r["wrong_answer"],choices-actual)
                wrong=r["wrong"]
                self.assertEqual((wrong["phase"],wrong["answered"],wrong["xp"],wrong["quests_done"]),("wrong",0,q0["xp"],q0["quests_done"]))
                self.assertFalse(wrong["cleared"])
        victory,replay=rounds[-1]["correct"],proof["replay"]
        self.assertTrue(victory["cleared"])
        self.assertTrue(replay["cleared"])
        self.assertEqual(replay["guardians_beaten"],victory["guardians_beaten"])
        self.assertEqual(replay["phase"],"cleared")
        self.assertEqual((replay["xp"],replay["quests_done"]),(victory["xp"],victory["quests_done"]))
        self.assertGreaterEqual(proof["frames"],150)
        self.assertGreaterEqual(proof["fps"],10)
        self.assertEqual(proof["frames"]/proof["fps"],15)
        # A file with renamed output or fabricated receipt must fail.
        self.assertEqual(proof["size"],[768,432])
        self.assertEqual(proof["sha256"],manifest["sha256"]["media/boss.webp"])
        self.assertEqual(proof["sha256"],digest(ROOT/"media/boss.webp"))

    def test_star_history_is_exact_observed_data(self):
        from datetime import datetime
        import xml.etree.ElementTree as ET
        base = ROOT / "media"
        observations = json.loads((base / "star-history.json").read_text("utf-8"))
        self.assertEqual(observations["schema_version"], 1)
        self.assertEqual(observations["source"], "https://api.github.com/repos/metraflaxtech-png/repoquest")
        rows = observations["observations"]
        self.assertTrue(rows)
        stamps = [datetime.strptime(r["observed_at"], "%Y-%m-%dT%H:%MZ") for r in rows]
        self.assertEqual(stamps, sorted(set(stamps)))
        self.assertTrue(all(type(r["stars"]) is int and r["stars"] >= 0 for r in rows))
        self.assertTrue(all(a["stars"] != b["stars"] for a, b in zip(rows, rows[1:])))
        svg = ET.parse(base / "star-history.svg").getroot()
        points = svg.findall(".//{http://www.w3.org/2000/svg}circle")
        self.assertEqual([(p.attrib["data-observed-at"], int(p.attrib["data-stars"])) for p in points],
                         [(r["observed_at"], r["stars"]) for r in rows])
        repo = "https://github.com/metraflaxtech-png/repoquest"
        labels = {
            "README.md": "Star RepoQuest on GitHub",
            "README.zh-TW.md": "在 GitHub 上給 RepoQuest 一顆星",
            "README.zh-CN.md": "在 GitHub 上为 RepoQuest 加星标",
            "README.ja.md": "GitHub で RepoQuest にスターを付ける",
            "README.ko.md": "GitHub에서 RepoQuest에 스타 주기",
        }
        for name in NAMES:
            with self.subTest(name=name):
                text = (ROOT / name).read_text("utf-8")
                self.assertEqual(text.count("](media/star-history.svg)"), 1)
                self.assertEqual(text.count(f"[{labels[name]}]({repo})"), 1)
                self.assertNotIn(f"{repo}/stargazers", text)

    def test_examples_and_links_in_all_languages(self):
        english = (ROOT / NAMES[0]).read_text("utf-8")
        blocks = re.findall(r"```(?:sh|text)\n(.*?)\n```", english, re.S)
        self.assertTrue(blocks)
        language_line = english.splitlines()[0]
        for name in NAMES:
            with self.subTest(name=name):
                data = (ROOT / name).read_text("utf-8")
                self.assertEqual(data.splitlines()[0], language_line)
                self.assertEqual(re.findall(r"```(?:sh|text)\n(.*?)\n```", data, re.S), blocks)
                parser = Anchors()
                parser.feed(data)
                for link in parser.links + re.findall(r"\]\(([^\s)]+)\)", data):
                    url = urlsplit(link)
                    if url.scheme or url.netloc:
                        continue
                    if url.path:
                        target=ROOT / unquote(url.path)
                        self.assertTrue(target.is_file(), (name, link))
                        if url.fragment and target.suffix == ".md":
                            other=Anchors();other.feed(target.read_text("utf-8"))
                            self.assertIn(unquote(url.fragment),other.ids,(name,link))
                    elif url.fragment:
                        self.assertIn(unquote(url.fragment), parser.ids, (name, link))


if __name__ == "__main__":
    unittest.main()

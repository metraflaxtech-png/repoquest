"""Record nine seconds from an actual puzzle, without changing game state for a frame."""

import hashlib
import json
from pathlib import Path


def collect(job, media, reader, frames):
    i = 0
    shape = None
    fps, width = job["fps"], job["width"]
    evidence = []
    source = Path(job["html"][0])
    raw = source.read_bytes()
    w = json.loads(
        raw.partition(b'<script type="application/json" id="repoquest-data">')[2].partition(b"</script>")[0]
    )["world"]
    f = next(row for row in w["files"] if row["path"] == job["path"])

    def action(name, arg=None):
        result = reader(name, arg, width)
        try:
            out = json.loads(result)
        except (ValueError, TypeError):
            raise ValueError(
                "Unsupported native encounter call " + name + " (requires integrated v1.1 boss renderer)"
            )
        if not isinstance(out, dict) or "state" not in out:
            raise ValueError("Missing real state receipt")
        evidence.append(
            {
                "action": name,
                "argument": arg,
                "state": out["state"],
                "prompt": out.get("prompt"),
                "choices": out.get("choices"),
                "panel": (out.get("panel") or "")[-9000:],
            }
        )
        return out

    def take(phase, seconds):
        nonlocal i, shape
        before = action("snapshot")["state"]
        unique = set()
        for j in range(seconds * fps):
            raw, dims = media.png_data(reader("frame", j / fps, width))
            if shape and shape != dims:
                raise ValueError("canvas dimensions changed")
            shape = dims
            (frames / f"{i:05d}.png").write_bytes(raw)
            unique.add(hashlib.sha256(raw).hexdigest())
            i += 1
        after = action("snapshot")["state"]
        if (
            before["xp"] != after["xp"]
            or before["path"] != after["path"]
            or before.get("boss") != after.get("boss")
        ):
            raise ValueError("recording mutated live encounter")
        evidence.append({"phase": phase, "frames": fps * seconds, "distinct_png": len(unique)})
        return unique

    start = action("travel", f["path"])
    before = start["state"]
    if before["path"] != f["path"]:
        raise ValueError("mismatched destination")
    take("approach", 1)
    question = action("open")
    qs = question["state"]
    if (qs.get("boss") or {}).get("path") != f["path"] or qs["xp"] != before["xp"]:
        raise ValueError("not the selected unawarded boss")
    opts = question["choices"]
    if len(opts) != 3 or len({str(o["value"]) for o in opts}) != len(opts):
        raise ValueError("need three distinct actual choices")
    # Compute the answer from the scanned file, never from an engine answer key.
    real = {r["path"] for r in w["files"]}

    def values(o):
        return {str(o.get("value")), str(o.get("text"))}

    def pick(field):
        candidates = set(str(x) for x in f.get(field, []) if x in real and x != f["path"])
        return [o for o in opts if values(o) & candidates]

    # Route by the exact *visible question*, not internal correctness or a
    # coincidental match with a file that has edges in both directions.
    kinds = {
        "Which file does this one import on the map?": "imports",
        "Which file imports this one on the map?": "imported_by",
        "How many lines did the scan count?": "lines",
    }
    reason = kinds.get(question.get("prompt"))
    if reason is None:
        raise ValueError("unknown visible question; revise the collector before capturing")
    matches = (
        pick(reason)
        if reason != "lines"
        else [o for o in opts if values(o) & {str(f["lines"]) + " lines", str(f["lines"])}]
    )
    if len(matches) != 1:
        raise ValueError("cannot uniquely verify a real scan answer")
    good = matches[0]
    wrong = next(o for o in opts if o != good)
    evidence.append(
        {
            "verified_scan_fact": {
                "path": f["path"],
                "field": reason,
                "value": f[reason],
                "correct_choice": good,
            }
        }
    )
    qframes = take("question", 2)
    miss = action("answer", wrong["value"])["state"]
    if (
        miss["xp"] != qs["xp"]
        or miss["questsDone"] != qs["questsDone"]
        or (miss.get("boss") or {}).get("phase") not in ("wrong", "retry", "blocked")
    ):
        raise ValueError("wrong answer did not produce required unawarded retry")
    mframes = take("blocked", 2)
    win = action("answer", good["value"])["state"]
    if (
        (win.get("boss") or {}).get("phase") not in ("victory", "won")
        or win["questsDone"] != qs["questsDone"] + 1
        or win["xp"] != qs["xp"] + 25
    ):
        raise ValueError("winner receipt/once-only boss quest award invalid")
    wframes = take("hit-and-victory", 4)
    if len(qframes) < 2 or qframes == mframes or len(wframes) < 2 or wframes == qframes:
        raise ValueError("actual question/hit/victory imagery did not vary")
    action("travel", f["path"])
    replay = action("open")["state"]
    if (
        (replay.get("boss") or {}).get("phase") != "cleared"
        or replay["xp"] != win["xp"]
        or replay["questsDone"] != win["questsDone"]
    ):
        raise ValueError("reopening the defeated boss changed progress")
    Path(job["proof"]).write_text(
        json.dumps(
            {
                "repository": w["repo"]["name"],
                "revision": w["repo"]["commit"],
                "world_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                "width": shape[0],
                "height": shape[1],
                "fps": fps,
                "frames": i,
                "events": evidence,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        "utf-8",
    )
    return i, shape

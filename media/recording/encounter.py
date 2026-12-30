"""Record fifteen seconds from an actual puzzle, without changing game state for a frame."""

import hashlib
import json
from pathlib import Path


def collect(job, media, reader, frames):
    i = 0
    shape = None
    fps, width = job["fps"], job["width"]
    evidence = []
    audited = {"frames": 0, "text_lines": 0, "min_safe_margin": None}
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
                "Unsupported native encounter call " + name + " (requires integrated guardian renderer)"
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
            frame = json.loads(reader("frame", j / fps, width))
            raw, dims = media.png_data(frame["png"])
            audited["frames"] += 1
            audited["text_lines"] += frame["lines"]
            if frame["margin"] is not None:
                prev = audited["min_safe_margin"]
                audited["min_safe_margin"] = frame["margin"] if prev is None else min(prev, frame["margin"])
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

    quest_target = action("questTarget").get("questTarget")
    if quest_target not in {row["path"] for row in w["files"]}:
        raise ValueError("recorded Click quest does not point to a mapped file")
    expected_award = int(quest_target == f["path"])
    start = action("travel", f["path"])
    before = start["state"]
    if before["path"] != f["path"]:
        raise ValueError("mismatched destination")
    take("approach", 1)
    question = action("open")
    qs = question["state"]
    if (qs.get("boss") or {}).get("path") != f["path"] or qs["xp"] != before["xp"]:
        raise ValueError("not the selected unawarded boss")
    real = {r["path"] for r in w["files"]}
    def correct_values(kind):
        if kind in ("imports", "imported_by"):
            return {str(x) for x in f.get(kind, []) if x in real and x != f["path"]}
        if kind == "export": return set(f.get("exports", []))
        if kind == "symbol": return {v["name"] for v in f.get("symbols", [])}
        if kind == "folder": return {f["path"].rsplit("/", 1)[0] if "/" in f["path"] else "."}
        if kind == "subject": return {r["subject"] for r in (w.get("history") or {}).get("last_changed", []) if r["path"] == f["path"]}
        if kind in ("todos", "language", "lines"): return {str(f[kind])}
        raise ValueError("unexpected visible question type: " + str(kind))

    prompts = {
        "imports": "Which file does this one import on the map?",
        "imported_by": "Which file imports this one on the map?",
        "export": "Which name is recorded as an export here?",
        "symbol": "Which declaration is recorded in this file?",
        "folder": "Which folder holds this file? (root = .)",
        "subject": "What is its latest recorded commit subject?",
        "todos": "How many TODO / FIXME markers were recorded?",
        "language": "What language does the atlas assign here?",
        "lines": "How many lines did the scan count?",
    }
    def real_choices(kind):
        if kind in ("imports", "imported_by"): return real - {f["path"]}
        if kind == "export": return {v for r in w["files"] for v in r.get("exports", [])}
        if kind == "symbol": return {v["name"] for r in w["files"] for v in r.get("symbols", [])}
        if kind == "folder": return {r["path"].rsplit("/",1)[0] if "/" in r["path"] else "." for r in w["files"]}
        if kind == "subject": return {r["subject"] for r in (w.get("history") or {}).get("last_changed", [])}
        if kind in ("todos", "lines", "language"): return {str(r[kind]) for r in w["files"]}
        return set()
    seen = set()
    for round_no in range(1, 4):
        q = action("snapshot")
        state = q["state"]; boss = state.get("boss") or {}
        kind = boss.get("questionType")
        if (boss.get("round"), boss.get("totalRounds"), boss.get("answered")) != (round_no, 3, round_no - 1) or kind in seen:
            raise ValueError("expected three distinct actual question types")
        if state["xp"] != qs["xp"] or state["questsDone"] != qs["questsDone"]:
            raise ValueError("guardian awarded before all three answers")
        seen.add(kind)
        actual = correct_values(kind)
        opts = q["choices"]
        if len(opts) != 4 or len({str(o["value"]) for o in opts}) != len(opts):
            raise ValueError("Click showcase requires distinct genuine choice alternatives")
        if q.get("prompt") != prompts.get(kind) or any(str(o["value"]) != o["text"] or str(o["value"]) not in real_choices(kind) for o in opts):
            raise ValueError("visible prompt/option not tied to an actual same-repository fact")
        matches = [o for o in opts if str(o["value"]) in actual]
        if len(matches) != 1:
            raise ValueError("cannot independently verify unique answer from real scan")
        good = matches[0]
        if str(good["value"]).casefold() in q["prompt"].casefold():
            raise ValueError("guardian prompt reveals the answer")
        wrong = next(o for o in opts if o != good)
        proof = {"round": round_no, "path": f["path"], "field": kind, "values": sorted(actual),
                 "choices": [o["value"] for o in opts], "correct_answer": good["value"], "prompt": q["prompt"], "question_state": state}
        take("question-" + str(round_no), 2)
        if round_no == 1:
            miss = action("answer", wrong["value"])["state"]
            if (miss["xp"] != qs["xp"] or miss["questsDone"] != qs["questsDone"] or
                (miss.get("boss") or {}).get("phase") != "wrong" or miss["boss"]["answered"] != 0):
                raise ValueError("wrong answer did not retain the unawarded round")
            proof.update(wrong_answer=wrong["value"], wrong_state=miss)
            take("blocked", 2)
        correct = action("answer", good["value"])["state"]
        expected = "victory" if round_no == 3 else "hit"
        if correct["boss"]["phase"] != expected or correct["boss"]["answered"] != round_no:
            raise ValueError("guardian did not register exactly one correct answer")
        if round_no < 3:
            if correct["xp"] != qs["xp"] or correct["questsDone"] != qs["questsDone"]:
                raise ValueError("intermediate hit incorrectly awarded points")
        else:
            if (correct["xp"] != qs["xp"] + 25 * expected_award or
                correct["questsDone"] != qs["questsDone"] + expected_award or
                correct["guardiansBeaten"] != qs["guardiansBeaten"] + 1 or
                correct["boss"]["xpAwarded"] != 25 * expected_award):
                raise ValueError("winner receipt/once-only quest award invalid")
        proof["correct_state"] = correct
        evidence.append({"verified_scan_fact": proof})
        take("hit-" + str(round_no) if round_no < 3 else "victory", 2)
    win = correct
    if len(seen) != 3 or i != job["seconds"] * fps:
        raise ValueError("incomplete three-question recording")
    action("travel", f["path"])
    replay = action("open")["state"]
    if (
        (replay.get("boss") or {}).get("phase") != "cleared"
        or replay["xp"] != win["xp"]
        or replay["questsDone"] != win["questsDone"]
        or replay["guardiansBeaten"] != win["guardiansBeaten"]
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
                "guardian_quest_target": quest_target,
                "text_safe_area": audited,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        "utf-8",
    )
    return i, shape

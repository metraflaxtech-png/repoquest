#!/usr/bin/env python3
"""Record an independently verified repository count. Never queries or writes GitHub."""
from datetime import datetime, timezone
import argparse
import html
import json
from pathlib import Path

SOURCE = "https://api.github.com/repos/metraflaxtech-png/repoquest"

def timestamp(value):
    # Minute precision is intentionally retained; no invented seconds.
    d = datetime.strptime(value, "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc)
    if d.strftime("%Y-%m-%dT%H:%MZ") != value:
        raise ValueError("Use UTC ISO timestamp with minute precision, YYYY-MM-DDTHH:MMZ")
    return d


def label(value):
    return timestamp(value).strftime("%d %b %Y · %H:%M UTC")


def render(data):
    points = data["observations"]
    if not points:
        raise ValueError("At least one verified observation is required")
    dates = [timestamp(p["observed_at"]) for p in points]
    counts = [p["stars"] for p in points]
    span = (dates[-1] - dates[0]).total_seconds()
    high = max(1, max(counts))
    x0, x1, y0, y1 = 74, 658, 158, 72
    latest = counts[-1]
    s = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 232" role="img" aria-labelledby="title desc">',
        '<title id="title">GitHub stars: observed counts</title>',
        f'<desc id="desc">{len(points)} verified snapshot(s). Latest count: {latest}, observed {html.escape(label(points[-1]["observed_at"]))}. Points are observations only.</desc>',
        '<rect x="1" y="1" width="718" height="230" rx="15" fill="#f6f1e6" stroke="#b7b9a8" stroke-width="2"/>',
        '<g font-family="system-ui, sans-serif" fill="#263d39">',
        '<text x="24" y="29" font-size="12" font-weight="700" letter-spacing="1.5">REPOQUEST · FIELD RECORD</text>',
        '<text x="24" y="50" font-size="17" font-weight="600">GitHub stars</text>',
        f'<text x="696" y="45" text-anchor="end" font-size="15" font-weight="700">{latest} observed</text>',
        '<g stroke="#b4c0b6" stroke-width="1"><path d="M74 72H658 M74 158H658 M74 72V158" fill="none"/></g>',
        f'<text x="64" y="76" font-size="11" text-anchor="end">{high}</text>',
        '<text x="64" y="162" font-size="11" text-anchor="end">0</text>',
    ]
    for index, point in enumerate(points):
        x = (x0 + x1) / 2 if span == 0 else x0 + (dates[index]-dates[0]).total_seconds()/span*(x1-x0)
        y = y0-(y0-y1)*point["stars"]/high
        s.append(
            f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{5.5 if index==len(points)-1 else 4}" fill="#337c78" stroke="#f6f1e6" stroke-width="1.5" data-stars="{point["stars"]}" data-observed-at="{point["observed_at"]}">'
            f'<title>{point["stars"]} stars · {html.escape(label(point["observed_at"]))}</title></circle>'
        )
    if len(points) == 1:
        s.append(f'<text x="{(x0+x1)/2:.0f}" y="183" font-size="11" font-weight="600" text-anchor="middle">{html.escape(label(points[0]["observed_at"]))}</text>')
        s.append('<text x="360" y="205" font-size="11" text-anchor="middle" fill="#647569">Launch baseline · one observation</text>')
    else:
        s.extend([
            f'<text x="{x0}" y="183" font-size="11">{html.escape(label(points[0]["observed_at"]))}</text>',
            f'<text x="{x1}" y="183" font-size="11" text-anchor="end">{html.escape(label(points[-1]["observed_at"]))}</text>',
            f'<text x="360" y="205" font-size="11" text-anchor="middle" fill="#647569">{len(points)} recorded observations · no interpolation</text>',
        ])
    s.append('</g></svg>')
    return "\n".join(s)+"\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--verified-stars", type=int, required=True, help="count already verified via GitHub API")
    parser.add_argument("--observed-at", required=True, help="actual UTC date and minute of that verification")
    args = parser.parse_args()
    root = args.checkout.resolve(strict=True)
    when, count = timestamp(args.observed_at), args.verified_stars
    if count < 0:
        parser.error("count cannot be negative")
    target = root / "media/star-history.json"
    if target.exists():
        data = json.loads(target.read_text("utf-8"))
        assert data["schema_version"] == 1 and data["source"] == SOURCE
        previous = data["observations"][-1]
        if previous["stars"] == count:
            print("Public count unchanged; no files touched.")
            return
        if when <= timestamp(previous["observed_at"]):
            raise ValueError("New verified observation must be later than the last")
    else:
        data = {"schema_version":1, "source":SOURCE, "observations":[]}
    data["observations"].append({"observed_at":args.observed_at, "stars":count})
    changed = {target: json.dumps(data, ensure_ascii=False, indent=2)+"\n",
               root / "media/star-history.svg": render(data)}
    if any(p.is_symlink() for p in changed):
        raise ValueError("Refusing to modify a symlink")
    for p, content in changed.items():
        with p.open("w", encoding="utf-8", newline="\n") as stream:
            stream.write(content)
    print("Recorded checked count:", count, "at", args.observed_at, "(" + str(len(data["observations"])) + " observed points)")


if __name__ == "__main__":
    main()

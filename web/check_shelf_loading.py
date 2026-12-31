"""Check that thumbnail requests follow the actual shelf viewport."""
import argparse
import json
import mimetypes
import struct
from pathlib import Path
from urllib.parse import unquote, urlsplit

from _browser_fixture import mock_trace


def verify(site, executable=None):
    from playwright.sync_api import expect, sync_playwright
    root, base = Path(site).resolve(), "https://repoquest.test/atlas/"
    manifest = json.loads((root / "gallery.json").read_text("utf-8"))
    if not manifest:
        return
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=executable)
        try:
            for width, height, fallback in [(1440, 900, False), (390, 844, False),
                                            (390, 844, "missing"), (390, 844, "throws"), (1440, 1800, False)]:
                context = browser.new_context(viewport={"width": width, "height": height},
                                              is_mobile=width < 500, has_touch=width < 500,
                                              reduced_motion="reduce", service_workers="block")
                thumbnails, errors = [], []

                def route(r):
                    if mock_trace(r, root):
                        return
                    url = r.request.url
                    leaf = unquote(urlsplit(url).path[len("/atlas/"):]) or "index.html"
                    f = (root / leaf).resolve()
                    if not url.startswith(base) or root not in f.parents or not f.is_file():
                        errors.append(url)
                        return r.abort()
                    if leaf.endswith("/card.png"):
                        thumbnails.append(leaf)
                    mime = "text/javascript" if f.suffix in (".mjs", ".js") else mimetypes.guess_type(f.name)[0]
                    r.fulfill(body=f.read_bytes(), content_type=mime or "application/octet-stream")

                context.route("**/*", route)
                page = context.new_page()
                page.on("pageerror", lambda error: errors.append(str(error)))
                if fallback == "missing":
                    page.add_init_script("window.IntersectionObserver=undefined")
                elif fallback == "throws":
                    page.add_init_script("""window.IntersectionObserver=class extends IntersectionObserver{
                      constructor(callback,options){if(options?.rootMargin)throw Error("Observation unavailable");super(callback,options);}
                    }""")
                page.goto(base)
                images = page.locator("#cards .card img")
                expect(images).to_have_count(len(manifest))
                expect(page.locator("#enter-preview")).to_be_enabled()
                page.evaluate("()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
                before = images.evaluate_all("""images=>images.map(img=>{
                  const r=img.getBoundingClientRect();
                  return {y:r.top,bottom:r.bottom,width:r.width,height:r.height};
                })""")
                paths = ["worlds/" + row["slug"] + "/card.png" for row in manifest]
                for i, path in enumerate(paths):
                    img = images.nth(i)
                    expect(img).to_have_attribute("alt", "")
                    expect(img).to_have_attribute("width", "600")
                    expect(img).to_have_attribute("height", "338")
                    if fallback or (before[i]["y"] < height and before[i]["bottom"] > 0):
                        expect(img).to_have_attribute("src", "./" + path)
                    elif before[i]["y"] > height + 192:
                        assert img.get_attribute("src") is None, (width, path, before[i])
                        assert path not in thumbnails, (width, path, thumbnails)
                if not fallback and height == 1800:
                    assert any(r["y"] < height for r in before), before
                if not fallback and height == 900 and len(manifest) > 2:
                    assert len(thumbnails) < len(manifest), thumbnails
                initial = len(thumbnails)
                # Use the real shelf navigation, then move down the actual cards.
                page.get_by_role("link", name="World shelf", exact=True).click()
                for i, path in enumerate(paths):
                    img = images.nth(i)
                    img.scroll_into_view_if_needed()
                    expect(img).to_have_attribute("src", "./" + path)
                    dimensions = list(struct.unpack(">II", (root / path).read_bytes()[16:24]))
                    assert img.evaluate("async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight]}") == dimensions, path
                    rect = img.bounding_box()
                    assert abs(rect["width"] - before[i]["width"]) < 1 and abs(rect["height"] - before[i]["height"]) < 1, (path, rect, before[i])
                    assert path in thumbnails, (path, thumbnails)
                    expect(page.locator("#cards .card").nth(i)).to_have_attribute("href", "./" + path.replace("card.png", "index.html"))
                assert sorted(thumbnails) == sorted(paths), thumbnails
                assert not errors, errors
                print(f"{width}×{height}: {initial} startup thumbnail requests, all {len(paths)} loaded on reaching cards; " +
                      ("native lazy fallback" if fallback else "viewport loading") + "; dimensions and links unchanged.")
                context.close()
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("--browser")
    args = parser.parse_args()
    verify(args.site, args.browser)

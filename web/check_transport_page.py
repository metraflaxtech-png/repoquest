#!/usr/bin/env python3
"""Exercise the staged worker and scoped links without live credentials or network."""
import argparse
import hashlib
import json
import mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit


def verify(site, executable=None):
    from playwright.sync_api import sync_playwright
    site = Path(site).resolve()
    base = "https://repoquest.test/atlas/"
    api = "https://api.github.com/repos/atlas/fixture"
    sha, root, subtree = "a" * 40, "b" * 40, "c" * 40
    fake = "fake-test-session-token"
    files = {"src/main.py": b"from src import helper\n", "src/helper.py": b"def answer(): pass\n"}

    def blob(body):
        return hashlib.sha1(b"blob " + str(len(body)).encode() + b"\0" + body).hexdigest()

    responses = {
        api: {"name": "fixture", "default_branch": "main", "private": False},
        api + "/git/matching-refs/heads/feature": [
            {"ref": "refs/heads/feature/x", "object": {"sha": sha, "type": "commit"}}],
        api + "/git/matching-refs/tags/feature": [],
        api + "/commits?sha=" + sha + "&per_page=1": [{"sha": sha, "commit": {"tree": {"sha": root}}}],
        api + "/git/trees/" + root: {"sha": root, "tree": [
            {"path": "src", "type": "tree", "mode": "040000", "sha": subtree}]},
        api + "/git/trees/" + subtree + "?recursive=1": {"sha": subtree, "tree": [
            {"path": p.removeprefix("src/"), "type": "blob", "mode": "100644", "sha": blob(body), "size": len(body)}
            for p, body in files.items()]},
        **{"https://raw.githubusercontent.com/atlas/fixture/" + sha + "/" + p: body for p, body in files.items()},
    }
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Range",
            "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Expose-Headers": "Retry-After, X-RateLimit-Remaining"}
    with sync_playwright() as playwright:
        kwargs = {"headless": True}
        if executable:
            kwargs["executable_path"] = executable
        browser = playwright.chromium.launch(**kwargs)
        try:
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True,
                                      service_workers="block", reduced_motion="reduce")
            requests, unexpected, errors, workers = [], [], [], []

            def route(r):
                url = r.request.url
                parts = urlsplit(url)
                headers = r.request.headers
                if url.startswith(base):
                    src = (site / (unquote(parts.path)[len("/atlas/"):] or "index.html")).resolve()
                    if site not in src.parents or not src.is_file():
                        unexpected.append(url)
                        r.abort()
                    else:
                        mime = "text/javascript" if src.suffix in (".mjs", ".js") else mimetypes.guess_type(src.name)[0]
                        r.fulfill(body=src.read_bytes(), content_type=mime or "application/octet-stream")
                    return
                requests.append((url, r.request.method, headers.get("authorization")))
                if r.request.method == "OPTIONS":
                    r.fulfill(status=204, headers=cors)
                elif url == api.replace("fixture", "limited"):
                    r.fulfill(status=429, body="", headers={**cors, "Retry-After": "120"})
                elif url in responses:
                    response = responses[url]
                    if isinstance(response, bytes):
                        r.fulfill(body=response, content_type="application/octet-stream", headers=cors)
                    else:
                        r.fulfill(json=response, headers=cors)
                else:
                    unexpected.append(url)
                    r.abort()

            ctx.route("**/*", route)
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("worker", lambda worker: workers.append(worker.url))
            page.goto(base)
            page.locator("#repository").wait_for()
            assert not requests, requests
            page.get_by_text("Optional GitHub token", exact=True).click()
            page.locator("#scan-token").fill(fake)
            page.locator("#repository").fill("https://github.com/atlas/fixture/tree/feature/x/src")
            page.locator("#launch").click()
            page.locator("#playing").get_by_text("fixture", exact=True).wait_for()
            assert any("scan-worker.mjs" in url for url in workers), workers
            query = parse_qs(urlsplit(page.url).query)
            assert query == {"repo": ["atlas/fixture"], "rev": [sha], "scan": ["1"], "path": ["src"], "ref": ["feature/x"]}, query
            assert page.evaluate("sessionStorage.getItem('repoquest.github.session-token')") == fake
            assert page.evaluate("localStorage.getItem('repoquest.github.session-token')") is None
            assert fake not in page.url
            assert page.locator("#scan-progress").is_hidden()
            api_calls = [x for x in requests if x[1] == "GET" and x[0].startswith("https://api.github.com/")]
            raw_calls = [x for x in requests if x[1] == "GET" and x[0].startswith("https://raw.githubusercontent.com/")]
            assert api_calls and all(x[2] == "Bearer " + fake for x in api_calls), api_calls
            assert len(raw_calls) == 2 and all(x[2] is None for x in raw_calls), raw_calls
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            with page.expect_download() as pending:
                page.locator("#download").click()
            download = pending.value.path().read_text("utf-8")
            payload = json.loads(download.split('id="repoquest-data">', 1)[1].split("</script>", 1)[0])
            assert payload["world"]["repo"]["github"] == {
                "repository": "atlas/fixture", "kind": "scan", "sourcePath": "src", "sourceRef": "feature/x"}
            assert fake not in download
            assert [f["path"] for f in payload["world"]["files"]] == sorted(files)
            page.locator("#close").click()
            page.locator("#repository").fill("atlas/limited")
            page.locator("#launch").click()
            page.locator("#retry-scan").wait_for()
            assert page.locator("#retry-scan").is_disabled()
            assert "Try again in 2 min" in page.locator("#status").inner_text()
            page.locator("#clear-token").click()
            assert page.evaluate("sessionStorage.getItem('repoquest.github.session-token')") is None
            page.goto(base+"?repo=atlas/fixture&rev="+sha+"&scan=1&ref=feature%2Fx&path=src&file=src/main.py")
            page.locator("#playing").get_by_text("fixture", exact=True).wait_for()
            assert "file=src%2Fmain.py" in page.url
            assert not unexpected and not errors, (unexpected, errors)
            print("390×844 actual staged worker, scoped ref and export, exact-origin token, session-only storage, rate-limit retry, query deep link: passed")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("--browser")
    args = parser.parse_args()
    verify(args.site, args.browser)

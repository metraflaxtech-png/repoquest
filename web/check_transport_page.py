#!/usr/bin/env python3
"""Exercise the staged worker and scoped links without live credentials or network."""
import argparse
import hashlib
import json
import mimetypes
import time
from email.utils import formatdate
from pathlib import Path
from urllib.parse import quote, parse_qs, unquote, urlsplit


def verify(site, executable=None):
    for width, height in ((1280, 800), (390, 844)):
        verify_viewport(site, executable, width, height)


def verify_viewport(site, executable, width, height):
    from playwright.sync_api import expect, sync_playwright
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
            "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Expose-Headers": "Retry-After, X-RateLimit-Remaining, X-RateLimit-Reset"}
    with sync_playwright() as playwright:
        kwargs = {"headless": True}
        if executable:
            kwargs["executable_path"] = executable
        browser = playwright.chromium.launch(**kwargs)
        try:
            ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width == 390,
                                      service_workers="block", reduced_motion="reduce")
            requests, unexpected, errors, workers = [], [], [], []

            denials = {}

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
                elif url in denials:
                    status, response_headers, message = denials[url]
                    r.fulfill(status=status, json={"message": message}, headers={**cors, **response_headers})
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
            # Invalid file URLs are rejected as soon as they are entered, not
            # after a scan or worker timeout. Submission stays network-free.
            page.locator("#repository").fill("https://github.com/atlas/fixture/blob/main/src/main.py")
            expect(page.locator("#status")).to_contain_text("Enter owner/repo", timeout=500)
            page.locator("#launch").click()
            expect(page.locator("#status")).to_contain_text("Enter owner/repo", timeout=500)
            assert not requests and not workers, (requests, workers)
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
            page.locator("#clear-token").click()
            assert page.evaluate("sessionStorage.getItem('repoquest.github.session-token')") is None
            details = page.locator("details.scan-token")
            summary = details.locator("summary")
            privacy = "Stored only in this browser session and never sent anywhere except api.github.com."
            cutoff = int(time.time()) + 150
            for slug, code, headers, message, limited, timed in [
                ("reset", 403, {"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": str(cutoff)}, "", True, True),
                ("retry-after", 429, {"Retry-After": formatdate(cutoff, usegmt=True)}, "", True, True),
                ("secondary", 403, {}, "You have exceeded a secondary rate limit.", True, False),
                ("no-time", 429, {}, "", True, False),
                ("forbidden", 403, {"X-RateLimit-Remaining": "49", "X-RateLimit-Reset": str(cutoff)},
                 "Resource not accessible by integration", False, False),
            ]:
                if details.evaluate("el => el.open"):
                    summary.click()
                assert not details.evaluate("el => el.open")
                endpoint = api.replace("fixture", slug)
                denials[endpoint] = (code, headers, message)
                page.locator("#repository").fill("atlas/" + slug)
                page.locator("#launch").click()
                expect(page.locator("#launch")).to_be_enabled()
                assert [r for r in requests if r[0] == endpoint] == [(endpoint, "GET", None)]
                status = page.locator("#status")
                retry = page.locator("#retry-scan")
                if limited:
                    expect(retry).to_be_visible()
                    expect(page.locator("#scan-token")).to_be_visible()
                    expect(page.locator("#token-policy")).to_contain_text(privacy)
                    assert details.evaluate("el => el.open")
                    if timed:
                        clock = page.evaluate("""s => new Date(s*1000).toLocaleTimeString([], {
                            hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'})""", cutoff)
                        expect(status).to_contain_text(clock)
                        expect(status).to_contain_text("3 min")
                        expect(retry).to_be_disabled()
                    else:
                        expect(status).to_contain_text("No retry time header")
                        expect(retry).to_be_enabled()
                else:
                    expect(status).to_contain_text("GitHub refused")
                    expect(retry).to_be_hidden()
                    assert not details.evaluate("el => el.open")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.goto(base+"?repo=atlas/fixture&rev="+sha+"&scan=1&ref=feature%2Fx&path=src&file=src/main.py")
            page.locator("#playing").get_by_text("fixture", exact=True).wait_for()
            assert "file=src%2Fmain.py" in page.url
            page.goto(base+"?repo="+quote("https://github.com/atlas/fixture/tree/feature/x/src",safe=""))
            page.locator("#playing").get_by_text("fixture", exact=True).wait_for()
            query = parse_qs(urlsplit(page.url).query)
            assert query == {"repo": ["atlas/fixture"], "rev": [sha], "scan": ["1"], "path": ["src"], "ref": ["feature/x"]}, query
            assert not unexpected and not errors, (unexpected, errors)
            print(f"{width}×{height}: staged worker, scoped ref/export, session token, 403/429 retry clocks, missing headers, permission denial, immediate file-URL rejection and tree share: passed")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("--browser")
    args = parser.parse_args()
    verify(args.site, args.browser)

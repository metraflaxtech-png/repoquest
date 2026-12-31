#!/usr/bin/env python3
"""Exercise the staged worker and scoped links without live credentials or network."""
import argparse
import hashlib
import json
import mimetypes
import re
import time
from email.utils import formatdate
from pathlib import Path
from urllib.parse import quote, parse_qs, unquote, urlsplit


def verify(site, executable=None, screenshots=None):
    if screenshots:
        screenshots.mkdir(parents=True, exist_ok=True)
    for width, height in ((1440, 900), (390, 844)):
        verify_viewport(site, executable, width, height, screenshots)


def verify_viewport(site, executable, width, height, screenshots):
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
        api + "/commits?sha=main&per_page=1": [{"sha": sha, "commit": {"tree": {"sha": root}}}],
        api + "/git/trees/" + root + "?recursive=1": {"sha": root, "tree": [
            {"path": p, "type": "blob", "mode": "100644", "sha": blob(body), "size": len(body)}
            for p, body in files.items()]},
        api.replace("fixture", "old-name"): {"name": "fixture", "full_name": "atlas/fixture", "default_branch": "main", "private": False},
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

            denials, held, rendering = {}, [], []
            hold_source = True
            hold_runtime = False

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
                        if hold_runtime and src.name == "engine.js":
                            rendering.append((r, src.read_bytes(), mime))
                        else:
                            r.fulfill(body=src.read_bytes(), content_type=mime or "application/octet-stream")
                    return
                if parts.hostname == "o4512694046031872.ingest.us.sentry.io":
                    # The demo reports rate-limit warnings to its error monitor; that is not GitHub traffic.
                    r.fulfill(status=200, body="{}", headers=cors)
                    return
                requests.append((url, r.request.method, headers.get("authorization")))
                if r.request.method == "OPTIONS":
                    r.fulfill(status=204, headers=cors)
                elif url in denials:
                    status, response_headers, message = denials[url]
                    r.fulfill(status=status, json={"message": message}, headers={**cors, **response_headers})
                elif url in responses:
                    response = responses[url]
                    if isinstance(response, bytes) and hold_source:
                        held.append((r, response))
                    elif isinstance(response, bytes):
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
            assert not requests and not any("scan-worker.mjs" in url for url in workers), (requests, workers)
            page.get_by_text("Optional GitHub token", exact=True).click()
            page.locator("#scan-token").fill(fake)
            page.locator("#repository").fill("https://github.com/atlas/fixture/tree/feature/x/src")
            # Record what the real worker actually reports; delay fixture source
            # bytes so the reading step can also be checked in the viewport.
            page.evaluate("""() => {
              window.stepsSeen=[];
              const h=document.querySelector('#scan-heading');
              new MutationObserver(()=>window.stepsSeen.push(h.textContent))
                .observe(h,{childList:true});
            }""")
            page.locator("#launch").click()
            detail = page.locator("#scan-detail")
            expect(detail).to_contain_text("0 / 2")
            expect(page.locator("#scan-steps [aria-current]")).to_have_text("Read")
            meter = page.locator("#scan-progress")
            assert meter.evaluate("e => e.value === 2 && e.max === 4")
            expect(meter).to_be_in_viewport(ratio=1)
            expect(page.locator("#cancel")).to_be_in_viewport(ratio=1)
            animation = "e => getComputedStyle(e,'::after').animationName"
            assert page.locator(".meter").evaluate(animation) == "none"
            page.emulate_media(reduced_motion="no-preference")
            assert page.locator(".meter").evaluate(animation) != "none"
            page.emulate_media(reduced_motion="reduce")
            expect(page.locator("#random-repo")).to_be_disabled()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if screenshots:
                page.screenshot(path=str(screenshots / f"reading-{width}.png"))
            hold_source = False
            for req, body in held:
                req.fulfill(body=body, content_type="application/octet-stream", headers=cors)
            page.locator("#playing").get_by_text("fixture", exact=True).wait_for()
            assert {"Reading tree", "Ranking files", "Reading source files", "Drawing regions"} <= set(page.evaluate("stepsSeen"))
            assert page.title() == "atlas/fixture · RepoQuest"
            expect(page.locator("#scan-work")).to_be_hidden()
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
                    expect(page.locator("#scan-token")).to_be_focused()
                    expect(page.locator("#scan-token")).to_be_in_viewport(ratio=1)
                    expect(retry).to_be_in_viewport(ratio=1)
                    if screenshots and slug == "reset":
                        page.screenshot(path=str(screenshots / f"retry-{width}.png"))
                    if timed:
                        clock = page.evaluate("""s => new Date(s*1000).toLocaleTimeString([], {
                            hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'})""", cutoff)
                        expect(status).to_contain_text(clock)
                        expect(status).to_contain_text("3 min")
                        expect(retry).to_be_disabled()
                        expect(retry).to_have_text(re.compile(r"^Retry in \d+:\d\d$"))
                        old = retry.inner_text()
                        expect(retry).not_to_have_text(old, timeout=2500)
                        expect(retry).to_be_in_viewport(ratio=1)
                    else:
                        expect(status).to_contain_text("No retry time header")
                        expect(retry).to_be_enabled()
                else:
                    expect(status).to_contain_text("GitHub refused")
                    expect(retry).to_be_hidden()
                    assert not details.evaluate("el => el.open")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            short = api.replace("fixture", "short-window")
            denials[short] = (429, {"Retry-After": "2"}, "")
            page.locator("#repository").fill("atlas/short-window")
            page.locator("#launch").click()
            retry = page.locator("#retry-scan")
            expect(retry).to_be_disabled()
            expect(retry).to_have_text("Retry scan", timeout=5000)
            expect(retry).to_be_enabled()
            assert len([r for r in requests if r[0] == short]) == 1, "never auto-retry at zero"
            denials[short] = (404, {}, "")
            retry.click()
            expect(page.locator("#status")).to_contain_text("not found")
            assert len([r for r in requests if r[0] == short]) == 2
            page.goto(base+"?repo=atlas/fixture&rev="+sha+"&scan=1&ref=feature%2Fx&path=src&file=src/main.py")
            page.locator("#playing").get_by_text("fixture", exact=True).wait_for()
            assert "file=src%2Fmain.py" in page.url
            page.goto(base+"?repo="+quote("https://github.com/atlas/fixture/tree/feature/x/src",safe=""))
            page.locator("#playing").get_by_text("fixture", exact=True).wait_for()
            query = parse_qs(urlsplit(page.url).query)
            assert query == {"repo": ["atlas/fixture"], "rev": [sha], "scan": ["1"], "path": ["src"], "ref": ["feature/x"]}, query
            # The offline metadata response identifies the canonical repository.
            # Exercise the actual browser route and pinned tree/blob requests;
            # the redirect transport itself is covered by the worker unit tests.
            page.goto(base+"?repo=atlas/old-name&scan=1")
            page.locator("#playing").get_by_text("fixture",exact=True).wait_for()
            assert page.title() == "atlas/fixture · RepoQuest"
            assert parse_qs(urlsplit(page.url).query)["repo"] == ["atlas/fixture"]
            assert any(r[0] == api.replace("fixture", "old-name") for r in requests)
            # A slow local renderer must not serialize the independent source scan.
            hold_runtime = True
            page.goto(base+"?repo=atlas/fixture&rev="+sha+"&scan=1&ref=feature%2Fx&path=src",wait_until="domcontentloaded")
            expect(page.locator("#scan-detail")).to_contain_text("World ready.")
            assert rendering and page.locator("#play").is_hidden()
            hold_runtime = False
            for request, body, mime in rendering:
                request.fulfill(body=body,content_type=mime)
            page.locator("#playing").get_by_text("fixture",exact=True).wait_for()
            assert not unexpected and not errors, (unexpected, errors)
            print(f"{width}×{height}: staged worker, scoped ref/export, session token, animated worker milestones, rate focus and countdown, manual retry only, missing headers, permission denial, immediate file-URL rejection and tree share: passed")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("--browser")
    parser.add_argument("--screenshots", type=Path, help="Save local images of loading and retry states")
    args = parser.parse_args()
    verify(args.site, args.browser, args.screenshots)
    import asyncio
    from check_survey_window import verify as verify_survey
    asyncio.run(verify_survey(args.site, args.browser, timed=False))

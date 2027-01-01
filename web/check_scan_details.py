"""Exercise collapsed readouts and verified fallbacks in the staged browser.

The three large-repository scans use the checked-in source indexes and an
interrupted raw-source transport. Click replays a recorded tree projection
with synthetic blob IDs. These are deterministic UI checks, not live timings.
"""
import argparse
import gzip
import hashlib
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from _browser_fixture import mock_trace


def click_fixture():
    path = Path(__file__).resolve().parent.parent / 'tests/fixtures/recorded-scans/click.json.gz'
    data = json.loads(gzip.decompress(path.read_bytes()))
    rows, blobs = [], {}
    for name, kind, mode, sha, size in data['rows']:
        if kind == 'blob':
            source = ('\n'.join(data['modules'].get(name, [])) + '\n').encode()
            if size < len(source):
                source = source[:size]
            body = source.ljust(size, b' ')
            blobs[name] = body
            sha = hashlib.sha1(b'blob ' + str(size).encode('ascii') + b'\0' + body).hexdigest()
        row = dict(path=name, type=kind, mode=mode, sha=sha)
        if size is not None:
            row['size'] = size
        rows.append(row)
    return data['commit'], data['tree'], rows, blobs


def verify(site, executable=None):
    from playwright.sync_api import sync_playwright
    site = site.resolve()
    src = Path(__file__).resolve().parent / 'surveys/manifest.mjs'
    pins = json.loads(src.read_text('utf-8').split('export const surveys=', 1)[1].strip().rstrip(';'))
    names = ('microsoft/vscode', 'torvalds/linux', 'vercel/next.js', 'pallets/click')
    click_sha, click_tree, click_rows, click_blobs = click_fixture()
    base = 'https://repoquest.test/atlas/'
    fresh, fresh_tree = 'a' * 40, 'b' * 40
    cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range',
            'Access-Control-Expose-Headers': 'Content-Range, X-RateLimit-Remaining',
            'X-RateLimit-Remaining': '50'}
    with sync_playwright() as pw:
        kwargs = {'headless': True}
        if executable:
            kwargs['executable_path'] = executable
        browser = pw.chromium.launch(**kwargs)
        try:
            for width, height, lines in [(1440, 900, 2), (390, 844, 3)]:
                ctx = browser.new_context(viewport={'width': width, 'height': height},
                                          reduced_motion='reduce', service_workers='block')
                for repo in names:
                    errors, unexpected = [], []
                    fallback = repo != 'pallets/click'
                    pin = next((p for p in pins if p['repository'] == repo), None)
                    commit, tree = (pin['commit'], pin['tree']) if fallback else (click_sha, click_tree)
                    api = 'https://api.github.com/repos/' + repo
                    raw = 'https://raw.githubusercontent.com/' + repo + '/' + commit + '/'
                    branch_head = fresh if fallback else commit
                    def route(r):
                        if mock_trace(r, site):
                            return
                        url = r.request.url
                        if url.startswith(base):
                            src = (site / (unquote(urlsplit(url).path)[len('/atlas/'):] or 'index.html')).resolve()
                            if site not in src.parents or not src.is_file():
                                unexpected.append(url)
                                r.abort()
                            else:
                                mime = 'text/javascript' if src.suffix in ('.mjs', '.js') else mimetypes.guess_type(src.name)[0]
                                r.fulfill(body=src.read_bytes(), content_type=mime or 'application/octet-stream')
                        elif r.request.method == 'OPTIONS':
                            r.fulfill(status=204, headers={**cors, 'Access-Control-Allow-Methods': 'GET, OPTIONS'})
                        elif url == api:
                            r.fulfill(json=dict(name=repo.split('/')[-1], full_name=repo, private=False,
                                                default_branch='main', size=300000 if fallback else 1000), headers=cors)
                        elif url == api + '/commits?sha=main&per_page=1':
                            r.fulfill(json=[dict(sha=branch_head, commit=dict(tree=dict(sha=fresh_tree if fallback else tree)))],
                                      headers=cors)
                        elif fallback and url.startswith(api + '/compare/' + commit + '...' + branch_head):
                            r.fulfill(status=404, body='{}', headers=cors)
                        elif fallback and url == api + '/commits?sha=' + commit + '&per_page=1':
                            r.fulfill(json=[dict(sha=commit, commit=dict(tree=dict(sha=tree)))], headers=cors)
                        elif not fallback and url == api + '/git/trees/' + tree + '?recursive=1':
                            r.fulfill(json=dict(sha=tree, truncated=False, tree=click_rows), headers=cors)
                        elif url.startswith(raw):
                            if fallback:
                                # No downloaded source bodies; the scanner
                                # can only use digest-verified indexed facts.
                                r.abort('connectionreset')
                            else:
                                body = click_blobs[unquote(url[len(raw):])]
                                byte_range = r.request.headers.get('range')
                                if byte_range:
                                    end = int(byte_range.split('-')[1])
                                    r.fulfill(status=206, body=body[:end+1], headers={
                                        **cors, 'Content-Range': 'bytes 0-' + str(end) + '/' + str(len(body))})
                                else:
                                    r.fulfill(body=body, content_type='application/octet-stream', headers=cors)
                        else:
                            unexpected.append(url)
                            r.abort()
                    ctx.route('**/*', route)
                    page = ctx.new_page()
                    page.on('pageerror', lambda error: errors.append(str(error)))
                    page.goto(base + '?repo=' + repo + '&scan=1')
                    summary = page.locator('#scan-summary')
                    facts = page.locator('#scan-facts')
                    details = page.locator('#scan-details')
                    summary.wait_for(timeout=15000)
                    expected = '80 mapped files.' + (' Showing an earlier confirmed revision.' if fallback else '')
                    assert summary.inner_text() == expected, (repo, summary.inner_text())
                    assert not details.evaluate('e=>e.open') and facts.is_hidden()
                    assert 'No history' not in page.locator('#readout').inner_text()
                    assert page.locator('#readout').evaluate(
                        '(e,n)=>e.getBoundingClientRect().height<=parseFloat(getComputedStyle(e).lineHeight)*n+1',
                        lines), (repo, width, page.locator('#readout').bounding_box())
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), (repo, width)
                    assert page.evaluate("new URL(location.href).searchParams.get('rev')") == commit
                    toggle = details.locator('summary')
                    page.locator('#close').focus()
                    page.keyboard.press('Tab')
                    assert toggle.evaluate('e=>e===document.activeElement')
                    page.keyboard.press('Enter')
                    assert details.evaluate('e=>e.open') and facts.is_visible()
                    expanded = facts.inner_text()
                    assert commit[:8] in expanded and 'No history in browser scans.' in expanded
                    if fallback:
                        assert fresh[:8] in expanded and 'Showing the verified source index' in expanded
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                    page.keyboard.press('Space')
                    assert facts.is_hidden() and summary.inner_text() == expected
                    assert not errors and not unexpected, (repo, errors, unexpected)
                    print(f'{repo} {width}×{height}: ≤{lines} lines, keyboard disclosure, exact revision, no overflow; earlier revision visible={fallback}')
                    page.close()
                    ctx.unroute('**/*', route)
                ctx.close()
        finally:
            browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--browser')
    args = parser.parse_args()
    verify(args.site, args.browser)

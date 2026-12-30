#!/usr/bin/env python3
"""Open production-shaped shared links in Chromium, using only a staged site and pinned responses."""
import argparse
import gzip
import hashlib
import json
import mimetypes
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from playwright.sync_api import expect, sync_playwright


BASE = 'https://metraflaxtech-png.github.io/repoquest/'
API = 'https://api.github.com/repos/'
RAW = 'https://raw.githubusercontent.com/'
SHA = 'a' * 40
TREE = 'b' * 40
FILE = 'lib/café #%?.py'
SOURCE = b'def entry():\n    return 1\n'


def verify(site, executable):
    site = site.resolve()
    class Meta(HTMLParser):
        def handle_starttag(self, tag, fields):
            row = dict(fields)
            if tag == 'meta':
                tags[row.get('property') or row.get('name')] = row.get('content')
    # Share bots on static Pages read the HTML, not client-side mutations.
    tags = {}
    Meta().feed((site / 'index.html').read_text(encoding='utf-8'))
    assert tags['og:type'] == 'website' and tags['twitter:card'] == 'summary_large_image'
    for prefix in ('og', 'twitter'):
        assert 'RepoQuest' in tags[prefix + ':title'] and tags[prefix + ':description']
        assert tags[prefix + ':image'] == BASE + 'social-preview.png' and tags[prefix + ':image:alt']
    assert (site / 'social-preview.png').read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
    manifest = json.loads((site / 'gallery.json').read_text(encoding='utf-8'))
    click = next(row for row in manifest if row['repo'] == 'pallets/click')
    path = 'src/click/__init__.py'
    rawpath = quote(FILE, safe='/')
    digest = hashlib.sha1(b'blob ' + str(len(SOURCE)).encode() + b'\0' + SOURCE).hexdigest()
    fixture = {
        API + 'atlas/fixture': {'name': 'fixture', 'default_branch': 'main', 'private': False},
        API + 'atlas/fixture/commits?sha=' + SHA + '&per_page=1': [{'sha': SHA, 'commit': {'tree': {'sha': TREE}}}],
        API + 'atlas/fixture/git/trees/' + TREE + '?recursive=1': {'truncated': False, 'tree': [
            {'type': 'blob', 'mode': '100644', 'path': FILE, 'size': len(SOURCE), 'sha': digest}]},
        RAW + 'atlas/fixture/' + SHA + '/' + rawpath: SOURCE,
    }
    # The chip smoke replays one recorded core path from each project. These
    # small module projections are not live source or a full network benchmark.
    examples = {'Click': ('pallets/click', None), 'Express': ('expressjs/express', 'lib/express.js'),
                'ripgrep': ('BurntSushi/ripgrep', 'crates/core/main.rs'),
                'Requests': ('psf/requests', 'src/requests/api.py')}
    example_records = {}
    for label, (repo, core_path) in examples.items():
        if core_path is None:
            continue
        sample = Path(__file__).resolve().parents[1] / 'tests/fixtures/recorded-scans' / (label.lower() + '.json.gz')
        with gzip.open(sample, 'rt', encoding='utf-8') as stream:
            record = json.load(stream)
        assert repo == record['repo'] and core_path in record['modules']
        body = ('\n'.join(record['modules'][core_path]) + '\n').encode()
        blob = hashlib.sha1(b'blob ' + str(len(body)).encode() + b'\0' + body).hexdigest()
        prefix = API + repo
        example_records.update({
            prefix: {'name': repo.split('/')[1], 'default_branch': 'example', 'private': False},
            prefix + '/commits?sha=example&per_page=1': [{'sha': record['commit'], 'commit': {'tree': {'sha': record['tree']}}}],
            prefix + '/git/trees/' + record['tree'] + '?recursive=1': {'truncated': False, 'tree': [
                {'type': 'blob', 'mode': '100644', 'path': core_path, 'size': len(body), 'sha': blob}]},
            RAW + repo + '/' + record['commit'] + '/' + core_path: body,
        })
    records = {**fixture, **example_records}
    # The gallery JSON payload and the playable standalone file have identical provenance and data.
    for row in manifest:
        folder = site / 'worlds' / row['slug']
        separate = json.loads((folder / 'world.json').read_text(encoding='utf-8'))
        html = (folder / 'index.html').read_text(encoding='utf-8')
        embedded = json.loads(html.split('<script type="application/json" id="repoquest-data">', 1)[1].split('</script>', 1)[0])
        assert separate == embedded and embedded['world']['repo']['github'] == {'repository': row['repo'], 'kind': 'gallery'}
    assert (site / 'badge.svg').is_file()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=executable)
        for width, height in [(1440, 900), (390, 844), (320, 640)]:
            ctx = browser.new_context(viewport={'width': width, 'height': height}, service_workers='block',
                                      permissions=['clipboard-read', 'clipboard-write'])
            upstream, errors = [], []
            def route(r):
                url = r.request.url
                if url.startswith(BASE):
                    leaf = unquote(urlsplit(url).path[len('/repoquest/'):]) or 'index.html'
                    f = (site / leaf).resolve()
                    if f.is_file() and site in f.parents:
                        mime = 'text/javascript' if f.suffix in ('.mjs', '.js') else mimetypes.guess_type(f.name)[0]
                        r.fulfill(body=f.read_bytes(), content_type=mime or 'application/octet-stream')
                        return
                if url in records:
                    upstream.append(url)
                    value = records[url]
                    if isinstance(value, bytes):
                        r.fulfill(body=value, headers={'Access-Control-Allow-Origin': '*'}, content_type='application/octet-stream')
                    else:
                        r.fulfill(json=value, headers={'Access-Control-Allow-Origin': '*'})
                    return
                errors.append('unexpected request: ' + url)
                r.abort()
            ctx.route('**/*', route)
            page = ctx.new_page()
            page.set_default_timeout(8000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            def open_link(url):
                page.goto(url)
                page.locator('#play .rq-scene').wait_for()
                assert not page.locator('#showcase').is_visible()
            def check_source(url):
                link = page.get_by_role('link', name='Open this file on GitHub')
                assert link.get_attribute('href') == url, (link.get_attribute('href'), url)
                assert link.get_attribute('target') == '_blank'
                assert {'noopener', 'noreferrer'} <= set(link.get_attribute('rel').split())
            def copy(label, expected):
                btn = page.get_by_role('button', name=label, exact=True)
                btn.focus()
                btn.press('Enter')
                page.wait_for_function("async s=>await navigator.clipboard.readText()===s", arg=expected)
                return page.evaluate('navigator.clipboard.readText()')
            # Measure the first draw of the *actual* preview canvas (not DOM ready).
            # Use the browser clock from navigation start. No interaction, sleeps,
            # outbound connection or thumbnail qualifies as a first frame.
            page.add_init_script("""(() => {
              const proto=CanvasRenderingContext2D.prototype, draw=proto.drawImage;
              proto.drawImage=function(...args){ const result=draw.apply(this,args);
                if(this.canvas.id==='preview-scene' && window.firstPreview===undefined)
                  window.firstPreview=performance.now();
                return result;
              };
            })()""")
            page.goto(BASE)
            expect(page.locator('#enter-preview')).to_be_enabled()
            first = page.evaluate('window.firstPreview')
            assert first <= 1000, ('first drawn preview in staged no-network fixture', width, first)
            preview = page.locator('#preview-scene')
            initial = preview.evaluate('c=>c.toDataURL()')
            page.wait_for_function("s=>document.querySelector('#preview-scene').toDataURL()!==s", arg=initial)
            assert not upstream, 'landing should never contact GitHub'
            box = page.get_by_role('textbox', name='Paste any GitHub repo')
            assert page.locator('.builder input[type="text"]:visible').count() == 1
            a, b = preview.bounding_box(), box.bounding_box()
            assert a['y'] + a['height'] < b['y']
            # Choose Click, then exclude the currently entered Click and choose
            # Requests. The former is prebuilt, the latter uses the real worker.
            picker = page.get_by_role('button', name='Random famous repo')
            page.evaluate("Math.random=()=>0")
            picker.focus()
            picker.press('Enter')
            page.locator('#play .rq-scene').wait_for()
            assert page.title() == 'pallets/click · RepoQuest' and not upstream
            assert page.locator('#repository').input_value() == 'pallets/click'
            picker.click()
            expect(page).to_have_title('psf/requests · RepoQuest')
            assert page.locator('#repository').input_value() == 'psf/requests'
            assert set(upstream) == {url for url in example_records if '/psf/requests' in url}
            assert page.locator('meta[property="og:title"]').get_attribute('content') == page.title()
            assert page.locator('meta[name="twitter:title"]').get_attribute('content') == page.title()
            page.goto(BASE)
            nav = page.get_by_role('navigation', name='Example repositories')
            assert nav.get_by_role('link').count() == len(examples)
            for label, (repo, core_path) in examples.items():
                link = nav.get_by_role('link', name=label, exact=True)
                assert link.get_attribute('href') == '?repo=' + repo
                if width == 1440:
                    link.click()
                    page.locator('#play .rq-scene').wait_for()
                    assert page.locator('#playing').inner_text().lower() == repo.split('/')[1].lower()
                    if core_path:
                        page.get_by_role('button', name='Search', exact=True).click()
                        page.get_by_role('searchbox', name='Search scanned files').fill(core_path)
                        page.get_by_role('button', name=core_path, exact=True).click()
                        assert core_path in page.get_by_role('link', name='Open this file on GitHub').get_attribute('href')
                    page.goto(BASE)
            upstream.clear()
            print(f'{width}×{height}: first real drawn preview {first:.0f} ms (local staged fixture, before input)')
            open_link(BASE + '?repo=pallets/click')
            assert page.locator('#playing').inner_text() == 'Click'
            world = BASE + '?repo=pallets/click&rev=' + click['commit']
            copy('Copy link', world)
            search = page.get_by_role('button', name='Search', exact=True)
            search.focus()
            search.press('Enter')
            field = page.get_by_role('searchbox', name='Search scanned files')
            assert field.evaluate('e=>e===document.activeElement')
            field.fill(path)
            page.get_by_role('button', name=path, exact=True).press('Enter')
            check_source('https://github.com/pallets/click/blob/' + click['commit'] + '/' + path)
            copied = copy('Copy building link', world + '&file=' + quote(path, safe=''))
            open_link(copied)
            check_source('https://github.com/pallets/click/blob/' + click['commit'] + '/' + path)
            assert not upstream
            page.goto(BASE + '?repo=atlas/fixture&file=..%2Fescape')
            page.get_by_text('Invalid world link.', exact=False).wait_for()
            assert not upstream and not page.locator('#play').is_visible()
            assert page.title() == 'RepoQuest · The codebase field atlas'
            live = BASE + '?repo=atlas/fixture&rev=' + SHA + '&scan=1'
            open_link(live + '&file=' + quote(FILE, safe=''))
            check_source('https://github.com/atlas/fixture/blob/' + SHA + '/' + rawpath)
            assert set(upstream) == set(fixture) and len(upstream) == len(fixture)
            # Clipboard rejection must leave a usable, selected link instead of claiming success.
            page.evaluate("""Object.defineProperty(navigator.clipboard,'writeText',
                         {value:()=>Promise.reject(new Error('not permitted'))})""")
            page.get_by_role('button', name='Copy building link', exact=True).press('Enter')
            manual = page.get_by_role('textbox', name='Link to copy')
            assert manual.input_value() == live + '&file=' + quote(FILE, safe='')
            assert manual.evaluate('e=>e===document.activeElement && e.selectionStart===0 && e.selectionEnd===e.value.length')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal overflow'
            page.locator('#close').press('Enter')
            assert page.title() == 'RepoQuest · The codebase field atlas'
            assert page.url == BASE and page.locator('#repository').evaluate('e=>e===document.activeElement')
            assert not errors, errors
            print(f'{width}×{height}: gallery + pinned scan; keyboard building link round-trip; special characters; clipboard fallback')
            ctx.close()
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--browser', help='Path to installed Chromium')
    args = parser.parse_args()
    verify(args.site, args.browser)

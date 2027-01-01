#!/usr/bin/env python3
"""Exercise the actual staged Pages app in Chromium, with all requests intercepted."""
import argparse
import json
import hashlib
import mimetypes
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

from _browser_fixture import mock_trace


def verify(site, executable=None, screenshots=None):
    from playwright.sync_api import Error, sync_playwright
    fixture = b'import helper\n# TODO: add a field\n'
    helper = b'def answer():\n    return 42\n'
    sha, tree = ('a' * 40, 'b' * 40)
    def blob_id(data):
        return hashlib.sha1(b'blob ' + str(len(data)).encode('ascii') + b'\0' + data).hexdigest()
    a, b = blob_id(fixture), blob_id(helper)
    pre = 'https://api.github.com/repos/atlas/fixture'
    records = {
        pre: {'name': 'fixture', 'private': False, 'default_branch': 'main'},
        pre + '/commits?sha=main&per_page=1': [{'sha': sha, 'commit': {'tree': {'sha': tree}}}],
        pre + '/git/trees/' + tree + '?recursive=1': {'truncated': False, 'tree': [
            {'path': p, 'mode': '100644', 'type': 'blob', 'sha': h, 'size': len(raw)}
            for p, h, raw in [('app.py', a, fixture), ('helper.py', b, helper)]]},
        'https://raw.githubusercontent.com/atlas/fixture/' + sha + '/app.py': fixture,
        'https://raw.githubusercontent.com/atlas/fixture/' + sha + '/helper.py': helper,
    }
    site = Path(site).resolve()
    manifest = json.loads((site / 'gallery.json').read_text(encoding='utf-8'))
    base = 'https://repoquest.test/atlas/'
    if screenshots:
        screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        args = {'headless': True}
        if executable:
            args['executable_path'] = executable
        browser = p.chromium.launch(**args)
        try:
            for width, height in [(1440, 900), (1280, 800), (600, 900), (521, 800), (390, 844), (320, 640)]:
                ctx = browser.new_context(viewport={'width': width, 'height': height},
                                          has_touch=width < 500, service_workers='block',
                                          reduced_motion='no-preference')
                errors, upstream, unexpected, blocked = [], [], [], []
                held, hold_first, local_assets = [], True, set()
                def route(r):
                    if mock_trace(r, site):
                        return
                    url = r.request.url
                    if url.startswith(base):
                        local_assets.add(urlsplit(url).path.rsplit('/', 1)[-1])
                        if hold_first and url.endswith('/app.mjs'):
                            held.append(r)
                            return
                    if url == pre.replace('fixture', 'slow'):
                        blocked.append(r)
                        return  # Hold a real worker request until the player cancels.
                    if url in records:
                        upstream.append(url)
                        body = records[url]
                        if isinstance(body, bytes):
                            r.fulfill(body=body, content_type='application/octet-stream',
                                      headers={'Access-Control-Allow-Origin': '*'})
                        else:
                            r.fulfill(json=body, headers={'Access-Control-Allow-Origin': '*'})
                    elif url == pre.replace('fixture', 'absent'):
                        r.fulfill(status=404, body='', headers={'Access-Control-Allow-Origin': '*'})
                    elif url.startswith(base):
                        name = unquote(urlsplit(url).path)[len('/atlas/'):] or 'index.html'
                        src = (site / name).resolve()
                        if site not in src.parents or not src.is_file():
                            unexpected.append(url)
                            r.abort()
                        else:
                            mime = 'text/javascript' if src.suffix in ('.mjs', '.js') else mimetypes.guess_type(src.name)[0] or 'application/octet-stream'
                            r.fulfill(body=src.read_bytes(), content_type=mime)
                    else:
                        unexpected.append(url)
                        r.abort()
                ctx.route('**/*', route)
                page = ctx.new_page()
                page.on('pageerror', lambda exc: errors.append(str(exc)))
                workers = []
                page.on('worker', lambda worker: workers.append(worker.url))
                # Let the shell paint while the application module is still
                # downloading. Mounting the preview must not move the form.
                page.goto(base, wait_until='commit')
                page.locator('#showcase[aria-busy="true"] canvas').wait_for()
                assert page.locator('#enter-preview').is_disabled()
                assert page.locator('#preview-motion').is_disabled()
                initial_top = page.locator('.builder').bounding_box()['y']
                assert len(held) == 1
                hold_first = False
                held[0].fulfill(body=(site / 'app.mjs').read_bytes(),
                                content_type='text/javascript')
                if manifest:
                    page.locator('#enter-preview:enabled').wait_for()
                    assert not local_assets.intersection({'scan.mjs', 'rank.mjs', 'scan-facts.mjs', 'github.mjs', 'export.mjs', 'pack.mjs'})
                    assert abs(page.locator('.builder').bounding_box()['y'] - initial_top) <= 1
                    assert page.get_by_role('button', name='Play this world:', exact=False).is_visible()

                    page.locator('.card').first.wait_for()
                    assert page.locator('.card').count() == len(manifest)
                else:
                    page.locator('#cards .empty').wait_for()
                def no_overflow():
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'overflow at ' + str(width)
                no_overflow()
                if width <= 600:
                    assert page.locator('#repository').evaluate("""e =>
                      e.type === 'text' && e.inputMode === 'url' && e.enterKeyHint === 'go' &&
                      parseFloat(getComputedStyle(e).fontSize) >= 16
                    """), 'mobile repository input at ' + str(width)
                # Account for the actual font and padding rather than a hard-coded width.
                assert page.locator('#repository').evaluate("""e=>{
                  const c=document.createElement('canvas').getContext('2d'),s=getComputedStyle(e);
                  c.font=s.font;return c.measureText(e.placeholder).width <=
                    e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);
                }"""), 'example clipped at ' + str(width)
                assert not upstream, 'Landing unexpectedly requested GitHub'
                hints = page.locator('link[rel="preconnect"]')
                assert not hints.count()
                if manifest:
                    scene = page.locator('#preview-scene')
                    scene.wait_for()
                    box = scene.bounding_box()
                    assert box and 0 <= box['y'] < height / 2 and box['width'] > min(270, width * .8)
                    assert box['y'] + box['height'] < page.locator('#repository').bounding_box()['y']
                    # The visitor has not clicked, scrolled or focused a control.
                    # Prove the real first-screen canvas autonomously changes.
                    initial = scene.evaluate('c=>c.toDataURL()')
                    page.wait_for_function("s=>document.querySelector('#preview-scene').toDataURL()!==s", arg=initial)
                    assert page.get_by_role('button', name='Pause preview').is_visible()
                    page.emulate_media(reduced_motion='reduce')
                    page.get_by_role('button', name='Resume preview').wait_for()
                    still = scene.evaluate('c=>c.toDataURL()')
                    page.wait_for_timeout(350)
                    assert scene.evaluate('c=>c.toDataURL()') == still, 'reduced motion must pause the preview'
                    page.get_by_role('button', name='Resume preview').click()
                    page.wait_for_function("s=>document.querySelector('#preview-scene').toDataURL()!==s", arg=still)
                    page.get_by_role('button', name='Pause preview').click()
                    page.locator('#enter-preview').click()
                    assert page.locator('#game .rq-scene').evaluate('e=>e===document.activeElement')
                    assert page.locator('#game .rq').count() == 1
                    previous = page.locator('#playing').inner_text()
                    page.locator('#repository').fill('https://github.com/atlas/fixture/blob/main/file.py')
                    assert not hints.count() and not upstream
                    page.locator('#repository').fill('atlas/fixture')
                    assert hints.evaluate_all("els=>els.map(e=>[e.href,e.crossOrigin])") == [
                        ['https://api.github.com/', 'anonymous']]
                    assert not upstream, 'A connection hint must not fetch repository data'
                    page.locator('#repository').fill('')
                    page.locator('#repository').fill('atlas/slow')
                    page.locator('#launch').click()
                    page.locator('#scan-progress').wait_for()
                    page.locator('#cancel').click()
                    page.get_by_text('Scan cancelled.', exact=True).wait_for()
                    for pending_route in blocked:
                        try:
                            pending_route.abort()
                        except Error:
                            pass  # Worker termination already cancelled the route.
                    blocked.clear()
                    assert page.locator('#play').is_visible() and page.locator('#playing').inner_text() == previous
                    page.locator('#repository').fill('atlas/absent')
                    page.locator('#launch').click()
                    page.get_by_text('Repository or revision not found.', exact=False).wait_for()
                    assert page.locator('#play').is_visible() and page.locator('#playing').inner_text() == previous
                    assert page.locator('#game .rq').count() == 1
                    page.locator('#close').click()
                    assert page.locator('#play').is_hidden() and scene.is_visible()
                    assert page.locator('#repository').evaluate('e=>e===document.activeElement')
                    assert page.locator('#game .rq').count() == 0, 'the preview must not mount a hidden game'
                if screenshots:
                    page.screenshot(path=str(screenshots / ('landing-' + str(width) + '.png')))
                page.locator('#repository').fill('atlas/fixture')
                page.locator('#launch').click()
                page.locator('#game .rq-scene').wait_for()
                assert page.locator('#playing').inner_text() == 'fixture'
                assert hints.evaluate_all("els=>els.map(e=>[e.href,e.crossOrigin])") == [
                    ['https://api.github.com/', 'anonymous'], ['https://raw.githubusercontent.com/', 'anonymous']]
                assert page.locator('#scan-summary').inner_text() == '2 mapped files.'
                assert page.locator('#game .rq-scene').evaluate('e => e === document.activeElement')
                disclosure = page.locator('#scan-details')
                facts = page.locator('#scan-facts')
                assert not disclosure.evaluate('e => e.open')
                assert not facts.is_visible()
                assert 'No history' not in page.locator('#readout').inner_text()
                # Keyboard navigation reaches the native disclosure after the
                # world controls, and Enter and Space both toggle it.
                page.locator('#close').focus()
                page.keyboard.press('Tab')
                summary = disclosure.locator('summary')
                assert summary.evaluate('e => e === document.activeElement')
                page.keyboard.press('Enter')
                assert disclosure.evaluate('e => e.open') and facts.is_visible()
                assert 'Showing 2 of 2 eligible files.' in facts.inner_text()
                assert 'No history' in facts.inner_text()
                page.keyboard.press('Space')
                assert not disclosure.evaluate('e => e.open') and not facts.is_visible()
                assert not page.locator('#game .rq-scan').count()
                # Drive the actual built game after pasting a fixture repository.
                # The minimap contains a player mark but no animated scenery, so
                # a changed bitmap is evidence of movement, not of ambient art.
                canvas = page.locator('#game .rq-scene')
                mini = page.locator('#game .rq-mini')
                before = mini.evaluate('c=>c.toDataURL()')
                canvas.focus()
                page.keyboard.down('ArrowDown')
                try:
                    page.wait_for_function("""s=>document.querySelector('#game .rq-mini').toDataURL()!==s""",
                                           arg=before, timeout=3000)
                finally:
                    page.keyboard.up('ArrowDown')
                page.keyboard.press('e')
                # The keeper may be reached directly or from the lodge panel.
                talk = page.get_by_role('button', name='Talk to keeper', exact=True)
                if talk.is_visible():
                    talk.click()
                page.locator('#game .rq-dialogue').wait_for()
                assert page.locator('#game .rq-keeper-ledger').count() == 1
                assert 'XP' in page.locator('#game .rq-score').inner_text()
                page.get_by_role('button', name='Back to file', exact=True).click()
                # A report with several warnings must not bump either action below it.
                collapsed = page.locator('#readout').bounding_box()
                facts.evaluate("(e)=>e.append(' '+('A long scan notice. '.repeat(20)))")
                assert page.locator('#readout').bounding_box() == collapsed
                summary.click()
                assert facts.is_visible()
                no_overflow()
                header = page.locator('#readout').bounding_box()
                for button in ('#download', '#close'):
                    b = page.locator(button).bounding_box()
                    assert b['y'] + b['height'] <= header['y'] + 1, (width, button, b, header)
                if screenshots:
                    page.locator('#play').scroll_into_view_if_needed()
                    page.screenshot(path=str(screenshots / f'long-status-{width}.png'))
                page.locator('#theme').select_option('night')
                assert page.locator('#game .rq').get_attribute('data-theme') == 'night'
                page.locator('[aria-label="Atlas palette"]').select_option('autumn')
                with page.expect_download() as pending:
                    page.locator('#download').click()
                download = pending.value
                assert download.suggested_filename == 'fixture-quest.html'
                with tempfile.TemporaryDirectory() as tmp:
                    dst = Path(tmp) / 'world.html'
                    download.save_as(dst)
                    offline = ctx.new_page()
                    offline.on('pageerror', lambda exc: errors.append(str(exc)))
                    offline.set_content(dst.read_text(encoding='utf-8'))
                    assert offline.locator('#game canvas').count()
                    assert offline.evaluate("repoquestGame.getState().theme") == 'autumn'
                    assert offline.evaluate("repoquestGame.fastTravel('helper.py')")
                    assert offline.evaluate("repoquestGame.getState().path") == 'helper.py'
                    assert offline.locator('.rq-scan').count() == 1
                    assert 'History not included' in offline.locator('.rq-scan').inner_text()
                    if width == 1440:
                        shell = offline.locator('#game>.rq').bounding_box()
                        assert shell['width'] >= width - 2 and abs(shell['height'] - height) <= 2, shell
                    # The standalone camera reframes to its stage. A fixed 16:9
                    # check would let letterboxing pass and reject a wider atlas.
                    offline.wait_for_function("""() => {
                      const canvas=document.querySelector('.rq-scene');
                      const a=canvas.getBoundingClientRect(), b=canvas.parentElement.getBoundingClientRect();
                      return Math.abs(a.width-b.width)<=1 && Math.abs(a.height-b.height)<=1 &&
                        Math.abs(canvas.width/canvas.height-a.width/a.height)<.012;
                    }""")
                    if screenshots:
                        offline.screenshot(path=str(screenshots / f'offline-{width}.png'))
                    offline.close()
                no_overflow()
                if screenshots:
                    page.screenshot(path=str(screenshots / ('session-' + str(width) + '.png')))
                page.locator('#close').click()
                assert page.locator('#play').is_hidden()
                page.locator('#repository').fill('atlas/absent')
                page.locator('#launch').click()
                page.get_by_text('Repository or revision not found.', exact=False).wait_for()
                assert not errors, errors
                assert not unexpected, unexpected
                assert len(upstream) == 5, upstream
                assert any('scan-worker.mjs' in url for url in workers), workers
                print(f'{width}×{height}: autoplay before input, reduced-motion pause/resume, live play, cancellation, gallery, pasted scan, walk, keeper, offline export and no overflow')
                ctx.close()
        finally:
            browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--browser', help='Installed Chromium executable (default: Playwright browser)')
    parser.add_argument('--screenshots', type=Path, help='Optional local screenshot directory')
    args = parser.parse_args()
    verify(args.site, args.browser, args.screenshots)
    from check_tour_worker import verify as verify_live_tour
    verify_live_tour(args.site, args.browser)
    from check_shelf_loading import verify as verify_shelf_loading
    verify_shelf_loading(args.site, args.browser)
    from check_scan_details import verify as verify_scan_details
    verify_scan_details(args.site, args.browser)

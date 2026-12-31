"""Check first-visit, touch and keyboard play in staged Pages and its own offline export.

python tests/integration/check_game_controls.py STAGED_SITE [--browser PATH] [--receipts DIR]
Uses Python Playwright; serves only local files and fails on unexpected network requests.
"""
import argparse
import functools
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import runpy
import tempfile
import threading


class QuietFiles(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def measure(page, label):
    data = page.evaluate("""() => {
      const scene=document.querySelector('.rq-scene').getBoundingClientRect();
      const rect=n=>n.getBoundingClientRect(), seen=n=>rect(n).width&&rect(n).height;
      const bars=['.rq-map-button','.rq-region','.rq-controls','.rq-pad','.rq-guide','.rq-dialogue','.rq-start-hint'];
      const over=bars.filter(s=>[...document.querySelectorAll(s)].some(n=>{
        const b=rect(n);return seen(n)&&b.x<scene.right-.1&&b.right>scene.x+.1&&b.y<scene.bottom-.1&&b.bottom>scene.y+.1;
      }));
      const targets=[...document.querySelectorAll('.rq :is(button,input,select,a,summary)')].filter(seen);
      const tooSmall=targets.filter(n=>rect(n).width<43.99||rect(n).height<43.99)
        .map(n=>[n.getAttribute('aria-label')||n.textContent,rect(n).width,rect(n).height]);
      return {canvas:[scene.width,scene.height],overlap:over,small:tooSmall,targets:targets.length,
        overflow:document.documentElement.scrollWidth-innerWidth};
    }""")
    assert not data['overlap'] and not data['small'] and data['overflow'] <= 1, (label, data)
    assert min(data['canvas']) >= 180 and data['targets'] >= 6, (label, data)
    return dict(screen=label, **data)


def run(site, browser_path=None, receipts=None):
    from playwright.sync_api import sync_playwright
    mock_trace = runpy.run_path(str(Path(__file__).resolve().parents[2] / "web/_browser_fixture.py"))["mock_trace"]
    evidence = []
    if receipts:
        receipts.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietFiles, directory=site))
    base = f'http://127.0.0.1:{server.server_port}'
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with tempfile.TemporaryDirectory() as tmp, sync_playwright() as play:
            browser = play.chromium.launch(headless=True, executable_path=browser_path)
            for w, h in ((1440, 900), (390, 844)):
                touch = w < 500
                errors, blocked, states = [], [], []
                ctx = browser.new_context(viewport=dict(width=w, height=h), has_touch=touch,
                                          is_mobile=touch, reduced_motion='no-preference')
                # Measure the actual DOM transitions in the page, not the
                # host driver's arrival time after a slow first render.
                ctx.add_init_script('''
                    window.walkingTipTimes = {};
                    new MutationObserver(changes => {
                      for(const {target} of changes){
                        if(!target.matches('.rq-start-hint'))continue;
                        const times=window.walkingTipTimes;
                        if(!target.hidden&&times.start===undefined)times.start=performance.now();
                        if(target.hidden&&times.start!==undefined&&times.end===undefined)times.end=performance.now();
                      }
                    }).observe(document,{subtree:true,attributes:true,attributeFilter:['hidden']});
                ''')
                offline_url = None

                def local_only(route):
                    # A hosted page can send a sampled trace. The standalone
                    # download must never send one, even during a reload.
                    if not offline_url and mock_trace(route, site):
                        return
                    url = route.request.url
                    if (url == offline_url if offline_url else url.startswith(base+'/')):
                        route.continue_()
                    else:
                        blocked.append(url)
                        route.abort()

                ctx.route('**/*', local_only)
                page = ctx.new_page()
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('console', lambda m: errors.append(m.text) if m.type in ('warning', 'error') else None)
                def press(control):
                    if touch:
                        control.tap()
                    else:
                        control.click()
                def capture(label):
                    states.append(measure(page, label))
                    if receipts:
                        page.screenshot(path=str(receipts / f'{w}x{h}-{label}.png'))
                page.goto(base)
                page.locator('#enter-preview:enabled').wait_for()
                page.wait_for_timeout(5300)
                assert page.locator('.rq-start-hint').is_hidden()
                press(page.locator('#enter-preview'))
                hint = page.locator('.rq-start-hint')
                hint.wait_for()
                assert 'guardians' in hint.inner_text() and 'keepers' in hint.inner_text()
                capture('first-steps')
                dismiss = page.get_by_role('button', name='Dismiss first steps')
                if touch:
                    dismiss.tap()
                else:
                    dismiss.focus()
                    page.keyboard.press('Enter')
                assert hint.is_hidden() and page.locator('.rq-scene').evaluate('n=>n===document.activeElement')
                page.goto(base+'/?repo=pallets/click')
                page.locator('#play .rq-scene').wait_for()
                assert page.locator('#playing').inner_text().casefold() == 'click'
                page.wait_for_timeout(300)
                assert hint.is_hidden(), 'Dismissal must survive changing worlds and reloading.'
                capture('click-map')
                # The overview must work from keyboard even without pointing at a district pixel.
                overview = page.get_by_role('button', name='District map: choose a destination')
                if touch:
                    # The outside margin opens the accessible destination list.
                    overview.tap(position={'x': 2, 'y': 2})
                else:
                    overview.focus()
                    page.keyboard.press('Enter')
                first = page.locator('.rq-content button').first
                assert first.evaluate('n=>n===document.activeElement')
                press(first)
                press(page.get_by_role('button', name='Talk to keeper', exact=True))
                assert page.locator('.rq-dialogue').is_visible()
                assert page.locator('.rq-content h3').evaluate('n=>n===document.activeElement')
                capture('keeper')
                page.keyboard.press('Escape')
                assert page.locator('.rq-scene').evaluate('n=>n===document.activeElement')
                page.keyboard.press('/')
                assert page.get_by_role('searchbox').evaluate('n=>n===document.activeElement')
                capture('search')
                page.keyboard.press('Escape')
                press(page.get_by_role('button', name='Quests', exact=True))
                capture('quests')
                press(page.locator('.rq-quest').filter(has_text='Break the guardian'))
                press(page.get_by_role('button', name='Challenge the warden', exact=True))
                assert page.locator('[data-rq-action="boss-answer"]').count() == 4
                capture('guardian')
                page.keyboard.press('Escape')
                # Download exactly what the visitor receives, then disconnect the browser.
                with page.expect_download() as download:
                    press(page.locator('#download'))
                html = Path(tmp, f'click-{w}.html')
                download.value.save_as(html)
                offline_url = html.as_uri()
                ctx.set_offline(True)
                page.goto(offline_url)
                page.locator('.rq-scene').wait_for()
                assert page.evaluate('!!window.repoquestGame')
                hint.wait_for()
                hint.wait_for(state='hidden', timeout=10000)
                times = page.evaluate('window.walkingTipTimes')
                duration = round((times['end'] - times['start']) / 1000, 3)
                assert 4.8 <= duration <= 7, duration
                page.reload()
                page.locator('.rq-scene').wait_for()
                assert page.evaluate('!!window.repoquestGame')
                page.wait_for_timeout(300)
                assert hint.is_hidden(), 'A timed dismissal must survive reopening the offline file.'
                pos = lambda: page.evaluate('repoquestGame.getState().position')
                before = pos()
                if touch:
                    east = page.get_by_role('button', name='Walk east')
                    east.tap()
                else:
                    page.locator('.rq-scene').focus()
                    page.keyboard.down('ArrowRight')
                    page.wait_for_timeout(200)
                    page.keyboard.up('ArrowRight')
                assert pos()['x'] > before['x'], (before, pos())
                if touch:
                    # Hold the actual touch stick, not a keyboard-generated click.
                    stick = page.locator('.rq-stick')
                    stick.scroll_into_view_if_needed()
                    box = stick.bounding_box()
                    x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
                    finger = ctx.new_cdp_session(page)
                    before = pos()
                    finger.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
                    finger.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x+21, 'y': y}]})
                    page.wait_for_timeout(280)
                    finger.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
                    finger.detach()
                    assert pos()['x'] > before['x'], 'Touch stick did not move east.'
                    scene = page.locator('.rq-scene')
                    scene.scroll_into_view_if_needed()
                    box = scene.bounding_box()
                    walked = False
                    for fx, fy in ((.58,.55),(.60,.62),(.43,.65),(.5,.69)):
                        scene.tap(position={'x': box['width']*fx, 'y': box['height']*fy})
                        first_position = pos()
                        page.wait_for_timeout(180)
                        later = pos()
                        # Travel shortcuts are instantaneous. Movement after the
                        # tap ended proves a walk, not a lodge, portal or teleport.
                        if abs(first_position['x']-later['x'])+abs(first_position['y']-later['y']) > .3:
                            walked = True
                            break
                    assert walked, 'Ground taps did not start a walking path.'
                    # End any longer point-to-point route before counting still frames.
                    east.tap()
                page.emulate_media(reduced_motion='reduce')
                page.wait_for_timeout(300)
                scene = page.locator('.rq-scene')
                still = scene.evaluate('n=>n.toDataURL()')
                page.wait_for_timeout(700)
                assert scene.evaluate('n=>n.toDataURL()') == still
                capture('offline')
                if touch:
                    press(page.get_by_role('button', name='Quests', exact=True))
                    press(page.locator('.rq-quest').filter(has_text='Break the guardian'))
                    press(page.get_by_role('button', name='Challenge the warden', exact=True))
                    answer = page.locator('[data-rq-action="boss-answer"]').first
                    assert answer.evaluate('n=>n===document.activeElement && n.getBoundingClientRect().bottom<=innerHeight+1')
                    # A tap where a canonical postcard draws answer 1 must not
                    # secretly pick it on a portrait map.
                    point = scene.evaluate('''c=>{
                      const box=c.getBoundingClientRect();
                      return {x:(Math.floor((c.width-384)/2)+230)*box.width/c.width,
                              y:(Math.floor((c.height-216)/2)+105)*box.height/c.height};
                    }''')
                    attempts = page.evaluate('repoquestGame.getState().boss.attempts')
                    scene.tap(position=point)
                    assert page.evaluate('repoquestGame.getState().boss.attempts') == attempts
                    answer.tap()
                    assert page.evaluate('repoquestGame.getState().boss.attempts') == attempts + 1
                assert not errors and not blocked, (errors, blocked)
                evidence.append(dict(chromium=browser.version, viewport=[w,h], touch=touch,
                                     autoDismissSeconds=duration, errors=errors, blocked=blocked, states=states))
                ctx.close()
                print(f'{w}×{h}: staged preview → play, district, keeper, search, guardian, download; '
                      f'offline {duration}s hint, persistence, movement and reduced motion', flush=True)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    if receipts:
        (receipts / 'controls.json').write_text(json.dumps(evidence, indent=2), encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--browser')
    parser.add_argument('--receipts', type=Path)
    args = parser.parse_args()
    run(args.site.resolve(), args.browser, args.receipts)

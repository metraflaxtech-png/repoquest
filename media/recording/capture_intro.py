"""Record the real staged demo with pinned GitHub responses from a public checkout."""
import argparse
import hashlib
import json
import mimetypes
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import unquote, urlsplit


FPS = 10
SIZE = (768, 432)
VIEWPORT = {'width': 1280, 'height': 720}
# 8 seconds. These are held shots of actual user actions, not a speed claim.
PHASES = {'preview': 10, 'paste': 8, 'world': 6, 'walk': 10, 'keeper': 11, 'fight': 26, 'victory': 9}
PROMPTS = {
    'Which file does this one import on the map?': 'imports',
    'Which file imports this one on the map?': 'imported_by',
    'Which name is recorded as an export here?': 'export',
    'Which declaration is recorded in this file?': 'symbol',
    'What is its latest recorded commit subject?': 'subject',
    'How many TODO / FIXME markers were recorded?': 'todos',
    'What language does the atlas assign here?': 'language',
    'How many lines did the scan count?': 'lines',
}


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def answer_for(world, path, prompt, choices):
    """Independently solve the visible prompt using the pinned scan alone."""
    file = next(f for f in world['files'] if f['path'] == path)
    kind = PROMPTS.get(prompt)
    files = world['files']
    if kind in ('imports', 'imported_by'):
        true = set(file[kind]) - {path}
        universe = {f['path'] for f in files} - {path}
    elif kind == 'export':
        true = set(file.get('exports', []))
        universe = {v for f in files for v in f.get('exports', [])}
    elif kind == 'symbol':
        true = {s['name'] for s in file.get('symbols', [])}
        universe = {s['name'] for f in files for s in f.get('symbols', [])}
    elif kind == 'subject':
        subjects = (world.get('history') or {}).get('last_changed', [])
        true = {r['subject'] for r in subjects if r['path'] == path}
        universe = {r['subject'] for r in subjects}
    elif kind in ('todos', 'language', 'lines'):
        true = {str(file[kind])}
        universe = {str(f[kind]) for f in files}
    else: raise ValueError('unrecognized guardian prompt: ' + str(prompt))
    if not set(choices) <= universe:
        raise ValueError('guardian option is not a fact from this repository')
    correct = true.intersection(choices)
    if len(choices) != 4 or len(set(choices)) != 4 or len(correct) != 1:
        raise ValueError('expected four distinct choices and exactly one recorded answer')
    answer = correct.pop()
    if answer.casefold() in prompt.casefold():
        raise ValueError('guardian prompt gives away the answer')
    return kind, answer


def gallery_world(site):
    row = next(r for r in json.loads((site / 'gallery.json').read_text('utf-8')) if r['slug'] == 'click')
    raw = (site / 'worlds/click/index.html').read_bytes()
    marker = b'<script type="application/json" id="repoquest-data">'
    if raw.count(marker) != 1:
        raise ValueError('missing pinned Click world')
    payload = json.loads(raw.partition(marker)[2].partition(b'</script>')[0])
    world = payload['world']
    if (row['repo'] != 'pallets/click' or row['commit'] != world['repo']['commit'] or
            row['files'] != len(world['files']) or not world['files']):
        raise ValueError('Click gallery/payload mismatch')
    return row, world, digest(raw)


class PinnedClick:
    """Replay exact Git tree/blob facts from the registered public Click revision."""
    API = 'https://api.github.com/repos/pallets/click'
    RAW = 'https://raw.githubusercontent.com/pallets/click/'
    CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'range,accept',
            'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Expose-Headers': 'Content-Range'}

    def __init__(self, checkout, commit):
        self.checkout, self.commit = checkout.resolve(), commit
        self.tree = self.git('rev-parse', commit + '^{tree}').decode('ascii').strip()
        self.entries = self.list_tree(commit)
        self.files = {r['path']: r for r in self.entries if r['type'] == 'blob'}
        self.requests = []

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.checkout), *args])

    def list_tree(self, tree, recurse=True):
        flags = '-rlz' if recurse else '-lz'
        records = []
        for item in self.git('ls-tree', flags, '--full-tree', tree).split(b'\0'):
            if not item: continue
            info, raw_path = item.split(b'\t', 1)
            mode, kind, oid, size = info.decode('ascii').split()
            record = dict(path=raw_path.decode('utf-8'), mode=mode, type=kind, sha=oid)
            if kind == 'blob': record['size'] = int(size)
            records.append(record)
        return records

    def serve(self, route):
        url, method = route.request.url, route.request.method
        if not (url.startswith(self.API) or url.startswith(self.RAW)): return False
        if method == 'OPTIONS':
            route.fulfill(status=204, headers=self.CORS); return True
        if method != 'GET': return False
        body = None
        if url == self.API:
            body = {'name': 'click', 'full_name': 'pallets/click', 'private': False, 'default_branch': 'main',
                    'size': sum(r['size'] for r in self.files.values()) // 1024}
        elif url == self.API + '/commits?sha=main&per_page=1':
            body = [{'sha': self.commit, 'commit': {'tree': {'sha': self.tree}}}]
        elif url == self.API + '/git/trees/' + self.tree + '?recursive=1':
            body = {'sha': self.tree, 'truncated': False, 'tree': self.entries}
        if body is not None:
            self.requests.append(url)
            route.fulfill(json=body, headers=self.CORS); return True
        prefix = self.RAW + self.commit + '/'
        if url.startswith(prefix):
            path = unquote(url[len(prefix):])
            entry = self.files.get(path)
            if entry is None: return False
            blob = self.git('cat-file', 'blob', entry['sha'])
            if len(blob) != entry['size']: raise ValueError('local tree/blob size mismatch')
            status, headers = 200, dict(self.CORS)
            span = route.request.headers.get('range')
            if span:
                import re
                match = re.fullmatch(r'bytes=0-(\d+)', span)
                if not match: return False
                last = min(int(match.group(1)), len(blob)-1)
                headers['Content-Range'] = f'bytes 0-{last}/{len(blob)}'
                blob = blob[:last+1]; status = 206
            self.requests.append(url)
            route.fulfill(status=status, body=blob, headers=headers, content_type='application/octet-stream')
            return True
        return False


def capture(site, frames, click_checkout, browser_path=None):
    """Serve the staged site and exact local Git objects; never contact live GitHub."""
    from playwright.sync_api import sync_playwright
    from PIL import Image
    import base64
    import io

    site = site.resolve()
    row, _, world_hash = gallery_world(site)
    pinned = PinnedClick(click_checkout, row['commit'])
    base = 'https://repoquest.invalid/atlas/'
    events, unexpected, errors, seen = [], [], [], []
    n = 0
    with sync_playwright() as p:
        opts = {'headless': True}
        if browser_path: opts['executable_path'] = browser_path
        browser = p.chromium.launch(**opts)
        try:
            ctx = browser.new_context(viewport=VIEWPORT, device_scale_factor=1,
                                      service_workers='block', offline=True)
            def route(r):
                url = r.request.url
                if not url.startswith(base):
                    if pinned.serve(r): return
                    unexpected.append(url); r.abort('blockedbyclient'); return
                name = unquote(urlsplit(url).path)[len('/atlas/'):] or 'index.html'
                src = (site / name).resolve()
                if site not in src.parents or not src.is_file():
                    unexpected.append(url); r.abort('blockedbyclient'); return
                mime = 'text/javascript' if src.suffix in ('.js', '.mjs') else mimetypes.guess_type(src.name)[0] or 'application/octet-stream'
                r.fulfill(body=src.read_bytes(), content_type=mime)
            ctx.route('**/*', route)
            page = ctx.new_page()
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.goto(base)
            page.locator('.card').first.wait_for()
            def shot(count, canvas=None, clip=None):
                nonlocal n
                for _ in range(count):
                    if canvas is None:
                        raw = page.screenshot(animations='allow', clip=clip)
                        resample = Image.Resampling.LANCZOS
                    else:
                        # Read the real displayed framebuffer at 10 Hz instead
                        # of shrinking the whole browser into a thumbnail.
                        page.wait_for_timeout(1000 / FPS)
                        data = canvas.evaluate("c=>c.toDataURL('image/png')")
                        raw = base64.b64decode(data.split(',', 1)[1], validate=True)
                        resample = Image.Resampling.NEAREST
                    with Image.open(io.BytesIO(raw)) as frame:
                        if canvas is not None and frame.size != (384, 216):
                            raise ValueError('unexpected game framebuffer dimensions')
                        frame.convert('RGB').resize(SIZE, resample).save(frames / f'{n:05d}.png')
                    n += 1
            def phase(label, count, canvas=None, **facts):
                events.append(dict(phase=label, start=n, frames=count, **facts))
                shot(count, canvas)

            # Lead with the stage’s own featured map: one second of artwork
            # before the form, no title slide and no separate illustration.
            hero = page.locator('#preview-scene')
            hero.wait_for()
            page.wait_for_function("""() => {
                const canvas=document.querySelector('#preview-scene');
                // Read the displayed pixels on a separate surface: the
                // worker-backed preview owns a bitmaprenderer context.
                const sample=document.createElement('canvas');
                sample.width=canvas.width;sample.height=canvas.height;
                const ctx=sample.getContext('2d');
                ctx.drawImage(canvas,0,0);
                const pixels=ctx.getImageData(0,0,sample.width,sample.height).data;
                return new Set(new Uint32Array(pixels.buffer).filter((_, i) => i % 211 === 0)).size > 8;
            }""")
            featured = next(r for r in json.loads((site / 'gallery.json').read_text('utf-8')) if r['slug']=='repoquest')
            if page.locator('#preview-name').inner_text() != featured['title']:
                raise ValueError('the opening map does not match the featured repository')
            phase('preview', PHASES['preview'], hero, repo=featured['repo'], commit=featured['commit'])
            # The form itself is visible and uses the actual pasted repository.
            field = page.locator('#repository')
            field.evaluate("e=>e.scrollIntoView({block:'center'})")
            # Keep a real, legible slice of the preview and input row in
            # the form shot; screenshot cropping changes no UI or facts.
            form = page.locator('#scan-form').bounding_box()
            input_box = field.bounding_box()
            if form is None or input_box is None:
                raise ValueError('the real repository form is not visible')
            fw, fh = 960, 540
            clip = {'width': fw, 'height': fh,
                    'x': max(0, min(VIEWPORT['width']-fw, form['x']+form['width']/2-fw/2)),
                    'y': max(0, min(VIEWPORT['height']-fh, input_box['y']+input_box['height']+70-fh))}
            shot(2, clip=clip)
            field.fill(row['repo'])
            if field.input_value() != row['repo']:
                raise ValueError('paste was not reflected in the real form')
            events.append({'phase':'paste', 'start':n - 2, 'frames':PHASES['paste'], 'repo':row['repo']})
            shot(PHASES['paste'] - 2, clip=clip)
            page.locator('#launch').click()
            page.locator('#game .rq-scene').wait_for()
            if page.locator('#playing').inner_text().casefold() != row['title'].casefold():
                raise ValueError('paste did not open the intended Click world')
            # This is a real browser scan, replayed from pinned local Git
            # objects. Verify the actual export rather than assuming the local
            # CLI's gallery facts exactly equal a browser scan.
            # The pinned revision lives in the collapsed Scan details.
            readout = page.locator('#readout').text_content()
            if row['commit'][:8] not in readout or 'Prebuilt' in readout or not pinned.requests:
                raise ValueError('expected a scanned world at the pinned fixture revision')
            with page.expect_download() as pending:
                page.locator('#download').click()
            downloaded = pending.value
            exported = frames.parent / 'scanned.html'
            downloaded.save_as(exported)
            marker = b'<script type="application/json" id="repoquest-data">'
            scanned_raw = exported.read_bytes()
            if scanned_raw.count(marker) != 1: raise ValueError('malformed actual offline export')
            world = json.loads(scanned_raw.partition(marker)[2].partition(b'</script>')[0])['world']
            if world['repo']['commit'] != row['commit'] or not world['files']:
                raise ValueError('browser export is not the pinned scanned world')
            page.locator('#play').evaluate("e=>e.scrollIntoView({block:'start'})")
            phase('world', PHASES['world'], page.locator('#game .rq-scene'), commit=row['commit'], readout=readout)
            page.locator('#game .rq').evaluate("e=>e.scrollIntoView({block:'start'})")
            canvas = page.locator('#game .rq-scene')
            mini = page.locator('#game .rq-mini')
            canvas.focus()
            before = mini.evaluate('c=>c.toDataURL()')
            start = n
            page.keyboard.down('ArrowDown')
            try:
                page.wait_for_function("s=>document.querySelector('#game .rq-mini').toDataURL()!==s", arg=before, timeout=3000)
                shot(5, canvas)
            finally:
                page.keyboard.up('ArrowDown')
            after = mini.evaluate('c=>c.toDataURL()')
            if after == before: raise ValueError('player did not walk')
            events.append({'phase': 'walk', 'start': start, 'frames': PHASES['walk'], 'moved': True})
            shot(PHASES['walk'] - 5, canvas)
            page.keyboard.press('e')
            talk = page.get_by_role('button', name='Talk to keeper', exact=True)
            if not talk.is_visible():
                # Use the real quest route if movement left the entrance.
                page.get_by_role('button', name='Quests', exact=True).click()
                page.get_by_text('Meet the keeper', exact=True).click()
            talk.click()
            ledger = page.locator('#game .rq-keeper-ledger')
            ledger.wait_for()
            phase('keeper', PHASES['keeper'], dialogue=page.locator('#game .rq-dialogue').inner_text())
            page.get_by_role('button', name='Quests', exact=True).click()
            page.get_by_text('Break the guardian’s seal', exact=True).first.click()
            page.locator('#game .rq-content h3').wait_for()
            path = page.locator('#game .rq-content p.rq-copy').first.inner_text()
            if path not in {f['path'] for f in world['files']}:
                raise ValueError('guardian route does not name a mapped file')
            page.locator('#game [data-rq-action="boss-challenge"]').click()
            choices = page.locator('#game [data-rq-action="boss-answer"]')
            round_label = page.locator('#game .rq-content .rq-kicker').last.inner_text()
            if not round_label.startswith('RUNE 1 OF '):
                raise ValueError('expected the first guardian round')
            rounds = int(round_label.rsplit(' ', 1)[1])
            if not 1 <= rounds <= 3: raise ValueError('unexpected guardian round count')
            duration = PHASES['fight'] // rounds
            for i in range(1, rounds + 1):
                choices.first.wait_for()
                prompt = page.locator('#game .rq-content .rq-dialogue').inner_text()
                opts = choices.evaluate_all("b=>b.map(x=>x.getAttribute('data-rq-answer'))")
                kind, answer = answer_for(world, path, prompt, opts)
                if kind in seen: raise ValueError('same guardian question type repeated')
                seen.append(kind)
                phase('guardian-' + str(i), duration if i < rounds else PHASES['fight'] - duration * (rounds - 1),
                      canvas, path=path, prompt=prompt, choices=opts, verified_answer=answer)
                matched = [j for j, value in enumerate(opts) if value == answer]
                choices.nth(matched[0]).click()
            page.locator('#game [data-rq-action="boss-continue"]').wait_for()
            if not page.locator('#game .rq-content h3').inner_text().startswith('Victory'):
                raise ValueError('real guardian was not defeated')
            phase('victory', PHASES['victory'], canvas, heading=page.locator('#game .rq-content h3').inner_text(),
                  score=page.locator('#game .rq-score').inner_text())
            if unexpected or errors:
                raise ValueError('unexpected request or page error: ' + str((unexpected, errors))[:500])
            renderer = page.evaluate('navigator.userAgent')
        finally:
            browser.close()
    if n != sum(PHASES.values()): raise ValueError('incorrect intro frame count')
    return dict(schema_version=2, repo=row['repo'], commit=row['commit'], source_html_sha256=world_hash,
                renderer=renderer, viewport=VIEWPORT, size=SIZE, fps=FPS, frames=n, seconds=n/FPS, events=events,
                replay='offline GitHub responses derived from the pinned public Git tree', requests=len(pinned.requests),
                scanned_html_sha256=digest(scanned_raw), scanned_files=len(world['files']))


def record(site, target, click_checkout, browser_path=None):
    """Capture, decode every frame, and publish a bounded fresh output."""
    from PIL import Image
    if target.exists() or target.is_symlink(): raise ValueError('choose a new GIF output')
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg: raise ValueError('FFmpeg is required')
    with tempfile.TemporaryDirectory(prefix='rq-intro-') as tmp:
        folder = Path(tmp); frames = folder / 'frames'; frames.mkdir()
        receipt = capture(site, frames, click_checkout, browser_path)
        for colors in (256, 192, 128, 96, 64):
            out = folder / f'intro-{colors}.gif'
            subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
                            '-filter_complex_threads', '1', '-framerate', str(FPS), '-i', str(frames / '%05d.png'),
                            '-filter_complex', f'[0:v]split[a][b];[a]palettegen=max_colors={colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
                            '-an', '-loop', '0', '-threads', '2', str(out)], check=True)
            with Image.open(out) as clip:
                count, seconds, distinct = clip.n_frames, 0, set()
                if clip.size != SIZE or clip.info.get('loop') != 0: raise ValueError('invalid GIF shape/loop')
                for i in range(count):
                    clip.seek(i)
                    rgb = clip.convert('RGB'); rgb.load()
                    distinct.add(digest(rgb.tobytes())); seconds += clip.info.get('duration', 0) / 1000
            if 6 <= seconds <= 10 and abs(seconds - receipt['seconds']) < .04 and count >= 40 and len(distinct) >= 30 and out.stat().st_size < 2_000_000:
                with target.open('xb') as dest, out.open('rb') as source: shutil.copyfileobj(source, dest)
                receipt.update(decoded_frames=count, distinct=len(distinct), bytes=target.stat().st_size,
                               gif_sha256=digest(target.read_bytes()))
                return receipt
    raise ValueError('GIF did not pass duration, animation, or size limits')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--click-checkout', type=Path, required=True, help='local public Click clone containing the registered commit')
    parser.add_argument('--browser', help='installed Chromium executable')
    args = parser.parse_args()
    try:
        receipt = record(args.site, args.output, args.click_checkout, args.browser)
        print(json.dumps(receipt, indent=2))
    except (OSError, ValueError, KeyError, StopIteration, subprocess.SubprocessError) as exc:
        parser.exit(1, 'Intro capture: ' + str(exc) + '\n')


if __name__ == '__main__':
    main()

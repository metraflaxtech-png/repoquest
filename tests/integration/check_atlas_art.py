"""Frame the eight pinned galleries at four sizes and sample real Chromium rAF.

Run separately from the dependency-free unit suite, with Playwright installed:
python tests/integration/check_atlas_art.py OUTPUT_DIR [--chromium /path/to/chromium]
The source fixtures are not modified; the HTML, PNGs and receipts go to OUTPUT_DIR.
"""
import argparse
import json
import math
from pathlib import Path
import runpy
import statistics

ROOT = Path(__file__).resolve().parents[2]
SIZES = ((1440, 900), (1920, 1080), (2560, 1440), (390, 844))
MARK = '<script type="application/json" id="repoquest-data">'


def main():
    from playwright.sync_api import sync_playwright
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('output', type=Path)
    args.add_argument('--chromium')
    args.add_argument('--frames', type=int, default=60)
    opt = args.parse_args()
    if opt.frames < 2:
        args.error('--frames must be 2 or more')
    out = opt.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    build = runpy.run_path(str(ROOT / 'skills/repoquest/scripts/build.py'))
    worlds = {}
    for path in sorted((ROOT / 'web/worlds').glob('*/index.html')):
        data = json.loads(path.read_text().split(MARK)[1].split('</script>', 1)[0])
        page = out / 'worlds' / path.parent.name / 'index.html'
        page.parent.mkdir(parents=True, exist_ok=True)
        page.write_text(build['render'](data['world'], data['theme'], data['lore']))
        worlds[path.parent.name] = page
    assert len(worlds) == 8
    rows = []
    with sync_playwright() as play:
        browser = play.chromium.launch(executable_path=opt.chromium, headless=True)
        print('Chromium', browser.version, flush=True)
        page = browser.new_page(device_scale_factor=1)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        # Timestamp the game's own rAF callback (JS drawing + other frame work).
        # This is independent of display scheduling; it does not time GPU composition.
        page.add_init_script('''(() => {
          const raf=window.requestAnimationFrame.bind(window), costs=[];
          window.atlasFrameCosts=costs;
          window.requestAnimationFrame=fn=>raf(t=>{
            const start=performance.now();
            try{return fn(t);} finally{if(fn.name==="tick") costs.push(performance.now()-start);}
          });
        })();''')
        for slug, path in worlds.items():
            for w, h in SIZES:
                page.set_viewport_size(dict(width=w, height=h))
                page.goto(path.as_uri())
                page.wait_for_function('window.repoquestGame && document.querySelector(".rq-scene").clientHeight > 100')
                data = page.evaluate('''async frames => {
                  for(let i=0;i<12;i++)await new Promise(requestAnimationFrame);
                  window.atlasFrameCosts.length=0;
                  const ticks=[];
                  for(let i=0;i<=frames;i++)ticks.push(await new Promise(requestAnimationFrame));
                  const el=s=>document.querySelector(s), box=s=>el(s).getBoundingClientRect().toJSON(),
                    c=el(".rq-scene"), rect=c.getBoundingClientRect(), stage=box(".rq-stage"),
                    main=box(".rq-main"), panel=box(".rq-guide"), shell=box("#game>.rq");
                  return {visible:!document.hidden,stage,main,panel,shell,canvas:box(".rq-scene"), logical:[c.width,c.height],
                    viewport:[innerWidth,innerHeight], overflow:document.documentElement.scrollWidth-innerWidth,
                    costs:window.atlasFrameCosts.slice(), intervals:ticks.slice(1).map((t,i)=>t-ticks[i]), reduced:matchMedia("(prefers-reduced-motion: reduce)").matches};
                }''', opt.frames)
                assert data['visible'] and not data['reduced'], data
                stage, canvas = data['stage'], data['canvas']
                assert stage['height'] > 200 and data['overflow'] <= 1, data
                assert all(abs(stage[k] - canvas[k]) <= 2 for k in ('x', 'y', 'width', 'height')), data
                # Fit by revealing more terrain; never crop the old image or stretch its pixels.
                lx, ly = data['logical']
                assert abs(lx / ly - canvas['width'] / canvas['height']) < .015, data
                if w >= 761:
                    assert data['main']['height'] - stage['height'] < 140, data
                    assert abs(data['shell']['height'] - h) < 1, data
                else:
                    assert data['panel']['y'] >= stage['bottom'] - 1, data
                dt = data.pop('intervals')
                costs = data.pop('costs')
                assert len(costs) >= len(dt) - 1, 'No renderer samples; inspect the rAF callback'
                data['p95_callback_ms'] = round(sorted(costs)[math.ceil(.95 * len(costs)) - 1], 2)
                data['max_callback_ms'] = round(max(costs), 2)
                data.update(slug=slug, frames=len(dt), fps=round(1000 / statistics.mean(dt), 2),
                            median_ms=round(statistics.median(dt), 2),
                            p95_ms=round(sorted(dt)[math.ceil(.95 * len(dt)) - 1], 2))
                page.screenshot(path=str(out / f'{slug}-{w}x{h}.png'))
                rows.append(data)
                print(slug, f'{w}x{h}', data['logical'], data['fps'], 'fps', flush=True)
            (out / 'receipts.json').write_text(json.dumps(dict(chromium=browser.version, samples=rows, errors=errors), indent=2))
        browser.close()
    assert not errors, errors


if __name__ == '__main__':
    main()

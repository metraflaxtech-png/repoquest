"""Check genuine worker frames against the interactive renderer, and exercise fallback."""
import argparse
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from _browser_fixture import mock_trace


def verify(site, executable=None):
    from playwright.sync_api import expect, sync_playwright
    root, base = Path(site).resolve(), "https://repoquest.test/live/"
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=executable)
        try:
            for failure_mode in ('none', 'worker', 'context'):
                fallback = failure_mode != 'none'
                ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True,
                                          reduced_motion="reduce", service_workers="block")
                external, failures, workers = [], [], []

                def route(r):
                    if mock_trace(r, root):
                        return
                    url = r.request.url
                    f = (root / (unquote(urlsplit(url).path[len("/live/"):]) or "index.html")).resolve()
                    if not url.startswith(base) or root not in f.parents or not f.is_file():
                        external.append(url)
                        r.abort()
                    elif failure_mode == 'worker' and f.name == "preview-worker.mjs":
                        r.fulfill(body="throw Error('Fixture worker failed to start');", content_type="text/javascript")
                    else:
                        mime = "text/javascript" if f.suffix in (".mjs", ".js") else mimetypes.guess_type(f.name)[0]
                        r.fulfill(body=f.read_bytes(), content_type=mime or "application/octet-stream")

                ctx.route("**/*", route)
                page = ctx.new_page()
                page.on("pageerror", lambda error: failures.append(str(error)))
                page.on("worker", lambda w: workers.append(w.url))
                if failure_mode == 'context':
                    page.add_init_script("""(() => {
                      const OriginalWorker=window.Worker;window.previewWorkerStarts=0;
                      window.Worker=class extends OriginalWorker{constructor(...args){super(...args);window.previewWorkerStarts++;}};
                      const get=HTMLCanvasElement.prototype.getContext;
                      HTMLCanvasElement.prototype.getContext=function(type,...args){
                        if(type==='bitmaprenderer' && this.id==='preview-scene')throw Error('Fixture context failed');
                        return get.call(this,type,...args);
                      };
                    })()""")
                page.goto(base)
                enter = page.locator("#enter-preview")
                expect(enter).to_be_enabled()
                if failure_mode == 'context':
                    assert page.evaluate('window.previewWorkerStarts') == 1
                    assert not any('/preview-worker.mjs' in w.url for w in page.workers)
                else:
                    assert any("/preview-worker.mjs" in url for url in workers), workers
                assert page.locator("#game .rq").count() == 0
                assert page.evaluate("!!window.RepoQuest") is fallback
                cv = page.locator("#preview-scene")
                assert cv.evaluate("c=>{const copy=document.createElement('canvas');copy.width=c.width;copy.height=c.height;const ctx=copy.getContext('2d');ctx.drawImage(c,0,0);return ctx.getImageData(0,0,c.width,c.height).data.some(x=>x)}")
                initial = cv.evaluate("c=>c.toDataURL()")
                expect(page.locator("#preview-motion")).to_have_text("Resume preview")
                page.wait_for_timeout(240)
                assert cv.evaluate("c=>c.toDataURL()") == initial, "reduced motion must hold the real first frame"
                page.locator("#theme").select_option("night")
                page.wait_for_function("s=>document.querySelector('#preview-scene').toDataURL()!==s",arg=initial)
                night=cv.evaluate("c=>c.toDataURL()")
                page.wait_for_timeout(250)
                assert cv.evaluate("c=>c.toDataURL()") == night
                page.locator("#theme").select_option("overworld")
                page.wait_for_function("s=>document.querySelector('#preview-scene').toDataURL()===s",arg=initial)
                page.locator("#preview-motion").click()
                page.wait_for_function("s=>document.querySelector('#preview-scene').toDataURL()!==s", arg=initial)
                page.locator("#preview-motion").click()
                hold = cv.evaluate("c=>c.toDataURL()")
                page.wait_for_timeout(320)
                assert hold == cv.evaluate("c=>c.toDataURL()"), "a late bitmap repainted after pause"
                enter.click()
                expect(page.locator("#play .rq-scene")).to_be_focused()
                assert page.locator("#game .rq").count() == 1
                assert not any("preview-worker.mjs" in w.url for w in page.workers), "Play must terminate the postcard"
                if not fallback:
                    # Compare each scripted pose, not just two snapshots. This
                    # worker can only import the same immutable, local engine.
                    mismatches = page.evaluate("""async()=>{
                      const base=document.querySelector('script[type=module][src]').src;
                      const {world,theme,lore}=(await import(new URL('./runtime/hero.mjs',base))).default;
                      const worker=new Worker(new URL('./preview-worker.mjs',base),{type:'module'});
                      const root=document.createElement('div');
                      const game=window.RepoQuest.mount({world,theme,lore,root});
                      const canvas=document.createElement('canvas');canvas.width=384;canvas.height=216;
                      const c=canvas.getContext('2d',{willReadFrequently:true}), differences=[];let first=null;
                      try{
                        worker.postMessage({type:'init',world,theme});
                        for(const time of [0,0,3.75,5.75,8.5,11.25]){
                          const ready=new Promise((resolve,reject)=>{
                            worker.onmessage=({data})=>data.image?resolve(data.image):reject(Error('missing bitmap'));
                            worker.onerror=reject;
                          });
                          worker.postMessage({type:'frame',time,still:true,theme});
                          const image=await ready;c.drawImage(image,0,0);image.close();
                          const off=c.getImageData(0,0,384,216).data;
                          if(time===0){if(first&&first.some((value,i)=>value!==off[i]))
                            throw Error('An unchanged cached frame lost ambient actors');first=off;}
                          const src=game.seekTour(time);c.drawImage(src,0,0);
                          const live=c.getImageData(0,0,384,216).data;
                          let pixels=0;
                          for(let i=0;i<live.length;i+=4)if(live[i]!==off[i]||live[i+1]!==off[i+1]||live[i+2]!==off[i+2]||live[i+3]!==off[i+3])pixels++;
                          differences.push(pixels);
                        }
                      }finally{worker.terminate();game.destroy();}
                      return differences;
                    }""")
                    assert mismatches == [0] * 6, mismatches
                assert not external and not failures, (external, failures)
                ctx.close()
                print("390×844: " + ("real worker, six pixel-identical tour frames" if not fallback else "worker failure, real main-thread fallback") +
                      ", reduced motion, Pause, Play and no GitHub requests")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("--browser")
    args = parser.parse_args()
    verify(args.site, args.browser)

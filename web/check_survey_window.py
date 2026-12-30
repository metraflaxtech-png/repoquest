#!/usr/bin/env python3
"""Replay a recorded VS Code path projection with controlled delays in the actual UI.

This is offline interaction and transport coverage, not a live GitHub benchmark.
All public hosts are intercepted; the projection uses its own blob IDs.
"""
import argparse
import asyncio
import gzip
import hashlib
import json
import mimetypes
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit


def fixture():
    path = Path(__file__).resolve().parent.parent / "tests/fixtures/recorded-scans/vscode.spread.json.gz"
    data = json.loads(gzip.decompress(path.read_bytes()))
    blobs, rows = {}, []
    for name, _, size, lines in data["files"]:
        body = ("\n".join(lines) + ("\n" if lines else "")).encode()
        assert name.startswith("src/") and len(body) <= size
        body = body.ljust(size, b" ")
        blobs[name] = body
        sha = hashlib.sha1(b"blob " + str(size).encode() + b"\0" + body).hexdigest()
        rows.append(dict(path=name[4:], sha=sha, size=size, type="blob", mode="100644"))
    return data["commit"], rows, blobs


async def verify(site, executable, screenshots=None, timed=True, streamed=True):
    from playwright.async_api import Error, async_playwright, expect
    site = site.resolve()
    base, api = "https://atlas.test/", "https://api.github.com/repos/microsoft/vscode"
    commit, rows, blobs = fixture()
    root, src = "b" * 40, "c" * 40
    raw = "https://raw.githubusercontent.com/microsoft/vscode/" + commit + "/"
    # Network durations from the cold v1.3.2 trace. The delay is applied to
    # each complete metadata response, not used as evidence of real GitHub speed.
    metadata = {
        api: (3.108, dict(name="vscode", private=False, default_branch="main", size=300000)),
        api + "/commits?sha=main&per_page=1": (.842, [dict(sha=commit, commit=dict(tree=dict(sha=root)))]),
        api + "/git/trees/" + root: (.581, dict(sha=root, tree=[dict(path="src", sha=src, type="tree", mode="040000")])),
        api + "/git/trees/" + src + "?recursive=1": (3.679, dict(sha=src, tree=rows)),
    }
    streamed_url=api+"/git/trees/"+src+"?recursive=1"
    # Playwright route.fulfill() buffers its body. In the streaming replay
    # only, expose those exact fixture bytes to the real worker's fetch reader
    # in twelve chunks; no scanner/world code, URLs, paths or IDs are replaced.
    # The 1.461 s response-start and 3.679 s completion come from the same
    # v1.3.2 desktop trace. The chunk distribution itself is controlled.
    stream_fixture = """
    {
      const nativeFetch=self.fetch.bind(self);
      self.fetch=async (url,init)=>{
        const response=await nativeFetch(url,init);
        if(url!==STREAMED_URL)return response;
        const bytes=new Uint8Array(await response.arrayBuffer()), start=performance.now();
        let tick,stopped=false;
        const body=new ReadableStream({
          start(c){
            let i=0;
            function next(){
              if(stopped)return;
              const a=Math.floor(bytes.length*i/12);
              i++;c.enqueue(bytes.subarray(a,Math.floor(bytes.length*i/12)));
              if(i===12){c.close();return;}
              tick=setTimeout(next,Math.max(0,start+2218*i/11-performance.now()));
            }
            next();
          },
          cancel(){stopped=true;clearTimeout(tick);}
        });
        return new Response(body,{headers:response.headers,status:response.status});
      };
    }
    """.replace("STREAMED_URL",json.dumps(streamed_url)).encode()
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Range",
            "Access-Control-Expose-Headers": "Content-Range, Retry-After"}
    async with async_playwright() as pw:
        # Even connection hints cannot reach an outside origin in this test.
        browser = await pw.chromium.launch(executable_path=executable, args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            for width,height in [(1440,900),(390,844)]:
                for mode in ("ready","cancel","refused","mismatch"):
                    ctx = await browser.new_context(viewport={"width":width,"height":height}, reduced_motion="reduce",
                                                    has_touch=width==390, service_workers="block")
                    requests,raws,errors,held,events=[],[],[],[],[]
                    async def intercept(route):
                        url = route.request.url
                        if url.startswith(base):
                            source=(site / (unquote(urlsplit(url).path).lstrip("/") or "index.html")).resolve()
                            assert site in source.parents and source.is_file(), url
                            mime="text/javascript" if source.suffix in (".mjs",".js") else mimetypes.guess_type(source.name)[0]
                            body=source.read_bytes()
                            if timed and streamed and mode=="ready" and source.name=="scan-worker.mjs":
                                body+=stream_fixture
                            await route.fulfill(body=body,content_type=mime or "application/octet-stream")
                        elif route.request.method=="OPTIONS":
                            await route.fulfill(status=204,headers=cors)
                        elif url in metadata:
                            requests.append(url);events.append((url.split("/")[-1],"start",time.time()))
                            delay,payload=metadata[url]
                            if mode=="ready":
                                await asyncio.sleep((1.461 if streamed and url==streamed_url else delay) if timed else .01)
                            await route.fulfill(json=payload,headers=cors);events.append((url.split("/")[-1],"end",time.time()))
                        elif url.startswith(raw):
                            name=unquote(url[len(raw):]);body=blobs[name]
                            i=len(raws);raws.append(name)
                            if i%12==0:events.append((f"raw{i}","start",time.time()))
                            if (mode=="ready" and i in (1,4)) or (mode!="ready" and i>=12):
                                held.append(route)
                                return
                            if mode=="ready":
                                # Raw per-request times are controlled, not a
                                # recording of the CDN. Two never send bytes.
                                await asyncio.sleep(.08 + (i%6)*.015)
                            hdr=route.request.headers.get("range")
                            if hdr:
                                n=int(hdr.split("-")[1])+1
                                await route.fulfill(status=206,body=body[:n],headers={**cors,"Content-Range":f"bytes 0-{n-1}/{len(body)}"})
                            else:
                                await route.fulfill(body=body,headers=cors)
                        else:
                            errors.append(url)
                            await route.abort()
                    await ctx.route("**/*",intercept)
                    page=await ctx.new_page()
                    page.on("pageerror",lambda e: errors.append(str(e)))
                    if mode=="ready":
                        await page.goto(base)
                        await expect(page.locator("#play")).to_be_hidden()
                    else:
                        # A failed replacement must leave the previous playable
                        # world and its route/export untouched.
                        await page.goto(base+"?repo=pallets/click")
                        await expect(page.locator("#playing")).to_have_text("Click")
                    old_url=page.url
                    await page.evaluate("""() => {
                      const t=window.timings={}; const form=document.querySelector('#scan-form');
                      form.addEventListener('submit',()=>{t.start=performance.now();t.epoch=performance.timeOrigin+t.start},true);
                      new MutationObserver(()=>{
                        if(!t.start)return;
                        const painted=key=>{if(t[key+'Queued'])return;t[key+'Queued']=true;
                          requestAnimationFrame(()=>requestAnimationFrame(()=>{t[key]=performance.now()-t.start;}));};
                        if(document.querySelector('.survey-preview canvas'))painted('preview');
                        if(document.querySelector('#playing').textContent==='vscode' && !document.querySelector('#play').hidden &&
                           document.querySelector('#game canvas'))painted('ready');
                      }).observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
                    }""")
                    await page.locator("#repository").fill("microsoft/vscode")
                    await page.locator("#launch").click()
                    preview=page.locator(".survey-preview")
                    await expect(preview).to_be_visible(timeout=13000)
                    await expect(preview).to_contain_text("Survey preview")
                    await expect(preview).to_be_in_viewport(ratio=.25)
                    assert not await preview.locator("button,a").count()
                    assert page.url==old_url
                    assert await preview.locator("canvas").evaluate("c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v)")
                    if mode=="ready":
                        await expect(page.locator("#playing")).to_have_text("vscode",timeout=12000)
                        await expect(preview).to_have_count(0)
                        # Do not make the expensive offline export compete with
                        # the compositor before capturing the playable frame.
                        await page.wait_for_function("Number.isFinite(window.timings.ready)")
                        times=await page.evaluate("timings")
                        async with page.expect_download() as event:
                            await page.locator("#download").click()
                        download=await event.value
                        html=(await download.path()).read_text(encoding="utf-8")
                        world=json.loads(html.split('id="repoquest-data">',1)[1].split("</script>",1)[0])["world"]
                        n=len(world["files"]);links=sum(len(row["imports"]) for row in world["files"])
                        assert world["repo"]["commit"]==commit and 68<=n<=78 and links>=150,(n,links)
                        assert len(raws)==len(set(raws))<=80
                        assert 0<times["preview"]<times["ready"], times
                        print("Trace",[(name,kind,round(ts-times["epoch"]/1000,3)) for name,kind,ts in events], flush=True)
                        if timed and streamed:
                            src_end=next(ts for name,kind,ts in events if name.endswith("?recursive=1") and kind=="end")
                            raw0=next(ts for name,kind,ts in events if name=="raw0" and kind=="start")
                            assert raw0 < src_end+2.0, "No source read overlapped the body"
                        if timed:
                            assert times["ready"]<10000,times
                        if screenshots:
                            screenshots.mkdir(parents=True,exist_ok=True)
                            await page.screenshot(path=str(screenshots/f"survey-{width}.png"))
                        print(f'{width}x{height} recorded projection ({"cold" if timed else "quick"}), two stalled reads: first visible {times["preview"]:.0f} ms; playable {times["ready"]:.0f} ms; {n} files, {links} links, {len(raws)} attempts.')
                    else:
                        assert held and await page.locator("#playing").text_content()=="Click"
                        if mode=="cancel":
                            await page.locator("#cancel").click()
                            await expect(page.locator("#status")).to_have_text("Scan cancelled.")
                        elif mode=="refused":
                            await held[0].fulfill(status=429,headers={**cors,"Retry-After":"3"})
                            await expect(page.locator("#status")).to_contain_text("GitHub limited")
                        else:
                            await held[0].fulfill(body=b"mismatched source",headers=cors)
                            await expect(page.locator("#status")).to_contain_text("did not match")
                        await expect(preview).to_have_count(0)
                        assert page.url==old_url
                        await expect(page.locator("#playing")).to_have_text("Click")
                        await expect(page.locator("#download")).to_be_enabled()
                        print(f"{width}x{height} {mode}: preview removed; original game, route and export retained.")
                    assert len(requests)==len(set(requests))==4 and not errors,(requests,errors)
                    for route in held:
                        try:
                            await route.abort()
                        except Error:
                            pass  # The aborted scan or fulfilled refusal already closed it.
                    await ctx.unroute_all(behavior="wait")
                    await ctx.close()
        finally:
            await browser.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site",type=Path)
    parser.add_argument("--browser")
    parser.add_argument("--screenshots",type=Path)
    parser.add_argument("--quick",action="store_true",help="CI behavior check without cold timing delays or a wall-clock deadline")
    parser.add_argument("--buffered",action="store_true",help="Deliver the cold tree as one body rather than simulated streaming chunks")
    args=parser.parse_args()
    asyncio.run(verify(args.site,args.browser,args.screenshots,not args.quick,not args.buffered))

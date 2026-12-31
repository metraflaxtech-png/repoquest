"""Re-record real legend landmarks from pinned offline worlds, including Git history.

Requires Playwright/Chromium (or an existing Slicer Qt WebEngine) and Pillow. Use a clean, ordinary checkout of the documented historical revision
for the archive examples; no clone or network access is performed here.
"""
import argparse
import base64
import hashlib
import importlib.util
import io
import json
import runpy
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ARCHIVE_REPO = "metraflaxtech-png/branchweft"
ARCHIVE_SHA = "5edb88044d3747398f7d0c204b95eb13e55f07cc"
MARKER = '<script type="application/json" id="repoquest-data">'
PREF = {"region": ("branchweft", "src/branchweft/cli.py"),
        "file": ("branchweft", "src/branchweft/cli.py"),
        "import": ("pytest-xdist", "src/xdist/scheduler/__init__.py"),
        "boss": ("branchweft", "tests/test_cli.py"),
        "cycle": ("pytest-xdist", "src/xdist/dsession.py"),
        "todo": ("giget", "src/_utils.ts"),
        "grave": ("archive", ".github/workflows/publish.yml"),
        "statue": ("archive", "Sangram More")}
CSP = ("default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';"
       "img-src data:;connect-src 'none'")

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def read_world(path):
    raw = path.read_text(encoding="utf-8")
    if not raw.startswith("<!doctype html>\n<!-- repoquest:world:v1 -->") or raw.count(MARKER) != 1:
        raise ValueError("Expected a trusted single-file RepoQuest world")
    return json.loads(raw.partition(MARKER)[2].partition("</script>")[0])

def git(checkout, *args):
    return subprocess.check_output(["git","-C",str(checkout),*args],text=True,encoding="utf-8",timeout=30).strip()

def verify_builder(root):
    scripts=root/"skills/repoquest/scripts"
    spec=importlib.util.spec_from_file_location("rq_legend_builder",scripts/"build.py")
    builder=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(builder)
    return builder

def source_pin(root, worlds, arch):
    builder=verify_builder(root)
    pins={r["slug"]:r for r in json.loads((root/"examples/sources.json").read_text("utf-8"))}
    sources={}
    for slug in sorted({slug for slug,_ in PREF.values()}-{"archive"}):
        path=worlds/slug/"index.html"
        payload=read_world(path);pin=pins[slug]
        repo=payload["world"]["repo"]
        if repo["name"]!=pin["title"] or repo["commit"]!=pin["commit"] or payload["theme"]!=pin["theme"]:
            raise ValueError("World/source pin mismatch: "+slug)
        if builder.render(payload["world"],payload["theme"],payload.get("lore")).encode("utf-8")!=path.read_bytes():
            raise ValueError("World renderer does not match release candidate: "+slug)
        sources[slug]={"html":str(path),"repo":pin["repo"],"commit":pin["commit"],
                       "source_html_sha256":sha(path.read_bytes())}
    checkout=arch["checkout"]
    if git(checkout,"rev-parse","HEAD")!=ARCHIVE_SHA or git(checkout,"status","--porcelain","--untracked-files=all"):
        raise ValueError("Historical archive requires the exact clean Branchweft commit")
    if not (checkout/".git").is_dir() or (checkout/".git").is_symlink():
        raise ValueError("Use an ordinary clean history checkout, not a linked worktree")
    scripts=root/"skills/repoquest/scripts"
    raw=subprocess.check_output([sys.executable,"-I",str(scripts/"scan.py"),str(checkout),
                                 "--name","Branchweft"],timeout=60)
    world=json.loads(raw);hist=world.get("history") or {}
    if world["repo"]["commit"]!=ARCHIVE_SHA or not world["files"]:
        raise ValueError("Historical archive scan not verified")
    if not any(r["path"]==PREF["grave"][1] for r in hist.get("deleted",[])[:5]):
        raise ValueError("Expected actual deleted path absent from bounded history")
    if not any(r["name"]==PREF["statue"][1] for r in hist.get("contributors",[])[:5]):
        raise ValueError("Expected actual contributor absent from bounded history")
    path=arch["output"];path.write_text(builder.render(world,"overworld",None),encoding="utf-8")
    sources["archive"]={"html":str(path),"repo":ARCHIVE_REPO,"commit":ARCHIVE_SHA,
                        "source_html_sha256":sha(path.read_bytes())}
    return sources

# Geometry is obtained from an isolated copy of the *same* shipping engine.
# The live controller remains untouched: it is the only source of pixels.
PROBE = r"""
(kind, preferred) => {
  const game=repoquestGame, root=document.querySelector('.rq');
  const w=JSON.parse(document.getElementById('repoquest-data').textContent).world;
  const a=window.__rqLegendInternals.makeAtlas(w);
  window.__rqLegendInternals.tourChallenges(a,w);
  const assert=(v,m)=>{if(!v)throw Error(m)};
  const press=label=>{const b=Array.from(root.querySelectorAll('button')).find(b=>b.textContent===label);assert(b,'Control unavailable: '+label);b.click()};
  const camera=p=>({x:Math.round(a.width<384?(a.width-384)/2:Math.max(6,Math.min(p.x-192,a.width-384+8))),
                   y:Math.round(a.height<216?(a.height-216)/2:Math.max(-4,Math.min(p.y-216*.55,a.height-216+4)))});
  const crop=(centerX,centerY,w,h,ratio=16/9)=>{
    let width=Math.ceil(Math.max(w,h*ratio)/16)*16,height=width*9/16;
    if(width>384||height>216)throw Error('Legend crop larger than canvas');
    const x=Math.max(0,Math.min(384-width,Math.round(centerX-width/2)));
    const y=Math.max(0,Math.min(216-height,Math.round(centerY-height/2)));
    return [x,y,width,height];
  };
  const take=(region,subject,facts)=>{
    const raw=game.captureFrameAt(.35).toDataURL('image/png');
    return {subject,facts,crop:region,canvas:'game',raw,state:game.getState()};
  };
  let o=a.lookup.get(preferred);
  let validity;
  if(kind==='import')validity=o=>o.f.imports.length>0;
  if(kind==='cycle')validity=o=>a.cycles.has(o.f.path);
  if(kind==='todo')validity=o=>o.f.todos>0;
  if(kind==='boss')validity=o=>a.guardians.has(o);
  if(validity&&(!o||!validity(o)))o=a.objects.find(validity);
  if(kind==='boss'){
    // Some mapped landmarks cannot offer four real choices. Only record a
    // guardian whose challenge is actually available in the shipping game.
    const candidates=[...new Set([o,...a.guardians])].filter(Boolean);
    o=candidates.find(v=>game.fastTravel(v.f.path)&&root.querySelector('[data-rq-action="boss-challenge"]'));
  }
  if(kind==='grave'||kind==='statue'){
    assert(a.start,'Archive world has no entry');
    game.fastTravel(a.start.f.path);press('Visit archive garden →');press(preferred);
    const r=a.relics.find(r=>r.kind===kind&&(kind==='grave'?r.a.path:r.a.name)===preferred);
    assert(r,'Actual mapped archive record absent');
    let p=game.getState().position;assert(Math.abs(p.x-r.x)<.01&&Math.abs(p.y-r.y-4)<.01,'Archive control did not travel');
    // Step away through the real touch controls so the chosen relic is not
    // hidden behind the player sprite. Keep the landmark centred in frame.
    const go=root.querySelector('[aria-label="Walk '+(kind==='grave'?'east':'west')+'"]');
    assert(go,'Direction pad unavailable');
    for(let k=0;k<3;k++)go.click();
    p=game.getState().position;assert(Math.abs(p.x-r.x)>=20,'Player still obscures archive');
    const cam=camera(p);
    return take(crop(r.x-cam.x,r.y-cam.y-7,13,17),preferred,
      kind==='grave'?{commit_subject:r.a.subject||'(no subject recorded)'}:{recorded_commits:r.a.commits});
  }
  assert(o,'Expected real file landmark missing');
  assert(game.fastTravel(o.f.path),'File inaccessible');
  let p=game.getState().position,cam=camera(p);
  assert(game.getState().path===o.f.path&&Math.abs(p.x-o.x)<.01,'Travel receipt mismatch');
  const x=o.x-cam.x,y=o.y-cam.y;
  if(kind==='region'){
    const raw=game.exportCard().toDataURL('image/png');
    return {subject:o.f.path,facts:{districts:a.regions.length},crop:[645,318,256,144],canvas:'share card',raw,state:game.getState()};
  }
  if(kind==='file')return take(crop(x,y-o.wall/2-6,o.half*2+12,o.wall+24),o.f.path,{language:o.f.language,lines:o.f.lines});
  if(kind==='import'){
    const dest=o.f.imports.map(p=>a.lookup.get(p)).find(Boolean);
    assert(dest,'Recorded resolved edge missing');
    press('Read dependency ledger →');
    return take(crop(x,y+10,100,45),o.f.path,{target:dest.f.path,direction:'imports'});
  }
  if(kind==='boss'){
    const b=root.querySelector('[data-rq-action="boss-challenge"]');assert(b,'Guardian control missing');b.click();
    const state=game.getState();assert(state.boss.phase==='question'&&state.boss.path===o.f.path,'Encounter not real');
    const expected=window.__rqLegendInternals.guardian(o).name;
    assert(state.boss.kind===expected,'Encounter guardian differs from the mapped file role');
    return take(crop(75,91,108,76),o.f.path,{kind:state.boss.kind,phase:state.boss.phase,role:o.role});
  }
  if(kind==='cycle')return take(crop(x-o.half+1,y+4,12,17),o.f.path,{target:a.cycles.get(o.f.path)});
  if(kind==='todo')return take(crop(x+o.half-2,y+3,12,17),o.f.path,{markers:o.f.todos});
  throw Error('Unknown legend item');
}
"""

def native_capture(job):
    import time
    import slicer
    import qt
    import ctk
    slicer.app.settings().setValue("WebEngine/AllowPythonExecution",ctk.ctkMessageBox.RejectRole)
    widget=slicer.qSlicerWebWidget();widget.resize(960,640);widget.webView().resize(960,640)
    pending={}
    def receive(script,value):
        if script in pending:pending[script]=(True,value)
    widget.connect("evalResult(QString,QString)",receive)
    def evaluate(script):
        pending[script]=(False,None);widget.evalJS(script);end=time.monotonic()+20
        while not pending[script][0] and time.monotonic()<end:
            slicer.app.processEvents();time.sleep(.001)
        ok,res=pending.pop(script)
        if not ok:raise ValueError("Native page evaluation timed out")
        return str(res)
    root=Path(job["engine"]);engine=root.read_text("utf-8")
    marker="host.RepoQuest=Object.freeze(modules.game);"
    if engine.count(marker)!=1:raise ValueError("Unexpected runtime export; inspect current engine")
    geometry=engine.replace(marker,"window.__rqLegendInternals={makeAtlas:modules.layout.makeAtlas,guardian:modules.guardians.guardian,tourChallenges:modules.guardians.tourChallenges};")
    for name,(slug,path) in PREF.items():
        src=job["sources"][slug]
        source=Path(src["html"]);title="Legend "+name
        widget.setHtml("<html><title>"+title+"</title></html>")
        end=time.monotonic()+5
        while evaluate("document.title")!=title and time.monotonic()<end:time.sleep(.01)
        if evaluate("document.title")!=title:raise ValueError("Could not create a fresh native page")
        html=source.read_text("utf-8")
        restricted='<head><meta http-equiv="Content-Security-Policy" content="'+CSP+'"><script>window.__rqErrors=[];window.onerror=e=>__rqErrors.push(String(e));</script>'
        evaluate("document.open();document.write("+json.dumps(html.replace("<head>",restricted,1))+");document.close();'loaded'")
        if evaluate("typeof repoquestGame")!="object":raise ValueError("World did not mount")
        # Extra closure computes geometry only and does not replace the live game.
        evaluate(geometry+"; 'geometry loaded'")
        value=json.loads(evaluate("JSON.stringify(("+PROBE+")("+json.dumps(name)+","+json.dumps(path)+"))"))
        if evaluate("JSON.stringify(window.__rqErrors)")!="[]":raise ValueError("Native world emitted errors")
        data=base64.b64decode(value.pop("raw").partition(",")[2],validate=True)
        if data[:8]!=b"\x89PNG\r\n\x1a\n":raise ValueError("Canvas did not return PNG")
        (Path(job["temp"])/(name+".png")).write_bytes(data)
        (Path(job["temp"])/(name+".json")).write_text(json.dumps(value),encoding="utf-8")
        evaluate("repoquestGame.destroy(); 'closed'")
    return evaluate("navigator.userAgent")

def chromium_capture(job, executable):
    """Use the same geometry query, public controls and crop checks as Qt."""
    from playwright.sync_api import sync_playwright
    runtime=Path(job["engine"]).read_text("utf-8")
    marker="host.RepoQuest=Object.freeze(modules.game);"
    if runtime.count(marker)!=1:raise ValueError("Unknown runtime export")
    geometry=runtime.replace(marker,"window.__rqLegendInternals={makeAtlas:modules.layout.makeAtlas,guardian:modules.guardians.guardian,tourChallenges:modules.guardians.tourChallenges};")
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True,executable_path=executable)
        try:
            for name,(slug,subject) in PREF.items():
                html=Path(job['sources'][slug]['html']).read_bytes()
                ctx=browser.new_context(offline=True,service_workers='block',
                    viewport={'width':960,'height':640})
                try:
                    errors=[]
                    def route(req):
                        if req.request.url=='https://repoquest.invalid/world' and req.request.is_navigation_request():
                            req.fulfill(body=html,content_type='text/html; charset=utf-8',
                                        headers={'Content-Security-Policy': CSP})
                        else:req.abort('blockedbyclient')
                    ctx.route('**/*',route)
                    page=ctx.new_page()
                    page.on('pageerror',lambda err:errors.append(str(err)))
                    page.goto('https://repoquest.invalid/world',wait_until='load')
                    page.wait_for_function('()=>window.repoquestGame && typeof repoquestGame.captureFrameAt==="function"')
                    page.evaluate(geometry)
                    info=page.evaluate('([kind, subject])=>('+PROBE+')(kind,subject)',[name,subject])
                    data=base64.b64decode(info.pop('raw').partition(',')[2],validate=True)
                    if errors or data[:8]!=b'\x89PNG\r\n\x1a\n':raise ValueError('Legend capture failed: '+name)
                    dest=Path(job['temp']);(dest/(name+'.png')).write_bytes(data)
                    (dest/(name+'.json')).write_text(json.dumps(info),encoding='utf-8')
                finally:ctx.close()
            return browser.version
        finally:browser.close()

def run():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--checkout",type=Path,required=True,help="Exact release-candidate source tree")
    p.add_argument("--worlds",type=Path,required=True,help="Directory containing pinned final worlds")
    p.add_argument("--history-checkout",type=Path,required=True,help="Clean ordinary Branchweft at "+ARCHIVE_SHA)
    renderer=p.add_mutually_exclusive_group()
    renderer.add_argument("--slicer",help="Installed Slicer executable")
    renderer.add_argument("--browser",help="Installed Chromium executable (default: Playwright Chromium)")
    p.add_argument("--output",type=Path,required=True,help="New directory for eight crops and provenance")
    args=p.parse_args();root=args.checkout.resolve();out=args.output.resolve()
    if out.exists() or args.output.is_symlink():p.error("Choose a new output directory")
    exe=shutil.which(args.slicer) if args.slicer else None
    if args.slicer and not exe:p.error("Slicer executable not found")
    from PIL import Image
    out.parent.mkdir(parents=True,exist_ok=True)
    assemble=runpy.run_path(str(root/"skills/repoquest/scripts/build.py"))["runtime_source"]
    runtime=assemble().encode("utf-8");runtime_sha=sha(runtime)
    with tempfile.TemporaryDirectory(prefix="rq-legend-",dir=out.parent) as temp:
        work=Path(temp);archive=work/"archive.html";sources=source_pin(root,args.worlds.resolve(),{"checkout":args.history_checkout.resolve(),"output":archive})
        engine=work/"runtime.js";engine.write_bytes(runtime)
        job={"engine":str(engine),"sources":sources,"temp":str(work)}
        if not args.slicer:
            chromium_capture(job,args.browser)
        else:
            jobfile=work/"job.json";jobfile.write_text(json.dumps(job),encoding="utf-8")
            env={**os.environ,"REPOQUEST_LEGEND_JOB":str(jobfile),"HOME":temp,"USERPROFILE":temp,
                 "XDG_CONFIG_HOME":temp,"XDG_CACHE_HOME":temp,"XDG_DATA_HOME":temp,
                 "QT_QPA_PLATFORM":os.environ.get("QT_QPA_PLATFORM","offscreen"),
                 "QTWEBENGINE_CHROMIUM_FLAGS":"--disable-background-networking --disable-gpu --disable-component-update --disable-sync"}
            proc=subprocess.run([exe,"--no-main-window","--no-splash","--disable-modules","--disable-settings","--ignore-slicerrc",
                                 "--python-script",str(Path(__file__).resolve())],env=env,capture_output=True,text=True,errors="replace",timeout=120)
            resultfile=work/"result.json"
            result=json.loads(resultfile.read_text("utf-8")) if resultfile.exists() else {}
            if proc.returncode or not result.get("ok"):raise ValueError("Native capture failed: "+str(result.get("error") or proc.stderr[-500:]))
        stage=work/"legend";stage.mkdir();manifest={}
        for name,(slug,_) in PREF.items():
            src=sources[slug]
            if sha(Path(src["html"]).read_bytes())!=src["source_html_sha256"]:raise ValueError("World changed during recording")
            info=json.loads((work/(name+".json")).read_text("utf-8"));xywh=info["crop"];x,y,w,h=xywh
            png=(work/(name+".png")).read_bytes()
            with Image.open(io.BytesIO(png)) as image:
                if min(x,y)<0 or x+w>image.width or y+h>image.height:raise ValueError("Legend crop outside captured canvas")
                crop=image.crop((x,y,x+w,y+h)).convert("RGB").resize((128,72),Image.Resampling.NEAREST)
                if len(crop.getcolors(maxcolors=128*72))<3:raise ValueError("Empty or monochrome crop")
                dest=stage/(name+".png");crop.save(dest)
            manifest[name]={"repo":src["repo"],"commit":src["commit"],"subject":info["subject"],
                            "canvas":info["canvas"],"crop_xywh":xywh,"facts":info["facts"],
                            "source_html_sha256":src["source_html_sha256"],"runtime_sha256":runtime_sha,
                            "image_sha256":sha(dest.read_bytes())}
        (stage/"sources.json").write_text(json.dumps(manifest,ensure_ascii=True,indent=2)+"\n",encoding="utf-8")
        if sha(assemble().encode("utf-8"))!=runtime_sha:raise ValueError("Runtime changed during recording")
        stage.rename(out)
    print("Recorded all eight real legend crops:",out)

if __name__ in ("__main__","__console__"):
    job_path=os.environ.get("REPOQUEST_LEGEND_JOB")
    if job_path:
        path=Path(job_path);joined=path.with_name("result.json")
        try:report={"ok":True,"renderer":native_capture(json.loads(path.read_text("utf-8")))}
        except Exception as error:report={"ok":False,"error":str(error)}
        joined.write_text(json.dumps(report),encoding="utf-8")
        import slicer
        slicer.app.exit(0 if report["ok"] else 1)
    else:run()

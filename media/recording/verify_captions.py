"""Verify drawn tour text bounds at every frame time used by the release movie."""
import argparse
import json
from pathlib import Path
import sys


# Observe only actual drawing calls on the game canvas. This does not alter
# text, layout or state and is removed before each independent export.
CHECK_JS = """([fps, seconds, intro])=>{
  const g=window.repoquestGame, proto=CanvasRenderingContext2D.prototype;
  const original=proto.fillText, checks=[];
  function measure(c,text,x,y,maxWidth){
    const m=c.measureText(text),scale=maxWidth&&m.width>maxWidth?maxWidth/m.width:1;
    const b=[x-m.actualBoundingBoxLeft*scale,y-m.actualBoundingBoxAscent,
      x+m.actualBoundingBoxRight*scale,y+m.actualBoundingBoxDescent];
    const t=c.getTransform();
    if(!b.every(Number.isFinite)||t.a!==1||t.d!==1||t.b!==0||t.c!==0||t.e!==0||t.f!==0)
      throw Error('Unmeasurable caption transform: '+text);
    if(b[0]<8||b[1]<8||b[2]>c.canvas.width-8||b[3]>c.canvas.height-8)
      throw Error('Caption outside safe text area: '+text+' '+JSON.stringify(b));
    checks.push({text,b});
  }
  let mode='slate';
  proto.fillText=function(text,x,y,maxWidth){
    if((mode==='tour'&&['#eac182','#fff3dc'].includes(this.fillStyle)&&this.font.includes('monospace'))||
       (mode==='slate'&&this.canvas.width===960&&this.canvas.height===540))
      measure(this,String(text),x,y,maxWidth);
    return original.apply(this,arguments);
  };
  try{
    const count=(seconds-intro)*fps;
    let minMargin=Infinity, maxRows=0,lines=0;
    const audit=()=>{for(const {b} of checks){minMargin=Math.min(minMargin,b[0],b[1],
        scene.width-b[2],scene.height-b[3]);}};
    // Match export_media.render_frames exactly, including its repeated slate.
    let scene=g.exportCard();
    if(checks.length<2)throw Error('Missing measured slate captions');
    audit();const slateLines=checks.length;mode='tour';
    for(let i=0;i<count;i++){
      const time=12*i/count;g.seekTour(time);
      checks.length=0;scene=g.captureFrameAt(time);
      if(scene.width*9!==scene.height*16)throw Error("Unexpected tour export aspect");
      if(checks.length<2)throw Error('Missing measured tour captions at frame '+i);
      if(checks.some(c=>c.text.endsWith('…')))throw Error('Truncated tour caption at frame '+i);
      audit();maxRows=Math.max(maxRows,checks.length);lines+=checks.length;
    }
    return {tour_frames:count,slate_frames:intro*fps,slate_lines:slateLines,
      checked_caption_lines:lines,max_caption_rows:maxRows,min_safe_margin:Math.floor(minMargin*10)/10};
  } finally {proto.fillText=original;}
}"""


def verify(worlds, slugs, executable=None, fps=12, seconds=10, intro=1):
    from playwright.sync_api import sync_playwright
    scripts = Path(__file__).resolve().parents[2] / 'skills/repoquest/scripts'
    sys.path.insert(0, str(scripts))
    import export_media as media
    results = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=media.executable(pw, executable))
        try:
            for slug in slugs:
                html = (worlds / slug / 'index.html').read_bytes()
                ctx = browser.new_context(offline=True, service_workers='block', viewport={'width': 960, 'height': 640})
                def route(req):
                    if req.request.url == media.ORIGIN and req.request.is_navigation_request():
                        req.fulfill(body=html, content_type='text/html; charset=utf-8', headers={'Content-Security-Policy':media.CSP})
                    else: req.abort('blockedbyclient')
                ctx.route('**/*', route)
                page = ctx.new_page(); errors = []
                page.on('pageerror', lambda exc: errors.append(str(exc)))
                page.goto(media.ORIGIN, wait_until='load')
                page.wait_for_function('()=>window.repoquestGame && typeof repoquestGame.seekTour==="function"')
                results[slug] = page.evaluate(CHECK_JS, [fps, seconds, intro])
                if errors: raise ValueError(slug + ': ' + errors[0])
                ctx.close()
        finally: browser.close()
    return results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--worlds', type=Path, required=True)
    p.add_argument('--browser')
    p.add_argument('slugs', nargs='+')
    args = p.parse_args()
    print(json.dumps(verify(args.worlds, args.slugs, args.browser), indent=2))


if __name__ == '__main__':
    main()

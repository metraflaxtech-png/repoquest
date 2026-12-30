"""Check two real browser viewports using a preinstalled Chrome, no downloads.

Run: python3 tests/integration/chromium_probe.py
Use --emit PATH to write the same offline probe for manual/local browser runs.
"""
import argparse
import base64
import json
import os
from html.parser import HTMLParser
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[2]

# The inner document is the exact built HTML. Drive public controls; read the
# controller only for facts about resulting progress and the actual PNG export.
PROBE = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-src 'self' about:; connect-src 'none'">
<title>Offline play check</title><pre id="result">WAIT</pre><script>
(() => {
  const report = document.getElementById('result');
  const source = new TextDecoder().decode(Uint8Array.from(atob('@@SOURCE@@'), c=>c.charCodeAt(0)));
  function must(value,message){if(!value)throw new Error(message)}
  function run(width,height) {
    const frame=document.createElement('iframe');
    frame.style.border='0';frame.width=width;frame.height=height;
    document.body.appendChild(frame);
    const win=frame.contentWindow,doc=win.document;
    doc.open();doc.write(source);doc.close();
    const game=win.repoquestGame;
    must(game&&game.getState().guardiansTotal===1,'expected a real four-choice guardian');
    const root=doc.querySelector('.rq'),canvas=root.querySelector('.rq-scene');
    const pick=(label)=>Array.from(root.querySelectorAll('button')).find(b=>b.textContent.trim()===label);
    const press=(label)=>{const b=pick(label);must(b,'missing button '+label);b.click()};
    const key=(k)=>canvas.dispatchEvent(new win.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
    const files=JSON.parse(doc.getElementById('repoquest-data').textContent).world.files;
    const answer=files.find(f=>f.path==='main.py');
    canvas.focus();key('e');must(game.getState().path,'keyboard inspect');
    key('/');const box=root.querySelector('input[type="search"]');must(box,'keyboard search');
    box.value=answer.path;box.dispatchEvent(new win.Event('input',{bubbles:true}));press(answer.path);
    const before=game.getState().position;const pad=root.querySelector('[aria-label="Walk east"]');
    must(pad,'direction pad');pad.click();
    const after=game.getState().position;must(after.direction==='right'&&after.x!==before.x,'pad move');
    press('Talk to keeper');must(root.querySelector('.rq-dialogue'),'keeper dialogue');
    press('Back to file');press('Read dependency ledger →');press('Back to file');
    press('Challenge the warden');
    const shot=()=>game.captureFrameAt(.25).toDataURL('image/png');
    const preBoss=game.getState().xp,types=new Set(),count=game.getState().boss.totalRounds;
    must(count===3,'three distinct recorded challenges');
    const facts={symbol:answer.symbols.map(s=>s.name),export:answer.exports||[],lines:[String(answer.lines)],todos:[String(answer.todos)]};
    for(let i=1;i<=count;i++){
      const b=game.getState().boss;
      must(b.round===i&&b.answered===i-1&&game.getState().xp===preBoss,'ordered rounds');
      const buttons=[...root.querySelectorAll('[data-rq-action="boss-answer"]')];
      const correct=buttons.filter(btn=>facts[b.questionType]?.includes(btn.textContent));
      must(buttons.length===4&&correct.length===1&&buttons.includes(doc.activeElement),'four real choices with focus');
      must(!types.has(b.questionType)&&!root.querySelector('.rq-dialogue').textContent.toLowerCase().includes(correct[0].textContent.toLowerCase()),'answer is not disclosed');
      types.add(b.questionType);
      if(i===1){const question=shot();buttons.find(btn=>btn!==correct[0]).click();
        must(game.getState().boss.phase==='wrong'&&game.getState().xp===preBoss&&question!==shot(),'blocked attack');}
      press(correct[0].textContent);
    }
    const state=game.getState();
    must(state.boss.phase==='victory'&&state.boss.xpAwarded===25&&state.allSeals,'guardian victory');
    must(doc.activeElement.dataset.rqAction==='boss-continue','victory focus');
    must(state.keepersMet===1&&state.guardiansBeaten===1&&pick('Save victory card ↓'),'expedition summary');
    const card=game.exportCard();
    must(card.width>0 && card.height>0 && card.toDataURL('image/png').startsWith('data:image/png;base64,iVBOR'),'PNG card');
    must(win.innerWidth===width && doc.documentElement.scrollWidth<=width,'horizontal overflow');
    must(!win.performance.getEntriesByType('resource').some(r=>/^https?:/.test(r.name)),'external resource');
    game.destroy();
    try{for(const k of Object.keys(win.localStorage))if(k.startsWith('repoquest:journal:1:'))win.localStorage.removeItem(k);}catch(_){}
    frame.remove();
    return {width,height,quests:state.questsDone,xp:state.xp,png:[card.width,card.height]};
  }
  try {
    const sizes=[[1280,800],[390,844]], receipts=sizes.map(([w,h])=>run(w,h));
    report.textContent=JSON.stringify({ok:true,receipts});
  } catch(error){report.textContent=JSON.stringify({ok:false,reason:String(error)})}
})();
</script></html>"""


class Receipt(HTMLParser):
    def __init__(self):
        super().__init__()
        self.collect = False
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "pre" and dict(attrs).get("id") == "result":
            self.collect = True

    def handle_endtag(self, tag):
        if tag == "pre":
            self.collect = False

    def handle_data(self, data):
        if self.collect:
            self.parts.append(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", help="explicit Chrome or Chromium executable")
    parser.add_argument("--emit", type=Path, help="new offline HTML probe; do not launch Chrome")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        src = base / "Lantern"
        src.mkdir()
        for i, name in enumerate(("main", "flint", "wick", "tallow", "ember")):
            lines = (60, 36, 43, 48, 54)[i]
            todos = (20, 12, 14, 16, 18)[i]
            rows = [f"def {name}_light():", f"    return {i}"] + ["# TODO: adjust"] * todos
            rows.extend(["# steady flame"] * (lines - len(rows)))
            (src / (name + ".py")).write_text("\n".join(rows) + "\n", encoding="utf-8")
        world = base / "map.html"
        subprocess.run([sys.executable, str(ROOT / "cli/repoquest"), str(src), "--no-history",
                        "-o", str(world)], check=True, capture_output=True, timeout=60)
        probe = args.emit or base / "probe.html"
        with probe.open("x", encoding="utf-8") as out:
            out.write(PROBE.replace("@@SOURCE@@", base64.b64encode(world.read_bytes()).decode("ascii")))
        if args.emit:
            return
        installed = (args.browser or os.environ.get("CHROME_BIN") or shutil.which("google-chrome")
                     or shutil.which("chromium") or shutil.which("chromium-browser"))
        if not installed:
            raise SystemExit("No preinstalled Chrome/Chromium found; pass --browser PATH.")
        cp = subprocess.run([installed, "--headless", "--disable-gpu", "--disable-background-networking",
                             "--disable-component-update", "--disable-sync", "--disable-extensions",
                             "--no-first-run", "--host-resolver-rules=MAP * ~NOTFOUND",
                             "--user-data-dir=" + str(base / "profile"), "--dump-dom",
                             "--virtual-time-budget=3000", probe.as_uri()],
                            capture_output=True, text=True, timeout=60)
        if cp.returncode:
            raise SystemExit("Chrome did not run the offline probe: " + cp.stderr[-1500:])
        page = Receipt()
        page.feed(cp.stdout)
        try:
            receipt = json.loads("".join(page.parts))
        except ValueError:
            raise SystemExit("Chrome did not return an offline play receipt")
        if not receipt["ok"]:
            raise SystemExit("Offline play probe failed: " + receipt["reason"])
        print(json.dumps(receipt["receipts"]))


if __name__ == "__main__":
    main()

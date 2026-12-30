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
    must(game&&game.getState().quests===5,'expected five one-file quests');
    const root=doc.querySelector('.rq'),canvas=root.querySelector('.rq-scene');
    const pick=(label)=>Array.from(root.querySelectorAll('button')).find(b=>b.textContent.trim()===label);
    const press=(label)=>{const b=pick(label);must(b,'missing button '+label);b.click()};
    const key=(k)=>canvas.dispatchEvent(new win.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
    const answer=JSON.parse(doc.getElementById('repoquest-data').textContent).world.files[0];
    canvas.focus();key('e');must(game.getState().path===answer.path,'keyboard inspect');
    key('/');const box=root.querySelector('input[type="search"]');must(box,'keyboard search');
    box.value=answer.path;box.dispatchEvent(new win.Event('input',{bubbles:true}));press(answer.path);
    const before=game.getState().position;const pad=root.querySelector('[aria-label="Walk east"]');
    must(pad,'direction pad');pad.click();
    const after=game.getState().position;must(after.direction==='right'&&after.x!==before.x,'pad move');
    press('Talk to keeper');must(root.querySelector('.rq-dialogue'),'keeper dialogue');
    press('Back to file');press('Read dependency ledger →');press('Back to file');
    press('Challenge the warden');
    must(doc.activeElement.dataset.rqAction==='boss-input','one-file short-answer focus');
    const shot=()=>game.captureFrameAt(.25).toDataURL('image/png');
    const question=shot(),preBoss=game.getState().xp,types=new Set();
    const enter=value=>{const input=doc.activeElement;must(input.dataset.rqAction==='boss-input','short answer focused');
      input.value=value;input.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));};
    enter('not a rune');const missed=shot();
    must(game.getState().boss.phase==='wrong'&&game.getState().xp===preBoss&&question!==missed,'blocked attack');
    const answers={symbol:answer.symbols[0].name,export:(answer.exports||[])[0],folder:'.',todos:String(answer.todos)};
    for(let i=1;i<=3;i++){
      const b=game.getState().boss;
      must(b.round===i&&b.totalRounds===3&&b.answered===i-1&&game.getState().xp===preBoss,'ordered rounds');
      must(!types.has(b.questionType)&&typeof answers[b.questionType]==='string','different recorded facts');
      types.add(b.questionType);enter(answers[b.questionType]);
      if(i<3)must(game.getState().boss.phase==='hit'&&game.getState().xp===preBoss,'rune hit without early XP');
    }
    const state=game.getState();
    must(state.boss.phase==='victory'&&state.boss.xpAwarded===25&&shot()!==missed,'guardian victory');
    must(doc.activeElement.dataset.rqAction==='boss-continue','victory focus');
    must(state.completed&&state.questsDone===5&&state.xp===125,'quest completion');
    must(pick('Save completion card ↓'),'completion card button');
    const card=game.exportCard();
    must(card.width>0 && card.height>0 && card.toDataURL('image/png').startsWith('data:image/png;base64,iVBOR'),'PNG card');
    must(win.innerWidth===width && doc.documentElement.scrollWidth<=width,'horizontal overflow');
    must(!win.performance.getEntriesByType('resource').some(r=>/^https?:/.test(r.name)),'external resource');
    game.destroy();frame.remove();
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
        (src / "lantern.py").write_text("def light():\n    return 7\n", encoding="utf-8")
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

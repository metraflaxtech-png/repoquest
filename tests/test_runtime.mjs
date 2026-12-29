// Exercise the shipping runtime, without a browser download. The canvas sink
// fingerprints draw commands; it is not a substitute for visual browser QA.
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const code=readFileSync(new URL('../skills/repoquest/assets/runtime/engine.js',import.meta.url),'utf8');

function rig(files, options={}) {
  let frame, id=0;
  class Bus {
    events=new Map();
    addEventListener(k,f){const a=this.events.get(k)||[];a.push(f);this.events.set(k,a);}
    removeEventListener(k,f){this.events.set(k,(this.events.get(k)||[]).filter(x=>x!==f));}
    send(k,fields={}){for(const f of this.events.get(k)||[])f({key:'',target:this,preventDefault(){},...fields});}
  }
  class CanvasRecorder {
    trace=2166136261;id=0;
    add(...vs){for(const ch of vs.join('|'))this.trace=Math.imul(this.trace^ch.charCodeAt(0),16777619);}
    setTransform(){this.trace=2166136261;}
    fillRect(...v){this.add('rect',this.fillStyle,...v);}
    fillText(...v){this.add('text',this.fillStyle,this.font,...v);}
    measureText(t){return {width:String(t).length*5};}
    save(){} restore(){} translate(...v){this.add('at',...v);}
    beginPath(){} rect(){} clip(){} setLineDash(){} moveTo(...v){this.add(...v);}
    lineTo(...v){this.add(...v);} stroke(){} drawImage(c,...v){this.add(c.getContext('2d').trace,...v);}
  }
  class E extends Bus {
    kids=[];dataset={};attrs={};own='';constructor(tag){super();this.tagName=tag.toUpperCase();}
    get textContent(){return this.own+this.kids.map(k=>k.textContent).join('');}
    set textContent(t){this.own=String(t);this.kids=[];}
    get firstChild(){return this.kids[0];}
    append(...kids){for(const k of kids){this.kids.push(k);k.parent=this;}}
    removeChild(k){this.kids=this.kids.filter(x=>x!==k);}
    remove(){if(this.parent)this.parent.removeChild(this);}
    contains(k){return this===k||this.kids.some(x=>x.contains(k));}
    setAttribute(k,v){this.attrs[k]=String(v);}
    find(fn){if(fn(this))return this;for(const k of this.kids){const r=k.find(fn);if(r)return r;}}
    querySelector(tag){return this.find(e=>e.tagName===tag.toUpperCase());}
    getContext(){return this.ctx||(this.ctx=new CanvasRecorder());}
    focus(){} setPointerCapture(){}
  }
  const doc={createElement:k=>new E(k),body:new E('body'),getElementById:()=>root};
  const win=new Bus(), root=new E('main');doc.body.append(root);
  const context=createContext({document:doc,window:win,requestAnimationFrame:f=>(frame=f,++id),cancelAnimationFrame:()=>{frame=null;}});
  runInContext(code,context);
  const paths=files.map(f=>({language:'Python',lines:10,todos:0,imports:[],imported_by:[],symbols:[],...f}));
  const world={repo:{name:'Fixture atlas',scanned_files:paths.length,truncated:false},files:paths,regions:[],cycles:[],history:null,...options.world};
  const game=win.RepoQuest.mount({world,root,lore:options.lore||null});
  const button=s=>{const b=root.find(x=>x.tagName==='BUTTON'&&x.textContent===s);assert.ok(b,'button '+s);return b;};
  return {game,root,doc,win,button,click:s=>button(s).send('click',{detail:0}),step:t=>frame(t)};
}

test('all recorded quest facts and actions lead to completion, not just travelling',()=>{
  const {game,click,root}=rig([{path:'src/app.py',lines:9,todos:1,imports:['src/util.py'],imported_by:['src/util.py']},
    {path:'src/util.py',lines:33,imports:['src/app.py'],imported_by:['src/app.py']}],{world:{cycles:[['src/app.py','src/util.py']],
      history:{contributors:[{name:'River',commits:4}],deleted:[{path:'old.py',subject:'Remove old entry'}],changed:[]}}});
  assert.equal(game.getState().quests,8);
  game.fastTravel('src/app.py');click('Talk to keeper');click('Back to file');click('Read dependency ledger →');click('src/util.py');
  click('Challenge the stone warden');click('36 lines');assert.match(root.textContent,/Not this ledger/);click('33 lines');
  game.fastTravel('src/app.py');click('Open TODO chest');click('Back to file');click('Enter cycle portal →');
  assert.equal(game.getState().completed,true);assert.equal(game.getState().xp,200);assert.match(root.textContent,/Atlas completed/);
  game.fastTravel('src/app.py');click('Visit archive garden →');click('old.py');assert.match(root.textContent,/Remove old entry/);
});

test('walk with keyboard and touch; buildings stop the player; destroy detaches',()=>{
  const {game,win,doc,step,click,button,root}=rig([{path:'app.py'}]);
  game.fastTravel('app.py');let pos=game.getState().position;
  win.send('keydown',{key:'ArrowRight',target:doc.body});step(1000);step(1060);win.send('keyup',{key:'ArrowRight'});assert.ok(game.getState().position.x>pos.x);
  game.fastTravel('app.py');for(let k=0;k<6;k++)click('↑');let blocked=game.getState().position.y;click('↑');assert.equal(game.getState().position.y,blocked);
  const b=button('↓');b.send('pointerdown',{pointerId:1});step(1100);step(1170);b.send('pointerup');assert.ok(game.getState().position.y>blocked);
  game.destroy();assert.equal(root.kids.length,0);assert.equal(win.events.get('keydown').length,0);
});

test('actual tour frames repeat, concern distinct scenes, and preserve play state',()=>{
  const {game}=rig([{path:'src/main.ts'},{path:'src/parse.ts',lines:73}]);
  const before=game.getState().position;
  const signature=t=>game.seekTour(t).getContext('2d').trace;
  const first=signature(2.125);assert.notEqual(signature(6.25),first);assert.equal(signature(2.125),first);
  game.endTour();assert.deepEqual(game.getState().position,before);assert.equal(game.getState().xp,0);
  game.setTheme('night');assert.notEqual(signature(2.125),first);assert.equal(game.setTheme('__proto__'),false);
  const c=game.exportCard();assert.equal(c.width,960);assert.equal(c.height,540);
});

test('empty world and every path in a capped large world are handled as text',()=>{
  const empty=rig([]);assert.match(empty.root.textContent,/No mapped files/);assert.equal(empty.game.getState().quests,0);empty.game.destroy();
  const files=Array.from({length:1000},(_,i)=>({path:'area'+(i%6)+'/file'+i+'.py'}));files[999].path='__proto__/<b>name</b>.py';
  const {game,root,click}=rig(files);click('Search');const box=root.querySelector('input');box.value='<b>';box.send('input');click(files[999].path);
  assert.equal(game.getState().path,files[999].path);assert.equal(game.fastTravel('not-scanned'),false);assert.equal(root.find(e=>e.tagName==='B'),undefined);
});

test('search ranks exact paths first and all other matches are reachable',()=>{
  const files=Array.from({length:145},(_,i)=>({path:'prefix'+i+'/zz/main.py'}));
  files.push({path:'zz/Main.PY'},{path:'zz/main.py'});
  const {game,root,click}=rig(files);click('Search');
  const box=root.querySelector('input');box.value='zz/main.py';box.send('input');
  const hit=root.find(e=>e.className==='rq-hits');
  const page=()=>hit.kids.filter(e=>e.className==='rq-rowbtn').map(e=>e.textContent);
  assert.equal(page()[0],'zz/main.py');
  assert.equal(page()[1],'zz/Main.PY');
  const distinct=new Set(page());
  click('Next page');for(const p of page())distinct.add(p);
  click('Next page');for(const p of page())distinct.add(p);
  assert.equal(distinct.size,files.length);
  click('Previous page');click('Previous page');click('zz/main.py');
  assert.equal(game.getState().path,'zz/main.py');
});

test('non-empty and inspected field guides expose incomplete graph and scan warnings',()=>{
 const {root,game}=rig([{path:'src/a.py'}],{world:{
   repo:{name:'Partial atlas',scanned_files:1,total_files:171,truncated:true},history:null,
   warnings:['Dependency link limits omitted edges; cycles may be incomplete.','<b>warning</b>']
 }});
 function scope(){assert.match(root.textContent,/1 of 171 eligible files/);
   assert.match(root.textContent,/partial scan/i);assert.match(root.textContent,/cycles may be incomplete/);assert.match(root.textContent,/History not included/);
   assert.match(root.textContent,/<b>warning<\/b>/);assert.equal(root.find(e=>e.tagName==='B'),undefined);}
 scope();game.fastTravel('src/a.py');scope();
});

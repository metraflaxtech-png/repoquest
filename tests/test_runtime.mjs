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
    trace=2166136261;id=0;rects=[];
    add(...vs){for(const ch of vs.join('|'))this.trace=Math.imul(this.trace^ch.charCodeAt(0),16777619);}
    setTransform(){this.trace=2166136261;this.rects=[];}
    fillRect(...v){this.add('rect',this.fillStyle,...v);this.rects.push([this.fillStyle,...v]);}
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
  click('Challenge the warden');click('36 lines');assert.match(root.textContent,/Not this ledger/);click('33 lines');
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

// Read the actual facade and keeper draw sequences, not text labels or the
// background fingerprint. World positions come from the public travel state.
function visual(file,theme='overworld'){
  const {game}=rig([file]);game.setTheme(theme);game.fastTravel(file.path);
  const {position:{x,y:standingY}}=game.getState(),y=standingY-14;
  const half=Math.max(12,Math.min(20,12+Math.floor(Math.log2(1+file.lines)/2)));
  const rects=game.canvas.getContext('2d').rects;
  const door=rects.findIndex(([,rx,ry,w,h])=>rx===x-5&&ry===y&&w===11&&h===2);
  const start=rects.findIndex(([,rx,ry,w,h])=>rx===x-half-3&&ry===y+1&&w===half*2+8&&h===3);
  assert.ok(start>=0&&door>start,'drawn walkable facade '+file.path);
  const npcX=x+half+8,npcY=y+8;
  const npcStart=rects.findIndex(([color,rx,ry,w,h])=>color==='#535c4d'&&rx===npcX-7&&ry===npcY-1&&w===15&&h===3);
  assert.ok(npcStart>=0,'drawn keeper '+file.path);
  const keeper=[];
  for(const [color,rx,ry,w,h] of rects.slice(npcStart)){
    if(rx<npcX-12||rx+w>npcX+14||ry<npcY-24||ry+h>npcY+3)break;
    keeper.push([color,rx-npcX,ry-npcY,w,h]);
  }
  assert.ok(keeper.length>20);
  const facade=rects.slice(start,door+1).map(([color,rx,ry,w,h])=>[color,rx-x,ry-y,w,h]);
  game.destroy();
  return {facade,keeper};
}
test('architecture roles draw visibly different deterministic facades',()=>{
  const files=[
    {path:'src/app.py',language:'Python',lines:80},
    {path:'docs/guide.md',language:'Markdown',lines:80},
    {path:'build/config.yml',language:'YAML',lines:80},
    {path:'tests/test_api.py',language:'Python',lines:80},
    {path:'api/route.py',language:'Python',lines:80},
    {path:'legacy/feature.py',language:'Python',lines:80},
    {path:'src/parser.py',language:'Python',lines:650},
    {path:'src/util.py',language:'Python',lines:80}
  ];
  const geometry=new Set();
  for(const f of files){
    const a=visual(f),b=visual(f);
    // At least the shapes (not merely hue or filename) differ.
    geometry.add(JSON.stringify(a.facade.map(([, ...bounds])=>bounds)));
    assert.deepEqual(a,b);
  }
  assert.equal(geometry.size,files.length);
});
test('language palette and keeper costume independently vary and repeat',()=>{
  const languages=['Python','JavaScript','TypeScript','Go','Rust','Java','Ruby','PHP','C','C++','C#','Shell','Scala','Swift','Kotlin','Lua','Vue','Dart'];
  const facades=languages.map(language=>visual({path:'src/item',language,lines:96}).facade);
  assert.equal(new Set(facades.map(JSON.stringify)).size,languages.length);
  const costumes=Array.from({length:18},(_,i)=>({path:'lib/item'+i+'.py',language:'Python',lines:96})).map(f=>{
    const a=visual(f).keeper;assert.deepEqual(a,visual(f).keeper);return JSON.stringify(a);});
  assert.ok(new Set(costumes).size>=16);
  const file={path:'src/item.go',language:'Go',lines:96},day=visual(file),night=visual(file,'night');
  assert.notDeepEqual(day.facade,night.facade);
  assert.deepEqual(night,visual(file,'night'));
});

test('guardian offers exactly one recorded import and guards score, travel and stale controls',()=>{
  const files=[{path:'src/app.js',lines:73,imports:['src/real.js','src/also.js']},
    {path:'src/real.js'},{path:'src/also.js'},{path:'src/other.js'},{path:'<plot>/other.js'}];
  const {game,root,click,button,win,doc,step}=rig(files);
  const find=(action)=>root.find(x=>x.dataset.rqAction===action);
  game.fastTravel(files[0].path);find('boss-challenge').send('click');
  assert.match(root.textContent,/Which file does this one import on the map/);
  const choices=()=>find('boss-answer').parent.kids.filter(x=>x.dataset.rqAction==='boss-answer');
  let buttons=choices(),options=buttons.map(b=>b.dataset.rqAnswer);assert.equal(new Set(options).size,3);
  const correct=options.filter(x=>files[0].imports.includes(x));assert.equal(correct.length,1);
  const wrong=options.find(x=>!files[0].imports.includes(x));
  assert.ok(options.every(p=>p!==files[0].path&&files.some(f=>f.path===p)));
  const before=game.getState();assert.equal(before.boss.phase,'question');
  const frame=t=>game.captureFrameAt(t).getContext('2d').trace;
  const qFrame=frame(.3);assert.equal(qFrame,frame(.3));assert.notEqual(qFrame,frame(.8));
  win.send('keydown',{key:'ArrowRight',target:doc.body});step(1000);step(1080);click('↑');
  assert.deepEqual(game.getState().position,before.position);
  win.send('keydown',{key:String(options.indexOf(wrong)+1),target:doc.body});
  assert.equal(game.getState().boss.phase,'wrong');assert.equal(game.getState().xp,before.xp);
  const blocked=frame(.3);assert.notEqual(blocked,qFrame);
  const stale=button(correct[0]);click('Read file facts');stale.send('click');assert.equal(game.getState().boss,null);assert.equal(game.getState().xp,before.xp);
  find('boss-challenge').send('click');assert.deepEqual(choices().map(b=>b.dataset.rqAnswer),options);
  const finish=button(correct[0]);finish.send('click');const winState=game.getState();
  assert.equal(winState.boss.phase,'victory');assert.equal(winState.boss.xpAwarded,25);assert.equal(winState.xp,before.xp+25);
  finish.send('click');stale.send('click');assert.deepEqual(game.getState(),winState);
  const won=frame(.3);assert.notEqual(won,blocked);assert.equal(frame(.3),won);
  game.seekTour(10.5);game.endTour();assert.deepEqual(game.getState(),winState);
  game.fastTravel(files[0].path);find('boss-challenge').send('click');
  assert.equal(game.getState().boss.phase,'cleared');assert.equal(game.getState().boss.xpAwarded,0);
  assert.equal(find('boss-answer'),undefined);assert.equal(game.getState().xp,winState.xp);
  win.send('keydown',{key:'Escape',target:doc.body});assert.equal(game.getState().boss,null);
  game.destroy();
});

test('hub guardian asks about its actual inbound edge and does not invent bonus XP',()=>{
  const files=[{path:'app.py',lines:170,imports:['lib/hub.py']},{path:'lib/hub.py',imported_by:['app.py']},
    {path:'lib/one.py'},{path:'lib/two.py'}];
  const {game,root,click}=rig(files);game.fastTravel('lib/hub.py');const xp=game.getState().xp;
  click('Challenge the warden');assert.match(root.textContent,/Which file imports this one on the map/);
  assert.ok(root.find(x=>x.dataset.rqAnswer==='lib/one.py'));assert.ok(root.find(x=>x.dataset.rqAnswer==='lib/two.py'));
  click('app.py');assert.equal(game.getState().boss.phase,'victory');assert.equal(game.getState().xp,xp);
  assert.equal(game.getState().boss.xpAwarded,0);assert.doesNotMatch(root.querySelector('aside').textContent,/\+25 XP/);
});

test('big modules earn distinct optional seals without crowding every file',()=>{
  const files=[790,730,600,450,450,449,18].map((lines,i)=>({path:'part'+i+'.py',lines}));
  files.push({path:'hub.py',lines:15,imported_by:['part0.py']});
  const {game,root}=rig(files);
  function has(path){game.fastTravel(path);return !!root.find(b=>b.dataset.rqAction==='boss-challenge');}
  assert.deepEqual(files.map(f=>has(f.path)),[true,true,true,true,false,false,false,true]);
});

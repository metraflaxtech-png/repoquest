// Exercise the shipping runtime, without a browser download. The canvas sink
// fingerprints draw commands; it is not a substitute for visual browser QA.
import { runtimeSource as code } from './runtime-source.mjs';
import { habitat,provincePalette } from '../skills/repoquest/assets/runtime/styles.mjs';
import { pal } from '../skills/repoquest/assets/runtime/shared.mjs';
import { createContext, runInContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

function rig(files, options={}) {
  let frame, id=0;
  const colors=provincePalette(habitat(files.map(f=>({language:'Python',...f}))),pal('overworld'));
  class Bus {
    events=new Map();
    addEventListener(k,f){const a=this.events.get(k)||[];a.push(f);this.events.set(k,a);}
    removeEventListener(k,f){this.events.set(k,(this.events.get(k)||[]).filter(x=>x!==f));}
    send(k,fields={}){for(const f of this.events.get(k)||[])f({key:'',target:this,preventDefault(){},...fields});}
  }
  class CanvasRecorder {
    trace=2166136261;id=0;rects=[];
    add(...vs){for(const ch of vs.join('|'))this.trace=Math.imul(this.trace^ch.charCodeAt(0),16777619);}
    setTransform(){this.trace=2166136261;this.rects=[];this.labels=[];this.ox=0;this.oy=0;
      if(options.mapProbe){this.stack=[];this.trails=[];this.pixels=new Uint8Array(384*216);}}
    fillRect(...v){this.add('rect',this.fillStyle,...v);this.rects.push([this.fillStyle,...v]);
      if(!this.pixels)return;
      const [x,y,w,h]=v,l=Math.max(0,x+this.ox),r=Math.min(384,x+this.ox+w);
      if(l<r)for(let row=Math.max(0,y+this.oy);row<Math.min(216,y+this.oy+h);row++)
        this.pixels.fill(this.fillStyle===colors.sea?1:0,row*384+l,row*384+r);}
    fillText(...v){if(this.labels)this.labels.push([...v,this.globalAlpha]);this.add('text',this.fillStyle,this.font,...v);}
    measureText(t){return {width:String(t).length*5};}
    save(){if(this.stack)this.stack.push([this.ox,this.oy]);}
    restore(){if(this.stack)[this.ox,this.oy]=this.stack.pop();}
    translate(...v){this.add('at',...v);if(this.stack){this.ox+=v[0];this.oy+=v[1];}}
    beginPath(){if(this.trails)this.trail=[];} rect(){} clip(){} setLineDash(){} moveTo(...v){this.add(...v);if(this.trail)this.trail.push(v);}
    lineTo(...v){this.add(...v);if(this.trail)this.trail.push(v);} stroke(){if(this.trail?.length>1)this.trails.push(this.trail);} drawImage(c,...v){this.add(c.getContext('2d').trace,...v);}
  }
  class E extends Bus {
    kids=[];dataset={};attrs={};style={};own='';constructor(tag){super();this.tagName=tag.toUpperCase();}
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
    focus(){doc.activeElement=this;} setPointerCapture(){}
  }
  const doc={createElement:k=>new E(k),body:new E('body'),getElementById:()=>root};
  const win=new Bus(), root=new E('main');doc.body.append(root);
  if(options.store)win.localStorage=options.store;
  if(options.still)win.matchMedia=()=>({matches:true});
  const context=createContext({document:doc,window:win,requestAnimationFrame:f=>(frame=f,++id),cancelAnimationFrame:()=>{frame=null;}});
  runInContext(code,context);
  const paths=files.map(f=>({language:'Python',lines:10,todos:0,imports:[],imported_by:[],symbols:[],...f}));
  const world={repo:{name:'Fixture atlas',scanned_files:paths.length,truncated:false},files:paths,regions:[],cycles:[],history:null,...options.world};
  const game=win.RepoQuest.mount({world,root,lore:options.lore||null,scanNotesInHeader:options.scanNotesInHeader,deferInitialPaint:options.deferInitialPaint});
  const button=s=>{const b=root.find(x=>x.tagName==='BUTTON'&&x.textContent===s);assert.ok(b,'button '+s);return b;};
  return {game,root,doc,win,button,click:s=>button(s).send('click',{detail:0}),step:t=>frame(t)};
}

// The test driver derives valid answers from the scanned fixture, never a runtime key.
function answerRound(r,file,history={}) {
  const b=r.game.getState().boss;
  const valid={imports:file.imports,imported_by:file.imported_by,export:file.exports,symbol:file.symbols?.map(x=>x.name),
    subject:history.last_changed?.filter(x=>x.path===file.path).map(x=>x.subject),
    todos:[String(file.todos??0)],lines:[String(file.lines??10)]}[b.questionType];
  assert.ok(valid?.length,'recorded answers for '+b.questionType);
  const options=r.root.find(x=>x.dataset.rqAction==='boss-answer');
  assert.ok(options,'a guardian always offers real choices');
  const btns=options.parent.kids.filter(x=>x.dataset.rqAction==='boss-answer');
  assert.equal(btns.length,4);assert.equal(btns.filter(x=>valid.includes(x.dataset.rqAnswer)).length,1);
  btns.find(x=>valid.includes(x.dataset.rqAnswer)).send('click');
}

test('all recorded quest facts and actions lead to completion, not just travelling',()=>{
  const r=rig([{path:'src/app.py',lines:9,todos:1,imports:['src/util.py'],imported_by:['src/util.py']},
    {path:'src/util.py',lines:33,imports:['src/app.py'],imported_by:['src/app.py']},
    {path:'src/a.py',lines:24},{path:'src/b.py',lines:26},{path:'src/c.py',lines:28}],{world:{cycles:[['src/app.py','src/util.py']],
      history:{contributors:[{name:'River',commits:4}],deleted:[{path:'old.py',subject:'Remove old entry'}],changed:[]}}});
  const {game,click,root}=r;assert.equal(game.getState().quests,8);
  game.fastTravel('src/app.py');click('Talk to keeper');click('Back to file');click('Read dependency ledger →');click('src/util.py');
  click('Challenge the warden');
  for(let i=0;i<3;i++)answerRound(r,{path:'src/util.py',lines:33,imports:['src/app.py'],imported_by:['src/app.py']});
  game.fastTravel('src/a.py');game.fastTravel('src/app.py');click('Open TODO chest');click('Back to file');click('Enter cycle portal →');
  assert.equal(game.getState().completed,true);assert.equal(game.getState().xp,200);assert.match(root.textContent,/Atlas completed/);
  game.fastTravel('src/app.py');click('Visit archive garden →');click('old.py');assert.match(root.textContent,/Remove old entry/);
});

test('idle animation does not repaint an unchanged minimap, but movement and theme do',()=>{
  const r=rig([{path:'src/main.py'},{path:'docs/guide.md'}]);
  const chart=r.root.find(e=>e.className==='rq-mini');assert.ok(chart);
  const ctx=chart.getContext('2d'),initial=ctx.rects.length;
  r.step(1000);r.step(1017);r.step(1034);assert.equal(ctx.rects.length,initial);
  r.game.fastTravel('docs/guide.md');const travelled=ctx.rects.length;assert.ok(travelled>initial);
  r.game.setTheme('night');assert.ok(ctx.rects.length>travelled);
});

test('walk with keyboard and touch; buildings stop the player; destroy detaches',()=>{
  const {game,win,doc,step,click,button,root}=rig([{path:'app.py'}]);
  game.fastTravel('app.py');let pos=game.getState().position;
  win.send('keydown',{key:'ArrowRight',target:doc.body});step(1000);step(1060);win.send('keyup',{key:'ArrowRight'});assert.ok(game.getState().position.x>pos.x);
  game.fastTravel('app.py');for(let k=0;k<6;k++)click('↑');let blocked=game.getState().position.y;click('↑');assert.equal(game.getState().position.y,blocked);
  const b=button('↓');b.send('pointerdown',{pointerId:1});step(1100);step(1170);b.send('pointerup');assert.ok(game.getState().position.y>blocked);
  game.destroy();assert.equal(root.kids.length,0);assert.equal(win.events.get('keydown').length,0);
});

test('first steps use five seconds of visible play, not the homepage tour, and stay dismissed',()=>{
  const data=new Map(),store={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  const r=rig([{path:'main.py'}],{store}), hint=r.root.find(e=>e.className==='rq-start-hint');
  assert.equal(hint.hidden,true);
  r.game.seekTour(2);r.step(1);r.step(6001);assert.equal(hint.hidden,true);
  r.game.endTour();r.step(6010);assert.equal(hint.hidden,false);
  assert.match(hint.textContent,/arrow keys or tap.*keepers.*guardians/);
  r.doc.hidden=true;r.step(7010);r.doc.hidden=false;r.step(30000);
  r.step(34999);assert.equal(hint.hidden,false);
  r.step(35000);assert.equal(hint.hidden,true);
  const other=rig([{path:'elsewhere.py'}],{store});other.step(10);
  assert.equal(other.root.find(e=>e.className==='rq-start-hint').hidden,true);
});

test('first steps pause at keyboard focus and explicit dismissal restores the map with storage denied',()=>{
  const denied={getItem(){throw Error('private');},setItem(){throw Error('private');}};
  const r=rig([{path:'app.py'}],{store:denied}),hint=r.root.find(e=>e.className==='rq-start-hint');
  r.step(0);r.button('Got it').focus();r.step(6000);assert.equal(hint.hidden,false);
  r.click('Got it');assert.equal(hint.hidden,true);assert.equal(r.doc.activeElement,r.game.canvas);
  r.game.destroy();
  const next=r.win.RepoQuest.mount({world:{repo:{name:'other'},files:[{path:'other.py'}]},root:r.root});
  r.step(6100);assert.equal(r.root.find(e=>e.className==='rq-start-hint').hidden,true);
  next.destroy();
});

test('a homepage tour can paint the first frame once without changing normal mounts',()=>{
  const r=rig([{path:'main.js'}],{deferInitialPaint:true});
  assert.equal(r.game.canvas.getContext('2d').rects.length,0);
  r.game.seekTour(0);assert.ok(r.game.canvas.getContext('2d').rects.length>0);
  const ordinary=rig([{path:'main.js'}]);assert.ok(ordinary.game.canvas.getContext('2d').rects.length>0);
  const still=rig([{path:'main.js'}],{deferInitialPaint:true,still:true});
  assert.equal(still.game.canvas.getContext('2d').rects.length,0);still.step(0);
  assert.ok(still.game.canvas.getContext('2d').rects.length>0);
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

test('hosted scan notes have one owner; standalone reports retain the notice',()=>{
  const world={repo:{name:'Fixture',scanned_files:1,total_files:37,truncated:true},
    warnings:['Scan limits omitted eligible files.','Dependency link limits omitted edges; cycles may be incomplete.']};
  const hosted=rig([{path:'app.py'}],{world,scanNotesInHeader:true});
  hosted.game.fastTravel('app.py');
  assert.doesNotMatch(hosted.root.textContent,/partial scan|History not included|omitted edges/);
  const offline=rig([{path:'app.py'}],{world});
  assert.equal((offline.root.textContent.match(/partial scan/ig)||[]).length,1);
  assert.match(offline.root.textContent,/History not included/);
  assert.match(offline.root.textContent,/omitted edges/);
});

test('a nearby keeper gets one offset caption instead of two roof labels',()=>{
  const path='lodge.py', {game,click}=rig([{path,symbols:[{kind:'function',name:'greet'}]}],{world:{repo:{name:'Map 23'}}});
  game.fastTravel(path);
  const {x,y}=game.getState().position;
  function captions(){return game.captureFrameAt(0).getContext('2d').labels.filter(([s])=>s===path||s==='greet');}
  const labels=captions();
  assert.equal(labels.length,1);
  assert.ok(labels[0][2]>y||Math.abs(labels[0][1]-x)>25,'caption clears the front and the roof');
  click('Talk to keeper');
  assert.deepEqual(captions().map(v=>v[0]),['greet']);
  click('↓');
  const farther=captions();
  assert.equal(farther.length,1);
  assert.ok(farther[0][3]>0&&farther[0][3]<labels[0][3],'opacity decreases with distance');
  click('↓');click('↓');
  assert.equal(captions().length,0,'open dialogue cannot pin a distant keeper label');
});

// Read the actual facade and keeper draw sequences, not text labels or the
// background fingerprint. World positions come from the public travel state.
function visual(file,theme='overworld',at=0,still=false){
  const {game}=rig([file],{still});game.setTheme(theme);game.fastTravel(file.path);
  const {position:{x,y:standingY}}=game.getState(),y=standingY-14;
  const rects=game.captureFrameAt(at).getContext('2d').rects;
  const door=rects.findIndex(([,rx,ry,w,h])=>rx===x-5&&ry===y&&w===11&&h===2);
  const start=rects.findIndex(([,rx,ry,w,h])=>ry===y+1&&h===3&&w>=28&&w<=54&&rx*2+w===x*2+2);
  assert.ok(start>=0&&door>start,'drawn walkable facade '+file.path);
  const npcX=x+(rects[start][3]-8)/2+8,npcY=y+8;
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

test('arrival and the tour pick a real source lodge before a docs or examples entry',()=>{
  const files=[{path:'docs/app.py',imports:['lib/help.py']},{path:'examples/cli.py',imports:['src/pkg/core.py']},
    {path:'lib/help.py'},{path:'src/pkg/__init__.py',imports:['src/pkg/core.py']},{path:'src/pkg/core.py'}];
  const {game}=rig(files);
  const start=game.getState().position;
  game.fastTravel('src/pkg/__init__.py');
  const entry=game.getState().position;
  assert.equal(start.x,entry.x);assert.equal(start.y-2,entry.y);
  game.destroy();
});

test('one district has offset plots and different footprints even at identical file sizes',()=>{
  const files=Array.from({length:36},(_,i)=>({path:'src/lib'+i+'.py',language:'Python',lines:90}));
  const {game}=rig(files);
  const xs=new Set(),ys=new Set(),widths=new Set();
  for(const f of files){
    game.fastTravel(f.path);const {position:{x,y}}=game.getState();xs.add(x);ys.add(y);
    const foot=game.canvas.getContext('2d').rects.find(([,rx,ry,w,h])=>ry===y-13&&h===3&&w>=28&&w<=54&&rx*2+w===x*2+2);
    assert.ok(foot,'foundation is aligned with passable door');widths.add(foot[3]);
  }
  assert.ok(xs.size>=15,'plots should not line up in the same columns');
  assert.ok(ys.size>=16,'plots should not line up in the same rows');
  assert.ok(widths.size>=4,'file hash must vary the footprint');
  game.destroy();
});

test('keeper gestures change their geometry, not just their palette, unless motion is reduced',()=>{
  const asShape=keeper=>JSON.stringify(keeper.map(([, ...bounds])=>bounds));
  const poses=new Set(),stillFiles=[];
  for(let i=0;i<10;i++){
    const f={path:'lib/keeper'+i+'.py',language:'Python',lines:90};
    const frames=[0,.6,1.2,1.8].map(t=>asShape(visual(f,'overworld',t).keeper));
    if(new Set(frames).size>1)stillFiles.push(f);
    poses.add(frames[0]);
  }
  assert.ok(poses.size>=6,'costumes have different silhouettes');
  assert.ok(stillFiles.length>=6,'keepers turn, nod, lean or tap a foot');
  for(const f of stillFiles.slice(0,3)){
    const a=visual(f,'overworld',0,true).keeper,b=visual(f,'overworld',1.8,true).keeper;
    assert.deepEqual(a,b,'reduced motion freezes keepers including carried items');
  }
});

test('guardian offers exactly one recorded import and guards score, travel and stale controls',()=>{
  const files=[{path:'src/app.js',lines:73,todos:20,imports:['src/real.js','src/also.js']},
    {path:'src/real.js',lines:54,todos:14},{path:'src/also.js',lines:61,todos:17},{path:'src/other.js',lines:65,todos:24},
    {path:'<plot>/other.js'},{path:'src/tool.js'}];
  const r=rig(files),{game,root,click,button,win,doc,step}=r;
  const find=(action)=>root.find(x=>x.dataset.rqAction===action);
  game.fastTravel(files[0].path);find('boss-challenge').send('click');
  assert.match(root.textContent,/Which file does this one import on the map/);
  const choices=()=>find('boss-answer').parent.kids.filter(x=>x.dataset.rqAction==='boss-answer');
  let buttons=choices(),options=buttons.map(b=>b.dataset.rqAnswer);assert.equal(new Set(options).size,4);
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
  const finish=button(correct[0]);finish.send('click');const midway=game.getState();
  assert.equal(midway.boss.phase,'hit');assert.equal(midway.boss.round,2);assert.equal(midway.boss.answered,1);
  assert.equal(midway.xp,before.xp);assert.equal(midway.boss.totalRounds,3);
  finish.send('click');assert.deepEqual(game.getState(),midway); // stale answer from the preceding round
  const types=[before.boss.questionType,midway.boss.questionType];answerRound(r,files[0]);
  types.push(game.getState().boss.questionType);assert.equal(new Set(types).size,3);answerRound(r,files[0]);
  const winState=game.getState();assert.equal(winState.boss.answered,3);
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
    {path:'lib/one.py'},{path:'lib/two.py'},{path:'lib/three.py'}];
  const r=rig(files),{game,root,click}=r;game.fastTravel('lib/hub.py');const xp=game.getState().xp;
  click('Challenge the warden');assert.match(root.textContent,/Which file imports this one on the map/);
  assert.ok(root.find(x=>x.dataset.rqAnswer==='lib/one.py'));assert.ok(root.find(x=>x.dataset.rqAnswer==='lib/two.py'));
  click('app.py');assert.equal(game.getState().boss.phase,'victory');assert.equal(game.getState().xp,xp);
  assert.equal(game.getState().boss.xpAwarded,0);assert.doesNotMatch(root.querySelector('aside').textContent,/\+25 XP/);
});

test('big modules earn distinct optional seals without crowding every file',()=>{
  const files=[790,730,600,450,450,449,18].map((lines,i)=>({path:'part'+i+'.py',lines,symbols:[{name:'module_'+i}]}));
  files.push({path:'hub.py',lines:15,imported_by:['part0.py']});
  const {game,root}=rig(files);
  function has(path){game.fastTravel(path);return !!root.find(b=>b.dataset.rqAction==='boss-challenge');}
  assert.deepEqual(files.map(f=>has(f.path)),[true,true,true,true,false,false,false,true]);
});


test('a single lodge opens in a furnished clearing rather than open water',()=>{
  const {game}=rig([{path:'main.py',lines:58}],{mapProbe:true});
  game.fastTravel('main.py');
  const scene=game.canvas.getContext('2d'),count=scene.pixels.reduce((a,b)=>a+b,0);
  assert.ok(count<scene.pixels.length*.12,'exterior is dominated by open water: '+count);
  const colors=provincePalette(habitat([{path:'main.py',language:'Python'}]),pal('overworld'));
  assert.ok(scene.rects.filter(([col])=>col===colors.leaf||col===colors.crown).length>50,'forested village edge');
  const frame=()=>game.seekTour(1.75).getContext('2d').trace;
  assert.equal(frame(),frame());
  game.destroy();
});

test('walk the actual displayed trail across unevenly packed districts',()=>{
  const paths=Array.from({length:28},(_,i)=>'a/file'+i+'.py').concat(['b/only.py','c/only.py','d/only.py','e/only.py','f/only.py']);
  walkTrail(paths,'b/only.py','f/only.py');
});
test('follow curving roads both ways within a lane and between offset lanes',()=>{
  const paths=Array.from({length:36},(_,i)=>'src/file'+i+'.py');
  for(const [from,to] of [[0,6],[6,1],[29,13],[7,35]])walkTrail(paths,paths[from],paths[to]);
});
function walkTrail(paths,start,dest){
  const files=paths.map(path=>({path,imports:path===start?[dest]:[]}));
  const {game,doc,win,step}=rig(files,{mapProbe:true});
  game.fastTravel(dest);
  const landing=game.getState().position;
  game.fastTravel(start);
  const trails=game.canvas.getContext('2d').trails;
  assert.equal(trails.length,1);
  // Animation is unnecessary for this walking check. Exercise the real
  // keyboard integrator (including solid facades, land and bridge bounds).
  doc.hidden=true;
  let now=1000;
  step(now);
  for(const [x,y] of trails[0].slice(1)){
    let p=game.getState().position;
    const dx=x-p.x,dy=y-p.y;
    assert.ok(Math.abs(dx)<.01||Math.abs(dy)<.01,'street turns on a corner');
    const horizontal=Math.abs(dx)>.01,dist=Math.abs(horizontal?dx:dy);
    const key=horizontal?(dx>0?'ArrowRight':'ArrowLeft'):(dy>0?'ArrowDown':'ArrowUp');
    win.send('keydown',{key,target:doc.body});
    let left=dist;
    while(left>.0001){const amount=Math.min(4,left);now+=1000*amount/70;step(now);left-=amount;}
    win.send('keyup',{key});
    p=game.getState().position;
    assert.ok(Math.abs(p.x-x)<.01&&Math.abs(p.y-y)<.01,'waypoint blocked at '+x+','+y);
  }
  const p=game.getState().position;
  assert.ok(Math.abs(p.x-landing.x)<.01&&Math.abs(p.y-(landing.y-9))<.01);
  game.destroy();
}

test('a full archive wraps inside a one-file home and retains every record',()=>{
  const contributors=Array.from({length:5},(_,i)=>({name:'Keeper '+i,commits:i+1}));
  const deleted=Array.from({length:5},(_,i)=>({path:'old/file'+i+'.py',subject:'Retire module '+i}));
  const {game,click,root}=rig([{path:'main.py'}],{world:{history:{contributors,deleted,changed:[]}}});
  game.fastTravel('main.py');click('Visit archive garden →');
  const positions=new Set();
  for(const [label,detail] of [...contributors.map(o=>[o.name,'Recorded commits']),...deleted.map(o=>[o.path,o.subject])]){
    click(label);assert.ok(root.textContent.includes(detail));
    const state=game.getState();assert.equal(state.region,'.');positions.add(state.position.x+','+state.position.y);
  }
  assert.equal(positions.size,10);
  game.destroy();
});
test('keeper explains a file using its own note, exports, and both local routes',()=>{
  const f={path:'lib/table.js',language:'JavaScript',summary:'Maps names to routes.',exports:['lookup'],symbols:[{kind:'function',name:'privateHelper'}],imports:['lib/tree.js'],imported_by:['app.js']};
  const {root,click,game}=rig([f,{path:'lib/tree.js'},{path:'app.js'},{path:'docs/routing.md',language:'Markdown',summary:'Finding the right route'}]);
  game.fastTravel(f.path);click('Talk to keeper');
  const text=root.find(e=>e.className==='rq-dialogue').textContent;
  for(const s of ['Maps names to routes.','lookup','lib/tree.js','app.js'])assert.ok(text.includes(s),s);
  assert.doesNotMatch(text,/exports? privateHelper|under this roof|My ledger counts/i);
  game.fastTravel('docs/routing.md');click('Talk to keeper');
  assert.match(root.find(e=>e.className==='rq-dialogue').textContent,/heading.*Finding the right route/i);
  game.destroy();
});

test('keepers recount scanned facts only and history privacy is opt-in disclosure',()=>{
  const files=[{path:'app.py',language:'Python',lines:57,bytes:494,todos:3,symbols:[{kind:'function',name:'<b>launch</b>'},{kind:'class',name:'Atlas'},{kind:'function',name:'open'}],
      imports:['lib/guide.py','lib/rooms.py','lib/third.py'],imported_by:['entry.py']},
    {path:'entry.py',imports:['app.py']},{path:'lib/guide.py',imported_by:['app.py']},{path:'lib/rooms.py',imported_by:['app.py']},{path:'lib/third.py',imported_by:['app.py']}];
  const {game,root,click}=rig(files,{world:{
    history:{contributors:[],deleted:[],changed:[],last_changed:[{path:'app.py',subject:'Record <i>launch</i>'}]},
    warnings:['History names and commit subjects use best-effort redaction. Review before sharing or use --no-history.','Dependency link limits omitted edges; cycles may be incomplete.']
  }});
  game.fastTravel('app.py');click('Talk to keeper');
  const quote=root.find(e=>e.className==='rq-dialogue').textContent;
  assert.match(root.textContent,/57 lines/);assert.match(root.textContent,/494 bytes/);
  assert.match(root.textContent,/TODO \/ FIXME/);assert.match(root.textContent,/3 markers/);
  assert.match(root.textContent,/lib\/guide\.py/);assert.match(root.textContent,/entry\.py/);
  assert.match(root.textContent,/<b>launch<\/b>/);assert.match(root.textContent,/Record <i>launch<\/i>/);
  assert.equal(root.find(e=>e.tagName==='B'||e.tagName==='I'),undefined);
  const info=root.find(e=>e.tagName==='DETAILS');
  assert.ok(info);assert.match(info.querySelector('summary').textContent,/History.*privacy/i);
  assert.ok(!info.open);assert.match(info.textContent,/best-effort redaction/);
  assert.match(root.textContent,/cycles may be incomplete/);
  click('Back to file');click('Talk to keeper');assert.equal(root.find(e=>e.className==='rq-dialogue').textContent,quote);
  game.fastTravel('entry.py');click('Talk to keeper');assert.doesNotMatch(root.textContent,/Record <i>launch<\/i>/);
  game.destroy();
  const empty=rig([{path:'plain.txt',language:'Text',lines:0}]);
  empty.game.fastTravel('plain.txt');empty.click('Talk to keeper');
  assert.match(empty.root.textContent,/0 lines/);assert.doesNotMatch(empty.root.textContent,/undefined bytes|NaN|Latest recorded commit/);
  assert.match(empty.root.textContent,/History not included/);assert.equal(empty.root.find(e=>e.tagName==='DETAILS'),undefined);
});

test('all guardian question types offer four distinct same-category repo facts, exactly one true and not in the prompt',()=>{
  for(const type of ['symbol','export','subject']){
    const files=Array.from({length:6},(_,i)=>({path:'src/file'+String.fromCharCode(97+i)+'.py',lines:[700,420,427,435,445,448][i],todos:[20,12,14,16,17,18][i]})),main=files[0];
    const history={};
    if(type==='subject')history.last_changed=files.map((f,i)=>({path:f.path,subject:'Repair edge '+i}));
    if(type==='symbol')files.forEach((f,i)=>{f.symbols=[{name:'helper'+i,kind:'function'}];});
    if(type==='export')files.forEach((f,i)=>{f.exports=['helper'+i];});
    const r=rig(files,{world:{history}});r.game.fastTravel(main.path);r.click('Challenge the warden');
    const seen=new Set(),expected={lines:files.map(f=>String(f.lines)),todos:files.map(f=>String(f.todos)),
      symbol:files.map(f=>f.symbols?.[0].name),export:files.map(f=>f.exports?.[0]),subject:history.last_changed?.map(v=>v.subject)};
    const count=r.game.getState().boss.totalRounds;
    for(let i=0;i<count;i++){
      const b=r.game.getState().boss;assert.equal(b.round,i+1);assert.equal(b.inputMode,'choice');seen.add(b.questionType);
      const first=r.root.find(x=>x.dataset.rqAction==='boss-answer'),group=first.parent;
      const options=group.kids.map(x=>x.dataset.rqAnswer);
      assert.equal(options.length,4);assert.equal(new Set(options).size,4);
      assert.ok(options.every(v=>expected[b.questionType].includes(v)));
      const answer=expected[b.questionType][0],prompt=r.root.find(x=>x.className==='rq-dialogue').textContent.toLowerCase();
      assert.ok(options.includes(answer));assert.ok(!prompt.includes(answer.toLowerCase()));
      assert.ok(!main.path.toLowerCase().includes(answer.toLowerCase()));
      if(['lines','todos'].includes(b.questionType)){
        const n=Number(answer),wrong=options.filter(v=>v!==answer).map(Number);
        assert.ok(!wrong.every(v=>n>2*v)&&!wrong.every(v=>2*n<v));
        assert.ok(wrong.every(v=>Math.abs(v-n)/n>=.1&&Math.abs(v-n)/n<=.4));
      }
      if(i===0)assert.ok(!r.root.find(x=>x.dataset.rqAction==='boss-input'));
      answerRound(r,main,history);
    }
    assert.deepEqual(seen,new Set([type,'lines','todos']));assert.ok(r.game.getState().allSeals);
    assert.ok(r.root.textContent.includes('Every guardian’s seal is open'));
    r.click('Quests');assert.match(r.root.textContent,/Guardians beaten1 \/ 1/);r.game.destroy();
  }
});

test('seal quest targets an eligible project lodge even when a vendored file is larger',()=>{
  const files=['core','small','parser','runner','walker'].map((v,i)=>({
    path:'project/'+v+'.py',lines:140-i*20,symbols:[{name:'entrypoint_'+i}]}));
  const vendored={path:'project/_vendor/huge.py',lines:20000};
  const r=rig([...files,vendored]);r.game.fastTravel(vendored.path);
  assert.equal(r.root.find(b=>b.dataset.rqAction==='boss-challenge'),undefined);
  r.click('Quests');assert.match(r.root.textContent,/Answer the guardian of project\/core\.py\./);
  r.game.fastTravel(files[0].path);r.click('Challenge the warden');const before=r.game.getState().xp;
  while(!r.game.getState().boss.cleared)answerRound(r,files[0]);
  assert.ok(r.game.getState().allSeals);assert.equal(r.game.getState().xp,before+25);
  r.game.destroy();
});

test('tiny maps skip guardians and seal quests instead of inventing distractors',()=>{
  const r=rig([{path:'lone.py'}]);r.game.fastTravel('lone.py');
  assert.equal(r.root.find(x=>x.dataset.rqAction==='boss-challenge'),undefined);
  assert.equal(r.game.getState().guardiansTotal,0);assert.equal(r.game.getState().allSeals,false);
  r.click('Quests');assert.doesNotMatch(r.root.textContent,/Break the guardian/);
  const fixture=rig([{path:'one.py',lines:1}]);
  const labels=fixture.game.seekTour(11).getContext('2d').labels.map(x=>x[0]).join(' ');
  assert.match(labels,/FILE LODGE/);assert.match(labels,/1 line\./);
  assert.doesNotMatch(labels,/MOTH|MARMOT|COLOSSUS|1 lines/);
  const partial=rig([{path:'core.py',lines:4,bytes:300000,scanned_bytes:131072}]);
  assert.match(partial.game.seekTour(11).getContext('2d').labels.map(x=>x[0]).join(' '),/Partial scan: 4 lines/);
});

test('guardian road decoys prefer observed, language-compatible roads in the named direction',()=>{
  for(const inbound of [false,true]){
    const target={path:'pkg/focus.py',language:'Python',lines:200,todos:0};
    const files=[target,{path:'pkg/real.py'}, {path:'pkg/one.py'}, {path:'pkg/two.py'},
      {path:'pkg/bridge.py'}, {path:'pkg/unused.py'}, {path:'CONTRIBUTING.md',language:'Markdown'},
      {path:'report.html',language:'HTML'}, {path:'scripts/tool.js',language:'JavaScript'}];
    if(inbound){
      target.imported_by=['pkg/real.py'];files[1].imports=[target.path];
      files[2].imports=['pkg/bridge.py'];files[3].imports=['pkg/bridge.py'];files[5].imports=['pkg/bridge.py'];
    }else{
      target.imports=['pkg/real.py'];files[4].imports=['pkg/one.py','pkg/two.py','pkg/unused.py'];
      files[8].imports=['report.html'];
    }
    const r=rig(files);r.game.fastTravel(target.path);r.click('Challenge the warden');
    assert.equal(r.game.getState().boss.questionType,inbound?'imported_by':'imports');
    const first=r.root.find(e=>e.dataset.rqAction==='boss-answer');
    const opts=first.parent.kids.filter(e=>e.dataset.rqAction==='boss-answer').map(e=>e.textContent).sort();
    assert.deepEqual(opts,['pkg/one.py','pkg/real.py','pkg/two.py','pkg/unused.py']);r.game.destroy();
  }
});

test('insufficient language-compatible road decoys does not create a question',()=>{
  const r=rig([{path:'main.py',lines:100,imports:['only.py']},{path:'only.py'},{path:'guide.md',language:'Markdown'}]);
  r.game.fastTravel('main.py');assert.equal(r.root.find(e=>e.dataset.rqAction==='boss-challenge'),undefined);
});

test('first choice group names the round and question; each wrong attempt has distinct feedback',()=>{
  const main={path:'src/app.py',lines:200,imports:['lib/target.py']};
  const r=rig([main,{path:'lib/target.py'},{path:'src/other.py'},{path:'lib/more.py'},{path:'lib/again.py'}]);
  r.game.fastTravel(main.path);r.click('Challenge the warden');
  const label='Round 1 of 1. Which file does this one import on the map?';
  const live=r.root.find(e=>e.attrs['aria-live']==='polite');
  assert.ok(live.textContent.includes(label));const btn=()=>r.button('src/other.py');
  assert.equal(btn().parent.attrs.role,'group');assert.equal(btn().parent.attrs['aria-label'],label);
  btn().send('click');const first=live.textContent;btn().send('click');
  assert.match(first,/shield held/i);assert.notEqual(live.textContent,first);assert.ok(live.textContent.includes(label));
  r.game.destroy();
});

test('GitHub file links need explicit pinned provenance, and encode each path component',()=>{
  const sha='f'.repeat(40),github={repository:'atlas/Tiny.Repo',kind:'scan'};
  const repository=(source=github,commit=sha)=>({name:'local-name',github:source,commit});
  const path='lib/café #%?.py';
  const make=(repo,p=path)=>{const r=rig([{path:p}],{world:{repo}});assert.equal(r.game.fastTravel(p),true);return r;};
  const link=r=>r.root.find(e=>e.tagName==='A'&&e.textContent==='Open this file on GitHub');
  const ok=make(repository()),anchor=link(ok);assert.ok(anchor);
  assert.equal(anchor.href,'https://github.com/atlas/Tiny.Repo/blob/'+sha+'/lib/caf%C3%A9%20%23%25%3F.py');
  assert.equal(anchor.target,'_blank');assert.equal(anchor.rel,'noopener noreferrer');
  for(const invalid of [repository(null),repository({...github,repository:'../escape'}),repository(github,'main'),
    repository({...github,kind:'unknown'}),{name:'atlas/Tiny.Repo',commit:sha}]){
    const r=make(invalid);assert.equal(link(r),undefined);assert.equal(r.root.find(e=>e.textContent==='Copy link'),undefined);
  }
  for(const p of ['folder/../escape.py','file\\part.py','foo//bar.py','.','a/./b.py']){
    const r=make(repository(),p);assert.equal(link(r),undefined);
  }
});

test('quest journal restores only mapped ids and separates owners, revisions and scopes',()=>{
  const storage=new Map(), store={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  const files=Array.from({length:6},(_,i)=>({path:(i?'lib':'src')+'/g'+i+'.py',lines:i?10+i:973,todos:i,symbols:[{name:'journal_'+i}]}));
  const scope=(owner,commit,rows=files,sourcePath='')=>rig(rows,{store,world:{repo:{name:'same',github:{repository:owner+'/same',sourcePath},commit}}});
  const a=scope('Pallets','a');a.game.fastTravel(files[0].path);a.click('Talk to keeper');a.game.fastTravel(files[1].path);
  a.game.fastTravel(files[0].path);a.click('Challenge the warden');
  while(!a.game.getState().boss.cleared)answerRound(a,files[0]);
  const state=a.game.getState();a.game.destroy();
  const b=scope('pallets','a');const restored=b.game.getState();
  assert.equal(restored.xp,state.xp);assert.equal(restored.districtsVisited,2);assert.equal(restored.keepersMet,1);
  assert.equal(restored.guardiansBeaten,1);assert.ok(restored.allSeals);
  assert.equal(scope('Else','a').game.getState().keepersMet,0);
  const next=scope('Pallets','b',files.slice().reverse()).game.getState();
  assert.equal(next.guardiansBeaten,0);assert.equal(next.keepersMet,1);assert.equal(next.districtsVisited,2);
  assert.equal(scope('Pallets','b',files,'other/folder').game.getState().keepersMet,0);
  const removed=scope('Pallets','c',files.slice(1)).game.getState();
  assert.equal(removed.keepersMet,0);assert.equal(removed.districtsVisited,1);
  assert.equal(scope('Pallets','d').game.getState().keepersMet,1,'temporarily absent paths do not erase discovery');
  for(const value of storage.values())assert.ok(!value.includes('.py'));
  const broken={getItem:()=>'{',setItem:()=>{throw Error('disabled');}};
  const noStore=rig([{path:'app.js'}],{store:broken});noStore.game.fastTravel('app.js');noStore.click('Talk to keeper');
  assert.equal(noStore.game.getState().keepersMet,1);
});

test('district overview has an operable no-pointer fast-travel list; preview does not earn visits',()=>{
  const r=rig([{path:'src/a.py'},{path:'docs/b.md'}]);const start=r.game.getState().districtsVisited;
  r.game.seekTour(8);r.game.endTour();assert.equal(r.game.getState().districtsVisited,start);
  r.root.find(e=>e.className==='rq-map-button').send('click',{detail:0});
  r.click('docs');assert.equal(r.game.getState().region,'docs');
  r.root.find(e=>e.className==='rq-map-button').send('click',{detail:0});
  r.click('src');assert.equal(r.game.getState().districtsVisited,2);
  r.game.destroy();
});

test('file and keeper distinguish sampled lines and markers from the whole blob',()=>{
  const file={path:'src/core.py',lines:1,bytes:173671,scanned_bytes:130120,todos:3};
  const r=rig([file]);r.game.fastTravel(file.path);
  assert.match(r.root.querySelector('aside').textContent,/Lines in prefix1/);
  assert.match(r.root.querySelector('aside').textContent,/TODO markers in prefix3/);
  r.click('Talk to keeper');
  assert.match(r.root.textContent,/1 line in (?:the )?prefix/);
  assert.match(r.root.textContent,/130120 of 173671 bytes/);
  r.click('Back to file');r.click('Open TODO chest');
  assert.match(r.root.querySelector('aside').textContent,/TODO \/ FIXME markers in prefix3/);
  assert.match(r.game.seekTour(4).getContext('2d').labels.map(x=>x[0]).join(' '),/1 line in (?:the )?prefix/);
});

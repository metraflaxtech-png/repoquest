// Exercise private drawing/layout functions from the same code as the standalone
// artifact. No globals or debugging API are added to a shipped world.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
const get=(p)=>readFileSync(new URL(p,import.meta.url),'utf8');
import {isSupportPath, makeAtlas, roadRadius} from '../skills/repoquest/assets/runtime/layout.mjs';
import {building, civic, tourCaption, render, mapPaint} from '../skills/repoquest/assets/runtime/render.mjs';
import {pal} from '../skills/repoquest/assets/runtime/shared.mjs';
const palette=pal('overworld');
const fixture=(paths,edges={})=>({repo:{name:'region sampler',commit:null},
  files:paths.map(path=>({path,language:'Python',lines:10,todos:0,imports:edges[path]||[],imported_by:[]}))});

// Normalize each lodge's anchor to the same pixel and composite actual fillRects.
// Compare final pixels (not commands, paths, seeds or generated descriptions).
function plate(draw,mask=false) {
  const width=100,height=100,pixels=new Uint32Array(width*height);
  const ctx={globalAlpha:1,fillRect(x,y,w,h){
    const paint=mask?1:((255<<24)|parseInt(this.fillStyle.slice(1),16))>>>0;
    for(let row=Math.max(y,0);row<Math.min(y+h,height);row++){
      const l=Math.max(x,0),r=Math.min(x+w,width);
      if(l<r)pixels.fill(paint,row*width+l,row*width+r);
    }
  }};
  draw(ctx);return Buffer.from(pixels.buffer);
}

test('large browser worlds draw named nested source districts with genuine paths and distinct biomes',()=>{
  const paths=['src/vs/base/main.py','src/vs/platform/configure.py','src/vs/editor/entry.py','src/vs/workbench/window.py','README.md'];
  const w=fixture(paths);w.regions=[...paths.slice(0,4).map(path=>({name:path.slice(0,path.lastIndexOf('/')),paths:[path]})),{name:'.',paths:['README.md']}];
  const a=makeAtlas(w),keys=a.regions.map(r=>r.key);
  assert.deepEqual(keys,['.','src/vs/base','src/vs/editor','src/vs/platform','src/vs/workbench']);
  assert.equal(a.lookup.get(paths[0]).r.key,'src/vs/base');
  assert.equal(a.lookup.get(paths[1]).r.bio,3);assert.equal(a.lookup.get(paths[2]).r.bio,4);
  assert.equal(a.start.r.key,'src/vs/base');
  assert.equal(a.objects.length,paths.length);
});

test('folder roles have six distinct landmark silhouettes even without color',()=>{
  const a=makeAtlas(fixture(['src/main.py','tests/abc.py','docs/guide.py',
    'config/configure.py','assets/asset.py','.github/workflows/check.py']));
  const expected=new Map([['src',0],['tests',1],['docs',2],['config',3],['assets',4],['.github',5]]);
  const prints=new Set();
  for(const r of a.regions){
    assert.equal(r.bio,expected.get(r.key));
    const mask=plate(c=>civic(c,50,74,r.bio,palette,0),true);
    assert.ok(mask.some(n=>n!==0));prints.add(mask.toString('base64'));
  }
  assert.equal(prints.size,6);
});

test('software canvas fallback paints every district and only the observed import trail',()=>{
  const folders=['src','tests','docs','config','assets','.github','vendor'];
  const paths=folders.flatMap(folder=>[`${folder}/main.py`,`${folder}/support.py`,`${folder}/notes.py`]);
  const from='src/main.py',to='docs/support.py',w=fixture(paths,{[from]:[to]});
  for(const file of w.files)file.todos=1;
  w.history={contributors:[{name:'A',commits:3}],deleted:[{path:'old.py',subject:'Remove old file'}]};
  w.cycles=[['src/main.py','src/support.py']];
  const a=makeAtlas(w);
  function recorder(){const fills=[],labels=[],trails=[];let points=[];
    const c={canvas:{width:384,height:216},globalAlpha:1,fillRect(x,y,w,h){assert.ok([x,y,w,h].every(Number.isFinite));fills.push([this.fillStyle,x,y,w,h]);},
      fillText(text){labels.push(String(text));},measureText(text){return {width:String(text).length*5}},
      save(){},restore(){},setTransform(){},translate(){},beginPath(){points=[]},rect(){},clip(){},setLineDash(){},moveTo(x,y){points.push([x,y])},lineTo(x,y){points.push([x,y])},stroke(){trails.push(points.slice());}};
    return {c,fills,labels,trails};}
  for(const region of a.regions){
    const o=region.homes[0],state={a,player:{x:o.x,y:o.y+8,dir:'down',walk:false},theme:'overworld',p:pal('overworld'),
      hintObj:o,routeOrigin:region.key==='src'?a.lookup.get(from):null,chests:new Set(),beaten:new Set(),still:false};
    const first=recorder();render({...state,c:first.c},0);assert.ok(first.fills.length>100,region.key);
    const animated=recorder();render({...state,c:animated.c},1.1);assert.notDeepEqual(animated.fills,first.fills,region.key);
    const night=recorder();render({...state,c:night.c,theme:'night',p:pal('night')},0);assert.notDeepEqual(night.fills,first.fills);
    if(region.key==='src'){assert.equal(first.trails.length,1);assert.ok(first.trails[0].length>=2)}
    else assert.equal(first.trails.length,0);
    const chart=recorder();mapPaint(chart.c,a,0,0,72,48,state.p,state.player);assert.ok(chart.fills.length>=a.regions.length+a.bridges.length+3);
  }
});

test('shared street segments count real edges, not the number of nearby buildings',()=>{
  const paths=Array.from({length:12},(_,i)=>'src/'+String.fromCharCode(97+i)+'.py');
  const world=fixture(paths),src=makeAtlas(world).regions[0], lane=src.lanes[0];
  const same=src.homes.filter(o=>o.lane===lane), other=src.homes.find(o=>o.lane!==lane);
  assert.ok(same.length>=3&&other);
  const from=same[2].f.path, mid=same[1].f.path, near=same[0].f.path;
  const edges={[from]:[near,mid,other.f.path,near,'absent.py'],[mid]:[near]};
  const a=makeAtlas(fixture(paths,edges)),o=a.lookup.get(from),b=a.lookup.get(mid),d=a.lookup.get(near);
  // The long edge, the mid-to-near edge and cross-street edge use this block.
  assert.equal(o.lane.loads[d.join],3);
  assert.equal(o.lane.loads[b.join],3);
  assert.equal(o.lane.loads[0],1);
  assert.equal(o.traffic,3);assert.equal(b.traffic,2);
  assert.equal(o.lane.loads[o.lane.length-1],0);
  assert.ok(roadRadius(8)>roadRadius(2)&&roadRadius(2)>roadRadius(0));
  assert.equal(a.regions[0].spineLoads[1],1);
});

test('district bridge traffic agrees with an independent geometric route count',()=>{
  const paths=Array.from({length:13},(_,i)=>'d'+String(i).padStart(2,'0')+'/main.py');
  const edges={[paths[1]]:[paths[3],paths[4],paths[9]], [paths[9]]:[paths[2]], [paths[12]]:[paths[0],paths[1]]};
  const a=makeAtlas(fixture(paths,edges));
  assert.ok(a.bridges.some(b=>b.horiz)&&a.bridges.some(b=>!b.horiz));
  const between=(x,l,r)=>Math.min(l,r)<x&&x<=Math.max(l,r);
  for(const b of a.bridges){
    let n=0;
    for(const [from,targets] of Object.entries(edges))for(const path of targets){
      const r=a.lookup.get(from).r,q=a.lookup.get(path).r;
      if(!b.horiz)n+=Number(between(b.row,r.d,q.d));
      else if(q.d===r.d)n+=Number(b.row===r.d&&between(b.col,q.c,r.c));
      else n+=Number(b.row===r.d&&between(b.col,r.c,0)||b.row===q.d&&between(b.col,q.c,0));
    }
    assert.equal(b.traffic,n,'bridge at '+b.x+','+b.y);
  }
});

for(const meta of JSON.parse(get('../web/gallery.json'))){
  test(meta.slug+': neighbouring facades have distinct final pixels',t=>{
    const raw=get('../web/worlds/'+meta.slug+'/index.html');
    const {world,theme}=JSON.parse(raw.split('id="repoquest-data">')[1].split('</script>')[0]);
    const a=makeAtlas(world),repeat=makeAtlas(world);
    assert.equal(a.objects.length,world.files.length);
    const pixels=a.objects.map(o=>plate(c=>building(c,{...o,x:50,y:74},0,pal(theme),theme==='night')));
    let pairs=0;
    for(let i=0;i<a.objects.length;i++){
      const o=a.objects[i],again=repeat.lookup.get(o.f.path);
      assert.deepEqual([o.x,o.y,o.crest],[again.x,again.y,again.crest]);
      for(let j=0;j<i;j++){
        const q=a.objects[j];
        if(Math.abs(o.x-q.x)>=144||Math.abs(o.y-q.y)>=144)continue;
        assert.notEqual(o.crest,q.crest);
        assert.ok(!pixels[i].equals(pixels[j]),o.f.path+' and '+q.f.path);pairs++;
      }
    }
    assert.ok(pairs>0);
    t.diagnostic(a.objects.length+' buildings; '+pairs+' neighbouring pairs');
  });
}

test('tour copy wraps inside the frame, including identifiers without spaces',()=>{
  for(const width of [192,384,512]){
    const height=216,text=[];
    const ctx={save(){},restore(){},fillRect(){},measureText(s){return {width:[...s].length*5.45};},
      fillText(s,x,y){text.push([s,x,y,this.measureText(s).width]);}};
    tourCaption(ctx,{head:'03 KEEPER '+'long_name/'.repeat(32),body:'A broad avenue and '+('object'.repeat(20)+' ').repeat(3)},width,height);
    assert.ok(text.length>2);
    for(const [line,x,y,w] of text){
      assert.ok(line&&x>=8&&x+w<width-8&&y>=12&&y<=height-8);
    }
  }
});

test('a large source prefix keeps its full-size landmark and ranks by known blob size',()=>{
  const src=p=>({path:p,lines:2700,bytes:88000,language:'Python',imports:[],imported_by:[]});
  const obs=(p,bytes)=>({...src(p),lines:1,bytes,scanned_bytes:127000});
  const a=makeAtlas({repo:{name:'atlas',commit:null},files:[src('src/full.py'),
    obs('src/medium.py',149000),obs('src/core.py',173671)]});
  const giant=a.lookup.get('src/core.py'),other=a.lookup.get('src/medium.py');
  assert.equal(a.giant.f.path,'src/core.py');
  for(const o of [giant,other]){assert.equal(o.role,'castle');assert.ok(a.guardians.has(o));
    assert.equal(o.half,21);assert.equal(o.wall,26);}
});

test('canvas underscores stay visible in scaled labels and centered captions',async()=>{
  const {canvasText}=await import('../skills/repoquest/assets/runtime/shared.mjs');
  const strokes=[],labels=[];
  const c={textAlign:'center',measureText:s=>({width:s.length*6}),
    fillText(...v){labels.push(v)},fillRect(...v){strokes.push(v)}};
  canvasText(c,'a__b',100,25,12);
  assert.deepEqual(labels,[['a__b',100,25,12]]);
  assert.deepEqual(strokes,[[97,26,2,1],[100,26,2,1]]);
  c.textAlign='right';canvasText(c,'x_y',50,30);
  assert.deepEqual(strokes.at(-1),[38,31,5,1]);
});

test('public scans keep their measured landscape despite language flips, partial reads and display changes',async()=>{
  const {habitat}=await import('../skills/repoquest/assets/runtime/styles.mjs');
  const preview=fixture(['compiler/index.ts','outpost/config.json','README.md']);
  const complete=fixture(['packages/react/index.js','outpost/renderer.js','package.json']);
  for(const [world,languages] of [[preview,['TypeScript','JSON','Markdown']],[complete,['JavaScript','JavaScript','JSON']]])
    world.files.forEach((file,i)=>{file.language=languages[i];file.bytes=1000+i*100});
  const signature=(world,repo)=>{
    const atlas=makeAtlas({...world,repo}),district=key=>atlas.regions.find(r=>r.key===key).bio;
    return [atlas.start.r.landscape,district('outpost'),district('.')];
  };
  const identities=['react/react','vercel/next.js','microsoft/vscode','kubernetes/kubernetes',
    'torvalds/linux','nodejs/node','angular/angular','golang/go','microsoft/typescript','expressjs/express'];
  const triplet=new Set();
  const bytes=[['.js',7000000],['.json',1200000],['.ts',12000000]];
  for(const repository of identities){
    const repo={name:repository.split('/')[1],primary_language:'JavaScript',
      github:{kind:'scan',repository},extension_bytes:bytes};
    const first=signature(preview,repo);
    for(const primary_language of ['TypeScript','Go',null]){
      assert.deepEqual(first,signature({...complete,files:complete.files.slice().reverse()},
        {...repo,name:'Display title',primary_language,github:{kind:'scan',repository:repository.toUpperCase()},commit:'b'.repeat(40),
          extension_bytes:bytes.slice().reverse()}));
    }
    if(['vercel/next.js','expressjs/express','nodejs/node'].includes(repository)){
      triplet.add(first[0].name);
      // The identity margin also keeps these three distinct even on a
      // deliberately changed discovery profile.
      for(const extension_bytes of [[['.c',80000]],[['.py',51000]],[['.ts',72000]]])
        assert.equal(habitat(complete.files,{...repo,extension_bytes}),first[0]);
    }
  }
  assert.equal(triplet.size,3);
  // Byte totals, not extension counts, sway a close identity-seeded choice.
  const sample={github:{kind:'scan',repository:'sample/map'}};
  const first=habitat([], {...sample,extension_bytes:[['.py',100],['.rs',1]]});
  const second=habitat([], {...sample,extension_bytes:[['.py',1],['.rs',100]]});
  assert.notEqual(first.name,second.name);
  const legacy={name:'project',github:{kind:'scan',repository:'org/project'}};
  // Legacy missing-byte worlds still have a deterministic identity fallback.
  for(const w of [preview,complete])for(const f of w.files)delete f.bytes;
  assert.deepEqual(signature(preview,legacy),signature(complete,legacy));
});

test('all eight pinned gallery landscapes have different signatures, colors and landmark styles',()=>{
  const rows=JSON.parse(get('../web/gallery.json')),names=new Set(),colors=new Set(),landmarks=new Set();
  for(const row of rows){
    const {world}=JSON.parse(get('../web/worlds/'+row.slug+'/index.html').split('id="repoquest-data">')[1].split('</script>')[0]);
    const land=makeAtlas(world).start.r.landscape;
    assert.equal(row.palette,land.name);
    names.add(land.name);colors.add(land.turf);landmarks.add(land.landmark);
  }
  assert.equal(rows.length,8);assert.equal(names.size,8);assert.equal(colors.size,8);assert.equal(landmarks.size,8);
});

test('offline arrival uses the same support-folder policy as the browser planner',async()=>{
  const {isSupportPath:plannerSupport}=await import('../web/rank.mjs');
  const names='test tests testing testkit testutil testutils testcases testenv unittest unittests mocks spec specs e2e fixture fixtures testdata bench benches benchmark benchmarks script scripts tool tools tooling example examples sample samples doc docs documentation demo demos tutorial tutorials automation __tests__ __fixtures__ __mocks__ __snapshots__ .github src source cmd pkg crates lib base editor workbench runtime contest inspector desktop example.org integration-test test-suite'.split(' ');
  for(const key of names)for(const path of [key+'/a.py','src/'+key+'/a.py','src/'+key]){
    assert.equal(isSupportPath(path),plannerSupport(path),path);
  }
});

test('arrival stays inside a dominant source envelope, not a linked entry in an outpost',()=>{
  const core=Array.from({length:60},(_,i)=>'src/engine/'+['base','editor','platform','workbench'][i%4]+'/piece'+i+'.py');
  const side=['cli/lib.py',...Array.from({length:11},(_,i)=>'cli/module'+i+'.py')];
  const support=Array.from({length:8},(_,i)=>'src/engine/tests/main'+i+'.py');
  const paths=[...side,...support,...core],w=fixture(paths,{'cli/lib.py':side.slice(1),'src/engine/tests/main0.py':core});
  w.regions=['cli','src/engine/base','src/engine/editor','src/engine/platform','src/engine/workbench','src/engine/tests']
    .map(name=>({name,paths:paths.filter(p=>p.startsWith(name+'/'))}));
  for(const world of [w,{...w,files:w.files.slice().reverse()}]){
    const a=makeAtlas(world);
    assert.ok(a.start.f.path.startsWith('src/engine/'));
    assert.ok(!isSupportPath(a.start.f.path));
    assert.equal(a.objects.filter(o=>o.entry).length,1);
    assert.equal(a.start.f.path,makeAtlas(w).start.f.path);
  }
});

test('local terrain follows folder purpose; the code mix, not the repo name, selects its landscape',()=>{
  const paths=['src/main.py','tests/case.py','docs/guide.py','config/env.py','legacy/old.py','vendor/copy.py'];
  const world=fixture(paths),a=makeAtlas(world);
  assert.deepEqual(paths.map(p=>a.lookup.get(p).r.bio),[0,1,2,3,6,6]);
  assert.ok(a.start.entry);assert.equal(a.objects.filter(o=>o.entry).length,1);
  const change=(name,language)=>makeAtlas({...world,repo:{name},files:world.files.map(f=>({...f,language}))});
  const alpine=change('web-framework','Python'),orchard=change('web-framework','TypeScript');
  assert.equal(alpine.start.r.landscape.tree,'fir');assert.equal(orchard.start.r.landscape.tree,'fruit');
  assert.deepEqual(alpine.start.r.landscape,change('other project','Python').start.r.landscape);
  // Same dimensions, seed, roof palette and anchor: the local entry keep is
  // genuinely a different footprint, even with a monochrome pixel mask.
  const o={...a.start,x:50,y:74};
  const shape=r=>plate(c=>building(c,{...o,r},0,palette,false),true);
  assert.ok(!shape(alpine.start.r).equals(shape(orchard.start.r)));
  for(const theme of ['overworld','night','autumn']){
    const p=pal(theme);assert.deepEqual(p.grass.length,p.grassDark.length);
    assert.equal(new Set([0,1,2,3,4,5,6].map(i=>p.grass[i])).size,7);
  }
});

test('eight guardian jobs have different painted silhouettes regardless of path hash or size',async()=>{
  const {creature}=await import('../skills/repoquest/assets/runtime/render.mjs');
  const {guardian}=await import('../skills/repoquest/assets/runtime/guardians.mjs');
  const cases=[['src/cli.py','Cinderwing'],['src/views/page.py','Prism moth'],
    ['src/http/client.py','Tide basilisk'],['config/build.py','Kiln tortoise'],
    ['docs/guide.py','Folio owl'],['tests/test_core.py','Frost hare'],
    ['src/parser.py','Copper millipede'],['src/kernel.py','Mossback colossus']];
  const a=makeAtlas(fixture(cases.map(([path])=>path))),masks=new Set();
  for(const [path,name] of cases){
    const o={...a.lookup.get(path),s:42};
    assert.equal(guardian(o).name,name);assert.equal(guardian({...o,s:7}).name,name);
    const print=plate(c=>creature(c,o,50,78,2,0),true);
    assert.ok(print.some(v=>v!==0));
    masks.add(print.toString('base64'));
  }
  assert.equal(masks.size,8);
});

test('player idle breath moves the upper silhouette but leaves the feet planted',async()=>{
  const {person}=await import('../skills/repoquest/assets/runtime/render.mjs');
  const pose=t=>plate(c=>person(c,50,74,'down',0,null,t));
  const a=pose(0),b=pose(1.5);
  assert.ok(!a.equals(b));
  assert.deepEqual(a.subarray(70*100*4),b.subarray(70*100*4));
});

test('twelve bosses have original silhouettes, palettes and independently moving plates',async()=>{
  const {GUARDIANS,assignGuardians,guardian}=await import('../skills/repoquest/assets/runtime/guardians.mjs');
  const {creature}=await import('../skills/repoquest/assets/runtime/render.mjs');
  const a=makeAtlas(fixture(Array.from({length:GUARDIANS.length+3},(_,i)=>'src/core'+String(i).padStart(2,'0')+'.py')));
  function assign(order){assignGuardians(order);return a.objects.map(o=>guardian(o).name);}
  const result=assign(a.objects);assert.deepEqual(assign([...a.objects].reverse()),result);
  assert.equal(new Set(result.slice(0,GUARDIANS.length)).size,GUARDIANS.length);
  assert.equal(new Set(GUARDIANS.map(g=>g.body)).size,GUARDIANS.length);
  assert.equal(new Set(GUARDIANS.map(g=>g.gait)).size,GUARDIANS.length);
  const outlines=new Set(),loops=new Set();
  for(const species of GUARDIANS){
    const o={...a.objects[0],s:17,species},poses=[],masks=[];
    for(let i=0;i<8;i++){
      const t=i*Math.PI/10;
      poses.push(plate(c=>creature(c,o,50,78,2,t)).toString('base64'));
      masks.push(plate(c=>creature(c,o,50,78,2,t),true).toString('base64'));
    }
    assert.ok(new Set(poses).size>=2,species.name+' needs a visible idle');
    outlines.add(masks[0]);loops.add(poses.join(':'));
  }
  assert.equal(outlines.size,GUARDIANS.length);assert.equal(loops.size,GUARDIANS.length);
});

test('eight source structures select reproducible distinct environments and landmark footprints',async()=>{
  const {habitat,provincePalette}=await import('../skills/repoquest/assets/runtime/styles.mjs');
  const {worldLandmark}=await import('../skills/repoquest/assets/runtime/render.mjs');
  const fixtures=[['TypeScript','packages/front/src/server/app-render/index.ts'],['Python','framework/db/models/query.py'],
    ['Rust','compiler/ast/src/lib.rs'],['JavaScript','packages/renderer/src/index.js'],['C','kernel/init.c'],
    ['Go','pkg/controller/main.go'],['Python','src/tool/core.py'],['JavaScript','lib/request.js']];
  const signatures=[],colors=[],weather=[],textures=[],footprints=[];
  for(const [language,path] of fixtures){
    const files=[{language,path},{language:'Markdown',path:'docs/readme.md'}],s=habitat(files),p=provincePalette(s,palette);
    assert.deepEqual(habitat(files.slice().reverse()),s);
    assert.equal(provincePalette(s,palette),p);assert.notEqual(p.grass[0],p.grass[2]);
    assert.notEqual(provincePalette(s,pal('night')).sea,p.sea);
    signatures.push(s.name);colors.push(p.grass[0]);weather.push(s.weather);textures.push(s.texture);
    footprints.push(plate(c=>worldLandmark(c,50,70,s.landmark,p),true).toString('base64'));
  }
  for(const values of [signatures,colors,weather,textures,footprints])assert.equal(new Set(values).size,8);
});

test('unknown language labels do not inherit a guardian affinity',()=>{
  for(const language of ['constructor','__proto__','toString']){
    const world=fixture(['src/core.py','src/entry.py','src/parser.py','src/help.py']);
    for(const f of world.files){f.language=language;f.lines=550;}
    const a=makeAtlas(world),guardians=[...a.guardians];
    assert.equal(guardians.length,4);
    assert.equal(new Set(guardians.map(o=>o.species.name)).size,4);
    assert.deepEqual(guardians.map(o=>o.species.name),[...makeAtlas(world).guardians].map(o=>o.species.name));
  }
});

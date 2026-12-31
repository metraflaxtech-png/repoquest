// Replay pinned path and syntax projections through the real GitHub transport.
// Tree and blob IDs here identify the fixture bytes, not upstream Git objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {clearWorldCache,scanGitHub,LIMITS} from '../web/github.mjs';
import * as core from '../web/scan.mjs';
const load=n=>JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/recorded-scans/'+n+'.json.gz',import.meta.url))));
const id=(type,b)=>createHash('sha1').update(type+' '+b.length+'\0').update(b).digest('hex');
function transport(f,large){
  const blobs=new Map(),dirs=new Map();
  function put(dir,entry){if(!dirs.has(dir))dirs.set(dir,[]);dirs.get(dir).push(entry);}
  const treeId=p=>id('tree',Buffer.from(p));
  for(const [path,,size,lines] of f.files){
    const data=Buffer.alloc(size,32),projected=Buffer.from(lines.join('\n')+(lines.length?'\n':''));
    assert.ok(projected.length<=size);projected.copy(data);blobs.set(path,data);
    const parts=path.split('/'),file=parts.pop();let parent='';
    for(const part of parts){
      const dir=parent?parent+'/'+part:part;
      if(!dirs.has(dir)){dirs.set(dir,[]);put(parent,{type:'tree',mode:'040000',path:part,sha:treeId(dir)});}
      parent=dir;
    }
    put(parent,{type:'blob',mode:'100644',path:file,sha:id('blob',data),size});
  }
  const byId=new Map([...dirs.keys()].map(dir=>[treeId(dir),dir])),trees=[],read=[];
  function list(dir,base,recursive){
    return dirs.get(dir).flatMap(e=>{
      const row={...e,path:base+e.path};
      return e.type==='tree'&&recursive?[row,...list(dir?dir+'/'+e.path:e.path,row.path+'/',true)]:[row];
    });
  }
  const api='https://api.github.com/repos/'+f.repo,raw='https://raw.githubusercontent.com/'+f.repo+'/'+f.commit+'/';
  async function fetcher(url,opts){
    assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,url===api?'follow':'error');
    if(url===api)return Response.json({name:f.repo.split('/')[1],private:false,default_branch:'main',size:large?300000:1000});
    if(url===api+'/commits?sha=main&per_page=1')return Response.json([{sha:f.commit,commit:{tree:{sha:treeId('')}}}]);
    if(url.startsWith(api+'/git/trees/')){
      const [sha,query]=url.slice((api+'/git/trees/').length).split('?'),dir=byId.get(sha);
      assert.notEqual(dir,undefined);trees.push([dir,Boolean(query)]);
      return Response.json({sha,tree:list(dir,'',Boolean(query)),truncated:false});
    }
    if(url.startsWith(raw)){
      const path=decodeURIComponent(url.slice(raw.length)),bytes=blobs.get(path);assert.ok(bytes);read.push(path);
      if(opts.headers.Range){
        const size=Number(opts.headers.Range.split('-')[1])+1;
        return new Response(bytes.subarray(0,size),{status:206,headers:{'Content-Range':'bytes 0-'+(size-1)+'/'+bytes.length}});
      }
      return new Response(bytes);
    }
    throw Error('Unexpected URL '+url);
  }
  return {fetcher,trees,read};
}
for(const large of [false,true])test('mixed VS Code implementation and declaration tree: '+(large?'shallow discovery':'recursive listing'),async t=>{
  clearWorldCache();
  const f=load('vscode.core'),supplement=load('vscode.mixed');assert.equal(f.commit,supplement.commit);
  f.files.push(...supplement.files);
  // The small mixed slice has only four platform paths. Include the rest
  // of the same-revision platform cross-section so a hard quarter doesn't
  // force a choice between declarations and an overfull base district.
  const spread=load('vscode.spread');assert.equal(spread.commit,f.commit);
  const existing=new Set(f.files.map(([p])=>p));
  f.files.push(...spread.files.filter(([p])=>p.startsWith('src/vs/platform/')&&!existing.has(p)));
  assert.ok(f.files.filter(([p])=>p.endsWith('.d.ts')).length>180);
  const {fetcher,trees,read}=transport(f,large);
  const w=await scanGitHub(f.repo,{core,fetcher});
  const real=p=>/^src\/vs\/(base|platform|editor|workbench)\//.test(p)&&!p.endsWith('.d.ts');
  const src=w.files.filter(x=>real(x.path)),districts=new Set(src.map(x=>x.path.split('/')[2]));
  const links=src.flatMap(x=>x.imports.filter(real));
  assert.equal(w.files.length,80);assert.ok(src.length>=60);assert.deepEqual([...districts].sort(),['base','editor','platform','workbench']);
  assert.ok(w.files.filter(x=>x.path.endsWith('.d.ts')).length<=8);
  const cross=src.flatMap(x=>x.imports.filter(p=>real(p)&&p.split('/')[2]!==x.path.split('/')[2]));
  assert.ok(cross.length>=10,'expected resolved imports between implementation districts');
  assert.ok(links.length>=10);assert.ok(read.length<=LIMITS.fetches);assert.ok(trees.length<=LIMITS.trees);
  if(large){
    assert.deepEqual(trees,[['',false],['src',true]],'one bounded recursive source listing replaces the nested walk');
  }
  t.diagnostic(src.length+' implementation files, '+links.length+' core links ('+cross.length+' across districts), '+trees.length+' tree requests');
});
for(const name of ['next.js','django','rust'])test('large browser scan preserves the recorded '+name+' core',async t=>{
  clearWorldCache();const f=load(name+'.core'),{fetcher}=transport(f,true),w=await scanGitHub(f.repo,{core,fetcher});
  const edges=w.files.flatMap(x=>x.imports);assert.ok(w.files.length>=Math.min(30,f.files.length));assert.ok(w.files.every(x=>x.path.startsWith(f.scope+'/')));
  assert.ok(edges.length>=10);
  if(name==='rust')assert.ok(w.regions.some(r=>r.name.startsWith('compiler/')));
  t.diagnostic(w.files.length+' core files, '+edges.length+' resolved links');
});

test('whole-area spread on a pinned VS Code cross-section preserves 150 actual import paths',async t=>{
  clearWorldCache();
  const fixture=load('vscode.spread'),{fetcher,read,trees}=transport(fixture,true);
  const w=await scanGitHub(fixture.repo,{core,fetcher}),byPath=new Set(w.files.map(r=>r.path));
  const districts=['base','editor','platform','workbench'];
  assert.equal(w.repo.commit,'19d8695c7850ce9de247e151530a3effdb22649f');
  assert.ok(fixture.files.length>600);
  assert.equal(w.files.length,80);
  assert.equal(new Set(read).size,80);assert.ok(trees.length<=LIMITS.trees);
  const counts=districts.map(d=>w.files.filter(r=>r.path.startsWith('src/vs/'+d+'/')).length);
  for(const n of counts)assert.ok(n>=4&&n<=20,'four recognizable districts, no area above 25%: '+counts);
  for(const d of districts){const district=w.regions.find(r=>r.name==='src/vs/'+d);assert.ok(district,'named core district: '+d);assert.equal(district.paths.length,counts[districts.indexOf(d)]);}
  assert.deepEqual(w.regions.flatMap(r=>r.paths).sort(),[...byPath].sort(),'all mapped files belong to exactly one district');
  for(const prefix of ['src/vs/base/common/observableInternal/','src/vs/editor/contrib/'])
    assert.ok(w.files.filter(r=>r.path.startsWith(prefix)).length<=20);
  const edges=w.files.flatMap(r=>r.imports.map(to=>{assert.ok(byPath.has(to));return r.path+' -> '+to}));
  assert.equal(new Set(edges).size,edges.length);
  assert.ok(edges.length>=150,edges.length+' observed import links');
  assert.ok(w.files.every(r=>!r.path.endsWith('.d.ts')));
  t.diagnostic(fixture.files.length+' projected upstream paths; '+counts.join('/')+' files by district; '+edges.length+' distinct links');
});

test('permuting the source tree keeps the same ranked paths and imports',async()=>{
  const fixture=load('vscode.spread'),worlds=[];
  for(const files of [fixture.files,[...fixture.files].reverse()]){
    clearWorldCache();
    const {fetcher}=transport({...fixture,files},true);
    worlds.push(await scanGitHub(fixture.repo,{core,fetcher}));
  }
  assert.deepEqual(worlds[0],worlds[1]);
});

test('late recorded source survey: visible pinned sample, strict pool and request budgets, stalled bodies stay omitted', {timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const fixture=load('vscode.spread'),net=transport(fixture,true),previews=[],started=[],pending=new Set();
  // v1.3.2 cold desktop receipt: repository 0.556→3.664, revision 3.667→4.509,
  // root 4.509→5.090, source tree 5.094→8.773 s. Apply its network durations
  // to this pinned *projection*. This is a deterministic replay, not live QA.
  const metadata=[3108,842,581,3679],stalled=new Set([1,4]),finished=Promise.withResolvers();
  let peak=0,cancelled=0,readyAt=0,previewAt=0;
  const fetcher=async(url,opts)=>{
    if(!url.startsWith('https://raw.')){
      assert.ok(metadata.length);t.mock.timers.tick(metadata.shift());
      return net.fetcher(url,opts);
    }
    const p=decodeURIComponent(new URL(url).pathname.split('/').slice(4).join('/')),i=started.length;
    started.push(p);pending.add(p);peak=Math.max(peak,pending.size);
    if(stalled.has(i))return new Response(new ReadableStream({cancel(){pending.delete(p);cancelled++;}}));
    const response=await net.fetcher(url,opts);pending.delete(p);return response;
  };
  const scan=scanGitHub(fixture.repo,{core,fetcher,preview:w=>{previewAt=Date.now();previews.push(w)},progress:(_message,d)=>{
    if(d.phase==='fetch'&&d.done===78)finished.resolve();
  }}).then(w=>{readyAt=Date.now();return w;});
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(241);
  await finished.promise;t.mock.timers.tick(310);
  await new Promise(resolve=>setImmediate(resolve));t.mock.timers.tick(151);
  const world=await scan;
  assert.deepEqual(metadata,[]);assert.equal(previews.length,1);assert.ok(previewAt<9000);assert.ok(readyAt<9500);
  assert.ok(previews[0].files.length>=8&&previews[0].files.length<world.files.length);
  assert.equal(previews[0].repo.commit,fixture.commit);assert.equal(previews[0].repo.truncated,true);
  assert.equal(world.files.length,78);assert.equal(new Set(started).size,80);
  assert.equal(cancelled,2);assert.ok(peak<=LIMITS.concurrency);assert.equal(pending.size,0);
  for(const i of stalled)assert.ok(!world.files.some(f=>f.path===started[i]));
  const paths=new Set(world.files.map(f=>f.path));
  for(const f of previews[0].files)assert.ok(paths.has(f.path));
  const links=world.files.flatMap(f=>f.imports);
  assert.ok(links.every(p=>paths.has(p))&&links.length>=150,`expected observed links: ${links.length}`);
  assert.match(world.warnings.join(' '),/time (budget|limit)/);
  t.diagnostic(`Virtual source preview ${previewAt} ms, final ${readyAt} ms; ${paths.size} files, ${links.length} links, ${started.length} raw attempts. Not a live-network benchmark.`);
});

for(const elapsed of [5000,8200])test('a cold wide read window respects its limit after '+elapsed+' ms',{timeout:5000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date']});
  const f=load('vscode.spread'),net=transport(f,true),first=Promise.withResolvers(),second=Promise.withResolvers();
  const initial=elapsed===5000?12:24;
  const resumeFirst=Promise.withResolvers(),resumeSecond=Promise.withResolvers();let active=0,peak=0,reads=0;
  const fetcher=async(url,opts)=>{
    if(!url.startsWith('https://raw.')){
      if(url.endsWith('?recursive=1'))t.mock.timers.tick(elapsed);
      return net.fetcher(url,opts);
    }
    const index=++reads;active++;peak=Math.max(peak,active);
    try{
      if(index<=initial){if(index===1)first.resolve();await resumeFirst.promise;}
      else if(index<=initial+24){if(index===initial+24)second.resolve();await resumeSecond.promise;}
      return await net.fetcher(url,opts);
    }finally{active--;}
  };
  const pending=scanGitHub(f.repo,{core,fetcher});
  await first.promise;await new Promise(resolve=>setImmediate(resolve));assert.equal(reads,initial);resumeFirst.resolve();
  await second.promise;assert.equal(peak,24);assert.equal(active,24);resumeSecond.resolve();
  const world=await pending;
  assert.equal(world.files.length,80);assert.equal(reads,80);assert.equal(peak,LIMITS.concurrency);
});

test('a late non-indexed tree leaves time to paint a verified, balanced partial map',{timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  const f=load('vscode.spread'),net=transport(f,true),waiting=Promise.withResolvers(),held=[];
  const started=Date.now();let reads=0;
  const fetcher=async(url,opts)=>{
    if(!url.startsWith('https://raw.')){
      if(url.endsWith('?recursive=1'))t.mock.timers.tick(8200);
      return net.fetcher(url,opts);
    }
    if(++reads<=40)return net.fetcher(url,opts);
    held.push(opts.signal);if(held.length===24)waiting.resolve();
    return new Promise(()=>{});
  };
  let ready=false;
  const pending=scanGitHub(f.repo,{core,fetcher}).then(world=>{ready=true;return world;});
  await waiting.promise;t.mock.timers.tick(400);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(ready,'the collector must leave space to render');
  const w=await pending;
  assert.equal(Date.now()-started,8600);
  assert.equal(held.length,24);assert.ok(held.every(signal=>signal.aborted));
  assert.ok(w.files.length>=16&&w.files.length<=40);
  for(const district of ['base','editor','platform','workbench']){
    const n=w.files.filter(row=>row.path.startsWith('src/vs/'+district+'/')).length;
    assert.ok(n>0&&n<=Math.floor(w.files.length/4));
  }
  assert.ok(w.files.every(row=>row.scanned_bytes!==0));
  assert.ok(w.files.some(row=>row.imports.length>0));
  assert.match(w.warnings.join(' '),/time budget/);
});

test('a streamed tree must finish before the first raw read or published preview', {timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date']});
  const f=load('vscode.spread'),net=transport(f,true),previews=[];
  const opened=Promise.withResolvers(),before=[],api='https://api.github.com/repos/'+f.repo,phases=[3108,842,581];
  let stream,payload,listingDone=false;
  const fetcher=async(url,opts)=>{
    if(url.startsWith(api)){
      const r=await net.fetcher(url,opts);
      if(!url.endsWith('?recursive=1')){t.mock.timers.tick(phases.shift());return r;}
      // Same cold envelope as the fully buffered replay, but allow the
      // response body to arrive after its observed first-byte point.
      t.mock.timers.tick(1461);payload=new Uint8Array(await r.arrayBuffer());
      return new Response(new ReadableStream({start(c){stream=c;opened.resolve();}}));
    }
    if(!listingDone){
      before.push(decodeURIComponent(new URL(url).pathname.split('/').slice(4).join('/')));
      assert.fail("raw request before tree validation");
    }
    return net.fetcher(url,opts);
  };
  const pending=scanGitHub(f.repo,{core,fetcher,preview:w=>{assert.equal(listingDone,true);previews.push(w)}});
  await opened.promise;
  for(let i=0;i<12;i++){
    stream.enqueue(payload.slice(Math.floor(payload.length*i/12),Math.floor(payload.length*(i+1)/12)));
    // Fully record the last 2.218 seconds of transport time; never pretend
    // a constructed response has the upstream tree or blob object ID.
    t.mock.timers.tick(i===11?183:185);await new Promise(r=>setImmediate(r));
    assert.deepEqual(before,[]);
  }
  assert.equal(previews.length,0);listingDone=true;stream.close();
  const world=await pending,paths=new Set(world.files.map(f=>f.path));
  assert.equal(new Set(net.read).size,net.read.length);assert.equal(world.files.length,80);
  assert.equal(net.read.length,80);assert.equal(before.length,0);assert.equal(world.repo.commit,f.commit);
  const links=world.files.flatMap(f=>f.imports);assert.ok(links.length>=150&&links.every(p=>paths.has(p)));
  assert.deepEqual(new Set(net.read.filter(p=>p.startsWith('src/vs/')&&p.split('/').length>3).map(p=>p.split('/')[2])),new Set(['base','editor','platform','workbench']));
  t.diagnostic(before.length+' reads before validation; '+world.files.length+' files, '+links.length+' source links.');
});

for(const stalled of [false,true])test('slow staged Go workspace '+(stalled?'stops at its bounded cutoff':'retains an independently bounded module listing'),{timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const f={repo:'example/workspace',commit:'a'.repeat(40),files:[]};
  function add(p,text){f.files.push([p,'',Buffer.byteLength(text)+1,[text]]);}
  add('go.mod','module example.org/workspace');add('go.work','go 1.24');
  const stage='staging/src/example.org';
  for(const name of ['api','apimachinery']){
    add(stage+'/'+name+'/go.mod','module example.org/'+name);
    for(let i=0;i<24;i++)add(stage+'/'+name+'/types/file'+i+'.go','package types');
  }
  for(const name of ['cmd','pkg'])for(let i=0;i<40;i++)add(name+'/area'+i+'/entry.go','package entry');
  const net=transport(f,true),root='https://api.github.com/repos/'+f.repo,
    treeId=p=>id('tree',Buffer.from(p)),awaiting=Promise.withResolvers(),release=Promise.withResolvers();
  let stagedRequests=0,aborted=0;
  const fetcher=async(url,opts)=>{
    if(url===root)t.mock.timers.tick(2600);
    else if(url.includes('/commits?'))t.mock.timers.tick(700);
    else if(url.endsWith(treeId('')))t.mock.timers.tick(700);
    else if([treeId('staging'),treeId('staging/src'),treeId(stage)].some(oid=>url.endsWith(oid)))t.mock.timers.tick(700);
    if([treeId(stage+'/api'),treeId(stage+'/apimachinery')].some(oid=>url.endsWith(oid+'?recursive=1'))){
      stagedRequests++;if(stagedRequests===2)awaiting.resolve();
      const stopped=Promise.withResolvers();
      const onAbort=()=>{aborted++;stopped.reject(opts.signal.reason);};
      if(opts.signal.aborted)onAbort();else opts.signal.addEventListener('abort',onAbort,{once:true});
      try{await Promise.race([release.promise,stopped.promise]);}finally{opts.signal.removeEventListener('abort',onAbort);}
    }
    const response=await net.fetcher(url,opts);
    if(url.startsWith(root))response.headers.set('x-ratelimit-remaining','60');
    return response;
  };
  const pending=scanGitHub(f.repo,{core,fetcher});
  await awaiting.promise;
  assert.equal(net.read.length,0,'hold every raw slot for the complete inventory');
  if(stalled){
    t.mock.timers.tick(2600);await assert.rejects(pending,/representative file tree/);
    assert.equal(aborted,2);assert.equal(net.read.length,0);release.resolve();return;
  }
  t.mock.timers.tick(800);await new Promise(r=>setImmediate(r));release.resolve();
  const world=await pending;
  assert.equal(stagedRequests,2);assert.equal(aborted,stalled?2:0,'only the bounded module cutoff can discard an already-started module lookup');
  assert.equal(world.files.some(x=>x.path.startsWith(stage+'/api/')),!stalled);
  assert.equal(world.files.some(x=>x.path.startsWith(stage+'/apimachinery/')),!stalled);
  assert.ok(net.trees.length<=LIMITS.trees&&net.read.length<=LIMITS.fetches);
});

for(const stalled of [false,true])test('cold pinned Go root manifest '+(stalled?'is omitted at its finite cap':'survives a slow initial TLS connection'),{timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const f={repo:'example/workspace',commit:'e'.repeat(40),files:[]};
  const add=(p,text)=>f.files.push([p,'',Buffer.byteLength(text)+1,[text]]);
  add('go.mod','module example.org/workspace');
  for(let i=0;i<40;i++)add('pkg/area'+i+'/entry.go','package entry');
  for(let i=0;i<40;i++)add('cmd/area'+i+'/main.go','package main\nimport "example.org/workspace/pkg/area'+i+'"\nfunc main(){entry.Run()}');
  const net=transport(f,true),root='https://api.github.com/repos/'+f.repo,held=Promise.withResolvers(),
    open=Promise.withResolvers();
  let aborted=0;
  const fetcher=async(url,opts)=>{
    if(url.startsWith('https://raw.')&&url.endsWith('/go.mod')){
      const stop=Promise.withResolvers(),onAbort=()=>{aborted++;stop.reject(opts.signal.reason);};
      opts.signal.addEventListener('abort',onAbort,{once:true});open.resolve();
      try{await Promise.race([held.promise,stop.promise]);}finally{opts.signal.removeEventListener('abort',onAbort);}
    }
    const result=await net.fetcher(url,opts);
    if(url.startsWith(root))result.headers.set('x-ratelimit-remaining','60');
    return result;
  };
  const pending=scanGitHub(f.repo,{core,fetcher});
  await open.promise;await new Promise(r=>setImmediate(r));
  t.mock.timers.tick(stalled?5100:4500);
  await new Promise(r=>setImmediate(r));held.resolve();
  const world=await pending;
  assert.equal(aborted,stalled?1:0);
  assert.equal(world.files.some(r=>r.path==='go.mod'),!stalled);
  assert.equal(world.files.some(r=>r.imports.length>0),!stalled);
  assert.ok(net.read.length<=LIMITS.fetches&&new Set(net.read).size===net.read.length);
});

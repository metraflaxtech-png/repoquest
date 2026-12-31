// Tree sizes are from the pinned source. Only the import/declaration facts
// needed for the survey are retained (record_imports.py projection); fixture
// object IDs below identify these padded projections, not upstream Git blobs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import {clearWorldCache,LIMITS,scanGitHub} from '../web/github.mjs';
import {browserReadPlan} from '../web/rank.mjs';
import * as core from '../web/scan.mjs';

const fixture=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/recorded-scans/kube.spread.json.gz',import.meta.url))));
const id=(kind,data)=>createHash('sha1').update(kind+' '+data.length+'\0').update(data).digest('hex');
const treeId=p=>id('tree',Buffer.from(p));
function deterministicDigests(t){
  // The request schedule is intentional; don't let the OS crypto worker
  // queue choose a different observation order. Still hash every blob.
  t.mock.method(globalThis.crypto.subtle,'digest',async(algorithm,bytes)=>{
    assert.equal(algorithm,'SHA-1');
    const digest=createHash('sha1').update(bytes).digest();
    return Uint8Array.from(digest).buffer;
  });
}
function recordedTree(){
  const sources=new Map(fixture.sources.map(([p,,src])=>[p,src])),blobs=new Map(),dirs=new Map([['',[]]]);
  for(const [p,size] of fixture.tree){
    const parts=p.split('/'),path=parts.pop();let parent='';
    for(const part of parts){
      const d=parent?parent+'/'+part:part;
      if(!dirs.has(d)){dirs.set(d,[]);dirs.get(parent).push({type:'tree',mode:'040000',path:part,sha:treeId(d)});}
      parent=d;
    }
    if(sources.has(p)){
      const bytes=Buffer.alloc(Math.min(size,LIMITS.perFile),32),projection=Buffer.from(sources.get(p)+'\n');
      assert.ok(projection.length<=bytes.length,p);projection.copy(bytes);blobs.set(p,bytes);
    }
    dirs.get(parent).push({type:'blob',mode:'100644',path,size,sha:id('blob',blobs.get(p)??Buffer.from(p))});
  }
  function list(d,deep,base=''){
    return dirs.get(d).flatMap(r=>{
      const row={...r,path:base+r.path};
      return deep&&r.type==='tree'?[row,...list(d?d+'/'+r.path:r.path,true,row.path+'/')]:[row];
    });
  }
  return {blobs,list,folders:new Map([...dirs.keys()].map(p=>[treeId(p),p]))};
}
function spread(paths){
  const counts=new Map();
  for(const p of paths){
    const [root,child]=p.split('/'),key=root==='staging'?root:root+'/'+child;
    counts.set(key,(counts.get(key)||0)+1);
  }
  for(const root of ['cmd','pkg','staging'])assert.ok(paths.some(p=>p.startsWith(root+'/')),root);
  for(const [area,n] of counts)assert.ok(n*4<=paths.length,area+' '+n+'/'+paths.length);
  return counts.get('staging');
}

for(const loss of [false,true])test('pinned Go workspace spread '+(loss?'after one stalled file':'through the full survey'),{timeout:15000},async t=>{
  clearWorldCache();deterministicDigests(t);t.mock.timers.enable({apis:['Date','setTimeout']});
  const {blobs,list,folders}=recordedTree(),sizes=new Map(fixture.tree);
  const api='https://api.github.com/repos/'+fixture.repo,raw='https://raw.githubusercontent.com/'+fixture.repo+'/'+fixture.commit+'/';
  const json=value=>Response.json(value,{headers:{'x-ratelimit-remaining':'40'}});
  const gate=Promise.withResolvers(),reads=[];let trees=0,early=0,stalled=null,bytes=0;
  async function fetcher(url,opts){
    if(url===api){
      // A slow metadata response switches the survey to the wider pool.
      if(loss)t.mock.timers.tick(6600);
      return json({name:'kubernetes',private:false,default_branch:'master',size:300000});
    }
    if(url.startsWith(api+'/commits?'))return json([{sha:fixture.commit,commit:{tree:{sha:treeId('')}}}]);
    if(url.startsWith(api+'/git/trees/')){
      const [sha,query]=url.slice((api+'/git/trees/').length).split('?'),folder=folders.get(sha);
      trees++;assert.notEqual(folder,undefined);
      return json({sha,tree:list(folder,!!query),truncated:false});
    }
    assert.ok(url.startsWith(raw));const p=decodeURIComponent(url.slice(raw.length));
    reads.push(p);const b=blobs.get(p);
    if(!b)throw Error('Missing source projection: '+p);
    bytes+=b.length;
    if(loss&&reads.length===LIMITS.fetches)setImmediate(()=>t.mock.timers.tick(241));
    if(loss&&!stalled&&reads.length>=75&&!p.startsWith('staging/')){
      stalled=p;return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
    }
    await gate.promise;
    return opts.headers.Range?new Response(b,{status:206,headers:{'Content-Range':'bytes 0-'+(b.length-1)+'/'+sizes.get(p)}}):new Response(b);
  }
  const progress=(_,event)=>{
    if(event.phase!=='fetch')return;
    if(!event.done){early=reads.length;gate.resolve();}
    if(stalled&&event.done===LIMITS.fetches-1)t.mock.timers.tick(LIMITS.fileTimeout+1);
  };
  const w=await scanGitHub(fixture.repo,{core,fetcher,progress});
  assert.equal(w.repo.commit,fixture.commit);assert.ok(fixture.license.includes('Apache License'));
  const listed=fixture.tree.filter(([p])=>!loss||!p.startsWith('staging/src/k8s.io/api/'));
  assert.equal(w.repo.total_files,listed.length);assert.ok(trees<=LIMITS.trees&&bytes<=LIMITS.bytes);
  assert.ok(early>1&&early<=LIMITS.concurrency);assert.equal(reads.length,80);assert.equal(new Set(reads).size,80);
  const paths=w.files.map(f=>f.path),links=w.files.flatMap(f=>f.imports),staging=spread(paths);
  if(loss){
    assert.ok(stalled&&!paths.includes(stalled));assert.ok(paths.length<79);
    assert.match(w.warnings.join(' '),/file time limit/);
  }else assert.equal(paths.length,80);
  assert.ok(links.length>=120&&links.every(p=>paths.includes(p)),links.length+' local import links');
  t.diagnostic(paths.length+' files, '+staging+' staged, '+links.length+' source links.');
});

test('losses can require more than one quarter recalculation',()=>{
  const paths=['go.mod'];
  for(let i=0;i<20;i++){
    paths.push('staging/src/example.org/'+(i%2)+'/a'+i+'.go','pkg/run/a'+i+'.go','pkg/api/a'+i+'.go');
    if(i<19)paths.push('cmd/server/a'+i+'.go');
  }
  const plan=browserReadPlan(paths,'workspace',80,()=>true,paths);
  const kept=paths.filter(p=>!/^cmd\/server\/a1[5-8]\./.test(p)),records=new Map(kept.map(p=>[p,Buffer.alloc(1)]));
  const sample=plan.balance(records,new Set(kept));
  assert.equal(records.size,76);assert.equal(sample.size,64);assert.equal(spread([...sample.keys()]),16);
});

test('a manifest or tiny fourth area must not collapse a sparse workspace',()=>{
  const blocked=Array.from({length:25},(_,i)=>'pkg/blocked/entry'+i+'.go');
  for(const extra of [[],['go.work'],['go.work','pkg/small/util.go'],blocked]){
    const paths=['go.mod',...extra];
    for(let i=0;i<37;i++)for(const dir of ['cmd/srv','pkg/lib','staging/src/example.org/api'])paths.push(dir+'/file'+i+'.go');
    const plan=browserReadPlan(paths,'workspace',80,p=>!p.startsWith('pkg/blocked/')),picked=plan.planBatch(80);
    assert.equal(picked.length,80);
    const records=new Map(picked.map(p=>[p,Buffer.from('package test')]));
    const sample=plan.balance(records,new Set(picked));
    assert.equal(sample.size,80);assert.equal(picked.filter(p=>p.startsWith('staging/')).length,20);
    for(const family of ['cmd','pkg'])assert.ok(picked.filter(p=>p.startsWith(family+'/')).length>=25);
  }
});

test('byte exhaustion preserves complete quarters of verified files',async()=>{
  const manifest=Buffer.from('module example.org/service\n'),code=Buffer.from('package example\nfunc Run() {}\n');
  const file=(path,b)=>({path,size:b.length,mode:'100644',type:'blob',sha:id('blob',b)});
  const tree=[file('go.mod',manifest)],sha=treeId('');
  for(const dir of ['cmd/srv','pkg/auth','pkg/lib','staging/src/example.org/api']){
    for(let i=0;i<40;i++)tree.push(file(dir+'/file'+i+'.go',code));
  }
  const fetcher=async url=>{
    if(url.endsWith('/repos/example/service'))return Response.json({name:'service',private:false,default_branch:'main',size:1000});
    if(url.includes('/commits?'))return Response.json([{sha:'a'.repeat(40),commit:{tree:{sha}}}]);
    if(url.includes('/git/trees/'))return Response.json({sha,tree,truncated:false});
    return new Response(url.endsWith('/go.mod')?manifest:code);
  };
  for(const reads of [79,78,77,76]){
    const bytes=manifest.length+reads*code.length;
    const w=await scanGitHub('example/service',{core,fetcher,limits:{bytes}});
    spread(w.files.map(f=>f.path));
    assert.equal(w.files.length,reads===79?80:77,'keep all four complete shares and the module');
  }
});


// Include a cold connection that used the usual tree window before the
// root even arrived. The hard deadline still leaves time for all three areas.
for(const rootAt of [6800,11400])test('verified command and package reads overlap a mirrored-module tree at '+rootAt+'ms',{timeout:15000},async t=>{
  clearWorldCache();deterministicDigests(t);t.mock.timers.enable({apis:['Date','setTimeout']});
  const {blobs,list,folders}=recordedTree(),sizes=new Map(fixture.tree);
  const api='https://api.github.com/repos/'+fixture.repo,raw='https://raw.githubusercontent.com/'+fixture.repo+'/'+fixture.commit+'/';
  const json=value=>Response.json(value,{headers:{'x-ratelimit-remaining':'40'}});
  const atCmd=Promise.withResolvers(),pkgReadGate=Promise.withResolvers(),mirrorGate=Promise.withResolvers();
  const reads=[],trees=[];let pkgListed=false,mirrorHeld=true,overlap=0,bytes=0,ranked=false;
  async function fetcher(url,opts){
    if(url===api){t.mock.timers.tick(rootAt);return json({name:'kubernetes',private:false,default_branch:'master',size:300000});}
    if(url.startsWith(api+'/commits?'))return json([{sha:fixture.commit,commit:{tree:{sha:treeId('')}}}]);
    if(url.startsWith(api+'/git/trees/')){
      const [sha,query]=url.slice((api+'/git/trees/').length).split('?'),folder=folders.get(sha);
      assert.notEqual(folder,undefined);trees.push(folder);
      if(folder==='pkg'){await pkgReadGate.promise;pkgListed=true;}
      if(folder==='staging/src/k8s.io'){
        await atCmd.promise;
        // Wait for the primary pool, not an artificially accelerated clock.
        await mirrorGate.promise;mirrorHeld=false;
      }
      return json({sha,tree:list(folder,!!query),truncated:false});
    }
    assert.ok(url.startsWith(raw));const p=decodeURIComponent(url.slice(raw.length)),b=blobs.get(p);
    assert.ok(b,'Missing source projection: '+p);
    reads.push(p);bytes+=b.length;
    if(!pkgListed&&p.startsWith('cmd/')){atCmd.resolve();pkgReadGate.resolve();}
    if(mirrorHeld&&p.startsWith('pkg/')){overlap++;if(overlap>=19)mirrorGate.resolve();}
    // Give the promise pool one I/O turn per completed file.
    await new Promise(resolve=>setImmediate(resolve));
    return opts.headers.Range?new Response(b,{status:206,headers:{'Content-Range':'bytes 0-'+(b.length-1)+'/'+sizes.get(p)}}):new Response(b);
  }
  const progress=(_,event)=>{if(event.phase==='rank')ranked=true;};
  const world=await scanGitHub(fixture.repo,{core,fetcher,progress});
  assert.ok(ranked&&overlap>=19);
  assert.ok(trees.includes('staging/src/k8s.io/apimachinery'));
  assert.ok(!trees.includes('staging/src/k8s.io/api'),'late mirror lookup uses the independently pinned shared schema module');
  assert.ok(reads.length<=LIMITS.fetches&&new Set(reads).size===reads.length&&bytes<=LIMITS.bytes);
  assert.equal(world.files.length,80);
  const paths=world.files.map(f=>f.path),links=world.files.flatMap(f=>f.imports);
  spread(paths);assert.ok(links.length>=120&&links.every(p=>paths.includes(p)));
  t.diagnostic(overlap+' overlapping package reads, '+world.files.length+' files, '+links.length+' source links.');
});

test('local replacement hints nominate listed Go sources but never substitute an unverified manifest',()=>{
  const main='cmd/app/main.go',manifest='staging/src/example.org/schema/go.mod',
    definition='staging/src/example.org/schema/types/types.go',other='pkg/lib/entry.go';
  const root='module demo.example/app\nrequire example.org/schema v1.0.0\nreplace example.org/schema => ./staging/src/example.org/schema\n';
  const app='package main\nimport "example.org/schema/types"\nfunc main(){ types.Visit() }\n';
  const body='package types\nfunc Visit() {}\n';
  const paths=['go.mod',main,other,manifest,definition,...Array.from({length:40},(_,i)=>'pkg/lib/worker'+i+'.go')];
  const planner=browserReadPlan(paths,'fixture',80,()=>true,['go.mod',main,other],()=>1024,
    new Set(['cmd','pkg','staging']),true);
  planner.observeText('go.mod',root);planner.observeText(main,app);
  assert.equal(planner.planBatch(1)[0],manifest);
  // The nested module text hasn't returned; literal replacement metadata
  // nevertheless nominates this listed declaration to be read next.
  assert.ok(planner.planBatch(5).includes(definition));
  const base=Object.fromEntries([['go.mod',root],[main,app],[definition,body],[other,'package lib\n']]
    .map(([p,txt])=>[p,Buffer.from(txt)]));
  for(const child of [null,'module elsewhere.example/schema\n','module example.org/schema\n']){
    const records={...base};if(child)records[manifest]=Buffer.from(child);
    const world=core.scan(records,{name:'fixture',knownPaths:new Set(paths)}); // Final graph.
    assert.deepEqual(world.files.find(r=>r.path===main).imports,child?.includes('module example.org/schema')?[definition]:[]);
  }
});

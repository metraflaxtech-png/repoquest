// Replay complete source scopes through the actual browser planner. The scheduler
// controls response order, not which files to read or which imports to count.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import {LIMITS} from '../web/github.mjs';
import {browserReadPlan} from '../web/rank.mjs';
import {eligible,readText,scan} from '../web/scan.mjs';

const original=process.env.REPOQUEST_LAYOUT_SOURCES;
function replay(fixture,files,seed,staggered,sourceRoot){
  const name=fixture.repo.split('/')[1],tree=new Map(files.map(row=>[row[0],row]));
  const records=new Map(),fileSizes=new Map(),partialFiles=new Set(),pending=[];
  const size=p=>tree.get(p)[2],cost=p=>Math.min(size(p),LIMITS.perFile);
  let bytes=cost(seed),clock=0,state=31;
  const plan=browserReadPlan(tree.keys(),name,LIMITS.files,p=>bytes+cost(p)<=LIMITS.bytes,seed,size);
  function accept(p){
    assert.ok(eligible(p)&&!records.has(p));
    const [,oid,length,refs]=tree.get(p);assert.match(oid,/^[a-f0-9]{40}$/);
    let data;
    if(sourceRoot){
      const blob=readFileSync(join(sourceRoot,name,p));
      assert.equal(blob.length,length);
      assert.equal(createHash('sha1').update('blob '+length+'\0').update(blob).digest('hex'),oid,p);
      data=blob.subarray(0,cost(p));
    }else{
      // Keep the real read cost. Trailing padding is not a module reference.
      data=Buffer.alloc(cost(p),32);
      const projected=Buffer.from(refs);assert.ok(projected.length<=data.length,p);
      projected.copy(data);
      if(projected.length<data.length)data[projected.length]=10;
    }
    if(length>data.length)partialFiles.add(p);
    records.set(p,data);fileSizes.set(p,length);
    plan.observeText(p,readText(data,partialFiles.has(p)));
  }
  accept(seed);
  while(records.size<LIMITS.files){
    // First survey window: 12 slots. Late responses free slots individually
    // and the public transport can widen to 24 after eight source reads.
    const width=staggered&&records.size>=8?LIMITS.concurrency:12;
    let room=Math.min(width,LIMITS.fetches-records.size)-pending.length;
    while(room>0){
      const batch=plan.planBatch(room);if(!batch.length)break;
      for(const p of batch){
        if(bytes+cost(p)>LIMITS.bytes){plan.reject(p);continue}
        bytes+=cost(p);room--;
        state=(1664525*state+1013904223)>>>0;
        pending.push({p,at:clock+200+state%1000});
      }
    }
    assert.ok(pending.length,'survey exhausted before the file limit');
    if(staggered){
      pending.sort((a,b)=>a.at-b.at);
      const first=pending.shift();clock=first.at;accept(first.p);
    }else for(const {p} of pending.splice(0))accept(p);
  }
  assert.ok(bytes<=LIMITS.bytes);
  return scan(records,{name,commit:fixture.commit,maxFiles:LIMITS.files,maxBytes:LIMITS.bytes,
    perFile:LIMITS.perFile,fileSizes,partialFiles,knownPaths:tree.keys()});
}

for(const [name,seed,floor] of [['linux','Makefile',270],['rust','Cargo.toml',163],['django','pyproject.toml',283]]){
  test('source spread and distinct import floor: '+name,t=>{
    const f=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/recorded-scans/'+name+'.layout.json.gz',import.meta.url))));
    assert.equal(f.repo.split('/')[1],name);assert.match(f.commit,/^[a-f0-9]{40}$/);assert.ok(f.license.length>100);
    const cases=[['waves',f.files,false],['catch-up',[...f.files].reverse(),true]];
    if(name==='linux'){
      cases.push(['without net/core',f.files.filter(([p])=>!p.startsWith('net/core/')),true]);
      cases.push(['core envelopes only',f.files.filter(([p])=>/^(init|kernel|mm|fs|net|include)\/[^/]+$|^include\/linux\//.test(p)||p===seed),true]);
    }
    for(const [label,files,staggered] of cases){
      const w=replay(f,files,seed,staggered),paths=new Set(w.files.map(r=>r.path));
      assert.equal(paths.size,80);
      if(original){
        const links=w=>w.files.map(({path,imports})=>[path,imports]);
        assert.deepEqual(links(replay(f,files,seed,staggered,original)),links(w),'original blobs and projection differ');
      }
      const areas=new Map(),edges=new Set();
      for(const {path,imports} of w.files){
        const area=path.split('/').slice(0,-1).slice(0,name==='linux'?1:2).join('/')||'.';
        areas.set(area,(areas.get(area)||0)+1);
        for(const target of imports){
          assert.ok(paths.has(target));
          if(target!==path)edges.add(path+' -> '+target);
        }
      }
      assert.ok(Math.max(...areas.values())<=20,'one source area dominates');
      if(name==='linux')for(const area of ['kernel','mm','init','fs','net','include'])assert.ok(areas.has(area),area);
      if(name==='rust')for(const family of ['compiler','library'])assert.ok([...areas.keys()].filter(k=>k.startsWith(family+'/')).length>=2);
      if(name==='django')assert.ok([...areas.keys()].filter(k=>k.startsWith('django/')).length>=12);
      assert.ok(edges.size>=floor,label+': '+edges.size+' links < '+floor);
      t.diagnostic(label+': '+files.length+' paths, '+edges.size+' distinct non-self import links');
    }
  });
}

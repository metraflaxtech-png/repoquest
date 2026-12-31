import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {decodeSurvey} from './survey.mjs';
import {surveys} from './surveys/manifest.mjs';
import {clusterScores} from './surveys/clusters.mjs';
import {browserReadPlan,isSupportPath} from './rank.mjs';
import {scan} from './scan.mjs';

test('connected candidates respect a shared sibling budget independent of graph order',()=>{
  const graph=new Map(),areas=new Map();
  for(const dir of ['left','middle','right','upper','lower']){
    const paths=Array.from({length:30},(_,i)=>dir+'/'+i+'.ts');
    for(const p of paths){
      areas.set(p,dir);
      graph.set(p,paths.filter(q=>q!==p));
    }
  }
  graph.set('empty.js',[]);
  const weights=clusterScores(graph,areas);
  assert.deepEqual([...weights],[...clusterScores(new Map([...graph].reverse()),areas)]);
  assert.ok(!weights.has('empty.js'));
  const chosen=[...weights].filter(([,weight])=>weight>=145);
  assert.equal(chosen.length,80);
  const counts=new Map();
  for(const [path] of chosen){
    const key=areas.get(path);
    counts.set(key,(counts.get(key)||0)+1);
  }
  assert.ok(Math.max(...counts.values())<=20);
});

test('a sealed inventory alone can resolve a balanced implementation graph',async t=>{
  for(const pin of surveys){
    const pack=readFileSync(new URL('./surveys/'+pin.commit+'.json.gz',import.meta.url));
    const index=await decodeSurvey(new Response(pack),pin);
    const sizes=new Map(index.entries.map(e=>[e.path,e.size]));
    const name=pin.repository.split('/')[1];
    const plan=browserReadPlan(sizes.keys(),name,80,()=>true,null,p=>sizes.get(p),
      new Set(index.layout),false,{hints:index.hints});
    const paths=plan.planBatch(80);
    assert.equal(paths.length,80,pin.repository);
    assert.ok(paths.filter(isSupportPath).length<=8,pin.repository);
    const sample=new Map(paths.map(p=>[p,null]));
    const world=scan(plan.balance(sample,new Set(paths)),{name,commit:pin.commit,
      maxFiles:80,fileSizes:sizes,indexedFacts:index.sourceFacts,knownPaths:index.knownPaths});
    assert.equal(world.files.length,80,pin.repository);
    const folders=new Map(),mapped=new Set(world.files.map(f=>f.path));
    let count=0;
    for(const f of world.files){
      const dir=plan.areaOf(f.path);
      folders.set(dir,1+(folders.get(dir)||0));
      assert.equal(f.symbols.length,0);
      assert.ok(!f.summary&&!f.exports);
      assert.equal(f.imports.length,new Set(f.imports).size);
      for(const q of f.imports){assert.ok(mapped.has(q));if(q!==f.path)count++}
    }
    assert.ok(Math.max(...folders.values())<=20,pin.repository);
    assert.ok(count>=100,pin.repository);
    t.diagnostic(pin.repository+': '+count+' resolved imports');
  }
});

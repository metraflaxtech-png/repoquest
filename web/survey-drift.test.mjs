import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as core from './scan.mjs';
import { scanGitHub, clearWorldCache, LIMITS } from './github.mjs';
import { browserReadPlan } from './rank.mjs';
import { scanReadout } from './repository.mjs';
import { decodeSurvey, surveyProof } from './survey.mjs';
import { surveys } from './surveys/manifest.mjs';

const pin=surveys.find(p=>p.repository==='vercel/next.js');
const revision=(sha,tree,base)=>({sha,commit:{tree:{sha:tree}},parents:base?[{sha:base}]:[]});
const indexed=revision(pin.commit,pin.tree);
const live=revision('8'.repeat(40),'7'.repeat(40),pin.commit);
const compare=files=>({
  base_commit:indexed,merge_base_commit:indexed,status:'ahead',behind_by:0,
  ahead_by:1,total_commits:1,commits:[live],files
});
const modified=filename=>({filename,status:'modified',sha:'e'.repeat(40)});
const read=()=>decodeSurvey(new Response(readFileSync(
  new URL('./surveys/'+pin.commit+'.json.gz',import.meta.url))),pin);

// Exercise the public scanner with genuine, digest-verified source observations.
// Even with all extra body reads stalled, both maps must resolve their own links.
test('a moved upstream commit retains all 80 files and at least 80% of indexed links',async t=>{
  const index=await read();
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const api='https://api.github.com/repos/'+pin.repository;
  const headers={'x-ratelimit-remaining':'40'};
  const json=data=>Response.json(data,{headers});
  const survey=options=>surveyProof(options,()=>index);
  const run=async(head,comparison,expected)=>{
    clearWorldCache();
    const reads=[],requests=[],ready=Promise.withResolvers();
    const fetcher=async(url,{signal})=>{
      if(url.startsWith('https://raw.githubusercontent.com/')){
        reads.push({url,signal});
        if(reads.length===12)ready.resolve();
        return new Promise(()=>{});
      }
      requests.push(url);
      if(url===api)return json({private:false,full_name:pin.repository,name:pin.repository.split('/')[1],
        default_branch:'main',size:300000,language:'JavaScript'});
      if(url===api+'/commits?sha=main&per_page=1')return json([head]);
      if(url===api+'/commits?sha='+pin.commit+'&per_page=1')return json([indexed]);
      if(url.startsWith(api+'/compare/'+pin.commit+'...'+live.sha+'?'))
        return comparison?json(comparison):new Response(null,{status:404});
      throw Error('Unexpected API request: '+url);
    };
    const start=Date.now()-6000;
    const pending=scanGitHub(pin.repository,{core,fetcher,survey,startedAt:start});
    await Promise.race([ready.promise,pending]);
    t.mock.timers.tick(LIMITS.timeout-6000);
    const world=await pending;
    assert.ok(requests.length<=4);
    assert.ok(reads.length>0&&reads.every(r=>r.signal.aborted&&r.url.startsWith(
      'https://raw.githubusercontent.com/'+pin.repository+'/'+expected.sha+'/')));
    assert.equal(world.repo.commit,expected.sha);
    assert.equal(world.repo.github.repository,pin.repository);
    assert.equal(world.files.length,80);
    assert.equal(world.warnings.some(w=>w.includes(pin.commit.slice(0,8))&&w.includes(live.sha.slice(0,8))),
      expected!==head);
    const readout=scanReadout(world);
    assert.equal(readout.summary,'80 mapped files.'+(expected!==head?' Showing an earlier confirmed revision.':''));
    assert.ok(readout.details.startsWith(expected.sha.slice(0,8)));
    assert.ok(readout.details.includes('No history in browser scans.'));
    return world;
  };
  const original=await run(indexed,null,indexed);
  const links=w=>new Set(w.files.flatMap(f=>f.imports.map(target=>f.path+'\t'+target)));
  const before=links(original);
  assert.ok(before.size>0);
  const changes=index.entries.slice(0,250).map(row=>modified(row.path));
  for(const [comparison,expected] of [
    [compare([modified('docs/guide.md')]),live],
    [compare(changes),indexed],
    [{...compare([modified('guide.md')]),files_truncated:true},indexed],
    [null,indexed],
  ]){
    const world=await run(live,comparison,expected);
    const retained=[...links(world)].filter(edge=>before.has(edge)).length;
    assert.ok(retained>=before.size*.8,retained+' of '+before.size+' links retained');
    assert.deepEqual(world.repo.extension_bytes,original.repo.extension_bytes);
    t.diagnostic(retained+'/'+before.size+' indexed links; revision '+world.repo.commit.slice(0,8));
  }
});

test('a stale pack cannot substitute for explicit branch, commit or folder requests',async()=>{
  const index=await read(),survey=options=>surveyProof(options,()=>index);
  const api='https://api.github.com/repos/'+pin.repository;
  const reply=payload=>Response.json(payload,{headers:{'x-ratelimit-remaining':'42'}});
  const requests=[];
  const fetcher=async url=>{
    requests.push(url);
    if(url===api)return reply({private:false,full_name:pin.repository,name:pin.repository.split('/')[1],
      default_branch:'main',size:300000});
    if(url.startsWith(api+'/commits?'))return reply([live]);
    if(url.startsWith(api+'/compare/'))return reply(compare([modified('package.json')]));
    if(url===api+'/git/trees/'+live.commit.tree.sha)return new Response(null,{status:404});
    throw Error('Unexpected URL: '+url);
  };
  for(const scope of [{ref:'main'},{revision:live.sha},{path:'packages'}]){
    clearWorldCache();requests.length=0;
    await assert.rejects(scanGitHub(pin.repository,{core,fetcher,survey,...scope}),/revision not found/);
    assert.equal(requests.at(-1),api+'/git/trees/'+live.commit.tree.sha);
  }
});

test('fallback needs a canonical identity, a current public commit proof and an intact pack',async()=>{
  const index=await read();
  const options={commit:live.sha,rootTree:live.commit.tree.sha,repository:pin.repository,
    compare:()=>null,confirmSnapshot:()=>indexed};
  const load=()=>index;
  assert.equal(await surveyProof({...options,repository:'alias/name'},load),null);
  assert.equal(await surveyProof({...options,confirmSnapshot:()=>live},load),null);
  assert.equal(await surveyProof({...options,confirmSnapshot:()=>revision(pin.commit,live.commit.tree.sha)},load),null);
  assert.equal(await surveyProof({...options,signal:AbortSignal.abort()},load),null);
  assert.equal(await surveyProof(options,()=>null),null);
  const denied=Error('GitHub refused this request.');
  await assert.rejects(surveyProof({...options,confirmSnapshot:()=>Promise.reject(denied)},load),e=>e===denied);
  const result=await surveyProof(options,load);
  assert.equal(result.snapshotCommit,pin.commit);
  assert.deepEqual(result.entries,index.entries);
});

test('a small source edit uses only the verified changed body, re-ranks at HEAD and never re-fetches it',async t=>{
  const index=await read(),api='https://api.github.com/repos/'+pin.repository;
  // Select a real, reachable candidate; keep its actual import statements,
  // change the symbols and line counts, and give the edit its own Git ID.
  const sizes=new Map(index.entries.map(e=>[e.path,e.size]));
  const plan=browserReadPlan([...sizes.keys()].sort(core.compare),pin.repository.split('/')[1],
    80,()=>true,null,p=>sizes.get(p),new Set(index.layout),false,{hints:index.hints});
  const path=plan.planBatch(80).find(p=>p.split('/').length<=6&&/\.tsx?$/.test(p)&&
    sizes.get(p)<60000&&sizes.get(p)>Buffer.byteLength(index.sourceFacts.get(p).source)+64);
  assert.ok(path);
  const edit=index.sourceFacts.get(path).source+'\nexport function changedBody() {}\n';
  const source=edit+' '.repeat(sizes.get(path)-Buffer.byteLength(edit));
  const body=Buffer.from(source),sha=createHash('sha1').update('blob '+body.length+'\0').update(body).digest('hex');
  const parts=path.split('/'),diff=compare([{filename:path,status:'modified',sha}]);
  const json=value=>Response.json(value,{headers:{'x-ratelimit-remaining':'50'}});
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  for(const mode of ['100644','120000']){
    clearWorldCache();
    const trees=new Map(),reads=[],waiting=Promise.withResolvers();
    let current=live.commit.tree.sha,overlay;
    for(const [i,part] of parts.entries()){
      const leaf=i===parts.length-1,next=leaf?sha:String(i+1).repeat(40);
      const row=leaf?{type:'blob',mode,size:body.length}:{type:'tree',mode:'040000'};
      trees.set(api+'/git/trees/'+current,{sha:current,truncated:false,tree:[{...row,path:part,sha:next}]});
      current=next;
    }
    const survey=async options=>overlay=await surveyProof(options,()=>index);
    const fetcher=async url=>{
      if(url===api)return json({private:false,full_name:pin.repository,name:pin.repository.split('/')[1],
        default_branch:'main',size:300000});
      if(url.startsWith(api+'/commits?'))return json([live]);
      if(url.startsWith(api+'/compare/'))return json(diff);
      if(trees.has(url))return json(trees.get(url));
      if(url.startsWith('https://raw.')){
        reads.push(url);
        if(url.endsWith('/'+live.sha+'/'+path))return new Response(body);
        if(reads.length>=12)waiting.resolve();
        return new Promise(()=>{});
      }
      throw Error('Unrecognized URL '+url);
    };
    const scan=scanGitHub(pin.repository,{core,fetcher,survey,startedAt:Date.now()-6000});
    await Promise.race([waiting.promise,scan]);
    t.mock.timers.tick(3000);
    const world=await scan;
    assert.equal(world.files.length,80);
    if(mode==='100644'){
      assert.equal(world.repo.commit,live.sha);
      assert.equal(reads.filter(url=>url.endsWith('/'+path)).length,1);
      assert.ok(world.files.find(f=>f.path===path)?.symbols.some(s=>s.name==='changedBody'));
      assert.equal(overlay.sourceFacts.get(path).source,source);
      assert.equal(overlay.entries.find(e=>e.path===path).sha,sha);
      assert.notEqual(index.sourceFacts.get(path).source,source);
    }else{
      assert.equal(world.repo.commit,pin.commit);
      assert.ok(reads.every(url=>url.includes('/'+pin.commit+'/')));
    }
  }
});

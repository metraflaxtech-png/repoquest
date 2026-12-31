import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { decodeSurvey, indexedSurvey, unchangedSurvey, surveyProof } from './survey.mjs';
import { surveys } from './surveys/manifest.mjs';
import { rankSourceFacts } from './surveys/rank.mjs';
import { ImportRoots, dirname } from './import-roots.mjs';

const dir=new URL('./surveys/',import.meta.url);
const read=pin=>readFileSync(new URL(pin.commit+'.json.gz',dir));
const sha=data=>createHash('sha256').update(data).digest('hex');
const pins=JSON.parse(readFileSync(new URL('pins.json',dir)));

test('every public survey is a bounded, revision-bound inventory, not a world',async()=>{
  assert.ok(surveys.length>0);
  assert.deepEqual(readdirSync(dir).filter(f=>f.endsWith('.json.gz')).sort(),
    surveys.map(p=>p.commit+'.json.gz').sort());
  assert.deepEqual(surveys.map(p=>p.commit).sort(),pins.map(p=>p.commit).sort());
  for(const pin of surveys){
    const provenance=pins.find(p=>p.commit===pin.commit);
    assert.match(pin.commit,/^[a-f0-9]{40}$/);
    assert.equal(provenance.tree,pin.tree);
    assert.equal(provenance.repository,pin.repository);
    assert.match(provenance.archive,/^[a-f0-9]{64}$/);
    const packed=read(pin),plain=gunzipSync(packed);
    assert.ok(packed.length<=120*1024&&plain.length<=1024*1024);
    assert.equal(sha(packed),pin.digest);
    assert.equal(sha(plain),pin.decoded);
    assert.deepEqual(Object.keys(JSON.parse(plain)).sort(),['commit','files','other','totalFiles','tree','version']);
    const index=await decodeSurvey(new Response(packed),pin);
    assert.ok(index&&index.entries.length>=160);
    assert.equal(index.entries.length,index.hints.size);
    assert.equal(index.hints.size,index.sourceFacts.size);
    assert.ok(index.knownPaths.size>=index.entries.length);
    for(const {path} of index.entries){
      assert.ok(index.knownPaths.has(path));
      assert.deepEqual(Object.keys(index.sourceFacts.get(path)).sort(),['lines','scannedBytes','source','todos']);
    }
    // A static server can serve the very same bytes with Content-Encoding.
    assert.deepEqual(await decodeSurvey(new Response(plain),pin),index);
  }
});

test('no revision fallback on stale, refused, tampered or cancelled index reads',async t=>{
  const pin=surveys[0],other='0'.repeat(40),packed=read(pin);
  let requests=0;
  t.mock.method(globalThis,'fetch',()=>{requests++;throw Error('unexpected fetch')});
  for(const [commit,rootTree] of [[other,pin.tree],[pin.commit,other]]){
    assert.equal(await indexedSurvey({commit,rootTree}),null);
  }
  assert.equal(await indexedSurvey({commit:pin.commit,rootTree:pin.tree,signal:AbortSignal.abort()}),null);
  assert.equal(requests,0);
  assert.equal(await decodeSurvey(new Response(null,{status:403}),pin),null);
  assert.equal(await decodeSurvey(new Response(packed),{...pin,commit:other}),null);
  assert.equal(await decodeSurvey(new Response(packed),{...pin,tree:other}),null);
  packed[packed.length-1]^=1;
  assert.equal(await decodeSurvey(new Response(packed),pin),null);
});

test('reject unsafe paths, duplicate files, bad object data, and impossible source counts',async()=>{
  const pin=surveys[0],original=gunzipSync(read(pin));
  for(const mutate of [
    d=>d.files[0][0]='../secret.py',
    d=>d.files.push(d.files[0]),
    d=>d.files[0][1]='not a Git ID',
    d=>d.files[0][3]='120000',
    d=>d.files[0][4]=d.files[0][2]+1,
    d=>d.files[0][5]=d.files[0][4]+1,
    d=>d.files[0][6]=-1,
    d=>d.files[0][7]='\0',
    d=>d.files[0][8]=256,
    d=>d.other.push(d.files[0][0]),
  ]){
    const d=JSON.parse(original);mutate(d);
    const packed=gzipSync(JSON.stringify(d));
    assert.equal(await decodeSurvey(new Response(packed),{...pin,digest:sha(packed)}),null);
  }
  const huge=gzipSync(Buffer.alloc(1024*1024+1));
  await assert.rejects(decodeSurvey(new Response(huge),{...pin,digest:sha(huge)}),/Oversized/);
});

test('neighborhood ranks follow actual syntax, not repository identity or listing order',()=>{
  const rows=[];
  for(const folder of ['orange','blue','green','red']){
    for(let i=0;i<24;i++){
      const next=(i+1)%24;
      rows.push([folder+'/'+i+'.ts','import "./'+next+'.js";\nimport "./0.js";']);
    }
    rows.push([folder+'/unlinked.ts','']);
  }
  const scores=order=>[...rankSourceFacts(new Map(order),{physical:true})].sort();
  const first=scores(rows);
  assert.deepEqual(first,scores([...rows].reverse()));
  for(const path of ['orange','blue','green','red']){
    assert.ok(first.some(([p])=>p===path+'/0.ts'));
    assert.ok(!first.some(([p])=>p===path+'/unlinked.ts'));
  }
  assert.equal(scores(rows.map(([p])=>[p,''])).length,0);
});

const current='9'.repeat(40),currentTree='8'.repeat(40);
const object=(sha,tree,parents=[])=>({sha,commit:{tree:{sha:tree}},parents:parents.map(sha=>({sha}))});
const compared=(pin,files)=>({
  status:'ahead',ahead_by:1,behind_by:0,total_commits:1,
  base_commit:object(pin.commit,pin.tree),merge_base_commit:object(pin.commit,pin.tree),
  commits:[object(current,currentTree,[pin.commit])],files
});
const modified=filename=>({filename,status:'modified',sha:'2'.repeat(40)});
const vscode=surveys.find(p=>p.repository==='microsoft/vscode');
const options=pin=>({repository:pin.repository,commit:current,rootTree:currentTree});
const fromArchive=pin=>decodeSurvey(new Response(read(pin)),pin);

test('complete immutable comparison preserves only proven unchanged candidates',async()=>{
  const pin=vscode,index=await fromArchive(pin);
  const peripheral=['src/vs/workbench/contrib/webview/browser/pre/index.html',
    'src/vs/workbench/contrib/webview/test/node/webviewShellMessaging.test.ts'];
  assert.ok(peripheral.every(p=>!index.sourceFacts.has(p)));
  const result=unchangedSurvey(index,pin,current,currentTree,compared(pin,peripheral.map(modified)));
  assert.deepEqual(result.entries,index.entries);
  assert.deepEqual(result.sourceFacts,index.sourceFacts);
  assert.deepEqual(result.hints,index.hints);
  for(const path of peripheral)assert.ok(result.knownPaths.has(path));
  assert.equal(result.totalFiles,index.totalFiles-2);

  const [a,b,c]=index.entries.filter(e=>e.path.endsWith('.ts')).slice(0,3);
  const destination='totally-new/renamed.ts',added='totally-new/extra.js';
  const files=[modified(a.path),{status:'removed',filename:b.path,sha:b.sha},
    {status:'renamed',filename:destination,previous_filename:c.path,sha:c.sha},
    {status:'added',filename:added,sha:'3'.repeat(40)}];
  const delta=unchangedSurvey(index,pin,current,currentTree,compared(pin,files));
  assert.equal(delta.entries.length,index.entries.length-3);
  for(const p of [a.path,b.path,c.path,destination,added]){
    assert.ok(!delta.entries.some(e=>e.path===p));
    assert.ok(!delta.sourceFacts.has(p)&&!delta.hints.has(p));
  }
  for(const p of [b.path,c.path])assert.ok(!delta.knownPaths.has(p));
  for(const p of [a.path,destination,added])assert.ok(delta.knownPaths.has(p));
  assert.equal(delta.totalFiles,index.totalFiles-3);
  for(const e of delta.entries)assert.deepEqual(delta.sourceFacts.get(e.path),index.sourceFacts.get(e.path));
  // The immutable pack itself is untouched.
  assert.ok(index.knownPaths.has(c.path)&&index.sourceFacts.has(a.path));
});

test('unproven endpoints, truncated comparisons, and non-linear histories fall back',async()=>{
  const pin=vscode,index=await fromArchive(pin),files=[modified('docs/overview.md')];
  const run=c=>unchangedSurvey(index,pin,current,currentTree,c);
  for(const tamper of [
    c=>c.status='diverged',c=>c.ahead_by=2,c=>c.behind_by=1,c=>c.total_commits=0,
    c=>c.total_commits=9,c=>c.commits=[],c=>c.commits[0].sha='a'.repeat(40),
    c=>c.commits[0].commit.tree.sha='a'.repeat(40),
    c=>c.commits[0].parents=[{sha:'a'.repeat(40)}],
    c=>c.commits[0].parents.push({sha:'a'.repeat(40)}),
    c=>c.base_commit.sha='a'.repeat(40),c=>c.base_commit.commit.tree.sha='a'.repeat(40),
    c=>c.merge_base_commit.sha='a'.repeat(40),c=>c.merge_base_commit.commit.tree.sha='a'.repeat(40),
    c=>delete c.files,c=>c.files=[],c=>c.files=Array.from({length:300},(_,i)=>modified('docs/'+i+'.md')),
    c=>c.truncated=true,c=>c.files_truncated=true
  ]){
    const cmp=compared(pin,files);tamper(cmp);assert.equal(run(cmp),null);
  }
  const cmp=compared(pin,files);
  const prev='a'.repeat(40);
  cmp.commits.unshift(object(prev,'5'.repeat(40),[pin.commit]));cmp.commits[1].parents=[{sha:prev}];
  cmp.ahead_by=cmp.total_commits=2;
  assert.ok(run(cmp));
});

test('path aliases, uncertain statuses, and changes to resolution inventories fail closed',async()=>{
  const pin=vscode,index=await fromArchive(pin),a=index.entries.find(e=>e.path.endsWith('.ts'));
  const uppercase=a.path.toUpperCase();
  assert.notEqual(a.path,uppercase);
  for(const files of [
    [modified('../other.ts')],[modified('file//other.ts')],[modified('file\\other.ts')],
    [modified('x/%2f.ts')],[modified(uppercase)],[modified(a.path+'/descendant.ts')],
    [modified(a.path.split('/')[0])],[modified(a.path),modified(a.path)],
    [{filename:uppercase,status:'renamed',previous_filename:a.path,sha:a.sha}],
    [{filename:a.path,status:'added',sha:a.sha}],
    [{filename:a.path,status:'removed',sha:'b'.repeat(40)}],
    [{filename:a.path,status:'copied',previous_filename:'new.ts',sha:a.sha}],
    [{filename:a.path,status:'modified',previous_filename:'new.ts',sha:a.sha}],
    [{filename:a.path,status:'renamed',sha:a.sha}],
    [modified('nested/tsconfig.base.json')],[modified('nested/package.json')],
    [modified('.gitattributes')],[modified('go.work')],[modified('nested/go.mod')],
    [modified('cli/new.rs')],
    [modified('nested/new.go')],
    [{filename:'nested/new.txt',status:'renamed',previous_filename:'nested/old.go',sha:a.sha}],
  ])assert.equal(unchangedSurvey(index,pin,current,currentTree,compared(pin,files)),null,
    JSON.stringify(files));
});

test('the optional comparison uses only known canonical repositories and both integrity proofs',async()=>{
  const pin=vscode,index=await fromArchive(pin);
  let reads=0,comparisons=0;
  const readIndex=async p=>{reads++;assert.equal(p,pin);return fromArchive(p)};
  const compare=async (base,head,signal)=>{
    comparisons++;assert.equal(base,pin.commit);assert.equal(head,current);assert.ok(!signal.aborted);
    return compared(pin,[modified('docs/overview.md')]);
  };
  assert.equal(await surveyProof({...options(pin),repository:'alias/vscode',compare},readIndex),null);
  assert.equal(await surveyProof({...options(pin),repository:undefined,compare},readIndex),null);
  assert.equal(await surveyProof({...options(pin),commit:pin.commit,compare},readIndex),null);
  assert.equal(await surveyProof({...options(pin),compare,signal:AbortSignal.abort()},readIndex),null);
  assert.equal(reads,0);assert.equal(comparisons,0);
  assert.deepEqual(await surveyProof({...options(pin),commit:pin.commit,rootTree:pin.tree,compare},readIndex),index);
  assert.equal(reads,1);assert.equal(comparisons,0);
  const result=await surveyProof({...options(pin),compare},readIndex);
  assert.deepEqual(result.entries,index.entries);
  assert.equal(reads,2);assert.equal(comparisons,1);
  const damaged=read(pin);damaged[damaged.length-1]^=1;
  assert.equal(await surveyProof({...options(pin),compare},p=>decodeSurvey(new Response(damaged),p)),null);
  assert.equal(await surveyProof({...options(pin),compare:()=>null},readIndex),null);
});

test('slow comparisons, cancellation and permission refusals do not yield unproved facts',async()=>{
  const pin=vscode,index=await fromArchive(pin);
  const readIndex=()=>index,refusal=Error('GitHub refused this request.');
  await assert.rejects(surveyProof({...options(pin),compare:()=>Promise.reject(refusal)},readIndex),
    error=>error===refusal);
  let comparedSignal;
  const start=Date.now();
  assert.equal(await surveyProof({...options(pin),compare:(_,__,signal)=>{
    comparedSignal=signal;return new Promise(()=>{});
  }},readIndex),null);
  assert.ok(comparedSignal.aborted&&Date.now()-start<3000);
  const stop=new AbortController(),cancel=setTimeout(()=>stop.abort(),20);
  try{
    assert.equal(await surveyProof({...options(pin),signal:stop.signal,compare:()=>new Promise(()=>{})},
      ()=>new Promise(()=>{})),null);
  }finally{clearTimeout(cancel)}
});

test('comparison avoids path substitutions in direct-path languages',async()=>{
  const pin=surveys.find(p=>p.repository==='django/django'),index=await fromArchive(pin);
  assert.equal(unchangedSurvey(index,pin,current,currentTree,
    compared(pin,[{filename:'django/core/new.py',status:'added',sha:'3'.repeat(40)}])),null);
  const kernel=surveys.find(p=>p.repository==='torvalds/linux'),source=await fromArchive(kernel);
  assert.equal(unchangedSurvey(source,kernel,current,currentTree,
    compared(kernel,[modified('include/linux/types.h')])),null);
});

test('a changed higher-priority import target can block but cannot become a map node',async()=>{
  const pin=vscode,index=await fromArchive(pin);
  const target=index.entries.find(e=>e.path.endsWith('.ts')&&!index.knownPaths.has(e.path.slice(0,-3)+'.js'));
  const shadow=target.path.slice(0,-3)+'.js',from=dirname(target.path)+'/importer.ts';
  const reference='./'+shadow.split('/').at(-1);
  assert.equal(new ImportRoots(index.knownPaths).jsFile(from,reference,'import'),target.path);
  const delta=unchangedSurvey(index,pin,current,currentTree,compared(pin,
    [{filename:shadow,status:'added',sha:'1'.repeat(40)}]));
  assert.equal(new ImportRoots(delta.knownPaths).jsFile(from,reference,'import'),shadow);
  assert.ok(!delta.sourceFacts.has(shadow)&&!delta.entries.some(e=>e.path===shadow));
});

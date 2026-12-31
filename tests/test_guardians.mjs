// Exercise every published map and the same guardian question builder used by play.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {makeAtlas} from '../skills/repoquest/assets/runtime/layout.mjs';
import {bossQuestions,guardian,roundPrompt,tourChallenges} from '../skills/repoquest/assets/runtime/guardians.mjs';

const world=files=>({repo:{name:'Guardian fixture'},files:files.map(f=>({
  language:'Python',imports:[],imported_by:[],symbols:[],exports:[],todos:0,lines:10,...f}))});
const numeric=q=>q.type==='lines'||q.type==='todos';
const count=n=>Number.isSafeInteger(n)&&n>=0?[String(n)]:[];
function answers(f,type,latest){
  if(type==='lines')return f.scanned_bytes==null?count(f.lines):[];
  if(type==='todos')return count(f.todos);
  if(type==='symbol')return (f.symbols||[]).map(v=>v?.name).filter(Boolean);
  if(type==='export')return f.exports||[];
  if(type==='subject')return latest.has(f.path)?[latest.get(f.path)]:[];
  return (f[type]||[]).filter(p=>p!==f.path);
}
function audit(a,o,questions,latest){
  const fold=x=>x.trim().toLowerCase(),types=new Set();
  for(const [round,q] of questions.entries()){
    const seen=q.options.map(fold),good=new Set(answers(o.f,q.type,latest).map(fold));
    assert.equal(seen.length,4);
    assert.equal(new Set(seen).size,4);
    assert.equal(seen.filter(v=>good.has(v)).length,1);
    const answer=seen.find(v=>good.has(v));
    assert.ok(!fold(roundPrompt({round,questions,question:q})).includes(answer));
    assert.ok(!fold(o.f.path).includes(answer));
    const facts=new Set(a.objects.flatMap(v=>q.type==='imports'||q.type==='imported_by'?[v.f.path]:answers(v.f,q.type,latest)).map(fold));
    assert.ok(seen.every(v=>facts.has(v)),'options must be real recorded facts');
    assert.ok(!types.has(q.type));types.add(q.type);
    if(numeric(q)){
      const n=Number(answer),wrong=seen.filter(v=>v!==answer).map(Number);
      assert.ok(!wrong.every(v=>n>2*v)&&!wrong.every(v=>2*n<v),
        `${o.f.path}: ${n} stands out among ${wrong.join(', ')}`);
      assert.ok(wrong.every(v=>Math.abs(v-n)/n>=.1&&Math.abs(v-n)/n<=.4),
        `${o.f.path}: ${n} needs believable decoys, got ${wrong.join(', ')}`);
    }
  }
}

test('every guardian in each published world has honest, plausible questions',()=>{
  const gallery=JSON.parse(readFileSync(new URL('../web/gallery.json',import.meta.url),'utf8'));
  assert.ok(gallery.length>=8);
  for(const {slug} of gallery){
    const html=readFileSync(new URL('../web/worlds/'+slug+'/index.html',import.meta.url),'utf8');
    const {world}=JSON.parse(html.split('<script type="application/json" id="repoquest-data">')[1].split('</script>')[0]);
    const a=makeAtlas(world),latest=new Map();
    for(const v of world.history?.last_changed||[]){
      if(v&&a.lookup.has(v.path)&&typeof v.subject==='string'&&v.subject.trim()&&[...v.subject].length<=100&&
        !/[\x00-\x1f\x7f]/.test(v.subject)&&!latest.has(v.path))latest.set(v.path,v.subject);
    }
    const {challenges}=tourChallenges(a,world);
    let playable=0;
    for(const o of a.guardians){
      assert.doesNotMatch(o.f.path,/(?:^|\/)(?:_?vendor(?:ed|s)?|fixtures|__fixtures__|generated|patched\/pip)(?:\/|$)|(?:^|\/)get-pipenv\.py$/i);
      const questions=challenges.get(o.f.path);
      assert.ok(questions?.length);
      if(questions.length)playable++;
      audit(a,o,questions,latest);
    }
    assert.ok(playable>0,slug+' should retain a playable guardian');
  }
});

test('numerical alternatives are actual nearby counts, mix both sides when available and omit implausible questions',()=>{
  const main={path:'src/main.py',lines:100,todos:20},others=[72,84,117,138,1,300]
    .map((lines,i)=>({path:'src/peer'+String.fromCharCode(97+i)+'.py',lines,todos:[14,17,23,27,0,240][i]}));
  const a=makeAtlas(world([main,...others])),o=a.lookup.get(main.path),latest=new Map();
  const questions=bossQuestions(a,o,latest);
  assert.deepEqual(new Set(questions.map(q=>q.type)),new Set(['lines','todos']));
  audit(a,o,questions,latest);
  for(const q of questions){
    const n=q.type==='lines'?main.lines:main.todos;
    assert.ok(q.options.some(v=>Number(v)<n)&&q.options.some(v=>Number(v)>n));
  }
  const sparse=makeAtlas(world([main,...others.slice(0,2),...others.slice(4)]));
  assert.equal(bossQuestions(sparse,sparse.lookup.get(main.path),latest).length,0);
  const partial=makeAtlas(world([{...main,bytes:200000,scanned_bytes:130000},...others]));
  assert.ok(!bossQuestions(partial,partial.lookup.get(main.path),latest).some(q=>q.type==='lines'));
});

test('dependency and declaration rounds outrank believable counts',()=>{
  const files=['kernel','object','source','library','helper','runner'].map((name,i)=>({
    path:'src/'+name+'.py',lines:[100,72,84,117,138,112][i],todos:[20,14,17,23,27,24][i],
    symbols:[{name:'declaration_'+i}]}));
  files[0].imports=[files[1].path];files[0].imported_by=[files[2].path];
  files[1].imported_by=[files[0].path];files[2].imports=[files[0].path];
  const a=makeAtlas(world(files)),o=a.lookup.get(files[0].path),latest=new Map();
  const questions=bossQuestions(a,o,latest);
  assert.deepEqual(new Set(questions.map(q=>q.type)),new Set(['imports','imported_by','symbol']));
  assert.ok(questions.slice(0,2).every(q=>q.type==='imports'||q.type==='imported_by'));
  audit(a,o,questions,latest);
  // If export choices are insufficient, a real declaration is still useful.
  const exported=makeAtlas(world([{...files[0],exports:['unique_export']},...files.slice(1)]));
  assert.ok(bossQuestions(exported,exported.lookup.get(files[0].path),latest).some(q=>q.type==='symbol'));
});

test('choose project guardians rather than oversized vendor, generated and fixture lodges',()=>{
  const real=Array.from({length:5},(_,i)=>({path:'project/module'+i+'.py',lines:500-i*10,
    symbols:[{name:'value_'+i}]}));
  const junk=['project/_vendor/large.py','project/patched/pip/_internal/huge.py','tests/unit/fixtures/db.py',
    'src/generated/out.py','src/definitions.generated.ts','get-pipenv.py','docs/history.md','tests/test_hub.py']
    .map((path,i)=>({path,lines:9000-i,bytes:200000+i,scanned_bytes:130000,imported_by:real.map(f=>f.path)}));
  const a=makeAtlas(world([...real,...junk]));
  assert.equal(a.objects.length,real.length+junk.length);
  assert.ok(junk.some(f=>f.path===a.giant.f.path));
  assert.ok(junk.some(f=>f.path===a.hub.f.path));
  assert.equal(a.guardians.size,4);
  assert.ok([...a.guardians].every(o=>real.some(f=>f.path===o.f.path)));
  const small=makeAtlas(world([{path:'src/tiny.py',lines:5},...junk]));
  assert.deepEqual([...small.guardians].map(o=>o.f.path),['src/tiny.py']);
  const onlyFixtures=makeAtlas(world(junk.slice(0,3)));
  assert.equal(onlyFixtures.guardians.size,0);
  const docsOnly=makeAtlas(world([{path:'docs/guide.md',language:'Markdown',lines:100}]));
  assert.deepEqual([...docsOnly.guardians].map(o=>o.f.path),['docs/guide.md']);
});

test('a round label cannot disclose the answer',()=>{
  const a=makeAtlas(world(['round','alpha','beta','theta'].map((name,i)=>({
    path:'src/page'+i+'.py',symbols:[{name}]}))));
  assert.equal(bossQuestions(a,a.objects[0],new Map()).length,0);
});

test('large worlds replace fact-poor landmarks with six actual core encounters',()=>{
  const silent=Array.from({length:12},(_,i)=>({path:'src/core/giant'+i+'.py',lines:20000+i,bytes:400000+i,scanned_bytes:131072}));
  const real=Array.from({length:60},(_,i)=>({path:'src/core/module'+i+'.py',symbols:[{name:'observed_'+i}],lines:10,bytes:100+i}));
  for(const [i,f] of real.entries()){
    const prev=real[(i+59)%60],next=real[(i+1)%60];
    f.imports=[next.path];f.imported_by=[prev.path];
  }
  const junk=Array.from({length:8},(_,i)=>({path:'src/scripts/support'+i+'.py',lines:50000,
    symbols:[{name:'junk_'+i}],bytes:3000000}));
  const w=world([...silent,...real,...junk]),a=makeAtlas(w);
  assert.ok([...a.guardians].some(o=>silent.some(f=>f.path===o.f.path)));
  const {challenges,latestSubject}=tourChallenges(a,w);
  assert.equal(challenges.size,6);
  assert.equal(a.guardians.size,6);
  const names=new Set();
  for(const o of a.guardians){
    assert.ok(real.some(f=>f.path===o.f.path));
    audit(a,o,challenges.get(o.f.path),latestSubject);names.add(guardian(o).name);
  }
  assert.equal(names.size,6);
  const again=makeAtlas({...w,files:w.files.slice().reverse()});
  tourChallenges(again,w);
  assert.deepEqual([...again.guardians].map(o=>[o.f.path,guardian(o).name]).sort(),
    [...a.guardians].map(o=>[o.f.path,guardian(o).name]).sort());
  // A sparse real scan with no defensible options still gets no invented seal.
  const sparse=world([...silent,...real.map(f=>({...f,symbols:[],imports:[],imported_by:[],lines:10,todos:0}))]);
  const empty=makeAtlas(sparse);
  assert.equal(tourChallenges(empty,sparse).challenges.size,0);
  assert.equal(empty.guardians.size,0);
});

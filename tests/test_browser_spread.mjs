// Exercise the same public transport and planner used by a pasted URL.
// No network, event ordering from the host clock, or preselected world.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {clearWorldCache,scanGitHub} from '../web/github.mjs';
import {browserReadPlan} from '../web/rank.mjs';
import * as core from '../web/scan.mjs';

const inventory=(areas,n=35)=>areas.flatMap(dir=>Array.from({length:n},(_,i)=>
  dir+'/'+(i===0?'index':'part'+String(i).padStart(2,'0'))+'.js'));
const areas=['compiler/core/transform','fs/tree','include/linux','kernel/events','mm/memory'];
const tree=inventory(areas);
function inspect(paths,roots=areas.map(dir=>dir.split('/')[0])){
  const counts=new Map();
  for(const path of paths){
    const parts=path.split('/');
    for(let i=1;i<parts.length;i++){
      const dir=parts.slice(0,i).join('/');
      counts.set(dir,1+(counts.get(dir)||0));
    }
  }
  for(const root of roots)assert.ok(counts.has(root),'missing '+root);
  for(const [dir,n] of counts)assert.ok(n*4<=paths.length,dir+' has '+n+' of '+paths.length);
  return counts;
}

test('ranked rounds are fixed by the tree, never incoming import votes or response order',()=>{
  const plan=paths=>browserReadPlan(paths,'example',80);
  const chosen=plan(tree).planBatch(80);
  assert.equal(new Set(chosen).size,80);
  assert.deepEqual(plan([...tree].reverse()).planBatch(80),chosen);
  // Importing the lowest-ranked sibling cannot spend its area's last slot.
  const slow=plan(tree),received=slow.planBatch(5);
  for(const p of [...received].reverse())slow.observeText(p,"import './part34.js';\n");
  assert.deepEqual(received.concat(slow.planBatch(75)),chosen);
  for(let i=0;i<80;i+=5)assert.equal(new Set(chosen.slice(i,i+5).map(p=>p.split('/')[0])).size,5);
  inspect(chosen);
});

test('unavailable late groups recalculate the quarter, even across several rounds of trimming',()=>{
  const plan=browserReadPlan(tree,'example',80);
  const paths=plan.planBatch(80),kept=paths.filter((p,i)=>i<45||p.startsWith('include/'));
  const rows=new Map([...kept].reverse().map(p=>[p,Buffer.from('export const x=0;')]));
  const result=plan.balance(rows,new Set(kept));
  // 9 in four areas + 16 in include. Even 13 is too many after the
  // first trim, so retain exactly the first twelve ranked headers.
  const counts=inspect([...result.keys()]);
  assert.equal(result.size,48);assert.equal(counts.get('include/linux'),12);
  assert.deepEqual([...result.keys()],kept.slice(0,48));
  assert.equal(rows.size,52,'a preview must not destroy the final inventory');
  assert.deepEqual(plan.missingAreas(result),[]);
  assert.deepEqual(plan.missingAreas(new Set(kept.filter(p=>!p.startsWith('mm/')))),['mm']);
});

test('a blocked, stale, or binary candidate cannot bypass a hard source-area limit',()=>{
  const dense=inventory(['alpha/core','beta/core','gamma/core','delta/core']);
  const plan=browserReadPlan(dense,'example',80,p=>!p.endsWith('part01.js'));
  const paths=plan.planBatch(80),verified=paths.filter((p,i)=>i<60||!p.startsWith('beta/'));
  const rows=new Map(paths.map(p=>[p,Buffer.of(0)]));rows.set('not/listed.js',Buffer.of(1));
  const result=plan.balance(rows,new Set([...verified,'not/listed.js']));
  assert.equal(result.size,60);assert.ok(!result.has('not/listed.js'));
  assert.deepEqual([...result.keys()],paths.slice(0,60));
  inspect([...result.keys()],['alpha','beta','gamma','delta']);
});

test('paste: a mid-scan cutoff cannot turn the fastest subtree into the map',{timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const api='https://api.github.com/repos/fixture/system',commit='1'.repeat(40),sha='2'.repeat(40);
  const raw='https://raw.githubusercontent.com/fixture/system/'+commit+'/';
  const body=Buffer.from("import './index.js';\nexport const value = 1;\n");
  const oid=createHash('sha1').update('blob '+body.length+'\0').update(body).digest('hex');
  // Make digest turnaround deterministic but still verify every byte.
  t.mock.method(globalThis.crypto.subtle,'digest',async(algorithm,data)=>{
    assert.equal(algorithm,'SHA-1');
    return Uint8Array.from(createHash('sha1').update(data).digest()).buffer;
  });
  const dirs=areas.slice(1);
  const entries=inventory(dirs).map(path=>({type:'blob',mode:'100644',path,size:body.length,sha:oid}));
  const requested=[],received=[],pending=new Set();let cancelled=0;
  const fetcher=async(url,opts)=>{
    if(url===api)return Response.json({name:'system',private:false,default_branch:'main',size:1000});
    if(url.startsWith(api+'/commits?'))return Response.json([{sha:commit,commit:{tree:{sha}}}]);
    if(url.startsWith(api+'/git/trees/'))return Response.json({sha,tree:entries,truncated:false});
    assert.ok(url.startsWith(raw));
    const p=decodeURIComponent(url.slice(raw.length));requested.push(p);
    if(requested.length<=42||p.startsWith('include/')){received.push(p);return new Response(body)}
    // Leave ordinary workers waiting for response bodies while one area
    // keeps returning valid files. End the survey, not a particular file.
    pending.add(p);
    if(pending.size===1)setImmediate(()=>t.mock.timers.tick(9001));
    return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>{
      pending.delete(p);cancelled++;reject(opts.signal.reason);
    },{once:true}));
  };
  const world=await scanGitHub('fixture/system',{core,fetcher,limits:{timeout:9000,concurrency:6}});
  const paths=world.files.map(r=>r.path);
  assert.ok(cancelled>0);assert.equal(pending.size,0);
  assert.ok(paths.length<80&&paths.length>=36);
  assert.equal(new Set(requested).size,requested.length);
  assert.ok(paths.every(p=>received.includes(p)));
  assert.match(world.warnings.join(' '),/time (limit|budget)/);
  inspect(paths,dirs.map(d=>d.split('/')[0]));
  for(const {imports} of world.files)for(const p of imports)assert.ok(paths.includes(p));
  t.diagnostic(paths.length+' verified files; '+cancelled+' late reads cancelled');
});

for(const [name,dirs] of [
  ['command workspace',['cmd/one','cmd/two','pkg/core','pkg/api','staging/src/local/a','staging/src/local/b','plugin/auth']],
  ['package workspace',['packages/a','packages/b','compiler/core','scripts/src','fixtures/dom/src']],
  ['layered editor',['src/vs/base','src/vs/editor','src/vs/platform','src/vs/workbench','extensions/git','cli/lib','test/automation/src']]
]){
  test(name+': ranked implementation hints cannot override any physical ancestor',()=>{
    const files=inventory(dirs),weights=new Map(files.map((p,i)=>[p,255-Math.min(250,i)]));
    const make=list=>browserReadPlan(list,'fixture',80,()=>true,null,()=>1024,null,false,weights);
    const roots=[...new Set(dirs.map(dir=>dir.split('/')[0]))];
    const plan=make(files),paths=plan.planBatch(80);
    assert.equal(paths.length,80);assert.deepEqual(make([...files].reverse()).planBatch(80),paths);
    for(let i=0;i<80;i+=4)assert.equal(new Set(paths.slice(i,i+4).map(p=>p.split('/')[0])).size,4);
    inspect(paths,roots);
    if(dirs.includes('src/vs/base'))for(const d of dirs.slice(0,4))assert.ok(paths.some(p=>p.startsWith(d+'/')),d);
    const received=paths.filter((p,i)=>i<55||!p.startsWith(roots.at(-1)+'/'));
    const sample=plan.balance(new Map(received.map(p=>[p,Buffer.alloc(1)])));
    assert.ok(sample.size<received.length&&sample.size>=52);inspect([...sample.keys()],roots);
  });
}

test('a narrow namespace still caps all four implementation branches and their descendants',()=>{
  const dirs=['src/vs/base','src/vs/editor','src/vs/platform','src/vs/workbench'];
  const files=inventory(dirs.map(d=>d+'/browser/features/services'));
  const plan=browserReadPlan(files,'example',80);
  const paths=plan.planBatch(80);
  assert.equal(paths.length,80);
  for(const d of dirs)assert.equal(paths.filter(p=>p.startsWith(d+'/')).length,20);
  const records=new Map(paths.filter((_,i)=>i!==53&&i!==61).map(p=>[p,Buffer.alloc(1)]));
  const kept=plan.balance(records);
  assert.ok(kept.size>=72&&kept.size<=76);
  for(const d of dirs)assert.equal([...kept.keys()].filter(p=>p.startsWith(d+'/')).length*4,kept.size);
});

test('a late source family cannot turn a known wide layout into a narrow one',()=>{
  const cases=[
    {dirs:['cmd/server','pkg/a','pkg/b','pkg/c','staging/src/module'],roots:['cmd','pkg','staging','api','server','controllers']},
    {dirs:['src/vs/base','src/vs/editor','src/vs/platform','src/vs/workbench'],roots:['src','extensions','cli','test']},
    {dirs:['compiler/core'],roots:['compiler','packages','scripts','fixtures']},
    {dirs:['alpha/core','beta/core','gamma/core'],roots:['alpha','beta','gamma','delta']}
  ];
  for(const {dirs,roots} of cases){
    const files=inventory(dirs,85);
    const plan=browserReadPlan(files,'project',80,()=>true,null,()=>1024,new Set(roots));
    assert.equal(plan.blocked,true,roots.join(', '));
    assert.deepEqual(plan.planBatch(80),[]);
    assert.equal(plan.balance(new Map(files.map(p=>[p,Buffer.of(0)]))).size,0);
  }
});

test('small complete trees never spend a request on a mathematically unusable slot',()=>{
  const files=[...inventory(['one','two'],6),'three/a.js','four/b.js'];
  const make=paths=>browserReadPlan(paths,'fixture',paths.length,()=>true,null,()=>100,null,false,
    {incomplete:false,exhaustive:true});
  const plan=make(files),chosen=plan.planBatch(14);
  assert.equal(plan.strict,true);
  assert.equal(chosen.length,4);inspect(chosen,['one','two','three','four']);
  const narrow=inventory(['include/library','src/components'],7),unabridged=make(narrow);
  assert.equal(unabridged.strict,false);
  assert.deepEqual(unabridged.planBatch(14).sort(),narrow.sort());
});

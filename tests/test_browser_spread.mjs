// Exercise the same public transport and planner used by a pasted URL.
// No network, event ordering from the host clock, or preselected world.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {clearWorldCache,scanGitHub} from '../web/github.mjs';
import {browserDistricts,browserReadPlan,coreAreas,isSupportPath} from '../web/rank.mjs';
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
  ['package workspace',['packages/a','packages/b','compiler/core','services/src','render/dom/src']]
]){
  test(name+': ranked implementation hints cannot override any physical ancestor',()=>{
    const files=inventory(dirs),weights=new Map(files.map((p,i)=>[p,255-Math.min(250,i)]));
    const make=list=>browserReadPlan(list,'fixture',80,()=>true,null,()=>1024,null,false,weights);
    const roots=[...new Set(dirs.map(dir=>dir.split('/')[0]))];
    const plan=make(files),paths=plan.planBatch(80);
    assert.equal(paths.length,80);assert.deepEqual(make([...files].reverse()).planBatch(80),paths);
    for(let i=0;i<80;i+=4)assert.equal(new Set(paths.slice(i,i+4).map(p=>p.split('/')[0])).size,4);
    inspect(paths,roots);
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

// Large repositories take the shallow survey path even when every requested
// subtree arrives in full. A complete data directory is not a missing source
// district, but an unfinished descendant may still contain implementation.
function largeDataTree({nested=false,nestedCode=false,stall=false}={}){
  const api='https://api.github.com/repos/fixture/project',commit='2'.repeat(40),root='3'.repeat(40);
  const raw='https://raw.githubusercontent.com/fixture/project/'+commit+'/';
  const trees=new Map(),bodies=new Map(),seen=new Set(),reads=[];
  const digest=(kind,body)=>createHash('sha1').update(kind+' '+body.length+'\0').update(body).digest('hex');
  const oid=p=>digest('tree',Buffer.from(p));
  const dirs=['src','locales','resources','translations'];
  const top=dirs.map(path=>({path,type:'tree',mode:'040000',sha:oid(path)}));
  const row=(p,source,base)=>{
    const body=Buffer.from(source);bodies.set(base+'/'+p,body);
    return {path:p,type:'blob',mode:'100644',sha:digest('blob',body),size:body.length};
  };
  trees.set(root,top);
  trees.set(oid('src'),inventory(['a/core','b/core','c/core','d/core'],180)
    .map(p=>row(p,'export const value = 1;\n','src')));
  for(const dir of dirs.slice(1))trees.set(oid(dir),[row('en.json','{"name":"Title"}\n',dir)]);
  if(nested){
    trees.get(oid('resources')).push({path:'sub',type:'tree',mode:'040000',sha:oid('resources/sub')});
    trees.set(oid('resources/sub'),[row(nestedCode?'index.js':'nested.json',
      nestedCode?'export const value = 2;\n':'{"name":"Nested"}\n','resources/sub')]);
  }
  const waiting=Promise.withResolvers();
  async function fetcher(url,opts){
    if(url===api)return Response.json({name:'project',private:false,default_branch:'main',size:300000});
    if(url.startsWith(api+'/commits?'))return Response.json([{sha:commit,commit:{tree:{sha:root}}}]);
    if(url.startsWith(api+'/git/trees/')){
      const [sha,query]=url.slice((api+'/git/trees/').length).split('?');
      assert.ok(trees.has(sha));seen.add(sha);
      if(nested&&sha===oid('resources')&&query)
        return Response.json({sha,tree:[],truncated:true});
      if(stall&&sha===oid('resources/sub')){
        waiting.resolve(opts.signal);
        return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
      }
      return Response.json({sha,tree:trees.get(sha),truncated:false});
    }
    assert.ok(url.startsWith(raw));
    const p=decodeURIComponent(url.slice(raw.length));reads.push(p);
    const body=bodies.get(p);assert.ok(body);
    assert.equal(seen.size,trees.size,'decide spread from completed metadata, not from the first bodies');
    return new Response(body);
  }
  return {fetcher,reads,seen,trees,waiting};
}
for(const nested of [false,true])test('complete data-only siblings are not missing source districts'+(nested?' after shallow fallback':''),async()=>{
  clearWorldCache();const fixture=largeDataTree({nested});
  const world=await scanGitHub('fixture/project',{core,fetcher:fixture.fetcher});
  const paths=world.files.map(f=>f.path);
  assert.equal(paths.length,80);
  assert.equal(fixture.reads.length,80);
  for(const dir of ['a','b','c','d']){
    assert.equal(paths.filter(p=>p.startsWith('src/'+dir+'/')).length,20);
  }
  assert.equal(fixture.seen.size,fixture.trees.size);
});

test('a truncated shallow fallback cannot erase a possibly missing source family',async()=>{
  clearWorldCache();const fixture=largeDataTree({nested:true});
  await assert.rejects(scanGitHub('fixture/project',{core,fetcher:fixture.fetcher,limits:{trees:5}}),/representative file tree/);
  assert.deepEqual(fixture.reads,[]);
});

test('a stalled descendant of an otherwise data-only root is not known empty',{timeout:4000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const fixture=largeDataTree({nested:true,nestedCode:true,stall:true});
  const pending=scanGitHub('fixture/project',{core,fetcher:fixture.fetcher});
  const rejected=assert.rejects(pending,/representative file tree/);
  // Even if the primary inventory fills a whole map, a shallow envelope is
  // not evidence that all of its children contain data rather than source.
  const signal=await Promise.race([fixture.waiting.promise,rejected.then(()=>null)]);
  assert.ok(signal,'finish discovering the potential sibling, instead of declaring it absent');
  t.mock.timers.tick(8601);
  await rejected;
  assert.ok(signal.aborted);assert.deepEqual(fixture.reads,[]);
});


test('an implementation found below a data envelope remains represented',async()=>{
  clearWorldCache();const fixture=largeDataTree({nested:true,nestedCode:true});
  const world=await scanGitHub('fixture/project',{core,fetcher:fixture.fetcher});
  const paths=world.files.map(f=>f.path);
  assert.equal(paths.length,80);
  assert.ok(paths.includes('resources/sub/index.js'));
  for(const dir of ['a','b','c','d']){
    const n=paths.filter(p=>p.startsWith('src/'+dir+'/')).length;
    assert.ok(n>0&&n<=20);
  }
});

test('completed metadata is not proof that a listed but unavailable source area is empty',()=>{
  const roots=new Set(['src','locales','resources','translations']);
  const files=[...inventory(['src/a','src/b','src/c','src/d']),
    'locales/en.json','resources/sub/index.js','translations/en.json'];
  const plan=browserReadPlan(files,'project',80,p=>!p.startsWith('resources/'),null,()=>1024,roots,false,
    {incomplete:true,completedRoots:roots});
  assert.equal(plan.blocked,true);
  assert.deepEqual(plan.planBatch(80),[]);
});

test('support folders are classified at every depth without mistaking similarly named source',()=>{
  const support=['test','tests','__tests__','spec','specs','e2e','fixture','fixtures','testdata',
    'bench','benchmark','benchmarks','script','scripts','tool','tools','example','examples',
    'doc','docs','demo','demos','automation','unit-tests','testing','__fixtures__','benches',
    'samples','tutorials','documentation','testkit','testutil','testutils','testcases','testenv','mocks'];
  const source=['src','lib','app','core','runtime','browser','compiler','kernel','internal',
    'contest','inspector','specification','desktop','example.org','testament','document','toolkit'];
  for(const [names,expected] of [[support,true],[source,false]])for(const name of names){
    assert.equal(isSupportPath(name+'/'),expected,name);
    assert.equal(isSupportPath('packages/view/'+name.toUpperCase()+'/src/entry.ts'),expected,name);
  }
  for(const file of ['request_test.go','parse.spec.ts','test_maps.py','bench_list.js','time.benchmark.rs'])
    assert.ok(isSupportPath('src/lib/'+file),file);
});

test('support folders share one allowance, extended only when real source runs short',()=>{
  const extras=inventory(['scripts/src','fixtures/dom/src','src/lib/spec','test/automation','tools/build']);
  for(const n of [20,18,17]){
    const code=inventory(['src/a','src/b','src/c','src/d'],n),files=[...extras,...code];
    const hints=new Map(files.map(p=>[p,extras.includes(p)?255:1]));
    const plan=browserReadPlan(files,'atlas',80,()=>true,null,()=>123,null,false,{hints});
    const paths=plan.planBatch(80);
    assert.equal(paths.length,80);
    assert.equal(paths.filter(isSupportPath).length,80-code.length);
    assert.ok(code.every(p=>paths.includes(p)));
    assert.deepEqual([...plan.balance(new Map(paths.map(p=>[p,1]))).keys()],paths);
  }
});

test('a dominant application keeps its core branches under adversarial survey weights',()=>{
  const layers=['base','editor','platform','workbench'].map(d=>'src/vs/'+d);
  const code=inventory(layers.map(d=>d+'/browser/services'),60);
  const side=inventory(['extensions/git','cli/lib','plugin/transforms']);
  const extras=inventory(['test/automation/src','tools','src/vs/editor/test','examples','scripts/src']);
  const files=[...extras,...side,...code];
  const weights=new Map(files.map(p=>[p,code.includes(p)?1:255]));
  for(const hints of [null,weights]){
    const make=list=>browserReadPlan(list,'atlas',80,()=>true,null,()=>1024,null,false,{hints});
    const plan=make(files),paths=plan.planBatch(80);
    assert.equal(paths.length,80);
    assert.deepEqual(paths,make([...files].reverse()).planBatch(80));
    assert.ok(paths.filter(p=>p.startsWith('src/vs/')).length>=50);
    assert.ok(!paths.some(isSupportPath));
    for(const layer of layers){
      const count=paths.filter(p=>p.startsWith(layer+'/')).length;
      assert.ok(count>=4&&count<=20,layer+': '+count);
    }
    for(const [p] of plan.balance(new Map(paths.map(p=>[p,1]))))assert.ok(!isSupportPath(p));
  }
});

test('split the main package and the dominant nested implementation without dropping module manifests',()=>{
  const groups=['api/async','parser','runtime','server'];
  const packageDirs=groups.map(d=>'packages/atlas/src/'+d),toolchain=groups.map(d=>'toolchain/internal/'+d);
  const manifests=['src/go.mod','toolchain/go.mod'];
  const files=[...manifests,...inventory(packageDirs),...inventory(toolchain,100),
    ...inventory(['packages/theme','packages/components','packages/widgets','packages/ui']),
    ...inventory(['toolchain/parser','toolchain/misc','toolchain/commands'],5)];
  const hints=new Map(files.map(p=>[p,manifests.includes(p)?255:p.startsWith('packages/atlas/')?200:1]));
  const areas=coreAreas(files,'studio/Atlas');
  for(const p of files){
    if(p.startsWith('packages/atlas/src/'))assert.equal(areas.get(p),p.split('/').slice(0,4).join('/'));
    if(p.startsWith('toolchain/internal/'))assert.equal(areas.get(p),p.split('/').slice(0,3).join('/'));
  }
  const plan=browserReadPlan(files,'Atlas',80,()=>true,null,()=>2000,null,false,{hints});
  const paths=plan.planBatch(80);
  assert.equal(paths.length,80);
  for(const p of manifests)assert.ok(paths.includes(p),p);
  for(const folder of [...packageDirs,...toolchain]){
    const prefix=folder.split('/async')[0]+'/';
    assert.ok(paths.filter(p=>p.startsWith(prefix)).length<=20,prefix);
  }
});

test('a minority package cannot turn each of its source folders into a new quota',()=>{
  const dense=inventory(['a','b','c','d'].map(d=>'packages/core/src/'+d),30);
  const rest=['packages/theme','packages/ui','packages/views'];
  const full=[...dense,...inventory(rest,80)],hints=new Map(dense.map(p=>[p,255]));
  const areas=coreAreas(full,'atlas');
  assert.ok(dense.every(p=>areas.get(p)==='packages/core'));
  const plan=browserReadPlan(full,'atlas',80,()=>true,null,()=>2100,null,false,{hints});
  const paths=plan.planBatch(80);
  assert.equal(paths.length,80);
  for(const folder of ['packages/core',...rest])
    assert.equal(paths.filter(p=>p.startsWith(folder+'/')).length,20,folder);
});

test('a broad standard library does not turn each one-file module into a separate district',()=>{
  const dirs=(n,stem)=>Array.from({length:n},(_,i)=>'src/'+stem+i);
  const paths=[...inventory(dirs(4,'app'),14),...inventory(dirs(4,'module'),2),...inventory(dirs(16,'leaf'),1)];
  const districts=browserDistricts(paths.map(path=>({path})),'atlas');
  assert.ok(districts.length<=16,districts.length+' districts');
  assert.deepEqual(districts.flatMap(d=>d.paths).sort(),paths.sort());
  for(const d of districts){
    assert.ok(d.paths.length<=20);
    assert.ok(d.paths.every(p=>p.startsWith(d.name+'/')));
  }
});

test('paste: an unindexed dominant source tree fills the map before support reads',async()=>{
  clearWorldCache();
  const api='https://api.github.com/repos/fixture/atlas',commit='4'.repeat(40),sha='5'.repeat(40);
  const raw='https://raw.githubusercontent.com/fixture/atlas/'+commit+'/';
  const dirs=['layout','paint','navigation','services'].map(d=>'project/app/src/'+d);
  const code=inventory(dirs),extras=inventory(['scripts/src','fixtures/app/src','project/app/src/paint/test','tools']);
  const body=Buffer.from("import './index.js';\nexport const data=1;\n");
  const oid=createHash('sha1').update('blob '+body.length+'\0').update(body).digest('hex');
  const rows=[...extras,...code].map(path=>({path,type:'blob',mode:'100644',sha:oid,size:body.length}));
  const reads=[];
  const fetcher=async url=>{
    if(url===api)return Response.json({name:'atlas',private:false,default_branch:'main',size:1000});
    if(url.startsWith(api+'/commits?'))return Response.json([{sha:commit,commit:{tree:{sha}}}]);
    if(url.startsWith(api+'/git/trees/'))return Response.json({sha,tree:rows,truncated:false});
    assert.ok(url.startsWith(raw));reads.push(decodeURIComponent(url.slice(raw.length)));
    return new Response(body);
  };
  const world=await scanGitHub('fixture/atlas',{core,fetcher});
  const paths=world.files.map(f=>f.path);
  assert.equal(paths.length,80);assert.equal(reads.length,80);
  assert.deepEqual(paths,[...reads].sort());
  assert.ok(!reads.some(isSupportPath));
  for(const dir of dirs)assert.equal(paths.filter(p=>p.startsWith(dir+'/')).length,20);
  assert.ok(world.files.flatMap(f=>f.imports).length>=76);
});

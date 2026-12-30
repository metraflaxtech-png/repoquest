import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseRepo,scanGitHub,clearWorldCache,coverageNote,LIMITS} from './github.mjs';
import * as core from './scan.mjs';
const SHA='a'.repeat(40),TREE='b'.repeat(40),blob=n=>String(n).padStart(40,'0');
const raw=s=>new TextEncoder().encode(s), P='https://api.github.com/repos/org/map';
const gitID=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
function network({files={'a.py':'import b\n','b.py':'# FIXME\n'},meta,listing,intercept}={}){
  const calls=[],records=Object.entries(files),index=new Map(records.map(([p,data])=>[p,typeof data==='string'?raw(data):data]));
  const list=listing||{truncated:false,tree:records.map(([path],i)=>({path,sha:gitID(index.get(path)),size:index.get(path).length,type:'blob',mode:'100644'}))};
  const fetcher=async(url,opts)=>{
    calls.push(url);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.referrerPolicy,'no-referrer');assert.deepEqual(Object.keys(opts.headers),['Accept']);
    if(intercept){const response=intercept(url,opts);if(response)return response}
    if(url===P)return Response.json(meta||{name:'map',private:false,default_branch:'trunk/v1'});
    if(url===P+'/commits?sha=trunk%2Fv1&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
    if(url===P+'/git/trees/'+TREE+'?recursive=1')return Response.json(list);
    const rawPrefix='https://raw.githubusercontent.com/org/map/'+SHA+'/';
    if(url.startsWith(rawPrefix)){
      const bytes=index.get(decodeURIComponent(url.slice(rawPrefix.length)));
      if(bytes){assert.equal(opts.headers.Accept,'*/*');return new Response(bytes)}
    }
    throw Error('Unexpected URL '+url);
  };
  return {fetcher,calls};
}
test('parses only bare owner/repository or exact GitHub HTTPS URL',()=>{
  for(const s of ['org/map','https://github.com/org/map/',' https://github.com/org/map.git '])assert.deepEqual(parseRepo(s),{owner:'org',repo:'map'});
  for(const s of ['https://elsewhere.test/org/map','http://github.com/org/map','//evil/a','org/a/b','org/..','https://github.com@evil.test/org/map','org/x?key=x','org/x#y','org/%2F','org/../x','org/∕','file:///etc/passwd'])assert.throws(()=>parseRepo(s),s);
});
test('uses three metadata requests and pinned raw content; 2nd build reuses derived world, not sources',async()=>{
  clearWorldCache();const {fetcher,calls}=network();const got=await scanGitHub('org/map',{core,fetcher});
  assert.deepEqual(got,core.scan(new Map([['a.py',raw('import b\n')],['b.py',raw('# FIXME\n')]]),{name:'map',commit:SHA}));
  assert.equal(calls.length,5);assert.equal(calls.filter(s=>s.startsWith(P)).length,3);assert.deepEqual(await scanGitHub('org/map',{core,fetcher}),got);assert.equal(calls.length,7);
});
test('does not fetch symlinks, submodules, dependencies, or files above bounds',async()=>{
  clearWorldCache();const regular=(path,size=4)=>({path,size,sha:gitID(raw('pass')),type:'blob',mode:'100644'});
  const listing={tree:[regular('a.py'),regular('vendor/x.py'),{...regular('link.py'),mode:'120000'},{...regular('sub.py'),type:'commit',mode:'160000'},regular('x.py',LIMITS.perFile+1)]};
  const {fetcher,calls}=network({files:{'a.py':'pass'},listing});const got=await scanGitHub('org/map',{core,fetcher});
  assert.equal(got.repo.total_files,2);assert.equal(got.repo.truncated,true);assert.deepEqual(got.files.map(r=>r.path),['a.py']);assert.equal(calls.length,4);
});
test('stops at hard file count, reports omissions, never substitutes a guessed world',async()=>{
  clearWorldCache();const {fetcher,calls}=network({files:{'a.py':'pass','b.py':'pass','c.py':'pass'}});
  const got=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:2}});assert.equal(calls.length,5);assert.equal(got.repo.scanned_files,2);assert.equal(got.repo.total_files,3);assert(got.repo.truncated);
});
test('truncated public trees fail rather than silently dropping paths',async()=>{
  clearWorldCache();const {fetcher,calls}=network({listing:{tree:[],truncated:true}});await assert.rejects(scanGitHub('org/map',{core,fetcher}),/truncated/);assert.equal(calls.length,3);
});
test('404, 403/429 quota, malformed metadata, size and integrity errors are actionable',async()=>{
  for(const [res,pattern] of [[new Response(null,{status:404}),/not found/],[new Response(null,{status:403,headers:{'x-ratelimit-remaining':'0'}}),/limited anonymous/],[new Response(null,{status:429,headers:{'retry-after':'120'}}),/2 min/],[new Response(null,{status:403}),/refused/],[new Response('garbage'),/unreadable/],[Response.json({private:true}),/only reads public/],[new Response('x'.repeat(LIMITS.metaBytes+1),{headers:{'content-length':'1'}}),/size limit/]]){
    clearWorldCache();const {fetcher,calls}=network({intercept:()=>res});await assert.rejects(scanGitHub('org/map',{core,fetcher}),pattern);assert.equal(calls.length,1);
  }
  clearWorldCache();const {fetcher}=network({intercept:url=>url.startsWith('https://raw.githubusercontent.com/')?new Response('x'):null});
  await assert.rejects(scanGitHub('org/map',{core,fetcher}),/did not match/);
});
test('aborted request makes zero network calls',async()=>{
  clearWorldCache();const {fetcher,calls}=network();const c=new AbortController();c.abort();
  await assert.rejects(scanGitHub('org/map',{core,fetcher,signal:c.signal.aborted?c.signal:null}),{name:'AbortError'});assert.equal(calls.length,0);
});

test('full browser transport equals the on-disk CLI for the same pinned bytes and limits',async()=>{
  clearWorldCache();
  const files={'main.ts':"export {walk} from './src/road'\r\n",'src/road.ts':"import '../main'; // TODO\nexport function walk() {}",
    '.github/example.yml':'# FIXME: review\n','README.md':'# Atlas\n','bad.txt':new Uint8Array([255,254]),'vendor/skip.js':'ignored'};
  const root=mkdtempSync(join(tmpdir(),'repoquest-parity-'));
  try{
    assert.equal(spawnSync('git',['init','--quiet','--template=',root]).status,0);
    for(const [path,bytes] of Object.entries(files)){const dst=join(root,path);mkdirSync(dirname(dst),{recursive:true});writeFileSync(dst,bytes)}
    const {fetcher}=network({files});const got=await scanGitHub('org/map',{core,fetcher});
    const script=fileURLToPath(new URL('../skills/repoquest/scripts/scan.py',import.meta.url));
    const run=spawnSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-I',script,root,'--name','map','--commit',SHA,'--no-history','--max-files',String(LIMITS.files),'--max-bytes',String(LIMITS.bytes),'--per-file',String(LIMITS.perFile)],{encoding:'utf8'});
    assert.equal(run.error,undefined);assert.equal(run.status,0,run.stderr);assert.deepEqual(got,JSON.parse(run.stdout));
  }finally{rmSync(root,{recursive:true,force:true})}
});

test('invalid text reads do not consume the accepted-file count',async()=>{
  clearWorldCache();const bytes={'a.py':new Uint8Array([0]),'b.py':'pass','c.py':'pass'};
  const {fetcher,calls}=network({files:bytes});
  const got=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:2}});
  const expected=core.scan(new Map(Object.entries(bytes).map(([p,b])=>[p,typeof b==='string'?raw(b):b])),{name:'map',commit:SHA,maxFiles:2,maxBytes:LIMITS.bytes,perFile:LIMITS.perFile});
  assert.deepEqual(got,expected);assert.equal(calls.length,6);
});
test('attempt budget stays hard when binary files consume it',async()=>{
  clearWorldCache();const bytes={'a.py':new Uint8Array([0]),'b.py':'pass','c.py':'pass'};
  const {fetcher,calls}=network({files:bytes});
  const got=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:2,fetches:2}});
  assert.equal(calls.length,5);assert.equal(got.repo.scanned_files,1);assert.equal(got.repo.total_files,3);assert(got.repo.truncated);
  assert(got.warnings.some(w=>/request budget/.test(w)));
});
test('reject duplicate eligible tree paths before fetching blobs',async()=>{
  clearWorldCache();const file={path:'same.py',size:4,type:'blob',mode:'100644',sha:blob(0)};
  const {fetcher,calls}=network({listing:{tree:[file,{...file,sha:blob(1)}]}});
  await assert.rejects(scanGitHub('org/map',{core,fetcher}),/duplicate file path/);assert.equal(calls.length,3);
});

test('encodes raw path segments and never falls back after a quota refusal',async()=>{
  clearWorldCache();const {fetcher,calls}=network({files:{'nested/lamp #1?.py':'pass'}});
  assert.equal((await scanGitHub('org/map',{core,fetcher})).files[0].path,'nested/lamp #1?.py');
  assert.equal(calls.at(-1),'https://raw.githubusercontent.com/org/map/'+SHA+'/nested/lamp%20%231%3F.py');
  clearWorldCache();const refused=network({intercept:url=>url.includes('git/trees/')?new Response(null,{status:429}):null});
  await assert.rejects(scanGitHub('org/map',{core,fetcher:refused.fetcher}),/limited anonymous/);
  assert.equal(refused.calls.length,3);assert(refused.calls.every(url=>url.startsWith(P)));
});

test('same-size wrong content is rejected before building or caching',async()=>{
  clearWorldCache();const altered=network({files:{'main.py':'pass'},intercept:u=>u.startsWith('https://raw.githubusercontent.com/')?new Response('oops'):null});
  await assert.rejects(scanGitHub('org/map',{core,fetcher:altered.fetcher}),/did not match/);
  assert.equal(altered.calls.length,4);
  const valid=network({files:{'main.py':'pass'}});assert.equal((await scanGitHub('org/map',{core,fetcher:valid.fetcher})).files.length,1);
  assert.equal(valid.calls.length,4);
});

test('encoded wire lengths may exceed the decoded size, including empty files',async()=>{
  // Browser Fetch has already decoded the body. Content-Length still describes
  // the encoded wire and may be visible even when Content-Encoding isn't.
  for(const encoding of [undefined,'gzip']){
    clearWorldCache();
    const files={'empty.py':'','main.py':'pass'};
    const wireHeaders={ 'content-length': '24', ...(encoding ? {'content-encoding': encoding} : {}) };
    const {fetcher,calls}=network({files,intercept:url=>{
      if(url.endsWith('/empty.py'))return new Response('',{headers:wireHeaders});
      if(url.endsWith('/main.py'))return new Response('pass',{headers:wireHeaders});
      return null;
    }});
    const got=await scanGitHub('org/map',{core,fetcher});
    assert.deepEqual(got,core.scan(new Map([['empty.py',raw('')],['main.py',raw('pass')]]),{name:'map',commit:SHA}));
    assert.equal(calls.length,5);
  }
});

test('decoded streams that exceed the pinned size are cancelled even with a small wire length',async()=>{
  clearWorldCache();let cancelled=false;
  const oversized=new ReadableStream({
    start(controller){controller.enqueue(raw('pass'));controller.enqueue(raw('!'));},
    cancel(){cancelled=true}
  });
  const {fetcher,calls}=network({files:{'main.py':'pass'},intercept:url=>url.endsWith('/main.py')
    ?new Response(oversized,{headers:{'content-length':'2','content-encoding':'gzip'}}):null});
  await assert.rejects(scanGitHub('org/map',{core,fetcher}),/size limit/);
  assert.equal(cancelled,true);assert.equal(calls.length,4);
});

test('generated worlds consume neither eligibility nor a raw read in a RepoQuest source tree',async()=>{
  clearWorldCache();
  const files={'skills/repoquest/assets/template.html':'template','examples/sources.json':'[]','web/gallery.json':'[]',
    'web/worlds/tiny/index.html':'x'.repeat(LIMITS.perFile+1),'web/worlds/tiny/note.html':'authored',
    'media/capture-manifest.json':'{}','media/legend/sources.json':'[]','media/star-history.json':'[]',
    'media/curate.py':'pass','web/index.html':'home'};
  const {fetcher,calls}=network({files});const world=await scanGitHub('org/map',{core,fetcher});
  const paths=['examples/sources.json','media/curate.py','skills/repoquest/assets/template.html','web/index.html','web/worlds/tiny/note.html'];
  assert.deepEqual(world.files.map(f=>f.path),paths);assert.equal(world.repo.total_files,5);assert.equal(world.repo.truncated,false);
  assert.deepEqual(calls.slice(3).map(u=>decodeURIComponent(new URL(u).pathname.split('/').slice(4).join('/'))),paths);
  assert.deepEqual(core.scan(new Map(Object.entries(files).map(([p,b])=>[p,raw(b)])),{name:'map',commit:SHA}),world);
  clearWorldCache();delete files['examples/sources.json'];files['web/worlds/tiny/index.html']='authored index';
  const other=network({files});const ordinary=await scanGitHub('org/map',{core,fetcher:other.fetcher});
  assert.equal(ordinary.repo.total_files,Object.keys(files).length);
  assert.ok(ordinary.files.some(f=>f.path==='web/worlds/tiny/index.html'));
});

test('default raw attempt and accepted limits handle 80 text files, including when input is binary',async()=>{
  assert.equal(LIMITS.files,80);assert.equal(LIMITS.fetches,80);
  assert.equal(LIMITS.bytes,2*1024*1024);assert.equal(LIMITS.perFile,128*1024);assert.equal(LIMITS.timeout,90000);
  const files=Object.fromEntries(Array.from({length:81},(_,i)=>['f'+String(i).padStart(2,'0')+'.txt','row']));
  for(const first of ['text',new Uint8Array([0])]){
    clearWorldCache();files['f00.txt']=first;
    const {calls,fetcher}=network({files});const world=await scanGitHub('org/map',{core,fetcher});
    assert.equal(calls.length,83);assert.equal(world.repo.total_files,81);
    assert.equal(world.repo.scanned_files,typeof first==='string'?80:79);assert.equal(world.repo.truncated,true);
    assert.equal(world.files.at(-1).path,'f79.txt');
  }
});

test('decoded aggregate and oversize bounds skip reads, but do not hide eligible path counts',async()=>{
  clearWorldCache();
  const files={'00-huge.txt':'x'.repeat(LIMITS.perFile+1),...Object.fromEntries(Array.from({length:17},(_,i)=>['f'+String(i).padStart(2,'0')+'.txt','x'.repeat(LIMITS.perFile)]))};
  const {calls,fetcher}=network({files});const world=await scanGitHub('org/map',{core,fetcher});
  assert.equal(world.files.length,16);assert.equal(world.repo.total_files,18);assert.ok(world.repo.truncated);
  assert.equal(calls.length,19);assert.equal(world.files.reduce((n,f)=>n+f.bytes,0),LIMITS.bytes);
  assert.ok(!calls.some(url=>url.endsWith('/00-huge.txt')||url.endsWith('/f16.txt')));
});

test('coverage distinguishes omitted paths from fully checked non-text files',()=>{
  assert.equal(coverageNote({scanned_files:1,total_files:1,truncated:false}),'Showing 1 of 1 eligible file.');
  assert.match(coverageNote({scanned_files:39,total_files:40,truncated:false}),/Showing 39 of 40 eligible files.*non-UTF-8/);
  assert.match(coverageNote({scanned_files:80,total_files:91,truncated:true}),/Showing 80 of 91 eligible files.*local CLI.*1,000/);
});

test('generated exclusions do not bypass duplicate or malformed tree-entry checks',async()=>{
  const files={'skills/repoquest/assets/template.html':'template','examples/sources.json':'[]','web/gallery.json':'[]','web/worlds/small/index.html':'export'};
  const tree=Object.entries(files).map(([path,text])=>({path,type:'blob',mode:'100644',sha:gitID(raw(text)),size:raw(text).length}));
  const exportEntry=tree.at(-1);
  for(const entries of [[...tree,exportEntry],tree.map(e=>e===exportEntry?{...e,sha:'broken'}:e)]){
    clearWorldCache();const {fetcher,calls}=network({files,listing:{tree:entries}});
    await assert.rejects(scanGitHub('org/map',{core,fetcher}),/duplicate file path|invalid file entry/);
    assert.equal(calls.length,3);
  }
});

test('a capped map opens source districts, follows real imports, and leaves documentation last',async()=>{
  clearWorldCache();
  const files=Object.fromEntries(Array.from({length:40},(_,i)=>['docs/'+i+'.md','guide']));
  Object.assign(files,{
    'cmd/main.py':'from util import token\n','src/index.js':"import './routes.js'\n",
    'src/aaa.js':'// unrelated','src/routes.js':"export function serve(){}\n",
    'util/token.py':'def token(): pass','tests/test_entry.py':'import util.token',
    'examples/demo/index.js':"import './../../src/routes.js'"
  });
  const {fetcher,calls}=network({files});
  const world=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:4}});
  const paths=['cmd/main.py','src/index.js','src/routes.js','util/token.py'];
  assert.deepEqual(world.files.map(r=>r.path),paths);
  assert.deepEqual(world.files[0].imports,['util/token.py']);
  assert.deepEqual(world.files[1].imports,['src/routes.js']);
  assert.equal(world.repo.total_files,Object.keys(files).length);
  assert.equal(world.repo.truncated,true);assert.equal(calls.length,3+paths.length);
  const all=new Map(Object.entries(files).reverse().map(([p,t])=>[p,raw(t)]));
  assert.deepEqual(world,core.scan(all,{name:'map',commit:SHA,maxFiles:4}));
  const code="import json,runpy,sys; d=json.load(sys.stdin); scan=runpy.run_path(sys.argv[1])['scan_files']; print(json.dumps(scan({p:v.encode() for p,v in d.items()},name='map',commit=sys.argv[2],max_files=4)))";
  const script=fileURLToPath(new URL('../skills/repoquest/scripts/scan.py',import.meta.url));
  const run=spawnSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-c',code,script,SHA],{input:JSON.stringify(files),encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);assert.deepEqual(world,JSON.parse(run.stdout));
});

test('directory imports resolve the local index, never a quoted pseudo-import',async()=>{
  clearWorldCache();
  const files={'index.js':"module.exports = require('./lib/app')",
    'lib/app.js':'module.exports = 1','test/client.js':"const app = require('..');",
    'test/quoted.js':"const message = \"require('..')\";"};
  const {fetcher}=network({files});const world=await scanGitHub('org/map',{core,fetcher});
  const index=Object.fromEntries(world.files.map(f=>[f.path,f.imports]));
  assert.deepEqual(index['index.js'],['lib/app.js']);
  assert.deepEqual(index['test/client.js'],['index.js']);assert.deepEqual(index['test/quoted.js'],[]);
});

test('a single large workspace package cannot crowd out other source districts',async()=>{
  clearWorldCache();
  const files={'packages/alpha/src/index.ts':"import './z.ts'",'packages/alpha/src/z.ts':'export const z=1',
    'packages/beta/src/index.ts':'export const b=2','packages/alpha/examples/index.ts':'export const demo=3'};
  for(let i=0;i<20;i++)files['packages/alpha/src/a'+i+'.ts']='// support';
  const {fetcher}=network({files}), world=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:3}});
  assert.deepEqual(world.files.map(f=>f.path),['packages/alpha/src/index.ts','packages/alpha/src/z.ts','packages/beta/src/index.ts']);
  assert.deepEqual(world.files[0].imports,['packages/alpha/src/z.ts']);
});

test('every viable source district gets another chance after an unreadable seed',async()=>{
  const source={'lib/fallback.js':'export const a=1','src/main.js':"import './a.js';\nimport './b.js';\nimport './c.js';",
    'src/a.js':'export const a=1','src/b.js':'export const b=2','src/c.js':'export const c=3','docs/guide.md':'guide'};
  const seedCases=[
    {name:'per-file limit',seed:new Uint8Array(LIMITS.perFile+1),bytes:LIMITS.bytes,read:false},
    {name:'aggregate budget',seed:raw('x'.repeat(201)),bytes:200,read:false},
    {name:'binary',seed:new Uint8Array([0]),bytes:LIMITS.bytes,read:true},
    {name:'invalid UTF-8',seed:new Uint8Array([255]),bytes:LIMITS.bytes,read:true}
  ];
  const script=fileURLToPath(new URL('../skills/repoquest/scripts/scan.py',import.meta.url));
  const py='import base64,json,runpy,sys; d=json.load(sys.stdin); scan=runpy.run_path(sys.argv[1])["scan_files"]; print(json.dumps(scan({p:base64.b64decode(v) for p,v in d.items()}, name="map", commit=sys.argv[2], max_files=3, max_bytes=int(sys.argv[3]))))';
  for(const item of seedCases){
    clearWorldCache();
    const files={'lib/index.js':item.seed,...source};
    const {fetcher,calls}=network({files});
    const limits={files:3,bytes:item.bytes};
    const world=await scanGitHub('org/map',{core,fetcher,limits});
    const paths=['lib/fallback.js','src/a.js','src/main.js'];
    assert.deepEqual(world.files.map(r=>r.path),paths,item.name);
    assert.deepEqual(world.files[2].imports,['src/a.js'],item.name);
    assert.equal(world.repo.truncated,true);
    assert.deepEqual(calls.slice(3).map(url=>url.slice(url.lastIndexOf('/'+SHA+'/')+SHA.length+2)),
      [...(item.read?['lib/index.js']:[]),'src/main.js','lib/fallback.js','src/a.js'],item.name);
    const records=new Map(Object.entries(files).map(([p,v])=>[p,typeof v==='string'?raw(v):v]));
    assert.deepEqual(world,core.scan(records,{name:'map',commit:SHA,maxFiles:3,maxBytes:item.bytes}),item.name);
    const payload=JSON.stringify(Object.fromEntries([...records].map(([p,v])=>[p,Buffer.from(v).toString('base64')])));
    const run=spawnSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-c',py,script,SHA,String(item.bytes)],{input:payload,encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    assert.deepEqual(world,JSON.parse(run.stdout),item.name);
  }
});

test('failed seed retries are balanced across districts within the request cap',async()=>{
  clearWorldCache();
  const files={'lib/index.js':new Uint8Array([0]),'lib/a.js':new Uint8Array([255]),'lib/b.js':'export const b=2',
    'src/main.js':"import './a.js'",'src/a.js':'export const a=1'};
  const {fetcher,calls}=network({files});
  const world=await scanGitHub('org/map',{core,fetcher,limits:{files:3,fetches:3}});
  assert.deepEqual(world.files.map(r=>r.path),['src/main.js']);
  assert.equal(calls.length,6);
  assert.deepEqual(calls.slice(3).map(url=>url.slice(url.lastIndexOf('/'+SHA+'/')+SHA.length+2)),
    ['lib/index.js','src/main.js','lib/a.js']);
  assert.ok(world.warnings.some(w=>w.includes('request budget')));
});

test('cancelling during the final blob digest neither returns nor caches a world',async()=>{
  clearWorldCache();
  const controller=new AbortController(),subtle=globalThis.crypto.subtle,digest=subtle.digest;
  const own=Object.getOwnPropertyDescriptor(subtle,'digest');
  let verified=false;
  Object.defineProperty(subtle,'digest',{configurable:true,value:async function(...args){
    const result=await digest.apply(this,args);
    verified=true;controller.abort();return result;
  }});
  try{
    const {fetcher,calls}=network({files:{'main.py':'print(1)'}});
    await assert.rejects(scanGitHub('org/map',{core,fetcher,signal:controller.signal}),{name:'AbortError'});
    assert.equal(verified,true);assert.equal(calls.length,4);
  }finally{
    if(own)Object.defineProperty(subtle,'digest',own);else delete subtle.digest;
  }
  const again=network({files:{'main.py':'print(1)'}});
  assert.equal((await scanGitHub('org/map',{core,fetcher:again.fetcher})).files.length,1);
  assert.equal(again.calls.length,4,'the cancelled scan must not populate the derived world cache');
});

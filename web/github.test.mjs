import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseRepo,sharedTarget,scanGitHub,clearWorldCache,coverageNote,LIMITS} from './github.mjs';
import * as core from './scan.mjs';
const SHA='a'.repeat(40),TREE='b'.repeat(40),blob=n=>String(n).padStart(40,'0');
const raw=s=>new TextEncoder().encode(s), P='https://api.github.com/repos/org/map';
const gitID=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
function network({files={'a.py':'import b\n','b.py':'# FIXME\n'},meta,listing,intercept,token=''}={}){
  const calls=[],records=Object.entries(files),index=new Map(records.map(([p,data])=>[p,typeof data==='string'?raw(data):data]));
  const list=listing||{truncated:false,tree:records.map(([path],i)=>({path,sha:gitID(index.get(path)),size:index.get(path).length,type:'blob',mode:'100644'}))};
  const fetcher=async(url,opts)=>{
    calls.push(url);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,url===P?'follow':'error');assert.equal(opts.referrerPolicy,'no-referrer');
    if(token&&url.startsWith('https://api.github.com/'))assert.equal(opts.headers.Authorization,'Bearer '+token);
    else assert.equal(opts.headers.Authorization,undefined);
    for(const key of Object.keys(opts.headers))assert.ok(['Accept','Authorization','Range'].includes(key));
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
test('a renamed public repository pins the validated canonical owner and never follows source redirects',async()=>{
  clearWorldCache();const canonical='https://api.github.com/repos/new-owner/new-name',body=raw('def entry(): pass');
  const build=(data,url)=>{const r=Response.json(data);if(url)Object.defineProperty(r,'url',{value:url});return r;};
  const calls=[];let resolved;
  const fetcher=async(url,options)=>{
    calls.push(url);
    assert.equal(options.redirect,url===P?'follow':'error');
    assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
    if(url===P)return build({name:'new-name',full_name:'new-owner/new-name',private:false,default_branch:'main'},'https://api.github.com/repositories/123');
    if(url===canonical+'/commits?sha=main&per_page=1')return build([{sha:SHA,commit:{tree:{sha:TREE}}}]);
    if(url===canonical+'/git/trees/'+TREE+'?recursive=1')return build({tree:[{path:'entry.py',sha:gitID(body),type:'blob',mode:'100644',size:body.length}],truncated:false});
    if(url===`https://raw.githubusercontent.com/new-owner/new-name/${SHA}/entry.py`){assert.equal(options.headers.Authorization,undefined);return new Response(body);}
    throw Error('Unexpected URL '+url);
  };
  const world=await scanGitHub('org/map',{core,fetcher,token:'fixture-test-token',resolved:value=>{resolved=value}});
  assert.equal(world.repo.name,'new-name');assert.equal(resolved.repository,'new-owner/new-name');assert.equal(calls.length,4);
  clearWorldCache();
  await assert.rejects(scanGitHub('org/map',{core,fetcher:async()=>build({private:false,default_branch:'main',name:'map'},'https://elsewhere.test/repos/org/map')}),/unexpected repository redirect/);
  await assert.rejects(scanGitHub('org/map',{core,fetcher:async()=>build({private:false,default_branch:'main',name:'map',full_name:'https://github.com/org/map/tree/main'},'https://api.github.com/repositories/123')}),/invalid repository identity/);
});

test('does not fetch symlinks, submodules, dependencies, or files above bounds',async()=>{
  clearWorldCache();const regular=(path,size=4)=>({path,size,sha:gitID(raw('pass')),type:'blob',mode:'100644'});
  const listing={tree:[regular('a.py'),regular('vendor/x.py'),{...regular('link.py'),mode:'120000'},{...regular('sub.py'),type:'commit',mode:'160000'},regular('x.md',LIMITS.perFile+1)]};
  const {fetcher,calls}=network({files:{'a.py':'pass'},listing});const got=await scanGitHub('org/map',{core,fetcher});
  assert.equal(got.repo.total_files,2);assert.equal(got.repo.truncated,true);assert.deepEqual(got.files.map(r=>r.path),['a.py']);assert.equal(calls.length,4);
});
test('stops at hard file count, reports omissions, never substitutes a guessed world',async()=>{
  clearWorldCache();const {fetcher,calls}=network({files:{'a.py':'pass','b.py':'pass','c.py':'pass'}});
  const got=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:2}});assert.equal(calls.length,5);assert.equal(got.repo.scanned_files,2);assert.equal(got.repo.total_files,3);assert(got.repo.truncated);
});
test('a truncated recursive tree uses its shallow source tree, never claims complete coverage',async()=>{
  clearWorldCache();
  const code='pass',sub='c'.repeat(40);
  const {fetcher,calls}=network({files:{'src/app.py':code},listing:{tree:[],truncated:true},intercept:url=>{
    if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[{path:'src',sha:sub,type:'tree',mode:'040000'}],truncated:false});
    if(url===P+'/git/trees/'+sub+'?recursive=1')return Response.json({sha:sub,tree:[{path:'app.py',sha:gitID(raw(code)),type:'blob',mode:'100644',size:4}],truncated:false});
  }});
  const got=await scanGitHub('org/map',{core,fetcher});
  assert.equal(got.repo.tree_sampled,true);assert.equal(got.repo.truncated,true);assert.equal(got.repo.total_files,1);
  assert.deepEqual(got.files.map(r=>r.path),['src/app.py']);assert.match(coverageNote(got.repo),/discovered.*sampled tree/);
  assert.equal(calls.length,6);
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
  assert.equal(LIMITS.bytes,2*1024*1024);assert.equal(LIMITS.perFile,128*1024);assert.equal(LIMITS.timeout,9000);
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
  const world=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:4,concurrency:1}});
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
  const {fetcher}=network({files}), world=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:3,concurrency:1}});
  assert.deepEqual(world.files.map(f=>f.path),['packages/alpha/src/index.ts','packages/alpha/src/z.ts','packages/beta/src/index.ts']);
  assert.deepEqual(world.files[0].imports,['packages/alpha/src/z.ts']);
});

test('a dense import trail cannot consume the map from a single nested folder',async()=>{
  clearWorldCache();
  const files={},areas=['base','editor','platform','workbench'];
  for(const area of areas)for(let i=0;i<(area==='base'?10:25);i++)files[`src/vs/${area}/common/ordinary${i}.ts`]='export const n=1;';
  const imports=[];
  for(let i=0;i<65;i++){
    files[`src/vs/base/common/dense/unit${i}.ts`]='export const n=1;';
    imports.push(`import './dense/unit${i}.ts';`);
  }
  files['src/vs/base/common/index.ts']=imports.join('\n');
  const {fetcher}=network({files,meta:{name:'vscode',private:false,default_branch:'trunk/v1'}});
  const world=await scanGitHub('org/map',{core,fetcher});
  assert.equal(world.files.length,80);
  const paths=world.files.map(f=>f.path);
  assert.ok(paths.includes('src/vs/base/common/index.ts'));
  for(const area of areas){
    const count=paths.filter(p=>p.startsWith(`src/vs/${area}/`)).length;
    assert.ok(count>=10&&count<=20,`${area}: ${count}`);
  }
  const dense=paths.filter(p=>p.startsWith('src/vs/base/common/dense/'));
  assert.ok(dense.length>0&&dense.length<=20,`promoted folder: ${dense.length}`);
  assert.deepEqual(world.files.find(f=>f.path==='src/vs/base/common/index.ts').imports.sort(),dense.sort());
});

test('a crowded workspace includes package entry points and leaves devtools for later',async()=>{
  clearWorldCache();
  const files={};
  for(const pkg of ['widget','widget-dom','widget-reconciler','scheduler','shared']){
    files[`packages/${pkg}/index.js`]='export const entry=1;';
    for(let i=0;i<15;i++)files[`packages/${pkg}/src/unit${i}.js`]='export const n=1;';
  }
  for(let p=0;p<22;p++)for(let i=0;i<30;i++)files[`packages/widget-devtools-part${p}/src/unit${i}.js`]='export const n=2;';
  const {fetcher}=network({files,meta:{name:'widget',private:false,default_branch:'trunk/v1'}});
  const world=await scanGitHub('org/map',{core,fetcher});
  assert.equal(world.files.length,80);
  const paths=world.files.map(f=>f.path);
  for(const pkg of ['widget','widget-dom','widget-reconciler','scheduler','shared'])
    assert.ok(paths.includes(`packages/${pkg}/index.js`),pkg);
  assert.ok(!paths.some(p=>p.includes('devtools')),'ancillary tools displaced actual source');
});

test('the Go module root stays on a wide service map so imports can resolve',async()=>{
  clearWorldCache();
  const files={'go.mod':'module example.org/map\n','cmd/apiserver/main.go':'package main\nimport "example.org/map/pkg/api"\nfunc main(){api.Run()}','pkg/api/api.go':'package api\nfunc Run(){}'};
  for(let area=0;area<24;area++)for(let i=0;i<15;i++)files[`pkg/service${area}/unit${i}.go`]='package svc\nfunc Work(){}';
  const {fetcher,calls}=network({files});const world=await scanGitHub('org/map',{core,fetcher});
  assert.equal(world.files.length,80);assert.ok(world.files.some(f=>f.path==='go.mod'));
  assert.equal(calls.find(u=>u.startsWith('https://raw.githubusercontent.com/')).split('/').at(-1),'go.mod');
  const entry=world.files.find(f=>f.path==='cmd/apiserver/main.go');assert.ok(entry);
  assert.ok(entry.imports.includes('pkg/api/api.go'));
});

test('every viable source district gets another chance after an unreadable seed',async()=>{
  const source={'lib/fallback.js':'export const a=1','src/main.js':"import './a.js';\nimport './b.js';\nimport './c.js';",
    'src/a.js':'export const a=1','src/b.js':'export const b=2','src/c.js':'export const c=3','docs/guide.md':'guide'};
  const seedCases=[
    {name:'oversize binary prefix',seed:new Uint8Array(LIMITS.perFile+1),bytes:LIMITS.bytes,read:true},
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
    const limits={files:3,bytes:item.bytes,concurrency:1};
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
  const world=await scanGitHub('org/map',{core,fetcher,limits:{files:3,fetches:3,concurrency:1}});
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

test('shared links accept only public identifiers with optional pinned revision and a relative file',()=>{
  assert.equal(sharedTarget('?ref=landing'),null);
  assert.deepEqual(sharedTarget('?repo=Pallets/click&rev='+SHA+'&file=src%2FC%23%20%26%25.py'),{repository:'Pallets/click',revision:SHA,file:'src/C# &%.py',fresh:false});
  for(const query of ['?repo=','?repo=host/..','?repo=a%0A/b','?repo=foo/bar&repo=x/y','?repo=http://attacker.invalid','?repo=usr:pass@git/repo','?repo=/evil.com/a','?repo=a/b&rev=main','?repo=a/b&file=../x','?repo=a/b&file=x%5Cevil','?repo=a/b&file=x&file=y','?repo=a/b&scan=all']){
    assert.throws(()=>sharedTarget(query),/Invalid world link/);
  }
});
test('a pinned share rejects a mismatching returned commit before reading any tree',async()=>{
  const wrong='d'.repeat(40),n=network({intercept:url=>url.includes('sha='+wrong)?Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]):null});
  await assert.rejects(scanGitHub('org/map',{core,fetcher:n.fetcher,revision:wrong}),/revision in the world link/);
  assert.equal(n.calls.length,2);
});

test('tree URLs resolve the longest real head or tag and only scan the pinned folder',async()=>{
  clearWorldCache();
  const sub='c'.repeat(40),code='pass',path='src/with space/app.py',fsha=gitID(raw(code));
  const {fetcher,calls}=network({files:{[path]:code},intercept:url=>{
    if(url===P+'/git/matching-refs/heads/feature')return Response.json([{ref:'refs/heads/feature/x',object:{sha:SHA,type:'commit'}}]);
    if(url===P+'/git/matching-refs/tags/feature')return Response.json([{ref:'refs/tags/feature',object:{sha:'d'.repeat(40),type:'commit'}}]);
    if(url===P+'/commits?sha='+SHA+'&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
    if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[{path:'src',sha:sub,type:'tree',mode:'040000'}]});
    if(url===P+'/git/trees/'+sub+'?recursive=1')return Response.json({sha:sub,tree:[{path:'with space/app.py',sha:fsha,size:4,type:'blob',mode:'100644'}]});
  }});
  let source;
  const w=await scanGitHub('https://github.com/org/map/tree/feature/x/src',{core,fetcher,resolved:v=>{source=v}});
  assert.deepEqual(source,{repository:'org/map',ref:'feature/x',path:'src'});
  assert.deepEqual(w.files.map(v=>v.path),[path]);assert.ok(calls.at(-1).endsWith('/src/with%20space/app.py'));
  assert.equal(w.repo.commit,SHA);assert.equal(w.repo.total_files,1);
});
test('annotated GitHub tag resolves to a pinned commit',async()=>{
  clearWorldCache();const tag='d'.repeat(40);
  const {fetcher}=network({intercept:url=>{
    if(url===P+'/git/matching-refs/heads/v1')return Response.json([]);
    if(url===P+'/git/matching-refs/tags/v1')return Response.json([{ref:'refs/tags/v1',object:{sha:tag,type:'tag'}}]);
    if(url===P+'/git/tags/'+tag)return Response.json({sha:tag,object:{type:'commit',sha:SHA}});
    if(url===P+'/commits?sha='+SHA+'&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
  }});
  assert.equal((await scanGitHub('https://github.com/org/map/tree/v1',{core,fetcher})).repo.commit,SHA);
});
test('false scope folders and ambiguous invalid URLs never fetch arbitrary hosts',async()=>{
  for(const input of ['https://github.com/org/map/tree/main/%2e%2e/a','https://github.com/org/map/tree/main/%252e%252e','https://github.com/org/map/tree/main/a?token=x','https://github.com/org/map/tree/main//x','https://github.com/org/map/tree/main/%2F'])assert.throws(()=>parseRepo(input));
  for(const q of ['?repo=org/map&path=../a','?repo=org/map&ref=evil%00','?repo=org/map&path=src&file=outside.js','?repo=org/map&path=src&path=a'])assert.throws(()=>sharedTarget(q));
  clearWorldCache();const {fetcher,calls}=network({intercept:url=>url===P+'/git/trees/'+TREE?Response.json({sha:TREE,tree:[{path:'a.py',sha:'d'.repeat(40),type:'blob',mode:'100644'}]}):null});
  await assert.rejects(scanGitHub('org/map',{core,fetcher,path:'a.py'}),/folder.*not found/);
  assert.equal(calls.length,3);
});
test('personal token only reaches exact API origin and private repositories are refused before tree reads',async()=>{
  const token='fake-public-token';
  clearWorldCache();let networked=network({token});
  await scanGitHub('org/map',{core,fetcher:networked.fetcher,token});
  assert.equal(networked.calls.length,5);
  clearWorldCache();networked=network({token,meta:{private:true,default_branch:'main',name:'map'}});
  await assert.rejects(scanGitHub('org/map',{core,fetcher:networked.fetcher,token}),/only reads public/);
  assert.equal(networked.calls.length,1);
});
test('403 and 429 transport the header deadline, local clock and minutes without guessing',async t=>{
  const now=Date.UTC(2027,0,4,9,12,3), reset=now/1000+125;
  t.mock.method(Date,'now',()=>now);
  for(const [status,headers,message,at] of [
    [403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(reset)},'',reset*1000],
    [429,{'retry-after':'61'},'',now+61000],
    [403,{'retry-after':new Date(now+91000).toUTCString()},'',now+91000],
    [429,{'retry-after':'60','x-ratelimit-reset':String(reset)},'',reset*1000],
    [429,{'retry-after':'0'},'',now],
    [403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(now/1000-1)},'',now-1000],
    [403,{},'API rate limit exceeded for this address.',null],
    [403,{},'You have exceeded a secondary rate limit. Please wait.',null],
    [429,{},'',null],
    [429,{'retry-after':'1.1','x-ratelimit-reset':'invalid'},'',null],
  ]){
    const {fetcher,calls}=network({intercept:()=>Response.json({message},{status,headers})});
    await assert.rejects(scanGitHub('org/map',{core,fetcher}),error=>{
      assert.equal(error.name,'RateLimitError');assert.equal(error.retryAt,at);
      if(at!==null){
        const clock=new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'});
        assert.ok(error.message.includes(clock),error.message);
        assert.ok(error.message.includes(Math.max(0,Math.ceil((at-now)/60000))+' min'),error.message);
      }else{
        assert.match(error.message,Object.keys(headers).length?/no usable retry time/i:/no retry time header/i);
        assert.doesNotMatch(error.message,/retry later|\d+ min/i);
      }
      return true;
    });
    assert.deepEqual(calls,[P]);
  }
});
test('forbidden access is not mistaken for quota when GitHub also sends routine reset metadata',async()=>{
  const {fetcher}=network({intercept:()=>Response.json({message:'Resource not accessible by integration'},{
    status:403,headers:{'x-ratelimit-remaining':'49','x-ratelimit-reset':'1893456000'}})});
  await assert.rejects(scanGitHub('org/map',{core,fetcher}),{name:'Error',message:/GitHub refused/});
});
test('a successful last quota unit never starts another request or another origin',async()=>{
  clearWorldCache();
  const {fetcher,calls}=network({intercept:url=>url===P?Response.json({name:'map',private:false,default_branch:'main'},{headers:{'x-ratelimit-remaining':'0','retry-after':'60'}}):null});
  await assert.rejects(scanGitHub('org/map',{core,fetcher}),error=>{
    assert.equal(error.name,'RateLimitError');assert.ok(error.retryAt>Date.now());return true;
  });
  assert.deepEqual(calls,[P]);
});
test('large metadata uses shallow root, prioritizes source subtrees and omits tests before bulk requests',async()=>{
  clearWorldCache();const src='c'.repeat(40),tests='d'.repeat(40),code='pass';
  const {fetcher,calls}=network({files:{'src/app.py':code},meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000},intercept:url=>{
    if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[
      {path:'tests',sha:tests,type:'tree',mode:'040000'},{path:'src',sha:src,type:'tree',mode:'040000'}]});
    if(url===P+'/git/trees/'+src+'?recursive=1')return Response.json({sha:src,tree:[{path:'app.py',sha:gitID(raw(code)),type:'blob',mode:'100644',size:4}]});
  }});
  const world=await scanGitHub('org/map',{core,fetcher});
  assert.ok(world.repo.tree_sampled);assert.deepEqual(world.files.map(x=>x.path),['src/app.py']);
  assert.ok(!calls.some(url=>url.includes(tests)||url===P+'/git/trees/'+TREE+'?recursive=1'));
});
test('large trees use a bounded wider raw window while ordinary repositories keep six',async()=>{
  const files=Object.fromEntries(Array.from({length:27},(_,i)=>[`src/unit${i}.py`,'def f(): pass']));
  const src='c'.repeat(40),rows=Object.entries(files).map(([path,code])=>({path:path.slice(4),sha:gitID(raw(code)),size:raw(code).length,type:'blob',mode:'100644'}));
  for(const size of [0,300000]){
    clearWorldCache();let active=0,peak=0;
    const net=network({files,meta:{name:'map',private:false,default_branch:'trunk/v1',size},intercept:url=>{
      if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[{path:'src',sha:src,type:'tree',mode:'040000'}]});
      if(url===P+'/git/trees/'+src+'?recursive=1')return Response.json({sha:src,tree:rows});
    }});
    const fetcher=async(url,opts)=>{
      if(!url.startsWith('https://raw.githubusercontent.com/'))return net.fetcher(url,opts);
      active++;peak=Math.max(peak,active);
      try{await new Promise(resolve=>setTimeout(resolve,5));return await net.fetcher(url,opts)}finally{active--}
    };
    const world=await scanGitHub('org/map',{core,fetcher});
    assert.equal(world.files.length,27);assert.equal(peak,size?12:6);
  }
});

test('a rate refusal aborts a wider source wave without new requests or retries',async()=>{
  clearWorldCache();const code='def f(): pass',src='c'.repeat(40),files=Object.fromEntries(Array.from({length:45},(_,i)=>[`src/unit${i}.py`,code]));
  const rows=Object.keys(files).map(path=>({path:path.slice(4),sha:gitID(raw(code)),size:raw(code).length,type:'blob',mode:'100644'}));
  const net=network({files,meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000},intercept:url=>{
    if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[{path:'src',sha:src,type:'tree',mode:'040000'}]});
    if(url===P+'/git/trees/'+src+'?recursive=1')return Response.json({sha:src,tree:rows});
  }});
  let starts=0;const fetcher=async(url,opts)=>{
    if(!url.startsWith('https://raw.githubusercontent.com/'))return net.fetcher(url,opts);
    starts++;
    if(starts===1)return new Response('',{status:429,headers:{'retry-after':'60'}});
    return new Promise((resolve,reject)=>{const aborted=()=>reject(opts.signal.reason);if(opts.signal.aborted)aborted();else opts.signal.addEventListener('abort',aborted,{once:true})});
  };
  await assert.rejects(scanGitHub('org/map',{core,fetcher}),error=>error.name==='RateLimitError');
  assert.ok(starts>=1&&starts<=12,`started ${starts} requests`);
});

test('source prefix is bounded and identifies actual local imports and original size',async()=>{
  if(!core.canSamplePrefix){return}
  clearWorldCache();
  const big=raw('import helper\n'+ 'x=1\n'.repeat(40000)), helper=raw('def answer(): pass\n');
  const {fetcher,calls}=network({files:{'core.py':big,'helper.py':helper},intercept:(url,opts)=>{
    if(url.endsWith('/core.py')){
      assert.equal(opts.headers.Range,'bytes=0-'+(LIMITS.perFile-1));
      return new Response(big.subarray(0,LIMITS.perFile),{status:206,headers:{'Content-Range':'bytes 0-'+(LIMITS.perFile-1)+'/'+big.length}});
    }
  }});
  const w=await scanGitHub('org/map',{core,fetcher});
  const file=w.files.find(f=>f.path==='core.py');
  assert.equal(file.bytes,big.length);assert.ok(file.scanned_bytes>0&&file.scanned_bytes<=LIMITS.perFile);
  assert.deepEqual(file.imports,['helper.py']);assert.ok(calls.length<=5);
});
test('concurrent requests preserve deterministic results independent of completion order',async()=>{
  if(!core.readPlan([], 'map',false).planBatch){return}
  const files=Object.fromEntries(Array.from({length:24},(_,i)=>['f'+String(i).padStart(2,'0')+'.py','def f'+i+'(): pass']));
  async function run(reverse){
    clearWorldCache();let inFlight=0,peak=0;const net=network({files});
    const fetcher=async(url,options)=>{
      if(!url.startsWith('https://raw.githubusercontent.com/'))return net.fetcher(url,options);
      const n=Number(/f(\d+)\.py$/.exec(url)[1]);inFlight++;peak=Math.max(peak,inFlight);
      await new Promise(resolve=>setTimeout(resolve,reverse?(24-n)%7:n%7));inFlight--;
      return net.fetcher(url,options);
    };
    const w=await scanGitHub('org/map',{core,fetcher,limits:{concurrency:4}});
    assert.equal(peak,4);assert.equal(net.calls.length,27);return w;
  }
  assert.deepEqual(await run(false),await run(true));
});

test('a stalled first wave keeps its verified files and fills free slots until the deadline', {timeout:5000}, async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const files=Object.fromEntries(Array.from({length:24},(_,i)=>['src/f'+String(i).padStart(2,'0')+'.ts','export const n='+i]));
  const net=network({files}),started=[],stalled=new Set(['src/f01.ts','src/f04.ts']);
  const first=Promise.withResolvers(),useful=Promise.withResolvers();
  const delayed=async(url,opts)=>{
    if(!url.startsWith('https://raw.githubusercontent.com/'))return net.fetcher(url,opts);
    const p=url.split('/').slice(-2).join('/');started.push(p);
    if(started.length===6)first.resolve();
    if(stalled.has(p))await new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
    return net.fetcher(url,opts);
  };
  const scan=scanGitHub('org/map',{core,fetcher:delayed,limits:{files:23},progress:(_,d)=>{
    if(d.phase==='fetch'&&d.done===21)useful.resolve();
  }});
  await first.promise;t.mock.timers.tick(751);await useful.promise;
  t.mock.timers.tick(LIMITS.timeout);const w=await scan;
  assert.equal(w.files.length,21);assert.equal(started.length,23);
  assert.deepEqual(w.files.map(f=>f.path),started.filter(p=>!stalled.has(p)).sort());
  assert.ok(w.repo.truncated);assert.ok(w.warnings.some(text=>text.includes('time budget')));
  const normal=await scanGitHub('org/map',{core,fetcher:net.fetcher,limits:{files:23}});
  assert.equal(normal.files.length,23,'the time-limited sample must not be cached');
});

test('a timeout after a single verified file cannot produce a misleading successful world', {timeout:5000}, async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const {fetcher}=network({files:{'a.py':'pass','b.py':'pass','c.py':'pass'}});
  const blocked=Promise.withResolvers();
  const delayed=async(url,opts)=>{
    if(url.endsWith('/b.py')){blocked.resolve();await new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));}
    return fetcher(url,opts);
  };
  const scan=scanGitHub('org/map',{core,fetcher:delayed,limits:{concurrency:1}});
  await blocked.promise;t.mock.timers.tick(LIMITS.timeout);
  await assert.rejects(scan,/timed out before enough source files/);
  assert.equal((await scanGitHub('org/map',{core,fetcher,limits:{concurrency:1}})).files.length,3);
});

test('a late entry point cannot swap selected paths after a survey has started', {timeout:5000}, async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const ids=Array.from({length:20},(_,i)=>'z'+i);
  const files={'src/main.ts':ids.map(p=>"import './"+p+".js';").join('\n')};
  for(const stem of [...ids,...Array.from({length:110},(_,i)=>'b'+i)])files['src/'+stem+'.ts']='export const n=1';
  const n=network({files}),entry=Promise.withResolvers(),start=Promise.withResolvers(),nearlyFull=Promise.withResolvers();
  let reads=0;
  const delayed=async(url,opts)=>{
    if(url.startsWith('https://raw.githubusercontent.com/')&&++reads===64)nearlyFull.resolve();
    if(url.endsWith('/src/main.ts')){start.resolve();await entry.promise;}
    return n.fetcher(url,opts);
  };
  const scan=scanGitHub('org/map',{core,fetcher:delayed});
  await start.promise;t.mock.timers.tick(751);await nearlyFull.promise;
  t.mock.timers.tick(300);entry.resolve();const w=await scan;
  assert.equal(w.files.length,80);assert.equal(reads,80);
  clearWorldCache();
  const immediate=network({files});
  const full=await scanGitHub('org/map',{core,fetcher:immediate.fetcher});
  assert.deepEqual(w.files,full.files,'entry point return time must not affect paths or roads');
  const chosen=new Set(w.files.map(f=>f.path));
  const mapped=ids.map(id=>'src/'+id+'.ts').filter(p=>chosen.has(p)).sort();
  assert.deepEqual(w.files.find(f=>f.path==='src/main.ts').imports,mapped);
});

test('declaration and generated stubs remain eligible but cannot displace implementation modules',async()=>{
  for(const suffix of ['.pyi','.gen.ts']){
    clearWorldCache();const impl=Object.fromEntries(Array.from({length:6},(_,i)=>['src/project/core/m'+i+'.ts','export const n=1']));
    const stubs=Object.fromEntries(Array.from({length:8},(_,i)=>['src/a'+i+suffix,'// interface']));
    const mixed=await scanGitHub('org/map',{core,fetcher:network({files:{...stubs,...impl}}).fetcher,limits:{files:4}});
    assert.ok(mixed.files.every(x=>x.path in impl));assert.equal(mixed.files.length,4);
    clearWorldCache();const only=await scanGitHub('org/map',{core,fetcher:network({files:stubs}).fetcher,limits:{files:4}});
    assert.equal(only.files.length,4);assert.ok(only.files.every(x=>x.path in stubs));
  }
});

test('full public repository and tree URLs work in repo shares',()=>{
  const root='https://github.com/owner/name',tree=root+'/tree/feature/x/src';
  const q=v=>'?repo='+encodeURIComponent(v);
  assert.deepEqual(sharedTarget(q(root)),{repository:'owner/name',revision:null,fresh:false,file:null});
  assert.deepEqual(sharedTarget(q(tree)),{repository:'owner/name',revision:null,fresh:true,file:null,inputValue:tree});
  for(const v of [root+'/blob/main/foo',root+'/pull/1',tree+'?private=token'])
    assert.throws(()=>sharedTarget(q(v)),/Invalid world link/);
  assert.throws(()=>sharedTarget(q(tree)+'&ref=main'),/Invalid world link/);
});

test('directory shares do not depend on repository name or a dense import trail',async()=>{
  clearWorldCache();
  const files={},names=['alpha','bravo','charlie','delta'];
  for(const name of names){
    files['src/'+name+'/main.ts']=Array.from({length:32},(_,i)=>"import './nested/f"+i+".js';").join('\n');
    for(let i=0;i<32;i++)files['src/'+name+'/nested/f'+i+'.ts']="import '../../alpha/nested/f0.js';\nimport '../main.js';";
  }
  const {fetcher,calls}=network({files}),w=await scanGitHub('org/map',{core,fetcher});
  assert.equal(w.files.length,80);
  const paths=new Set(w.files.map(f=>f.path));
  for(const n of names){
    assert.equal(w.files.filter(f=>f.path.startsWith('src/'+n+'/')).length,20,n);
    assert.ok(paths.has('src/'+n+'/main.ts'));
  }
  assert.ok(calls.length<=3+LIMITS.fetches);
  assert.ok(w.files.flatMap(r=>r.imports).every(p=>paths.has(p)));
});

test('angle includes require an exact mapped local project namespace, never a system basename',async()=>{
  clearWorldCache();
  const files={'src/main.c':'#include <os/memory.h>\n#include <stdio.h>\n#include <../private/key.h>\n#include <other/memory.h>\n',
    'include/os/memory.h':'typedef int page_t;','include/stdio.h':'','private/key.h':'','lib/memory.h':''};
  const {fetcher}=network({files}),w=await scanGitHub('org/map',{core,fetcher});
  assert.deepEqual(w.files.find(r=>r.path==='src/main.c').imports,['include/os/memory.h']);
});

test('source listings use pinned IDs only, and a last-unit 404 never starts a fallback',async()=>{
  for(const exhausted of [true,false]){
    clearWorldCache();const calls=[],root='c'.repeat(40),body=raw('pass');
    const fetcher=async(url,opts)=>{
      calls.push(url);
      if(url===P)return Response.json({private:false,name:'map',size:90000,default_branch:'main'},{headers:{'x-ratelimit-remaining':'25'}});
      if(url===P+'/commits?sha=main&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:root}}}]);
      if(url===P+'/git/trees/'+root)return exhausted?new Response(null,{status:404,headers:{'x-ratelimit-remaining':'0','retry-after':'90'}}):
        Response.json({sha:root,tree:[{path:'app.py',sha:gitID(body),mode:'100644',type:'blob',size:body.length}]});
      assert.equal(url,'https://raw.githubusercontent.com/org/map/'+SHA+'/app.py');return new Response(body);
    };
    if(exhausted)await assert.rejects(scanGitHub('org/map',{core,fetcher}),{name:'RateLimitError'});
    else assert.deepEqual((await scanGitHub('org/map',{core,fetcher})).files.map(x=>x.path),['app.py']);
    assert.equal(calls.length,exhausted?3:4);assert.ok(!calls.includes(P+'/git/trees/main'));
  }
});

test('a proved staging tree fills a freed source slot; unknown or low quota keeps it sequential',{timeout:5000},async()=>{
  for(const mode of ['overlap','unknown','low','bytes','slots','refused','truncated']){
    clearWorldCache();
    const body=raw('package main'),file=path=>({path,sha:gitID(body),type:'blob',mode:'100644',size:body.length});
    const cmd=blob(1),pkg=blob(2),staging=blob(3),src=blob(4),dir=(path,sha)=>({path,sha,type:'tree',mode:'040000'});
    const opts={core,limits:mode==='bytes'?{treeBytes:3*1024*1024}:mode==='slots'?{concurrency:1}:{}};
    const calls=[],hold=Promise.withResolvers(),atPkg=Promise.withResolvers(),atStage=Promise.withResolvers();
    let pkgFinished=false,overlapped=false;
    const fetcher=async(url,init)=>{
      calls.push(url);
      if(url===P)return Response.json({private:false,name:'map',size:300000,default_branch:'main'});
      if(url===P+'/commits?sha=main&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
      const trees=P+'/git/trees/';
      if(url===trees+TREE)return Response.json({sha:TREE,tree:[dir('cmd',cmd),dir('pkg',pkg),dir('staging',staging)]},
        mode==='unknown'?{}:{headers:{'x-ratelimit-remaining':mode==='low'?'2':'50'}});
      if(url===trees+cmd+'?recursive=1')return Response.json({sha:cmd,tree:[file('cmd.go')]});
      if(url===trees+pkg+'?recursive=1'||url===trees+pkg){atPkg.resolve();await hold.promise;pkgFinished=true;return Response.json({sha:pkg,tree:[file('pkg.go')]});}
      if(url===trees+staging){
        overlapped=!pkgFinished;atStage.resolve();
        if(mode==='refused')return new Response(null,{status:429,headers:{'retry-after':'3'}});
        if(mode==='truncated')return Response.json({sha:staging,truncated:true,tree:[file('incomplete.go')]});
        return Response.json({sha:staging,tree:[dir('src',src)]});
      }
      if(url===trees+src)return Response.json({sha:src,tree:[file('stage.go')]});
      if(url.startsWith('https://raw.githubusercontent.com/org/map/'+SHA+'/'))return new Response(body);
      throw Error('unexpected '+url);
    };
    const result=scanGitHub('org/map',{...opts,fetcher});await atPkg.promise;
    if(['overlap','refused','truncated'].includes(mode))await atStage.promise;
    if(mode==='refused'){await assert.rejects(result,{name:'RateLimitError'});hold.resolve();}
    else{
      hold.resolve();const world=await result;
      assert.deepEqual(world.files.map(f=>f.path).sort(),mode==='truncated'?['cmd/cmd.go','pkg/pkg.go']:['cmd/cmd.go','pkg/pkg.go','staging/src/stage.go']);
      assert.equal(world.repo.tree_sampled,true);assert.match(world.warnings.join(' '),/lower bounds/);
    }
    assert.equal(overlapped,['overlap','refused','truncated'].includes(mode),mode);
    assert.equal(calls.filter(u=>u===P+'/git/trees/'+staging).length,1,mode);
    assert.ok(!calls.includes(P+'/git/trees/main'));
    if(mode==='refused')assert.equal(calls.filter(u=>u.startsWith('https://raw.')).length,0);
  }
});

test('the completed, validated tree precedes every budgeted file, including root manifests',{timeout:5000},async()=>{
  clearWorldCache();
  const areas=['base','platform','editor','workbench'],code={'package.json':'{"name":"project"}'};
  for(const area of areas)for(let n=0;n<25;n++){
    code['src/vs/'+area+'/unit'+n+'.ts']=areas.filter(a=>a!==area).flatMap(a=>[n,(n+1)%25,(n+2)%25].map(i=>"import '../"+a+'/unit'+i+".js';")).join('\n');
  }
  const row=p=>({type:'blob',mode:'100644',path:p,sha:gitID(raw(code[p])),size:raw(code[p]).length}),src=blob(2);
  const enter=Promise.withResolvers(),finishTree=Promise.withResolvers(),seen=[];
  let treeReturned=false;
  const fetcher=async(url,opts)=>{
    if(url===P)return Response.json({private:false,name:'map',size:100000,default_branch:'main'});
    if(url===P+'/commits?sha=main&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
    if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[row('package.json'),{path:'src',type:'tree',mode:'040000',sha:src}]});
    if(url===P+'/git/trees/'+src+'?recursive=1'){
      enter.resolve();await finishTree.promise;treeReturned=true;
      return Response.json({sha:src,tree:Object.keys(code).slice(1).map(p=>({...row(p),path:p.slice(4)}))});
    }
    const prefix='https://raw.githubusercontent.com/org/map/'+SHA+'/';
    assert.ok(url.startsWith(prefix));assert.equal(opts.headers.Authorization,undefined);seen.push(url);
    assert.equal(treeReturned,true);
    return new Response(raw(code[url.slice(prefix.length)]));
  };
  const result=scanGitHub('org/map',{core,fetcher});await enter.promise;assert.deepEqual(seen,[]);finishTree.resolve();
  const world=await result;
  assert.equal(seen.length,80);assert.equal(new Set(seen).size,80);
  const paths=new Set(world.files.map(v=>v.path));assert.equal(paths.size,80);assert.ok(seen.every(url=>paths.has(url.split('/'+SHA+'/')[1])));
  assert.ok(world.files.reduce((n,v)=>n+v.bytes,0)<=LIMITS.bytes);
  assert.ok(world.files.reduce((n,v)=>n+v.imports.length,0)>=150);
  for(const area of areas){const n=[...paths].filter(p=>p.startsWith('src/vs/'+area+'/')).length;assert.ok(n>=18&&n<=20,area+': '+n);}
});

test('a selected root entry is never retried on refusal or integrity failure',async()=>{
  for(const status of [429,200]){
    clearWorldCache();const body=raw('module example.org/project'),calls=[],src=blob(3);
    const fetcher=async(url,opts)=>{
      calls.push(url);
      if(url===P)return Response.json({private:false,name:'map',size:100000,default_branch:'main'});
      if(url===P+'/commits?sha=main&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
      if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[{path:'go.mod',size:body.length,mode:'100644',type:'blob',sha:blob(1)},{path:'src',sha:src,mode:'040000',type:'tree'}]});
      if(url===P+'/git/trees/'+src+'?recursive=1')return Response.json({sha:src,tree:[]});
      if(url.endsWith('/go.mod'))return status===429?new Response(null,{status,headers:{'retry-after':'10'}}):new Response(body);
      throw Error('unexpected '+url);
    };
    await assert.rejects(scanGitHub('org/map',{core,fetcher}),status===429?{name:'RateLimitError'}:/did not match its pinned tree entry/);
    assert.equal(calls.filter(u=>u.startsWith('https://raw.')).length,1);
  }
});

test('no root entry is read before tree validation, regardless of size, scope or authentication',async()=>{
  for(const mode of ['ordinary','token','ref','few-files','low-quota','oversize','symlink','missing-sha','makefile','makefile-oversize','makefile-small-budget']){
    clearWorldCache();const src=blob(4),big=32*1024+1,make=mode.startsWith('makefile'),name=make?'Makefile':'package.json';
    const reg=make?'# build entry\n'.padEnd(mode==='makefile-oversize'?LIMITS.perFile+1:82501,' '):mode==='oversize'?'x'.repeat(big):'{"name":"map"}',impl='export const a=1';
    let treeDone=false,seedEarly=false;const calls=[];
    const row=(path,text)=>({path,type:'blob',mode:'100644',size:raw(text).length,sha:gitID(raw(text))});
    const root=row(name,reg);if(mode==='symlink')root.mode='120000';if(mode==='missing-sha')delete root.sha;
    const fetcher=async(url,opts)=>{
      calls.push(url);
      if(url===P)return Response.json({name:'map',private:false,default_branch:'main',size:200000});
      if(url.startsWith(P+'/commits?'))return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
      if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[root,{path:'src',type:'tree',mode:'040000',sha:src}]},
        mode==='low-quota'?{headers:{'x-ratelimit-remaining':'1'}}:{});
      if(url===P+'/git/trees/'+src+'?recursive=1'){await Promise.resolve();treeDone=true;return Response.json({sha:src,tree:[row('app.ts',impl)]});}
      if(url.endsWith('/'+name)){seedEarly=!treeDone;assert.equal(opts.headers.Authorization,undefined);return new Response(raw(reg));}
      if(url.endsWith('/src/app.ts'))return new Response(raw(impl));
      throw Error('unexpected '+url);
    };
    const result=scanGitHub('org/map',{core,fetcher,token:mode==='token'?'test':'',ref:mode==='ref'?'stable':null,
      limits:mode==='few-files'?{files:12}:mode==='makefile-small-budget'?{bytes:512*1024}:{}});
    if(mode==='missing-sha')await assert.rejects(result,/invalid file entry/);else await result;
    assert.equal(seedEarly,false,mode);
    assert.ok(calls.filter(url=>url.endsWith('/'+name)).length<=1);
  }
});

test('a planned Go module resolves real imports during an exhaustive bounded survey',async()=>{
  clearWorldCache();const src=blob(5),body={'go.mod':'module example.org/map\n','src/api/api.go':'package api\nfunc Run(){}',
    'src/cmd/main.go':'package main\nimport "example.org/map/src/api"\nfunc main(){api.Run()}'};
  const row=(p,base='')=>({path:p.slice(base.length),type:'blob',mode:'100644',size:raw(body[p]).length,sha:gitID(raw(body[p]))});
  const urls=[];const fetcher=async url=>{
    urls.push(url);
    if(url===P)return Response.json({name:'map',private:false,default_branch:'main',size:200000});
    if(url.startsWith(P+'/commits?'))return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
    if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[row('go.mod'),{path:'src',type:'tree',mode:'040000',sha:src}]});
    if(url===P+'/git/trees/'+src+'?recursive=1')return Response.json({sha:src,tree:Object.keys(body).slice(1).map(p=>row(p,'src/'))});
    const f=url.slice(('https://raw.githubusercontent.com/org/map/'+SHA+'/').length);
    assert.ok(Object.hasOwn(body,f));return new Response(raw(body[f]));
  };
  const world=await scanGitHub('org/map',{core,fetcher});assert.deepEqual(world.files.find(r=>r.path==='src/cmd/main.go').imports,['src/api/api.go']);
  assert.equal(urls.filter(u=>u.endsWith('/go.mod')).length,1);assert.equal(world.files.length,3);
});

test('a late systems-layout root samples implementation districts before deep driver trees', {timeout:5000}, async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const roots=['arch','block','drivers','fs','include','init','kernel','mm','net','security','lib'];
  const first=['fs','include','init','kernel','mm','net'];
  const rootShas=new Map(roots.map((name,i)=>[name,blob(i+100)]));
  const nested='e'.repeat(40),code='int main(void) { return 0; }\n';
  const files=Object.fromEntries(roots.flatMap(root=>Array.from({length:25},(_,i)=>[root+'/unit'+i+'.c',code])));
  const row=(path,body)=>({path,sha:gitID(raw(body)),size:raw(body).length,type:'blob',mode:'100644'});
  const tree=(sha,rows)=>Response.json({sha,tree:rows});
  const net=network({files,meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000},intercept:url=>{
    if(url===P+'/git/trees/'+TREE){
      t.mock.timers.tick(5200);
      return tree(TREE,roots.map(path=>({path,sha:rootShas.get(path),type:'tree',mode:'040000'})));
    }
    for(const [root,sha] of rootShas){
      if(url===P+'/git/trees/'+sha){
        if(root==='net')t.mock.timers.tick(1050);
        return tree(sha,[...Object.entries(files).filter(([p])=>p.startsWith(root+'/')).map(([p,b])=>row(p.slice(root.length+1),b)),...(root==='drivers'?[{path:'base',sha:nested,type:'tree',mode:'040000'}]:[])]);
      }
    }
    if(url===P+'/git/trees/'+nested+'?recursive=1')return tree(nested,[]);
  }});
  const world=await scanGitHub('org/map',{core,fetcher:net.fetcher});
  const groups=new Set(world.files.map(file=>file.path.split('/')[0]));
  for(const root of first)assert.ok(groups.has(root),root+' must survive the late tree window');
  assert.equal(world.files.length,80);
  assert.equal(net.calls.filter(x=>x.includes('/git/trees/')).length,7,'a late broad first wave is already sufficient');
  assert.ok(!net.calls.some(x=>x.includes(nested)));
  assert.ok(world.repo.tree_sampled);
});

test('systems survey preserves the timeout warning and does not cache interrupted siblings', {timeout:5000}, async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const names=['fs','include','init','kernel','mm','net'],refs=new Map(names.map((name,i)=>[name,blob(200+i)]));
  const ready=Promise.withResolvers();
  const code='int x;\n',files=Object.fromEntries(names.slice(0,4).flatMap(root=>Array.from({length:25},(_,i)=>[root+'/a'+i+'.c',code])));
  const net=network({files,meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000},intercept:url=>{
    if(url===P+'/git/trees/'+TREE){
      return Response.json({tree:names.map(path=>({path,sha:refs.get(path),type:'tree',mode:'040000'}))});
    }
    for(const root of names.slice(0,4))if(url===P+'/git/trees/'+refs.get(root)){
      return Response.json({tree:Object.keys(files).filter(p=>p.startsWith(root+'/')).map(p=>({path:p.slice(root.length+1),sha:gitID(raw(code)),size:raw(code).length,type:'blob',mode:'100644'}))});
    }
  }});
  let waiting=0;
  const delayed=async(url,opts)=>{
    if(names.slice(4).some(root=>url===P+'/git/trees/'+refs.get(root))){
      if(++waiting===2)ready.resolve();
      return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
    }
    return net.fetcher(url,opts);
  };
  const pending=scanGitHub('org/map',{core,fetcher:delayed});
  await ready.promise;
  // Let the four completed responses be ingested before the cutoff.
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(6501);
  const world=await pending;
  assert.equal(world.files.length,80);
  assert.ok(world.warnings.some(w=>w.includes('time budget')));
  // Rebuild with all roots available. The previous partial map must not be reused.
  const secondFetcher=async(url,opts)=>{
    if(names.slice(4).some(root=>url===P+'/git/trees/'+refs.get(root)))return Response.json({tree:[]});
    return net.fetcher(url,opts);
  };
  const before=net.calls.length,second=await scanGitHub('org/map',{core,fetcher:secondFetcher});
  assert.ok(net.calls.length-before>2);
  assert.ok(!second.warnings.some(w=>w.includes('time budget')));
});

test('a single per-file timeout releases its slot, not its attempt or byte charge', {timeout:5000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const files=Object.fromEntries(Array.from({length:12},(_,n)=>['app'+String(n).padStart(2,'0')+'.py',String(n).padStart(8,'#')]));
  const net=network({files}),stall=Promise.withResolvers(),rawCalls=[];
  let cancelled=0;
  const fetcher=async(url,opts)=>{
    if(url.startsWith('https://raw.')){
      rawCalls.push(url);if(rawCalls.length===1){stall.resolve();return new Response(new ReadableStream({cancel(){cancelled++}}));}
    }
    return net.fetcher(url,opts);
  };
  const result=scanGitHub('org/map',{core,fetcher,limits:{files:10,fetches:10,bytes:80,concurrency:1,fileTimeout:100}});
  await stall.promise;await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(101);const w=await result;
  assert.equal(rawCalls.length,10);assert.equal(new Set(rawCalls).size,10);assert.equal(cancelled,1);
  assert.equal(w.files.length,9);assert.ok(!w.files.some(f=>f.path==='app00.py'));
  assert.match(w.warnings.join(' '),/1 source read was omitted at the file time limit/);
  assert.equal(w.repo.truncated,true);
});

test('a pinned Go workspace discovers the API and schema modules while its source tree is pending',{timeout:5000},async()=>{
  clearWorldCache();const pkg=blob(1),cmd=blob(2),stage=blob(3),src=blob(4),ns=blob(5),api=blob(6),schema=blob(7);
  const held=Promise.withResolvers(),ready=Promise.withResolvers(),requests=[];
  const payload={'go.mod':'module test.org/root\nrequire example.org/api v1.0.0\nreplace example.org/api => ./staging/src/example.org/api\n',
    'go.work':'go 1.22\nuse .\n','cmd/main.go':'package main\nimport "example.org/api"\nfunc main(){api.Visit()}',
    'pkg/probe.go':'package probe','staging/src/example.org/api/go.mod':'module example.org/api','staging/src/example.org/api/visit.go':'package api\nfunc Visit() {}',
    'staging/src/example.org/apimachinery/schema.go':'package schema'};
  const file=(full,path)=>({mode:'100644',type:'blob',path,sha:gitID(raw(payload[full])),size:raw(payload[full]).length});
  const d=(path,sha)=>({mode:'040000',type:'tree',path,sha});
  const data=new Map([
    [TREE,[file('go.mod','go.mod'),file('go.work','go.work'),d('cmd',cmd),d('pkg',pkg),d('staging',stage)]],
    [cmd,[file('cmd/main.go','main.go')]],[pkg,[file('pkg/probe.go','probe.go')]],
    [stage,[d('src',src)]],[src,[d('example.org',ns)]],[ns,[d('api',api),d('apimachinery',schema)]],
    [api,[file('staging/src/example.org/api/go.mod','go.mod'),file('staging/src/example.org/api/visit.go','visit.go')]],[schema,[file('staging/src/example.org/apimachinery/schema.go','schema.go')]],
  ]);
  const fetcher=async(url)=>{
    requests.push(url);const headers={'x-ratelimit-remaining':'47'};
    if(url===P)return Response.json({private:false,name:'map',size:300000,default_branch:'main'},{headers});
    if(url===P+'/commits?sha=main&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}],{headers});
    if(url.startsWith(P+'/git/trees/')){
      const id=url.split('/').at(-1).split('?')[0];assert.ok(data.has(id));
      if(id===pkg)await held.promise;if(id===schema)ready.resolve();
      return Response.json({sha:id,tree:data.get(id)},{headers});
    }
    const root='https://raw.githubusercontent.com/org/map/'+SHA+'/';assert.ok(url.startsWith(root));return new Response(payload[url.slice(root.length)]);
  };
  const result=scanGitHub('org/map',{core,fetcher});
  try {await ready.promise}finally{held.resolve()}
  const world=await result;
  assert.deepEqual(world.files.find(r=>r.path==='cmd/main.go').imports,['staging/src/example.org/api/visit.go']);
  for(const id of [api,schema])assert.equal(requests.filter(u=>u===P+'/git/trees/'+id+'?recursive=1').length,1);
});

test('streaming tree validation fails closed on untrusted rows, bad endings, truncation, refusal and cancellation', {timeout:10000}, async t=>{
  t.mock.timers.enable({apis:['Date']});
  for(const mode of ['complete','malformed','truncated','changed','duplicate','wrong-oid','tail-oid','missing-oid','bad-blob','429','cancel','quota-empty']){
    clearWorldCache();
    const src=blob(700),body=raw('export const value=1;'),plain=raw('export const other=1;');
    const row=(path,b=body)=>({type:'blob',mode:'100644',sha:gitID(b),size:b.length,path});
    const api=P+'/git/trees/'+src,prefix='https://raw.githubusercontent.com/org/map/'+SHA+'/';
    const preview=[],calls=[],raws=[],open=Promise.withResolvers(),controller=new AbortController();
    let stream,doneListing=false,aborted=false;
    const fetcher=async(url,init)=>{
      calls.push(url);
      if(url===P)return Response.json({private:false,name:'map',default_branch:'main',size:350000});
      if(url===P+'/commits?sha=main&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
      if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:[{path:'src',type:'tree',mode:'040000',sha:src}]});
      if(url===api+'?recursive=1'){
        return new Response(new ReadableStream({start(c){stream=c;open.resolve();},cancel(){aborted=true;}}),
          {headers:{'x-ratelimit-remaining': mode==='quota-empty'?'0':'22'}});
      }
      if(url===api){
        assert.ok(['truncated','changed'].includes(mode),mode);
        return Response.json({sha:src,tree:[row(mode==='changed'?'main.ts':'kept.ts',plain)]});
      }
      assert.ok(url.startsWith(prefix));const p=decodeURIComponent(url.slice(prefix.length));raws.push([p,doneListing]);
      assert.equal(init.headers.Authorization,undefined);
      if(mode==='429')return new Response(null,{status:429,headers:{'retry-after':'4'}});
      return new Response(p==='src/kept.ts'?plain:body);
    };
    let settled=false;
    const task=scanGitHub('org/map',{core,fetcher,signal:controller.signal,preview:w=>preview.push(w)})
      .then(w=>({w}),err=>({err})).finally(()=>{settled=true;});
    await open.promise;await new Promise(r=>setImmediate(r));
    t.mock.timers.tick(2600);
    // Escaped quotes/braces and Unicode must not end a JSON string early.
    const good='vs/base/common/brace}"é.ts',invalid=[
      {...row('vs/base/common/symlink.ts'),mode:'120000'},row('vs/base/common/../forbidden.ts'),
      row('vs/base/common/secrets.ts'),row('vs/base/common/stub.d.ts'),...(mode==='bad-blob'?[{...row('vs/base/common/invalid.ts'),sha:'not-an-oid'}]:[])
    ];
    const head=(mode==='missing-oid'?'':',"sha":"'+(mode==='wrong-oid'?blob(701):src)+'"');
    const packet='{"url":"https://api.github.com/repos/org/map/git/trees/'+src+'"'+head+',"tree":['+JSON.stringify(row('main.ts'))+',';
    stream.enqueue(raw(packet));await new Promise(r=>setImmediate(r));
    t.mock.timers.tick(125);
    // Deliberately split a quoted field and a multibyte UTF-8 code unit.
    const rows=raw([...invalid,row(good)].map(e=>JSON.stringify(e)).join(','));
    const i=rows.indexOf(0xc3);stream.enqueue(rows.subarray(0,i+1));
    await new Promise(r=>setImmediate(r));if(!aborted)stream.enqueue(rows.subarray(i+1));await new Promise(r=>setImmediate(r));
    assert.deepEqual(preview,[],mode);assert.equal(settled,false,mode);
    assert.deepEqual(raws,[],mode+' must wait for the entire tree');
    if(mode==='cancel'){controller.abort();assert.equal((await task).err.name,'AbortError');assert.ok(aborted);continue;}
    doneListing=true;
    const suffix=mode==='malformed'?',{"path":':(mode==='duplicate'?','+JSON.stringify(row('main.ts')):'')+
      '],"truncated":'+(['truncated','changed'].includes(mode)?'true':'false')+(mode==='tail-oid'?',"sha":"'+blob(701)+'"':'')+'}';
    stream.enqueue(raw(suffix));stream.close();const {w,err}=await task;
    assert.deepEqual(preview,[],mode);
    assert.ok(raws.every(([,full])=>full),mode);
    if(mode==='429'){assert.equal(err.name,'RateLimitError');assert.ok(raws.length<=6);}
    else if(mode==='complete'||mode==='missing-oid'){assert.ok(w,err?.message);assert.ok(w.files.find(f=>f.path==='src/'+good));}
    else if(mode==='truncated')assert.deepEqual(w.files.map(f=>f.path),['src/kept.ts']);
    else if(mode==='wrong-oid'||mode==='tail-oid')assert.match(err.message,/pinned file tree/);
    else if(mode==='bad-blob')assert.match(err.message,/invalid file entry/);
    else if(mode==='quota-empty')assert.equal(err.name,'RateLimitError');
    else if(mode==='changed')assert.match(err.message,/pinned tree entry/);
    else if(mode==='duplicate')assert.match(err.message,/duplicate/);
    else assert.match(err.message,/unreadable repository metadata/);
    assert.equal(new Set(raws.map(x=>x[0])).size,raws.length,mode);
    assert.equal(calls.filter(u=>u===api+'?recursive=1').length,1,mode);
  }
});

test('a system header tree uses the freed include slot before slow siblings finish', {timeout:5000}, async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['setTimeout','Date']});
  const names=['fs','include','init','kernel','mm','net'],refs=new Map(names.map((name,i)=>[name,blob(300+i)]));
  const ns=blob(397),header='include/linux/types.h',code='#include <linux/types.h>\nint run(void);\n';
  const files=Object.fromEntries(names.filter(name=>name!=='include')
    .flatMap(name=>Array.from({length:25},(_,i)=>[name+'/file'+i+'.c',code])));
  files[header]='typedef int sample;\n';
  const row=(path,key)=>({path,type:'blob',mode:'100644',size:raw(files[key]).length,sha:gitID(raw(files[key]))});
  const tree=(sha,rows)=>Response.json({sha,tree:rows},{headers:{'x-ratelimit-remaining':'45'}});
  const net=network({files,meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000},intercept:url=>{
    if(url===P+'/git/trees/'+TREE){
      t.mock.timers.tick(4200);
      return tree(TREE,names.map(path=>({path,sha:refs.get(path),type:'tree',mode:'040000'})));
    }
    if(url===P+'/git/trees/'+refs.get('include'))return tree(refs.get('include'),[{path:'linux',sha:ns,type:'tree',mode:'040000'}]);
    if(url===P+'/git/trees/'+ns+'?recursive=1')return tree(ns,[row('types.h',header)]);
    for(const [name,sha] of refs)if(url===P+'/git/trees/'+sha){
      return tree(sha,Object.keys(files).filter(p=>p.startsWith(name+'/')).map(p=>row(p.slice(name.length+1),p)));
    }
  }});
  const delayed=Promise.withResolvers(),release=Promise.withResolvers();
  const waitForSlot=async(url,opts)=>{
    if(url===P+'/git/trees/'+refs.get('net')){delayed.resolve();await release.promise;}
    return net.fetcher(url,opts);
  };
  const pending=scanGitHub('org/map',{core,fetcher:waitForSlot});
  await delayed.promise;await new Promise(resolve=>setImmediate(resolve));
  const early=net.calls.filter(url=>url.includes(ns)).length;
  t.mock.timers.tick(1900);release.resolve();
  const world=await pending;
  assert.equal(early,1,'look up the pinned header subtree before the delayed first wave ends');
  assert.equal(net.calls.filter(url=>url.includes(ns)).length,1);
  const target=world.files.find(f=>f.path===header);
  assert.ok(target&&target.imported_by.length>0,'selected sources can link to their actual header');
  assert.equal(world.files.length,80);
});

for(const delayed of [180,3100])test('a delayed workspace never publishes only the fastest tree: '+delayed+'ms package delay',{timeout:5000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date','setTimeout']});
  const [cmd,pkg,stage,src,ns,api,schema]=Array.from({length:7},(_,i)=>blob(900+i));
  const gate=Promise.withResolvers(),ready=Promise.withResolvers();
  const dir=(path,sha)=>({path,sha,mode:'040000',type:'tree'});
  const docs={'go.mod':'module org/map\n','go.work':'go 1.22\nuse .\n'};
  const code='package fixture\nfunc Visit() {}\n';
  const file=(path,text=code)=>({path,type:'blob',mode:'100644',size:raw(text).length,sha:gitID(raw(text))});
  const files=folder=>Array.from({length:60},(_,i)=>file(folder+'/unit'+i+'.go'));
  const data=new Map([
    [TREE,[dir('cmd',cmd),dir('pkg',pkg),dir('staging',stage),...Object.entries(docs).map(([p,v])=>file(p,v))]],
    [cmd,['one','two','three','four'].flatMap(files)],[pkg,['core','support'].flatMap(files)],
    [stage,[dir('src',src)]],[src,[dir('org',ns)]],[ns,[dir('api',api),dir('apimachinery',schema)]],
    [api,files('types')],[schema,files('schema')],
  ]);
  let aborted=false;
  const json=body=>Response.json(body,{headers:{'x-ratelimit-remaining':'45'}});
  async function fetcher(url,opts){
    if(url===P){t.mock.timers.tick(5600);return json({private:false,name:'map',size:300000,default_branch:'main'});}
    if(url.startsWith(P+'/commits?'))return json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
    if(url.startsWith(P+'/git/trees/')){
      const id=url.split('/').at(-1).split('?')[0];
      if(id===pkg){
        await gate.promise;aborted=opts.signal.aborted;
        if(aborted)throw opts.signal.reason;
      }
      if(id===schema)ready.resolve();
      return json({sha:id,tree:data.get(id)});
    }
    const root='https://raw.githubusercontent.com/org/map/'+SHA+'/';
    assert.ok(url.startsWith(root));return new Response(docs[url.slice(root.length)]??code);
  }
  const result=scanGitHub('org/map',{core,fetcher});
  await ready.promise;await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(delayed);gate.resolve();
  if(delayed>3000){
    await assert.rejects(result,/representative file tree/);assert.equal(aborted,true);return;
  }
  const world=await result,paths=world.files.map(f=>f.path);
  assert.equal(aborted,false);
  assert.ok(paths.some(p=>p.startsWith('pkg/')));
  assert.ok(paths.some(p=>p.startsWith('cmd/')));
  const staged=paths.filter(p=>p.startsWith('staging/')).length;
  assert.ok(staged>0&&staged*4<=paths.length,staged+' staging files out of '+paths.length);
});

test('the pinned world uses repository language, not the winning file or an earlier cached value',async()=>{
  clearWorldCache();
  for(const language of ['TypeScript','Go',null,'','x'.repeat(65),'bad\nlabel',7]){
    const {fetcher}=network({meta:{name:'map',private:false,default_branch:'trunk/v1',language}});
    const world=await scanGitHub('org/map',{core,fetcher});
    assert.equal(world.repo.primary_language,['Go','TypeScript'].includes(language)?language:null);
  }
});

test('a worker arriving after the time limit starts no repository requests',async()=>{
  clearWorldCache();const {fetcher,calls}=network();
  await assert.rejects(scanGitHub('org/map',{core,fetcher,startedAt:Date.now()-LIMITS.timeout}),/timed out/);
  assert.deepEqual(calls,[]);
});

const roots=['alpha','beta','gamma','delta'];
const inventory=counts=>Object.fromEntries(counts.flatMap((n,j)=>Array.from({length:n},(_,i)=>
  [roots[j]+'/file'+i+'.js',"import '../delta/file0.js';\nexport function run() {}\n"])));
function assertQuarters(world){
  const n=world.files.length;
  for(const root of roots)assert.equal(world.files.filter(r=>r.path.startsWith(root+'/')).length,n/4,root);
}

test('a small four-area repository still honors the hard quarter',async()=>{
  clearWorldCache();
  const {fetcher,calls}=network({files:inventory([6,6,1,1])});
  const world=await scanGitHub('org/map',{core,fetcher});
  assert.equal(world.repo.total_files,14);assert.equal(world.files.length,4);
  assertQuarters(world);assert.equal(calls.filter(url=>url.startsWith('https://raw.')).length,4);
});

for(const sent of [0,1])test('an entire stalled area retains real tree paths and no invented facts ('+sent+' bodies)',{timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const files=inventory([24,24,24,24]),stalled=[],ready=Promise.withResolvers();
  let received=0;
  const {fetcher}=network({files,intercept:(url,opts)=>{
    if(!url.includes('/delta/')||received++<sent)return;
    stalled.push(opts.signal);if(stalled.length===6)ready.resolve();
    // A transport can ignore AbortSignal. The scanner still owns the deadline.
    return new Promise(()=>{});
  }});
  const pending=scanGitHub('org/map',{core,fetcher});
  await ready.promise;t.mock.timers.tick(LIMITS.timeout);
  const world=await pending;
  assert.ok(stalled.every(signal=>signal.aborted));
  assertQuarters(world);assert.ok(world.files.length>=8);
  assert.match(world.warnings.join(' '),/tree metadata only/);
  const paths=world.files.filter(row=>row.path.startsWith('delta/'));
  assert.equal(paths.filter(row=>row.scanned_bytes!==0).length,sent);
  for(const r of paths.filter(row=>row.scanned_bytes===0)){
    assert.equal(r.bytes,raw(files[r.path]).length);
    assert.equal(r.lines,0);assert.equal(r.todos,0);assert.equal(r.summary,undefined);
    assert.deepEqual(r.symbols,[]);assert.deepEqual(r.imports,[]);assert.deepEqual(r.imported_by,[]);
  }
});

function pinnedIndex(files){
  const entries=[],sourceFacts=new Map();
  for(const [path,text] of Object.entries(files)){
    const body=raw(text);
    entries.push({path,size:body.length,mode:'100644',type:'blob',sha:gitID(body)});
    sourceFacts.set(path,{source:text.split('\n')[0]+'\n',lines:2,todos:0,scannedBytes:body.length});
  }
  return async({commit,rootTree})=>{
    assert.equal(commit,SHA);assert.equal(rootTree,TREE);
    return {entries,layout:roots,sourceFacts,totalFiles:entries.length};
  };
}
test('verified revision observations bound a cold worker survey without inventing symbols',{timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const files=inventory([24,24,24,24]),survey=pinnedIndex(files),requests=[],ready=Promise.withResolvers();
  const {fetcher}=network({files,meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000,language:'JavaScript'},
    intercept:(url,opts)=>{
      if(!url.startsWith('https://raw.'))return;
      requests.push(opts.signal);if(requests.length===1)return;
      if(requests.length===13)ready.resolve();
      return new Promise(()=>{});
    }});
  const pending=scanGitHub('org/map',{core,fetcher,survey,startedAt:4000});
  await ready.promise;await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(1599);assert.ok(requests.slice(1).every(signal=>!signal.aborted));
  t.mock.timers.tick(1);
  const world=await pending;
  assert.equal(Date.now(),11600);assert.ok(requests.slice(1).every(signal=>signal.aborted));
  assert.equal(world.files.length,80);assertQuarters(world);
  assert.equal(world.files.filter(f=>f.symbols.length).length,1);
  assert.ok(world.files.every(f=>f.lines===2&&f.todos===0));
  assert.ok(world.files.some(f=>f.imports.includes('delta/file0.js')));
  assert.match(world.warnings.join(' '),/indexed source facts/);
  assert.match(world.warnings.join(' '),/time budget/);
});

test('pinned observations do not mask HTTP refusals or corrupted source',async()=>{
  for(const code of [403,429,503,200]){
    clearWorldCache();const files=inventory([24,24,24,24]),survey=pinnedIndex(files);
    const {fetcher}=network({files,meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000},
      intercept:url=>url.startsWith('https://raw.')?new Response('x'.repeat(Object.values(files)[0].length),{status:code}):null});
    await assert.rejects(scanGitHub('org/map',{core,fetcher,survey}),
      code===403?/refused/:code===429?/GitHub limited/:code===503?/HTTP 503/:/did not match/);
  }
});

for(const blocked of [false,true])test('a broad source tree cannot hide its '+(blocked?'unavailable':'late')+' siblings',{timeout:10000},async t=>{
  clearWorldCache();t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const listed=new Set(),waiting=Promise.withResolvers(),release=Promise.withResolvers();
  const families=['src','cli','extensions','plugin'];
  const top=families.map((path,i)=>({path,type:'tree',mode:'040000',sha:blob(i+1)}));
  const body=raw('export function load() {}\n'),sha=gitID(body),reads=[];
  const {fetcher}=network({meta:{name:'map',private:false,default_branch:'trunk/v1',size:300000},intercept:(url,opts)=>{
    if(url===P+'/git/trees/'+TREE)return Response.json({sha:TREE,tree:top});
    const node=top.find(n=>url===P+'/git/trees/'+n.sha+'?recursive=1');
    if(node){
      const finish=()=>{
        listed.add(node.path);
        const tree=Array.from({length:node.path==='src'?700:23},(_,i)=>
          ({path:'area/part'+i+'.js',mode:'100644',type:'blob',size:body.length,sha}));
        return Response.json({sha:node.sha,tree});
      };
      if(node.path==='extensions'){waiting.resolve(opts.signal);return release.promise.then(finish);}
      return finish();
    }
    if(url.startsWith('https://raw.')){reads.push(url);return new Response(body);}
  }});
  const scan=scanGitHub('org/map',{core,fetcher});
  const signal=await waiting.promise;await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(reads,[],'a broad primary tree alone must not launch raw reads');
  if(blocked){
    t.mock.timers.tick(8601);await assert.rejects(scan,/representative file tree/);
    assert.ok(signal.aborted);assert.deepEqual(reads,[]);
  }else{
    t.mock.timers.tick(1500);release.resolve();const world=await scan;
    assert.equal(listed.size,4);assert.equal(reads.length,80);assert.equal(world.files.length,80);
    for(const name of families)assert.equal(world.files.filter(f=>f.path.startsWith(name+'/')).length,20);
  }
});

test('unindexed large roots use shallow sibling envelopes instead of a monolithic transfer',async()=>{
  clearWorldCache();
  const src=blob(42),areas=['engine','network','runtime','storage','render','worker'];
  const body=raw("import './unit0.js';\nexport function run(){}\n"),sha=gitID(body);
  const dir=(path,sha)=>({path,type:'tree',mode:'040000',sha});
  const children=areas.map((p,i)=>dir(p,blob(100+i)));
  const tree=(sha,tree)=>Response.json({sha,tree,truncated:false},{headers:{'x-ratelimit-remaining':'42'}});
  const active=new Set(),requests=[],reads=[];
  let peak=0;
  const {fetcher}=network({meta:{name:'map',private:false,default_branch:'trunk/v1',size:900000},
    intercept:async url=>{
      if(url===P)return Response.json({name:'map',private:false,default_branch:'trunk/v1',size:900000});
      if(url.startsWith(P+'/commits?'))return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
      if(url.startsWith('https://raw.')){reads.push(url);return new Response(body)}
      requests.push(url);
      if(url===P+'/git/trees/'+TREE)return tree(TREE,[dir('src',src),dir('scripts',blob(43)),dir('tools',blob(44))]);
      if(url===P+'/git/trees/'+src)return tree(src,[...children,dir('e2e',blob(45)),dir('bench',blob(46))]);
      const area=children.find(d=>url===P+'/git/trees/'+d.sha+'?recursive=1');
      if(!area)throw Error('Unexpected recursive or support listing '+url);
      active.add(area.path);peak=Math.max(peak,active.size);
      await new Promise(resolve=>setImmediate(resolve));active.delete(area.path);
      return tree(area.sha,Array.from({length:25},(_,i)=>({path:'unit'+i+'.js',type:'blob',mode:'100644',sha,size:body.length})));
    }});
  const world=await scanGitHub('org/map',{core,fetcher});
  assert.equal(world.files.length,80);
  assert.ok(requests.length<=8&&peak>=4,'independent core areas share one bounded window');
  assert.equal(new Set(reads).size,80);
  for(const name of areas)assert.ok(world.files.filter(f=>f.path.startsWith('src/'+name+'/')).length<=20);
  assert.ok(world.files.every(f=>areas.includes(f.path.split('/')[1])));
});

test('late rate limits keep only verified paths with retry guidance, without caching or retries',async()=>{
  clearWorldCache();
  const files=inventory([24,24,24,24]),regular=network({files});
  let reads=0,stopped=false;
  const fetcher=async(url,opts)=>{
    assert.equal(stopped,false,'no retries or further origin requests');
    if(url.startsWith('https://raw.')&&++reads===32){
      stopped=true;return new Response(null,{status:429,headers:{'retry-after':'120'}});
    }
    return regular.fetcher(url,opts);
  };
  const world=await scanGitHub('org/map',{core,fetcher,limits:{concurrency:1}});
  assert.ok(world.files.length>=8&&world.files.length<=31);
  assert.ok(world.files.every(f=>f.scanned_bytes!==0));
  assert.ok(world.repo.truncated);
  assert.match(world.warnings.join(' '),/GitHub limited anonymous.*2 min/);
  reads=0;stopped=false;
  await assert.rejects(scanGitHub('org/map',{core,fetcher,limits:{concurrency:1},allowPartialOnQuota:false}),
    e=>e.name==='RateLimitError'&&e.retryAt>Date.now());
  assert.equal(reads,32);
  const retry=network({files});
  assert.equal((await scanGitHub('org/map',{core,fetcher:retry.fetcher,limits:{concurrency:1}})).files.length,80);
});

test('a disconnected source transport cannot erase a verified inventory or cache missing symbols',async()=>{
  const files=inventory([24,24,24,24]),survey=pinnedIndex(files);
  const meta={name:'map',full_name:'org/map',private:false,default_branch:'trunk/v1',size:300000};
  for(const error of ['offline','stream']){
    clearWorldCache();
    let reads=0;
    const net=network({files,meta,intercept:url=>{
      if(!url.startsWith('https://raw.')||++reads<=10)return;
      if(error==='offline')throw new TypeError('offline');
      return new Response(new ReadableStream({start(c){c.error(new TypeError('disconnected'));}}));
    }});
    const options={core,survey,limits:{concurrency:1}};
    const partial=await scanGitHub('org/map',{...options,fetcher:net.fetcher});
    assert.equal(reads,11);assert.equal(partial.files.length,80);
    assert.equal(partial.files.filter(f=>f.symbols.length).length,10);
    assert.match(partial.warnings.join(' '),/connection dropped/);
    const retry=network({files,meta});
    const complete=await scanGitHub('org/map',{...options,fetcher:retry.fetcher});
    assert.equal(complete.files.filter(f=>f.symbols.length).length,80);
    assert.deepEqual(partial.files.map(f=>[f.path,f.imports]),complete.files.map(f=>[f.path,f.imports]));
    assert.deepEqual(partial.repo.extension_bytes,complete.repo.extension_bytes);
    assert.deepEqual(partial.repo.extension_bytes,[['.js',Object.values(files).reduce((n,s)=>n+raw(s).length,0)]]);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parseRepo,scanGitHub,clearWorldCache,LIMITS} from './github.mjs';
import * as core from './scan.mjs';
const SHA='a'.repeat(40),TREE='b'.repeat(40),blob=n=>String(n).padStart(40,'0');
const raw=s=>new TextEncoder().encode(s), P='https://api.github.com/repos/org/map';
function network({files={'a.py':'import b\n','b.py':'# FIXME\n'},meta,listing,intercept}={}){
  const calls=[],records=Object.entries(files),index=new Map(records.map(([p,data],i)=>[blob(i),typeof data==='string'?raw(data):data]));
  const list=listing||{truncated:false,tree:records.map(([path],i)=>({path,sha:blob(i),size:index.get(blob(i)).length,type:'blob',mode:'100644'}))};
  const fetcher=async(url,opts)=>{
    calls.push(url);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.referrerPolicy,'no-referrer');assert.deepEqual(Object.keys(opts.headers),['Accept']);
    if(intercept){const response=intercept(url,opts);if(response)return response}
    if(url===P)return Response.json(meta||{name:'map',private:false,default_branch:'trunk/v1'});
    if(url===P+'/commits?sha=trunk%2Fv1&per_page=1')return Response.json([{sha:SHA,commit:{tree:{sha:TREE}}}]);
    if(url===P+'/git/trees/'+TREE+'?recursive=1')return Response.json(list);
    const bytes=index.get(url.slice((P+'/git/blobs/').length));
    if(url.startsWith(P+'/git/blobs/')&&bytes){assert.equal(opts.headers.Accept,'application/vnd.github.raw+json');return new Response(bytes)}
    throw Error('Unexpected URL '+url);
  };
  return {fetcher,calls};
}
test('parses only bare owner/repository or exact GitHub HTTPS URL',()=>{
  for(const s of ['org/map','https://github.com/org/map/',' https://github.com/org/map.git '])assert.deepEqual(parseRepo(s),{owner:'org',repo:'map'});
  for(const s of ['https://elsewhere.test/org/map','http://github.com/org/map','//evil/a','org/a/b','org/..','https://github.com@evil.test/org/map','org/x?key=x','org/x#y','org/%2F','org/../x','org/∕','file:///etc/passwd'])assert.throws(()=>parseRepo(s),s);
});
test('uses pinned API tree and blobs only; 2nd build reuses derived world, not sources',async()=>{
  clearWorldCache();const {fetcher,calls}=network();const got=await scanGitHub('org/map',{core,fetcher});
  assert.deepEqual(got,core.scan(new Map([['a.py',raw('import b\n')],['b.py',raw('# FIXME\n')]]),{name:'map',commit:SHA}));
  assert.equal(calls.length,5);assert.deepEqual(await scanGitHub('org/map',{core,fetcher}),got);assert.equal(calls.length,7);
});
test('does not fetch symlinks, submodules, dependencies, or files above bounds',async()=>{
  clearWorldCache();const regular=(path,size=4)=>({path,size,sha:blob(0),type:'blob',mode:'100644'});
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
  for(const [res,pattern] of [[new Response(null,{status:404}),/not found/],[new Response(null,{status:403,headers:{'x-ratelimit-remaining':'0'}}),/limited anonymous/],[new Response(null,{status:429,headers:{'retry-after':'120'}}),/2 min/],[new Response(null,{status:403}),/refused/],[new Response('garbage'),/unreadable/],[Response.json({private:true}),/only reads public/],[new Response('x',{headers:{'content-length':String(LIMITS.metaBytes+1)}}),/size limit/]]){
    clearWorldCache();const {fetcher,calls}=network({intercept:()=>res});await assert.rejects(scanGitHub('org/map',{core,fetcher}),pattern);assert.equal(calls.length,1);
  }
  clearWorldCache();const {fetcher}=network({intercept:url=>url.includes('/blobs/')?new Response('x'):null});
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
    for(const [path,bytes] of Object.entries(files)){const dst=join(root,path);mkdirSync(dirname(dst),{recursive:true});writeFileSync(dst,bytes)}
    const {fetcher}=network({files});const got=await scanGitHub('org/map',{core,fetcher});
    const script=fileURLToPath(new URL('../skills/repoquest/scripts/scan.py',import.meta.url));
    const run=spawnSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-I',script,root,'--name','map','--commit',SHA,'--no-history','--max-files',String(LIMITS.files),'--max-bytes',String(LIMITS.bytes),'--per-file',String(LIMITS.perFile)],{encoding:'utf8'});
    assert.equal(run.error,undefined);assert.equal(run.status,0,run.stderr);assert.deepEqual(got,JSON.parse(run.stdout));
  }finally{rmSync(root,{recursive:true,force:true})}
});

test('invalid text reads do not consume the accepted-file count',async()=>{
  clearWorldCache();const bytes={'a.txt':new Uint8Array([0]),'b.py':'pass','c.py':'pass'};
  const {fetcher,calls}=network({files:bytes});
  const got=await scanGitHub('org/map',{core,fetcher,limits:{...LIMITS,files:2}});
  const expected=core.scan(new Map(Object.entries(bytes).map(([p,b])=>[p,typeof b==='string'?raw(b):b])),{name:'map',commit:SHA,maxFiles:2,maxBytes:LIMITS.bytes,perFile:LIMITS.perFile});
  assert.deepEqual(got,expected);assert.equal(calls.length,6);
});
test('attempt budget stays hard when binary files consume it',async()=>{
  clearWorldCache();const bytes={'a.txt':new Uint8Array([0]),'b.py':'pass','c.py':'pass'};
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

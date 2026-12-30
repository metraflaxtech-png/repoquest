// Replay pinned path and syntax projections through the real GitHub transport.
// Tree and blob IDs here identify the fixture bytes, not upstream Git objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {clearWorldCache,scanGitHub,LIMITS} from '../web/github.mjs';
import * as core from '../web/scan.mjs';
const load=n=>JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/recorded-scans/'+n+'.json.gz',import.meta.url))));
const id=(type,b)=>createHash('sha1').update(type+' '+b.length+'\0').update(b).digest('hex');
function transport(f,large){
  const blobs=new Map(),dirs=new Map();
  function put(dir,entry){if(!dirs.has(dir))dirs.set(dir,[]);dirs.get(dir).push(entry);}
  const treeId=p=>id('tree',Buffer.from(p));
  for(const [path,,size,lines] of f.files){
    const data=Buffer.alloc(size,32),projected=Buffer.from(lines.join('\n')+(lines.length?'\n':''));
    assert.ok(projected.length<=size);projected.copy(data);blobs.set(path,data);
    const parts=path.split('/'),file=parts.pop();let parent='';
    for(const part of parts){
      const dir=parent?parent+'/'+part:part;
      if(!dirs.has(dir)){dirs.set(dir,[]);put(parent,{type:'tree',mode:'040000',path:part,sha:treeId(dir)});}
      parent=dir;
    }
    put(parent,{type:'blob',mode:'100644',path:file,sha:id('blob',data),size});
  }
  const byId=new Map([...dirs.keys()].map(dir=>[treeId(dir),dir])),trees=[],read=[];
  function list(dir,base,recursive){
    return dirs.get(dir).flatMap(e=>{
      const row={...e,path:base+e.path};
      return e.type==='tree'&&recursive?[row,...list(dir?dir+'/'+e.path:e.path,row.path+'/',true)]:[row];
    });
  }
  const api='https://api.github.com/repos/'+f.repo,raw='https://raw.githubusercontent.com/'+f.repo+'/'+f.commit+'/';
  async function fetcher(url,opts){
    assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,url===api?'follow':'error');
    if(url===api)return Response.json({name:f.repo.split('/')[1],private:false,default_branch:'main',size:large?300000:1000});
    if(url===api+'/commits?sha=main&per_page=1')return Response.json([{sha:f.commit,commit:{tree:{sha:treeId('')}}}]);
    if(url.startsWith(api+'/git/trees/')){
      const [sha,query]=url.slice((api+'/git/trees/').length).split('?'),dir=byId.get(sha);
      assert.notEqual(dir,undefined);trees.push([dir,Boolean(query)]);
      return Response.json({sha,tree:list(dir,'',Boolean(query)),truncated:false});
    }
    if(url.startsWith(raw)){
      const path=decodeURIComponent(url.slice(raw.length)),bytes=blobs.get(path);assert.ok(bytes);read.push(path);
      if(opts.headers.Range){
        const size=Number(opts.headers.Range.split('-')[1])+1;
        return new Response(bytes.subarray(0,size),{status:206,headers:{'Content-Range':'bytes 0-'+(size-1)+'/'+bytes.length}});
      }
      return new Response(bytes);
    }
    throw Error('Unexpected URL '+url);
  }
  return {fetcher,trees,read};
}
for(const large of [false,true])test('mixed VS Code implementation and declaration tree: '+(large?'shallow discovery':'recursive listing'),async t=>{
  clearWorldCache();
  const f=load('vscode.core'),supplement=load('vscode.mixed');assert.equal(f.commit,supplement.commit);
  f.files.push(...supplement.files);
  assert.ok(f.files.filter(([p])=>p.endsWith('.d.ts')).length>180);
  const {fetcher,trees,read}=transport(f,large);
  const w=await scanGitHub(f.repo,{core,fetcher});
  const real=p=>/^src\/vs\/(base|platform|editor|workbench)\//.test(p)&&!p.endsWith('.d.ts');
  const src=w.files.filter(x=>real(x.path)),districts=new Set(src.map(x=>x.path.split('/')[2]));
  const links=src.flatMap(x=>x.imports.filter(real));
  assert.equal(w.files.length,80);assert.ok(src.length>=60);assert.deepEqual([...districts].sort(),['base','editor','platform','workbench']);
  assert.ok(w.files.filter(x=>x.path.endsWith('.d.ts')).length<=8);
  const cross=src.flatMap(x=>x.imports.filter(p=>real(p)&&p.split('/')[2]!==x.path.split('/')[2]));
  assert.ok(cross.length>=10,'expected resolved imports between implementation districts');
  assert.ok(links.length>=10);assert.ok(read.length<=LIMITS.fetches);assert.ok(trees.length<=LIMITS.trees);
  if(large){
    assert.deepEqual(trees,[['',false],['src',true]],'one bounded recursive source listing replaces the nested walk');
  }
  t.diagnostic(src.length+' implementation files, '+links.length+' core links ('+cross.length+' across districts), '+trees.length+' tree requests');
});
for(const name of ['next.js','django','rust'])test('large browser scan preserves the recorded '+name+' core',async t=>{
  clearWorldCache();const f=load(name+'.core'),{fetcher}=transport(f,true),w=await scanGitHub(f.repo,{core,fetcher});
  const edges=w.files.flatMap(x=>x.imports);assert.ok(w.files.length>=Math.min(30,f.files.length));assert.ok(w.files.every(x=>x.path.startsWith(f.scope+'/')));
  assert.ok(edges.length>=10);
  if(name==='rust')assert.ok(w.regions.some(r=>r.name.startsWith('compiler/')));
  t.diagnostic(w.files.length+' core files, '+edges.length+' resolved links');
});

test('whole-area spread on a pinned VS Code cross-section preserves 150 actual import paths',async t=>{
  clearWorldCache();
  const fixture=load('vscode.spread'),{fetcher,read,trees}=transport(fixture,true);
  const w=await scanGitHub(fixture.repo,{core,fetcher}),byPath=new Set(w.files.map(r=>r.path));
  const districts=['base','editor','platform','workbench'];
  assert.equal(w.repo.commit,'19d8695c7850ce9de247e151530a3effdb22649f');
  assert.ok(fixture.files.length>600);
  assert.equal(w.files.length,80);
  assert.equal(new Set(read).size,80);assert.ok(trees.length<=LIMITS.trees);
  const counts=districts.map(d=>w.files.filter(r=>r.path.startsWith('src/vs/'+d+'/')).length);
  for(const n of counts)assert.ok(n>=4&&n<=20,'four recognizable districts, no area above 25%: '+counts);
  for(const d of districts){const district=w.regions.find(r=>r.name==='src/vs/'+d);assert.ok(district,'named core district: '+d);assert.equal(district.paths.length,counts[districts.indexOf(d)]);}
  assert.deepEqual(w.regions.flatMap(r=>r.paths).sort(),[...byPath].sort(),'all mapped files belong to exactly one district');
  for(const prefix of ['src/vs/base/common/observableInternal/','src/vs/editor/contrib/'])
    assert.ok(w.files.filter(r=>r.path.startsWith(prefix)).length<=20);
  const edges=w.files.flatMap(r=>r.imports.map(to=>{assert.ok(byPath.has(to));return r.path+' -> '+to}));
  assert.equal(new Set(edges).size,edges.length);
  assert.ok(edges.length>=150,edges.length+' observed import links');
  assert.ok(w.files.every(r=>!r.path.endsWith('.d.ts')));
  t.diagnostic(fixture.files.length+' projected upstream paths; '+counts.join('/')+' files by district; '+edges.length+' distinct links');
});

test('permuting the source tree keeps the same ranked paths and imports',async()=>{
  const fixture=load('vscode.spread'),worlds=[];
  for(const files of [fixture.files,[...fixture.files].reverse()]){
    clearWorldCache();
    const {fetcher}=transport({...fixture,files},true);
    worlds.push(await scanGitHub(fixture.repo,{core,fetcher}));
  }
  assert.deepEqual(worlds[0],worlds[1]);
});

// Full discovered path inventory for resolution; indexed candidates are all
// recorded projections. No HTTP, cached world, or preselected graph. The
// scanner receives source syntax, never expected links.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import {scanGitHub,clearWorldCache,LIMITS} from '../web/github.mjs';
import * as core from '../web/scan.mjs';
import {recordedSurvey} from './recorded-survey.mjs';

const hash=data=>createHash('sha1').update(data).digest('hex');
const blobId=data=>hash(Buffer.concat([Buffer.from('blob '+data.length+'\0'),data]));
function workspace(name){
  const file=new URL('./fixtures/recorded-scans/'+name+'.scripts.json.gz',import.meta.url);
  const {repo,commit,tree,license}=JSON.parse(gunzipSync(readFileSync(file)));
  assert.match(commit,/^[0-9a-f]{40}$/);assert.ok(license.length>100);
  const raw=process.env.REPOQUEST_SCRIPT_SOURCES,blobs=new Map(),sources=new Map(),sizes=new Map();
  for(const [p,size,oid,source] of tree){
    sizes.set(p,size);
    if(oid){
      assert.match(oid,/^[0-9a-f]{40}$/);
      let bytes;
      if(raw){
        bytes=execFileSync('git',['-C',path.join(raw,name),'cat-file','blob',commit+':'+p],
          {maxBuffer:16*1024*1024,env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}});
        assert.equal(bytes.length,size);assert.equal(blobId(bytes),oid,p);
      }else{
        bytes=Buffer.alloc(size,32);
        const facts=Buffer.from(source);
        assert.ok(facts.length<=size,p);facts.copy(bytes);
        if(facts.length<size)bytes[facts.length]=10;
      }
      blobs.set(p,bytes);sources.set(p,source);
    }
  }
  return {repo,commit,blobs,sources,sizes,tree:hash('root')};
}

async function replay(f,mode,t){
  clearWorldCache();
  const {repo,commit,blobs,tree}=f,api='https://api.github.com/repos/'+repo;
  const raw='https://raw.githubusercontent.com/'+repo+'/'+commit+'/',reads=[];
  let used=0,ranked=false,missing='';
  function stream(payload){
    let i=0;
    return new ReadableStream({pull(c){
      if(i===12){c.close();return;}
      t.mock.timers.tick(120);
      assert.equal(reads.length,0,'no raw read while the inventory is streaming');
      c.enqueue(payload.subarray(Math.floor(i*payload.length/12),Math.floor((i+1)*payload.length/12)));i++;
    }});
  }
  const survey=recordedSurvey(f,mode==='stream'?stream:null);
  const fetcher=async(url,opts)=>{
    if(url===api)return Response.json({private:false,name:repo.split('/')[1],default_branch:'main',size:300000});
    if(url.startsWith(api+'/commits?'))return Response.json([{sha:commit,commit:{tree:{sha:tree}}}]);
    assert.ok(url.startsWith(raw));
    const p=decodeURIComponent(url.slice(raw.length)),bytes=blobs.get(p);
    reads.push(p);if(!bytes){missing=p;throw Error('unrecorded source: '+p)}
    assert.ok(ranked,'file requested before ranking');
    const size=opts.headers.Range?Number(opts.headers.Range.split('-')[1])+1:bytes.length;used+=size;
    assert.ok(size<=LIMITS.perFile);
    if(size===bytes.length)return new Response(bytes);
    assert.equal(opts.headers.Range,'bytes=0-'+(size-1));
    return new Response(bytes.subarray(0,size),{status:206,headers:{'Content-Range':'bytes 0-'+(size-1)+'/'+bytes.length}});
  };
  const world=await scanGitHub(repo,{core,fetcher,survey,startedAt:Date.now()-(mode==='normal'?0:4700),
    progress:(_,state)=>{if(state.phase==='rank')ranked=true;}
  }).catch(e=>{if(missing)throw Error('Missing workspace projection for '+missing);throw e});
  assert.equal(world.repo.commit,commit);assert.equal(world.repo.total_files,f.sizes.size);
  assert.equal(world.files.length,80);assert.equal(new Set(reads).size,80);
  assert.ok(used<=LIMITS.bytes&&reads.length<=LIMITS.fetches);
  assert.ok(world.warnings.some(w=>w.includes('indexed source facts')));
  return world;
}

for(const [name,floor] of [['vscode',400],['next',155],['react',218]]){
  test('script survey spread and directed links: '+name,async t=>{
    t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
    const f=workspace(name);let initial;
    for(const mode of name==='vscode'?['normal','wide','stream']:['normal','wide']){
      const w=await replay(f,mode,t),paths=new Set(w.files.map(r=>r.path)),links=new Set();
      if(initial)assert.deepEqual(w.files,initial);else initial=w.files;
      for(const row of w.files){
        assert.doesNotMatch(row.path,/\.d\.[cm]?ts$/);
        for(const q of row.imports){assert.ok(paths.has(q));if(q!==row.path)links.add(row.path+'\t'+q)}
      }
      for(const district of w.regions)assert.ok(district.paths.length<=20,district.name);
      if(name==='vscode')for(const layer of ['base','editor','platform','workbench'])
        assert.ok(w.regions.some(r=>r.name==='src/vs/'+layer&&r.paths.length>=4),layer);
      assert.ok(links.size>=floor,mode+': '+links.size+' distinct non-self links');
      t.diagnostic(mode+': '+paths.size+' files, '+links.size+' links on '+f.commit);
    }
  });
}

test('a frontend package does not replace a Go or Python survey',async()=>{
  const {browserReadPlan}=await import('../web/rank.mjs');
  for(const [manifest,code] of [['go.mod','pkg/core/service.go'],['pyproject.toml','server/core/app.py']]){
    const paths=[manifest,'packages/client/src/router.ts','packages/client/src/server.ts',code];
    for(let i=0;i<32;i++)paths.push('packages/client/src/part'+i+'.ts',code.replace('.',i+'.'));
    const plan=file=>browserReadPlan([...paths,file],'server',32,()=>true,null,()=>12000).planBatch(16);
    assert.deepEqual(plan('package.json'),plan('manifest.json'));
  }
});

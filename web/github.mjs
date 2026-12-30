// Bounded public transport. Metadata credentials never leave api.github.com.
import {HEX,parseRepo,sharedTarget,validPath,validRef} from './repository.mjs';
export {parseRepo,sharedTarget};
export {coverageNote} from './repository.mjs';
const BASE='https://api.github.com/repos/';
const API_ORIGIN='https://api.github.com';
const isSha=value=>typeof value==='string'&&HEX.test(value);
const RAW_ORIGIN='https://raw.githubusercontent.com';
const LARGE_REPO_KIB=65536;
const SOURCE_ROOTS=new Set(['src','source','lib','app','cmd','pkg','crates','packages','internal','include','compiler','library']);
const VS_CORE=new Set(['src/vs/base','src/vs/editor','src/vs/platform','src/vs/workbench','src/vs/workbench/common']);
const SKIP_ROOTS=new Set(['test','tests','spec','specs','__tests__','fixtures','testdata','node_modules','vendor','vendors','dist','build','target','generated','third_party','examples','example','docs','doc','assets','images']);
export const LIMITS=Object.freeze({files:80,fetches:80,perFile:128*1024,bytes:2*1024*1024,
  treeBytes:8*1024*1024,metaBytes:1024*1024,timeout:15000,concurrency:6,trees:16});
export class RateLimitError extends Error {
  constructor(message,retryAt){super(message);this.name='RateLimitError';this.retryAt=retryAt;}
}
function quotaError(response,authenticated) {
  const now=Date.now(), reset=response.headers.get('x-ratelimit-reset'), retry=response.headers.get('retry-after');
  const seconds=value=>value!==null&&/^\d+$/.test(value)?Number(value):NaN;
  const resetAt=seconds(reset)*1000;
  // Retry-After is a delay in whole seconds or an HTTP date, not a decimal.
  const retryAt=retry&&/^[a-z]{3,9}[, ]/i.test(retry)?Date.parse(retry):now+seconds(retry)*1000;
  const times=[resetAt,retryAt].filter(at=>Number.isSafeInteger(at)&&at>=0&&at<=8.64e15);
  const at=times.length?Math.max(...times):null;
  let hint;
  if(at===null)hint=reset===null&&retry===null?'No retry time header was available.':'No usable retry time was in the response headers.';
  else{
    const when=new Date(at), clock=when.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'});
    const day=when.toDateString()===new Date(now).toDateString()?'':when.toLocaleDateString()+' ';
    hint='Try again in '+Math.max(0,Math.ceil((at-now)/60000))+' min (retry time: '+day+clock+').';
  }
  return new RateLimitError('GitHub limited '+(authenticated?'requests':'anonymous requests')+' from this connection. '+hint+
    ' Prebuilt worlds and the local CLI don’t need this quota.',at);
}
class SizeLimitError extends Error {}
async function readBounded(res,cap,prefix=false) {
  // Bound decoded, observed bytes; Content-Length can describe compressed wire bytes.
  if(!res.body)return new Uint8Array(0);
  const reader=res.body.getReader(),chunks=[];let length=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      if(length+value.byteLength>cap){
        if(!prefix){await reader.cancel();throw new SizeLimitError('Response exceeds the browser size limit. Use the local CLI.');}
        chunks.push(value.subarray(0,cap-length));length=cap;await reader.cancel();break;
      }
      chunks.push(value);length+=value.byteLength;
      if(prefix&&length===cap){await reader.cancel();break;}
    }
  }finally{reader.releaseLock();}
  const out=new Uint8Array(length);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.byteLength;}return out;
}
const cache=new Map();
export function clearWorldCache(){cache.clear();}
function digestHex(data){return Array.from(data,b=>b.toString(16).padStart(2,'0')).join('');}
function sameHash(actual,expected){return typeof actual==='string'&&HEX.test(actual)&&actual.toLowerCase()===expected.toLowerCase();}
function treeEntries(value,expected){
  if(!value||!Array.isArray(value.tree)||(value.sha!==undefined&&!sameHash(value.sha,expected)))
    throw Error('GitHub returned no readable pinned file tree.');
  return value.tree;
}
function safeTreePath(p){return validPath(p)&&![...p].some(c=>c===':');}
function directoryPriority(p,name) {
  const segments=p.toLowerCase().split('/'),root=segments[0],leaf=segments.at(-1);
  const normalized=name.toLowerCase().replace(/\.(?:js|ts|rs|py|go)$/,'');
  if(root.startsWith('.')||segments.some(s=>SKIP_ROOTS.has(s)||s.startsWith('.')))return 99;
  if(p==='src/vs')return -3;
  if(VS_CORE.has(p))return -2;
  if(segments.some(s=>s==='typings'||s.endsWith('-dts')))return 98;
  if(root===name.toLowerCase()||root===normalized)return 0;
  if(['packages','crates'].includes(root)&&segments.length>=2&&segments[1]===normalized)return 0;
  if(['src','source','compiler','library'].includes(root))return 1;
  if(SOURCE_ROOTS.has(root)||['src','source'].includes(leaf))return 2;
  return 4;
}
// GitHub /tree/<ref>/<folder> uses an ambiguous slash separator. Resolve
// matching heads/tags before interpreting the remaining path, not by guessing.
async function resolveTreeInput(parts,request,prefix,cap){
  const first=parts[0];
  if(!validRef(first))throw Error('Invalid GitHub branch or tag in the tree URL.');
  if(HEX.test(first))return {revision:first.toLowerCase(),ref:first,path:parts.slice(1).join('/')};
  const lists=await Promise.all(['heads','tags'].map(kind=>request(prefix+'git/matching-refs/'+kind+'/'+encodeURIComponent(first),cap)));
  const candidates=[];
  for(let i=0;i<lists.length;i++){
    const items=lists[i],kind=['heads','tags'][i];
    if(!Array.isArray(items))throw Error('GitHub returned unreadable references.');
    const start='refs/'+kind+'/';
    for(const entry of items){
      if(typeof entry?.ref!=='string'||!entry.ref.startsWith(start))continue;
      const ref=entry.ref.slice(start.length),segments=ref.split('/');
      if(!validRef(ref)||segments.length>parts.length||!segments.every((p,j)=>p===parts[j]))continue;
      const sha=entry.object?.sha,type=entry.object?.type;
      if(!isSha(sha)||!['commit','tag'].includes(type))throw Error('GitHub returned an invalid revision reference.');
      candidates.push({ref,segments:segments.length,sha,type,kind});
    }
  }
  candidates.sort((a,b)=>b.segments-a.segments||(a.kind===b.kind?0:a.kind==='heads'?-1:1));
  const selected=candidates[0];if(!selected)throw Error('The branch or tag in this GitHub URL was not found.');
  let {sha,type}=selected;
  for(let count=0;type==='tag';count++){
    if(count>=4)throw Error('This tag has too many nested references.');
    const tag=await request(prefix+'git/tags/'+sha,cap);
    if(!sameHash(tag.sha,sha)||!isSha(tag.object?.sha)||!['commit','tag'].includes(tag.object?.type))
      throw Error('GitHub returned an invalid annotated tag.');
    ({sha,type}=tag.object);
  }
  return {revision:sha.toLowerCase(),ref:selected.ref,path:parts.slice(selected.segments).join('/')};
}
export async function scanGitHub(input,{core,fetcher=globalThis.fetch,signal,progress=()=>{},limits=LIMITS,
    revision=null,ref=null,path=null,token='',resolved=()=>{}}={}) {
  const {owner,repo,treeParts}=parseRepo(input);
  if(revision!==null&&!isSha(revision))throw Error('Invalid GitHub revision in world link.');
  if(ref!==null&&!validRef(ref))throw Error('Invalid GitHub branch or tag.');
  if(path!==null&&!validPath(path))throw Error('Invalid repository folder.');
  if(treeParts&&(revision!==null||ref!==null||path!==null))throw Error('Specify a tree URL or a shared scope, not both.');
  if(typeof token!=='string'||token.length>512||/[\s\x00-\x1f\x7f]/.test(token))throw Error('Invalid GitHub token.');
  limits={...LIMITS,...limits};
  for(const [key,maximum] of Object.entries(LIMITS))
    if(!Number.isSafeInteger(limits[key])||limits[key]<0||limits[key]>maximum||
       ((key==='concurrency'||key==='trees'||key==='timeout')&&limits[key]===0))
      throw Error('Browser scan budget exceeds the supported limit.');
  const controller=new AbortController();
  const abort=()=>controller.abort(signal.reason);
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  const timeoutError=new Error('The scan timed out. Try a smaller repository or use the local CLI.');
  const deadline=Date.now()+limits.timeout;
  const timer=setTimeout(()=>controller.abort(timeoutError),limits.timeout);
  const prefix=BASE+owner+'/'+repo+'/';let quota=null,treeBytes=0,treeReserved=0,treeRequests=0;
  const checkAbort=()=>{if(controller.signal.aborted)throw controller.signal.reason||new DOMException('Scan cancelled.','AbortError');};
  const report=(phase,message,done,total)=>progress(message,{phase,done,total});
  async function request(url,cap,{raw=false,partial=false,tree=false,originalSize=null}={}) {
    checkAbort();if(quota)throw quota;
    const origin=new URL(url).origin;
    if(origin!==(raw?RAW_ORIGIN:API_ORIGIN))throw Error('Invalid transport origin.');
    const headers={Accept:raw?'*/*':'application/vnd.github+json'};
    if(token&&origin===API_ORIGIN)headers.Authorization='Bearer '+token;
    if(partial)headers.Range='bytes=0-'+(cap-1);
    let res;
    try{res=await fetcher(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',headers,signal:controller.signal});}
    catch{checkAbort();throw Error('Could not reach GitHub. Check the connection and repository address, or use a prebuilt world.');}
    if(!res.ok){
      let limited=res.status===429||(res.status===403&&(res.headers.get('x-ratelimit-remaining')==='0'||res.headers.has('retry-after')));
      if(!limited&&res.status===403&&!raw){
        // Some quota responses have no exposed rate headers. An ordinary
        // permission denial is not an invitation to retry or provide a token.
        try{
          const bytes=await readBounded(res,Math.min(cap,8192));
          const {message}=JSON.parse(new TextDecoder().decode(bytes));
          limited=typeof message==='string'&&/\brate limit exceeded\b|\bexceeded (?:a |the )?(?:secondary )?rate limit\b/i.test(message);
        }catch{/* A missing or unrecognized error body is still a refusal. */}
        checkAbort();
      }else await res.body?.cancel();
      if(limited){quota=quotaError(res,!!token);throw quota;}
      if(res.status===401)throw Error('GitHub rejected the token. Clear it or enter a valid token.');
      if(res.status===403)throw Error('GitHub refused this request. Access restrictions or a secondary rate limit may apply. Try a prebuilt world or the local CLI.');
      if(res.status===404)throw Error('Repository or revision not found. Only public repositories are available here.');
      if(res.status===409)throw Error('This repository does not have a readable commit yet.');
      throw Error('GitHub returned HTTP '+res.status+'. Nothing was saved. Try later or use the local CLI.');
    }
    if(res.headers.get('x-ratelimit-remaining')==='0')quota=quotaError(res,!!token);
    checkAbort();
    if(raw&&partial&&res.status===206){
      const range=res.headers.get('Content-Range');
      if(range!==null&&!/^bytes 0-\d+\/\d+$/.test(range)){await res.body?.cancel();throw Error('GitHub returned an invalid file prefix.');}
      if(range!==null&&(Number(range.split('-')[1].split('/')[0])!==cap-1||Number(range.split('/')[1])!==originalSize)){await res.body?.cancel();throw Error('GitHub returned an invalid file prefix.');}
    }else if(raw&&res.status!==200){await res.body?.cancel();throw Error('GitHub returned an unexpected file response.');}
    let bytes;try{bytes=await readBounded(res,cap,partial);}
    catch(error){if(tree&&error instanceof SizeLimitError)treeBytes+=cap;throw error;}
    checkAbort();if(tree)treeBytes+=bytes.length;
    if(raw)return bytes;
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
    catch{throw Error('GitHub returned unreadable repository metadata. Try later or use the local CLI.');}
  }
  async function treeRequest(sha,recursive,cap){
    if(treeRequests>=limits.trees)throw new SizeLimitError('Tree request budget exhausted.');
    const bound=Math.min(cap,limits.treeBytes-treeBytes-treeReserved);
    if(bound<=0)throw new SizeLimitError('Tree byte budget exhausted.');
    treeRequests++;treeReserved+=bound;
    try{return await request(prefix+'git/trees/'+sha+(recursive?'?recursive=1':''),bound,{tree:true});}
    finally{treeReserved-=bound;}
  }
  try{
    report('tree','Finding the repository…',0,4);
    const meta=await request(prefix.slice(0,-1),limits.metaBytes);
    if(meta.private!==false||typeof meta.default_branch!=='string'||!meta.default_branch||
       typeof meta.name!=='string'||!/^[a-z\d_.-]{1,100}$/i.test(meta.name)||meta.name==='.'||meta.name==='..')
      throw Error('This demo only reads public GitHub repositories with a default branch.');
    if(treeParts)({revision,ref,path}=await resolveTreeInput(treeParts,request,prefix,limits.metaBytes));
    const refs=await request(prefix+'commits?sha='+encodeURIComponent(revision||ref||meta.default_branch)+'&per_page=1',limits.metaBytes);
    const sha=refs[0]?.sha,rootTree=refs[0]?.commit?.tree?.sha;
    if(typeof sha!=='string'||typeof rootTree!=='string'||!HEX.test(sha)||!HEX.test(rootTree))throw Error('GitHub did not return a pinned revision. Try a prebuilt world.');
    if(revision!==null&&!sameHash(sha,revision))throw Error('GitHub did not return the revision in the world link.');
    resolved({repository:owner+'/'+repo,ref:ref||null,path:path||null});
    const key=JSON.stringify([owner.toLowerCase(),meta.name.toLowerCase(),sha,path||'',limits]);
    checkAbort();
    if(cache.has(key)){const world=cache.get(key);cache.delete(key);cache.set(key,world);return world;}
    let scopeTree=rootTree;
    if(path)for(const part of path.split('/')){
      const list=await treeRequest(scopeTree,false,limits.treeBytes);
      if(list.truncated)throw Error('GitHub truncated this folder listing. Use the local CLI.');
      const items=treeEntries(list,scopeTree).filter(e=>e?.path===part);
      if(items.length!==1||items[0].type!=='tree'||!isSha(items[0].sha))
        throw Error('The folder in this repository URL was not found.');
      scopeTree=items[0].sha;
    }
    report('tree','Reading the file tree…',0,4);
    let sampled=false,listing=null;
    if(path||!(meta.size>LARGE_REPO_KIB)){
      try{listing=await treeRequest(scopeTree,true,Math.ceil(limits.treeBytes*.65));}
      catch(error){if(!(error instanceof SizeLimitError))throw error;sampled=true;}
      if(listing?.truncated)sampled=true;
    }else sampled=true;
    const entries=[],scope=path?path+'/':'';let discovered=0;
    function add(rows,base,shallow=false){
      for(const entry of rows){
        const p=entry?.path;
        if(!safeTreePath(p)||(shallow&&p.includes('/')))continue;
        const full=base+p;entries.push({...entry,path:full});
        if(entry.type==='blob'&&['100644','100755'].includes(entry.mode)&&core.eligible(full))discovered++;
      }
    }
    if(!sampled){add(treeEntries(listing,scopeTree),scope);}
    else {
      // Root then source subtrees: avoids a massive, unrelated recursive tree.
      // Explicitly mark lower-bound coverage when the tree isn't exhaustive.
      const shallow=await treeRequest(scopeTree,false,limits.treeBytes);
      if(shallow.truncated)throw Error('GitHub truncated this folder listing. Use the local CLI.');
      const queue=[];
      function descend(rows,base){
        add(rows,base,true);
        for(const row of rows)if(row?.type==='tree'&&safeTreePath(row.path)&&!row.path.includes('/')&&isSha(row.sha)){
          const full=base+row.path,priority=directoryPriority(full.slice(scope.length),meta.name);
          if(priority<99)queue.push({full,sha:row.sha,priority});
        }
      }
      descend(treeEntries(shallow,scopeTree),scope);
      while(queue.length&&treeRequests<limits.trees&&treeBytes<limits.treeBytes-1024){
        checkAbort();queue.sort((a,b)=>a.priority-b.priority||a.full.split('/').length-b.full.split('/').length||core.compare(a.full,b.full));
        const first=queue[0];
        if(first.priority>2&&discovered>=limits.files*8)break;
        if(first.priority>=0&&discovered>=limits.files*2&&Date.now()>deadline-Math.max(1000,limits.timeout*.65))break;
        // An oversized src or src/vs recursive listing can otherwise spend
        // most of the tree budget before we even discover the implementation.
        const nodes=[queue.shift()];
        while(first.priority===-2&&queue[0]?.priority===-2&&nodes.length<Math.min(limits.concurrency,limits.trees-treeRequests))
          nodes.push(queue.shift());
        const cap=Math.min(3*1024*1024,Math.floor((limits.treeBytes-treeBytes)/nodes.length));
        const lists=await Promise.all(nodes.map(async node=>{
          const relative=node.full.slice(scope.length),leaf=relative.split('/').at(-1);
          const envelope=(relative==='src'&&meta.size>LARGE_REPO_KIB)||relative==='src/vs'||relative==='src/vs/workbench'||
            (['packages','crates'].includes(leaf)&&leaf!==meta.name.toLowerCase());
          try{
            const subtree=await treeRequest(node.sha,!envelope,cap);
            if(!subtree.truncated)return {rows:treeEntries(subtree,node.sha),deep:!envelope};
          }catch(error){if(!(error instanceof SizeLimitError))throw error;}
          if(!envelope)try{
            const narrow=await treeRequest(node.sha,false,cap);
            if(!narrow.truncated)return {rows:treeEntries(narrow,node.sha),deep:false};
          }catch(error){if(!(error instanceof SizeLimitError))throw error;}
          return null;
        }));
        for(let i=0;i<nodes.length;i++)if(lists[i]){
          const {rows,deep}=lists[i],base=nodes[i].full+'/';
          if(deep)add(rows,base);else descend(rows,base);
        }
        if(discovered>=limits.files*8&&(first.priority===0||queue.every(n=>n.priority>first.priority)))break;
      }
    }
    report('rank','Ranking source files…',1,4);
    const eligible=entries.filter(e=>e.type==='blob'&&['100644','100755'].includes(e.mode)&&core.eligible(e.path));
    eligible.sort((a,b)=>core.compare(a.path,b.path));
    for(let i=0;i<eligible.length;i++){
      const e=eligible[i];
      if(!Number.isSafeInteger(e.size)||e.size<0||typeof e.sha!=='string'||!HEX.test(e.sha))throw Error('GitHub returned an invalid file entry.');
      if(i&&e.path===eligible[i-1].path)throw Error('GitHub returned a duplicate file path.');
    }
    const ownLayout=core.repoquestLayout(eligible.map(e=>e.path));
    const candidates=ownLayout?eligible.filter(e=>!core.generatedOutput(e.path)):eligible;
    const records=new Map(),fileSizes=new Map(),partialFiles=new Set();let bytes=0,accepted=0,attempted=0,timeLimited=false;
    const filesByPath=new Map(candidates.map(e=>[e.path,e]));
    const readSize=e=>Math.min(e.size,limits.perFile);
    const canRead=e=>e.size<=limits.perFile||(limits.perFile>0&&core.canSamplePrefix?.(e.path));
    const sampling=candidates.length>Math.min(limits.files,limits.fetches)||candidates.reduce((n,e)=>n+(canRead(e)?readSize(e):0),0)>limits.bytes;
    const plan=core.readPlan(filesByPath.keys(),meta.name,sampling),iter=plan[Symbol.iterator]();
    const take=n=>plan.planBatch?plan.planBatch(n,true):(()=>{const next=iter.next();return next.done?[]:[next.value];})();
    const total=Math.min(candidates.length,limits.fetches);
    report('fetch','Reading files · 0 / '+total,0,total);
    // Ordinarily observe whole ranked waves in plan order. If one source is
    // slow, keep the other slots busy instead of blocking the rest of the map.
    const active=new Map(),finished=new Map();
    const capacity=Math.min(limits.files,total);
    const reserve=sampling&&capacity>=32?Math.min(16,Math.floor(capacity/4)):0;
    const releaseAt=deadline-Math.min(2500,limits.timeout/3);
    let catchUp=false,exhausted=false;
    async function waitUntil(pending,ms){
      let tick;
      try{return await Promise.race([pending.then(()=>true),new Promise(resolve=>{
        tick=setTimeout(()=>resolve(false),Math.max(1,ms));
      })]);}finally{clearTimeout(tick);}
    }
    async function readFile(e,size,partial){
        const url=RAW_ORIGIN+'/'+owner+'/'+repo+'/'+sha+'/'+e.path.split('/').map(encodeURIComponent).join('/');
        const data=await request(url,size,{raw:true,partial,originalSize:e.size});
        if(data.length!==size)throw Error('A file did not match its pinned tree entry. Try the local CLI.');
        if(!partial){
          if(!globalThis.crypto?.subtle)throw Error('File verification needs a secure context. Open the HTTPS demo or use a prebuilt world.');
          const header=new TextEncoder().encode('blob '+data.length+'\0');
          const object=new Uint8Array(header.length+data.length);object.set(header);object.set(data,header.length);
          const digest=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-1',object));checkAbort();
          if(digestHex(digest)!==e.sha.toLowerCase())throw Error('A file did not match its pinned tree entry. Try the local CLI.');
        }
        return {e,data,partial};
    }
    function collect(){
      for(const [,result] of [...finished].sort(([i],[j])=>i-j)){
        const {e,data,partial}=result;
        records.set(e.path,data);fileSizes.set(e.path,e.size);if(partial)partialFiles.add(e.path);
        const txt=core.readText(data,partial);if(txt!==null){accepted++;plan.observeText(e.path,txt);}
      }
      finished.clear();plan.finishBatch?.();
    }
    while(true){
      collect();
      if(controller.signal.aborted){
        if(controller.signal.reason!==timeoutError||signal?.aborted||quota)checkAbort();
        timeLimited=true;break;
      }
      let room=Math.min(limits.concurrency-active.size,limits.files-accepted-active.size,limits.fetches-attempted);
      // A single slow entry point can still reveal the most useful imports.
      // Leave it a few slots, but release them before the overall deadline.
      if(catchUp&&reserve&&active.size&&Date.now()<releaseAt){
        const spare=capacity-reserve-attempted;
        if(spare<=0){await waitUntil(Promise.race(active.values()),releaseAt-Date.now());continue;}
        room=Math.min(room,spare);
      }
      while(room>0&&!exhausted){
        const batch=take(room);if(!batch.length){exhausted=true;break;}
        let launched=0;
        for(const p of batch){
          const e=filesByPath.get(p),size=readSize(e);
          if(!canRead(e)||bytes+size>limits.bytes)continue;
          bytes+=size;const id=attempted++;launched++;
          const task=readFile(e,size,size<e.size)
            .then(result=>finished.set(id,result),error=>controller.abort(error))
            .finally(()=>active.delete(id));
          active.set(id,task);room--;
        }
        if(!launched)plan.finishBatch?.();
      }
      if(!active.size)break;
      if(catchUp)await Promise.race(active.values());
      else catchUp=!await waitUntil(Promise.all(active.values()),Math.min(750,(deadline-Date.now())/4));
      report('fetch','Reading files · '+(attempted-active.size)+' / '+total,attempted-active.size,total);
    }
    if(!timeLimited)checkAbort();else{
      // Abort is a hard bound, not permission to publish a misleading map.
      // Keep only bytes verified before it; never invent unfetched files.
      await Promise.all(active.values());collect();
      if(signal?.aborted)throw signal.reason;
      if(quota)throw quota;
      const useful=Math.min(8,limits.files,limits.fetches,candidates.filter(canRead).length);
      if(accepted<useful)throw Error('The scan timed out before enough source files could be read for a useful map. Try again, choose a smaller folder, or use the local CLI.');
    }
    report('build','Building the map…',3,4);
    const world=core.scan(records,{name:meta.name,commit:sha,maxFiles:limits.files,maxBytes:limits.bytes,perFile:limits.perFile,fileSizes,partialFiles});
    if(records.size<candidates.length||sampled||timeLimited){
      world.repo.truncated=true;world.repo.total_files=candidates.length;
      if(!world.warnings.includes(core.LIMIT_WARNING))world.warnings.unshift(core.LIMIT_WARNING);
    }
    if(timeLimited)world.warnings.push('The browser time budget omitted additional files. Try again for a larger map.');
    if(sampled){world.repo.tree_sampled=true;world.warnings.push('A bounded source-tree sample omitted other folders. File totals are lower bounds.');}
    if(attempted>=limits.fetches&&records.size<candidates.length)world.warnings.push('Browser request budget omitted eligible files; use the local CLI for a larger map.');
    if(!world.files.length)throw Error('No supported text files fit the browser limits. Choose another repository or use the local CLI.');
    if(!timeLimited)checkAbort();else if(signal?.aborted)throw signal.reason;
    report('build','World ready.',4,4);
    if(!timeLimited&&!catchUp){cache.set(key,world);while(cache.size>3)cache.delete(cache.keys().next().value);}
    return world;
  }catch(error){controller.abort(error);throw error;}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

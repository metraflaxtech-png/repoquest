// Bounded public transport. Metadata credentials never leave api.github.com.
import {browserReadPlan,browserDistricts} from './rank.mjs';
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
  treeBytes:8*1024*1024,metaBytes:1024*1024,timeout:15000,concurrency:12,trees:16});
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
function safeTreePath(p){return validPath(p)&&!p.includes(':');}
// Directory roles describe layouts, not repository handles. Ask for shallow
// envelopes first, then fetch sibling source areas together. In particular a
// large recursive compiler or driver tree must not consume every listing.
const KERNEL_ROOTS=new Set(['init','kernel','mm','fs','net','include','arch','drivers','block','security','lib']);
const KERNEL_FIRST=new Set(['init','kernel','mm','fs','net','include']);
const wideRoots=new Set(['src','source','packages','crates','cmd','pkg','staging','compiler','library']);
const projectName=name=>name.toLowerCase().replace(/\.(?:js|ts|rs|py|go)$/,'');
function directoryPriority(p,name,layout) {
  const parts=p.toLowerCase().split('/'),[root,child]=parts,leaf=parts.at(-1),n=projectName(name);
  if(parts.some(s=>SKIP_ROOTS.has(s)||s.startsWith('.')||['typings','compiled','testdata','__tests__'].includes(s)||s.endsWith('-dts')))return 99;
  if(p==='src/vs')return -9;
  if(VS_CORE.has(p))return -8;
  if(layout.has(n)&&root===n)return parts.length===1?-10:parts.length===2?(child==='contrib'?1:0):4;
  if(['packages','crates'].includes(root)){
    if(!child)return -10;
    if(child===n){
      if(parts.length===2||parts.length===3&&leaf==='src')return -8;
      if(parts[2]==='src'&&parts.length===4){
        return ['server','client','shared','pages','app','api','core','bin','cli','lib'].includes(leaf)?-5:-1;
      }
      return 3;
    }
    if(parts.length===2){
      if(['shared','scheduler','core'].includes(child)||/[-_](?:dom|reconciler|renderer|server|client|core)$/.test(child)&&child.startsWith(n+'-')&&!child.includes('devtools'))return -3;
      if(child.startsWith(n+'-')&&!/(?:devtools|debug|experimental|test|eslint|babel)/.test(child))return -2;
    }
    return parts.length===2?1:4;
  }
  if(layout.has('kernel')&&layout.has('mm')&&KERNEL_ROOTS.has(root)){
    // Start with six independent core envelopes, not four large peripheral
    // ones followed by their children. A late partial tree stays representative.
    if(parts.length===1)return KERNEL_FIRST.has(root)?-9:-8;
    if(['include/linux','net/core'].includes(p))return -8;
    if(['drivers/base','arch/arm64'].includes(p))return -7;
    return 4;
  }
  if(parts.length===1&&wideRoots.has(root))return -7;
  if(['compiler','library'].includes(root)&&parts.length===2){
    if(['core','alloc','std'].includes(child)||/(?:^|[_-])(?:driver|ast|parse|middle)$/.test(child))return -3;
    return 1;
  }
  if(['cmd','pkg'].includes(root)&&parts.length===2){
    if(['kube-apiserver','kube-scheduler','kubelet','scheduler','controller'].includes(child))return -4;
    if(/(?:^|[-_])(?:api|apis|server|apiserver|controller|controller-manager|scheduler|proxy|kubelet)$/.test(child))return -3;
    return 0;
  }
  if(root==='staging'&&parts[1]==='src'){
    if(parts.length<=3)return -6;
    if(parts.length===4&&['api','apimachinery','client-go'].includes(leaf))return -4;
  }
  if(SOURCE_ROOTS.has(root))return parts.length===1?-6:2;
  return 4;
}
function shallowEnvelope(p,name,layout) {
  const parts=p.toLowerCase().split('/'),[root,child]=parts,n=projectName(name);
  if(p==='src/vs'||p==='src/vs/workbench')return true;
  if(root==='staging'&&child==='src'&&parts.length<=3)return true;
  if(layout.has('kernel')&&layout.has('mm')&&p==='lib')return true;
  if(parts.length===1&&(root===n||wideRoots.has(root)||(layout.has('kernel')&&layout.has('mm')&&KERNEL_ROOTS.has(root))))return true;
  return ['packages','crates'].includes(root)&&child===n&&(parts.length===2||p===root+'/'+child+'/src');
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
  let {owner,repo,treeParts}=parseRepo(input);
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
  const started=Date.now(),deadline=started+limits.timeout;
  const timer=setTimeout(()=>controller.abort(timeoutError),limits.timeout);
  let prefix=BASE+owner+'/'+repo+'/',quota=null,remainingApi=null,treeBytes=0,treeReserved=0,treeRequests=0;
  const checkAbort=()=>{if(controller.signal.aborted)throw controller.signal.reason||new DOMException('Scan cancelled.','AbortError');};
  const report=(phase,message,done,total)=>progress(message,{phase,done,total});
  async function request(url,cap,{raw=false,partial=false,tree=false,originalSize=null,requestSignal=controller.signal,metadata=false}={}) {
    const checkRequest=()=>{checkAbort();if(requestSignal.aborted)throw requestSignal.reason;};
    checkRequest();if(quota)throw quota;
    const origin=new URL(url).origin;
    if(origin!==(raw?RAW_ORIGIN:API_ORIGIN))throw Error('Invalid transport origin.');
    const headers={Accept:raw?'*/*':'application/vnd.github+json'};
    // Only use an observed, conservatively decremented quota for optional overlap.
    if(!raw&&remainingApi!==null)remainingApi=Math.max(0,remainingApi-1);
    if(token&&origin===API_ORIGIN)headers.Authorization='Bearer '+token;
    if(partial)headers.Range='bytes=0-'+(cap-1);
    let res;
    try{res=await fetcher(url,{credentials:'omit',redirect:metadata?'follow':'error',referrerPolicy:'no-referrer',headers,signal:requestSignal});}
    catch{checkRequest();throw Error('Could not reach GitHub. Check the connection and repository address, or use a prebuilt world.');}
    // The initial GitHub repository lookup can redirect on a rename or transfer.
    // Fetch removes Authorization on cross-origin redirects; never trust a final
    // response outside the GitHub API's repository endpoints. All tree and raw
    // reads remain redirect-error and use a validated canonical identifier.
    if(metadata&&res.url){
      const target=new URL(res.url);
      if(target.origin!==API_ORIGIN||!/^\/(?:repositories\/\d+|repos\/[a-z\d-]+\/[a-z\d_.-]+)$/i.test(target.pathname))
        throw Error('GitHub returned an unexpected repository redirect. Use its current owner/repo address.');
    }
    if(!res.ok){
      const exhausted=res.headers.get('x-ratelimit-remaining')==='0';
      let limited=res.status===429||(res.status===404&&exhausted)||
        (res.status===403&&(exhausted||res.headers.has('retry-after')));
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
    const remaining=res.headers.get('x-ratelimit-remaining');
    if(!raw&&/^\d+$/.test(remaining||''))remainingApi=Math.min(remainingApi??Infinity,Number(remaining));
    if(remaining==='0')quota=quotaError(res,!!token);
    checkRequest();
    if(raw&&partial&&res.status===206){
      const range=res.headers.get('Content-Range');
      if(range!==null&&!/^bytes 0-\d+\/\d+$/.test(range)){await res.body?.cancel();throw Error('GitHub returned an invalid file prefix.');}
      if(range!==null&&(Number(range.split('-')[1].split('/')[0])!==cap-1||Number(range.split('/')[1])!==originalSize)){await res.body?.cancel();throw Error('GitHub returned an invalid file prefix.');}
    }else if(raw&&res.status!==200){await res.body?.cancel();throw Error('GitHub returned an unexpected file response.');}
    let bytes;try{bytes=await readBounded(res,cap,partial);}
    catch(error){if(tree&&error instanceof SizeLimitError)treeBytes+=cap;checkRequest();throw error;}
    checkRequest();if(tree)treeBytes+=bytes.length;
    if(raw)return bytes;
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
    catch{throw Error('GitHub returned unreadable repository metadata. Try later or use the local CLI.');}
  }
  async function treeRequest(sha,recursive,cap,requestSignal){
    if(treeRequests>=limits.trees)throw new SizeLimitError('Tree request budget exhausted.');
    const bound=Math.min(cap,limits.treeBytes-treeBytes-treeReserved);
    if(bound<=0)throw new SizeLimitError('Tree byte budget exhausted.');
    treeRequests++;treeReserved+=bound;
    try{return await request(prefix+'git/trees/'+sha+(recursive?'?recursive=1':''),bound,{tree:true,requestSignal});}
    finally{treeReserved-=bound;}
  }
  try{
    report('tree','Finding the repository…',0,4);
    const meta=await request(prefix.slice(0,-1),limits.metaBytes,{metadata:true});
    if(meta.private!==false||typeof meta.default_branch!=='string'||!meta.default_branch||
       typeof meta.name!=='string'||!/^[a-z\d_.-]{1,100}$/i.test(meta.name)||meta.name==='.'||meta.name==='..')
      throw Error('This demo only reads public GitHub repositories with a default branch.');
    if(meta.full_name!==undefined){
      const canonical=parseRepo(meta.full_name);
      if(canonical.treeParts||meta.full_name!==canonical.owner+'/'+canonical.repo||canonical.repo.toLowerCase()!==meta.name.toLowerCase())throw Error('GitHub returned an invalid repository identity.');
      owner=canonical.owner;repo=canonical.repo;prefix=BASE+owner+'/'+repo+'/';
    }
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
    const eligible=[],scope=path?path+'/':'';
    const active=new Map(),finished=new Map();
    let sourceCount=0,treeTimeLimited=false,seed=null,bytes=0,attempted=0;
    const coreFloor=Math.min(16,limits.files,limits.fetches);
    function add(rows,base,shallow=false){
      for(const entry of rows){
        if(entry?.type!=='blob'||(entry.mode!=='100644'&&entry.mode!=='100755'))continue;
        const p=entry.path;
        if(!safeTreePath(p)||(shallow&&p.includes('/')))continue;
        const full=base+p;
        if(!core.eligible(full))continue;
        eligible.push({...entry,path:full});
        if(sourceCount<coreFloor&&core.canSamplePrefix?.(full))sourceCount++;
      }
    }
    if(!sampled){add(treeEntries(listing,scopeTree),scope);}
    else {
      // Root then source subtrees: avoids a massive, unrelated recursive tree.
      // Explicitly mark lower-bound coverage when the tree isn't exhaustive.
      const shallow=await treeRequest(scopeTree,false,limits.treeBytes);
      if(shallow.truncated)throw Error('GitHub truncated this folder listing. Use the local CLI.');
      const queue=[],layout=new Set(),visits=new Map();
      function descend(rows,base){
        add(rows,base,true);
        for(const row of rows)if(row?.type==='tree'&&safeTreePath(row.path)&&!row.path.includes('/')&&isSha(row.sha)){
          const full=base+row.path,relative=full.slice(scope.length),priority=directoryPriority(relative,meta.name,layout);
          if(priority<99)queue.push({full,sha:row.sha,priority,root:relative.split('/')[0]});
        }
      }
      const top=treeEntries(shallow,scopeTree);
      for(const row of top)if(row?.type==='tree'&&safeTreePath(row.path))layout.add(row.path.toLowerCase());
      descend(top,scope);
      // Reserve one genuine root entry point for large surveys. It can be read
      // while its immutable source tree is being listed, but is still charged
      // to the same bytes, attempts and file budget as every other mapped file.
      if(!token&&!treeParts&&!revision&&!ref&&!path&&!quota&&(remainingApi===null||remainingApi>=2)&&
         meta.size>LARGE_REPO_KIB&&limits.concurrency>6&&limits.files>=32&&limits.fetches>=32){
        const order=['go.mod','main.py','main.ts','main.js','index.ts','index.js','Cargo.toml','pyproject.toml','package.json','Makefile'];
        for(const name of order){
          // Root Makefiles can be the project's actual build entry point.
          // Read the complete pinned file, still within the ordinary file cap
          // and no more than one sixteenth of the aggregate source budget.
          const make=name==='Makefile',max=Math.min(limits.perFile,make?128*1024:32*1024,Math.floor(limits.bytes/(make?16:32)));
          const matches=eligible.filter(row=>row.path===name);
          if(matches.length!==1)continue;
          const e=matches[0];
          if(!isSha(e.sha)||!Number.isSafeInteger(e.size)||e.size<=0||e.size>max)continue;
          seed=e.path;launch(e,e.size);break;
        }
      }
      // A completed recursive source root can replace several sequential
      // envelope requests. Limit that first pass to three quarters of the
      // byte budget; if a subtree is too large or truncated, its normal
      // shallow walk still has room. Never repeat the same recursive request.
      const primary=new Set(),n=projectName(meta.name);
      if(!path&&meta.size>LARGE_REPO_KIB&&!(layout.has('kernel')&&layout.has('mm'))){
        if(layout.has('packages')||layout.has('crates')){
          for(const root of ['packages','crates','compiler'])if(layout.has(root))primary.add(root);
        }else if(layout.has('compiler')&&layout.has('library')){
          primary.add('compiler');primary.add('library');
        }else if(layout.has(n))primary.add(n);
        else for(const root of ['src','source','lib','app','cmd','pkg'])if(layout.has(root))primary.add(root);
      }
      const fastNodes=queue.filter(node=>primary.has(node.full)).slice(0,Math.min(6,limits.concurrency,limits.trees-treeRequests));
      const treeStop=new AbortController(),treeSignal=AbortSignal.any([controller.signal,treeStop.signal]);
      const cutoffError=new Error('Source tree time budget exhausted.');
      // Preserve a raw-file window. Even if metadata itself was slow,
      // give its first source wave a brief opportunity. Once useful tree
      // data exists, a stalled sibling must not block all raw reads.
      const treeCutoff=Math.min(deadline-Math.min(5000,limits.timeout/3),
        Math.max(started+Math.min(6500,limits.timeout*.45),Date.now()+Math.min(2400,limits.timeout*.2)));
      // Count eligible source rows during ingestion; rescanning a completed
      // sibling tree here would delay the first raw-file request.
      function stopOptional(){
        if(Date.now()>=treeCutoff&&sourceCount>=coreFloor&&!treeStop.signal.aborted){treeTimeLimited=true;treeStop.abort(cutoffError);}
      }
      const treeTimer=setTimeout(stopOptional,Math.max(0,treeCutoff-Date.now()));
      const recursiveTried=new Set();
      async function readNode(node,deep,cap){
        if(deep)recursiveTried.add(node.full);
        try{
          const subtree=await treeRequest(node.sha,deep,cap,treeSignal);
          if(subtree.truncated)return false;
          const rows=treeEntries(subtree,node.sha),base=node.full+'/';
          if(deep)add(rows,base);else descend(rows,base);
          stopOptional();
          return true;
        }catch(error){
          if(error===cutoffError||error instanceof SizeLimitError)return false;
          throw error;
        }
      }
      try{
        if(fastNodes.length){
          const cap=Math.floor((limits.treeBytes-treeBytes)*.75/fastNodes.length);
          // A staged-module listing is independent of cmd and pkg. Use a
          // freed slot from their pinned lookups without reducing either
          // root's byte budget or delaying the initial privacy/quota checks.
          const staged=primary.has('cmd')&&primary.has('pkg')&&queue.find(node=>node.full==='staging');
          let active=fastNodes.length,stageStarted=false;
          const completed=await Promise.all(fastNodes.map(async node=>{
            const ok=await readNode(node,true,cap);
            if(--active&&ok&&staged&&!stageStarted&&!treeStop.signal.aborted&&
               remainingApi>active+1&&treeRequests<limits.trees&&limits.treeBytes-treeBytes-treeReserved>=3*1024*1024){
              queue.splice(queue.indexOf(staged),1);
              stageStarted=true;
              await readNode(staged,false,3*1024*1024);
            }
            return ok;
          }));
          for(const [index,node] of fastNodes.entries())if(completed[index])queue.splice(queue.indexOf(node),1);
          // Complete implementation roots are enough for these layouts;
          // retain the remaining major staged-module envelope, if any.
          if(completed.every(Boolean)&&eligible.length>=limits.files*8)
            for(let i=queue.length-1;i>=0;i--)if(queue[i].root!=='staging')queue.splice(i,1);
        }
        while(queue.length&&treeRequests<limits.trees&&treeBytes<limits.treeBytes-1024&&!treeStop.signal.aborted){
          checkAbort();stopOptional();if(treeStop.signal.aborted)break;
          const order=(a,b)=>a.priority-b.priority||(visits.get(a.root)||0)-(visits.get(b.root)||0)||
            a.full.split('/').length-b.full.split('/').length||core.compare(a.full,b.full);
          queue.sort(order);
          const first=queue[0];
          if(eligible.length>=limits.files*8&&first.priority>=2)break;
          const nodes=[];
          while(queue.length&&queue[0].priority===first.priority&&nodes.length<Math.min(6,limits.concurrency,limits.trees-treeRequests)){
            const node=queue.shift();visits.set(node.root,(visits.get(node.root)||0)+1);nodes.push(node);queue.sort(order);
          }
          const cap=Math.min(3*1024*1024,Math.floor((limits.treeBytes-treeBytes)/nodes.length));
          await Promise.all(nodes.map(async node=>{
            const relative=node.full.slice(scope.length);
            const envelope=recursiveTried.has(node.full)||(!(relative==='src'&&!(meta.size>LARGE_REPO_KIB))&&shallowEnvelope(relative,meta.name,layout));
            const success=await readNode(node,!envelope,cap);
            if(!success&&!envelope&&!treeStop.signal.aborted)await readNode(node,false,cap);
          }));
          // A delayed systems tree may already have enough actual source
          // across its core envelopes. Preserve the file-read window rather
          // than wait for deeper trees at the cost of a usable map.
          if(first.priority===-9&&layout.has('kernel')&&layout.has('mm')&&
             Date.now()>=started+Math.min(6000,limits.timeout*.4)){
            const source=eligible.filter(e=>core.canSamplePrefix?.(e.path)&&KERNEL_FIRST.has(e.path.split('/')[0]));
            if(source.length>=limits.files&&new Set(source.map(e=>e.path.split('/')[0])).size>=4){treeTimeLimited ||= queue.length>0;break;}
          }
          if(eligible.length>=limits.files*8&&first.priority===-8&&queue.every(n=>n.priority>=0))break;
        }
      }finally{clearTimeout(treeTimer);}
    }
    eligible.sort((a,b)=>core.compare(a.path,b.path));
    for(let i=0;i<eligible.length;i++){
      const e=eligible[i];
      if(!Number.isSafeInteger(e.size)||e.size<0||typeof e.sha!=='string'||!HEX.test(e.sha))throw Error('GitHub returned an invalid file entry.');
      if(i&&e.path===eligible[i-1].path)throw Error('GitHub returned a duplicate file path.');
    }
    const ownLayout=core.repoquestLayout(eligible.map(e=>e.path));
    const candidates=ownLayout?eligible.filter(e=>!core.generatedOutput(e.path)):eligible;
    const records=new Map(),preparedFacts=new Map(),fileSizes=new Map(),partialFiles=new Set();let accepted=0,timeLimited=false;
    const filesByPath=new Map(candidates.map(e=>[e.path,e]));
    const readSize=e=>Math.min(e.size,limits.perFile);
    const canRead=e=>e.size<=limits.perFile||(limits.perFile>0&&core.canSamplePrefix?.(e.path));
    const sampling=candidates.length>Math.min(limits.files,limits.fetches)||candidates.reduce((n,e)=>n+(canRead(e)?readSize(e):0),0)>limits.bytes;
    const capacity=Math.min(limits.files,limits.fetches,candidates.length);
    report('rank','Ranking source files · '+candidates.length+' eligible files discovered',1,4);
    const plan=sampling&&capacity>=16?browserReadPlan(filesByPath.keys(),meta.name,capacity,p=>{const e=filesByPath.get(p);return canRead(e)&&bytes+readSize(e)<=limits.bytes},seed):core.readPlan(filesByPath.keys(),meta.name,sampling),iter=plan[Symbol.iterator]();
    const take=n=>plan.planBatch?plan.planBatch(n,true):(()=>{const next=iter.next();return next.done?[]:[next.value];})();
    const total=Math.min(candidates.length,limits.fetches);
    report('fetch','Reading files · 0 / '+total,0,total);
    // Ordinarily observe whole ranked waves in plan order. If one source is
    // slow, keep the other slots busy instead of blocking the rest of the map.
    // Large public trees benefit from a slightly wider, bounded raw-file
    // window. Keep metadata at six and the small-repository order unchanged.
    const readConcurrency=Math.min(limits.concurrency,meta.size>LARGE_REPO_KIB?12:6);
    const reserve=sampling&&capacity>=32?Math.min(16,Math.floor(capacity/4)):0;
    // On a large survey, do not hold the last read slots past the first
    // useful survey window just because one nominated source is slow.
    const releaseAt=Math.min(deadline-Math.min(2500,limits.timeout/3),meta.size>LARGE_REPO_KIB?started+6500:deadline);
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
    function launch(e,size){
      bytes+=size;const id=attempted++;
      const task=readFile(e,size,size<e.size)
        .then(result=>finished.set(id,result),error=>controller.abort(error))
        .finally(()=>active.delete(id));
      active.set(id,task);
    }
    function collect(){
      for(const [,result] of [...finished].sort(([i],[j])=>i-j)){
        const {e,data,partial}=result;
        records.set(e.path,data);fileSizes.set(e.path,e.size);if(partial)partialFiles.add(e.path);
        const txt=core.readText(data,partial);if(txt!==null){accepted++;const facts=plan.observeText(e.path,txt);if(facts)preparedFacts.set(e.path,facts);}else plan.reject?.(e.path);
      }
      finished.clear();plan.finishBatch?.();
    }
    while(true){
      collect();
      if(controller.signal.aborted){
        if(controller.signal.reason!==timeoutError||signal?.aborted||quota)checkAbort();
        timeLimited=true;break;
      }
      let room=Math.min(readConcurrency-active.size,limits.files-accepted-active.size,limits.fetches-attempted);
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
          if(p===seed)continue; // the exhaustive plan can also enumerate the reserved file
          const e=filesByPath.get(p),size=readSize(e);
          if(!canRead(e)||bytes+size>limits.bytes){plan.reject?.(p);continue;}
          launch(e,size);launched++;room--;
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
    const world=core.scan(records,{name:meta.name,commit:sha,maxFiles:limits.files,maxBytes:limits.bytes,perFile:limits.perFile,fileSizes,partialFiles,preparedFacts});
    if(meta.size>LARGE_REPO_KIB&&world.files.length>=16)world.regions=browserDistricts(world.files,meta.name);
    if(records.size<candidates.length||sampled||timeLimited){
      world.repo.truncated=true;world.repo.total_files=candidates.length;
      if(!world.warnings.includes(core.LIMIT_WARNING))world.warnings.unshift(core.LIMIT_WARNING);
    }
    if(timeLimited||treeTimeLimited)world.warnings.push('The browser time budget omitted additional files. Try again for a larger map.');
    if(sampled){world.repo.tree_sampled=true;world.warnings.push('A bounded source-tree sample omitted other folders. File totals are lower bounds.');}
    if(attempted>=limits.fetches&&records.size<candidates.length)world.warnings.push('Browser request budget omitted eligible files; use the local CLI for a larger map.');
    if(!world.files.length)throw Error('No supported text files fit the browser limits. Choose another repository or use the local CLI.');
    if(!timeLimited)checkAbort();else if(signal?.aborted)throw signal.reason;
    report('build','World ready.',4,4);
    if(!timeLimited&&!treeTimeLimited&&!catchUp){cache.set(key,world);while(cache.size>3)cache.delete(cache.keys().next().value);}
    return world;
  }catch(error){controller.abort(error);throw error;}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

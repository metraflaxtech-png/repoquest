// Bounded public transport. Metadata credentials never leave api.github.com.
import {browserReadPlan,browserDistricts,coreAreas,isSupportPath} from './rank.mjs';
import {indexedSurvey,preloadSurvey,surveyPin} from './survey.mjs';
import {lex} from './scan-facts.mjs';
import {HEX,parseRepo,sharedTarget,validPath,validRef} from './repository.mjs';
export {parseRepo,sharedTarget};
export {coverageNote} from './repository.mjs';
const BASE='https://api.github.com/repos/';
const API_ORIGIN='https://api.github.com';
const isSha=value=>typeof value==='string'&&HEX.test(value);
const RAW_ORIGIN='https://raw.githubusercontent.com';
const LARGE_REPO_KIB=65536;
const SOURCE_ROOTS=new Set(['src','source','lib','app','cmd','pkg','crates','packages','internal','include','compiler','library']);
const appLayers=new Set(['base','editor','platform','workbench','services','renderer','common']);
const SKIP_ROOTS=new Set(['test','tests','spec','specs','__tests__','fixtures','testdata','node_modules','vendor','vendors','dist','build','target','generated','third_party','examples','example','docs','doc','assets','images']);
export const LIMITS=Object.freeze({files:80,fetches:80,perFile:128*1024,bytes:2*1024*1024,
  treeBytes:8*1024*1024,metaBytes:1024*1024,timeout:9000,fileTimeout:2200,concurrency:24,trees:16});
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
class ConnectionError extends Error {}
function connectionFailure(){
  return new ConnectionError('Could not reach GitHub. Check the connection and repository address, or use a prebuilt world.');
}
// A deadline must also work for an in-flight digest, a transferred stream or
// a transport that never settles after abort. Discard late values, and release
// the listener after every completed read.
function within(promise,signal){
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
    Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}
async function readBounded(res,cap,prefix=false,signal) {
  // Bound decoded, observed bytes; Content-Length can describe compressed wire bytes.
  if(!res.body)return new Uint8Array(0);
  const reader=res.body.getReader(),chunks=[];let length=0;
  const stop=()=>{reader.cancel(signal.reason).catch(()=>{});};
  if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
  try{
    for(;;){
      const {done,value}=await reader.read().catch(error=>{
        if(error instanceof TypeError&&!signal?.aborted)throw connectionFailure();
        throw error;
      });
      if(signal?.aborted)throw signal.reason;
      if(done)break;
      if(length+value.byteLength>cap){
        if(!prefix){reader.cancel().catch(()=>{});throw new SizeLimitError('Response exceeds the browser size limit. Use the local CLI.');}
        chunks.push(value.subarray(0,cap-length));length=cap;reader.cancel().catch(()=>{});break;
      }
      chunks.push(value);length+=value.byteLength;
      if(prefix&&length===cap){reader.cancel().catch(()=>{});break;}
    }
  }finally{signal?.removeEventListener('abort',stop);reader.releaseLock();}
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
// Palette evidence comes from the inventory, not whichever requests happened
// to finish before a preview, nor the repository's changeable language label.
function extensionBytes(entries,compare){
  const totals=new Map();
  for(const {path,size} of entries){
    const ext=path.toLowerCase().match(/\.[a-z0-9_+~-]{1,32}$/)?.[0]||'';
    if(size)totals.set(ext,(totals.get(ext)||0)+size);
  }
  const order=([a],[b])=>compare(a,b);
  return [...totals].filter(([,n])=>Number.isSafeInteger(n))
    .sort((a,b)=>b[1]-a[1]||order(a,b)).slice(0,256).sort(order);
}

// Re-run selection and import resolution on the projections, never on saved
// edges. A small edit to a hub can be worse than a large documentation diff.
function projectedLinks(index,core,name){
  const sizes=new Map(index.entries.map(e=>[e.path,e.size]));
  const plan=browserReadPlan([...sizes.keys()].sort(core.compare),name,LIMITS.files,
    ()=>true,null,p=>sizes.get(p),new Set(index.layout),false,{hints:index.hints});
  if(plan.blocked)return null;
  const paths=plan.planBatch(LIMITS.files);
  if(paths.length!==LIMITS.files)return null;
  const records=new Map(paths.map(p=>[p,null]));
  const world=core.scan(records,{name,fileSizes:sizes,knownPaths:index.knownPaths,indexedFacts:index.sourceFacts});
  if(world.files.length!==LIMITS.files)return null;
  return new Set(world.files.flatMap(f=>f.imports.map(target=>f.path+'\0'+target)));
}
// Directory roles describe layouts, not repository handles. Ask for shallow
// envelopes first, then fetch sibling source areas together. In particular a
// large recursive compiler or driver tree must not consume every listing.
const KERNEL_ROOTS=new Set(['init','kernel','mm','fs','net','include','arch','drivers','block','security','lib']);
const KERNEL_FIRST=new Set(['init','kernel','mm','fs','net','include']);
const wideRoots=new Set(['src','source','packages','crates','cmd','pkg','staging','compiler','library']);
const sharedAreas=new Set(['core','common','shared','internal','runtime','api','types','util','utils']);
const implementationAreas=new Set(['ast','parser','compiler','io','os','net','path','strings','sync','time','context','errors','server','client','router','storage']);
const projectName=name=>name.toLowerCase().replace(/\.(?:js|ts|rs|py|go)$/,'');
function directoryPriority(p,name,layout) {
  const parts=p.toLowerCase().split('/'),[root,child]=parts,leaf=parts.at(-1),n=projectName(name);
  if(isSupportPath(p+'/')||parts.some(s=>SKIP_ROOTS.has(s)||s.startsWith('.')||['typings','compiled'].includes(s)||s.endsWith('-dts')))return 99;
  if(['src','source'].includes(root)&&parts.length>=3&&appLayers.has(leaf))return -8;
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
  if(['src','source','lib','app'].includes(root)&&parts.length===2){
    if(sharedAreas.has(leaf))return -4;
    if(implementationAreas.has(leaf))return -3;
  }
  if(['compiler','library'].includes(root)&&parts.length===2){
    if(['core','alloc','std'].includes(child)||/(?:^|[_-])(?:driver|ast|parse|middle)$/.test(child))return -3;
    return 1;
  }
  if(['cmd','pkg'].includes(root)&&parts.length===2){
    if(/(?:^|[-_])(?:apiserver|scheduler|controller)$/.test(child))return -4;
    if(/(?:^|[-_])(?:api|apis|server|apiserver|controller|controller-manager|scheduler|proxy|agent)$/.test(child))return -3;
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
  if(['src','source'].includes(root)&&parts.length===3&&['workbench','services'].includes(parts[2]))return true;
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
    revision=null,ref=null,path=null,token='',resolved=()=>{},preview=null,startedAt=null,survey=indexedSurvey,allowPartialOnQuota=true}={}) {
  let {owner,repo,treeParts}=parseRepo(input);
  if(revision!==null&&!isSha(revision))throw Error('Invalid GitHub revision in world link.');
  if(ref!==null&&!validRef(ref))throw Error('Invalid GitHub branch or tag.');
  if(path!==null&&!validPath(path))throw Error('Invalid repository folder.');
  if(treeParts&&(revision!==null||ref!==null||path!==null))throw Error('Specify a tree URL or a shared scope, not both.');
  if(typeof token!=='string'||token.length>512||/[\s\x00-\x1f\x7f]/.test(token))throw Error('Invalid GitHub token.');
  limits={...LIMITS,...limits};
  for(const [key,maximum] of Object.entries(LIMITS))
    if(!Number.isSafeInteger(limits[key])||limits[key]<0||limits[key]>maximum||
       ((key==='concurrency'||key==='trees'||key==='timeout'||key==='fileTimeout')&&limits[key]===0))
      throw Error('Browser scan budget exceeds the supported limit.');
  const controller=new AbortController();
  const abort=()=>controller.abort(signal.reason);
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  const timeoutError=new Error('The scan timed out. Try a smaller repository or use the local CLI.');
  const now=Date.now(),started=Number.isSafeInteger(startedAt)&&startedAt>=0&&startedAt<=now?startedAt:now;
  const deadline=started+limits.timeout;
  if(deadline<=now)controller.abort(timeoutError);
  const timer=setTimeout(()=>controller.abort(timeoutError),Math.max(0,deadline-now));
  let prefix=BASE+owner+'/'+repo+'/',quota=null,remainingApi=null,treeBytes=0,treeReserved=0,treeRequests=0;
  const checkAbort=()=>{if(controller.signal.aborted)throw controller.signal.reason||new DOMException('Scan cancelled.','AbortError');};
  const report=(phase,message,done,total)=>progress(message,{phase,done,total});
  async function request(url,cap,{raw=false,partial=false,tree=false,comparison=false,originalSize=null,requestSignal=controller.signal,metadata=false}={}) {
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
    try{res=await within(fetcher(url,{credentials:'omit',redirect:metadata?'follow':'error',referrerPolicy:'no-referrer',headers,signal:requestSignal}),requestSignal);}
    catch(error){
      checkRequest();
      if(error instanceof TypeError||error?.name==='NetworkError')throw connectionFailure();
      throw Error('Could not reach GitHub. Check the connection and repository address, or use a prebuilt world.');
    }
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
          const bytes=await readBounded(res,Math.min(cap,8192),false,requestSignal);
          const {message}=JSON.parse(new TextDecoder().decode(bytes));
          limited=typeof message==='string'&&/\brate limit exceeded\b|\bexceeded (?:a |the )?(?:secondary )?rate limit\b/i.test(message);
        }catch{/* A missing or unrecognized error body is still a refusal. */}
        checkAbort();
      }else res.body?.cancel().catch(()=>{});
      if(limited){quota=quotaError(res,!!token);throw quota;}
      if(res.status===401)throw Error('GitHub rejected the token. Clear it or enter a valid token.');
      if(res.status===403)throw Error('GitHub refused this request. Access restrictions or a secondary rate limit may apply. Try a prebuilt world or the local CLI.');
      if(comparison&&(res.status===404||res.status===409||res.status===422))return null;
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
      if(range!==null&&!/^bytes 0-\d+\/\d+$/.test(range)){res.body?.cancel().catch(()=>{});throw Error('GitHub returned an invalid file prefix.');}
      if(range!==null&&(Number(range.split('-')[1].split('/')[0])!==cap-1||Number(range.split('/')[1])!==originalSize)){res.body?.cancel().catch(()=>{});throw Error('GitHub returned an invalid file prefix.');}
    }else if(raw&&res.status!==200){res.body?.cancel().catch(()=>{});throw Error('GitHub returned an unexpected file response.');}
    // A server ignoring Range may send a whole object; stop at the cap.
    // For 206, check for the promised end instead of cancelling good bodies.
    let bytes;try{bytes=await readBounded(res,cap,partial&&res.status!==206,requestSignal);}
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
    const large=meta.size>LARGE_REPO_KIB;
    const canIndex=large&&!path&&!quota&&limits.treeBytes===LIMITS.treeBytes;
    const defaultBranch=!!meta.full_name&&!treeParts&&!path&&!revision&&!ref;
    const preload=canIndex&&defaultBranch&&survey===indexedSurvey&&!cache.size?
      preloadSurvey(meta.full_name,controller.signal):null;
    const refs=await request(prefix+'commits?sha='+encodeURIComponent(revision||ref||meta.default_branch)+'&per_page=1',limits.metaBytes);
    const sha=refs[0]?.sha,rootTree=refs[0]?.commit?.tree?.sha;
    if(typeof sha!=='string'||typeof rootTree!=='string'||!HEX.test(sha)||!HEX.test(rootTree))throw Error('GitHub did not return a pinned revision. Try a prebuilt world.');
    if(revision!==null&&!sameHash(sha,revision))throw Error('GitHub did not return the revision in the world link.');
    resolved({repository:owner+'/'+repo,ref:ref||null,path:path||null});
    const language=typeof meta.language==='string'&&meta.language.length>0&&meta.language.length<=64&&
      !/[\0-\x1f\x7f\uD800-\uDFFF]/u.test(meta.language)?meta.language:null;
    const key=JSON.stringify([owner.toLowerCase(),meta.name.toLowerCase(),sha,path||'',limits,Object.hasOwn(meta,'language'),language]);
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
    const eligible=[],layout=new Set(),completedRoots=new Set(),scope=path?path+'/':'';
    let sampled=false,listing=null,treeTimeLimited=false,treeQuotaLimited=false,layered=false,completeShell=false;
    function add(rows,base,shallow=false){
      for(const entry of rows){
        if(entry?.type!=='blob'||(entry.mode!=='100644'&&entry.mode!=='100755'))continue;
        const p=entry.path;
        if(!safeTreePath(p)||(shallow&&p.includes('/')))continue;
        const full=base+p;
        if(core.eligible(full))eligible.push({...entry,path:full});
      }
    }
    // A small upstream change need not invalidate every source path. Charge
    // the optional ancestry proof to the same tree and request budgets.
    async function proof(endpoint,requestSignal,cap=256*1024){
      if(treeRequests>=limits.trees||remainingApi!==null&&remainingApi<2)return null;
      const bound=Math.min(cap,limits.treeBytes-treeBytes-treeReserved);
      if(bound<=0)return null;
      treeRequests++;treeReserved+=bound;
      try{
        return await request(prefix+endpoint,bound,{tree:true,requestSignal,comparison:true});
      }catch(error){
        if(error instanceof SizeLimitError||error instanceof ConnectionError)return null;
        throw error;
      }finally{treeReserved-=bound;}
    }
    function compare(base,head,requestSignal){
      if(!isSha(base)||head!==sha||remainingApi===null||remainingApi<3)return null;
      return proof('compare/'+base+'...'+head+'?per_page=9&page=1',requestSignal);
    }
    async function confirmSnapshot(base,requestSignal){
      if(!isSha(base))return null;
      const result=await proof('commits?sha='+base+'&per_page=1',requestSignal);
      return result?.[0];
    }
    let proofReads=0,proofBytes=0;
    // A comparison supplies the new blob ID but not its mode. Walk the few
    // changed parents by immutable tree ID before reading a single byte.
    // Share prefixes; bound the entire repair independently of path depth.
    async function refresh(previous,delta,changes,requestSignal){
      if(limits.files!==LIMITS.files||limits.fetches!==LIMITS.fetches||
         limits.bytes!==LIMITS.bytes||limits.perFile!==LIMITS.perFile)return null;
      const parents=new Set(),trees=new Map(),updated=new Map(),bodies=new Map();
      for(const {filename} of changes){
        let p='';
        for(const part of filename.split('/').slice(0,-1)){parents.add(p);p+=part+'/'}
        parents.add(p);
      }
      if(parents.size>6||remainingApi<parents.size+2||treeRequests+parents.size>limits.trees)return null;
      for(const {filename,sha:blob} of changes){
        const parts=filename.split('/');
        let id=rootTree;
        for(const [i,part] of parts.entries()){
          if(!trees.has(id)){
            const item=await proof('git/trees/'+id,requestSignal,128*1024);
            if(!item||item.truncated!==false||item.sha!==id||!Array.isArray(item.tree))return null;
            trees.set(id,item.tree);
          }
          const found=trees.get(id).filter(e=>e?.path===part);
          if(found.length!==1||!isSha(found[0].sha))return null;
          const row=found[0];id=row.sha;
          if(i<parts.length-1){
            if(row.type!=='tree'||row.mode!=='040000')return null;
          }else{
            if(id!==blob||row.type!=='blob'||!['100644','100755'].includes(row.mode)||
               !Number.isSafeInteger(row.size)||row.size<0||row.size>limits.perFile)return null;
            updated.set(filename,{...row,path:filename});
          }
        }
      }
      const sourceFacts=new Map(delta.sourceFacts);
      for(const [p,e] of updated){
        requestSignal.throwIfAborted();
        proofReads++;proofBytes+=e.size;
        const live=await readFile(e,e.size,false,requestSignal,sha).catch(error=>{
          if(error instanceof ConnectionError)return null;
          throw error;
        });
        if(!live)return null;
        const {data}=live;
        const source=core.readText(data);if(source===null)return null;
        const lines=(source.match(/\n/g)||[]).length+Number(Boolean(source)&&!source.endsWith('\n'));
        sourceFacts.set(p,{source,lines,todos:lex(source,core.eligible(p)).todos,scannedBytes:e.size});
        bodies.set(p,data);
      }
      const next={...delta,entries:previous.entries.map(e=>updated.get(e.path)??e),
        layout:previous.layout,hints:previous.hints,sourceFacts,bodies,
        totalFiles:Math.max(previous.entries.length,delta.totalFiles+updated.size)};
      const before=projectedLinks(previous,core,meta.name),after=projectedLinks(next,core,meta.name);
      if(!before||!after||after.size<before.size||
         [...before].filter(edge=>after.has(edge)).length<before.size*.8)return null;
      return next;
    }
    const index=canIndex&&!quota?await within(survey({commit:sha,rootTree,
      repository:meta.full_name,compare,preload,signal:controller.signal,
      ...(defaultBranch?{confirmSnapshot,refresh}:{})}),controller.signal):null;
    if(index?.snapshotCommit&&(!defaultBranch||index.snapshotCommit!==surveyPin(meta.full_name)?.commit))
      throw Error('The source index did not match the requested repository.');
    const sourceCommit=index?.snapshotCommit??sha;
    if(index){
      sampled=true;
      for(const root of index.layout)layout.add(root.toLowerCase());
      add(index.entries,'');
    }else if(path||!large){
      try{listing=await treeRequest(scopeTree,true,Math.ceil(limits.treeBytes*.65));}
      catch(error){if(!(error instanceof SizeLimitError))throw error;sampled=true;}
      if(listing?.truncated)sampled=true;
    }else sampled=true;
    if(!sampled){
      add(treeEntries(listing,scopeTree),scope);
      for(const {path:p} of eligible)if(p.includes('/'))layout.add(p.split('/',1)[0].toLowerCase());
    }else if(!index){
      const shallow=await treeRequest(scopeTree,false,limits.treeBytes);
      if(shallow.truncated)throw Error('GitHub truncated this folder listing. Use the local CLI.');
      // Unresolved subtree counts survive removal from the request queue:
      // a size-limit failure or an abandoned sibling is not a complete list.
      const queue=[],visits=new Map(),recursiveTried=new Set(),unresolved=new Map();
      function descend(rows,base){
        add(rows,base,true);
        const start=queue.length;
        for(const row of rows)if(row?.type==='tree'&&safeTreePath(row.path)&&!row.path.includes('/')&&isSha(row.sha)){
          const full=base+row.path,relative=full.slice(scope.length),priority=directoryPriority(relative,meta.name,layout);
          if(priority<99){
            const root=relative.split('/')[0].toLowerCase();
            queue.push({full,sha:row.sha,priority,root});
            unresolved.set(root,(unresolved.get(root)||0)+1);
            completedRoots.delete(root);
          }
        }
        // If a source wrapper exposes just one viable child, spend a
        // shallow request to find its siblings before downloading any subtree.
        if(queue.length===start+1&&['src/','source/'].includes(base.slice(scope.length))){
          queue[start].namespace=true;queue[start].priority=-9;
        }
      }
      const top=treeEntries(shallow,scopeTree);
      for(const row of top)if(row?.type==='tree'&&safeTreePath(row.path))layout.add(row.path.toLowerCase());
      descend(top,scope);
      // List independent source families together. Never fetch source from a
      // tree prefix: the tail can contain a duplicate, truncation or another
      // equally important district.
      const primary=new Set(),n=projectName(meta.name),kernel=layout.has('kernel')&&layout.has('mm');
      if(!path&&large&&!kernel){
        if(layout.has('packages')||layout.has('crates')){
          for(const root of ['packages','crates','compiler'])if(layout.has(root))primary.add(root);
        }else if(layout.has('compiler')&&layout.has('library')){
          primary.add('compiler');primary.add('library');
        }else if(layout.has(n))primary.add(n);
        else for(const root of ['src','source','lib','app','cmd','pkg'])if(layout.has(root))primary.add(root);
      }
      const treeStop=new AbortController(),treeSignal=AbortSignal.any([controller.signal,treeStop.signal]);
      const cutoffError=new Error('Source tree time budget exhausted.');
      const waitFor=new Set(primary),listed=new Set(),opened=new Set();
      const openFamilies=new Set(queue.map(n=>n.root));
      if(primary.has('cmd')&&primary.has('pkg')&&layout.has('staging'))waitFor.add('staging');
      // Large archives with broad outer shells are poor recursive requests.
      // Read their wrappers cheaply, then spend independent, small envelopes
      // on the implementation children. Preserve the staged-workspace path.
      layered=primary.size>0&&!waitFor.has('staging')&&
        (meta.size>=384*1024||meta.size>=2*LARGE_REPO_KIB&&top.length>=20);
      if(layered&&['src','extensions','cli'].every(root=>layout.has(root))){
        waitFor.add('extensions');waitFor.add('cli');
      }
      // A broad primary listing does not prove that the other top-level
      // folders contain no source. Probe independent siblings before
      // spending any spare tree requests deep inside the first subtree.
      const probeRoots=!path&&!kernel&&(openFamilies.size>=4||
        ['src','extensions','cli'].every(root=>layout.has(root)));
      const probes=layered?opened:listed;
      const sibling=node=>!probes.has(node.root);
      const needSiblings=()=>probeRoots&&probes.size<Math.min(4,openFamilies.size)&&
        [...unresolved.keys()].some(root=>!probes.has(root));
      // Reserve the last part of the window for source reads. An optional
      // subtree may time out; a single fast sibling may not define the map.
      const latest=deadline-Math.min(400,limits.timeout/6);
      const target=Math.min(latest,Math.max(started+Math.min(layered?3900:5500,limits.timeout*.6),
        Date.now()+Math.min(1200,limits.timeout/6)));
      let treeTimer;
      function enough(){
        if([...waitFor].some(root=>!listed.has(root)&&!completedRoots.has(root))||needSiblings())return false;
        if(kernel&&[...KERNEL_FIRST].filter(root=>listed.has(root)).length<4)return false;
        if(!waitFor.size&&new Set([...listed,...completedRoots]).size<Math.min(4,openFamilies.size))return false;
        return eligible.length>=Math.min(16,limits.files,limits.fetches);
      }
      function fullSample(){
        if(!enough()||eligible.length<limits.files)return false;
        const paths=eligible.map(e=>e.path).filter(p=>core.canSamplePrefix(p)&&!isSupportPath(p));
        const counts=new Map();
        for(const area of coreAreas(paths,meta.name).values())counts.set(area,(counts.get(area)||0)+1);
        return [...counts.values()].reduce((n,c)=>n+Math.min(c,Math.floor(limits.files/4)),0)>=limits.files;
      }
      function checkWindow(){
        if(treeStop.signal.aborted)return;
        clearTimeout(treeTimer);
        const now=Date.now(),until=now>=target&&!enough()?latest:target;
        if(now<until){treeTimer=setTimeout(checkWindow,until-now);return;}
        treeTimeLimited=true;treeStop.abort(cutoffError);
      }
      treeTimer=setTimeout(checkWindow,Math.max(0,target-Date.now()));
      async function readNode(node,deep,cap){
        if(deep)recursiveTried.add(node.full);
        try{
          const subtree=await treeRequest(node.sha,deep,cap,treeSignal);
          if(subtree.truncated)return false;
          const rows=treeEntries(subtree,node.sha),base=node.full+'/';
          if(node.full===node.root)opened.add(node.root);
          const from=eligible.length;
          if(deep)add(rows,base);else descend(rows,base);
          for(let i=from;i<eligible.length;i++)if(core.canSamplePrefix(eligible[i].path)){
            listed.add(node.root);break;
          }
          // Shallow success only closes the envelope. Newly discovered
          // children must finish too before its family can be called empty.
          const remaining=unresolved.get(node.root)-1;
          if(remaining)unresolved.set(node.root,remaining);
          else{unresolved.delete(node.root);completedRoots.add(node.root);}
          return true;
        }catch(error){
          if(error===cutoffError||error instanceof SizeLimitError)return false;
          throw error;
        }
      }
      function remove(node){const i=queue.indexOf(node);if(i>=0)queue.splice(i,1);}
      async function modules(staged){
        // Follow only proven child IDs in a staged Go workspace. Do not spend
        // the staging budget on generated clients before discovering its API.
        let node=staged;
        for(const child of ['src',null]){
          remove(node);if(!await readNode(node,false,64*1024)||treeSignal.aborted)return;
          const children=queue.filter(n=>n.full.startsWith(node.full+'/')&&
            !n.full.slice(node.full.length+1).includes('/'));
          node=child?children.find(n=>n.full===node.full+'/'+child):children.length===1?children[0]:null;
          if(!node)return;
        }
        remove(node);if(!await readNode(node,false,64*1024)||treeSignal.aborted)return;
        const siblings=queue.filter(n=>n.full===node.full+'/api'||n.full===node.full+'/apimachinery');
        const free=limits.treeBytes-treeBytes-treeReserved;
        if(free<256*1024||remainingApi<siblings.length+1)return;
        await Promise.all(siblings.slice(0,limits.trees-treeRequests).map(async n=>{
          remove(n);
          const bound=Math.floor(free*(siblings.length===1?1:n.full.endsWith('/api')?.70:.30));
          if(!await readNode(n,true,bound)&&!treeSignal.aborted)queue.push(n);
        }));
      }
      try{
        const fastNodes=queue.filter(node=>primary.has(node.full))
          .slice(0,Math.min(6,limits.concurrency,limits.trees-treeRequests));
        if(layered&&fastNodes.length){
          // Never spend an observed quota's last unit on optional overlap.
          const siblings=needSiblings()?queue.filter(n=>!primary.has(n.full))
            .sort((a,b)=>Number(waitFor.has(b.root))-Number(waitFor.has(a.root))||
              a.priority-b.priority||core.compare(a.full,b.full)):[];
          const count=Math.min(Math.max(4,fastNodes.length),limits.concurrency,limits.trees-treeRequests,
            remainingApi===null?6:Math.max(1,remainingApi-1));
          const first=fastNodes.concat(siblings).slice(0,count);
          await Promise.all(first.map(async node=>{
            remove(node);await readNode(node,false,384*1024);
          }));
        }else if(fastNodes.length){
          // Reserve one quarter of the byte budget for sibling envelopes or
          // a shallow walk if a recursive tree proved too large.
          const cap=Math.min(2*1024*1024,Math.floor((limits.treeBytes-treeBytes)*.75/fastNodes.length));
          const staged=waitFor.has('staging')&&queue.find(n=>n.full==='staging');
          const parallel=staged&&limits.concurrency>=fastNodes.length+2&&
            remainingApi>=fastNodes.length+7&&limits.trees-treeRequests>=fastNodes.length+5&&
            limits.treeBytes-treeBytes>=6*1024*1024;
          const workspace=parallel&&eligible.some(e=>e.path==='go.mod')&&eligible.some(e=>e.path==='go.work');
          const siblings=fastNodes.map(async node=>{
            if(await readNode(node,true,cap)){remove(node);return true;}
            return false;
          });
          if(parallel)siblings.push(workspace?modules(staged):(async()=>{
            remove(staged);await readNode(staged,false,64*1024);
          })());
          const complete=await Promise.all(siblings);
          // A complete primary inventory is enough. Don't wait on unrelated
          // tool or example trees, nor discard an unvisited module family.
          if(complete.slice(0,fastNodes.length).every(Boolean)&&fastNodes.length===primary.size&&
             eligible.length>=limits.files*8){
            const haveModules=eligible.some(e=>e.path.startsWith('staging/')&&e.path.endsWith('.go'));
            const probe=needSiblings();
            for(let i=queue.length-1;i>=0;i--){
              if(probe&&sibling(queue[i])||!haveModules&&queue[i].root==='staging')continue;
              queue.splice(i,1);
            }
          }
        }
        while(queue.length&&treeRequests<limits.trees&&treeBytes<limits.treeBytes-1024&&!treeSignal.aborted){
          checkAbort();checkWindow();if(treeSignal.aborted)break;
          if(layered&&fullSample()){completeShell=true;break;}
          if(layered&&remainingApi!==null&&remainingApi<2&&enough()){treeQuotaLimited=true;break;}
          const probe=needSiblings();
          const order=(a,b)=>(probe&&Number(sibling(b))-Number(sibling(a)))||
            (layered&&Number(waitFor.has(b.root))-Number(waitFor.has(a.root)))||
            a.priority-b.priority||(visits.get(a.root)||0)-(visits.get(b.root)||0)||
            a.full.split('/').length-b.full.split('/').length||core.compare(a.full,b.full);
          queue.sort(order);
          const first=queue[0];
          if(!layered&&!probe&&eligible.length>=limits.files*8&&first.priority>=2)break;
          const nodes=[];
          const wave=Math.min(6,limits.concurrency,limits.trees-treeRequests,
            !layered||remainingApi===null?6:Math.max(1,remainingApi-1));
          while(queue.length&&(layered?waitFor.has(queue[0].root)===waitFor.has(first.root):
                queue[0].priority===first.priority)&&nodes.length<wave){
            const node=queue.shift();visits.set(node.root,(visits.get(node.root)||0)+1);nodes.push(node);queue.sort(order);
          }
          const cap=Math.min(layered?256*1024:3*1024*1024,Math.floor((limits.treeBytes-treeBytes)/nodes.length));
          await Promise.all(nodes.map(async node=>{
            const relative=node.full.slice(scope.length);
            const envelope=node.namespace||recursiveTried.has(node.full)||layered&&!relative.includes('/')||
              (!(relative==='src'&&!large)&&shallowEnvelope(relative,meta.name,layout));
            const success=await readNode(node,!envelope,cap);
            if(!success&&!envelope&&!treeSignal.aborted&&(!layered||remainingApi===null||remainingApi>=2))
              await readNode(node,false,cap);
            // As soon as include/ arrives, use its freed slot for its common
            // headers. Slow unrelated systems siblings must not displace them.
            if(success&&node.full==='include'&&kernel&&remainingApi>=2&&limits.concurrency>=6&&
               treeRequests<limits.trees&&!treeSignal.aborted&&limits.treeBytes-treeBytes-treeReserved>=1024*1024){
              const headers=queue.find(child=>child.full==='include/linux');
              if(headers){
                remove(headers);
                if(!await readNode(headers,true,cap)&&!treeSignal.aborted)queue.push(headers);
              }
            }
          }));
          if(kernel&&first.priority===-9&&Date.now()>=started+Math.min(5500,limits.timeout*.6)&&
             eligible.length>=limits.files&&enough()){treeTimeLimited ||= queue.length>0;break;}
          if(eligible.length>=limits.files*8&&first.priority===-8&&!needSiblings())break;
        }
        checkAbort();
        if(layered&&!completeShell)completeShell=fullSample();
        if(treeTimeLimited&&!enough())throw Error('The scan timed out before a representative file tree arrived. Try again or choose a smaller folder.');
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
    const mix=meta.full_name?extensionBytes(candidates,core.compare):null;
    const filesByPath=new Map(candidates.map(e=>[e.path,e]));
    const discovered=Math.max(candidates.length,index?.totalFiles??0);
    const records=new Map(),verified=new Set(),preparedFacts=new Map(),fileSizes=new Map(),partialFiles=new Set();
    const canRead=e=>e.size<=limits.perFile||(limits.perFile>0&&core.canSamplePrefix?.(e.path));
    const capacity=Math.min(limits.files,limits.fetches,candidates.length);
    const sampling=candidates.length>capacity||
      candidates.reduce((n,e)=>n+(canRead(e)?Math.min(e.size,limits.perFile):0),0)>limits.bytes;
    const balanced=capacity>=16||capacity>=4&&limits.files===LIMITS.files;
    const exhaustive=!sampling&&!treeTimeLimited&&!index&&capacity<LIMITS.files;
    const broad=large&&capacity>=32&&sampling;
    // Keep complete settings and small files. On a broad survey a large
    // source body gets a complete-line prefix, not an unbounded download.
    // Cost is independent of the network and reserved before the first read.
    function readSize(e){
      const full=Math.min(e.size,limits.perFile);
      if(!broad||!core.canSamplePrefix(e.path))return full;
      const kib=index?.sourceFacts?.has(e.path)?4:
        /\.(?:h|c|cc|cpp|hpp)$/i.test(e.path)?6:layered?6:
        /\.[cm]?[jt]sx?$/i.test(e.path)?10:8;
      return Math.min(full,kib*1024);
    }
    report('rank','Ranking source files · '+discovered+' eligible files discovered',1,4);
    let reserved=proofBytes;
    const cost=e=>index?.bodies?.has(e.path)?0:readSize(e);
    const fits=p=>{const e=filesByPath.get(p);return canRead(e)&&reserved+cost(e)<=limits.bytes;};
    const plan=balanced?browserReadPlan(filesByPath.keys(),meta.name,capacity,fits,null,
      p=>filesByPath.get(p).size,layout,false,{hints:index?.hints,incomplete:!path&&!completeShell&&(treeTimeLimited||sampled&&!index),completedRoots,exhaustive}):
      core.readPlan(filesByPath.keys(),meta.name,sampling);
    if(plan.blocked)throw Error('A representative file tree did not fit the browser limits. Try again or choose a smaller folder.');
    let planned=[];
    if(balanced){
      while(planned.length<capacity){
        const [p]=plan.planBatch(1);if(!p)break;
        const e=filesByPath.get(p);
        reserved+=cost(e);planned.push(p);fileSizes.set(p,e.size);
      }
      // The aggregate byte cap can end a round early. Recompute quarters
      // against the slots that fit, before asking for any source bytes.
      if(plan.strict&&planned.length<capacity)planned=[...plan.balance(fileSizes).keys()];
    }
    if(balanced&&exhaustive&&!plan.strict&&capacity<16)planned.sort(core.compare);
    // Reuse verified live replacements. Even a discarded repair consumed
    // its requests and bytes; do not retry it or exceed the common ceiling.
    for(const p of planned)if(index?.bodies?.has(p)){
      records.set(p,index.bodies.get(p));verified.add(p);
    }
    const pendingPaths=planned.filter(p=>!verified.has(p));
    const total=balanced?planned.length:Math.min(candidates.length,limits.fetches);
    report('fetch','Reading files · '+verified.size+' / '+total,verified.size,total);
    const active=new Map(),finished=new Map(),surveyStop=new AbortController();
    const fileTimeoutError=new Error('File read deadline reached.'),surveyEnd=new Error('Survey window ended.');
    let attempted=0,bytes=proofBytes,dropped=0,timeLimited=false,exhausted=false,offline=false;
    async function readFile(e,size,partial,requestSignal,commit=sourceCommit){
        const url=RAW_ORIGIN+'/'+owner+'/'+repo+'/'+commit+'/'+e.path.split('/').map(encodeURIComponent).join('/');
        const data=await request(url,size,{raw:true,partial,originalSize:e.size,requestSignal});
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
      // Cancellation releases a slot, not its attempt or reserved bytes.
      // Never supply an indexed row for a refused or invalid object. A
      // disconnected transport, unlike an HTTP response, carries no refusal.
      const single=new AbortController(),requestSignal=AbortSignal.any([controller.signal,surveyStop.signal,single.signal]);
      const wait=e.path==='go.mod'&&large&&limits.fileTimeout===LIMITS.fileTimeout?5000:limits.fileTimeout;
      const tick=setTimeout(()=>single.abort(fileTimeoutError),Math.min(wait,Math.max(1,deadline-Date.now())));
      const task=within(readFile(e,size,size<e.size,requestSignal),requestSignal)
        .then(result=>finished.set(id,result),error=>{
          if(error===fileTimeoutError||error===surveyEnd)finished.set(id,{e,skipped:true,expired:error===fileTimeoutError});
          else if(error===quota&&quota)surveyStop.abort(surveyEnd);
          else if(covered&&error instanceof ConnectionError){offline=true;surveyStop.abort(surveyEnd);}
          else controller.abort(error);
        }).finally(()=>{clearTimeout(tick);active.delete(id);});
      active.set(id,task);
    }
    function collect(){
      for(const [,result] of [...finished].sort(([i],[j])=>i-j)){
        const {e,data,partial}=result,p=e.path;
        if(result.skipped){if(result.expired)dropped++;continue;}
        records.set(p,data);fileSizes.set(p,e.size);if(partial)partialFiles.add(p);
        const txt=core.readText(data,partial);
        if(txt!==null){
          verified.add(p);
          const facts=balanced?lex(txt,core.eligible(p)):plan.observeText(p,txt);
          if(facts)preparedFacts.set(p,facts);
        }
      }
      if(finished.size&&!balanced)plan.finishBatch();
      finished.clear();
    }
    function buildWorld(interim=false){
      const available=new Set(verified),input=new Map(records),indexedFacts=new Map(),treeOnly=new Set();
      // A verified projection can cover an interrupted or partial read, but
      // never override an unreadable file, a refusal, or an integrity failure.
      if(index?.sourceFacts)for(const p of planned){
        const facts=index.sourceFacts.get(p);
        if(!facts||records.has(p)&&(!partialFiles.has(p)||!verified.has(p)))continue;
        if(!input.has(p)){
          if(interim||quota)continue;
          input.set(p,null);available.add(p);
        }
        indexedFacts.set(p,facts);
      }
      const useful=Math.min(8,limits.files,limits.fetches,candidates.filter(canRead).length);
      if(!interim&&(timeLimited||dropped)&&available.size<useful)
        throw Error('The scan timed out before enough source files could be read for a useful map. Try again, choose a smaller folder, or use the local CLI.');
      const trim=balanced&&(plan.strict||!exhaustive||interim||timeLimited||dropped);
      let sample=trim?plan.balance(input,available):input;
      if(balanced&&!interim&&!quota&&(timeLimited||dropped)){
        // Preserve actual tree paths if a whole area stalled or a nearly
        // empty one would force all the others below a usable sample.
        // Metadata alone supplies neither symbols nor dependency evidence.
        const missing=new Set(plan.missingAreas(available));
        if(sample.size<useful){
          const counts=new Map();
          for(const p of available){
            const area=plan.areaOf(p);counts.set(area,1+(counts.get(area)||0));
          }
          for(const [area,n] of counts)if(n<Math.ceil(useful/4))missing.add(area);
        }
        if(missing.size){
          for(const p of planned){
            if(input.has(p)||!missing.has(plan.areaOf(p))||!core.canSamplePrefix(p)||!fileSizes.get(p))continue;
            input.set(p,null);available.add(p);treeOnly.add(p);
            indexedFacts.set(p,{source:'',scannedBytes:0,lines:0,todos:0});
          }
          sample=plan.balance(input,available);
        }
      }
      if(interim&&sample.size<8)return null;
      const world=core.scan(sample,{name:meta.name,commit:sourceCommit,maxFiles:limits.files,maxBytes:limits.bytes,
        perFile:limits.perFile,fileSizes,partialFiles,preparedFacts,knownPaths:index?.knownPaths??filesByPath.keys(),indexedFacts});
      if(Object.hasOwn(meta,'language'))world.repo.primary_language=language;
      if(meta.full_name){
        world.repo.github={repository:meta.full_name,kind:'scan'};
        if(mix.length)world.repo.extension_bytes=mix;
      }
      if(sourceCommit!==sha)world.warnings.push('The default branch moved to '+sha.slice(0,8)+
        '. Showing the verified source index at '+sourceCommit.slice(0,8)+' instead. Shared links use this revision.');
      if(large&&world.files.length>=(interim?8:16))world.regions=browserDistricts(world.files,meta.name,plan.areaOf);
      if(world.files.some(f=>indexedFacts.has(f.path)&&!treeOnly.has(f.path)))
        world.warnings.push('Some import and line counts use indexed source facts at this exact revision. Symbols and descriptions may be incomplete.');
      const unread=world.files.filter(f=>treeOnly.has(f.path)).length;
      if(unread)world.warnings.push(unread+' paths show tree metadata only. No source facts were observed for those paths.');
      return world;
    }
    // Complete a fixed round-robin schedule, filling freed slots immediately.
    // No observation from a fast file can nominate a different path.
    const covered=planned.length>0&&planned.every(p=>index?.sourceFacts?.has(p));
    const softAt=started+Math.min(covered?7600:8500,limits.timeout);
    const enrichUntil=Math.max(started+4000,Date.now()+1600);
    const canFinish=()=>large&&(covered||verified.size>=Math.ceil(capacity*.85));
    const renderAt=started+Math.min(8600,limits.timeout);
    function nextCutoff(){
      let at=canFinish()?softAt:deadline;
      // A digest-verified inventory already covers every selected file.
      // Spend a bounded window enriching symbols, not the whole session.
      if(covered&&verified.size>=8)at=Math.min(at,enrichUntil);
      // A late non-indexed survey may already have a smaller, genuinely
      // representative map. Leave its main-thread mount and first paint
      // time to complete rather than spending the entire window on bodies.
      if(!covered&&broad&&verified.size>=8&&plan.balance(records,verified).size>=8)
        at=Math.min(at,renderAt);
      return at;
    }
    let previewSent=false;
    for(;;){
      collect();
      if(controller.signal.aborted){
        if(controller.signal.reason!==timeoutError||signal?.aborted||quota)checkAbort();
        timeLimited=true;break;
      }
      if(quota||offline){surveyStop.abort(surveyEnd);break;}
      if(Date.now()>=deadline||Date.now()>=nextCutoff()&&(active.size||balanced&&attempted<pendingPaths.length)){
        timeLimited=true;surveyStop.abort(surveyEnd);break;
      }
      // A late, fully validated source tree has no time to ramp up the
      // in-flight window one probe at a time. Use the existing ceiling.
      const late=Date.now()>=deadline-1200;
      const width=Math.min(limits.concurrency,large?(broad&&(late||verified.size>=8)?24:12):6);
      let room=Math.min(width-active.size,limits.files-verified.size-active.size,limits.fetches-proofReads-attempted);
      while(room>0&&!exhausted){
        const batch=balanced?pendingPaths.slice(attempted,attempted+room):plan.planBatch(room,true);
        if(!batch.length){exhausted=true;break;}
        let launched=0;
        for(const p of batch){
          const e=filesByPath.get(p),size=readSize(e);
          if(!canRead(e)||bytes+size>limits.bytes){
            if(balanced)throw Error('The selected file plan exceeded the browser limits.');
            continue;
          }
          launch(e,size);room--;launched++;
        }
        if(!launched)plan.finishBatch();
      }
      if(large&&capacity>=32&&preview&&!previewSent&&verified.size>=8&&active.size&&Date.now()<deadline-650){
        const first=buildWorld(true);
        if(first){
          previewSent=true;first.repo.truncated=true;first.repo.total_files=discovered;
          if(sampled)first.repo.tree_sampled=true;
          preview(first);
        }
      }
      if(!active.size)break;
      const pending=Promise.race(active.values());
      const finishAt=nextCutoff();
      if(finishAt<deadline){
        if(Date.now()>=finishAt)continue;
        let tick;
        try{await Promise.race([pending,new Promise(resolve=>{tick=setTimeout(resolve,Math.max(1,finishAt-Date.now()));})]);}
        finally{clearTimeout(tick);}
      }else await pending;
      const done=Math.min(total,attempted-active.size+proofReads);
      report('fetch','Reading files · '+done+' / '+total,done,total);
    }
    if(timeLimited||quota||offline){
      // All tasks race their AbortSignal. A stalled stream, transport or
      // digest cannot hold the main-thread handoff open after cancellation.
      await Promise.all(active.values());collect();
      if(signal?.aborted)throw signal.reason;
      if(quota&&(!allowPartialOnQuota||!balanced||verified.size<8||plan.balance(records,verified).size<8))throw quota;
      if(controller.signal.aborted&&controller.signal.reason!==timeoutError)checkAbort();
    }else checkAbort();
    report('build','Building the map…',3,4);
    const world=buildWorld();
    if(records.size<candidates.length||sampled||timeLimited||dropped||quota||offline||balanced&&world.files.length<verified.size){
      world.repo.truncated=true;world.repo.total_files=discovered;
      if(!world.warnings.includes(core.LIMIT_WARNING))world.warnings.unshift(core.LIMIT_WARNING);
    }
    if(dropped)world.warnings.push(dropped+' source '+(dropped===1?'read was':'reads were')+' omitted at the file time limit.');
    if(quota)world.warnings.push(quota.message);
    if(offline)world.warnings.push('The connection dropped during source reads. Unfinished files use verified indexed observations only.');
    if(treeQuotaLimited)world.warnings.push('Low GitHub API quota limited folder discovery. Try again after the quota resets.');
    if(timeLimited||treeTimeLimited)world.warnings.push('The browser time budget ended before all live reads finished.');
    if(sampled){world.repo.tree_sampled=true;world.warnings.push('A bounded source-tree sample omitted other folders. File totals are lower bounds.');}
    if(attempted+proofReads>=limits.fetches&&records.size<candidates.length)world.warnings.push('Browser request budget omitted eligible files; use the local CLI for a larger map.');
    if(!world.files.length)throw Error('No supported text files fit the browser limits. Choose another repository or use the local CLI.');
    if(!timeLimited)checkAbort();else if(signal?.aborted)throw signal.reason;
    report('build','World ready.',4,4);
    if(sourceCommit===sha&&!quota&&!offline&&!treeQuotaLimited&&!timeLimited&&!treeTimeLimited&&!dropped){
      cache.set(key,world);while(cache.size>3)cache.delete(cache.keys().next().value);
    }
    return world;
  }catch(error){controller.abort(error);throw error;}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

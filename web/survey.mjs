// A public, same-origin index of source metadata, not a map. Each entry is
// usable only after GitHub confirms its immutable revision and tree, or
// proves its path unchanged across a short, complete comparison. When a
// default branch moves too far, a verified earlier revision is identified
// as such. Explicit refs and folder requests never change revisions.
import { surveys } from './surveys/manifest.mjs';
import { compare as pathOrder, eligible } from './scan-facts.mjs';
import { HEX, validPath } from './repository.mjs';

const PACKED=160*1024, UNPACKED=1024*1024, SOURCE=128*1024;
const COMPARE_COMMITS=8, COMPARE_TIMEOUT=1800, INDEX_TIMEOUT=2400;
const inRange=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const bytes=new TextEncoder();

async function bounded(stream,limit,signal){
  const reader=stream.getReader(),result=new Uint8Array(limit);
  let offset=0;
  try{
    for(;;){
      signal?.throwIfAborted();
      const part=await reader.read();
      if(part.done)return result.subarray(0,offset);
      if(part.value.length>limit-offset){
        await reader.cancel();
        throw Error('Oversized source index');
      }
      result.set(part.value,offset);
      offset+=part.value.length;
    }
  }finally{reader.releaseLock()}
}

// Reverse the static file resolver's supported extension and index candidates.
// Archive paths can disprove a fallback without supplying a source row. Keep
// every competing existing path, not just the first, so deleting a nearer
// one in a verified comparison cannot expose a false fallback through another.
const JS_EXT=['.js','.jsx','.ts','.tsx','.mjs','.cjs','.mts','.cts','.json'];
const JS_ALTS={'.js':['.ts','.tsx'],'.jsx':['.tsx'],'.mjs':['.mts'],'.cjs':['.cts']};
const jsSource=p=>['JavaScript','TypeScript'].includes(eligible(p));
const dirname=p=>p.slice(0,Math.max(0,p.lastIndexOf('/')));
export function resolutionBlockers(tree,chosen){
  if(![...chosen].some(jsSource))return [];
  const blockers=new Set();
  function retain(p){if(tree.has(p)&&!chosen.has(p))blockers.add(p)}
  for(const target of chosen){
    const ending=JS_EXT.find(e=>target.endsWith(e));
    if(ending){
      const stem=target.slice(0,-ending.length),bases=new Set([stem]);
      if(stem==='index'||stem.endsWith('/index'))bases.add(dirname(stem));
      for(const [ext,alternatives] of Object.entries(JS_ALTS))
        if(alternatives.includes(ending))bases.add(stem+ext);
      for(const base of bases){
        retain(base);
        for(const [ext,alternatives] of Object.entries(JS_ALTS))if(base.endsWith(ext))
          for(const e of alternatives)retain(base.slice(0,-ext.length)+e);
        for(const candidate of [base,base?base+'/index':'index'])
          for(const e of JS_EXT)retain(candidate+e);
      }
    }
    // A nearer manifest boundary can also rule out a fallback to an outer
    // observed config. Unmapped manifests are never executed or read as facts.
    if(jsSource(target))for(let d=dirname(target);;d=dirname(d)){
      for(const name of ['package.json','tsconfig.json','jsconfig.json'])
        retain(d?d+'/'+name:name);
      if(!d)break;
    }
  }
  return [...blockers].sort(pathOrder);
}

export async function decodeSurvey(response,pin,signal){
  if(response.status!==200||!response.body)return null;
  // Some static hosts set Content-Encoding for .gz files and the browser
  // decodes the response. Authenticate either representation before parsing.
  const packed=await bounded(response.body,UNPACKED,signal);
  const compressed=packed[0]===31&&packed[1]===139;
  if(compressed&&packed.length>PACKED)return null;
  const hash=await crypto.subtle.digest('SHA-256',packed);
  const digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  if(digest!==(compressed?pin.digest:pin.decoded))return null;
  const output=compressed?await bounded(new Blob([packed]).stream().pipeThrough(
    new DecompressionStream('gzip')),UNPACKED,signal):packed;
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(output));
  if(data?.version!==1||data.commit!==pin.commit||data.tree!==pin.tree||
     !inRange(data.totalFiles,10_000_000)||!Array.isArray(data.files)||
     data.files.length<80||data.files.length>Math.min(2048,data.totalFiles))return null;
  const entries=[],layout=new Set(),hints=new Map(),sourceFacts=new Map();
  for(const row of data.files){
    if(!Array.isArray(row)||row.length!==9)return null;
    const [path,sha,size,mode,scannedBytes,lines,todos,source,weight]=row;
    if(!eligible(path)||hints.has(path)||typeof sha!=='string'||!HEX.test(sha)||
       mode!=='100644'&&mode!=='100755'||!inRange(size,8*1024*1024)||
       !inRange(scannedBytes,Math.min(size,SOURCE))||!inRange(lines,scannedBytes)||
       !inRange(todos,scannedBytes)||typeof source!=='string'||source.includes('\0')||
       bytes.encode(source).length>SOURCE||!inRange(weight,255))return null;
    entries.push({type:'blob',path,sha,size,mode});
    if(path.includes('/'))layout.add(path.split('/')[0].toLowerCase());
    hints.set(path,weight);
    sourceFacts.set(path,{source,lines,todos,scannedBytes});
  }
  if(!Array.isArray(data.other)||data.other.length>4096)return null;
  const knownPaths=new Set(hints.keys());
  for(const p of data.other){
    if(!eligible(p)||!/(?:\.go|(?:^|\/)go\.mod)$/.test(p)||knownPaths.has(p))return null;
    knownPaths.add(p);
  }
  if(knownPaths.size>data.totalFiles)return null;
  const chosen=new Set(hints.keys()),hasJS=[...chosen].some(jsSource);
  if(hasJS){
    if(!Array.isArray(data.blockers)||data.blockers.length>8192)return null;
    for(const p of data.blockers){
      if(!validPath(p)||knownPaths.has(p))return null;
      knownPaths.add(p);
    }
    // Bound the schema to actual resolver alternatives or manifest boundaries;
    // path-only evidence does not imply regular file mode or source eligibility.
    const allowed=new Set(resolutionBlockers(knownPaths,chosen));
    if(data.blockers.some(p=>!allowed.has(p)))return null;
  }else if(Object.hasOwn(data,'blockers'))return null;
  return {entries,layout:[...layout],hints,sourceFacts,knownPaths,totalFiles:data.totalFiles};
}


const revision=(row,commit,tree)=>row?.sha===commit&&row.commit?.tree?.sha===tree;
const objectId=value=>typeof value==='string'&&HEX.test(value);
const canonicalPath=path=>path.normalize('NFC').toLowerCase();
// A changed module/config can alter the meaning of unchanged imports. Go
// also uses *absence* of package siblings as evidence; the comparison does
// not supply regular-file modes or complete module inventories.
const resolutionChange=path=>/(?:^|\/)(?:go\.(?:mod|work)|package\.json|[tj]sconfig(?:[.-][\w.-]+)?\.json|pnpm-workspace\.yaml|\.gitattributes)$/i.test(path);

export function unchangedSurvey(index,pin,commit,tree,comparison,refreshModified=false){
  // GitHub supplies up to 300 changed files, even on the first page of a
  // paginated comparison. A full page is ambiguous. Demand the entire
  // short linear ancestry rather than guessing about merges or omitted commits.
  const c=comparison;
  if(!index||!objectId(commit)||!objectId(tree)||commit===pin.commit||
     c?.status!=='ahead'||c.behind_by!==0||(Object.hasOwn(c,'truncated')&&c.truncated!==false)||
     (Object.hasOwn(c,'files_truncated')&&c.files_truncated!==false)||
     !Number.isSafeInteger(c.total_commits)||c.total_commits<1||c.total_commits>COMPARE_COMMITS||
     c.ahead_by!==c.total_commits||!Array.isArray(c.commits)||c.commits.length!==c.total_commits||
     !revision(c.base_commit,pin.commit,pin.tree)||!revision(c.merge_base_commit,pin.commit,pin.tree)||
     !revision(c.commits.at(-1),commit,tree)||!Array.isArray(c.files)||c.files.length>=300||
     (c.files.length===0)!==(pin.tree===tree))return null;
  const ancestry=new Set([pin.commit]);
  let previous=pin.commit;
  for(const row of c.commits){
    if(!objectId(row?.sha)||!objectId(row.commit?.tree?.sha)||ancestry.has(row.sha)||
       !Array.isArray(row.parents)||row.parents.length!==1||row.parents[0]?.sha!==previous)return null;
    ancestry.add(row.sha);previous=row.sha;
  }
  const entriesByPath=new Map(index.entries.map(e=>[e.path,e]));
  const languages=new Set(index.entries.map(e=>eligible(e.path)));
  // Some resolvers choose alternatives against mapped files, not knownPaths.
  // Without their current inventory a changed target might redirect an
  // unchanged import to the wrong sibling. Leave those cases to real discovery.
  const directTargets=path=>{
    const lang=eligible(path);
    return lang==='Python'&&languages.has('Python')||lang==='Rust'&&languages.has('Rust')||
      !!lang&&['C','C++','Ruby','PHP','Java','C#'].some(l=>languages.has(l));
  };
  const changed=new Set(),removed=new Set(),blocked=new Set(),aliases=new Map();
  let uncertainCount=0;
  for(const path of index.knownPaths){
    const key=canonicalPath(path);
    if(aliases.has(key)&&aliases.get(key)!==path)return null;
    aliases.set(key,path);
  }
  function touch(path,modified=false){
    if(!validPath(path)||/[:%]/.test(path)||
       resolutionChange(path)||changed.has(path))return false;
    // Direct targets and package files require a verified replacement at
    // the same path. A caller without that capability must rediscover them.
    if((/\.go$/i.test(path)||directTargets(path))&&
       !(refreshModified&&modified&&entriesByPath.has(path)))return false;
    const key=canonicalPath(path),prior=aliases.get(key);
    // Never substitute a similarly spelled or differently normalized path.
    if(prior!==undefined&&prior!==path)return false;
    // A file/directory transition or subtree replacement needs a real tree.
    for(const other of aliases.keys())if(other.startsWith(key+'/')||key.startsWith(other+'/'))return false;
    aliases.set(key,path);changed.add(path);
    return true;
  }
  for(const file of c.files){
    const path=file?.filename,kind=file?.status;
    if(!objectId(file?.sha)||!['added','modified','removed','renamed'].includes(kind)||
       !touch(path,kind==='modified'))return null;
    const old=kind==='renamed'?file.previous_filename:path;
    if(kind==='renamed'){
      if(!touch(old)||index.knownPaths.has(path))return null;
    }else if(Object.hasOwn(file,'previous_filename'))return null;
    if(kind==='added'&&index.knownPaths.has(path))return null;
    if(kind==='removed'&&entriesByPath.has(path)&&entriesByPath.get(path).sha!==file.sha)return null;
    if(kind!=='added'&&eligible(old))uncertainCount++;
    if(kind==='removed'||kind==='renamed')removed.add(old);
    // Current changed paths can block a fallback (e.g. a new foo.js must not
    // create a false import of foo.ts). No changed blob is yielded as a
    // source candidate or supplied with source facts. Its mode is unknown.
    if(kind!=='removed')blocked.add(path);
  }
  const entries=index.entries.filter(e=>!changed.has(e.path));
  if(entries.length<80&&!refreshModified)return null;
  const kept=new Set(entries.map(e=>e.path));
  const knownPaths=new Set([...index.knownPaths].filter(p=>!removed.has(p)));
  for(const path of blocked)knownPaths.add(path);
  return {entries,layout:[...new Set(entries.filter(e=>e.path.includes('/'))
      .map(e=>e.path.split('/')[0].toLowerCase()))],
    hints:new Map([...index.hints].filter(([p])=>kept.has(p))),
    sourceFacts:new Map([...index.sourceFacts].filter(([p])=>kept.has(p))),
    knownPaths,
    // A conservative count of discovered eligible files, not a claim that
    // changed paths are regular files at the new revision.
    totalFiles:Math.max(entries.length,index.totalFiles-uncertainCount)};
}

// A fetch normally honours AbortSignal; also bound a reader or caller that
// has not yet observed cancellation. Rejections before the timeout propagate.
async function within(task,signal){
  if(signal.aborted)return null;
  let cancel;
  try{
    return await Promise.race([
      Promise.resolve().then(()=>signal.aborted?null:task()),
      new Promise(resolve=>{
        cancel=()=>resolve(null);
        signal.addEventListener('abort',cancel,{once:true});
        if(signal.aborted)cancel();
      }),
    ]);
  }finally{if(cancel)signal.removeEventListener('abort',cancel)}
}

// Preserve permission/quota errors from the caller. Only an actual timeout
// or cancellation makes this comparison an unavailable optimization.
async function proofWithin(task,signal){
  const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),COMPARE_TIMEOUT);
  const combined=signal?AbortSignal.any([signal,stop.signal]):stop.signal;
  try{return await within(()=>task(combined),combined);}
  finally{clearTimeout(timer)}
}

export function surveyPin(repository){
  if(typeof repository!=='string')return null;
  const matches=surveys.filter(p=>p.repository.toLowerCase()===repository.toLowerCase());
  return matches.length===1?matches[0]:null;
}

// Keeping 80 paths is insufficient if a changed hub or newly added shadow
// would remove most of their edges. Only carry the full graph forward when
// every observed source and every alternative affecting resolution survived.
function retainsAlternatives(index,delta){
  const chosen=new Set(index.hints.keys());
  const before=resolutionBlockers(index.knownPaths,chosen);
  const after=resolutionBlockers(delta.knownPaths,chosen);
  return before.length===after.length&&before.every((p,i)=>p===after[i]);
}

export async function surveyProof({commit,rootTree,repository,compare,confirmSnapshot,refresh,signal},read){
  let pin=surveys.find(p=>p.commit===commit&&p.tree===rootTree);
  const exact=!!pin;
  if(!exact&&surveys.some(p=>p.commit===commit))return null;
  if(!exact&&typeof compare==='function'&&objectId(commit)&&objectId(rootTree))pin=surveyPin(repository);
  if(!pin||signal?.aborted||!globalThis.crypto?.subtle||!globalThis.DecompressionStream)return null;
  const timeout=new AbortController(),timer=setTimeout(()=>timeout.abort(),INDEX_TIMEOUT);
  const requestSignal=signal?AbortSignal.any([signal,timeout.signal]):timeout.signal;
  async function load(){
    try{
      return await within(()=>read(pin,requestSignal),requestSignal);
    }catch{
      // Missing, corrupt, obsolete and slow indexes only cost an optimization.
      return null;
    }
  }
  try{
    if(exact||pin.tree===rootTree)return await load();
    // Transfer the immutable pack and obtain proof in parallel. No facts can
    // be used until both independently validated responses have finished.
    const [index,comparison]=await Promise.all([load(),
      proofWithin(s=>compare(pin.commit,commit,s),requestSignal)]);
    if(!index||requestSignal.aborted)return null;
    const fallback=typeof confirmSnapshot==='function';
    const repair=fallback&&typeof refresh==='function';
    const delta=unchangedSurvey(index,pin,commit,rootTree,comparison,repair);
    if(!fallback)return delta;
    if(delta&&retainsAlternatives(index,delta)){
      if(delta.entries.length===index.entries.length)return delta;
      const changes=comparison.files.filter(f=>index.sourceFacts.has(f.filename));
      if(repair&&changes.length<=3&&changes.length===index.entries.length-delta.entries.length&&
         changes.every(f=>f.status==='modified')){
        const amended=await proofWithin(s=>refresh(index,delta,changes,s),signal);
        if(amended&&!signal?.aborted)return amended;
      }
    }
    // A truncated or non-linear comparison can still authenticate its base.
    // If even that proof is missing, bound a separate immutable lookup. Never
    // let the pack itself attest to a commit's availability in this repo.
    const base=revision(comparison?.base_commit,pin.commit,pin.tree)?comparison.base_commit:
      await proofWithin(s=>confirmSnapshot(pin.commit,s),signal);
    if(signal?.aborted||!revision(base,pin.commit,pin.tree))return null;
    return {...index,snapshotCommit:pin.commit};
  }finally{clearTimeout(timer);timeout.abort()}
}

const root=new URL(import.meta.url);
const served=root.protocol==='https:'||root.protocol==='http:';
async function readSurvey(pin,signal){
  const response=await fetch(new URL('./surveys/'+pin.commit+'.json.gz',root),{credentials:'omit',
    redirect:'error',referrerPolicy:'no-referrer',mode:'same-origin',signal});
  return decodeSurvey(response,pin,signal);
}

// This only overlaps a same-origin asset with the public HEAD lookup. The
// eventual caller still has to prove which exact revision may use it.
export function preloadSurvey(repository,signal){
  const pin=served&&surveyPin(repository);
  if(!pin)return null;
  return {pin,pending:surveyProof({commit:pin.commit,rootTree:pin.tree,signal},readSurvey)};
}

export async function indexedSurvey(options){
  if(!served)return null;
  return surveyProof(options,(pin,signal)=>options.preload?.pin===pin?
    options.preload.pending:readSurvey(pin,signal));
}

import {parseRepo} from './repository.mjs';

// Overlap the one required, anonymous repository lookup with downloading the
// worker graph. No second request, no guessed branch, no raw-host prefetch.
// Browsers without transferable streams use the original worker-only path.
let relaySupported;
function metadataURL(input,options){
  if(options.token!==undefined&&options.token!==''||options.revision!=null||options.path!=null||options.ref!=null||options.limits!==undefined)return null;
  try{
    const {owner,repo,treeParts}=parseRepo(input);if(treeParts)return null;
    if(relaySupported===undefined){
      try{
        const s=new ReadableStream({start(c){c.close()}});
        structuredClone(s,{transfer:[s]});relaySupported=true;
      }catch{relaySupported=false;}
    }
    return relaySupported?'https://api.github.com/repos/'+owner+'/'+repo:null;
  }catch{return null;}
}

// Keep tree parsing, ranking, hashing and graph construction off the main thread.
export function scanPublicWorld(input,{signal,progress=()=>{},resolved=()=>{},preview=null,palette='overworld',WorkerClass=globalThis.Worker,...options}={}){
  if(signal?.aborted)return Promise.reject(signal.reason||new DOMException('Scan cancelled.','AbortError'));
  if(typeof WorkerClass!=='function')return Promise.reject(Error('A browser with Web Workers is needed for safe scans. Use a prebuilt world or the local CLI.'));
  const startedAt=Date.now();
  return new Promise((resolve,reject)=>{
    let worker;
    try{worker=new WorkerClass(new URL('./scan-worker.mjs',import.meta.url),{type:'module',name:'repoquest-scan'});}
    catch{reject(Error('The scanner worker could not start. Reload this page or try a prebuilt world.'));return;}
    let finished=false,watchdog;const request=new AbortController();
    const finish=(fn,value)=>{
      if(finished)return;finished=true;clearTimeout(watchdog);signal?.removeEventListener('abort',abort);request.abort();worker.terminate();fn(value);
    };
    // Include worker download and startup. The worker ends its own survey
    // at 9 s, leaving room to build and paint before this last-resort guard.
    watchdog=setTimeout(()=>finish(reject,Error('The scan timed out. Try a smaller repository or use the local CLI.')),
      Math.max(0,startedAt+9350-Date.now()));
    const abort=()=>finish(reject,signal.reason||new DOMException('Scan cancelled.','AbortError'));
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{
      if(finished){data?.image?.close();return;}
      if(data?.type==='world')finish(resolve,data.world);
      else if(data?.type==='preview'){if(preview)preview(data.world,data.image);else data.image?.close();}
      else if(data?.type==='progress')progress(data.message,data.detail);
      else if(data?.type==='resolved')resolved(data.source);
      else if(data?.type==='error'){
        const error=new Error(data.message);error.name=data.name;
        if(Number.isFinite(data.retryAt))error.retryAt=data.retryAt;
        finish(reject,error);
      }
    };
    // Do not expose underlying worker errors (including browser request context).
    worker.onerror=()=>finish(reject,Error('The scanner worker stopped. Reload this page or try a prebuilt world.'));
    worker.onmessageerror=()=>finish(reject,Error('The scanner returned an unreadable world.'));
    if(signal?.aborted){abort();return;}
    const initial=WorkerClass===globalThis.Worker?metadataURL(input,options):null;
    try{worker.postMessage({type:'scan',input,options,startedAt,...(initial?{initial}:{}),...(preview?{preview:true,palette}:{})});}
    catch{finish(reject,Error('The scanner could not start this request.'));return;}
    if(initial)fetch(initial,{credentials:'omit',redirect:'follow',referrerPolicy:'no-referrer',
      headers:{Accept:'application/vnd.github+json'},signal:request.signal}).then(res=>{
      if(finished)return;
      // Transfer the stream, not an unbounded decoded body. The worker still
      // checks the final origin, status, rate headers and byte limit itself.
      const body=res.body;
      worker.postMessage({type:'metadata',url:res.url,status:res.status,headers:[...res.headers],body},body?[body]:[]);
    }).catch(()=>{if(!finished)worker.postMessage({type:'metadata',failed:true});});
  });
}

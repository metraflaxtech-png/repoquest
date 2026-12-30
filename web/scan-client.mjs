// Keep tree parsing, ranking, hashing and graph construction off the main thread.
export function scanPublicWorld(input,{signal,progress=()=>{},resolved=()=>{},WorkerClass=globalThis.Worker,...options}={}){
  if(signal?.aborted)return Promise.reject(signal.reason||new DOMException('Scan cancelled.','AbortError'));
  if(typeof WorkerClass!=='function')return Promise.reject(Error('A browser with Web Workers is needed for safe scans. Use a prebuilt world or the local CLI.'));
  return new Promise((resolve,reject)=>{
    let worker;
    try{worker=new WorkerClass(new URL('./scan-worker.mjs',import.meta.url),{type:'module',name:'repoquest-scan'});}
    catch{reject(Error('The scanner worker could not start. Reload this page or try a prebuilt world.'));return;}
    let finished=false;
    const finish=(fn,value)=>{
      if(finished)return;finished=true;signal?.removeEventListener('abort',abort);worker.terminate();fn(value);
    };
    const abort=()=>finish(reject,signal.reason||new DOMException('Scan cancelled.','AbortError'));
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{
      if(finished)return;
      if(data?.type==='world')finish(resolve,data.world);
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
    try{worker.postMessage({type:'scan',input,options});}
    catch{finish(reject,Error('The scanner could not start this request.'));}
  });
}

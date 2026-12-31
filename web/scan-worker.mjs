import {scanGitHub} from './github.mjs';
import * as core from './scan.mjs';
let giveMetadata=null;
self.addEventListener('message',async({data})=>{
  if(data?.type==='metadata'){giveMetadata?.(data);return;}
  if(data?.type!=='scan')return;
  try{
    // The app already needs the same static renderer for the playable world.
    // Warm it while metadata is in flight; never wait on it to finish a scan.
    if(data.preview&&typeof OffscreenCanvas==='function')import('./runtime/engine.js').catch(()=>{});
    const emitPreview=world=>{
      world.repo.primary_language??=null;
      let image;
      try{
        if(globalThis.RepoQuest?.tourRenderer&&typeof OffscreenCanvas==='function'){
          const canvas=new OffscreenCanvas(384,216);
          globalThis.RepoQuest.tourRenderer({world,theme:data.palette||'overworld',canvas})(0,true);
          image=canvas.transferToImageBitmap();
        }
        self.postMessage({type:'preview',world,...(image?{image}:{})},image?[image]:[]);
      }catch{image?.close();self.postMessage({type:'preview',world});}
    };
    const incoming=data.initial?new Promise(resolve=>{giveMetadata=resolve}):null;
    let first=true;
    const fetcher=async(url,init)=>{
      if(!incoming||!first)return fetch(url,init);
      first=false;
      if(url!==data.initial||init.redirect!=='follow')throw Error('Unexpected initial lookup.');
      const packet=await new Promise((resolve,reject)=>{
        const aborted=()=>reject(init.signal.reason);
        if(init.signal.aborted){aborted();return;}
        init.signal.addEventListener('abort',aborted,{once:true});
        incoming.then(value=>{init.signal.removeEventListener('abort',aborted);resolve(value)});
      });
      giveMetadata=null;
      if(packet.failed)throw Error('Could not reach GitHub.');
      return {status:packet.status,ok:packet.status>=200&&packet.status<300,url:packet.url,
        headers:new Headers(packet.headers),body:packet.body};
    };
    const world=await scanGitHub(data.input,{...data.options,core,fetcher,startedAt:data.startedAt,
      preview:data.preview?emitPreview:null,
      progress:(message,detail)=>self.postMessage({type:'progress',message,detail}),
      resolved:source=>self.postMessage({type:'resolved',source})});
    world.repo.primary_language??=null;
    self.postMessage({type:'world',world});
  }catch(error){
    self.postMessage({type:'error',name:error?.name||'Error',message:error?.message||'Unable to open this repository.',
      retryAt:Number.isFinite(error?.retryAt)?error.retryAt:null});
  }
});

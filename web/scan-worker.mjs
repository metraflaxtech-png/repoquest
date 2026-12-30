import {scanGitHub} from './github.mjs';
import * as core from './scan.mjs';
self.addEventListener('message',async({data})=>{
  if(data?.type!=='scan')return;
  try{
    const world=await scanGitHub(data.input,{...data.options,core,
      progress:(message,detail)=>self.postMessage({type:'progress',message,detail}),
      resolved:source=>self.postMessage({type:'resolved',source})});
    self.postMessage({type:'world',world});
  }catch(error){
    self.postMessage({type:'error',name:error?.name||'Error',message:error?.message||'Unable to open this repository.',
      retryAt:Number.isFinite(error?.retryAt)?error.retryAt:null});
  }
});

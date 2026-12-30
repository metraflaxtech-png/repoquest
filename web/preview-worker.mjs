// Draw the same pinned world and tour poses as the interactive game. No DOM,
// player journal, timers or repository requests belong in the preview worker.
import './runtime/engine.js';
let canvas=null,draw=null;
self.onmessage=({data})=>{
  try{
    if(data.type==='init'){
      canvas=new OffscreenCanvas(384,216);
      draw=globalThis.RepoQuest.tourRenderer({world:data.world,theme:data.theme,canvas});
    }else if(data.type==='frame'&&draw){
      draw(data.time,data.still,data.theme);
      const image=canvas.transferToImageBitmap();
      self.postMessage({image},[image]);
    }
  }catch{
    self.postMessage({failed:true});self.close();
  }
};

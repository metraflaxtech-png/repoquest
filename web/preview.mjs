// The shelf postcard is a renderer, never a hidden interactive game. Only one
// frame may be in flight and every transferred bitmap is closed after use.
export function workerTour({world,theme,win}){
  if(!win.Worker||!win.OffscreenCanvas||!win.ImageBitmap)throw Error('Worker canvas unavailable');
  const worker=new win.Worker(new URL('./preview-worker.mjs',import.meta.url),{type:'module',name:'repoquest-tour'});
  let pending=null,failed=false,timer=null;
  function done(){
    if(timer!==null)win.clearTimeout(timer);
    timer=null;const wait=pending;pending=null;return wait;
  }
  function fail(){
    failed=true;worker.terminate();done()?.reject(Error('Preview unavailable'));
  }
  worker.onerror=event=>{event.preventDefault();fail();};
  worker.onmessageerror=fail;
  worker.onmessage=({data})=>{
    if(!data?.image){fail();return;}
    const wait=done();if(wait)wait.resolve(data.image);else data.image.close();
  };
  try{worker.postMessage({type:'init',world,theme});}catch(error){fail();throw error;}
  return {
    offthread:true,
    seekTour(time,still,palette){
      return new Promise((resolve,reject)=>{
        if(failed||pending){reject(Error('Preview unavailable'));return;}
        pending={resolve,reject};timer=win.setTimeout(fail,10000);
        try{worker.postMessage({type:'frame',time,still,theme:palette});}catch{fail();}
      });
    },endTour:fail,
  };
}
export function previewLoop({controller,canvas,button,viewport,doc,win,palette=()=>undefined,paletteInput=null,onFrame=()=>{},onFail=()=>{}}){
  // A worker frame already owns a complete bitmap. Transfer it directly to
  // the postcard instead of copying it through a second 2D drawing surface.
  // The DOM renderer still uses the ordinary 2D fallback.
  const bitmap=controller.offthread?canvas.getContext('bitmaprenderer'):null;
  const context=bitmap?null:canvas.getContext('2d'),motion=win.matchMedia('(prefers-reduced-motion: reduce)');
  if(!bitmap&&!context)throw Error('Canvas unavailable');
  let stopped=false,paused=motion.matches,inView=true,id=0,last=null,t=0,delay=200,busy=false,painted=false,refreshPending=false;
  function visible(){return !stopped&&!paused&&!doc.hidden&&inView;}
  function cancel(){if(id)win.clearTimeout(id);id=0;last=null;}
  function sync(){
    const label=paused?'Resume preview':'Pause preview';
    if(button.textContent!==label){button.textContent=label;button.setAttribute('aria-label',label);}
    if(!visible()){cancel();return;}
    if(!id&&!busy){if(last===null)last=win.performance.now();id=win.setTimeout(frame,delay);}
  }
  function draw(force=false){
    busy=true;const started=win.performance.now();
    function finish(source){
      try{
        if(!stopped&&(!painted||visible()||force)){
          if(bitmap)bitmap.transferFromImageBitmap(source);
          else{context.imageSmoothingEnabled=false;context.drawImage(source,0,0,canvas.width,canvas.height);}
          if(!painted){painted=true;onFrame();}
        }
      }finally{source.close?.();busy=false;}
      if(stopped)return;
      if(refreshPending){refreshPending=false;draw(true);return;}
      // Expensive paints get more rest. The worker does not block input.
      delay=Math.max(200,Math.min(2500,Math.ceil((win.performance.now()-started)*(controller.offthread?3:16))));
      sync();
    }
    try{
      const src=controller.seekTour(t,motion.matches,palette());
      if(src?.then)src.then(finish).catch(fail);else finish(src);
    }catch{fail();}
  }
  function frame(){
    id=0;if(!visible())return;
    const now=win.performance.now();if(last!==null)t+=Math.min(2.5,(now-last)/1000);
    last=now;draw();
  }
  function refresh(){if(stopped)return;if(busy){refreshPending=true;return;}cancel();draw(true);}
  function toggle(){paused=!paused;sync();}
  function preference(){paused=motion.matches;sync();}
  const observer=win.IntersectionObserver?new win.IntersectionObserver(entries=>{
    for(const item of entries)if(item.target===viewport){inView=item.isIntersecting;sync();}
  }):null;
  function stop(){if(stopped)return;stopped=true;cancel();observer?.disconnect();
    button.removeEventListener('click',toggle);doc.removeEventListener('visibilitychange',sync);paletteInput?.removeEventListener('change',refresh);
    if(motion.removeEventListener)motion.removeEventListener('change',preference);else motion.removeListener(preference);
    controller.endTour();
  }
  function fail(){if(!stopped){stop();onFail();}}
  button.addEventListener('click',toggle);doc.addEventListener('visibilitychange',sync);paletteInput?.addEventListener('change',refresh);
  if(motion.addEventListener)motion.addEventListener('change',preference);else motion.addListener(preference);
  observer?.observe(viewport);draw();sync();return stop;
}

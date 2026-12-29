// Play the actual staged world. The postcard copies its current engine canvas;
// it never owns independent game state or a second renderer.
export function previewLoop({controller,canvas,button,viewport,doc,win}) {
  const context=canvas.getContext('2d'),motion=win.matchMedia('(prefers-reduced-motion: reduce)');
  if(!context)throw Error('Canvas unavailable');
  let stopped=false,paused=motion.matches,inView=true,id=0,last=null,t=0;
  function draw(){
    const source=controller.seekTour(t);
    context.imageSmoothingEnabled=false;
    context.drawImage(source,0,0,canvas.width,canvas.height);
  }
  function visible(){return !stopped&&!paused&&!doc.hidden&&inView}
  function cancel(){if(id)win.clearTimeout(id);id=0;last=null}
  function frame(){
    id=0;if(!visible())return;
    const now=win.performance.now();
    if(last!==null)t+=Math.min(0.25,(now-last)/1000);
    last=now;draw();id=win.setTimeout(frame,100);
  }
  function sync(){
    const label=paused?'Resume preview':'Pause preview';
    button.textContent=label;button.setAttribute('aria-label',label);
    if(visible()){if(!id){last=win.performance.now();id=win.setTimeout(frame,100)}}else cancel();
  }
  function toggle(){paused=!paused;sync()}
  function preference(){paused=motion.matches;sync()}
  const observer=win.IntersectionObserver?new win.IntersectionObserver(entries=>{
    for(const item of entries)if(item.target===viewport){inView=item.isIntersecting;sync()}
  }):null;
  draw();button.addEventListener('click',toggle);doc.addEventListener('visibilitychange',sync);
  if(motion.addEventListener)motion.addEventListener('change',preference);else motion.addListener(preference);
  observer?.observe(viewport);sync();
  return ()=>{if(stopped)return;stopped=true;cancel();observer?.disconnect();
    button.removeEventListener('click',toggle);doc.removeEventListener('visibilitychange',sync);
    if(motion.removeEventListener)motion.removeEventListener('change',preference);else motion.removeListener(preference);
    controller.endTour()};
}

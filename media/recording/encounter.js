([op,arg,width])=>{
  const g=window.repoquestGame, root=document.querySelector(".rq");
  if(!root||!g||typeof g.captureFrameAt!=="function")throw Error("Integrated live encounter capture API is missing");
  const buttons=sel=>Array.from(root.querySelectorAll(sel));
  const encounter=()=>({
    state:g.getState(),
    prompt:root.querySelector(".rq-dialogue")?.textContent?.trim() || "",
    choices:buttons('[data-rq-action="boss-answer"]').map(b=>({value:b.getAttribute("data-rq-answer"),text:b.textContent.trim()})),
    // The DOM text is supporting evidence, never a replacement painted onto a frame.
    panel:root.querySelector(".rq-panel")?.innerText || root.textContent
  });
  if(op==="travel"){
    if(!g.fastTravel(arg))throw Error("real file travel failed");
    return JSON.stringify(encounter());
  }
  if(op==="open"){
    const items=buttons('[data-rq-action="boss-challenge"]');
    if(items.length!==1)throw Error("expected one visible challenge control");
    items[0].click();return JSON.stringify(encounter());
  }
  if(op==="answer"){
    const items=buttons('[data-rq-action="boss-answer"]').filter(b=>b.getAttribute("data-rq-answer")===arg);
    if(items.length!==1||items[0].disabled)throw Error("missing/enabled unique answer control");
    items[0].click();return JSON.stringify(encounter());
  }
  if(op==="snapshot")return JSON.stringify(encounter());
  if(op==="frame"){
    const src=g.captureFrameAt(arg);
    if(!(src instanceof HTMLCanvasElement)||src.width<1||src.height<1)throw Error("expected native encounter scene");
    const out=document.createElement("canvas");out.width=width;out.height=2*Math.round((width*src.height/src.width)/2);
    const ctx=out.getContext("2d");ctx.imageSmoothingEnabled=false;ctx.drawImage(src,0,0,out.width,out.height);
    return out.toDataURL("image/png");
  }
  throw Error("unknown collector action");
}

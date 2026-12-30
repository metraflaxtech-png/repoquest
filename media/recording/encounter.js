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
  if(op==="questTarget"){
    const tab=buttons('button').find(b=>b.textContent.trim()==='Quests');
    if(!tab)throw Error('Quest log not available');
    tab.click();
    const route=buttons('.rq-quest').find(b=>b.querySelector('strong')?.textContent==='Break the guardian’s seal');
    const description=route?.querySelector('small')?.textContent||'';
    const match=/^Answer the guardian of (.+)\.$/.exec(description);
    return JSON.stringify({...encounter(),questTarget:match?.[1]||null});
  }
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
    const proto=CanvasRenderingContext2D.prototype, saved=proto.fillText;
    const draws=[];
    proto.fillText=function(text,x,y,maxWidth){
      const m=this.measureText(text), k=maxWidth>0&&m.width>maxWidth?maxWidth/m.width:1;
      const t=this.getTransform();
      const bounds=[(x-m.actualBoundingBoxLeft*k)*t.a+t.e,(y-m.actualBoundingBoxAscent)*t.d+t.f,
                    (x+m.actualBoundingBoxRight*k)*t.a+t.e,(y+m.actualBoundingBoxDescent)*t.d+t.f];
      if(!bounds.every(Number.isFinite)||t.b!==0||t.c!==0||t.a<=0||t.d<=0)throw Error("Unexpected caption transform");
      draws.push({canvas:this.canvas,bounds,text:String(text)});return saved.apply(this,arguments);
    };
    let src;
    try{src=g.captureFrameAt(arg);}finally{proto.fillText=saved;}
    if(!(src instanceof HTMLCanvasElement)||src.width<1||src.height<1)throw Error("expected native encounter scene");
    const out=document.createElement("canvas");out.width=width;out.height=2*Math.round((width*src.height/src.width)/2);
    const ctx=out.getContext("2d");ctx.imageSmoothingEnabled=false;ctx.drawImage(src,0,0,out.width,out.height);
    let min=null, lines=0;
    for(const {canvas,bounds,text} of draws)if(canvas===src){
      const [l,t,r,b]=bounds, margin=Math.min(l,t,src.width-r,src.height-b);
      if(margin<8)throw Error("Caption outside safe text area: "+text);
      lines++;min=min===null?margin:Math.min(min,margin);
    }
    if(g.getState().boss&&lines<4)throw Error("Expected measured encounter labels");
    return JSON.stringify({png:out.toDataURL("image/png"),lines,margin:min});
  }
  throw Error("unknown collector action");
}

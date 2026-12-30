// Draw the overworld, its inhabitants, guardian encounters and tour frames.
import { H, W, canvasText, clamp, cut, leaf, list, noise, rect, sprite } from './shared.mjs';
import { BODIES, HEADS } from './styles.mjs';
import { npcPos, roadRadius, streets } from './layout.mjs';
import { guardian } from './guardians.mjs';

const PINE=[
  '......i......','.....iti.....','....ittci....','...ittccci...','....tccsci...','..ittccssci..','.itccccsssci.','...cccsssci..',
  '.itcccccssci.','itccccssssssi','...ccsssssi..','..itcccssssi.','itccccssssssi','..sssssssssi.','.....bbi.....','.....bbi.....'];
const OAK=['....iiiii.....','..iittcccii...','.ittttcccsti..','ittttccctcccii','itcccttccccsci','icctccccccsssi','iccccccssscssi',
  '.iscsscccsssi.','..isssssissi..','....ibbbii....','.....ibbi.....','.....ibbi.....'];
const HERO=['....iiii....','...irrrri...','..irrrarrri.','.irrrraarri.','....iffti...','...iffftti..','...iiifiii..','..irrrraai..','..irrrrccsi.',
  '..iskkccssi.','...ikgggki..','...ibiiibi..','...ib..ibi..','..ibb..ibbi.'];
function person(c,x,y,dir,step,keeper=null,t=0){
  let s=HERO.slice();
  if(dir==='up'){s[4]='....iuuui...';s[5]='...iuuuuui..';s[6]='...iuuuuui..';s[8]='..icccrrrci.';}
  if(dir==='left'||dir==='right'){s[4]='....iiffti..';s[5]='....iffffi..';s[8]='...irrrccsi.';}
  if(step){s[12]='..ibi...bi..';s[13]='..ib....ib..';}
  let col={i:'#2f3440',r:'#c75b42',a:'#f9b66d',f:'#e1a773',t:'#ffd19a',c:'#59858b',s:'#385c6a',k:'#67554e',g:'#e2bd68',b:'#59473e',u:'#805738'};
  if(keeper){
    const {skin,hair,cloth,head,body,prop,idle,phase,locks}=keeper;
    s=[...HEADS[head],'....iffti...','...iffftti..','...iiifiii..',...BODIES[body]];
    if(locks===1)s[5]='..iuffftui..';
    if(locks===2){s[4]='...iuufti...';s[6]='..iuuifiii..';}
    col={...col,r:cloth[0],a:cloth[1],f:skin[0],t:skin[1],c:cloth[1],s:cloth[2],u:hair};
    // Distinct little loops: a shoulder roll, a nod, a look behind,
    // or a heel tap. Feet and shadow stay planted at the interaction point.
    const beat=(t/(2.2+idle*.54)+phase)%1,active=beat>.52&&beat<.76;
    const lean=active&&idle===0?2:0,nod=active&&idle===1?1:0,heel=active&&idle===3?1:0;
    if(active&&idle===2){s[4]='...iuuffi...';s[5]='...iuftti...';}
    if(heel)s[s.length-1]='..ibb...bb..';
    rect(c,x-7,y-1,15,3,'#535c4d');
    const ky=y-1-Math.floor(s.length*1.5);
    sprite(c,s.slice(0,7),x-8+lean,ky+nod,1.5,col);
    sprite(c,s.slice(7),x-8,ky+10,1.5,col);
    const px=x+(active&&idle===0?1:0),py=y-(active&&idle===1?2:0);
    if(prop===0){rect(c,px+4,py-12,8,6,'#503e36');rect(c,px+5,py-11,6,4,'#f5dfaa');rect(c,px+8,py-11,1,4,'#a57a53');} // book
    if(prop===1){rect(c,px+6,py-16,2,17,'#654a38');rect(c,px+5,py-18,4,4,'#d6a964');} // staff
    if(prop===2)lantern(c,px+8,py+3,t,true);
    if(prop===3){rect(c,px-9,py-9,5,6,'#765141');rect(c,px-8,py-8,3,2,'#d39a62');} // satchel
    if(prop===4){rect(c,px+6,py-13,1,10,'#3b6452');rect(c,px+5,py-13,5,3,'#9dc775');} // sprig
    if(prop===5){rect(c,px+5,py-11,6,4,'#f7deab');rect(c,px+4,py-12,2,5,'#ad794b');rect(c,px+10,py-12,2,5,'#ad794b');} // scroll
    if(prop===6){rect(c,px-8,py-15,2,12,'#825c45');rect(c,px-10,py-15,7,3,'#809492');} // hammer
    if(prop===7){rect(c,px+3,py-10,7,5,'#915d45');rect(c,px+5,py-14,3,6,'#c68b55');rect(c,px+5,py-8,2,2,'#544949');} // lute
    return;
  }
  rect(c,x-6,y-1,13,3,'#535c4d');sprite(c,s,x-7,y-20-(step?1:0),1.5,col,dir==='left');
}
const shade=(color,amount)=>{
  const n=parseInt(color.slice(1),16),r=Math.round((n>>16)*amount),g=Math.round((n>>8&255)*amount),b=Math.round((n&255)*amount);
  return '#'+(r<<16|g<<8|b).toString(16).padStart(6,'0');
};
function smoke(c,x,y,t,s,power=1){
  for(let i=0;i<3;i++){const u=(t*.4+i/3+s%13/13)%1;
    c.globalAlpha=(1-u)*.52;rect(c,x+Math.sin(u*5+s%7)*4,y-u*15,2+u*5,2+u*4,power>1?'#d8cdc0':'#f8eed4');}
  c.globalAlpha=1;
}
function crenel(c,x,y,w,col,light){
  rect(c,x,y+3,w,4,col);
  for(let dx=0;dx<w-1;dx+=5){rect(c,x+dx,y,3,5,col);rect(c,x+dx,y,2,1,light);}
}
function roof(c,x,y,half,height,style,colors){
  const [dark,mid,light]=colors;
  for(let j=0;j<height;j++){
    const h=height-1-j;
    let span=half+3,off=0;
    if(style==='gable'||style==='cross'||style==='spire')span=Math.max(2,half+3-Math.floor(h*(style==='spire'?1.34:1)));
    if(style==='hip')span=Math.max(4,half+3-Math.floor(h*.64));
    if(style==='stepped'||style==='terrace')span=half+3-Math.floor(h/3)*(style==='stepped'?3:2);
    if(style==='cupola'||style==='dome'||style==='arched')span=Math.max(3,Math.round((half+3)*Math.sqrt(Math.max(.04,1-(h/height)**2))));
    if(style==='shed'){span=half+3-Math.floor(h*.39);off=-Math.floor(h*.39);}
    if(style==='saw'){span=half+3-Math.floor(h*.42);off=Math.floor(h*.36);}
    rect(c,x+off-span,y-height+j,span*2+1,1,j===0?dark:j<3?light:j%4===0?dark:mid);
    if(j>2&&j%4===2)for(let k=-span+3+(j%8?0:3);k<span;k+=7)rect(c,x+off+k,y-height+j,2,1,light);
  }
  rect(c,x-half-3,y-1,half*2+7,2,dark);rect(c,x-half-3,y-2,half*2+7,1,light);
}
function windowPane(c,x,y,w,h,pane,frame){
  rect(c,x,y,w,h,frame);rect(c,x+1,y+1,w-2,h-2,pane);
  rect(c,x+Math.floor(w/2),y+1,1,h-2,frame);if(h>5)rect(c,x+1,y+Math.floor(h/2),w-2,1,frame);
}
function lantern(c,x,y,t,warm){
  rect(c,x-1,y-10,2,10,'#584f45');rect(c,x-3,y-11,6,2,'#665848');rect(c,x-3,y-15,6,5,'#634f42');
  if(warm){c.globalAlpha=.15;rect(c,x-6,y-18,12,12,'#ffcc69');c.globalAlpha=.26;rect(c,x-4,y-16,8,8,'#ffcc69');c.globalAlpha=1;}
  rect(c,x-2,y-14,4,3,warm?(Math.floor(t*5)%4===0?'#ffd89b':'#ffe8b3'):'#d8ac67');
  rect(c,x-2,y-16,4,1,'#807055');
}
function building(c,o,t,p,night){
  const {x,y,s:seed,half,wall:height}=o,top=y-height;
  let [dark,mid,light,profile]=o.art;
  if(night){dark=shade(dark,.71);mid=shade(mid,.76);light=shade(light,.83);}
  const {role,design}=o,colors=[dark,mid,light],wall=night?'#a39b85':'#dfc69e',wallShadow=night?'#716e69':'#a78d6b',
    edge=p.ink,pane=night?'#ffd58a':'#aac8bc';
  rect(c,x-half-3,y+1,half*2+8,3,p.grassDark[o.r.bio]);
  // Every visual facade preserves the original solid base and door footprint.
  rect(c,x-half,top,half*2,height,edge);
  rect(c,x-half+1,top+1,half*2-2,height-2,wall);
  rect(c,x+half-4,top+1,3,height-2,wallShadow);
  rect(c,x-half+1,y-3,half*2-2,2,wallShadow);
  if(role==='castle'){
    const tower=6+design%4,tx=x-half-2,ty=top-6-design%5;
    rect(c,x-half,top-4,half*2,5,mid);crenel(c,x-half,top-8,half*2,dark,light);
    for(const side of [tx,x+half-tower+2]){
      rect(c,side,ty,tower,height+7,dark);rect(c,side+1,ty+4,tower-2,height+1,wallShadow);
      if(design%3===0)roof(c,side+Math.floor(tower/2),ty+3,Math.floor(tower/2),10,'spire',colors);
      else crenel(c,side-1,ty-5,tower+2,dark,light);
      windowPane(c,side+2,ty+7,4,8,pane,edge);
    }
    for(let j=top+4;j<y-3;j+=5)for(let i=x-half+10+(j%2)*5;i<x+half-9;i+=9)rect(c,i,j,6,1,wallShadow);
    rect(c,x-4,top+2,8,10,mid);rect(c,x-3,top+3,6,5,light);rect(c,x,top+7,1,4,light);
    rect(c,x-1,top-14,1,9,edge);rect(c,x,top-14,10,5,mid);rect(c,x,top-14,9,1,light);
  }else if(role==='tower'){
    const h=11+design%8,towerW=Math.max(7,half-3-(design%6));
    rect(c,x-towerW,top-8,towerW*2+1,10,dark);
    rect(c,x-towerW+2,top-6,towerW*2-3,8,wall);rect(c,x-towerW+2,top-3,towerW*2-3,1,wallShadow);
    roof(c,x,top-8,towerW,h,['spire','cupola','stepped'][design%3],colors);
    windowPane(c,x-3,top-5,6,8,pane,dark);
    rect(c,x,top-8-h-5,1,7,edge);rect(c,x+1,top-8-h-5,9,4,light);rect(c,x+1,top-8-h-1,5,1,mid);
  }else if(role==='library'){
    roof(c,x,top,half,11+(design%5),['gable','arched','hip','stepped'][design%4],colors);
    if(design%3===1)roof(c,x+3,top-2,Math.floor(half*.6),14,'gable',colors);
    if(design%3===2){rect(c,x-4,top-17,8,7,dark);windowPane(c,x-3,top-16,6,5,pane,mid);roof(c,x,top-16,4,6,'arched',colors);}
    rect(c,x-half+1,top+1,half*2-2,2,light);
    for(const dx of [-half+4,half-6]){rect(c,x+dx,top+3,3,height-5,wallShadow);rect(c,x+dx-1,top+2,5,2,light);}
    for(const dx of [-half+8,half-12]){
      rect(c,x+dx,top+5,6,7,edge);rect(c,x+dx+1,top+6,1,5,mid);rect(c,x+dx+3,top+6,1,5,'#ce9464');rect(c,x+dx+4,top+7,1,4,'#91aaa3');
    }
    rect(c,x-3,top-6,7,4,dark);rect(c,x-2,top-5,5,2,light);rect(c,x,top-5,1,2,mid);
  }else if(role==='forge'){
    roof(c,x,top,half,8+design%4,['shed','saw','hip'][design%3],colors);
    const cx=design%2?x-half+2:x+half-6;rect(c,cx,top-14,6,15,dark);rect(c,cx+1,top-13,4,14,wallShadow);rect(c,cx-1,top-14,8,2,light);
    smoke(c,cx+2,top-15,t,seed,2);
    rect(c,x-half+3,y-11,8,9,dark);rect(c,x-half+4,y-8,6,5,'#db814b');
    rect(c,x-half+5,y-7,4,4,Math.floor(t*7)%2?'#ffc671':'#ffe19d');
    rect(c,x+half-9,top+4,5,6,edge);rect(c,x+half-10,top+5,7,2,light);rect(c,x+half-7,top+6,1,3,mid);
  }else if(role==='lab'){
    // A glass dome and copper ribs over a solid laboratory base.
    const dome=10+design%7;for(let j=0;j<dome;j++){const span=Math.round((half+2)*Math.sqrt(Math.max(.04,1-((dome-1-j)/dome)**2)));
      rect(c,x-span,top-dome+j,span*2+1,1,j<2?light:j%5===0?dark:j%2?mid:'#83a69e');
      if(j>2){for(const k of [-Math.floor(span/2),0,Math.floor(span/2)])rect(c,x+k,top-dome+j,1,1,light);}
    }
    rect(c,x-half-2,top-1,half*2+5,3,dark);
    for(const dx of [-half+4,half-10]){
      const wx=x+dx;windowPane(c,wx,top+4,6,7,pane,dark);rect(c,wx+2,top+7,2,2,'#ad72aa');
    }
    rect(c,x-1,top-11,3,3,'#f3de9b');
  }else if(role==='market'){
    roof(c,x,top,half,8,'hip',colors);
    const stripe=seed%2?light:mid,other=seed%2?mid:light;
    for(let dx=-half-2;dx<half+2;dx+=5){
      const k=Math.min(5,half+2-dx);rect(c,x+dx,top+1,k,6,((dx+half+2)/5)%2?stripe:other);
      rect(c,x+dx,top+6,k-1,2,dark);
    }
    for(const dx of [-half+3,half-9]){rect(c,x+dx,y-8,7,6,dark);rect(c,x+dx+1,y-7,5,4,'#d7a26c');rect(c,x+dx+2,y-8,2,2,'#ad5d53');}
  }else if(role==='ruin'){
    rect(c,x-half,top,half*2,height,'#687d76');rect(c,x-half+2,top+3,half*2-4,height-5,'#96a294');
    for(let dx=-half;dx<half;dx+=6){const h=3+noise(dx,seed)%8;rect(c,x+dx,top-h,5,h+6,dark);rect(c,x+dx,top-h,4,1,light);}
    for(let j=top+5;j<y-3;j+=5)for(let k=-half+1+(j%2)*4;k<half-3;k+=8)rect(c,x+k,j,5,1,'#647568');
    for(let i=0;i<height-2;i+=3){const xx=x-half+3+Math.floor(Math.sin(i+seed)*3);rect(c,xx,top+i,4,2,i%2?p.leaf:p.tip);}
    windowPane(c,x+half-8,top+5,5,7,'#526b65',dark);
  }else{
    // Five footprints read at walking distance: a lantern cupola, paired
    // gables, a stepped longhouse, a low workshop or a plain village roof.
    const rise=10+design%7,form=design%5;
    if(form===0){
      roof(c,x,top,half,rise-2,'hip',colors);
      rect(c,x-5,top-rise-4,10,7,dark);windowPane(c,x-3,top-rise-3,6,5,pane,edge);
      roof(c,x,top-rise-3,5,7,'cupola',colors);
    }else if(form===1){
      const wing=Math.floor(half*.49);
      roof(c,x-half+wing,top,wing,rise,'gable',colors);
      roof(c,x+wing,top+1,half-wing,rise+3,'gable',colors);
    }else if(form===2){
      roof(c,x,top,half,rise,'stepped',colors);
      rect(c,x-half+2,top-6,7,8,wallShadow);roof(c,x-half+5,top-5,4,6,'gable',colors);
    }else if(form===3){
      roof(c,x,top,half,rise,'shed',colors);
      rect(c,x-half+1,top-rise-4,6,9,wallShadow);rect(c,x-half,top-rise-5,8,3,dark);
      smoke(c,x-half+4,top-rise-6,t,seed);
    }else roof(c,x,top,half,rise,profile,colors);
    for(let i=-half+3;i<half-1;i+=9)rect(c,x+i,top+2,1,height-4,wallShadow);
    rect(c,x-half+1,top+1,half*2-2,2,mid);
  }
  // A facade attachment changes the roofline and tells neighbouring
  // lodges apart without widening their solid bases or hiding their doors.
  const wing=o.propSide*(half-6),wx=x+wing,ey=y-12;
  switch(o.prop){
    case 0: // deep bay, little tile cap
      rect(c,wx-4,ey-2,9,9,wallShadow);windowPane(c,wx-3,ey-1,7,6,pane,dark);
      roof(c,wx,ey-1,4,4,'hip',colors);break;
    case 1: // trellis and climbing flowers
      rect(c,wx-4,ey-1,1,11,dark);rect(c,wx+3,ey-2,1,12,dark);
      for(let j=0;j<4;j++){rect(c,wx-4,ey+j*2,8,1,wallShadow);rect(c,wx-2+(j%2)*2,ey+j*2-2,3,3,p.leaf);}
      rect(c,wx-1,ey-3,2,2,light);break;
    case 2: // stacked firewood under a projecting awning
      for(let j=0;j<2;j++)for(let k=0;k<3-j;k++){
        rect(c,wx-5+k*4+j,y-5-j*3,4,3,'#885e43');rect(c,wx-5+k*4+j,y-5-j*3,2,2,'#d2a478');}
      roof(c,wx,y-9,5,4,'shed',colors);break;
    case 3: // hanging shop sign
      rect(c,wx-4,ey-3,8,2,dark);rect(c,wx-3,ey-2,1,4,edge);rect(c,wx+2,ey-2,1,4,edge);
      rect(c,wx-4,ey+1,9,6,dark);rect(c,wx-3,ey+2,7,4,light);rect(c,wx-1,ey+3,3,2,mid);break;
    case 4: // deep slatted shutters
      rect(c,wx-5,ey,10,7,mid);for(let j=1;j<7;j+=2)rect(c,wx-4,ey+j,8,1,light);
      rect(c,wx-6,ey+7,12,2,dark);break;
    case 5: // a rain barrel with two iron hoops
      rect(c,wx-3,y-9,7,9,'#926d4c');rect(c,wx-4,y-8,9,6,'#a9835b');
      rect(c,wx-4,y-7,9,1,dark);rect(c,wx-4,y-4,9,1,dark);break;
  }
  guildSign(c,o);
  // Common passable doorway and front windows retain consistent affordances.
  rect(c,x-4,y-10,9,10,edge);rect(c,x-3,y-9,7,9,role==='ruin'?'#505951':'#805d4b');
  rect(c,x+2,y-6,1,1,'#f7ca85');rect(c,x-5,y,11,2,'#baad8d');
  if(role==='house'||role==='tower'||role==='ruin')
    windowPane(c,x+(o.propSide>0?-half+3:half-8),y-12,5,6,pane,dark);
}
const DYES=['#975754','#5678a4','#735690','#358477','#9f6f38','#5f7963','#a35779','#5c7281'];
function guildSign(c,o){
  const x=o.x-4,y=o.y-o.wall+1,n=o.crest;
  rect(c,x-1,y-1,10,7,'#564838');rect(c,x,y,8,6,DYES[n%8]);
  // Three stitched bars encode eight distinct pennant faces.
  for(let j=0;j<3;j++)rect(c,x+1+j*2,y+1+((n>>(3+j))&1)*2,1,2,'#f7dd9c');
  rect(c,x+1,y+6,2,1,DYES[n%8]);rect(c,x+5,y+6,2,1,DYES[n%8]);
}
function shoreline(c,r,p,cam){
  function plate(y,inset,col){const x=r.x+inset,w=r.w-2*inset,h=r.h-2*inset;const sy=r.y+y+inset;
    rect(c,x+10,sy,w-20,h,col);rect(c,x+5,sy+3,w-10,h-6,col);rect(c,x+2,sy+6,w-4,h-12,col);rect(c,x,sy+10,w,h-20,col);}
  plate(6,-3,p.shade);plate(4,-2,p.cliff);plate(1,-1,p.sand);plate(0,0,p.sand);plate(-1,3,p.grass[r.bio]);
  const lo=r.x+8+Math.max(0,Math.floor((cam.x-r.x-20)/13))*13,hi=Math.min(r.x+r.w-10,cam.x+cam.w+8);
  for(let xx=lo;xx<hi;xx+=13){const n=noise(xx,r.id);
    rect(c,xx,r.y+r.h+1,3+n%6,1,p.sand);if(n%3===0)rect(c,xx+3,r.y+r.h-2,2,4,p.cliff);}
}
// Dense, non-walkable wilderness extends past the last district. Its
// features live on world coordinates (not the viewport), so they stay put
// while the camera moves. Work is bounded by the visible area, not repo size.
function hinterland(c,a,p,cam,t){
  const x0=cam.x-28,y0=cam.y-26,x1=cam.x+cam.w+28,y1=cam.y+cam.h+26;
  rect(c,cam.x,cam.y,cam.w,cam.h,p.shade);
  const visible=a.regions.filter(r=>r.x<x1&&r.x+r.w>x0&&r.y<y1&&r.y+r.h>y0);
  const covered=(x,y,w,h)=>visible.some(r=>x>=r.x+5&&y>=r.y+6&&x+w<=r.x+r.w-5&&y+h<=r.y+r.h-6);
  // A winding, narrow creek. A sandy shelf on one bank and animated
  // reflections on the other keep water recognisable at village scale.
  const creek=(x)=>Math.round(82+Math.sin(x/96+(a.seed%83)) *24+Math.sin(x/36)*8);
  const period=193;
  for(let x=Math.floor(x0/8)*8;x<x1;x+=8){
    const yy=creek(x);
    for(let y=yy+Math.floor((y0-yy)/period)*period;y<y1;y+=period){
      if(covered(x,y-4,9,24))continue;
      const n=noise(x>>3,y,a.seed),w=11+n%3;
      rect(c,x,y-3,8,w+8,p.cliff);rect(c,x,y-2,8,w+5,p.sand);
      rect(c,x,y,8,w,p.sea);if(n%3!==1)rect(c,x+(Math.floor(t*2)+n)%4,y+2+n%5,3,1,p.wave);
      if(n%5===1)rect(c,x+4,y-1,3,1,p.foam);
    }
  }
  // Small groves overlap at irregular offsets; no impassable tree is
  // drawn on a real street. Banks, clearings and outcrops break up the canopy.
  for(let j=Math.floor(y0/19);j<=Math.floor(y1/19);j++)for(let i=Math.floor(x0/24);i<=Math.floor(x1/24);i++){
    const n=noise(i,j,a.seed^1437),x=i*24+(n&15),y=j*19+((n>>>4)%10);
    if(covered(x-14,y-21,29,25))continue;
    const bank=((y-creek(x))%period+period)%period;
    if(bank<18||bank>period-4){
      if(n%3===0){rect(c,x,y-5,1,5,p.leaf);rect(c,x+2,y-7,1,7,p.crown);rect(c,x+1,y-8,3,2,p.sand);}
      continue;
    }
    if(n%7===0){
      const w=5+n%10;
      rect(c,x-3,y-1,w+4,3,p.ink);rect(c,x-2,y-4,w,5,p.cliff);rect(c,x,y-6,w-3,5,p.grassDark[4]);
      rect(c,x+1,y-6,w-4,1,p.grass[4]);rect(c,x+w-3,y-3,2,4,p.cliff);continue;
    }
    if(n%5===0||n%7===3){rect(c,x-2,y-1,5,2,p.leaf);rect(c,x-2,y-3,2,2,p.crown);rect(c,x+2,y-2,2,2,p.tip);if(n%3===1){rect(c,x-2,y-4,2,1,p.sand);rect(c,x+3,y-3,2,1,p.sand);}continue;}
    const dx=n%4,sz=7+(n>>>7)%6;
    rect(c,x-1,y-6,3,7,p.ink);rect(c,x,y-3,2,3,p.cliff);
    if(n&1){ // pine: three staggered tiers
      for(let v=0;v<3;v++){const half=3+v*2+(sz>>2),top=y-19+v*5;
        rect(c,x-half+2,top+1,half*2-3,3,p.leaf);rect(c,x-half,top+3,half*2,3,p.leaf);
        rect(c,x-half+2,top+1,half,2,p.crown);rect(c,x+1,top+4,half-1,2,p.ink);}
      rect(c,x-2,y-20,4,2,p.crown);
    }else{ // broadleaf: a bright crown with two separated leaf clusters
      rect(c,x-sz+2,y-17,sz*2-3,11,p.leaf);rect(c,x-sz,y-14,sz*2,6,p.leaf);
      rect(c,x-sz+4,y-19,sz+2,8,p.crown);rect(c,x-sz+2,y-16,sz,4,p.crown);
      rect(c,x+2,y-13+dx,sz-4,3,p.shade);rect(c,x-sz+5,y-19,4,1,p.tip);
    }
  }
}
function terrain(c,a,r,p,cam,t){
  shoreline(c,r,p,cam);
  const gx=Math.max(r.x+8,cam.x-8),gy=Math.max(r.y+5,cam.y-8),ex=Math.min(r.x+r.w-8,cam.x+cam.w+10),ey=Math.min(r.y+r.h-7,cam.y+cam.h+10);
  for(let yy=Math.floor(gy/8)*8;yy<ey;yy+=8)for(let xx=Math.floor(gx/8)*8;xx<ex;xx+=8){
    const n=noise(xx>>3,yy>>3,a.seed);
    const x=xx+(n&3),y=yy+(n>>>3&3);if(x<r.x+8||y<r.y+5)continue;
    const g=p.grassDark[r.bio],sway=Math.floor((Math.sin(t*2+n%17)+1)*.75);
    if(n%5===0){rect(c,x,y,2,1,g);rect(c,x+1+sway,y-2,1,3,g);rect(c,x+3,y-1,1,2,g);}
    else if(n%7===2){rect(c,x,y,2,1,g);rect(c,x+2,y+1,2,1,g);}
    else if(n%13===0){rect(c,x,y+1,1,3,g);rect(c,x-1+sway,y,3,1,r.bio===3?'#edf0dc':(n%2?'#eed8a1':'#dba383'));}
  }
  // The landing and spine join footbridges; residential lanes turn with the plots.
  const spine=r.x+25;
  // Loads change at each gate and junction. Keep the lane's exposed earth
  // visible at quiet crossings and lay wider courses on the through route.
  const walk=(x,y,xx,yy,load)=>{
    if(xx<cam.x-8||x>cam.x+cam.w+8||yy<cam.y-8||y>cam.y+cam.h+8)return;
    const n=roadRadius(load);rect(c,x-n-1,y-n-1,xx-x+2*n+3,yy-y+2*n+3,p.pathDark);
    rect(c,x-n,y-n,xx-x+2*n+1,yy-y+2*n+1,load?p.path:p.grassDark[r.bio]);
  };
  walk(r.x+4,r.gate,spine,r.gate,r.quayLeft);walk(spine,r.gate,r.x+r.w-5,r.gate,r.quayRight);
  let previous=r.gate;
  walk(spine,r.y+5,spine,previous,r.north);
  for(let j=0;j<r.lanes.length;j++){
    const next=r.lanes[j][0][1];walk(spine,previous,spine,next,r.spineLoads[j]+r.through);previous=next;
  }
  walk(spine,previous,spine,r.y+r.h-5,r.through);
  for(const lane of r.lanes){
    if(lane[0][1]<cam.y-40||lane[0][1]>cam.y+cam.h+40)continue;
    // Border first, then fill: bends have one continuous worn edge, not seams.
    for(const rim of [1,0])for(let i=1;i<lane.length;i++){
      const load=lane.loads[i-1],radius=roadRadius(load)+rim,color=rim?p.pathDark:load?p.path:p.grassDark[r.bio];
      const [x,y]=lane[i-1],[xx,yy]=lane[i];
      if(xx<cam.x-8||x>cam.x+cam.w+8)continue;
      rect(c,x-radius,Math.min(y,yy)-radius,xx-x+2*radius+1,Math.abs(yy-y)+2*radius+1,color);
    }
  }
  for(const o of r.homes){if(o.x<cam.x-28||o.x>cam.x+cam.w+28||o.y<cam.y-28||o.y>cam.y+cam.h+4)continue;
    const ly=o.lane[o.join][1],rad=roadRadius(o.traffic);rect(c,o.x-rad,o.y,rad*2+1,ly-o.y,o.traffic?p.path:p.grassDark[r.bio]);
    const n=o.s;for(let i=0;i<4;i++)rect(c,o.x-9+i*6,ly-3+noise(i,n)%6,2+(n%2),1,p.pathDark);
  }
  for(const q of r.squares){if(q.x<cam.x-24||q.x>cam.x+cam.w+24||q.y<cam.y-32||q.y>cam.y+cam.h+30)continue;
    const {x,y,n}=q,wide=17+n%5;
    // Low clipped corners and broken courses of cobbles mark a little public square.
    rect(c,x-wide+4,y-17,wide*2-7,29,p.pathDark);rect(c,x-wide,y-13,wide*2+1,21,p.pathDark);
    rect(c,x-wide+5,y-16,wide*2-9,27,p.path);rect(c,x-wide+1,y-12,wide*2-1,19,p.path);
    for(let j=0;j<5;j++)for(let i=0;i<5;i++){const v=noise(i,j,n);if(v%3!==1)rect(c,x-14+i*6+j%2*2,y-11+j*4,3+v%3,1,v%2?p.pathDark:p.pathLight);}
  }
}
function squareFurnishing(c,q,p,t,night){
  const {x,y,n}=q,yy=y-9;
  if(n%3===0){ // little water trough, with a moving glint along the lip
    rect(c,x-7,yy-4,15,7,p.ink);rect(c,x-6,yy-6,13,8,'#96a398');rect(c,x-5,yy-5,11,3,p.sea);
    rect(c,x-4+(Math.floor(t*2)+n)%7,yy-4,3,1,p.foam);rect(c,x-6,yy,13,1,'#697c76');
  }else if(n%3===1){ // two-tier flowering planter
    rect(c,x-7,yy-3,15,4,'#8a6c50');rect(c,x-9,yy-4,19,2,'#cda976');
    for(let i=0;i<5;i++){const py=yy-6-(noise(i,n)%3);rect(c,x-7+3*i,py,3,4,p.leaf);rect(c,x-7+3*i,py,2,2,i%2?'#e5aa8c':'#edcb80');}
  }else{ // a bench with a reading light
    rect(c,x-6,yy-4,13,3,'#bc9568');rect(c,x-5,yy-1,2,3,'#795e4d');
    rect(c,x+4,yy-1,2,3,'#795e4d');rect(c,x-6,yy-7,13,2,'#a3815c');lantern(c,x+11,yy+1,t,night);
  }
}
function tree(c,d,r,p,t){
  const {x,y,n}=d,k=n%3;
  // Repeating streetside details carry the district identity far beyond
  // its entrance. Keep them off the pavement and away from file doorways.
  if(k===1){
    rect(c,x-7,y-1,15,3,p.grassDark[r.bio]);
    if(r.bio===4){ // trimmed berry topiary in a terracotta planter
      rect(c,x-5,y-5,11,6,'#a97457');rect(c,x-7,y-6,15,3,'#d39d72');rect(c,x-1,y-10,3,5,'#815d49');
      rect(c,x-5,y-17,10,10,p.leaf);rect(c,x-7,y-15,14,6,p.leaf);rect(c,x-4,y-18,8,3,p.crown);
      for(const [dx,dy] of [[-4,-13],[1,-15],[3,-11]])rect(c,x+dx,y+dy,2,2,'#dc9b9a');return;}
    if(r.bio===5){ // amber signal beacon beside the watch road
      rect(c,x-3,y-15,7,15,'#8b7963');rect(c,x-5,y-17,11,3,p.ink);rect(c,x-3,y-22,7,5,'#d79b5d');
      rect(c,x-1,y-24+(Math.floor(t*3+n)%2),3,7,'#f4d188');rect(c,x-5,y-2,11,3,'#ac9a7f');return;}
    if(r.bio===2){ // a reading stand with an open folio
      rect(c,x-2,y-9,4,10,'#8a6952');rect(c,x-8,y-12,17,5,'#9e7c58');
      rect(c,x-7,y-14,6,5,'#ebdcb7');rect(c,x,y-13,7,5,'#e0cdac');rect(c,x-1,y-13,1,6,'#7f765e');return;}
    if(r.bio===3){ // a blacksmith's block on a cut stump
      rect(c,x-5,y-7,11,8,'#976b4e');rect(c,x-2,y-10,6,4,'#617478');
      rect(c,x-7,y-14,15,5,'#657c7d');rect(c,x-10,y-14,7,2,'#a3b1a6');rect(c,x-5,y-15,14,2,'#a3b1a6');return;}
    if(r.bio===1){ // straw sparring partner on a simple crossbar
      rect(c,x,y-13,2,14,'#996d46');rect(c,x-6,y-12,14,2,'#916946');
      rect(c,x-3,y-13,7,8,'#caa668');rect(c,x-2,y-18,5,5,'#e1bf81');rect(c,x-3,y-11,7,1,'#99694d');return;}
  }
  const spruce=r.bio===1||r.bio===3||n%3===0,rows=spruce?PINE:OAK,sz=n%4===0?1:2, off=Math.floor((Math.sin(t*2+n%13)+1)*.55);
  rect(c,x-6*sz,y-1,13*sz,2*sz,p.grassDark[r.bio]);
  const colors={i:p.shade,b:'#835f43',s:p.leaf,c:p.crown,t:r.bio===3?'#d4e1cf':p.tip};
  sprite(c,rows,x-7*sz+off,y-rows.length*sz,sz,colors);
}
// A district's public landmark is visible from the ferry landing. Repeat
// its materials at the squares so large districts retain their identity.
function civic(c,x,y,kind,p,t){
  const ink=p.ink,wood='#906445',gold='#e9c583',stone='#9fa79b',tile='#687e9b';
  const pole=(dx,h,col)=>{rect(c,x+dx,y-h,2,h,wood);rect(c,x+dx+2,y-h,7,4,col);rect(c,x+dx+2,y-h+4,4,2,col);};
  if(kind===0){ // Gatehouse: paired crenellated towers and an open arch.
    for(const dx of [-13,5]){rect(c,x+dx,y-19,9,19,stone);crenel(c,x+dx-1,y-23,11,ink,stone);
      rect(c,x+dx+4,y-15,2,5,ink);}
    rect(c,x-6,y-15,12,5,'#829394');rect(c,x-6,y-11,3,4,stone);rect(c,x+3,y-11,3,4,stone);pole(9,31,'#c98b61');
  }else if(kind===1){ // Sand sparring ring and straw-faced archery targets.
    rect(c,x-15,y-3,31,5,'#d6b782');for(const dx of [-9,6]){
      rect(c,x+dx,y-14,2,15,wood);rect(c,x+dx-4,y-18,10,8,'#b68d57');
      rect(c,x+dx-3,y-19,8,10,gold);rect(c,x+dx-2,y-17,6,6,'#a35d4f');rect(c,x+dx,y-15,2,2,gold);}
    pole(-15,20,'#9d6354');
  }else if(kind===2){ // Two-storey archive with illuminated book spines.
    rect(c,x-13,y-17,27,17,wood);roof(c,x,y-15,14,8,'hip',[ink,'#6b8e82','#aec5a2']);
    for(const yy of [-12,-6])for(let i=0;i<9;i++)rect(c,x-11+i*2.7,y+yy,2,4,[gold,tile,'#ce937f'][i%3]);
    rect(c,x-14,y-8,29,1,ink);rect(c,x-14,y-2,29,2,ink);
  }else if(kind===3){ // Kiln and copper flue with light behind the grate.
    rect(c,x-12,y-11,24,12,wood);roof(c,x-2,y-10,12,7,'shed',[ink,'#aa7c56',gold]);
    rect(c,x+4,y-25,6,19,'#956f65');rect(c,x+3,y-26,8,3,'#715651');smoke(c,x+7,y-27,t,19);
    rect(c,x-7,y-8,9,8,ink);rect(c,x-5,y-6,5,5,'#dc9250');rect(c,x-4,y-4,3,3,gold);
  }else if(kind===4){ // Walled reflecting pool, pergola and hanging vines.
    rect(c,x-13,y-5,27,8,stone);rect(c,x-11,y-4,23,5,p.sea);rect(c,x-9+Math.floor(t*2)%12,y-3,6,1,p.foam);
    for(const dx of [-12,10])rect(c,x+dx,y-18,3,16,wood);rect(c,x-15,y-21,31,4,wood);
    for(let i=0;i<8;i++){const xx=x-13+i*4,yy=y-21+(i%3);rect(c,xx,yy,4,5,p.leaf);rect(c,xx,yy+3,2,2+i%4,p.crown);
      if(i%2)rect(c,xx,yy+3,2,2,'#db9cb2');}
  }else{ // Raised signal watchtower with a view over both approaches.
    for(const dx of [-7,6])rect(c,x+dx,y-19,3,19,wood);
    for(let i=0;i<10;i++){rect(c,x-6+i,y-12+i,2,2,'#a1815e');rect(c,x+6-i,y-12+i,2,2,'#a1815e');}
    rect(c,x-10,y-25,21,9,ink);rect(c,x-8,y-23,17,5,gold);rect(c,x-1,y-24,2,8,wood);
    roof(c,x,y-25,10,8,'gable',[ink,tile,'#a8bed0']);pole(10,34,'#c48359');
  }
}
function vista(c,r,p,t){const x=r.x+110,y=r.y+29;rect(c,x-17,y-2,35,5,p.grassDark[r.bio]);civic(c,x,y,r.bio,p,t);}
// Non-interactive wildlife uses absolute seeded loops, so playback can be
// sought in any order and the animals never become phantom collision objects.
function critter(c,x,y,t,seed){
  const step=Math.floor(t*6+seed)%2,kind=seed%3;
  rect(c,x-4,y,10,2,'#647257');
  if(kind===0){ // hare
    rect(c,x-3,y-5-step,7,5,'#9d795c');rect(c,x+1,y-7-step,4,4,'#c4a17b');
    rect(c,x+1,y-10-step,1,4,'#a47d60');rect(c,x+3,y-11-step,1,5,'#cdb293');
    rect(c,x-4,y-4-step,2,2,'#e8d7b0');rect(c,x+3,y-6-step,1,1,'#4e4742');
    rect(c,x-1,y-step,2,1,'#8c6854');rect(c,x+3,y-1+step,2,1,'#8c6854');
  }else if(kind===1){ // fox
    rect(c,x-3,y-5,7,5,'#b97148');rect(c,x+2,y-7,4,4,'#ce905b');
    rect(c,x+2,y-9,1,2,'#805c4c');rect(c,x+5,y-9,1,2,'#805c4c');
    rect(c,x-6,y-5,4,3,'#d0a17b');rect(c,x-7,y-6,2,2,'#ebd2a1');
    rect(c,x-1,y-1+step,1,2,'#745748');rect(c,x+3,y-step,1,2,'#745748');rect(c,x+4,y-6,1,1,'#4e4742');
  }else{ // duck
    rect(c,x-3,y-4,7,4,'#d9d2b0');rect(c,x+2,y-7,4,4,'#e9dfba');
    rect(c,x+5,y-5,2,2,'#ba8151');rect(c,x+4,y-6,1,1,'#4e4742');rect(c,x-1,y+step,2,1,'#b38e62');
  }
}
function bird(c,x,y,t,seed){
  const up=Math.floor(t*5+seed)%3;
  rect(c,x-1,y,4,1,'#f2e4c0');rect(c,x+2,y+1,2,1,'#b09d86');
  for(const side of [-1,1]){rect(c,x+side*2,y+up-1,2,1,'#e7dabc');rect(c,x+side*4,y+up-2,2,1,'#aeb49e');}
}
function ambient(c,a,r,t,near,actors,night,p){
  const seed=noise(r.id,52,a.seed);
  // Visitors are scenery, not keepers. They keep to the public quay and
  // never intercept a door, interaction, or pathfinding hit test.
  const distance=Math.max(2,r.w-86),phase=(t*(6+r.id%4)+seed%distance)%(distance*2);
  const vx=r.x+42+Math.min(phase,2*distance-phase),vy=r.gate+2;
  if(near(vx,vy)){const facing=phase<distance?1:-1;
    actors.push({y:vy,draw:()=>{const stride=Math.floor(t*3)%2;
      rect(c,vx-4,vy,9,2,p.grassDark[r.bio]);rect(c,vx-3,vy-3+stride,2,4,'#665545');
      rect(c,vx+1,vy-2-stride,2,4,'#665545');rect(c,vx-3,vy-9,7,7,DYES[(r.id+3)%8]);
      rect(c,vx-2,vy-13,5,5,'#d9ad82');rect(c,vx-3,vy-14,7,3,'#b6925d');rect(c,vx-4+facing,vy-12,9,1,'#8c704a');}});
  }
  // A small local patrol near the district vista, away from lodge doors.
  const x=r.x+49+Math.sin(t*.8+seed%9)*15,y=r.y+30+Math.cos(t*.6+seed%7)*5;
  if(near(x,y))actors.push({y,draw:()=>critter(c,x,y,t,seed)});
  for(let i=0;i<2;i++){
    const n=noise(i,r.id,a.seed),x=r.x+20+n%(r.w-40)+Math.sin(t*.42+n%11)*20,
      y=r.y+16+(n>>>9)%Math.max(8,Math.floor(Math.min(34,r.h/5)))+Math.cos(t*.7+n%7)*6;
    if(!near(x,y))continue;
    if(night){actors.push({y,draw:()=>{const flicker=Math.floor(t*4+n)%5;
      if(flicker<3){c.globalAlpha=.22;rect(c,x-2,y-2,5,5,'#f6d98b');c.globalAlpha=1;rect(c,x,y,1,1,'#fff1ad');}}});}
    else actors.push({y:y+20,draw:()=>bird(c,x,y-14,t,n)});
  }
}
function ferryWater(c,b,p,cam,t){
  // A navigable channel runs through the narrow gap. Its shallow banks stop
  // at the district coastline; traffic never paints over the water as land.
  const x=b.horiz?b.x+8:b.x-40,y=b.horiz?b.y-40:b.y+8;
  const w=b.horiz?b.w-16:b.w+80,h=b.horiz?b.h+80:b.h-16;
  if(x+w<cam.x||x>cam.x+cam.w||y+h<cam.y||y>cam.y+cam.h)return;
  rect(c,x,y,w,h,p.sea);
  for(let i=0;i<12;i++){const n=noise(i,b.x,b.y),xx=x+2+n%Math.max(1,w-7),yy=y+2+(n>>>8)%Math.max(1,h-4);
    rect(c,xx+Math.floor(t*1.5+i)%2,yy,3+n%3,1,i%4===0?p.foam:p.wave);}
}
function bridge(c,b,p,cam){
  const width=6+roadRadius(b.traffic),dx=b.horiz?0:Math.floor((b.w-width)/2),dy=b.horiz?Math.floor((b.h-width)/2):0;
  b={...b,x:b.x+dx,y:b.y+dy,w:b.horiz?b.w:width,h:b.horiz?width:b.h};
  if(b.horiz){rect(c,b.x,b.y,b.w,b.h,'#6e5548');for(let x=Math.max(b.x,Math.floor((cam.x-b.x)/4)*4+b.x);x<Math.min(b.x+b.w,cam.x+cam.w+2);x+=4){rect(c,x,b.y+2,3,b.h-3,'#cf9b69');if((x-b.x)%16===0)rect(c,x,b.y-3,3,6,'#7a5949');}rect(c,b.x,b.y,b.w,2,'#ac8258');}
  else{rect(c,b.x,b.y,b.w,b.h,'#775e4d');for(let y=Math.max(b.y,Math.floor((cam.y-b.y)/4)*4+b.y);y<Math.min(b.y+b.h,cam.y+cam.h+2);y+=4){rect(c,b.x+2,y,b.w-4,3,'#cc9e6c');if((y-b.y)%16===0){rect(c,b.x-1,y,3,3,p.cliff);rect(c,b.x+b.w-2,y,3,3,p.cliff);}}}}
function chest(c,x,y,open){const edge='#6d4b43';rect(c,x-4,y-5,9,6,edge);rect(c,x-3,y-6-(open?2:0),7,3,'#e4a95f');rect(c,x-3,y-2,7,2,'#9b663e');rect(c,x-1,y-4,2,3,'#ffdc8a');}
function portal(c,x,y,t){for(let i=0;i<16;i++){const u=i*Math.PI/8;rect(c,x+Math.cos(u)*4,y-5+Math.sin(u)*7,2,2,i%2?'#75548b':'#b28db1');}
  rect(c,x-1,y-5+Math.sin(t*3)*2,2,2,'#fff4bf');}
function relic(c,o){const {x,y}=o, statue=o.kind==='statue';rect(c,x-5,y-1,11,3,'#79867a');rect(c,x-4,y-3,9,3,'#afaf98');
  if(statue){rect(c,x-2,y-14,5,5,'#697c78');rect(c,x-2,y-15,4,2,'#bdc0a3');rect(c,x-4,y-10,8,7,'#8da298');rect(c,x-4,y-10,2,7,'#bfbd9c');}
  else{rect(c,x-4,y-8,8,6,'#82918a');rect(c,x-3,y-10,6,3,'#a7af9c');rect(c,x-2,y-7,4,1,'#5a716b');}}
function creature(c,o,x,y,k,t,cleared=false){
  const g=guardian(o),kind=o.s%3,phase=t*2.5+(o.s%53)/9,bob=Math.round(Math.sin(phase)*1.3),
    lift=Math.round((Math.sin(phase)+1)*1.8),base=y+(cleared?2*k:0)-k*bob;
  const block=(dx,dy,w,h,color)=>rect(c,x+dx*k,base+dy*k,w*k,h*k,color);
  rect(c,x-7*k,y+k,14*k,2*k,g.shadow);
  if(kind<2){
    // A leathery stepped wing and a patterned fan have different silhouettes.
    for(const sign of [-1,1]){
      const bar=(dx,dy,w,h,color)=>block(sign<0?-dx-w:dx,dy,w,h,color);
      if(!kind){
        bar(4,-9,5,3,g.ink);bar(7,-12-lift,5,7,g.ink);bar(10,-15-lift,4,6,g.ink);bar(13,-16-lift,2,4,g.light);
        bar(7,-10-lift,4,4,g.shadow);bar(10,-13-lift,3,3,g.body);bar(8,-9-lift,1,4,g.light);
      }else{
        bar(3,-13-lift,8,9,g.ink);bar(8,-15-lift,5,8,g.ink);bar(11,-13-lift,4,6,g.ink);
        bar(4,-12-lift,8,6,g.body);bar(9,-13-lift,4,5,g.shadow);bar(8,-11-lift,3,3,g.light);
        bar(4,-5,6,5,g.shadow);bar(6,-4,2,2,g.light);bar(6,-1,1,3,g.light);
      }
    }
  }else{
    const sway=Math.round(Math.sin(phase)*2);
    block(3,-4,7,4,g.shadow);block(8,-6,6,5,g.body);block(12,-8+sway,4,6,g.shadow);
    block(14,-10+sway,3,5,g.body);block(15,-12+sway,2,3,g.light);
    for(let i=0;i<3;i++)block(5+i,-9+i*2,3,2,g.light);
  }
  sprite(c,g.rows,x-Math.floor(g.rows[0].length/2)*k,base-g.rows.length*k,k,
    {i:g.ink,b:g.body,h:g.light,l:g.shadow,e:cleared?g.shadow:g.spark});
}
function boss(c,o,t,defeated){creature(c,o,o.x-o.half-9,o.y+4,1.35,t,defeated);}
// This painted encounter belongs to the same state as the accessible
// controls. Captures see real answers and victories, never an invented win.
function battle(c,b,t,still){
  const g=guardian(b.o),won=b.phase==='victory'||b.phase==='cleared',age=Math.max(0,t-b.effectAt);
  const ink='#202838',gold='#edc578',paper='#fff0cc',muted='#c9c4b6';
  rect(c,7,26,370,174,ink);rect(c,9,28,366,170,g.light);rect(c,11,30,362,166,g.sky);
  rect(c,138,33,232,160,ink);
  // A stepped halo and moving motes frame the creature like a bestiary plate.
  for(let band=0;band<4;band++){const inset=band*5;rect(c,19+inset,125-inset,108-inset*2,3,g.shadow);}
  for(let i=0;i<26;i++){const n=noise(i,37,b.o.s),x=18+n%111,y=46+noise(n,i)%76;
    rect(c,x,y+(still?0:Math.round(Math.sin(t+i))),i%4===0?2:1,1,i%5===0?g.light:g.shadow);}
  const hit=b.phase==='hit'||b.phase==='victory';
  const recoil=!still&&b.attempts&&age<.36?Math.round(Math.sin(age*32)*(1-age/.36)*(hit?5:2)):0;
  creature(c,b.o,75+recoil,119,3,still?0:t,won);
  if(!still&&b.attempts&&age<.9){
    for(let i=0;i<9;i++){const u=i*2.399,d=12+age*32;
      rect(c,75+Math.cos(u)*d,91+Math.sin(u)*d,2,2,hit?g.spark:g.light);}
  }
  c.textAlign='left';
  const line=(str,x,y,size,col,max,bold=false)=>{c.font=(bold?'bold ':'')+size+'px monospace';c.fillStyle=col;canvasText(c,str,x,y,max);};
  line('GUARDIAN / '+String(b.o.s%3+1).padStart(2,'0'),18,42,8,g.light,112,true);
  line(g.name.toUpperCase(),18,148,10,paper,113,true);
  line(won?'SEAL OPEN':'SEALS LEFT: '+(b.questions.length-b.answered),18,165,8,muted,110);
  rect(c,18,171,107,5,g.shadow);if(!won)rect(c,19,172,105*(b.questions.length-b.answered)/b.questions.length,3,g.light);
  line(won?'VICTORY':b.phase==='wrong'?'SHIELD HELD':b.phase==='hit'?'RUNE BROKEN':'RUNE CHALLENGE',148,50,13,won?g.spark:gold,214,true);
  line(cut(b.o.f.path,42),148,65,8,paper,213);
  if(won){
    line(b.phase==='cleared'?'You opened this seal before.':'The guardian yields the seal.',148,88,9,paper,212);
    line(b.xp?'Quest completed  +'+b.xp+' XP':'Seal recorded in this atlas.',148,108,9,g.light,212,true);
    line('All '+b.questions.length+' runes unlocked.',148,136,9,paper,210);
    line('Continue in the field guide.',148,178,8,muted,212);
  }else{
    line('ROUND '+(b.round+1)+'/'+b.questions.length,148,77,8,g.light,213,true);
    line(b.question.prompt,148,90,9,paper,213,true);
    b.question.options.forEach((option,i)=>{
      const chosen=b.phase==='wrong'&&b.selected===option,y=97+i*19;
      rect(c,147,y,213,18,chosen?g.shadow:'#344153');rect(c,148,y+1,19,16,chosen?g.sky:'#475569');
      line(String(i+1),155,y+12,9,g.spark,10,true);line(cut(option,36),171,y+12,8,paper,183);
    });
    line(b.phase==='wrong'?'Shield held. Try again.':b.question.options.length?'Choose a rune or press 1–'+b.question.options.length+'.':'Use the file facts for a clue.',148,178,8,muted,213);
  }
}
// Keep one nearby caption, in a gap beside the speaker. If every gap is
// occupied, leave the map clear; the full file name is also in the controls.
function mapCaption(c,s,cam){
  const o=s.hintObj;if(!o||s.encounter)return;
  const {player,a}=s,voice=s.speaking===o,n=npcPos(o);
  const distance=Math.hypot(player.x-o.x,player.y-o.y-6);
  if(distance>=32)return;
  const str=cut(voice?(list(o.f.symbols)[0]||{}).name||leaf(o.f.path):leaf(o.f.path),18);
  c.font='bold 8px monospace';const w=Math.ceil(c.measureText(str).width)+8,h=12;
  const r=o.r,anchor=voice?n.x:o.x;
  // Look for clear ground once per caption rather than testing every
  // building every frame. Prefer the lane just below the door or keeper.
  if(s.captionLodge!==o||s.captionVoice!==voice){
    const boxes=[],add=(x,y,right,bottom)=>{if(right>=anchor-110&&x<=anchor+110&&bottom>=o.y-94&&y<=o.y+65)boxes.push([x,y,right,bottom]);};
    for(const q of r.homes){
      add(q.x-q.half-6,q.y-q.wall-32,q.x+q.half+6,q.y+10); // roof, sign, chest and portal
      const k=npcPos(q);add(k.x-10,k.y-25,k.x+12,k.y+4);
      if(a.guardians.has(q))add(q.x-q.half-34,q.y-29,q.x-q.half+17,q.y+10);
    }
    for(const d of r.deco){
      const scale=d.n%4===0?1:2;
      add(d.x-8*scale,d.y-16*scale,d.x+9*scale,d.y+4);
    }
    for(const q of a.relics)if(q.r===r)add(q.x-10,q.y-23,q.x+11,q.y+5);
    add(r.x+84,r.y-12,r.x+138,r.y+34);
    const spots=[];
    for(let dy=-72;dy<=52;dy+=4)for(let dx=-64;dx<=64;dx+=4){
      const x=Math.round(anchor+dx-w/2),y=o.y+dy,right=x+w,bottom=y+h;
      if(x<r.x+4||right>r.x+r.w-4||y<r.y+4||bottom>r.y+r.h-4)continue;
      if(boxes.some(([l,t,rr,b])=>x<rr&&right>l&&y-2<b&&bottom>t))continue;
      spots.push({x,y,cost:dx*dx+(dy-14)*(dy-14)});
    }
    s.captionLodge=o;s.captionVoice=voice;s.captionSpots=spots.sort((l,r)=>l.cost-r.cost);
  }
  for(const {x:left,y} of s.captionSpots){
    const right=left+w,bottom=y+h;
    if(left<cam.x+3||right>cam.x+cam.w-3||y<cam.y+3||bottom>cam.y+cam.h-(s.tourMessage?40:3))continue;
    if(left<player.x+10&&right>player.x-9&&y-2<player.y+4&&bottom>player.y-23)continue;
    c.save();c.globalAlpha=clamp((32-distance)/18,0,1);
    rect(c,left,y,w,h,'#263d3e');
    if(voice){rect(c,left+1,y+1,w-2,h-2,'#f3dfac');rect(c,clamp(n.x,left+3,right-5),y-2,3,3,'#263d3e');}
    else rect(c,left+1,y,w-2,1,'#f4cc83');
    c.fillStyle=voice?'#3a4a40':'#fff0cb';c.textAlign='center';canvasText(c,str,left+w/2,y+9);c.restore();return;
  }
}
function render(s,t){
  const {c,a,player,p}=s,w=c.canvas?c.canvas.width:W,h=c.canvas?c.canvas.height:H;
  if(s.still)t=0;
  const cam={w,h,x:Math.round(a.width<w?(a.width-w)/2:clamp(player.x-w*.5,6,a.width-w+8)),y:Math.round(a.height<h?(a.height-h)/2:clamp(player.y-h*.55,-4,a.height-h+4))},near=(x,y,m=36)=>x>=cam.x-m&&x<=cam.x+w+m&&y>=cam.y-m&&y<=cam.y+h+m;
  s.cam=cam;c.setTransform(1,0,0,1,0,0);rect(c,0,0,w,h,p.sea);c.save();c.translate(-cam.x,-cam.y);
  const visible=a.regions.filter(r=>r.x<=cam.x+w+24&&r.x+r.w>=cam.x-24&&r.y<=cam.y+h+32&&r.y+r.h>=cam.y-24);
  const beat=Math.floor(t*10);
  function ground(g){
    const time=beat/10;hinterland(g,a,p,cam,time);
    for(const b of a.bridges)ferryWater(g,b,p,cam,time);
    for(const r of visible)terrain(g,a,r,p,cam,time);
    for(const b of a.bridges)if(b.x<cam.x+w&&b.x+b.w>cam.x&&b.y<cam.y+h&&b.y+b.h>cam.y)bridge(g,b,p,cam);
  }
  // Only the grass tips and glints move in this layer. Reuse one native
  // pixel buffer between those steps, but repaint on every camera change.
  // Actors, walking and input still receive every animation frame.
  if(c.canvas&&typeof OffscreenCanvas!=='undefined'){
    let bg=s.ground;
    if(!bg||bg.canvas.width!==w||bg.canvas.height!==h){
      const buffer=new OffscreenCanvas(w,h);bg=s.ground={canvas:buffer,ctx:buffer.getContext('2d')};
    }
    if(bg.x!==cam.x||bg.y!==cam.y||bg.theme!==s.theme||bg.beat!==beat){
      Object.assign(bg,{x:cam.x,y:cam.y,theme:s.theme,beat});bg.ctx.setTransform(1,0,0,1,-cam.x,-cam.y);ground(bg.ctx);
    }
    c.drawImage(bg.canvas,cam.x,cam.y);
  }else ground(c);
  const actors=[];
  for(const r of visible){
    if(near(r.x+110,r.y+29))actors.push({y:r.y+29,draw:()=>vista(c,r,p,t)});
    for(const q of r.squares)if(near(q.x,q.y))actors.push({y:q.y-7,draw:()=>q.n%3!==2?civic(c,q.x,q.y-10,r.bio,p,t):squareFurnishing(c,q,p,t,s.theme==='night')});
    ambient(c,a,r,t,near,actors,s.theme==='night',p);
    for(const d of r.deco)if(near(d.x,d.y))actors.push({y:d.y,draw:()=>tree(c,d,r,p,t)});
    for(const o of r.homes){if(!near(o.x,o.y,50))continue;
      actors.push({y:o.y,draw:()=>building(c,o,t,p,s.theme==='night')});
      const path=o.f.path, n=npcPos(o);
      actors.push({y:n.y,draw:()=>person(c,n.x,n.y,'down',0,o.keeper,s.still?0:t)});
      if(a.guardians.has(o))actors.push({y:o.y+4,draw:()=>boss(c,o,s.still?0:t,s.beaten.has(path))});
      if(o.f.todos)actors.push({y:o.y+6,draw:()=>chest(c,o.x+o.half-2,o.y+6,s.chests.has(path))});
      if(a.cycles.has(path))actors.push({y:o.y+9,draw:()=>portal(c,o.x-o.half+1,o.y+9,t)});
    }
    for(const o of a.relics)if(o.r===r&&near(o.x,o.y))actors.push({y:o.y,draw:()=>relic(c,o)});
  }
  // Highlight observed import routes, never inferred connections between neighbours.
  const current=s.routeOrigin;
  if(current){c.save();c.beginPath();c.rect(cam.x,cam.y,cam.w,cam.h);c.clip();c.lineJoin='round';c.lineCap='round';
    c.strokeStyle=s.theme==='night'?'#e1c479':'#95714a';
    if(s.routeCacheKey!==current){s.routeCacheKey=current;s.trails=list(current.f.imports).slice(0,24).map(p=>a.lookup.get(p)).filter(Boolean).map(dst=>({points:streets(a,current,dst),width:1+Math.floor(roadRadius(Math.min(current.traffic,dst.traffic))/2)}));}
    for(const trail of s.trails){c.lineWidth=trail.width;c.beginPath();trail.points.forEach(([x,y],i)=>{if(i)c.lineTo(x,y);else c.moveTo(x,y);});c.stroke();}c.restore();}
  if(!s.still&&s.theme!=='night'){const dusk=(1-Math.cos(t*Math.PI/70))*.065;
    c.save();c.globalAlpha=dusk;rect(c,cam.x,cam.y,cam.w,cam.h,'#aa663d');c.restore();}
  actors.push({y:player.y+.1,draw:()=>person(c,player.x,player.y,player.dir,player.walk&&Math.floor(t*7)%2)});
  actors.sort((x,y)=>x.y-y.y);for(const item of actors)item.draw();
  mapCaption(c,s,cam);
  c.restore();
  if(s.encounter&&!s.tourMessage){c.save();c.translate(Math.floor((w-W)/2),Math.floor((h-H)/2));battle(c,s.encounter,t,s.still);c.restore();}
  if(s.tourMessage)tourCaption(c,s.tourMessage,w,h);
}
function tourCaption(c,message,w,h){
  const x=18,safe=w-2*x,maxBody=4;
  // Wrap by measured advance, including paths without spaces. Preserve all
  // normal copy; exceptionally long identifiers end in a visible ellipsis.
  function wrap(text,limit){
    const out=[];let row='';
    for(const ch of String(text)){
      if(row&&c.measureText(row+ch).width>safe){
        const split=row.lastIndexOf(' ');
        if(split>0){out.push(row.slice(0,split));row=row.slice(split+1);}
        else {out.push(row);row='';}
        if(out.length===limit){let tail=out.pop();while(tail&&c.measureText(tail+'…').width>safe)tail=tail.slice(0,-1);out.push(tail+'…');return out;}
      }
      if(row||ch!==' ')row+=ch;
    }
    if(row)out.push(row);return out;
  }
  c.save();c.textAlign='left';c.font='bold 8px monospace';const heads=wrap(message.head,2);
  c.font='9px monospace';const body=wrap(message.body,maxBody),top=h-14-10*(heads.length+body.length)-4;
  rect(c,8,top,w-16,h-8-top,'#263a3d');rect(c,8,top,3,h-8-top,'#ebc17c');
  let y=top+11;c.font='bold 8px monospace';c.fillStyle='#eac182';
  for(const line of heads){canvasText(c,line,x,y);y+=10;}c.font='9px monospace';c.fillStyle='#fff3dc';
  for(const line of body){canvasText(c,line,x,y);y+=10;}c.restore();
}
function mapPaint(c,a,x,y,w,h,p,player){
  rect(c,x,y,w,h,p.shade);const scale=Math.min((w-6)/a.width,(h-6)/a.height),ox=x+(w-a.width*scale)/2,oy=y+(h-a.height*scale)/2;
  for(const b of a.bridges)rect(c,ox+b.x*scale,oy+b.y*scale,Math.max(1,b.w*scale),Math.max(1,b.h*scale),p.pathDark);
  for(const r of a.regions){rect(c,ox+r.x*scale,oy+r.y*scale,Math.max(1,r.w*scale),Math.max(1,r.h*scale),p.grass[r.bio]);
    if(w>200){const spacing=Math.max(1,Math.ceil(r.homes.length/100));for(let i=0;i<r.homes.length;i+=spacing){const o=r.homes[i];rect(c,ox+o.x*scale,oy+o.y*scale,Math.max(1,12*scale),Math.max(1,7*scale),p.shade);}}}
  if(player){const px=ox+player.x*scale,py=oy+player.y*scale;rect(c,px-2,py-2,5,5,'#263c3c');rect(c,px-1,py-1,3,3,'#ffe39b');}
}

export { building, civic, mapPaint, render, tourCaption };

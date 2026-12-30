// Draw the overworld, its inhabitants, guardian encounters and tour frames.
import { H, W, canvasText, clamp, cut, leaf, list, noise, rect, sprite } from './shared.mjs';
import { BODIES, HEADS } from './styles.mjs';
import { npcPos, roadRadius, streets } from './layout.mjs';
import { guardian } from './guardians.mjs';

// Hand-placed pixels: lit faces are always on the upper-left. The little
// gaps at the boughs keep silhouettes legible even in the night palette.
const PINE=[
  '.......i.......','......iti......','......itci.....','.....itccsi....','....ittccssi...',
  '.....cctcsi....','...ittcccssi...','..ittcccssssi..','....ccctcssi...','..iitcccssssi..',
  '.ittcttccssssi.','itcccccssssssi.','...ssccccsss...','.iittcccsssssi.',
  'ittcctccsssssii','..csssssisssi..','......ibbi.....','......ibhi.....','.....ibbibi....'];
const OAK=[
  '.....iiii.......','...iittcciii....','..ittTtccctcii..','.itTttccctttcci.',
  '.ittcccsctTtccci','itcccsttcccctssi','itcttcttTccsssci','isctttccccssscci',
  '.iscccssscctcssi','..isscscccssssi.','...iiissssiii...','.....ibsbbi.....',
  '.....ibbhbi.....','......ibbbi.....','.....ibbibbi....'];
const WILLOW=[
  '.....iiiii.....','...iittcccii...','..ittttccctci..','.itTttcccttcci.',
  '.itcttcccscttci','itcsscscssctcci','icssccsscscscci','ici.scisscscsii',
  'ici.ic.csicisci','.i..ic.bsi.c.i.','.i...i.bbi.i...','......ibbi.....',
  '......ibhi.....','.....ibbibi....'];
const CACTUS=[
  '......ii......','.....itci.....','.....itci...i.','..i..itci..ici',
  '.itciitci..ici','.itciitci..isi','.itcsscciiissi','..issiccccssi.',
  '.....itciss...','.....itci.....','.....itci.....','....iiccsi....'];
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
  // A quiet inhale and loose scarf, not a whole-character bounce.
  const breath=!step&&Math.floor(t*1.5)%4===2?1:0,flip=dir==='left';
  rect(c,x-6,y-1,13,3,'#535c4d');
  sprite(c,s.slice(0,8),x-7,y-20-(step?1:0)-breath,1.5,col,flip);
  sprite(c,s.slice(8),x-7,y-8-(step?1:0),1.5,col,flip);
  if(dir!=='up'){const sign=flip?1:-1;
    rect(c,x+sign*5-1,y-10-breath,3,2,col.a);rect(c,x+sign*7-1,y-10-breath,2,1,col.r);}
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
    const row=y-height+j,l=x+off-span,rr=x+off+span,ridge=x+(style==='shed'?half>>2:-(half>>2));
    rect(c,l,row,2*span+1,1,j<2?dark:mid);
    if(j>=2){
      rect(c,l+1,row,Math.max(1,Math.min(ridge-l-1,span)),1,j%4===0?mid:light);
      rect(c,rr-Math.floor(span*.22),row,Math.floor(span*.22),1,dark);
      if(j%4===0)for(let k=l+4+(j%8?0:3);k<rr-2;k+=7)rect(c,k,row,4,1,dark);
      if(j%4===2)for(let k=ridge+2+(j%8?0:3);k<rr-2;k+=7)rect(c,k,row,2,1,light);
    }
    rect(c,l,row,1,1,j>2?light:dark);rect(c,rr,row,1,1,dark);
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
function building(c,o,t,p,night,baked=false){
  const {x,y,s:seed,half,wall:height}=o,top=y-height;
  let [dark,mid,light,profile]=o.art;
  if(night){dark=shade(dark,.71);mid=shade(mid,.76);light=shade(light,.83);}
  const {role,design}=o,colors=[dark,mid,light],wall=night?'#a39b85':'#dfc69e',wallShadow=night?'#716e69':'#a78d6b',
    edge=p.ink,pane=night?'#ffd58a':'#aac8bc',m=materials(o.r,p);
  const alpine=o.r.landscape.tree==='fir',fired=o.r.landscape.tree==='fruit';
  rect(c,x-half-3,y+1,half*2+8,3,p.grassDark[o.r.bio]);
  // Every visual facade preserves the original solid base and door footprint.
  rect(c,x-half,top,half*2,height,edge);
  rect(c,x-half+1,top+1,half*2-2,height-2,wall);
  rect(c,x+half-4,top+1,3,height-2,wallShadow);
  rect(c,x-half+1,y-3,half*2-2,2,wallShadow);
  // Half-timbered snow-country lodges and ochre courses in orchards carry
  // the landscape into the architecture; roofs still identify the language.
  if(alpine&&role!=='ruin'){
    for(const d of [-1,1])for(let i=0;i<Math.min(8,height/2);i++)rect(c,x+d*(half-3-i),top+3+i,2,2,m.timber);
    rect(c,x-half+1,top+Math.floor(height*.5),half*2-2,1,m.timber);
  }else if(fired&&role!=='ruin'){
    for(let j=top+3;j<y-3;j+=4)for(let i=x-half+2+(j%3)*2;i<x+half-4;i+=9)rect(c,i,j,4,1,wallShadow);
  }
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

    rect(c,x-half+3,y-11,8,9,dark);rect(c,x-half+4,y-8,6,5,'#db814b');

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
    if(alpine&&form!==3){
      // Alpine half-timber hall: a long ridge, deep eaves, and a forward
      // gable with a carved vent. Its front wall stays the walkable width.
      roof(c,x,top+1,half,rise-2,'hip',colors);
      const cx=x+(form%2?-1:1)*Math.floor(half/3),wide=6+form;
      for(let j=0;j<wide+3;j++)rect(c,cx-j,top-wide-6+j,1+j*2,1,j<2?light:m.rockLight);
      for(const d of [-1,1])for(let j=0;j<wide+3;j++)rect(c,cx+d*j,top-wide-7+j,2,2,d<0?light:dark);
      rect(c,cx-1,top-8,3,4,dark);rect(c,cx-5,top-3,11,2,m.timber);
    }else if(fired&&(form===0||form===2||form===4)){
      // Orchard lodges have a tiled terrace, a rounded stair pavilion
      // and a shaded front arcade; there is no triangular chalet roof.
      roof(c,x,top+1,half,5,'terrace',colors);
      const cx=x+(form===2?-1:1)*Math.floor(half/2);
      rect(c,cx-4,top-10,9,8,m.rockLight);rect(c,cx-2,top-9,3,4,dark);
      roof(c,cx,top-10,5,7,'dome',colors);
      rect(c,x-half+1,top+1,half*2-2,5,wallShadow);
      for(let dx=3-half;dx<half-3;dx+=8){rect(c,x+dx,top+2,5,3,edge);rect(c,x+dx+1,top+1,3,1,edge);
        rect(c,x+dx+5,top+3,2,6,wall);rect(c,x+dx+4,top+8,4,1,m.rockLight);}
    }else if(form===0){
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
  if(o.entry){
    const cx=x-half+2,cy=top-12;
    // The entry keep has a visible local skyline, not just another flag.
    // Highland stone and an open clock lantern; in an orchard, a sun mill
    // with ivory canvas, four lattice sails, and a copper stair pavilion.
    if(fired){
      rect(c,cx-5,cy-7,11,22,edge);rect(c,cx-4,cy-6,8,20,m.rockLight);
      roof(c,cx,cy-6,6,8,'dome',colors);rect(c,cx-3,cy+4,3,6,dark);
      for(const [dx,dy] of [[1,1],[-1,-1],[1,-1],[-1,1]])for(let i=1;i<12;i++){
        rect(c,cx+dx*i,cy+dy*i,2,2,dark);
        if(i>=5){const side=dx*dy;rect(c,cx+dx*i+(side>0?-2:1),cy+dy*i,3,2,i%3?'#f4d7a3':m.timber);}
      }
      rect(c,cx-1,cy-1,4,4,dark);rect(c,cx,cy,2,2,light);
    }else{
      rect(c,cx-5,cy-3,12,21,edge);rect(c,cx-4,cy-4,8,20,m.rockLight);
      for(const d of [-5,4]){rect(c,cx+d,cy-10,3,9,dark);rect(c,cx+d,cy-10,2,2,light);}
      rect(c,cx-2,cy-8,5,7,m.timber);rect(c,cx-1,cy-7,3,4,'#f5ca79');
      roof(c,cx+1,cy-9,7,13,'spire',colors);
      rect(c,cx+1,cy-28,1,7,edge);rect(c,cx+2,cy-28,9,2,light);rect(c,cx+2,cy-26,6,2,mid);
      rect(c,cx-2,cy+2,6,6,dark);rect(c,cx-1,cy+3,4,4,'#f3dfaa');rect(c,cx+1,cy+3,1,2,dark);
    }

  }
  if(role==='castle'){const cx=x+half-7,cy=top-16;
    rect(c,cx-1,cy,5,9,wallShadow);rect(c,cx-2,cy,7,2,dark);}
  guildSign(c,o);
  // Common passable doorway and front windows retain consistent affordances.
  rect(c,x-4,y-10,9,10,edge);rect(c,x-3,y-9,7,9,role==='ruin'?'#505951':'#805d4b');
  rect(c,x+2,y-6,1,1,'#f7ca85');rect(c,x-5,y,11,2,'#baad8d');
  if(role==='house'||role==='tower'||role==='ruin')
    windowPane(c,x+(o.propSide>0?-half+3:half-8),y-12,5,6,pane,dark);
  if(!baked)lodgeLife(c,o,t);
}
function lodgeLife(c,o,t){
  const {x,y,wall,half,role,design,s}=o,top=y-wall;
  if(role==='forge'){
    const cx=design%2?x-half+2:x+half-6;
    smoke(c,cx+2,top-15,t,s,2);rect(c,x-half+5,y-7,4,4,Math.floor(t*7)%2?'#ffc671':'#ffe19d');
  }else if(role==='castle')smoke(c,x+half-6,top-17,t,s,2);
  else if(role==='house'&&design%5===3)smoke(c,x-half+4,top-16-design%7,t,s);
}
// Rasterize static masonry and a keeper's few animation cels only on a miss.
// A single bounded sheet per running world avoids hundreds of tiny canvases.
// Headless drawing without OffscreenCanvas follows exactly the same paint code.
const TILE_CLIP={b:[1,2,70,77],k:[18,43,37,35],t:[14,36,45,43],g:[10,39,51,44],v:[28,58,16,20]};
function tileSheet(s){
  const cols=12,rows=12,tw=72,th=88,aw=cols*tw,ah=rows*th;
  if(!s.c.canvas||typeof OffscreenCanvas==='undefined')return null;
  if(!s.tiles||s.tiles.theme!==s.theme){
    const canvas=new OffscreenCanvas(aw,ah),ctx=canvas.getContext('2d');
    if(!ctx)return null;
    s.tiles={theme:s.theme,canvas,ctx,keys:new Map(),slots:[],cursor:0};
  }
  const pool=s.tiles;
  return (key,x,y,draw)=>{
    let i=pool.keys.get(key);
    if(i===undefined){
      i=pool.cursor;pool.cursor=(i+1)%(cols*rows);
      if(pool.slots[i]!==undefined)pool.keys.delete(pool.slots[i]);
      pool.slots[i]=key;pool.keys.set(key,i);
      const px=i%cols*tw,py=Math.floor(i/cols)*th;
      pool.ctx.setTransform(1,0,0,1,px,py);pool.ctx.clearRect(0,0,tw,th);
      draw(pool.ctx);
    }
    // Don't blend an entire transparent tile to move a nine-pixel portal.
    const [l,u,w,h]=TILE_CLIP[key[0]];
    s.c.drawImage(pool.canvas,i%cols*tw+l,Math.floor(i/cols)*th+u,w,h,x-36+l,y-74+u,w,h);
  };
}
const DYES=['#975754','#5678a4','#735690','#358477','#9f6f38','#5f7963','#a35779','#5c7281'];
function guildSign(c,o){
  const x=o.x-4,y=o.y-o.wall+1,n=o.crest;
  rect(c,x-1,y-1,10,7,'#564838');rect(c,x,y,8,6,DYES[n%8]);
  // Three stitched bars encode eight distinct pennant faces.
  for(let j=0;j<3;j++)rect(c,x+1+j*2,y+1+((n>>(3+j))&1)*2,1,2,'#f7dd9c');
  rect(c,x+1,y+6,2,1,DYES[n%8]);rect(c,x+5,y+6,2,1,DYES[n%8]);
}
const materialCache=new WeakMap();
function materials(r,p){
  let cache=materialCache.get(r);if(!cache){cache=new WeakMap();materialCache.set(r,cache);}
  let m=cache.get(p);if(m)return m;
  const l=r.landscape,native=p.sea==='#2d7580',land=r.bio,wood=land===0&&native;
  m={ground:wood?l.turf:p.grass[land],low:wood?l.shadow:p.grassDark[land],
    rim:land===1?'#edf2e6':land===2?'#f0cf94':p.sand,leaf:wood?l.leaf:p.leaf,
    crown:wood?l.crown:p.crown,tip:wood?l.tip:p.tip,stone:native?l.rock:p.cliff,
    rockLight:native?l.stone:p.sand,timber:native?l.timber:p.cliff,
    path:land===0&&native&&l.tree==='fir'?'#abb1a0':p.path,
    pathRim:land===0&&native&&l.tree==='fir'?'#83948b':p.pathDark,
    pathSun:land===0&&native&&l.tree==='fir'?'#c9ccb3':p.pathLight};
  cache.set(p,m);return m;
}
function shoreline(c,r,p,cam){
  const m=materials(r,p);
  function plate(y,inset,col){const x=r.x+inset,w=r.w-2*inset,h=r.h-2*inset;const sy=r.y+y+inset;
    rect(c,x+10,sy,w-20,h,col);rect(c,x+5,sy+3,w-10,h-6,col);rect(c,x+2,sy+6,w-4,h-12,col);rect(c,x,sy+10,w,h-20,col);}
  plate(7,-3,p.shade);plate(5,-2,p.cliff);plate(2,-1,p.sand);plate(0,0,m.rim);plate(-1,3,m.ground);
  // Buttresses come in ledges, not a dotted border. Break both faces of the
  // stone and let the grass overhang the outer face in small shelves.
  const y=r.y+r.h,lo=r.x+9+Math.max(0,Math.floor((cam.x-r.x-36)/19))*19;
  for(let x=lo;x<Math.min(r.x+r.w-15,cam.x+cam.w+14);x+=19){
    const n=noise(x,r.id),w=6+n%8;
    rect(c,x,y-5,w,3,m.ground);rect(c,x+1,y-2,w-2,1,m.low);
    rect(c,x-2,y,w+2,2,p.sand);rect(c,x+2,y+3,w,2,m.stone);
    rect(c,x+6,y+4,2,3,p.shade);if(n%3===0)rect(c,x+7,y+6,5,1,p.cliff);
  }
}
function boulder(c,x,y,m,snow=false){
  rect(c,x-4,y-1,10,3,m.low);rect(c,x-3,y-5,7,6,m.stone);rect(c,x-5,y-3,11,3,m.stone);
  rect(c,x-2,y-6,5,2,snow?'#eef1e5':m.rockLight);rect(c,x-4,y-4,4,2,snow?'#ddebe7':m.rockLight);
  rect(c,x+2,y-2,3,2,m.low);
}
function drift(c,x,y,n,m,snow){
  const h=snow?'#edf0e4':m.rim;
  // A dry ripple and a snow cornice use two broken contours, not speckle.
  rect(c,x-8,y+1,6,1,m.low);rect(c,x-2,y,6,1,m.low);rect(c,x+4,y-1,4,1,m.low);
  rect(c,x-3,y-1,7,1,h);if(n%3===0)rect(c,x+4,y-2,5,1,h);
}
function bed(c,r,a,p,x,y,t){
  const m=materials(r,p),bio=r.bio;
  // One rooted group per large cell, with an uneven footprint. Shelves,
  // ribbons and cobbles read as connected materials from walking height.
  const n=noise(x>>4,y>>4,a.seed),v=noise(x>>5,y>>5,a.seed^72);
  x+=2+(n&7);y+=3+(n>>>4&7);
  if(bio===2||bio===1){if(n%3===0)drift(c,x,y,n,m,bio===1);
    else if(n%13===0)boulder(c,x,y,m,bio===1);return;}
  if(bio===3||bio===5){if(v%4===0){
    rect(c,x-6,y,8,1,m.low);rect(c,x+2,y-2,1,3,m.low);rect(c,x-2,y-3,6,1,m.rockLight);
    if(n%2===0)rect(c,x-4,y+2,5,1,m.rockLight);}return;}
  if(bio===6||bio===4){if(v%6===0){
    rect(c,x-7,y,14,3,m.low);rect(c,x-4,y-1,10,4,p.sea);rect(c,x-5+Math.floor(t*2+n)%4,y+1,5,1,p.wave);
    if(n%3===0){rect(c,x+2,y-1,4,2,m.leaf);rect(c,x+2,y-2,2,1,m.tip);}return;}}
  if(v%4!==0&&n%4!==0)return;
  const k=Math.floor((Math.sin(t*1.8+n%11)+1)*.6);
  for(let i=0;i<3;i++){const dx=i*3-4,dy=i===1?-2:0;
    rect(c,x+dx,y+dy,2,1,m.low);rect(c,x+dx+k,y+dy-2,1,2,m.low);}
  if(v%7===0){rect(c,x-3,y-3,2,1,m.tip);rect(c,x+1,y-5,2,2,n%2?'#f4d68b':'#dd9b81');}
}
// Dense, non-walkable wilderness extends past the last district. Its
// features live on world coordinates (not the viewport), so they stay put
// while the camera moves. Work is bounded by the visible area, not repo size.
function hinterland(c,a,p,cam,t){
  const x0=cam.x-28,y0=cam.y-26,x1=cam.x+cam.w+28,y1=cam.y+cam.h+26;
  const home=a.start?.r||a.regions[0],m=home?materials(home,p):{leaf:p.leaf,crown:p.crown,tip:p.tip};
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
    if(home?.landscape.tree==='fir'?n%5!==0:home?.landscape.tree==='fruit'?n%5===0:n&1){ // pine: three staggered tiers
      for(let v=0;v<3;v++){const half=3+v*2+(sz>>2),top=y-19+v*5;
        rect(c,x-half+2,top+1,half*2-3,3,m.leaf);rect(c,x-half,top+3,half*2,3,m.leaf);
        rect(c,x-half+2,top+1,half,2,m.crown);rect(c,x+1,top+4,half-1,2,p.ink);}
      rect(c,x-2,y-20,4,2,m.crown);
    }else{ // broadleaf: a bright crown with two separated leaf clusters
      rect(c,x-sz+2,y-17,sz*2-3,11,m.leaf);rect(c,x-sz,y-14,sz*2,6,m.leaf);
      rect(c,x-sz+4,y-19,sz+2,8,m.crown);rect(c,x-sz+2,y-16,sz,4,m.crown);
      rect(c,x+2,y-13+dx,sz-4,3,p.shade);rect(c,x-sz+5,y-19,4,1,m.tip);
    }
  }
}
function garden(c,o,r,m,p){
  // Thin beds nest against the back wall. The access road sets their axis;
  // no collision objects, random trees in a road, or imaginary import paths.
  const sign=o.s%2?1:-1,x=o.x+sign*(o.half+4),y=o.y-o.wall+4,n=o.design;
  if(r.bio===2){drift(c,x,y-4,n,m,false);if(n%3===0)boulder(c,x+sign*2,y-3,m);return;}
  if(r.bio===1){boulder(c,x,y-3,m,true);drift(c,x+sign*3,y+1,n,m,true);return;}
  if(r.bio===4||r.bio===6){
    rect(c,x-8,y-1,17,3,m.low);rect(c,x-6,y-2,13,4,p.sea);rect(c,x-3,y-1,6,1,p.wave);
    for(let i=0;i<4;i++){const dx=sign*(i*2-5);rect(c,x+dx,y-7+i%2,1,7-i%2,m.leaf);rect(c,x+dx-1,y-10+i%2,2,4,m.timber);}return;
  }
  if(r.bio===3||r.bio===5){for(let i=0;i<3;i++)rect(c,x-6+i*4,y-2+i%2,3,2,m.rockLight);
    rect(c,x-5,y-5,12,2,m.timber);for(const d of [-5,4])rect(c,x+d,y-7,2,8,m.timber);return;}
  const fir=r.landscape.tree==='fir',wet=r.landscape.tree==='willow';
  if(fir){
    // A retaining wall of uneven schist, and young firs behind it.
    const width=14+n%8;rect(c,x-width/2,y-2,width,3,m.low);
    for(let i=0;i<3;i++){
      const dx=i*5-7,dy=i===1?-3:-1;
      rect(c,x+dx,y+dy-3,5+i%2,4,m.stone);rect(c,x+dx+1,y+dy-4,4,2,m.rockLight);}
    if(n%4!==0){const dx=sign*3,scale=n%3===0?1.1:.8;
      sprite(c,PINE,x+dx-7*scale,y-5-PINE.length*scale,scale,{i:p.shade,b:m.timber,h:m.rockLight,s:m.leaf,c:m.crown,t:m.tip});}
  }else if(r.landscape.tree==='fruit'){
    // An espalier in each orchard court: two posts, fruit on trained canes,
    // a warm earth patch and a clay pot, rather than free-floating flecks.
    rect(c,x-9,y-2,18,4,m.low);rect(c,x-8,y-2,16,2,'#bb965d');
    for(const d of [-7,6]){rect(c,x+d,y-10,2,11,m.timber);rect(c,x+d,y-10,2,1,m.rockLight);}
    rect(c,x-6,y-8,12,1,m.timber);rect(c,x-6,y-4,12,1,m.timber);
    for(let i=0;i<3;i++){const dx=i*4-5,dy=(n>>(i*2))%3;
      rect(c,x+dx,y-8+dy,5,3,m.leaf);rect(c,x+dx,y-9+dy,3,2,m.tip);rect(c,x+dx+2,y-7+dy,2,2,'#dd915f');}
    if(n%3===0){rect(c,x+8,y-4,4,4,'#b57451');rect(c,x+7,y-5,6,2,'#d4a366');}
  }else{boulder(c,x,y-1,m);if(wet){rect(c,x+3,y-10,2,9,m.leaf);rect(c,x+2,y-12,3,4,m.timber);}}
}
function terrain(c,a,r,p,cam,t){
  shoreline(c,r,p,cam);
  const gx=Math.max(r.x+8,cam.x-8),gy=Math.max(r.y+5,cam.y-8),ex=Math.min(r.x+r.w-8,cam.x+cam.w+10),ey=Math.min(r.y+r.h-7,cam.y+cam.h+10);
  for(let yy=Math.ceil(gy/16)*16;yy<ey-8;yy+=16)
    for(let xx=Math.ceil(gx/16)*16;xx<ex-8;xx+=16)bed(c,r,a,p,xx,yy,t);
  const m=materials(r,p);
  for(const o of r.homes){
    if(o.x<cam.x-40||o.x>cam.x+cam.w+40||o.y<cam.y-14||o.y>cam.y+cam.h+70)continue;
    garden(c,o,r,m,p);
  }
  // The landing and spine join footbridges; residential lanes turn with the plots.
  const spine=r.x+25;
  // Loads change at each gate and junction. Keep the lane's exposed earth
  // visible at quiet crossings and lay wider courses on the through route.
  const walk=(x,y,xx,yy,load)=>{
    if(xx<cam.x-8||x>cam.x+cam.w+8||yy<cam.y-8||y>cam.y+cam.h+8)return;
    const n=roadRadius(load);rect(c,x-n-1,y-n-1,xx-x+2*n+3,yy-y+2*n+3,m.pathRim);
    rect(c,x-n,y-n,xx-x+2*n+1,yy-y+2*n+1,load?m.path:m.low);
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
      const load=lane.loads[i-1],radius=roadRadius(load)+rim,color=rim?m.pathRim:load?m.path:m.low;
      const [x,y]=lane[i-1],[xx,yy]=lane[i];
      if(xx<cam.x-8||x>cam.x+cam.w+8)continue;
      rect(c,x-radius,Math.min(y,yy)-radius,xx-x+2*radius+1,Math.abs(yy-y)+2*radius+1,color);
    }
  }
  for(const lane of r.lanes){
    if(lane[0][1]<cam.y-38||lane[0][1]>cam.y+cam.h+32)continue;
    for(let j=1;j<lane.length;j++){
      const [l,y]=lane[j-1],[h,yy]=lane[j];if(y!==yy||h-l<7)continue;
      const rad=roadRadius(lane.loads[j-1]);
      for(let x=Math.ceil(Math.max(l+2,cam.x-6)/12)*12;x<Math.min(h-2,cam.x+cam.w+6);x+=12){
        const n=noise(x,y,a.seed);rect(c,x,y-rad-2,3+n%3,1,m.low);
        if(rad>1){rect(c,x-1,y-rad,4,1,m.pathSun);if(n%2===0)rect(c,x+2,y+rad-1,3,1,m.pathRim);}
      }
    }
  }
  for(const o of r.homes){if(o.x<cam.x-28||o.x>cam.x+cam.w+28||o.y<cam.y-28||o.y>cam.y+cam.h+4)continue;
    const ly=o.lane[o.join][1],rad=roadRadius(o.traffic);rect(c,o.x-rad,o.y,rad*2+1,ly-o.y,o.traffic?m.path:p.grassDark[r.bio]);
    const n=o.s;for(let i=0;i<4;i++)rect(c,o.x-9+i*6,ly-3+noise(i,n)%6,2+(n%2),1,m.pathRim);
  }
  for(const q of r.squares){if(q.x<cam.x-24||q.x>cam.x+cam.w+24||q.y<cam.y-32||q.y>cam.y+cam.h+30)continue;
    const {x,y,n}=q,wide=17+n%5;
    // Low clipped corners and broken courses of cobbles mark a little public square.
    rect(c,x-wide+4,y-17,wide*2-7,29,m.pathRim);rect(c,x-wide,y-13,wide*2+1,21,m.pathRim);
    rect(c,x-wide+5,y-16,wide*2-9,27,m.path);rect(c,x-wide+1,y-12,wide*2-1,19,m.path);
    for(let j=0;j<5;j++)for(let i=0;i<5;i++){const v=noise(i,j,n);if(v%3!==1)rect(c,x-14+i*6+j%2*2,y-11+j*4,3+v%3,1,v%2?m.pathRim:m.pathSun);}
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
  const m=materials(r,p),hab=r.landscape.tree;
  if(r.bio===2&&k!==1){
    if(n%4===0){boulder(c,x-3,y,m);boulder(c,x+4,y+1,m);return;}
    const size=n%2?1:1.5;rect(c,x-5,y,11,2,m.low);
    sprite(c,CACTUS,x-7*size,y-CACTUS.length*size,size,{i:'#526b59',c:'#81a07a',s:'#627f66',t:'#b0ba83'});
    if(n%3===0)rect(c,x,y-CACTUS.length*size,3,2,'#de9b88');return;
  }
  if((r.bio===3||r.bio===5)&&k===2){
    // Paired fence posts and lap joints frame a street lamp, facing the road.
    for(const off of [-8,0,8]){rect(c,x+off,y-7,3,8,m.timber);rect(c,x+off,y-8,2,2,m.rockLight);}
    rect(c,x-7,y-5,16,2,m.timber);rect(c,x-7,y-3,16,1,m.rockLight);lantern(c,x+8,y,t,true);return;
  }
  if(r.bio===6&&n%3===1){for(let i=0;i<6;i++){
    const k=i*3-8,dy=(i*7+n)%6;rect(c,x+k,y-12+dy,1,12-dy,m.leaf);rect(c,x+k-1,y-16+dy,3,5,'#8d7954');}
    return;}
  const fir=r.bio===1||r.bio===3||hab==='fir'&&n%4!==0||hab==='juniper'&&n%2===0;
  const rows=r.bio===6||hab==='willow'&&n%4!==0?WILLOW:fir?PINE:OAK;
  const sz=n%4===0?1:1.5,off=Math.round(Math.sin(t*1.6+n%13));
  rect(c,x-6*sz,y-1,13*sz,2*sz,m.low);
  const snow=r.bio===1;
  const colors={i:p.shade,b:m.timber,h:m.rockLight,s:m.leaf,c:snow?'#8daba1':m.crown,
    t:snow?'#e7eee4':m.tip,T:snow?'#f7f5e5':m.rockLight};
  // Sway just the crown, not the point at which the tree meets the ground.
  const top=rows.length-4,left=x-7*sz,root=y-rows.length*sz;
  sprite(c,rows.slice(0,top),left+off,root,sz,colors);sprite(c,rows.slice(top),left,root+top*sz,sz,colors);
  if(rows===OAK&&hab==='fruit'&&r.bio===0)for(const [dx,dy] of [[-3,4],[2,6],[-1,9],[4,3]]){
    rect(c,x+dx*sz+off,root+dy*sz,2,2,'#bb7051');rect(c,x+dx*sz+off,root+dy*sz,1,1,'#f2ae6d');}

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
  }else if(kind===6){ // A reed-thatched stilt shelter over the peat.
    rect(c,x-12,y-8,24,4,'#785f4e');for(const dx of [-10,-3,7])rect(c,x+dx,y-10,2,12,wood);
    rect(c,x-9,y-17,19,10,'#ad976c');rect(c,x-2,y-15,5,7,ink);
    roof(c,x,y-15,12,8,'hip',[ink,'#8c9471','#c3bb86']);
    rect(c,x-13,y+2,7,1,p.wave);rect(c,x+2,y+3,8,1,p.wave);
  }else{ // Raised signal watchtower with a view over both approaches.
    for(const dx of [-7,6])rect(c,x+dx,y-19,3,19,wood);
    for(let i=0;i<10;i++){rect(c,x-6+i,y-12+i,2,2,'#a1815e');rect(c,x+6-i,y-12+i,2,2,'#a1815e');}
    rect(c,x-10,y-25,21,9,ink);rect(c,x-8,y-23,17,5,gold);rect(c,x-1,y-24,2,8,wood);
    roof(c,x,y-25,10,8,'gable',[ink,tile,'#a8bed0']);pole(10,34,'#c48359');
  }
}
function vista(c,r,p,t){const x=r.x+110,y=r.y+29;rect(c,x-17,y-2,35,5,materials(r,p).low);civic(c,x,y,r.bio,p,t);
  // A direction board at the quay, never on a traversable lane.
  rect(c,r.x+33,r.gate-14,2,11,p.cliff);rect(c,r.x+29,r.gate-15,10,4,p.ink);
  rect(c,r.x+30,r.gate-14,8,2,p.sand);rect(c,r.x+38,r.gate-14,2,1,p.sand);
}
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
  const g=guardian(o),kind=g.name==='Cinderwing'?0:g.name==='Prism moth'?1:g.name==='Tide basilisk'?2:3,phase=t*2.5+(o.s%53)/9,bob=Math.round(Math.sin(phase)*1.3),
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
  }else if(kind===2){
    const sway=Math.round(Math.sin(phase)*2);
    block(3,-4,7,4,g.shadow);block(8,-6,6,5,g.body);block(12,-8+sway,4,6,g.shadow);
    block(14,-10+sway,3,5,g.body);block(15,-12+sway,2,3,g.light);
    for(let i=0;i<3;i++)block(5+i,-9+i*2,3,2,g.light);
  }
  if(g.name==='Kiln tortoise'&&!cleared){const w=Math.floor((t*2)%3);
    block(0,-15-w,2,2,g.light);block(1,-18-w,1,1,g.spark);}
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
  if(b.phase==='victory'){
    // The four-piece compass stamp snaps shut around the opened seal.
    // Reduced motion goes straight to the same steady final emblem.
    const v=still?1:Math.min(1,age/.52),sx=346,sy=142,pad=Math.round((1-v)*7);
    for(const [dx,dy] of [[-1,0],[0,-1],[1,0],[0,1]]){
      const px=sx+dx*(7+pad),py=sy+dy*(5+pad);
      rect(c,px-1,py-1,3,3,g.light);rect(c,px,py-1,1,1,g.spark);}
    rect(c,sx-3,sy-1,7,3,g.light);rect(c,sx-1,sy-3,3,7,g.light);rect(c,sx,sy,1,1,g.sky);
  }
  if(!still&&b.attempts&&age<(b.phase==='victory'?.55:.65)){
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
  const visibleAt=v=>a.regions.filter(r=>r.x<=v.x+v.w+24&&r.x+r.w>=v.x-24&&r.y<=v.y+v.h+32&&r.y+r.h>=v.y-24);
  const visible=visibleAt(cam);
  function ground(g,v,regions){
    hinterland(g,a,p,v,0);
    for(const b of a.bridges)ferryWater(g,b,p,v,0);
    for(const r of regions)terrain(g,a,r,p,v,0);
    for(const b of a.bridges)if(b.x<v.x+v.w&&b.x+b.w>v.x&&b.y<v.y+v.h&&b.y+b.h>v.y)bridge(g,b,p,v);
  }
  // A small world-aligned overscan lets the camera move pixel by pixel
  // without repainting every lawn. Live bridge glints never invalidate it.
  const rim=32;
  if(c.canvas&&typeof OffscreenCanvas!=='undefined'){
    let bg=s.ground;
    if(!bg||bg.canvas.width!==w+rim*2||bg.canvas.height!==h+rim*2){
      const buffer=new OffscreenCanvas(w+rim*2,h+rim*2);bg=s.ground={canvas:buffer,ctx:buffer.getContext('2d')};
    }
    if(bg.theme!==s.theme||cam.x<bg.x||cam.y<bg.y||cam.x+w>bg.x+bg.canvas.width||cam.y+h>bg.y+bg.canvas.height){
      const v={x:cam.x-rim,y:cam.y-rim,w:bg.canvas.width,h:bg.canvas.height};
      Object.assign(bg,{x:v.x,y:v.y,theme:s.theme});bg.ctx.setTransform(1,0,0,1,-v.x,-v.y);ground(bg.ctx,v,visibleAt(v));
    }
    c.drawImage(bg.canvas,bg.x,bg.y);
  }else ground(c,cam,visible);
  for(const b of a.bridges)if(near(b.x+b.w/2,b.y+b.h/2,76)){
    // Reflection pairs deliberately avoid the bridge deck in either direction.
    for(const side of [-1,1]){const d=12+(Math.floor(t*2)+b.row)%5;
      const xx=b.x+b.w/2+(b.horiz?-2:side*d),yy=b.y+b.h/2+(b.horiz?side*d:-2);
      rect(c,xx,yy,3,1,p.wave);rect(c,xx+4,yy-1,2,1,p.foam);}
  }
  const actors=[],tile=tileSheet(s);
  for(const r of visible){
    if(near(r.x+110,r.y+29))actors.push({y:r.y+29,draw:()=>vista(c,r,p,t)});
    for(const q of r.squares)if(near(q.x,q.y))actors.push({y:q.y-7,draw:()=>q.n%3!==2?civic(c,q.x,q.y-10,r.bio,p,t):squareFurnishing(c,q,p,t,s.theme==='night')});
    ambient(c,a,r,t,near,actors,s.theme==='night',p);
    for(const d of r.deco)if(near(d.x,d.y))actors.push({y:d.y,draw:()=>{
      if(!tile){tree(c,d,r,p,t);return;}
      const sway=Math.round(Math.sin(t*1.6+d.n%13)),flicker=r.bio===5?Math.floor(t*3+d.n)%2:0;
      const flame=r.bio===3||r.bio===5?Number(Math.floor(t*5)%4===0):0;
      tile('t'+[r.id,d.x,d.y,sway,flicker,flame].join(':'),d.x,d.y,g=>tree(g,{...d,x:36,y:74},r,p,t));
    }});
    for(const o of r.homes){if(!near(o.x,o.y,74))continue;
      actors.push({y:o.y,draw:()=>{if(!tile){building(c,o,t,p,s.theme==='night');return;}
        tile('b:'+o.f.path,o.x,o.y,g=>building(g,{...o,x:36,y:74},0,p,s.theme==='night',true));lodgeLife(c,o,t);}});
      const path=o.f.path, n=npcPos(o);
      actors.push({y:n.y,draw:()=>{
        const k=o.keeper,phase=(t/(2.2+k.idle*.54)+k.phase)%1,active=phase>.52&&phase<.76;
        if(!tile){person(c,n.x,n.y,'down',0,k,t);return;}
        const cel=(active?2:0)+(k.prop===2&&Math.floor(t*5)%4===0?1:0);
        tile('k'+cel+':'+path,n.x,n.y,g=>person(g,36,74,'down',0,k,t));}});
      if(a.guardians.has(o))actors.push({y:o.y+4,draw:()=>{
        const cleared=s.beaten.has(path);
        if(!tile){boss(c,o,t,cleared);return;}
        // Eight hand-stepped poses per gait; the player and camera remain independent.
        const cel=Math.floor(t*2.5*8/(2*Math.PI))%8,pose=cel*(2*Math.PI)/(2.5*8);
        tile('g'+cel+Number(cleared)+':'+path,o.x-o.half-9,o.y+4,g=>creature(g,o,36,74,1.35,pose,cleared));
      }});
      if(o.f.todos)actors.push({y:o.y+6,draw:()=>chest(c,o.x+o.half-2,o.y+6,s.chests.has(path))});
      if(a.cycles.has(path))actors.push({y:o.y+9,draw:()=>{
        const x=o.x-o.half+1,y=o.y+9;
        if(!tile){portal(c,x,y,t);return;}
        const cel=Math.floor(t*3*6/(2*Math.PI))%6;
        tile('v'+cel,x,y,g=>portal(g,36,74,cel*(2*Math.PI)/18));
      }});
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
  actors.push({y:player.y+.1,draw:()=>person(c,player.x,player.y,player.dir,player.walk&&Math.floor(t*7)%2,null,t)});
  actors.sort((x,y)=>x.y-y.y);for(const item of actors)item.draw();
  if(s.guideBattle&&s.encounter?.phase==='victory'){
    const b=s.encounter,o=b.o,age=Math.max(0,t-b.effectAt);
    if(s.still||age<.55){const radius=s.still?5:3+age*16,g=guardian(o);
      for(let i=0;i<6;i++){const angle=i*Math.PI/3;
        rect(c,o.x-o.half-9+Math.cos(angle)*radius,o.y-14+Math.sin(angle)*radius,2,2,g.spark);}}
  }
  mapCaption(c,s,cam);
  c.restore();
  if(s.encounter&&!s.tourMessage&&!s.guideBattle){c.save();c.translate(Math.floor((w-W)/2),Math.floor((h-H)/2));battle(c,s.encounter,t,s.still);c.restore();}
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
  for(const r of a.regions){rect(c,ox+r.x*scale,oy+r.y*scale,Math.max(1,r.w*scale),Math.max(1,r.h*scale),materials(r,p).ground);
    if(w>200){const spacing=Math.max(1,Math.ceil(r.homes.length/100));for(let i=0;i<r.homes.length;i+=spacing){const o=r.homes[i];rect(c,ox+o.x*scale,oy+o.y*scale,Math.max(1,12*scale),Math.max(1,7*scale),p.shade);}}}
  if(player){const px=ox+player.x*scale,py=oy+player.y*scale;rect(c,px-2,py-2,5,5,'#263c3c');rect(c,px-1,py-1,3,3,'#ffe39b');}
}

export { building, civic, creature, mapPaint, person, render, tourCaption };

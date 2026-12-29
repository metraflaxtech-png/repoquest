/* RepoQuest | an atlas you can walk. All scenery is drawn on a pixel grid. */
(function () {
  'use strict';
  const THEMES = {
    overworld: {sea:'#2d7580', wave:'#539b9a', foam:'#b6d7aa', sand:'#d6b07b', cliff:'#8d7452', path:'#d7bd82', pathLight:'#edcf8d', pathDark:'#ab9365', ink:'#263d39', leaf:'#42815b', crown:'#71a760', tip:'#a7bd6b', shade:'#345f51', grass:['#94b570','#83a56f','#bbbe94','#a3bdad','#aba58c','#a3b76c'], grassDark:['#7b9f64','#6e9566','#a9ae88','#89a99d','#97957d','#8ca25e']},
    night: {sea:'#213958', wave:'#375575', foam:'#82a39f', sand:'#837d83', cliff:'#4d536a', path:'#93908c', pathLight:'#b3a796', pathDark:'#727582', ink:'#252c46',leaf:'#3d5b68',crown:'#517774',tip:'#7ca18a',shade:'#354556',grass:['#586e75','#506a6a','#747d82','#7c889a','#68677b','#5d7474'],grassDark:['#4d616d','#486063','#636d77','#6b798e','#5c5d70','#50686a']},
    autumn: {sea:'#487b81',wave:'#70a1a1',foam:'#d3d4ae',sand:'#e2ae70',cliff:'#9e7656',path:'#e1be80',pathLight:'#f3d08d',pathDark:'#bb956b',ink:'#493c3f',leaf:'#a95840',crown:'#d87e46',tip:'#f1ac57',shade:'#825642',grass:['#baa35f','#b39663','#c4aa84','#b2b6a3','#b29e83','#c4a85e'],grassDark:['#a68f53','#a38658','#ad9879','#9ca48e','#a08b74','#af9656']}
  };
  const BIOMES = ['Meadow','Pinewood','Harbour','Snowfield','Old ruins','Amber grotto'];
  const W = 384, H = 216;
  const clamp = (n,a,b) => Math.max(a,Math.min(n,b));
  const list = x => Array.isArray(x) ? x : [];
  const title = s => s === '.' ? 'The Commons' : s;
  const leaf = s => String(s).split('/').pop();
  const cut = (s,n) => String(s).length>n ? String(s).slice(0,n-1)+'…' : String(s);
  const hash = s => { let n=2166136261; for(const c of String(s)){n=Math.imul(n^c.codePointAt(0),16777619);} return n>>>0; };
  const noise = (x,y,z=0) => { let a=Math.imul(x+193,374761393)^Math.imul(y-409,668265263)^z; a=Math.imul(a^(a>>>13),1274126177);return (a^(a>>>16))>>>0; };
  const owns = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
  function replace(el,...nodes){while(el.firstChild)el.removeChild(el.firstChild);el.append(...nodes);}
  function pal(name){return owns(THEMES,name)?THEMES[name]:THEMES.overworld;}
  function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;}
  function btn(label,fn,cls){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;}
  function rect(c,x,y,w,h,color){if(w<=0||h<=0)return;c.fillStyle=color;c.fillRect(Math.floor(x),Math.floor(y),Math.floor(w),Math.floor(h));}
  function sprite(c,s,x,y,k,colors,flip=false){const width=s[0].length;
    for(let j=0;j<s.length;j++){const row=s[j];for(let i=0;i<row.length;){const ch=row[i];let end=i+1;while(end<row.length&&row[end]===ch)end++;if(colors[ch]){const px=Math.floor(x+(flip?width-end:i)*k),py=Math.floor(y+j*k);rect(c,px,py,Math.floor(x+(flip?width-i:end)*k)-px,Math.floor(y+(j+1)*k)-py,colors[ch]);}i=end;}}}
  const PINE=[
    '......i......','.....iti.....','....ittci....','...ittccci...','....tccsci...','..ittccssci..','.itccccsssci.','...cccsssci..',
    '.itcccccssci.','itccccssssssi','...ccsssssi..','..itcccssssi.','itccccssssssi','..sssssssssi.','.....bbi.....','.....bbi.....'];
  const OAK=['....iiiii.....','..iittcccii...','.ittttcccsti..','ittttccctcccii','itcccttccccsci','icctccccccsssi','iccccccssscssi',
    '.iscsscccsssi.','..isssssissi..','....ibbbii....','.....ibbi.....','.....ibbi.....'];
  const GOLEM=['...bb.....bb...','..bhhb...bhhb..','...bccbbbcbb...','..bcccchcccbb..','.bchhccccchccb.','.bcbbcccccbbcb.',
    '.bcgybccbygbcb.','..bccbcccbccb..','..bbcccwcccbb..','.bccbbwwwbbccb.','bccchbbbbbchccb','bchccbcwcbcccbb','bbcccbwwwbccbbb','..bbbbbcbbbbb..','..bchbb.bbcbb..','.bcccbb.bbcccb.','bbbbbb...bbbbbb'];
  const HERO=['....iiii....','...irrrri...','..irrrarrri.','.irrrraarri.','....iffti...','...iffftti..','...iiifiii..','..irrrraai..','..irrrrccsi.',
    '..iskkccssi.','...ikgggki..','...ibiiibi..','...ib..ibi..','..ibb..ibbi.'];
  function person(c,x,y,dir,step,npc=false){let s=HERO.slice();
    if(dir==='up'){s[4]='....iuuui...';s[5]='...iuuuuui..';s[6]='...iuuuuui..';s[8]='..icccrrrci.';}
    if(dir==='left'||dir==='right'){s[4]='....iiffti..';s[5]='....iffffi..';s[8]='...irrrccsi.';}
    if(step){s[12]='..ibi...bi..';s[13]='..ib....ib..';}
    const col={i:'#2f3440',r:npc?'#73819e':'#c75b42',a:npc?'#aac5c3':'#f9b66d',f:'#e1a773',t:'#ffd19a',c:npc?'#738fa2':'#59858b',s:'#385c6a',k:'#67554e',g:'#e2bd68',b:'#59473e',u:'#805738'};
    rect(c,x-6,y-1,13,3,'#535c4d');sprite(c,s,x-7,y-20-(step?1:0),1.5,col,dir==='left');
  }
  function chooseRoof(f){const lang=String(f.language||'').toLowerCase();
    if(/python|ruby|rust/.test(lang))return ['#8b4948','#bd6753','#e79a67'];
    if(/javascript|typescript|css|html/.test(lang))return ['#376272','#54818a','#85aaa4'];
    if(/go|java|c\+\+|c#|^c$|php/.test(lang))return ['#616484','#807d99','#a2a1b2'];
    return ['#766547','#ac8e56','#d2b570'];
  }
  function roofKind(f){const l=(f.language||'').toLowerCase();
    if(/markdown|text|toml|json|ya?ml|ini/.test(l))return 'archive';
    if(/rust|go|c\+\+|^c$/.test(l))return 'tower';
    if(/javascript|typescript|css|html/.test(l))return 'shrine';return 'lodge';}
  function building(c,o,t,p,night){
    const x=o.x,y=o.y,seed=o.s, f=o.f, half=o.half, height=o.wall;
    let [dark,mid,light]=chooseRoof(f); if(night){dark='#3d485b';mid='#65637c';light='#8c8093';}
    const top=y-height, roof=10+Math.floor(half/3);
    rect(c,x-half-2,y+1,half*2+8,3,p.grassDark[o.r.bio]);rect(c,x-half,y-height,half*2,height,p.ink);
    rect(c,x-half+2,top+1,half*2-4,height-2,night?'#aaa594':'#eacb91');rect(c,x+half-6,top,5,height-1,night?'#8e887f':'#c1a171');
    for(let i=-half+3;i<half-1;i+=8){rect(c,x+i,top+2,2,height-3,'#846f55');}
    rect(c,x-half+1,y-3,2*half-2,3,'#8c8269');rect(c,x-half+1,top+height/2,2*half-2,1,'#ac8e6c');
    const chimney=x+half-8;rect(c,chimney,top-roof+1,5,8,p.ink);rect(c,chimney,top-roof+1,4,8,'#957669');rect(c,chimney-1,top-roof,7,2,'#6d5a55');
    if(seed%4!==1){for(let i=0;i<3;i++){const u=(t*.48+i/3+seed%13/13)%1; c.globalAlpha=(1-u)*.57;rect(c,chimney+1+Math.sin(6*u)*3,top-roof-2-u*15,2+u*4,2+u*3,'#f6eaca');}c.globalAlpha=1;}
    for(let j=0;j<roof;j++){const span=half+3-Math.floor((roof-1-j)*.55);rect(c,x-span,top-roof+j,2*span,1,j===0?p.ink:j<3?light:(j%4===0?dark:mid));
      if(j%4===2)for(let k=-span+2+(j%8?1:4);k<span-1;k+=7)rect(c,x+k,top-roof+j,2,1,light);}
    rect(c,x-half-3,top-1,2*half+6,3,dark);rect(c,x-half-3,top-1,2*half+6,1,p.ink);
    const form=roofKind(f);
    if(form==='tower'){const tx=x-half-1,ty=top-roof-6;
      rect(c,tx,ty+5,10,roof+height+1,dark);rect(c,tx+1,ty+4,6,roof+height,night?'#8a9190':'#c9c1a0');
      for(let k=0;k<3;k++)rect(c,tx+k*4,ty+1,3,5,dark);
      rect(c,tx+3,ty+8,3,5,p.ink);rect(c,tx+4,ty+8,1,4,'#f2c883');
      rect(c,x+1,top-roof-11,1,10,p.ink);rect(c,x+2,top-roof-10,7,4,'#bb685c');rect(c,x+2,top-roof-6,4,2,'#df8562');
    } else if(form==='shrine'){const mx=x+2,my=top-roof-2;
      for(let i=0;i<7;i++){const h=i<4?i+1:7-i;rect(c,mx-h,my-9+i,h*2+1,1,i<3?'#b4ddd0':'#71a5a5');}
      rect(c,mx-3,my-2,7,3,dark);rect(c,x-half-5,top-4,5,2,light);rect(c,x+half,top-4,5,2,light);
    }else if(form==='archive'){const dx=x+half-4,my=y-8;
      rect(c,dx-3,my,7,8,dark);rect(c,dx-4,my-2,9,2,light);rect(c,dx-2,my+1,5,4,'#e8cc91');rect(c,dx-1,my+2,3,1,'#836a50');}
    if(o.wall>17){rect(c,x-5,top-8,10,8,dark);for(let i=0;i<5;i++)rect(c,x-i,top-12+i,2*i+1,1,light);rect(c,x-2,top-6,4,4,night?'#ffd782':'#8fabb0');}
    rect(c,x-3,y-9,7,9,p.ink);rect(c,x-2,y-8,5,8,'#855d48');rect(c,x+1,y-5,1,1,'#f6c575');rect(c,x-5,y,11,2,'#c7b795');
    for(const dx of [-half+3,half-8]){rect(c,x+dx,y-11,5,5,p.ink);rect(c,x+dx+1,y-10,3,3,night?'#ffe29b':'#a7c6bf');rect(c,x+dx+2,y-10,1,3,'#9d825f');}
  }
  function makeAtlas(w){
    const seed=hash((w.repo.name||'')+'@'+(w.repo.commit||'')), files=list(w.files).filter(f=>f&&typeof f.path==='string'), grouped=new Map();
    for(const f of files){const i=f.path.indexOf('/'), key=i<0?'.':f.path.slice(0,i);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(f);}
    const regions=[],lookup=new Map(),objects=[];
    const keys=[...grouped.keys()].sort();const across=Math.max(1,Math.ceil(Math.sqrt(keys.length)));
    const widths=[],heights=[];
    for(const [i,k] of keys.entries()){
      const g=grouped.get(k),cols=clamp(Math.ceil(Math.sqrt(g.length*1.4)),3,24),rows=Math.ceil(g.length/cols);
      const r={id:i,key:k,files:g,cols,rows,c:i%across,d:Math.floor(i/across),w:cols*62+66,h:Math.max(152,rows*56+94),bio:(i+seed%6)%6,homes:[],deco:[]};
      widths[r.c]=Math.max(widths[r.c]||0,r.w);heights[r.d]=Math.max(heights[r.d]||0,r.h);regions.push(r);}
    const offsets=a=>a.map((_,i)=>32+a.slice(0,i).reduce((sum,n)=>sum+n+48,0));
    const xs=offsets(widths),ys=offsets(heights), bridges=[];
    for(const r of regions){r.x=xs[r.c];r.y=ys[r.d];r.gate=r.y+87;
      for(const [i,f] of r.files.entries()){const s=hash(f.path), x=r.x+49+i%r.cols*62,y=r.y+Math.floor(i/r.cols)*56+70;
        const o={x,y,r,f,s,half:clamp(12+Math.floor(Math.log2(1+(+f.lines||0))/2),12,20),wall:clamp(12+Math.floor(Math.log2(1+(+f.lines||0))),12,25)};if(lookup.has(f.path))continue;
        lookup.set(f.path,o);r.homes.push(o);objects.push(o);}
      if(r.c){const left=regions[r.id-1];bridges.push({x:left.x+left.w-8,y:r.gate-4,w:r.x-left.x-left.w+16,h:11,horiz:true});}
      if(r.d){const up=regions[r.id-across];bridges.push({x:r.x+19,y:up.y+up.h-8,w:12,h:r.y-up.y-up.h+16,horiz:false});}
      for(let i=0;i<r.w*r.h/780;i++){let v=noise(i,r.id,seed),x=r.x+12+v%(r.w-24),y=r.y+14+noise(v,i)%(r.h-28);
        if((Math.abs(x-r.x-110)<18&&Math.abs(y-r.y-29)<18)||x<r.x+32||Math.abs((y-r.y+56-31)%56)<10||y>r.y+48&&y<r.y+56*r.rows+36)continue;
        r.deco.push({x,y,k:v%7,n:v});}
    }
    const ranked=(fn)=>objects.reduce((best,o)=>!best||fn(o)>fn(best)?o:best,null);
    const giant=ranked(o=>o.f.lines||0), hub=ranked(o=>list(o.f.imported_by).length);
    const cycles=new Map();for(const grp of list(w.cycles)){const g=list(grp).filter(p=>lookup.has(p));for(let i=0;i<g.length;i++)cycles.set(g[i],g[(i+1)%g.length]);}
    const start=objects.find(o=>/(?:^|\/)(?:main|index|app|cli|__main__)\.[^/]+$/.test(o.f.path))||objects[0];
    const home=start?start.r:regions[0],history=w.history||{}, relics=[];
    const people=list(history.contributors).slice(0,5), dead=list(history.deleted).slice(0,5);
    if(home){[...people.map(a=>({kind:'statue',a})),...dead.map(a=>({kind:'grave',a}))].forEach((v,i)=>{const x=home.x+42+(i%10)*18, y=home.y+home.h-16;
      if(x<home.x+home.w-12)relics.push({...v,x,y,r:home});});}
    return {seed,regions,objects,lookup,bridges,cycles,giant,hub,start,relics,
      width:widths.reduce((a,b)=>a+b+48,48),height:heights.reduce((a,b)=>a+b+48,48)};
  }
  function shoreline(c,r,p){
    function plate(y,inset,col){const x=r.x+inset,w=r.w-2*inset,h=r.h-2*inset;const sy=r.y+y+inset;
      rect(c,x+10,sy,w-20,h,col);rect(c,x+5,sy+3,w-10,h-6,col);rect(c,x+2,sy+6,w-4,h-12,col);rect(c,x,sy+10,w,h-20,col);}
    plate(3,-3,p.foam);plate(2,-1,p.cliff);plate(0,0,p.sand);plate(-1,3,p.grass[r.bio]);
  }
  function landAt(a,x,y){return a.regions.find(r=>x>=r.x+4&&x<r.x+r.w-4&&y>=r.y+5&&y<r.y+r.h-5);}
  const inBox=(b,x,y)=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h;
  function path(c,x,y,w,h,p){rect(c,x,y,w,h,p.pathDark);rect(c,x+1,y,w-2,h-1,p.path);rect(c,x+2,y+1,w-4,1,p.pathLight);}
  function terrain(c,a,r,p,cam,t){
    shoreline(c,r,p);
    const gx=Math.max(r.x+8,cam.x-8),gy=Math.max(r.y+5,cam.y-8),ex=Math.min(r.x+r.w-8,cam.x+W+10),ey=Math.min(r.y+r.h-7,cam.y+H+10);
    for(let yy=Math.floor(gy/8)*8;yy<ey;yy+=8)for(let xx=Math.floor(gx/8)*8;xx<ex;xx+=8){
      const n=noise(xx>>3,yy>>3,a.seed);
      const x=xx+(n&3),y=yy+(n>>>3&3);if(x<r.x+8||y<r.y+5)continue;
      const g=p.grassDark[r.bio];if(n%5===0){rect(c,x,y,2,1,g);rect(c,x+1,y-2,1,3,g);rect(c,x+3,y-1,1,2,g);}
      else if(n%7===2){rect(c,x,y,2,1,g);rect(c,x+2,y+1,2,1,g);}
      else if(n%13===0){rect(c,x,y+1,1,3,g);rect(c,x-1,y,3,1,r.bio===3?'#edf0dc':(n%2?'#eed8a1':'#dba383'));}
    }
    // The main street and perpendicular footpaths remain passable at every door.
    const vx=r.x+19;path(c,vx,r.y+10,12,r.h-19,p);
    for(let j=0;j<r.rows;j++){const y=r.gate+j*56-4;if(y>cam.y+H||y+11<cam.y)continue;
      path(c,r.x+6,y,r.w-12,11,p);
      for(let x=Math.max(r.x+10,Math.floor(cam.x/11)*11);x<Math.min(r.x+r.w-12,cam.x+W);x+=11){const n=noise(x,y);rect(c,x,y+3+n%5,2,1,p.pathDark);}}
    for(const o of r.homes){if(o.x<cam.x-30||o.x>cam.x+W+30||o.y<cam.y-25||o.y>cam.y+H+40)continue;path(c,o.x-4,o.y+1,8,14,p);}
  }
  function tree(c,d,r,p,t){
    const {x,y,n}=d,k=n%3;
    if((r.bio===4&&k!==0)||(r.bio===5&&k===1)){// broken masonry or a copper outcrop
      rect(c,x-6,y-1,14,3,p.grassDark[r.bio]);const stone=r.bio===4?'#758b83':'#ac7159',light=r.bio===4?'#a7ada0':'#d0a17b';
      rect(c,x-4,y-12,9,12,stone);rect(c,x-5,y-13,7,3,light);rect(c,x-3,y-11,2,10,light);rect(c,x+1,y-8,3,1,p.ink);rect(c,x-6,y-1,13,2,light);return;}
    if(r.bio===2&&k===1){rect(c,x-5,y,12,2,p.shade);for(let i=0;i<3;i++){rect(c,x+i*3-3,y-5-i%2*3,1,7+i%2*3,p.leaf);rect(c,x+i*3-4,y-9-i%2*3,3,5,'#967352');}return;}
    const spruce=r.bio===1||r.bio===3||n%3===0,rows=spruce?PINE:OAK,sz=n%4===0?1:2, off=Math.floor((Math.sin(t*2+n%13)+1)*.55);
    rect(c,x-6*sz,y-1,13*sz,2*sz,p.grassDark[r.bio]);
    const colors={i:p.shade,b:'#835f43',s:p.leaf,c:p.crown,t:r.bio===3?'#d4e1cf':p.tip};
    sprite(c,rows,x-7*sz+off,y-rows.length*sz,sz,colors);
  }
  function vista(c,r,p,t){
    const x=r.x+110, y=r.y+29, dark=p.ink, stone='#798a83', pale='#b4b7a0', cream='#e8d2a5';
    rect(c,x-18,y-2,37,5,p.grassDark[r.bio]);
    if(r.bio===2){ // harbour light, timber jetty and a striped tower
      rect(c,x-8,y-4,16,5,'#9c795b');for(let i=0;i<4;i++)rect(c,x-8+4*i,y-4,1,5,'#745d4e');
      rect(c,x-6,y-25,12,23,dark);rect(c,x-4,y-24,8,22,cream);rect(c,x-4,y-15,8,4,'#bd6754');
      rect(c,x-7,y-25,14,2,stone);rect(c,x-5,y-31,10,6,dark);rect(c,x-3,y-30,6,4,'#ffe1a0');
      for(let i=0;i<6;i++)rect(c,x-i,y-37+i,1+2*i,1,i<2?'#c37f60':'#965755');
      rect(c,x-2,y-7,4,5,'#695748');
    }else if(r.bio===4){ // ruined ceremonial arch with climbing leaves
      for(const dx of [-12,5]){rect(c,x+dx,y-20,7,20,stone);rect(c,x+dx,y-20,2,20,pale);
        for(let j=5;j<20;j+=5)rect(c,x+dx,y-j,6,1,'#68786e');rect(c,x+dx-2,y-2,11,3,pale);}
      rect(c,x-13,y-24,25,5,stone);rect(c,x-11,y-25,16,2,pale);rect(c,x-6,y-20,13,3,stone);
      for(let i=0;i<11;i++)rect(c,x+5+i%4,y-23+i,3,2,i%2?p.leaf:p.tip);
    }else if(r.bio===3||r.bio===5){ // stepped peaks with snow or translucent amber crystals
      for(const [off,h] of [[-13,17],[8,19],[-2,27]])for(let i=0;i<h;i++){
        const span=Math.floor(i*.63);rect(c,x+off-span,y-h+i,span+1,1,r.bio===3?(i<9?'#f0eed9':'#929e99'):(i<8?'#b2a78b':'#8f8c7d'));
        rect(c,x+off+1,y-h+i,span,1,r.bio===3?(i<7?'#d3dfcf':'#738a87'):'#6f7972');}
      if(r.bio===5){for(let i=0;i<7;i++)rect(c,x-6+Math.max(0,3-i),y-7+i,6-Math.max(0,3-i)*2,1,i<4?'#daa263':'#a97854');
        rect(c,x+2,y-5,5,6,dark);rect(c,x+3,y-7,3,3,dark);}
    }else if(r.bio===0){ // grain mill and four animated timber sails
      rect(c,x-7,y-21,15,22,dark);rect(c,x-5,y-20,11,19,cream);rect(c,x-2,y-6,4,6,'#795f4d');
      for(let k=0;k<9;k++)rect(c,x-k,y-30+k,k*2+1,1,k<2?'#b9805c':'#97634e');
      const arm=t*.38+.25;for(let k=0;k<4;k++){const angle=arm+k*Math.PI/2;for(let j=2;j<17;j++){let ax=x+Math.cos(angle)*j,ay=y-20+Math.sin(angle)*j;rect(c,ax,ay,2,2,'#796954');if(j>8)rect(c,ax-Math.sin(angle)*2,ay+Math.cos(angle)*2,3,3,'#e9d6af');}}
      rect(c,x-1,y-21,4,3,dark);
    }else{for(const d of [{x:x-10,y,n:8},{x:x+8,y:y-6,n:16},{x:x+3,y:y+3,n:20}])tree(c,d,r,p,t);}
  }
  function bridge(c,b,p,cam){
    if(b.horiz){rect(c,b.x,b.y,b.w,b.h,'#6e5548');for(let x=Math.max(b.x,Math.floor((cam.x-b.x)/4)*4+b.x);x<Math.min(b.x+b.w,cam.x+W+2);x+=4){rect(c,x,b.y+2,3,b.h-3,'#cf9b69');if((x-b.x)%16===0)rect(c,x,b.y-3,3,6,'#7a5949');}rect(c,b.x,b.y,b.w,2,'#ac8258');}
    else{rect(c,b.x,b.y,b.w,b.h,'#775e4d');for(let y=Math.max(b.y,Math.floor((cam.y-b.y)/4)*4+b.y);y<Math.min(b.y+b.h,cam.y+H+2);y+=4){rect(c,b.x+2,y,b.w-4,3,'#cc9e6c');if((y-b.y)%16===0){rect(c,b.x-1,y,3,3,p.cliff);rect(c,b.x+b.w-2,y,3,3,p.cliff);}}}}
  function chest(c,x,y,open){const edge='#6d4b43';rect(c,x-4,y-5,9,6,edge);rect(c,x-3,y-6-(open?2:0),7,3,'#e4a95f');rect(c,x-3,y-2,7,2,'#9b663e');rect(c,x-1,y-4,2,3,'#ffdc8a');}
  function portal(c,x,y,t){for(let i=0;i<16;i++){const u=i*Math.PI/8;rect(c,x+Math.cos(u)*4,y-5+Math.sin(u)*7,2,2,i%2?'#75548b':'#b28db1');}
    rect(c,x-1,y-5+Math.sin(t*3)*2,2,2,'#fff4bf');}
  function relic(c,o){const {x,y}=o, statue=o.kind==='statue';rect(c,x-5,y-1,11,3,'#79867a');rect(c,x-4,y-3,9,3,'#afaf98');
    if(statue){rect(c,x-2,y-14,5,5,'#697c78');rect(c,x-2,y-15,4,2,'#bdc0a3');rect(c,x-4,y-10,8,7,'#8da298');rect(c,x-4,y-10,2,7,'#bfbd9c');}
    else{rect(c,x-4,y-8,8,6,'#82918a');rect(c,x-3,y-10,6,3,'#a7af9c');rect(c,x-2,y-7,4,1,'#5a716b');}}
  function boss(c,o,t,defeated){const x=o.x-o.half-9,y=o.y+4;rect(c,x-10,y-1,21,3,'#6e765e');
    sprite(c,GOLEM,x-15,y-32-Math.floor(Math.sin(t*2)*.75),2,{b:'#484e53',c:defeated?'#758f85':'#818891',h:'#b7b5a4',g:'#ffbf6a',y:'#ffe9ab',w:defeated?'#69847b':'#c08473'});}
  function tag(c,x,y,str,accent='#f4cc83'){
    c.font='bold 8px monospace';const w=Math.ceil(c.measureText(str).width)+10;rect(c,x-w/2,y-10,w,12,'#263d3e');rect(c,x-w/2+1,y-10,w-2,1,accent);c.fillStyle='#fff0cb';c.textAlign='center';c.fillText(str,Math.floor(x),Math.floor(y-1));c.textAlign='left';}
  // Traverse actual perpendicular streets. Across districts, trails use the same
  // footbridges as the player, including ragged rows at the edge of the atlas.
  function streets(a,from,to){
    const points=[[from.x,from.y+5],[from.x,from.y+17]],r=from.r, dest=to.r;
    const add=(x,y)=>{const prev=points[points.length-1];if(x!==prev[0]||y!==prev[1])points.push([x,y]);};
    if(r===dest&&from.y===to.y){add(to.x,to.y+17);add(to.x,to.y+5);return points;}
    add(r.x+25,from.y+17);
    if(r!==dest){const n=Math.ceil(Math.sqrt(a.regions.length)),turn=a.regions[r.d*n+dest.c];
      if(turn&&turn.d===r.d){add(r.x+25,r.gate);add(turn.x+25,r.gate);add(turn.x+25,dest.gate);}
      else {add(r.x+25,dest.gate);add(dest.x+25,dest.gate);}}
    add(dest.x+25,to.y+17);add(to.x,to.y+17);add(to.x,to.y+5);return points;
  }
  function render(s,t){
    const {c,a,player,p}=s,cam={x:Math.round(a.width<W?(a.width-W)/2:clamp(player.x-W*.5,6,a.width-W+8)),y:Math.round(a.height<H?(a.height-H)/2:clamp(player.y-H*.55,-4,a.height-H+4))},near=(x,y,m=36)=>x>=cam.x-m&&x<=cam.x+W+m&&y>=cam.y-m&&y<=cam.y+H+m;
    s.cam=cam;c.setTransform(1,0,0,1,0,0);rect(c,0,0,W,H,p.sea);c.save();c.translate(-cam.x,-cam.y);
    for(let yy=Math.floor(cam.y/12)*12;yy<cam.y+H+12;yy+=12)for(let xx=Math.floor(cam.x/21)*21;xx<cam.x+W+21;xx+=21){
      const n=noise(xx,yy,a.seed);if(n%3===0)continue;const f=(Math.floor(t*2+n)%4),x=xx+n%10,y=yy+n%6;
      rect(c,x,y,3+f,1,p.wave);if(f!==3)rect(c,x+4+f,y-1,2,1,p.wave);}
    const actors=[];
    for(const r of a.regions){if(r.x>cam.x+W+24||r.x+r.w<cam.x-24||r.y>cam.y+H+32||r.y+r.h<cam.y-24)continue;
      terrain(c,a,r,p,cam,t);
      if(near(r.x+110,r.y+29))actors.push({y:r.y+29,draw:()=>vista(c,r,p,t)});
      // A few pickets, flower boxes and lamps make the lanes legible at walking speed.
      for(let j=Math.max(0,Math.floor((cam.y-r.y-90)/56));j<r.rows&&r.y+88+j*56<cam.y+H+8;j++){
        const yy=r.y+96+j*56;
        for(let k=Math.max(0,Math.floor((cam.x-r.x-36)/62));k<r.cols&&r.x+39+k*62<cam.x+W+14;k++){
          if((j+k+r.id)%3===0){const xx=r.x+38+k*62;rect(c,xx,yy-3,18,2,'#9c835c');
            for(let i=0;i<4;i++){rect(c,xx+i*5,yy-5,2,7,'#b19267');rect(c,xx+i*5,yy-5,2,1,'#e1c68e');}}
        }
      }
      for(const d of r.deco)if(near(d.x,d.y))actors.push({y:d.y,draw:()=>tree(c,d,r,p,t)});
      for(const o of r.homes){if(!near(o.x,o.y,50))continue;
        actors.push({y:o.y,draw:()=>building(c,o,t,p,s.theme==='night')});
        const path=o.f.path, n=npcPos(o);
        actors.push({y:n.y,draw:()=>person(c,n.x,n.y,'down',0,true)});
        if(o===a.giant||o===a.hub&&list(o.f.imported_by).length>0)actors.push({y:o.y+4,draw:()=>boss(c,o,t,s.beaten.has(path))});
        if(o.f.todos)actors.push({y:o.y+6,draw:()=>chest(c,o.x+o.half-2,o.y+6,s.chests.has(path))});
        if(a.cycles.has(path))actors.push({y:o.y+9,draw:()=>portal(c,o.x-o.half+1,o.y+9,t)});
      }
      for(const o of a.relics)if(o.r===r&&near(o.x,o.y))actors.push({y:o.y,draw:()=>relic(c,o)});
    }
    for(const b of a.bridges)if(b.x<cam.x+W&&b.x+b.w>cam.x&&b.y<cam.y+H&&b.y+b.h>cam.y)bridge(c,b,p,cam);
    // Highlight observed import routes, never inferred connections between neighbours.
    const current=s.routeOrigin;
    if(current){c.save();c.beginPath();c.rect(cam.x,cam.y,W,H);c.clip();c.lineWidth=2;c.setLineDash([2,4]);c.lineDashOffset=-Math.floor(t*5)%6;
      c.strokeStyle=s.theme==='night'?'#cbb0ff':'#4f7580';
      if(s.routeCacheKey!==current){s.routeCacheKey=current;s.trails=list(current.f.imports).slice(0,24).map(p=>a.lookup.get(p)).filter(Boolean).map(dst=>streets(a,current,dst));}
      for(const trail of s.trails){c.beginPath();trail.forEach(([x,y],i)=>{if(i)c.lineTo(x,y);else c.moveTo(x,y);});c.stroke();}c.restore();}
    actors.push({y:player.y+.1,draw:()=>person(c,player.x,player.y,player.dir,player.walk&&Math.floor(t*7)%2)});
    actors.sort((x,y)=>x.y-y.y);for(const item of actors)item.draw();
    if(s.hintObj&&near(s.hintObj.x,s.hintObj.y)){const o=s.hintObj;tag(c,o.x,o.y-o.wall-22,cut(leaf(o.f.path),22));}
    if(s.speaking&&near(s.speaking.x,s.speaking.y)){
      const n=npcPos(s.speaking),sy=n.y-34,txt=cut((list(s.speaking.f.symbols)[0]||{}).name||leaf(s.speaking.f.path),23);
      c.font='bold 8px monospace';const bw=Math.ceil(c.measureText(txt).width)+10;rect(c,n.x-bw/2,sy-9,bw,12,'#263d3e');rect(c,n.x-bw/2+1,sy-8,bw-2,10,'#f3dfac');
      rect(c,n.x-1,sy+2,4,2,'#f3dfac');c.fillStyle='#3a4a40';c.textAlign='center';c.fillText(txt,n.x,sy);c.textAlign='left';}
    c.restore();
    if(s.tourMessage){const {head,body}=s.tourMessage; rect(c,8,H-38,W-16,30,'#263a3d');rect(c,8,H-38,3,30,'#ebc17c');c.textAlign='left';c.font='bold 8px monospace';c.fillStyle='#eac182';c.fillText(cut(head,58),18,H-26);c.font='9px monospace';c.fillStyle='#fff3dc';c.fillText(cut(body,62),18,H-14);}
  }
  const npcPos=o=>({x:o.x+o.half+8,y:o.y+8});
  function mapPaint(c,a,x,y,w,h,p,player){
    rect(c,x,y,w,h,p.sea);const scale=Math.min((w-6)/a.width,(h-6)/a.height),ox=x+(w-a.width*scale)/2,oy=y+(h-a.height*scale)/2;
    for(const b of a.bridges)rect(c,ox+b.x*scale,oy+b.y*scale,Math.max(1,b.w*scale),Math.max(1,b.h*scale),p.pathDark);
    for(const r of a.regions){rect(c,ox+r.x*scale,oy+r.y*scale,Math.max(1,r.w*scale),Math.max(1,r.h*scale),p.grass[r.bio]);
      if(w>200){const spacing=Math.max(1,Math.ceil(r.homes.length/100));for(let i=0;i<r.homes.length;i+=spacing){const o=r.homes[i];rect(c,ox+o.x*scale,oy+o.y*scale,Math.max(1,12*scale),Math.max(1,7*scale),p.shade);}}}
    if(player){const px=ox+player.x*scale,py=oy+player.y*scale;rect(c,px-2,py-2,5,5,'#263c3c');rect(c,px-1,py-1,3,3,'#ffe39b');}
  }
  function mount({world,theme='overworld',root,lore=null}={}){
    if(!root||!world||!world.repo||!Array.isArray(world.files))throw new TypeError('A root element and a scanned world are required.');
    const a=makeAtlas(world);theme=owns(THEMES,theme)?theme:'overworld';
    const shell=el('section','rq');shell.dataset.theme=theme;shell.setAttribute('aria-label','RepoQuest playable atlas');replace(root,shell);
    const top=el('header','rq-top'),brand=el('div','rq-brand'),mark=el('span','rq-seal','✦'),nameplate=el('div'),eyebrow=el('div','rq-kicker','REPOQUEST  /  FIELD ATLAS'),name=el('h2','rq-name',world.repo.name||'Untitled repository');
    nameplate.append(eyebrow,name);brand.append(mark,nameplate);const score=el('div','rq-score');top.append(brand,score);shell.append(top);
    const grid=el('div','rq-grid'),left=el('div','rq-main'),stage=el('div','rq-stage'),canvas=el('canvas','rq-scene');
    canvas.width=W;canvas.height=H;canvas.tabIndex=0;canvas.setAttribute('aria-label','Playable map. Use arrow keys or WASD to move, E to inspect. All files and actions also appear in the field guide.');
    const regionLabel=el('div','rq-region'),regionEye=el('small',null,'CURRENT DISTRICT'),regionText=el('span');regionLabel.append(regionEye,regionText);
    const mini=el('canvas','rq-mini');mini.width=72;mini.height=48;mini.setAttribute('aria-label','Overview map and current position');mini.setAttribute('role','img');
    stage.append(canvas,regionLabel,mini);left.append(stage);
    const controls=el('div','rq-controls'),keyhint=el('span','rq-keys','WASD / ↑↓←→  Walk'), inspect=btn('Inspect  [E]',interact,'rq-action'),maphint=el('span','rq-where','');
    controls.append(keyhint,inspect,maphint);left.append(controls);
    const pad=el('div','rq-pad');pad.setAttribute('aria-label','Walking controls');
    const keys=new Set(),listeners=[];
    function on(target,type,fn,opts){target.addEventListener(type,fn,opts);listeners.push(()=>target.removeEventListener(type,fn,opts));}
    for(const [key,letter,ar] of [['up','↑','north'],['left','←','west'],['down','↓','south'],['right','→','east']]){
      const b=btn(letter,()=>{},'rq-pad-'+key);b.setAttribute('aria-label','Walk '+ar);pad.append(b);
      on(b,'pointerdown',e=>{e.preventDefault();if(!a.start)return;endTour();keys.add(key);b.setPointerCapture(e.pointerId);});
      const release=()=>keys.delete(key);on(b,'pointerup',release);on(b,'lostpointercapture',release);on(b,'pointercancel',release);
      on(b,'click',e=>{if(e.detail===0&&a.start){move(key,9);refreshPosition();paint();}});
    }
    left.append(pad);
    const side=el('aside','rq-guide'),tabs=el('div','rq-tabs'),content=el('div','rq-content'),live=el('div','rq-sr');live.setAttribute('role','status');live.setAttribute('aria-live','polite');
    let tab='Field guide';const tabBtns=new Map();
    for(const label of ['Field guide','Quests','Search']){const b=btn(label,()=>switchTab(label));b.setAttribute('aria-pressed',String(label===tab));tabs.append(b);tabBtns.set(label,b);}
    side.append(tabs,content);grid.append(left,side);shell.append(grid,live);
    const foot=el('footer','rq-foot'),footnote=el('small','',a.objects.length+' mapped files · '+a.regions.length+' districts'+(world.repo.truncated?' · partial scan':''));
    const swatch=el('select','rq-select');swatch.setAttribute('aria-label','Atlas palette');
    for(const key of Object.keys(THEMES)){const op=el('option','',key[0].toUpperCase()+key.slice(1));op.value=key;swatch.append(op);}swatch.value=theme;
    const shareBtn=btn('Save share card ↓',downloadCard,'rq-textbtn');foot.append(footnote,swatch,shareBtn);shell.append(foot);
    const start=a.start||{x:0,y:0};const player={x:start.x,y:start.y+16,dir:'down',walk:false};
    const s={a,player,c:canvas.getContext('2d'),p:pal(theme),theme,cam:{x:0,y:0},routeOrigin:null,hintObj:null,chests:new Set(),beaten:new Set(),tourMessage:null};
    let inspected=null,currentRegion=null,nearObj=null,nearRelic=null,view='welcome',selection=null,detail='',last=0,clock=0,raf=0,dead=false,touring=false,savedTour=null,lastPlace='',panelVersion=0;
    let completed=false,query='';const visited=new Set(),talked=new Set(),read=new Set(),routes=new Set(),extraQuest=new Set();
    const qs=[];
    function quest(id,label,desc,path,done){if(path&&a.lookup.has(path))qs.push({id,label,desc,path,done});}
    if(a.start){
      const f=a.start.f.path,bossPath=a.giant.f.path, hubPath=a.hub.f.path;
      quest('start','Sign the guestbook','Inspect the entry lodge at '+f+'.',f,()=>visited.has(f));
      quest('talk','Meet the keeper','Speak to the file keeper at '+f+'.',f,()=>talked.has(f));
      quest('ledger','Read the ledger','Read the dependency ledger for '+hubPath+'.',hubPath,()=>read.has(hubPath));
      quest('boss','Face the stone warden','Answer the guardian of '+bossPath+'.',bossPath,()=>s.beaten.has(bossPath));
      const n=Math.min(3,a.objects.length);
      quest('survey','Chart the district','Visit '+n+' distinct file '+(n===1?'lodge.':'lodges.'),f,()=>visited.size>=n);
      const edge=a.objects.find(o=>list(o.f.imports).some(p=>a.lookup.has(p)));
      if(edge)quest('route','Trace a dependency','Follow an import from '+edge.f.path+'.',edge.f.path,()=>routes.has(edge.f.path));
      const chestObj=a.objects.find(o=>o.f.todos>0);if(chestObj)quest('chest','Unlock the field cache','Find the TODO cache at '+chestObj.f.path+'.',chestObj.f.path,()=>s.chests.has(chestObj.f.path));
      const cycle=[...a.cycles.keys()][0];if(cycle)quest('cycle','Close the circle','Use the circular-import portal at '+cycle+'.',cycle,()=>extraQuest.has('cycle:'+cycle));
      for(const [i,q] of list(lore&&lore.quests).slice(0,8).entries())if(q&&typeof q.title==='string'&&q.title.length<=120&&a.lookup.has(q.path))quest('lore'+i,q.title,'Visit '+q.path+'.',q.path,()=>q.title==='Find the chest at '+q.path?s.chests.has(q.path):visited.has(q.path));
    }
    const say=t=>{live.textContent=t;};
    function syncScore(){const won=qs.filter(q=>q.done()).length;score.textContent=won*25+' XP  ·  '+won+'/'+qs.length+' quests';if(!completed&&won&&won===qs.length){completed=true;view='complete';tab='Field guide';setTabs();say('Atlas complete. Save your share card.');return true;}return false;}
    function setTabs(){for(const [k,b] of tabBtns)b.setAttribute('aria-pressed',String(k===tab));}
    function switchTab(t){if(touring)endTour();tab=t;setTabs();panel();if(t==='Search'){const input=content.querySelector('input');if(input)input.focus();}}
    function heading(k,h,text){if(k)content.append(el('div','rq-kicker',k));content.append(el('h3','',h));if(text)content.append(el('p','rq-copy',text));}
    function action(label,callback,secondary=false){content.append(btn(label,callback,secondary?'rq-rowbtn':'rq-primary'));}
    function facts(pairs){const dl=el('dl','rq-facts');for(const [k,v] of pairs){dl.append(el('dt','',k),el('dd','',v));}content.append(dl);}
    function inspectFile(o,mode='file'){if(!o)return;visited.add(o.f.path);s.routeOrigin=o;inspected=o;selection=o;view=mode;tab='Field guide';setTabs();syncScore();panel();}
    function follow(o,path,mode){if(mode==='imports')routes.add(o.f.path);fastTravel(path);syncScore();panel();}
    function searchPanel(){
      heading('WAYFINDER','Find a file','Choose a result to travel straight to its door.');
      const box=el('input','rq-search');box.type='search';box.placeholder='Search paths or filenames…';box.setAttribute('aria-label','Search scanned files');box.value=query;content.append(box);
      const note=el('small','rq-muted rq-hitcount'),nav=el('div','rq-pages'),hits=el('div','rq-hits');
      note.setAttribute('role','status');nav.setAttribute('role','group');nav.setAttribute('aria-label','Search result pages');
      const pageSize=60;let page=0,matches=[];
      const prev=btn('Previous page',()=>{if(page>0){page--;showPage();}},'rq-pagebtn');
      const next=btn('Next page',()=>{if((page+1)*pageSize<matches.length){page++;showPage();}},'rq-pagebtn');
      nav.append(prev,next);content.append(note,nav,hits);
      function showPage(){replace(hits);const start=page*pageSize,end=Math.min(start+pageSize,matches.length);
        note.textContent=matches.length?(start+1)+'–'+end+' of '+matches.length+' match'+(matches.length===1?'':'es'):'No matching files.';
        nav.hidden=matches.length<=pageSize;prev.disabled=page===0;next.disabled=end>=matches.length;
        for(const o of matches.slice(start,end))hits.append(btn(o.f.path,()=>fastTravel(o.f.path),'rq-rowbtn'));
      }
      function results(){query=box.value;page=0;const folded=query.toLowerCase(),k=folded.trim(),exact=[],fold=[],other=[];
        for(const o of a.objects){const path=o.f.path,lower=path.toLowerCase();
          if(path===query)exact.push(o);
          else if(lower===folded)fold.push(o);
          else if(lower.includes(k))other.push(o);
        }
        matches=exact.concat(fold,other);showPage();
      }
      box.addEventListener('input',results);results();
    }
    function scanNotes(){
      const scope=el('div','rq-scan'),total=Number.isInteger(world.repo.total_files)?world.repo.total_files:a.objects.length;
      const partial=world.repo.truncated||total>a.objects.length;
      scope.append(el('strong','',a.objects.length+' of '+total+' eligible files'+(partial?' · partial scan':'')));
      const warnings=list(world.warnings);
      if(partial)scope.append(el('p','','Files outside this scan and their dependency links are not mapped.'));
      for(const w of warnings)scope.append(el('p','',String(w)));
      if(!world.history)scope.append(el('p','','History not included in this scan.'));
      content.append(scope);
    }
    function panel(){
      s.speaking=tab==='Field guide'&&view==='npc'?inspected:null;
      panelVersion++;replace(content);
      if(tab==='Search'){searchPanel();return;}
      if(tab==='Quests'){heading('EXPEDITION NOTES','Quest log',qs.length?'Each completed objective earns 25 XP. Select a route to travel.':'No file-based quests in an empty scan.');
        qs.forEach(q=>{const b=btn('',()=>fastTravel(q.path),'rq-quest');b.append(el('span','rq-qmark',q.done()?'✓':'◇'));const body=el('span');body.append(el('strong','',q.label),el('small','',q.desc));b.append(body);content.append(b);});return;}
      scanNotes();
      if(!a.start){heading('EMPTY ATLAS','No mapped files','This scan contains no supported text files. Try a source folder or check the scan warnings.');return;}
      if(view==='complete'){heading('FIELD ATLAS  /  COMPLETE','Atlas completed','Every marked objective is complete. Your chart records the files, routes and districts you explored.');action('Save completion card ↓',downloadCard);action('Keep exploring',()=>{view='welcome';panel();},true);return;}
      if(view==='relic'&&selection){const o=selection,stat=o.kind==='statue';heading('ARCHIVE GARDEN',stat?'Contributor statue':'File gravestone',stat?String(o.a.name):String(o.a.path));facts(stat?[['Recorded commits',String(o.a.commits)]]:[['Commit subject',o.a.subject||'(no subject recorded)']]);
        content.append(el('h4','','Archive garden'));for(const q of a.relics){action(q.kind==='statue'?String(q.a.name):String(q.a.path),()=>{player.x=q.x;player.y=q.y+4;selection=q;refreshPosition();panel();paint();},true);}return;}
      if(view==='welcome'||!inspected){heading('EXPLORER’S HANDBOOK','A world in your code','Every lodge is a scanned file. Walk to a door, meet its keeper, then follow an import to see where it leads.');
        const o=nearObj||a.start;action('Inspect '+cut(leaf(o.f.path),29),()=>{if(nearObj)inspectFile(nearObj);else fastTravel(o.f.path);});
        action('Open the quest log →',()=>switchTab('Quests'),true);action('Find a file →',()=>switchTab('Search'),true);
        if(completed)action('View completion card →',()=>{view='complete';panel();},true);return;}
      const o=inspected,f=o.f,path=f.path,back=()=>{view='file';panel();};
      if(view==='npc'){const sym=list(f.symbols).find(q=>q&&typeof q.name==='string'),extra=lore&&lore.npc&&owns(lore.npc,path)?lore.npc[path]:null;
        heading('KEEPER’S DIALOGUE',sym?String(sym.name):'Module keeper');const quote=sym?'“You’ll find '+sym.kind+' '+sym.name+' in '+path+'.”':'“My ledger belongs to '+path+'.”';content.append(el('blockquote','rq-dialogue',quote));content.append(el('p','rq-copy',(f.language||'Text')+' · '+f.lines+' lines. '+list(f.imports).length+' resolved imports; '+list(f.imported_by).length+' files depend on this one.'));
        if(typeof extra==='string'&&extra.length<=320)content.append(el('p','rq-copy',extra));action('Back to file',back,true);return;}
      if(view==='ledger'){heading('DEPENDENCY LEDGER',leaf(path),path);for(const [key,label] of [['imports','Imports →'],['imported_by','Imported by ←']]){
        const arr=list(f[key]).filter(p=>a.lookup.has(p));content.append(el('h4','',label+' '+arr.length));if(!arr.length)content.append(el('p','rq-muted','None recorded.'));for(const p of arr){action(p,()=>follow(o,p,key),true);}}
        action('Back to file',back,true);return;}
      if(view==='boss'){heading('STONE WARDEN',leaf(path),path);if(s.beaten.has(path)){content.append(el('p','rq-dialogue','The warden bows. This file is charted.'));action('Back to file',back,true);return;}
        content.append(el('p','rq-copy','The warden guards this module’s ledger. How many lines did the scan count?'));if(detail)content.append(el('p','rq-muted',detail));
        const n=Number(f.lines)||0,answers=[n,n+3,n+11];answers.sort((x,y)=>noise(x,1,o.s)-noise(y,1,o.s));for(const ans of answers)action(String(ans)+' lines',()=>{if(ans===n){s.beaten.add(path);detail='';say('Warden cleared.');syncScore();}else{detail='Not this ledger. Check the file facts and try again.';}panel();},true);
        action('Read file facts',back,true);return;}
      if(view==='chest'){heading('FIELD CACHE','TODO chest',path);facts([['TODO / FIXME markers',String(f.todos)]]);content.append(el('p','rq-copy','The scan counts markers; it does not put source comments into the atlas.'));action('Back to file',back,true);return;}
      heading('FILE LODGE  /  '+BIOMES[o.r.bio].toUpperCase(),leaf(path),path);
      facts([['Language',f.language||'Text'],['Lines',String(f.lines)],['Imports / used by',list(f.imports).length+' / '+list(f.imported_by).length],['TODO markers',String(f.todos||0)]]);
      action('Talk to keeper',()=>{talked.add(path);view='npc';syncScore();panel();});
      action('Read dependency ledger →',()=>{read.add(path);view='ledger';syncScore();panel();},true);
      if(o===a.giant||o===a.hub&&list(o.f.imported_by).length>0)action(s.beaten.has(path)?'Visit the stone warden':'Challenge the stone warden',()=>{detail='';view='boss';panel();},true);
      if(f.todos)action(s.chests.has(path)?'Inspect opened cache':'Open TODO chest',()=>{s.chests.add(path);view='chest';syncScore();panel();},true);
      if(a.cycles.has(path))action('Enter cycle portal →',()=>{extraQuest.add('cycle:'+path);fastTravel(a.cycles.get(path));syncScore();panel();},true);
      if(a.relics.length)action('Visit archive garden →',()=>{const r=a.relics[0];player.x=r.x;player.y=r.y+4;refreshPosition();view='relic';selection=r;panel();paint();},true);
    }
    function stand(o,dy=14){player.x=o.x;player.y=o.y+dy;player.dir='up';player.walk=false;}
    function canWalk(x,y){const r=landAt(a,x,y);if(!r&&!a.bridges.some(b=>inBox(b,x,y)))return false;
      if(r&&r.homes.some(o=>Math.abs(x-o.x)<o.half+1&&y>o.y-o.wall+2&&y<o.y+3))return false;return true;}
    function move(d,dist){const dx=d==='left'?-1:d==='right'?1:0,dy=d==='up'?-1:d==='down'?1:0;player.dir=d;
      const steps=Math.ceil(dist/2);for(let k=0;k<steps;k++){const x=player.x+dx*dist/steps,y=player.y+dy*dist/steps;if(!canWalk(x,y))break;player.x=x;player.y=y;}player.walk=true;}
    function refreshPosition(){
      const r=landAt(a,player.x,player.y);currentRegion=r||null;nearObj=null;nearRelic=null;let min=34;
      if(r){for(const o of r.homes){const distance=Math.hypot(player.x-o.x,player.y-o.y-6);if(distance<min){nearObj=o;min=distance;}}}
      let relDist=14;for(const o of a.relics){const distance=Math.hypot(player.x-o.x,player.y-o.y);if(distance<relDist){nearRelic=o;relDist=distance;}}
      s.hintObj=nearRelic?null:nearObj;
      const loc=r?title(r.key)+' / '+BIOMES[r.bio]:a.start?'Bridge crossing':'Uncharted waters';
      if(lastPlace!==loc){regionText.textContent=loc;lastPlace=loc;}
      inspect.disabled=!nearObj&&!nearRelic;
      inspect.textContent=nearRelic?'Inspect archive [E]':nearObj?({npc:'Talk [E]',chest:'Open chest [E]',portal:'Enter portal [E]',boss:'Meet warden [E]',file:'Inspect [E]'}[nearAction(nearObj)]):'Inspect [E]';
      maphint.textContent=nearRelic?(nearRelic.kind==='grave'?'Gravestone nearby':'Statue nearby'):nearObj?'At '+leaf(nearObj.f.path):'Look for a lodge door';
    }
    function fastTravel(path){const o=a.lookup.get(path);if(!o)return false;if(touring)endTour();stand(o);refreshPosition();inspectFile(o);say('Travelled to '+path);paint();return true;}
    function nearAction(o){const path=o.f.path,hasBoss=o===a.giant||o===a.hub&&list(o.f.imported_by).length>0;
      const spots=[['npc',npcPos(o)],['chest',o.f.todos&&{x:o.x+o.half-2,y:o.y+6}],
        ['portal',a.cycles.has(path)&&{x:o.x-o.half+1,y:o.y+9}],['boss',hasBoss&&{x:o.x-o.half-9,y:o.y+4}]];
      let m=8,kind='file';for(const [k,z] of spots)if(z){const d=Math.hypot(z.x-player.x,z.y-player.y);if(d<m){m=d;kind=k;}}return kind;}
    function interact(){if(!a.start)return;if(touring)endTour();refreshPosition();if(nearRelic){view='relic';selection=nearRelic;tab='Field guide';setTabs();panel();return;}if(nearObj){const o=nearObj,path=o.f.path,kind=nearAction(o);
      if(kind==='npc')talked.add(path);if(kind==='chest')s.chests.add(path);
      if(kind==='portal'){extraQuest.add('cycle:'+path);fastTravel(a.cycles.get(path));return;}
      detail='';inspectFile(o,kind);}}
    const dirs={ArrowUp:'up',w:'up',ArrowLeft:'left',a:'left',ArrowDown:'down',s:'down',ArrowRight:'right',d:'right'};
    on(window,'keydown',e=>{if(!shell.contains(e.target)&&!(e.target===document.body&&document.getElementById('game')===root))return;if(e.ctrlKey||e.metaKey||e.altKey||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;const k=e.key.length===1?e.key.toLowerCase():e.key;
      if(owns(dirs,k)){e.preventDefault();if(!a.start)return;if(touring)endTour();keys.add(dirs[k]);}
      else if(k==='e'){e.preventDefault();interact();}else if(k==='/'){e.preventDefault();switchTab('Search');}});
    on(window,'keyup',e=>{const k=e.key.length===1?e.key.toLowerCase():e.key;if(owns(dirs,k))keys.delete(dirs[k]);});
    on(window,'blur',()=>keys.clear());on(shell,'focusout',e=>{if(!shell.contains(e.relatedTarget))keys.clear();});
    on(canvas,'pointerdown',e=>{canvas.focus({preventScroll:true});const b=canvas.getBoundingClientRect();if(!b.width)return;
      const x=(e.clientX-b.left)*W/b.width+s.cam.x,y=(e.clientY-b.top)*H/b.height+s.cam.y;
      const rel=a.relics.find(o=>Math.abs(x-o.x)<9&&y>o.y-19&&y<o.y+6);if(rel){player.x=rel.x;player.y=rel.y+4;selection=rel;view='relic';tab='Field guide';refreshPosition();setTabs();panel();paint();return;}
      const r=landAt(a,x,y);if(!r)return;
      const hit=r.homes.find(o=>Math.abs(x-o.x)<o.half+5&&y>=o.y-o.wall-16&&y<=o.y+8);if(hit)fastTravel(hit.f.path);
    });
    function setTheme(key){if(!owns(THEMES,key))return false;s.theme=key;s.p=pal(key);shell.dataset.theme=key;swatch.value=key;paint();return true;}
    on(swatch,'change',()=>setTheme(swatch.value));
    function paint(){render(s,clock);mapPaint(mini.getContext('2d'),a,0,0,mini.width,mini.height,s.p,player);}
    function tick(ts){if(dead)return;const dt=last?clamp((ts-last)/1000,0,.08):0;last=ts;if(!touring){clock+=dt;player.walk=false;
      if(keys.size&&a.start){const d=[...keys].pop();move(d,dt*70);refreshPosition();}
      if(!document.hidden)paint();}raf=requestAnimationFrame(tick);}
    function endTour(){if(!touring)return;touring=false;Object.assign(player,savedTour.player);s.routeOrigin=savedTour.route;clock=savedTour.clock;s.tourMessage=null;s.speaking=tab==='Field guide'&&view==='npc'?inspected:null;refreshPosition();paint();}
    function seekTour(seconds){if(!a.start){paint();return canvas;}if(!touring){savedTour={player:{...player},route:s.routeOrigin,clock};keys.clear();touring=true;}
      const t=((Number(seconds)||0)%12+12)%12,entry=a.start,giant=a.giant,route=list(entry.f.imports).map(p=>a.lookup.get(p)).find(Boolean)||a.objects.find(o=>o.r!==entry.r)||a.hub;
      const phase=t<3?0:t<5?1:t<7.5?2:t<10?3:4;
      const o=phase<3?entry:phase===3?route:giant;s.speaking=phase===2?o:null;const n=npcPos(o);s.tourMessage=null;player.walk=false;s.routeOrigin=null;
      if(phase===0){player.x=o.x+Math.min(44,Math.max(0,o.x-o.r.x-24))*(1-t/3);player.y=o.y+17;player.dir='left';player.walk=true;s.tourMessage={head:'01  /  ARRIVAL · '+title(o.r.key),body:'Walk the main street to '+leaf(o.f.path)};}
      if(phase===1){stand(o,14);s.tourMessage={head:'02  /  FILE LODGE · '+o.f.path,body:(o.f.language||'Text')+'  /  '+o.f.lines+' lines  /  '+list(o.f.imports).length+' resolved imports'};}
      if(phase===2){player.x=Math.min(n.x-5,o.x+(t-5)*21);player.y=o.y+16;player.dir='right';player.walk=player.x<n.x-5;
        const symbol=list(o.f.symbols)[0];s.tourMessage={head:'03  /  KEEPER · '+(symbol?symbol.name:leaf(o.f.path)),body:symbol?'This lodge records '+symbol.kind+' '+symbol.name+'.':list(o.f.imported_by).length+' mapped files depend on this file.'};}
      if(phase===3){player.x=o.x-(10-t)*7;player.y=o.y+17;player.dir='right';player.walk=true;s.routeOrigin=entry;s.tourMessage={head:'04  /  WAYFINDER · '+title(o.r.key),body:'Destination: '+o.f.path};}
      if(phase===4){player.x=o.x-o.half-9+Math.max(3,(12-t)*12);player.y=o.y+17;player.dir='left';player.walk=t<11.7;
        s.tourMessage={head:'05  /  STONE WARDEN · '+leaf(o.f.path),body:'Largest lodge by line count: '+o.f.lines+' lines.'};}
      clock=t;refreshPosition();s.hintObj=o;paint();return canvas;
    }
    function exportCard(){
      const out=el('canvas');out.width=960;out.height=540;const c=out.getContext('2d');c.imageSmoothingEnabled=false;
      rect(c,0,0,960,540,'#1c3134');rect(c,17,17,926,506,'#809991');rect(c,19,19,922,502,'#21393b');rect(c,28,28,904,484,'#21393b');
      c.fillStyle='#dfbf84';c.font='bold 15px monospace';c.fillText('R E P O Q U E S T     /     F I E L D   A T L A S',48,62);
      c.fillStyle='#fff0d2';c.font='bold 37px Georgia, serif';c.fillText(cut(world.repo.name||'Untitled repository',39),48,116,854);
      rect(c,48,143,553,301,'#c8b38d');
      const postcard=el('canvas');postcard.width=W;postcard.height=H;
      const scene={...s,c:postcard.getContext('2d'),tourMessage:null,speaking:null,hintObj:null};
      render(scene,0.8);c.drawImage(postcard,51,146,547,295);
      rect(c,51,409,547,32,'#273e3d');c.font='bold 12px monospace';c.fillStyle='#e4ce9d';
      const region=landAt(a,player.x,player.y);c.fillText('PLATE 01   '+cut(region?title(region.key)+'  /  '+BIOMES[region.bio]:'COASTAL CROSSING',56).toUpperCase(),63,429,518);
      rect(c,622,144,1,298,'#6d8680');c.fillStyle='#e4c285';c.font='bold 13px monospace';c.fillText('EXPEDITION REGISTER',646,162);
      const numbers=[[a.objects.length,'MAPPED FILES'],[a.regions.length,'DISTRICTS'],[a.objects.reduce((n,o)=>n+list(o.f.imports).length,0),'IMPORT ROUTES'],[qs.filter(q=>q.done()).length+' / '+qs.length,'QUESTS']];
      numbers.forEach(([v,k],i)=>{const xx=646+i%2*141,y=202+Math.floor(i/2)*62;c.fillStyle='#fff0d2';c.font='bold 29px Georgia, serif';c.fillText(v,xx,y);c.fillStyle='#afc0ac';c.font='12px monospace';c.fillText(k,xx,y+18);});
      c.fillStyle='#e4c285';c.font='bold 11px monospace';c.fillText('CHART INDEX',646,316);rect(c,645,326,253,117,'#95a594');mapPaint(c,a,647,328,249,113,s.p,a.start?player:null);
      c.fillStyle='#d9c396';c.font='13px monospace';c.fillText('◆  '+(completed?'EXPEDITION COMPLETE':'EXPLORER’S EDITION')+'  /  '+s.theme.toUpperCase(),49,482);
      c.textAlign='right';c.fillText(world.repo.commit?String(world.repo.commit).slice(0,12):'LOCAL CHART',910,482);
      return out;
    }
    function downloadCard(){const c=exportCard(),link=el('a');link.download='repoquest-card.png';link.href=c.toDataURL('image/png');link.click();}
    function destroy(){if(dead)return;dead=true;cancelAnimationFrame(raf);for(const off of listeners)off();keys.clear();shell.remove();}
    const api={canvas,destroy,setTheme,exportCard,seekTour,flythrough:seekTour,endTour,fastTravel,
      getState:()=>({theme:s.theme,path:inspected?inspected.f.path:null,region:currentRegion?currentRegion.key:null,position:{x:player.x,y:player.y,direction:player.dir},
        filesVisited:visited.size,quests:qs.length,questsDone:qs.filter(q=>q.done()).length,xp:qs.filter(q=>q.done()).length*25,completed})};
    syncScore();refreshPosition();panel();paint();raf=requestAnimationFrame(tick);return api;
  }
  window.RepoQuest=Object.freeze({mount});
})();

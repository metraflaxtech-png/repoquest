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
  const HERO=['....iiii....','...irrrri...','..irrrarrri.','.irrrraarri.','....iffti...','...iffftti..','...iiifiii..','..irrrraai..','..irrrrccsi.',
    '..iskkccssi.','...ikgggki..','...ibiiibi..','...ib..ibi..','..ibb..ibbi.'];
  // Keeper costumes are selected from independent parts of the path hash.
  // Their designs are decoration, not claims about the file or its author.
  const SKIN=[['#e1a773','#ffdaab'],['#b97b54','#e6b483'],['#925d45','#c18a64'],['#e3bba0','#ffebc9'],['#ac7959','#e0a976']];
  const HAIR=['#45313b','#72503c','#ac7954','#d7b374','#657178','#a14c42'];
  const CLOTHES=[['#744f81','#b68fb0','#533c67'],['#2f7470','#88c5ab','#275851'],['#a04c48','#f0a37c','#713c46'],
    ['#3d658f','#93bdd4','#29496a'],['#96743b','#e5c57b','#695832'],['#526b43','#c0d38e','#3a5238'],
    ['#82543a','#e3a46c','#543a37'],['#56617b','#98a9c2','#404960'],['#9c5b64','#e5a3b4','#713b50'],['#ae673d','#f1bb67','#82513b']];
  const HEADS=[
    ['....iiii....','...iuuuui...','..iuuuuuui..','..iuffffui..'], // cropped hair
    ['....iiii....','...iuuuui...','..iuuuuuui..','.iuuffffuui.'], // long locks
    ['....iiii....','..iuuuuuui..','.iuiuuuiuui.','.iuuffffuui.'], // curls
    ['....iiii....','...irrrri...','..irraarri..','.iiiiiiaaii.'], // cap
    ['...iiiiii...','..irrrrrri..','..irraaari..','iiiiiiiiiiii'], // sun hat
    ['.....ii.....','....irri....','...irrrri...','..iriiirri..'], // pointed hood
    ['...ii..ii...','..iuuiiuui..','..iuuuuuui..','..iuffffui..'], // tied hair
    ['...iiiiii...','..irraaari..','..irrrrrri..','..iaaaaaai..']  // knit hat
  ];
  // Seven rows below the head: a wool poncho, overalls, a field coat,
  // a belted tunic and a short jacket. They differ even in silhouette.
  const BODIES=[
    ['..irrrrri...','.irrarrrri..','irrrarrssri.','irrrscccsri.','..ibbiibbi..','...ib..bi...','..ibb..bbi..'],
    ['...irrrri...','..irararri..','..ifraacfi..','...icccci...','...iccici...','...ibiibi...','..ibbiibbi..'],
    ['...irrrri...','..isarrrsi..','..iscrrcsi..','..irrrraai..','.irrrissssi.','...ibiibi...','..ibbiibbi..'],
    ['...irraai...','..iraarrsi..','..iffrrfsi..','...iggggi...','..irrrssri..','...ib..bi...','..ibb..bbi..'],
    ['..iirrrrii..','.irrrraarri.','.isrrrrrssi.','..ifggggfi..','...ib..bi...','..ibb..bbi..']
  ];
  function costume(s){
    const n=k=>noise(k,76,s);
    return {skin:SKIN[n(1)%SKIN.length],hair:HAIR[n(2)%HAIR.length],cloth:CLOTHES[n(3)%CLOTHES.length],
      head:n(4)%HEADS.length,body:n(5)%BODIES.length,prop:n(6)%8,idle:n(7)%4,phase:(n(8)%100)/100,locks:n(9)%3};
  }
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

  // A language sets the masonry/roof and roof silhouette; a file's name
  // chooses an architectural role. The result is a pictorial legend only.
  // Colors remain distinct in the Night palette instead of turning grey.
  const LANGUAGE_STYLES={
    Python:['#344b77','#567da6','#efc671','gable'], JavaScript:['#8a6337','#cda848','#ffe18a','shed'],
    TypeScript:['#315d88','#4c99bf','#a5d9dd','stepped'], Go:['#27686f','#52a9a9','#b0d9c8','terrace'],
    Rust:['#753f36','#b45d44','#efad76','saw'], Java:['#7d4242','#bf5d52','#eeb58d','cupola'],
    Ruby:['#884052','#c86d82','#f3b5b4','hip'], PHP:['#59517f','#897fb4','#c1b6df','arched'],
    C:['#455777','#819bb7','#bad4dd','flat'], 'C++':['#3d667c','#6a96b2','#d4dce1','cross'],
    'C#':['#5a437a','#967eb0','#dbc6e2','spire'], Shell:['#4d6751','#7da17c','#c0d49b','shed'],
    Kotlin:['#5c4388','#be75aa','#f3b37b','saw'], Swift:['#8c4934','#dc8050','#ffca8b','hip'],
    Scala:['#8b3f46','#d66a64','#f8c5a8','stepped'], Dart:['#235b83','#4b9ca9','#9bdad3','cupola'],
    Lua:['#35427f','#6b7daa','#e1d2ad','dome'], Elixir:['#674672','#9477a3','#cfb5e5','spire'],
    Haskell:['#66507a','#a68ab3','#dec1d3','cross'], Julia:['#5c534a','#a77692','#c4d791','cupola'],
    R:['#46667e','#80a1b8','#d3e4df','arched'], Zig:['#77552f','#bd984a','#f0ce74','saw'],
    HTML:['#9d513e','#da875b','#ffc88e','gable'], CSS:['#3b6d83','#6b9db6','#b2d5d9','terrace'],
    Vue:['#3c6b56','#79ac79','#c5d7a2','hip'], Svelte:['#aa5437','#de8856','#f4bc85','spire'],
    Markdown:['#3e696b','#72978f','#e9d2a1','gable'], Text:['#70634a','#b3996c','#efdcac','hip'],
    YAML:['#696d45','#a0a472','#e6d6a4','flat'], JSON:['#8a7250','#d0a75b','#f3d68f','shed'],
    TOML:['#687a50','#89a369','#c5d19c','stepped'], XML:['#926140','#d19b74','#ebceaa','arched'],
    SQL:['#4a6c73','#6e9fa9','#cadfca','cupola'], Config:['#77766c','#aaa18b','#dbcc9d','flat'],
    Make:['#584b44','#9e8162','#deba89','saw'], Docker:['#385f86','#739bbf','#c2d7e4','terrace'],
    CMake:['#4b6b67','#a0836b','#d0c799','cross']
  };
  const UNKNOWN_STYLE=['#665345','#a68d72','#dfc58e','gable'];
  function structure(f){
    const p=f.path.toLowerCase(),name=leaf(p),stem=name.replace(/\.[^.]+$/,'');
    if(/(?:^|\/)(?:deprecated|obsolete|legacy)(?:[\/_.-]|$)/.test(p))return 'ruin';
    if(f.lines>=450)return 'castle';
    if(/^(?:main|index|app|cli|__main__|entry|server)$/.test(stem))return 'tower';
    if(/(?:^|[/_.-])(?:test|tests|spec|specs|__tests__|bench|benches|benchmark|benchmarks)(?:[\/_.-]|$)/.test(p)||/^test_/.test(name))return 'lab';
    if(/^(?:Make|Docker|CMake|Config|JSON|YAML|TOML)$/.test(f.language)||/(?:^|[\/_.-])(?:config|configs|build|setup|ci|workflow|workflows)(?:[\/_.-]|$)|^(?:makefile|dockerfile|gemfile|rakefile)$/.test(p))return 'forge';
    if(/^(?:Markdown|Text)$/.test(f.language)||/(?:^|\/)(?:docs?|documentation|guides?|manual)(?:\/|$)/.test(p))return 'library';
    if(/(?:^|[\/_.-])(?:api|apis|endpoint|endpoints|routes?|router|routers|rest|handlers?)(?:[\/_.-]|$)/.test(p))return 'market';
    return 'house';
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
    // Common passable doorway and front windows retain consistent affordances.
    rect(c,x-4,y-10,9,10,edge);rect(c,x-3,y-9,7,9,role==='ruin'?'#505951':'#805d4b');
    rect(c,x+2,y-6,1,1,'#f7ca85');rect(c,x-5,y,11,2,'#baad8d');
    if(role==='house'||role==='tower'||role==='ruin')
      windowPane(c,x+(o.propSide>0?-half+3:half-8),y-12,5,6,pane,dark);
  }
  function makeAtlas(w){
    const seed=hash((w.repo.name||'')+'@'+(w.repo.commit||'')), files=list(w.files).filter(f=>f&&typeof f.path==='string'), grouped=new Map();
    for(const f of files){const i=f.path.indexOf('/'), key=i<0?'.':f.path.slice(0,i);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(f);}
    const regions=[],lookup=new Map(),objects=[];
    const keys=[...grouped.keys()].sort(), gap=22, margin=14;
    // Start in application code when a capped scan also contains examples or
    // a documentation entry. Only count a route if its destination is mapped.
    const paths=new Set(files.map(f=>f.path));
    const priority=f=>{
      const path=f.path.toLowerCase(),bits=path.split('/'),name=bits.pop();
      const entry=/^(?:main|index|app|cli|__main__|__init__|lib|mod|server)\.[^.]+$/.test(name);
      const auxiliary=bits.some(p=>/^(?:docs?|documentation|examples?|samples?|demos?|tutorials?|tests?|specs?|__tests__|__fixtures__|fixtures|benchmarks?|benches)$/.test(p))||
        /^(?:Markdown|Text|YAML|JSON|TOML|XML|Config|Make|Docker|CMake)$/.test(f.language);
      const links=list(f.imports).some(p=>p!==f.path&&paths.has(p));
      return (auxiliary?0:16)+(entry&&links?12:links?8:entry?6:0)+
        (/^(?:src|source|lib|app|cmd|pkg|crates|packages|internal|include)$/.test(bits[0])?1:0);
    };
    let landing=null,best=-1;for(const f of files){const rank=priority(f);if(rank>best){landing=f;best=rank;}}
    const entryKey=landing?(landing.path.includes('/')?landing.path.split('/')[0]:'.'):null,hist=w.history||{};
    const archiveCount=Math.min(5,list(hist.contributors).length)+Math.min(5,list(hist.deleted).length);
    const archiveSlots=width=>Math.max(1,Math.min(10,Math.floor((width-56)/18)+1));
    const laneStep=85,laneStart=120;
    for(const [i,k] of keys.entries()){
      const g=grouped.get(k),cols=Math.min(g.length,clamp(Math.ceil(Math.sqrt(g.length*1.25)),1,24)),rows=Math.ceil(g.length/cols);
      const w=Math.max(146,cols*75+48+(cols>=3?58:0)),h=rows*laneStep+82+(k===entryKey&&archiveCount>archiveSlots(w)?26:0);
      regions.push({id:i,key:k,files:g,cols,rows,w,h,lanes:[],squares:[],
        bio:(i+seed%6)%6,homes:[],deco:[]});}
    // Pack tall districts first. Each shelf has its own width and a single
    // west spine: unlike a rectangular grid, a large district doesn't impose
    // its dimensions on every district in the same column.
    const limit=Math.max(146,...regions.map(r=>r.w),Math.ceil(Math.sqrt(regions.reduce((v,r)=>v+(r.w+gap)*(r.h+gap),0)*1.45)));
    const shelves=[];
    for(const r of regions.slice().sort((l,r)=>r.h-l.h||r.w-l.w||l.id-r.id)){
      let row=shelves.find(q=>q.w+gap+r.w<=limit);
      if(!row){row={w:0,h:r.h,regions:[]};shelves.push(row);}
      r.c=row.regions.length;row.w+=(r.c?gap:0)+r.w;row.regions.push(r);
    }
    let bottom=margin,width=0;
    const bridges=[];
    for(const [i,row] of shelves.entries()){
      let left=margin;
      for(const r of row.regions){r.d=i;r.x=left;r.y=bottom;r.gate=r.y+43;
        if(r.c)bridges.push({x:left-gap-8,y:r.gate-4,w:gap+16,h:11,horiz:true});
        left+=r.w+gap;
      }
      if(i)bridges.push({x:margin+19,y:bottom-gap-8,w:12,h:gap+16,horiz:false});
      width=Math.max(width,row.w);bottom+=row.h+gap;
    }
    for(const r of regions){
      const district=noise(r.id,63,seed),spine=r.x+25;
      for(let row=0;row<r.rows;row++){
        const v=noise(row,44,district),bendAfter=1+v%Math.max(1,r.cols-1),lane=[];
        const count=Math.min(r.cols,r.files.length-row*r.cols),hasSquare=count>=3;
        const first=r.cols===1?Math.floor(r.w/2):61+(r.cols>=3&&row%2?29:0);
        let prevX=spine,prevY=0;
        for(let col=0;col<count;col++){
          const f=r.files[row*r.cols+col],s=hash(f.path),j=k=>noise(k,62,s);
          if(lookup.has(f.path))continue;
          const x=r.x+first+col*75+(hasSquare&&col>=bendAfter?28:0)+v%13-6+j(1)%15-7;
          const middle=r.y+laneStart+row*laneStep;
          const laneY=middle+Math.round(15*Math.sin(v%19+col*.95))+j(2)%7-3;
          const scale=Math.floor(Math.log2(1+(+f.lines||0))),wall=clamp(13+scale+j(5)%9-4,12,26);
          // Never place a tall lodge on the previous lane, even at opposite
          // extremes of two bends. The north landing is likewise always clear.
          const y=Math.max(laneY-15-j(3)%16,(row?middle-laneStep+18:r.gate)+wall+5);
          const o={x,y,r,f,s,lane,half:clamp(12+Math.floor(scale/2)+j(4)%7-3,12,21),
            wall,design:j(6),prop:j(7)%6,propSide:j(8)%2?1:-1};
          if(!lane.length)lane.push([spine,laneY]);
          else{
            // A stepped curve, halfway between plots where even wide facades
            // leave a clear turning lane. Art and import trails use these same corners.
            const cx=Math.round((x+prevX)/2);
            const span=x-prevX,steps=clamp(Math.ceil(Math.abs(laneY-prevY)/3),1,8);
            for(let k=1;k<=steps;k++){
              const xx=Math.round(prevX+span*(.21+.58*k/(steps+1))),yy=Math.round(prevY+(laneY-prevY)*k/steps);
              lane.push([xx,lane[lane.length-1][1]]);
              if(lane[lane.length-1][1]!==yy)lane.push([xx,yy]);
            }
            const cy=Math.round((prevY+laneY)/2),plant=j(9);
            if(hasSquare&&col===bendAfter){r.squares.push({x:cx,y:cy,n:v});
              r.deco.push({x:cx-5,y:cy-27,n:plant});}
            else if(span>=73&&plant%3===0)r.deco.push({x:cx,y:cy-36,n:plant});
          }
          lane.push([x,laneY]);o.join=lane.length-1;prevX=x;prevY=laneY;
          o.role=structure(f);o.art=owns(LANGUAGE_STYLES,f.language)?LANGUAGE_STYLES[f.language]:UNKNOWN_STYLE;o.keeper=costume(s);
          lookup.set(f.path,o);r.homes.push(o);objects.push(o);
        }
        if(lane.length)r.lanes.push(lane);
      }
      // Border groves and the open, unused end of a short lane. Keep crowns
      // clear of doors, the crossings, the archive and the district landmark.
      for(let j=0;j<r.w/42;j++){const v=noise(j,82,district),x=r.x+44+j*41+v%12,y=r.y+18+v%13;
        if(x<r.x+r.w-18&&Math.abs(x-r.x-110)>26&&v%3!==0)r.deco.push({x,y,n:v});}
      const last=r.lanes[r.lanes.length-1];if(last){const [x,y]=last[last.length-1];
        for(let j=0;x+60+j*32<r.x+r.w-14;j++){const v=noise(j,48,district);
          r.deco.push({x:x+57+j*32+v%6,y:y-3-v%14,n:v});}}
    }
    const ranked=(fn)=>objects.reduce((best,o)=>!best||fn(o)>fn(best)?o:best,null);
    const giant=ranked(o=>o.f.lines||0), hub=ranked(o=>list(o.f.imported_by).length);
    // Keep secondary encounters rare: at most four castle-size modules in this
    // atlas, plus the headline giant and (if distinct) the dependency hub.
    const guardians=new Set(objects.filter(o=>o.f.lines>=450).sort((p,q)=>q.f.lines-p.f.lines||
      (p.f.path<q.f.path?-1:p.f.path>q.f.path?1:0)).slice(0,4));
    if(giant)guardians.add(giant);
    if(hub&&list(hub.f.imported_by).length)guardians.add(hub);
    const cycles=new Map();for(const grp of list(w.cycles)){const g=list(grp).filter(p=>lookup.has(p));for(let i=0;i<g.length;i++)cycles.set(g[i],g[(i+1)%g.length]);}
    const start=landing?lookup.get(landing.path):null;
    const home=start?start.r:regions[0],history=w.history||{}, relics=[];
    const people=list(history.contributors).slice(0,5), dead=list(history.deleted).slice(0,5);
    if(home){
      // Ten real archive entries still fit even in a one-file village.
      // Wrap the garden behind the last street rather than dropping records.
      const slots=archiveSlots(home.w);
      [...people.map(a=>({kind:'statue',a})),...dead.map(a=>({kind:'grave',a}))].forEach((v,i)=>
        relics.push({...v,x:home.x+42+(i%slots)*18,y:home.y+home.h-16-Math.floor(i/slots)*26,r:home}));
    }
    return {seed,regions,objects,lookup,bridges,cycles,giant,hub,guardians,start,relics,
      spine:margin+25,width:width+margin*2,height:Math.max(2*margin,bottom+margin-gap)};
  }
  function shoreline(c,r,p,cam){
    function plate(y,inset,col){const x=r.x+inset,w=r.w-2*inset,h=r.h-2*inset;const sy=r.y+y+inset;
      rect(c,x+10,sy,w-20,h,col);rect(c,x+5,sy+3,w-10,h-6,col);rect(c,x+2,sy+6,w-4,h-12,col);rect(c,x,sy+10,w,h-20,col);}
    plate(6,-3,p.shade);plate(4,-2,p.cliff);plate(1,-1,p.sand);plate(0,0,p.sand);plate(-1,3,p.grass[r.bio]);
    const lo=r.x+8+Math.max(0,Math.floor((cam.x-r.x-20)/13))*13,hi=Math.min(r.x+r.w-10,cam.x+W+8);
    for(let xx=lo;xx<hi;xx+=13){const n=noise(xx,r.id);
      rect(c,xx,r.y+r.h+1,3+n%6,1,p.sand);if(n%3===0)rect(c,xx+3,r.y+r.h-2,2,4,p.cliff);}
  }
  function landAt(a,x,y){return a.regions.find(r=>x>=r.x+4&&x<r.x+r.w-4&&y>=r.y+5&&y<r.y+r.h-5);}
  const inBox=(b,x,y)=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h;
  function path(c,x,y,w,h,p){rect(c,x,y,w,h,p.pathDark);rect(c,x+1,y,w-2,h-1,p.path);rect(c,x+2,y+1,w-4,1,p.pathLight);}
  // Dense, non-walkable wilderness extends past the last district. Its
  // features live on world coordinates (not the viewport), so they stay put
  // while the camera moves. Work is bounded by the visible area, not repo size.
  function hinterland(c,a,p,cam,t){
    const x0=cam.x-28,y0=cam.y-26,x1=cam.x+W+28,y1=cam.y+H+26;
    rect(c,cam.x,cam.y,W,H,p.shade);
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
    const gx=Math.max(r.x+8,cam.x-8),gy=Math.max(r.y+5,cam.y-8),ex=Math.min(r.x+r.w-8,cam.x+W+10),ey=Math.min(r.y+r.h-7,cam.y+H+10);
    for(let yy=Math.floor(gy/8)*8;yy<ey;yy+=8)for(let xx=Math.floor(gx/8)*8;xx<ex;xx+=8){
      const n=noise(xx>>3,yy>>3,a.seed);
      const x=xx+(n&3),y=yy+(n>>>3&3);if(x<r.x+8||y<r.y+5)continue;
      const g=p.grassDark[r.bio],sway=Math.floor((Math.sin(t*2+n%17)+1)*.75);
      if(n%5===0){rect(c,x,y,2,1,g);rect(c,x+1+sway,y-2,1,3,g);rect(c,x+3,y-1,1,2,g);}
      else if(n%7===2){rect(c,x,y,2,1,g);rect(c,x+2,y+1,2,1,g);}
      else if(n%13===0){rect(c,x,y+1,1,3,g);rect(c,x-1+sway,y,3,1,r.bio===3?'#edf0dc':(n%2?'#eed8a1':'#dba383'));}
    }
    // The landing and spine join footbridges; residential lanes turn with the plots.
    path(c,r.x+19,r.y+9,12,r.h-18,p);path(c,r.x+5,r.gate-4,r.w-10,10,p);
    for(const lane of r.lanes){
      if(lane[0][1]<cam.y-40||lane[0][1]>cam.y+H+40)continue;
      // Border first, then fill: bends have one continuous worn edge, not seams.
      for(const [radius,color] of [[5,p.pathDark],[4,p.path]])for(let i=1;i<lane.length;i++){
        const [x,y]=lane[i-1],[xx,yy]=lane[i];
        if(xx<cam.x-8||x>cam.x+W+8)continue;
        rect(c,x-radius,Math.min(y,yy)-radius,xx-x+2*radius+1,Math.abs(yy-y)+2*radius+1,color);
      }
    }
    for(const o of r.homes){if(o.x<cam.x-28||o.x>cam.x+W+28||o.y<cam.y-28||o.y>cam.y+H+4)continue;
      const ly=o.lane[o.join][1];rect(c,o.x-4,o.y,9,ly-o.y,p.path);
      const n=o.s;for(let i=0;i<4;i++)rect(c,o.x-9+i*6,ly-3+noise(i,n)%6,2+(n%2),1,p.pathDark);
    }
    for(const q of r.squares){if(q.x<cam.x-24||q.x>cam.x+W+24||q.y<cam.y-32||q.y>cam.y+H+30)continue;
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
  function ambient(c,a,r,t,near,actors,night){
    const seed=noise(r.id,52,a.seed);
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
  function bridge(c,b,p,cam){
    if(b.horiz){rect(c,b.x,b.y,b.w,b.h,'#6e5548');for(let x=Math.max(b.x,Math.floor((cam.x-b.x)/4)*4+b.x);x<Math.min(b.x+b.w,cam.x+W+2);x+=4){rect(c,x,b.y+2,3,b.h-3,'#cf9b69');if((x-b.x)%16===0)rect(c,x,b.y-3,3,6,'#7a5949');}rect(c,b.x,b.y,b.w,2,'#ac8258');}
    else{rect(c,b.x,b.y,b.w,b.h,'#775e4d');for(let y=Math.max(b.y,Math.floor((cam.y-b.y)/4)*4+b.y);y<Math.min(b.y+b.h,cam.y+H+2);y+=4){rect(c,b.x+2,y,b.w-4,3,'#cc9e6c');if((y-b.y)%16===0){rect(c,b.x-1,y,3,3,p.cliff);rect(c,b.x+b.w-2,y,3,3,p.cliff);}}}}
  function chest(c,x,y,open){const edge='#6d4b43';rect(c,x-4,y-5,9,6,edge);rect(c,x-3,y-6-(open?2:0),7,3,'#e4a95f');rect(c,x-3,y-2,7,2,'#9b663e');rect(c,x-1,y-4,2,3,'#ffdc8a');}
  function portal(c,x,y,t){for(let i=0;i<16;i++){const u=i*Math.PI/8;rect(c,x+Math.cos(u)*4,y-5+Math.sin(u)*7,2,2,i%2?'#75548b':'#b28db1');}
    rect(c,x-1,y-5+Math.sin(t*3)*2,2,2,'#fff4bf');}
  function relic(c,o){const {x,y}=o, statue=o.kind==='statue';rect(c,x-5,y-1,11,3,'#79867a');rect(c,x-4,y-3,9,3,'#afaf98');
    if(statue){rect(c,x-2,y-14,5,5,'#697c78');rect(c,x-2,y-15,4,2,'#bdc0a3');rect(c,x-4,y-10,8,7,'#8da298');rect(c,x-4,y-10,2,7,'#bfbd9c');}
    else{rect(c,x-4,y-8,8,6,'#82918a');rect(c,x-3,y-10,6,3,'#a7af9c');rect(c,x-2,y-7,4,1,'#5a716b');}}
  // A guardian's palette, shape and gait are seeded by its file path.
  const GUARDIANS=[
    {name:'Cinderwing',ink:'#3e263d',shadow:'#843956',body:'#df6857',light:'#ffc66f',spark:'#fff1b1',sky:'#412b43',rows:[
      '...h.....h....','...hh...hh....','...bbi.ibbb...','..ibbbbbbbbi..','.ibhebbbhebi.','ibbbbbbbbbbi..','ibbbllbbbbbi..','..iillllbi....','...ibllllbi...','..ibbbllbbbi..','.ibbbbllbbbi..','.ibbbbiibbbi..','..ibbi..ibbi..','..hhi...ihhi..']},
    {name:'Prism moth',ink:'#302948',shadow:'#675398',body:'#a57bd6',light:'#f5a9c8',spark:'#fff3a9',sky:'#332c52',rows:[
      '.h........h.','..hh....hh..','...hi..ih...','....ibbi....','...ibbbbi...','..ieebbeei..','...ibllbi...','....ihhi....','...ibllbi...','...ibhhbi...','....ibbi....','....ihhi....','.....ii.....']},
    {name:'Tide basilisk',ink:'#193847',shadow:'#287070',body:'#4bbbaa',light:'#a1e3aa',spark:'#ffdc84',sky:'#1c424e',rows:[
      '..h...h......','..hh..hh.....','..ibbbibi....','.ibbbbbbbbi..','ibbebbbbebi..','ibbbbllllbbi.','.iiilllllbbi.','....illlbbbi.','...ibllbbbi..','..ibbllbbi...','.ibbllbbbi...','.ibbbllbbbi..','..ibbbllbbbi.','...iiibbbbbi.','......iiiiii.']}
  ];
  const guardian=o=>GUARDIANS[o.s%GUARDIANS.length];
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
  function bossQuestions(a,o,latest){
    const files=a.objects.map(h=>h.f),f=o.f,paths=files.map(r=>r.path),other=paths.filter(p=>p!==f.path);
    const folder=p=>p.split('/').slice(0,-1).join('/')||'.';
    const names=x=>list(x.symbols).map(v=>v&&v.name),exportsOf=x=>list(x.exports);
    const valid=x=>typeof x==='string'&&x.trim().length>0;
    const ordered=(seq,salt)=>[...new Set(seq)].map(v=>[noise(hash(v),salt,o.s),v])
      .sort(([a,x],[b,y])=>a-b||(x<y?-1:x>y?1:0)).map(pair=>pair[1]);
    const pool=[];
    function fact(type,prompt,answers,universe,backups=[]){
      const good=new Set(answers.filter(valid));if(!good.size)return;
      const salt=hash(type),correct=ordered(good,salt)[0];
      // A second true import, symbol, or equivalent folder is never a decoy.
      // Keep decoys in the same category, drawn only from this scanned map.
      const decoys=xs=>ordered(xs.filter(v=>valid(v)&&!good.has(v)),salt+1);
      const others=decoys(universe).slice(0,2);
      if(others.length<2)others.push(...decoys(backups).filter(v=>!others.includes(v)).slice(0,2-others.length));
      pool.push({type,prompt,good,options:others.length?ordered([correct,...others],salt+2):[]});
    }
    // A guide is not a plausible Python import. Prefer paths from actual roads
    // between comparable languages, then other files of the answer's kind.
    const family=r=>{
      if(!r)return null;
      const lang=r.language;
      if(lang==='JavaScript'||lang==='TypeScript')return 'JS/TS';
      if(lang==='C'||lang==='C++')return 'C/C++';
      return valid(lang)?lang:null;
    };
    const familyAt=p=>family(a.lookup.get(p)?.f);
    function road(field,prompt){
      const good=list(f[field]).filter(p=>p!==f.path&&a.lookup.has(p));
      if(!good.length)return;
      const kinds=new Set(good.map(familyAt).filter(Boolean));
      const origin=family(f),witnessed=new Set(),inbound=field==='imported_by';
      const compatible=other.filter(p=>kinds.has(familyAt(p)));
      for(const row of files){
        if(inbound){
          if(kinds.has(family(row))&&list(row.imports).some(p=>origin&&familyAt(p)===origin))witnessed.add(row.path);
        }else if(origin&&family(row)===origin){
          for(const p of list(row.imports))if(kinds.has(familyAt(p)))witnessed.add(p);
        }
      }
      fact(field,prompt,good,compatible.filter(p=>witnessed.has(p)),compatible);
    }
    road('imports','Which file does this one import on the map?');
    road('imported_by','Which file imports this one on the map?');
    if(exportsOf(f).some(valid))fact('export','Which name is recorded as an export here?',exportsOf(f),files.flatMap(exportsOf));
    else fact('symbol','Which declaration is recorded in this file?',names(f),files.flatMap(names));
    fact('subject','What is its latest recorded commit subject?',[latest.get(f.path)],[...latest.values()]);
    fact('folder','Which folder holds this file? (root = .)',[folder(f.path)],paths.map(folder));
    const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):null;
    fact('todos','How many TODO / FIXME markers were recorded?',[count(f.todos)],files.map(r=>count(r.todos)));
    // Tiny/legacy maps still get three different facts, never invented
    // line counts or fake options. If there is no real decoy, ask for text.
    if(pool.length<3)fact('language','What language does the atlas assign here?',[f.language],files.map(r=>r.language));
    if(pool.length<3)fact('lines','How many lines did the scan count?',[count(f.lines)],files.map(r=>count(r.lines)));
    if(pool.length<3)fact('name','What is this lodge’s file name?',[leaf(f.path)],paths.map(leaf));
    if(pool.length<3)fact('depth','How many folder levels deep is it?',[String(f.path.split('/').length-1)],paths.map(p=>String(p.split('/').length-1)));
    // Prefer questions that offer real alternatives. Lead with a dependency
    // when possible; the file seed varies the rest of the encounter.
    const priority=q=>q.options.length?0:1;
    pool.sort((x,y)=>priority(x)-priority(y)||
      Number(!['imports','imported_by'].includes(x.type))-Number(!['imports','imported_by'].includes(y.type))||
      noise(hash(x.type),1,o.s)-noise(hash(y.type),1,o.s));
    return pool.slice(0,3);
  }
  const roundPrompt=b=>'Round '+(b.round+1)+' of '+b.questions.length+'. '+b.question.prompt;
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
    const line=(str,x,y,size,col,max,bold=false)=>{c.font=(bold?'bold ':'')+size+'px monospace';c.fillStyle=col;c.fillText(str,x,y,max);};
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
        const chosen=b.phase==='wrong'&&b.selected===option,y=98+i*22;
        rect(c,147,y,213,18,chosen?g.shadow:'#344153');rect(c,148,y+1,19,16,chosen?g.sky:'#475569');
        line(String(i+1),155,y+12,9,g.spark,10,true);line(cut(option,36),171,y+12,8,paper,183);
      });
      if(!b.question.options.length)line('Write your answer in the field guide.',148,120,9,g.light,212);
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
      if(left<cam.x+3||right>cam.x+W-3||y<cam.y+3||bottom>cam.y+H-(s.tourMessage?40:3))continue;
      if(left<player.x+10&&right>player.x-9&&y-2<player.y+4&&bottom>player.y-23)continue;
      c.save();c.globalAlpha=clamp((32-distance)/18,0,1);
      rect(c,left,y,w,h,'#263d3e');
      if(voice){rect(c,left+1,y+1,w-2,h-2,'#f3dfac');rect(c,clamp(n.x,left+3,right-5),y-2,3,3,'#263d3e');}
      else rect(c,left+1,y,w-2,1,'#f4cc83');
      c.fillStyle=voice?'#3a4a40':'#fff0cb';c.textAlign='center';c.fillText(str,left+w/2,y+9);c.restore();return;
    }
  }
  // Traverse actual perpendicular streets. Across districts, trails use the same
  // footbridges as the player, including ragged rows at the edge of the atlas.
  function streets(a,from,to){
    const points=[[from.x,from.y+5]],r=from.r,dest=to.r;
    const add=(x,y)=>{const prev=points[points.length-1];if(x!==prev[0]||y!==prev[1])points.push([x,y]);};
    if(from.lane===to.lane){
      const step=from.join<=to.join?1:-1;
      for(let i=from.join;;i+=step){add(...from.lane[i]);if(i===to.join)break;}
    }else{
      for(let i=from.join;i>=0;i--)add(...from.lane[i]);
      if(r!==dest){
        add(r.x+25,r.gate);
        if(r.d!==dest.d){add(a.spine,r.gate);add(a.spine,dest.gate);}
        add(dest.x+25,dest.gate);
      }
      for(let i=0;i<=to.join;i++)add(...to.lane[i]);
    }
    add(to.x,to.y+5);return points;
  }
  function render(s,t){
    const {c,a,player,p}=s,cam={x:Math.round(a.width<W?(a.width-W)/2:clamp(player.x-W*.5,6,a.width-W+8)),y:Math.round(a.height<H?(a.height-H)/2:clamp(player.y-H*.55,-4,a.height-H+4))},near=(x,y,m=36)=>x>=cam.x-m&&x<=cam.x+W+m&&y>=cam.y-m&&y<=cam.y+H+m;
    s.cam=cam;c.setTransform(1,0,0,1,0,0);rect(c,0,0,W,H,p.sea);c.save();c.translate(-cam.x,-cam.y);
    hinterland(c,a,p,cam,t);
    const actors=[];
    for(const r of a.regions){if(r.x>cam.x+W+24||r.x+r.w<cam.x-24||r.y>cam.y+H+32||r.y+r.h<cam.y-24)continue;
      terrain(c,a,r,p,cam,t);
      if(near(r.x+110,r.y+29))actors.push({y:r.y+29,draw:()=>vista(c,r,p,t)});
      for(const q of r.squares)if(near(q.x,q.y))actors.push({y:q.y-7,draw:()=>squareFurnishing(c,q,p,t,s.theme==='night')});
      ambient(c,a,r,t,near,actors,s.theme==='night');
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
    for(const b of a.bridges)if(b.x<cam.x+W&&b.x+b.w>cam.x&&b.y<cam.y+H&&b.y+b.h>cam.y)bridge(c,b,p,cam);
    // Highlight observed import routes, never inferred connections between neighbours.
    const current=s.routeOrigin;
    if(current){c.save();c.beginPath();c.rect(cam.x,cam.y,W,H);c.clip();c.lineWidth=2;c.setLineDash([2,4]);c.lineDashOffset=-Math.floor(t*5)%6;
      c.strokeStyle=s.theme==='night'?'#cbb0ff':'#4f7580';
      if(s.routeCacheKey!==current){s.routeCacheKey=current;s.trails=list(current.f.imports).slice(0,24).map(p=>a.lookup.get(p)).filter(Boolean).map(dst=>streets(a,current,dst));}
      for(const trail of s.trails){c.beginPath();trail.forEach(([x,y],i)=>{if(i)c.lineTo(x,y);else c.moveTo(x,y);});c.stroke();}c.restore();}
    actors.push({y:player.y+.1,draw:()=>person(c,player.x,player.y,player.dir,player.walk&&Math.floor(t*7)%2)});
    actors.sort((x,y)=>x.y-y.y);for(const item of actors)item.draw();
    mapCaption(c,s,cam);
    c.restore();
    if(s.encounter&&!s.tourMessage)battle(c,s.encounter,t,s.still);
    if(s.tourMessage){const {head,body}=s.tourMessage; rect(c,8,H-38,W-16,30,'#263a3d');rect(c,8,H-38,3,30,'#ebc17c');c.textAlign='left';c.font='bold 8px monospace';c.fillStyle='#eac182';c.fillText(cut(head,58),18,H-26);c.font='9px monospace';c.fillStyle='#fff3dc';c.fillText(cut(body,62),18,H-14);}
  }
  const npcPos=o=>({x:o.x+o.half+8,y:o.y+8});
  function mapPaint(c,a,x,y,w,h,p,player){
    rect(c,x,y,w,h,p.shade);const scale=Math.min((w-6)/a.width,(h-6)/a.height),ox=x+(w-a.width*scale)/2,oy=y+(h-a.height*scale)/2;
    for(const b of a.bridges)rect(c,ox+b.x*scale,oy+b.y*scale,Math.max(1,b.w*scale),Math.max(1,b.h*scale),p.pathDark);
    for(const r of a.regions){rect(c,ox+r.x*scale,oy+r.y*scale,Math.max(1,r.w*scale),Math.max(1,r.h*scale),p.grass[r.bio]);
      if(w>200){const spacing=Math.max(1,Math.ceil(r.homes.length/100));for(let i=0;i<r.homes.length;i+=spacing){const o=r.homes[i];rect(c,ox+o.x*scale,oy+o.y*scale,Math.max(1,12*scale),Math.max(1,7*scale),p.shade);}}}
    if(player){const px=ox+player.x*scale,py=oy+player.y*scale;rect(c,px-2,py-2,5,5,'#263c3c');rect(c,px-1,py-1,3,3,'#ffe39b');}
  }
  const HISTORY_REDACTION='History names and commit subjects use best-effort redaction. Review before sharing or use --no-history.';
  function keeperNotes(a,o){
    const f=o.f, symbols=list(f.symbols).filter(v=>v&&typeof v.name==='string'&&typeof v.kind==='string'),
      outgoing=list(f.imports).filter(p=>a.lookup.has(p)), incoming=list(f.imported_by).filter(p=>a.lookup.has(p));
    const symbol=v=>v.kind+' '+v.name;
    const lines=f.lines+' '+(f.lines===1?'line':'lines');
    const size=lines+(Number.isInteger(f.bytes)&&f.bytes>=0?' · '+f.bytes+' '+(f.bytes===1?'byte':'bytes'):'');
    const todoCount=(f.todos||0)+' '+(f.todos===1?'marker':'markers');
    const exports=list(f.exports).filter(v=>typeof v==='string').slice(0,16);
    const summary=typeof f.summary==='string'&&Array.from(f.summary).length<=144?f.summary:'';
    const places={tower:'entry-point tower',library:'library',forge:'build forge',lab:'test lab',market:'API market',ruin:'archive ruin',castle:'module keep',house:'lodge'};
    const role=places[o.role]||'lodge', notes=[];
    if(summary){
      const source=f.language==='Markdown'?'heading':'note';
      notes.push('The opening '+source+' in this '+role+' reads: ‘'+summary+'’');
    }
    if(exports.length)notes.push((summary?'This file':'This '+role)+' exports '+exports.slice(0,2).join(' and ')+'.');
    else if(symbols.length)notes.push('Look inside this '+role+' for '+symbols.slice(0,2).map(symbol).join(' and ')+'.');
    const route=p=>p.length<=96?p:'…'+p.slice(-94);
    if(outgoing.length)notes.push((notes.length?'Follow the import':'From this '+role+', follow the import')+' to '+route(outgoing[0])+'.');
    if(incoming.length)notes.push('To see who imports this '+(notes.length?'file':role)+', open '+route(incoming[0])+'.');
    if(!notes.length){
      const folder=f.path.includes('/')?f.path.slice(0,f.path.lastIndexOf('/')):'the repository root';
      notes.push('This '+(f.language||'text')+' '+role+' is in '+route(folder)+'.');
      if(f.todos)notes.push('Look for '+todoCount+' in the TODO chest.');
      else notes.push('No local import trail was recorded here.');
    }
    const preview=(items,format)=>items.length?items.slice(0,2).map(format).join(' · ')+(items.length>2?' (+'+(items.length-2)+' more)':''):'None recorded';
    return {quote:notes.join(' '),size,todoCount,symbols:preview(symbols,symbol),outgoing:preview(outgoing,p=>p),incoming:preview(incoming,p=>p)};
  }
  function mount({world,theme='overworld',root,lore=null,scanNotesInHeader=false}={}){
    if(!root||!world||!world.repo||!Array.isArray(world.files))throw new TypeError('A root element and a scanned world are required.');
    const a=makeAtlas(world);theme=owns(THEMES,theme)?theme:'overworld';
    const latestSubject=new Map();
    for(const v of list(world.history&&world.history.last_changed)){
      if(v&&a.lookup.has(v.path)&&typeof v.subject==='string'&&v.subject.trim()&&[...v.subject].length<=100&&!/[\x00-\x1f\x7f]/.test(v.subject)&&!latestSubject.has(v.path))
        latestSubject.set(v.path,v.subject);
    }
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
      on(b,'pointerdown',e=>{e.preventDefault();if(!a.start||s.encounter)return;endTour();keys.add(key);b.setPointerCapture(e.pointerId);});
      const release=()=>keys.delete(key);on(b,'pointerup',release);on(b,'lostpointercapture',release);on(b,'pointercancel',release);
      on(b,'click',e=>{if(e.detail===0&&a.start){move(key,9);refreshPosition();paint();}});
    }
    left.append(pad);
    const side=el('aside','rq-guide'),tabs=el('div','rq-tabs'),content=el('div','rq-content'),live=el('div','rq-sr');live.setAttribute('role','status');live.setAttribute('aria-live','polite');
    let tab='Field guide';const tabBtns=new Map();
    for(const label of ['Field guide','Quests','Search']){const b=btn(label,()=>switchTab(label));b.setAttribute('aria-pressed',String(label===tab));tabs.append(b);tabBtns.set(label,b);}
    side.append(tabs,content);grid.append(left,side);shell.append(grid,live);
    const foot=el('footer','rq-foot'),footnote=el('small','',a.objects.length+' mapped files · '+a.regions.length+' districts');
    const swatch=el('select','rq-select');swatch.setAttribute('aria-label','Atlas palette');
    for(const key of Object.keys(THEMES)){const op=el('option','',key[0].toUpperCase()+key.slice(1));op.value=key;swatch.append(op);}swatch.value=theme;
    const shareBtn=btn('Save share card ↓',downloadCard,'rq-textbtn');foot.append(footnote,swatch,shareBtn);shell.append(foot);
    const start=a.start||{x:0,y:0};const player={x:start.x,y:start.y+16,dir:'down',walk:false};
    const s={a,player,c:canvas.getContext('2d'),p:pal(theme),theme,cam:{x:0,y:0},routeOrigin:null,hintObj:null,chests:new Set(),beaten:new Set(),encounter:null,still:!!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches),tourMessage:null};
    let inspected=null,currentRegion=null,nearObj=null,nearRelic=null,view='welcome',selection=null,last=0,clock=0,raf=0,dead=false,touring=false,savedTour=null,lastPlace='',panelVersion=0;
    let completed=false,query='';const visited=new Set(),talked=new Set(),read=new Set(),routes=new Set(),extraQuest=new Set();
    const qs=[];
    function quest(id,label,desc,path,done){if(path&&a.lookup.has(path))qs.push({id,label,desc,path,done});}
    if(a.start){
      const f=a.start.f.path,bossPath=a.giant.f.path, hubPath=a.hub.f.path;
      quest('start','Sign the guestbook','Inspect the entry lodge at '+f+'.',f,()=>visited.has(f));
      quest('talk','Meet the keeper','Speak to the file keeper at '+f+'.',f,()=>talked.has(f));
      quest('ledger','Read the ledger','Read the dependency ledger for '+hubPath+'.',hubPath,()=>read.has(hubPath));
      quest('boss','Break the guardian’s seal','Answer the guardian of '+bossPath+'.',bossPath,()=>s.beaten.has(bossPath));
      const n=Math.min(3,a.objects.length);
      quest('survey','Chart the district','Visit '+n+' distinct file '+(n===1?'lodge.':'lodges.'),f,()=>visited.size>=n);
      const edge=a.objects.find(o=>list(o.f.imports).some(p=>a.lookup.has(p)));
      if(edge)quest('route','Trace a dependency','Follow an import from '+edge.f.path+'.',edge.f.path,()=>routes.has(edge.f.path));
      const chestObj=a.objects.find(o=>o.f.todos>0);if(chestObj)quest('chest','Unlock the field cache','Find the TODO cache at '+chestObj.f.path+'.',chestObj.f.path,()=>s.chests.has(chestObj.f.path));
      const cycle=[...a.cycles.keys()][0];if(cycle)quest('cycle','Close the circle','Use the circular-import portal at '+cycle+'.',cycle,()=>extraQuest.has('cycle:'+cycle));
      for(const [i,q] of list(lore&&lore.quests).slice(0,8).entries())if(q&&typeof q.title==='string'&&q.title.length<=120&&a.lookup.has(q.path))quest('lore'+i,q.title,'Visit '+q.path+'.',q.path,()=>q.title==='Find the chest at '+q.path?s.chests.has(q.path):visited.has(q.path));
    }
    const say=t=>{live.textContent=t;};
    function syncScore(keepView=false){const won=qs.filter(q=>q.done()).length;score.textContent=won*25+' XP  ·  '+won+'/'+qs.length+' quests';if(!completed&&won&&won===qs.length){completed=true;if(!keepView)view='complete';tab='Field guide';setTabs();say('Atlas complete. Save your share card.');return true;}return false;}
    function setTabs(){for(const [k,b] of tabBtns)b.setAttribute('aria-pressed',String(k===tab));}
    function switchTab(t){if(touring)endTour();if(s.encounter){s.encounter=null;view='file';paint();}tab=t;setTabs();panel();if(t==='Search'){const input=content.querySelector('input');if(input)input.focus();}}
    function heading(k,h,text){if(k)content.append(el('div','rq-kicker',k));content.append(el('h3','',h));if(text)content.append(el('p','rq-copy',text));}
    function action(label,callback,secondary=false){const b=btn(label,callback,secondary?'rq-rowbtn':'rq-primary');content.append(b);return b;}
    function facts(pairs){const dl=el('dl','rq-facts');for(const [k,v] of pairs){dl.append(el('dt','',k),el('dd','',v));}content.append(dl);}
    function inspectFile(o,mode='file'){if(!o)return;s.encounter=null;visited.add(o.f.path);s.routeOrigin=o;inspected=o;selection=o;view=mode;tab='Field guide';setTabs();syncScore();panel();}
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
      if(scanNotesInHeader)return; // Fresh browser scans put the same facts above the canvas.
      const scope=el('div','rq-scan'),total=Number.isInteger(world.repo.total_files)?world.repo.total_files:a.objects.length;
      const partial=world.repo.truncated||total>a.objects.length;
      scope.append(el('strong','',a.objects.length+' of '+total+' eligible files'+(partial?' · partial scan':'')));
      const warnings=list(world.warnings);
      if(partial)scope.append(el('p','','Files outside this scan and their dependency links are not mapped.'));
      for(const w of warnings)if(!world.history||w!==HISTORY_REDACTION)scope.append(el('p','',String(w)));
      if(world.history){
        const info=el('details','rq-history-info');
        info.append(el('summary','','ⓘ History & privacy'),el('p','',HISTORY_REDACTION));
        scope.append(info);
      }else scope.append(el('p','','History not included in this scan.'));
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
      if(view==='npc'){const notes=keeperNotes(a,o),extra=lore&&lore.npc&&owns(lore.npc,path)?lore.npc[path]:null;
        heading('KEEPER’S DIALOGUE','Keeper of '+leaf(path),path);
        content.append(el('blockquote','rq-dialogue','“'+notes.quote+'”'));
        const ledger=el('dl','rq-keeper-ledger');
        const pairs=[['Recorded size',(f.language||'Text')+' · '+notes.size],['Symbols recorded',notes.symbols],
          ['Imports on this map',notes.outgoing],['Imported by on this map',notes.incoming],['TODO / FIXME',notes.todoCount]];
        if(latestSubject.has(path))pairs.push(['Latest recorded commit for this path',latestSubject.get(path)]);
        for(const [label,value] of pairs)ledger.append(el('dt','',label),el('dd','',value));
        content.append(ledger);
        if(typeof extra==='string'&&extra.length<=320)content.append(el('p','rq-copy',extra));action('Back to file',back,true);return;}
      if(view==='ledger'){heading('DEPENDENCY LEDGER',leaf(path),path);for(const [key,label] of [['imports','Imports →'],['imported_by','Imported by ←']]){
        const arr=list(f[key]).filter(p=>a.lookup.has(p));content.append(el('h4','',label+' '+arr.length));if(!arr.length)content.append(el('p','rq-muted','None recorded.'));for(const p of arr){action(p,()=>follow(o,p,key),true);}}
        action('Back to file',back,true);return;}
      if(view==='boss'&&s.encounter){const b=s.encounter,won=s.beaten.has(path);
        heading('GUARDIAN ENCOUNTER',won?'Victory · '+guardian(o).name:guardian(o).name,path);
        if(won){
          content.append(el('p','rq-dialogue',b.phase==='cleared'?'The guardian recognises your seal.':'The shield opens. '+(b.xp?'Quest complete: +'+b.xp+' XP.':'This seal is now recorded.')));
          if(b.phase==='victory')facts(b.answers.map((answer,i)=>['Rune '+(i+1),answer]));
          if(completed)action('Save completion card ↓',downloadCard,true);
          const next=action(completed?'View completed atlas':'Back to file',()=>{if(s.encounter!==b)return;s.encounter=null;view=completed?'complete':'file';panel();paint();canvas.focus();});
          next.dataset.rqAction='boss-continue';next.focus({preventScroll:true});return;
        }
        const q=b.question,born=panelVersion;
        content.append(el('div','rq-kicker','RUNE '+(b.round+1)+' OF '+b.questions.length),el('p','rq-dialogue',q.prompt));
        if(b.phase==='wrong')content.append(el('p','rq-copy','The shield held. Check the file facts and try again.'));
        if(b.phase==='hit')content.append(el('p','rq-copy','Rune broken: '+b.answers[b.answers.length-1]+'.'));
        const group=el('div');
        if(q.options.length){group.setAttribute('role','group');group.setAttribute('aria-label',roundPrompt(b));content.append(group);}
        const buttons=q.options.map(answer=>{
          const button=btn(answer,()=>{if(panelVersion===born)answerBoss(b,answer,q);},'rq-rowbtn');
          button.dataset.rqAction='boss-answer';button.dataset.rqAnswer=answer;group.append(button);return button;});
        let target=buttons[Math.max(0,q.options.indexOf(b.selected))];
        if(!q.options.length){
          const input=el('input','rq-search');input.type='text';input.dataset.rqAction='boss-input';
          input.setAttribute('aria-label',q.prompt);input.setAttribute('placeholder','Write a recorded answer');
          const submit=()=>{if(panelVersion===born&&input.value&&input.value.trim())answerBoss(b,input.value,q);};
          input.addEventListener('keydown',e=>{
            if(e.key==='Enter'){e.preventDefault();if(!e.repeat)submit();}
            if(e.key==='Escape'){e.preventDefault();leaveBoss(b);}
          });
          content.append(input);action('Check answer',submit).dataset.rqAction='boss-submit';target=input;
        }
        action('Read file facts',()=>{if(panelVersion===born)leaveBoss(b);},true);
        target.focus({preventScroll:true});return;
      }
      if(view==='chest'){heading('FIELD CACHE','TODO chest',path);facts([['TODO / FIXME markers',String(f.todos)]]);content.append(el('p','rq-copy','The scan counts markers. Their comment text is not copied into the chest.'));action('Back to file',back,true);return;}
      heading('FILE LODGE  /  '+BIOMES[o.r.bio].toUpperCase(),leaf(path),path);
      facts([['Language',f.language||'Text'],['Lines',String(f.lines)],['Imports / used by',list(f.imports).length+' / '+list(f.imported_by).length],['TODO markers',String(f.todos||0)]]);
      action('Talk to keeper',()=>{talked.add(path);view='npc';syncScore();panel();});
      action('Read dependency ledger →',()=>{read.add(path);view='ledger';syncScore();panel();},true);
      if(a.guardians.has(o)){const challenge=action(s.beaten.has(path)?'Visit the warden':'Challenge the warden',()=>{if(inspected===o&&view==='file'&&tab==='Field guide')openBoss(o);},true);challenge.dataset.rqAction='boss-challenge';}
      if(f.todos)action(s.chests.has(path)?'Inspect opened cache':'Open TODO chest',()=>{s.chests.add(path);view='chest';syncScore();panel();},true);
      if(a.cycles.has(path))action('Enter cycle portal →',()=>{extraQuest.add('cycle:'+path);fastTravel(a.cycles.get(path));syncScore();panel();},true);
      if(a.relics.length)action('Visit archive garden →',()=>{const r=a.relics[0];player.x=r.x;player.y=r.y+4;refreshPosition();view='relic';selection=r;panel();paint();},true);
    }
    function openBoss(o){
      if(touring)endTour();keys.clear();player.walk=false;visited.add(o.f.path);
      s.routeOrigin=o;inspected=o;selection=o;view='boss';tab='Field guide';setTabs();syncScore(true);
      const questions=bossQuestions(a,o,latestSubject),cleared=s.beaten.has(o.f.path);
      const round=cleared?questions.length-1:0;
      s.encounter={o,questions,question:questions[round],round,answered:cleared?questions.length:0,answers:[],
        phase:cleared?'cleared':'question',attempts:0,selected:null,effectAt:clock,xp:0};
      say(guardian(o).name+' guards '+o.f.path+'. '+(cleared?'This seal is already open.':roundPrompt(s.encounter)));panel();paint();
    }
    function leaveBoss(b){if(s.encounter!==b)return;s.encounter=null;view='file';panel();paint();canvas.focus();}
    function answerBoss(b,answer,q=b.question){
      if(dead||s.encounter!==b||b.question!==q||s.beaten.has(b.o.f.path)||typeof answer!=='string'||
          (q.options.length&&!q.options.includes(answer)))return;
      b.attempts++;b.selected=answer;b.effectAt=clock;
      const accepted=!q.options.length&&!q.good.has(answer)?answer.trim():answer;
      if(q.good.has(accepted)){
        b.answers.push(accepted);b.answered++;
        if(b.answered===b.questions.length){
          const before=qs.filter(q=>q.done()).length;s.beaten.add(b.o.f.path);b.phase='victory';
          b.xp=(qs.filter(q=>q.done()).length-before)*25;syncScore(true);
          say('Victory. '+guardian(b.o).name+' yields the seal.'+(b.xp?' '+b.xp+' XP.':''));
        }else{
          b.round++;b.question=b.questions[b.round];b.phase='hit';b.selected=null;
          say('Rune broken. '+roundPrompt(b));
        }
      }else{b.phase='wrong';say('The shield held on attempt '+b.attempts+'. Try another answer. '+roundPrompt(b));}
      panel();paint();
    }
    function stand(o,dy=14){player.x=o.x;player.y=o.y+dy;player.dir='up';player.walk=false;}
    function canWalk(x,y){const r=landAt(a,x,y);if(!r&&!a.bridges.some(b=>inBox(b,x,y)))return false;
      if(r&&r.homes.some(o=>Math.abs(x-o.x)<o.half+1&&y>o.y-o.wall+2&&y<o.y+3))return false;return true;}
    function move(d,dist){if(s.encounter)return;const dx=d==='left'?-1:d==='right'?1:0,dy=d==='up'?-1:d==='down'?1:0;player.dir=d;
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
    function nearAction(o){const path=o.f.path,hasBoss=a.guardians.has(o);
      const spots=[['npc',npcPos(o)],['chest',o.f.todos&&{x:o.x+o.half-2,y:o.y+6}],
        ['portal',a.cycles.has(path)&&{x:o.x-o.half+1,y:o.y+9}],['boss',hasBoss&&{x:o.x-o.half-9,y:o.y+4}]];
      let m=8,kind='file';for(const [k,z] of spots)if(z){const d=Math.hypot(z.x-player.x,z.y-player.y);if(d<m){m=d;kind=k;}}return kind;}
    function interact(){if(!a.start||s.encounter)return;if(touring)endTour();refreshPosition();if(nearRelic){view='relic';selection=nearRelic;tab='Field guide';setTabs();panel();return;}if(nearObj){const o=nearObj,path=o.f.path,kind=nearAction(o);
      if(kind==='npc')talked.add(path);if(kind==='chest')s.chests.add(path);
      if(kind==='portal'){extraQuest.add('cycle:'+path);fastTravel(a.cycles.get(path));return;}
      if(kind==='boss'){openBoss(o);return;}inspectFile(o,kind);}}
    const dirs={ArrowUp:'up',w:'up',ArrowLeft:'left',a:'left',ArrowDown:'down',s:'down',ArrowRight:'right',d:'right'};
    on(window,'keydown',e=>{if(!shell.contains(e.target)&&!(e.target===document.body&&document.getElementById('game')===root))return;if(e.ctrlKey||e.metaKey||e.altKey||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;const k=e.key.length===1?e.key.toLowerCase():e.key;
      if(s.encounter){if(k==='Escape'){e.preventDefault();leaveBoss(s.encounter);}
        else if(/^[1-3]$/.test(k)){e.preventDefault();if(!e.repeat)answerBoss(s.encounter,s.encounter.question.options[Number(k)-1]);}
        else if(owns(dirs,k)||k==='e')e.preventDefault();return;}
      if(owns(dirs,k)){e.preventDefault();if(!a.start)return;if(touring)endTour();keys.add(dirs[k]);}
      else if(k==='e'){e.preventDefault();interact();}else if(k==='/'){e.preventDefault();switchTab('Search');}});
    on(window,'keyup',e=>{const k=e.key.length===1?e.key.toLowerCase():e.key;if(owns(dirs,k))keys.delete(dirs[k]);});
    on(window,'blur',()=>keys.clear());on(shell,'focusout',e=>{if(!shell.contains(e.relatedTarget))keys.clear();});
    on(canvas,'pointerdown',e=>{canvas.focus({preventScroll:true});const b=canvas.getBoundingClientRect();if(!b.width)return;
      const sx=(e.clientX-b.left)*W/b.width,sy=(e.clientY-b.top)*H/b.height;
      if(s.encounter){const index=Math.floor((sy-98)/22);
        if(sx>=147&&sx<360&&index>=0&&index<3&&sy-(98+22*index)<18)answerBoss(s.encounter,s.encounter.question.options[index]);return;}
      const x=sx+s.cam.x,y=sy+s.cam.y;
      const rel=a.relics.find(o=>Math.abs(x-o.x)<9&&y>o.y-19&&y<o.y+6);if(rel){player.x=rel.x;player.y=rel.y+4;selection=rel;view='relic';tab='Field guide';refreshPosition();setTabs();panel();paint();return;}
      const r=landAt(a,x,y);if(!r)return;
      const guard=r.homes.find(o=>a.guardians.has(o)&&Math.abs(x-o.x+o.half+9)<13&&y>=o.y-19&&y<=o.y+6);
      if(guard){stand(guard);refreshPosition();openBoss(guard);return;}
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
        const symbol=list(o.f.symbols)[0];s.tourMessage={head:'03  /  KEEPER · '+(symbol?symbol.name:leaf(o.f.path)),body:keeperNotes(a,o).quote};}
      if(phase===3){player.x=o.x-(10-t)*7;player.y=o.y+17;player.dir='right';player.walk=true;s.routeOrigin=entry;s.tourMessage={head:'04  /  WAYFINDER · '+title(o.r.key),body:'Destination: '+o.f.path};}
      if(phase===4){player.x=o.x-o.half-9+Math.max(3,(12-t)*12);player.y=o.y+17;player.dir='left';player.walk=t<11.7;
        s.tourMessage={head:'05  /  '+guardian(o).name.toUpperCase()+' · '+leaf(o.f.path),body:'Largest lodge by line count: '+o.f.lines+' lines.'};}
      clock=t;refreshPosition();s.hintObj=o;paint();return canvas;
    }
    function captureFrameAt(elapsed=0){
      const out=el('canvas');out.width=W;out.height=H;
      const t=(s.encounter?s.encounter.effectAt:0)+clamp(Number(elapsed)||0,0,60);
      render({...s,c:out.getContext('2d')},t);return out;
    }
    function exportCard(){
      const out=el('canvas');out.width=960;out.height=540;const c=out.getContext('2d');c.imageSmoothingEnabled=false;
      rect(c,0,0,960,540,'#1c3134');rect(c,17,17,926,506,'#809991');rect(c,19,19,922,502,'#21393b');rect(c,28,28,904,484,'#21393b');
      c.fillStyle='#dfbf84';c.font='bold 15px monospace';c.fillText('R E P O Q U E S T     /     F I E L D   A T L A S',48,62);
      c.fillStyle='#fff0d2';c.font='bold 37px Georgia, serif';c.fillText(cut(world.repo.name||'Untitled repository',39),48,116,854);
      rect(c,48,143,553,301,'#c8b38d');
      const postcard=el('canvas');postcard.width=W;postcard.height=H;
      const scene={...s,c:postcard.getContext('2d'),tourMessage:null,speaking:null,hintObj:null,encounter:null};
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
    const api={canvas,destroy,setTheme,exportCard,captureFrameAt,seekTour,flythrough:seekTour,endTour,fastTravel,
      getState:()=>({theme:s.theme,path:inspected?inspected.f.path:null,region:currentRegion?currentRegion.key:null,position:{x:player.x,y:player.y,direction:player.dir},
        boss:s.encounter?{path:s.encounter.o.f.path,kind:guardian(s.encounter.o).name,phase:s.encounter.phase,attempts:s.encounter.attempts,
          round:s.encounter.round+1,totalRounds:s.encounter.questions.length,answered:s.encounter.answered,
          questionType:s.encounter.question.type,inputMode:s.encounter.question.options.length?'choice':'text',
          hit:s.encounter.phase==='victory'||s.encounter.phase==='hit',cleared:s.beaten.has(s.encounter.o.f.path),xpAwarded:s.encounter.xp}:null,
        filesVisited:visited.size,quests:qs.length,questsDone:qs.filter(q=>q.done()).length,xp:qs.filter(q=>q.done()).length*25,completed})};
    syncScore();refreshPosition();panel();paint();raf=requestAnimationFrame(tick);return api;
  }
  window.RepoQuest=Object.freeze({mount});
})();

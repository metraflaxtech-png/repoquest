// Bind one mapped world to its canvas, accessible controls and quest journal.
import { BIOMES, H, THEMES, W, btn, canvasText, clamp, cut, el, leaf, list, owns, pal, rect, replace, title } from './shared.mjs';
import { inBox, landAt, makeAtlas, npcPos, walkingPath } from './layout.mjs';
import { bossQuestions, guardian, roundPrompt } from './guardians.mjs';
import { largeLodge } from './styles.mjs';
import { observedLines, HISTORY_REDACTION, keeperNotes } from './dialogue.mjs';
import { mapPaint, render } from './render.mjs';
import { journal, publicSource, soundscape } from './expedition.mjs';

// Shared by the hosted atlas and downloaded worlds. Store only a dismissal flag,
// never a repository name; a blocked store must not prevent offline play.
const welcomeKey='repoquest:walking-tips:1';
let welcomeSeen=false;
function readWelcome(){
  if(welcomeSeen)return true;
  for(const store of ['localStorage','sessionStorage']){
    try{if(window[store].getItem(welcomeKey)==='1')return true;}catch{}
  }
  return false;
}
function saveWelcome(){
  welcomeSeen=true;
  for(const store of ['localStorage','sessionStorage']){
    try{window[store].setItem(welcomeKey,'1');return;}catch{}
  }
}

function biomeName(r){return r.bio===0&&r.landscape?.name?r.landscape.name+' '+BIOMES[r.bio]:BIOMES[r.bio];}
function tourChallenges(a,world){
  const latestSubject=new Map();
  for(const v of list(world.history&&world.history.last_changed)){
    if(v&&a.lookup.has(v.path)&&typeof v.subject==='string'&&v.subject.trim()&&[...v.subject].length<=100&&!/[\x00-\x1f\x7f]/.test(v.subject)&&!latestSubject.has(v.path))
      latestSubject.set(v.path,v.subject);
  }
  // Only wardens with an honest four-way challenge appear on this map.
  const challenges=new Map();
  for(const o of a.guardians){
    const rows=bossQuestions(a,o,latestSubject);
    if(rows.length)challenges.set(o.f.path,rows);else a.guardians.delete(o);
  }
  return {latestSubject,challenges};
}
// One set of camera poses drives the live game, exports and the worker postcard.
function tourPose(s,seconds){
  const {a,player}=s;
  const t=((Number(seconds)||0)%12+12)%12,entry=a.start,giant=a.giant,route=list(entry.f.imports).map(p=>a.lookup.get(p)).find(Boolean)||a.objects.find(o=>o.r!==entry.r)||a.hub;
  const finale=a.guardians.has(giant)?giant:[...a.guardians][0]||giant;
  const phase=t<3?0:t<5?1:t<7.5?2:t<10?3:4;
  const o=phase<3?entry:phase===3?route:finale;s.speaking=phase===2?o:null;const n=npcPos(o);s.tourMessage=null;player.walk=false;s.routeOrigin=null;
  if(phase===0){player.x=o.x+Math.min(44,Math.max(0,o.x-o.r.x-24))*(1-t/3);player.y=o.y+17;player.dir='left';player.walk=true;s.tourMessage={head:'01  /  ARRIVAL · '+title(o.r.key),body:'Walk the main street to '+leaf(o.f.path)};}
  if(phase===1){Object.assign(player,{x:o.x,y:o.y+14,dir:'up',walk:false});s.tourMessage={head:'02  /  FILE LODGE · '+o.f.path,body:(o.f.language||'Text')+'  /  '+observedLines(o.f)+'  /  '+list(o.f.imports).length+' resolved imports'};}
  if(phase===2){player.x=Math.min(n.x-5,o.x+(t-5)*21);player.y=o.y+16;player.dir='right';player.walk=player.x<n.x-5;
    const symbol=list(o.f.symbols)[0];s.tourMessage={head:'03  /  KEEPER · '+(symbol?symbol.name:leaf(o.f.path)),body:keeperNotes(a,o).tourQuote};}
  if(phase===3){player.x=o.x-(10-t)*7;player.y=o.y+17;player.dir='right';player.walk=true;s.routeOrigin=entry;s.tourMessage={head:'04  /  WAYFINDER · '+title(o.r.key),body:'Destination: '+o.f.path};}
  if(phase===4){player.x=o.x-o.half-9+Math.max(3,(12-t)*12);player.y=o.y+17;player.dir='left';player.walk=t<11.7;
    const count=o.f.lines+' '+(o.f.lines===1?'line':'lines');
    s.tourMessage={head:'05  /  '+(a.guardians.has(o)?guardian(o).name.toUpperCase():'FILE LODGE')+' · '+leaf(o.f.path),
      body:o.f.scanned_bytes!=null?'Partial scan: '+count+' in the recorded prefix.':(o===giant&&!largeLodge(o.f)?'Largest lodge by recorded lines: ':'Recorded size: ')+count+'.'};}
  return {t,o};
}
function tourRenderer({world,theme='overworld',canvas}){
  const a=makeAtlas(world);tourChallenges(a,world);
  const start=a.start||{x:0,y:0},player={x:start.x,y:start.y+16,dir:'down',walk:false};
  const s={a,player,c:canvas.getContext('2d'),p:pal(theme),theme,cam:{x:0,y:0},routeOrigin:null,
    hintObj:null,chests:new Set(),beaten:new Set(),encounter:null,still:false,tourMessage:null};
  if(!s.c)throw Error('Canvas unavailable');
  return (seconds,still=false,palette=theme)=>{
    if(s.theme!==palette&&owns(THEMES,palette)){s.theme=palette;s.p=pal(palette);}
    s.still=still;
    const pose=a.start?tourPose(s,seconds):{o:null,t:0};
    s.hintObj=pose.o;render(s,pose.t);return canvas;
  };
}
function mount({world,theme='overworld',root,lore=null,scanNotesInHeader=false,deferInitialPaint=false}={}){
  if(!root||!world||!world.repo||!Array.isArray(world.files))throw new TypeError('A root element and a scanned world are required.');
  const source=publicSource(world.repo);
  const a=makeAtlas(world);theme=owns(THEMES,theme)?theme:'overworld';
  const {latestSubject,challenges}=tourChallenges(a,world);
  const shell=el('section','rq');shell.dataset.theme=theme;shell.setAttribute('aria-label','RepoQuest playable atlas');replace(root,shell);
  const top=el('header','rq-top'),brand=el('div','rq-brand'),mark=el('span','rq-seal','✦'),nameplate=el('div'),eyebrow=el('div','rq-kicker','REPOQUEST  /  FIELD ATLAS'),name=el('h2','rq-name',world.repo.name||'Untitled repository');
  nameplate.append(eyebrow,name);brand.append(mark,nameplate);const score=el('div','rq-score');top.append(brand,score);shell.append(top);
  const listeners=[];
  function on(target,type,fn,opts){target.addEventListener(type,fn,opts);listeners.push(()=>target.removeEventListener(type,fn,opts));}
  const grid=el('div','rq-grid'),left=el('div','rq-main'),stage=el('div','rq-stage'),canvas=el('canvas','rq-scene');
  canvas.width=W;canvas.height=H;canvas.tabIndex=0;canvas.setAttribute('aria-label','Playable map. Use arrow keys, WASD, or tap the ground to move. E to inspect, slash to search. Meet keepers and defeat guardians in the field guide.');
  const regionLabel=el('div','rq-region'),regionEye=el('small',null,'CURRENT DISTRICT'),regionText=el('span');regionLabel.append(regionEye,regionText);
  const mini=el('canvas','rq-mini');mini.width=72;mini.height=48;
  const mapButton=btn('',e=>chooseDistrict(e),'rq-map-button');mapButton.setAttribute('aria-label','District map: choose a destination');
  mini.setAttribute('aria-hidden','true');mapButton.append(mini);
  // Put the HUD outside the drawing surface: even at a map edge the player's
  // sprite, paths, and tap destinations stay unobstructed.
  const mapbar=el('div','rq-mapbar');mapbar.append(regionLabel,mapButton);stage.append(canvas);left.append(mapbar,stage);
  const tip='Use arrow keys or tap the ground to move. Talk to keepers and defeat guardians.';
  const hint=el('div','rq-start-hint'),tipBody=el('div'),dismiss=btn('Got it',()=>closeWelcome(true),'rq-dismiss');
  tipBody.append(el('strong','','First steps'),el('span','',tip));dismiss.setAttribute('aria-label','Dismiss first steps');
  hint.hidden=true;hint.append(tipBody,dismiss);top.append(hint);
  let tipDone=!a.start||readWelcome(),tipVisible=false,tipLast=null,remaining=5000,tipObserver=null;
  // The homepage mounts a world for its decorative tour. Don't use up a
  // first visit during that tour, in a hidden tab, or below the viewport.
  if(!tipDone&&window.IntersectionObserver){
    tipObserver=new window.IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.target===top){tipVisible=entry.isIntersecting;if(!tipVisible)tipLast=null;}
    });tipObserver.observe(top);
  }
  if(!tipDone&&document.addEventListener)on(document,'visibilitychange',()=>{tipLast=null;});
  function closeWelcome(restoreFocus=false){
    tipDone=true;hint.hidden=true;saveWelcome();tipObserver?.disconnect();
    if(restoreFocus)canvas.focus({preventScroll:true});
  }
  function headerOnScreen(){
    if(tipObserver)return tipVisible;
    if(!top.getBoundingClientRect)return true;
    const b=top.getBoundingClientRect();
    return b.width>0&&b.height>0&&b.bottom>0&&b.top<window.innerHeight;
  }
  function welcomeFrame(ts){
    if(tipDone)return;
    if(document.hidden||touring||!headerOnScreen()){tipLast=null;return;}
    if(hint.hidden){
      if(readWelcome()){tipDone=true;tipObserver?.disconnect();return;}
      hint.hidden=false;say(tip);
    }
    if(tipLast!==null&&document.activeElement!==dismiss)remaining-=ts-tipLast;
    tipLast=ts;
    if(remaining<=0&&document.activeElement!==dismiss)closeWelcome();
  }
  const controls=el('div','rq-controls'),keyhint=el('span','rq-keys','WASD / ↑↓←→  Walk'), inspect=btn('Inspect  [E]',interact,'rq-action'),maphint=el('span','rq-where','');
  const audio=soundscape(),speaker=btn('Sound off',async()=>{
    speaker.disabled=true;const enabled=await audio.toggle();speaker.disabled=false;
    if(dead){audio.stop();return;}speaker.textContent=enabled?'Sound on':'Sound off';speaker.setAttribute('aria-pressed',String(enabled));
  },'rq-action');speaker.setAttribute('aria-label','Game sound');speaker.setAttribute('aria-pressed','false');
  controls.append(keyhint,inspect,speaker,maphint);left.append(controls);
  const pad=el('div','rq-pad');pad.setAttribute('aria-label','Walking controls');
  const keys=new Set();
  for(const [key,letter,ar] of [['up','↑','north'],['left','←','west'],['down','↓','south'],['right','→','east']]){
    const b=btn(letter,()=>{},'rq-pad-'+key);b.setAttribute('aria-label','Walk '+ar);pad.append(b);
    on(b,'pointerdown',e=>{e.preventDefault();if(!a.start||s.encounter)return;endTour();walkQueue=[];move(key,3);refreshPosition();paint();keys.add(key);b.setPointerCapture(e.pointerId);});
    const release=()=>keys.delete(key);on(b,'pointerup',release);on(b,'lostpointercapture',release);on(b,'pointercancel',release);
    on(b,'click',e=>{if(e.detail===0&&a.start&&!s.encounter){endTour();walkQueue=[];move(key,9);refreshPosition();paint();}});
  }
  const stick=el('div','rq-stick'),nub=el('span','rq-stick-nub');
  stick.setAttribute('aria-hidden','true');stick.append(nub);pad.append(stick);
  let stickPointer=null,stickKey=null;
  function steer(e){if(e.pointerId!==stickPointer)return;
    const b=stick.getBoundingClientRect(),dx=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2;
    const radius=b.width*.31,len=Math.hypot(dx,dy),scale=Math.min(1,radius/(len||1));
    nub.style.transform='translate('+Math.round(dx*scale)+'px,'+Math.round(dy*scale)+'px)';
    if(stickKey)keys.delete(stickKey);
    stickKey=len<b.width*.12?null:Math.abs(dx)>Math.abs(dy)?(dx<0?'left':'right'):(dy<0?'up':'down');
    if(stickKey)keys.add(stickKey);
  }
  function releaseStick(){if(stickKey)keys.delete(stickKey);stickKey=null;stickPointer=null;nub.style.transform='';}
  on(stick,'pointerdown',e=>{if(stickPointer!==null||!a.start||s.encounter)return;e.preventDefault();endTour();
    walkQueue=[];stickPointer=e.pointerId;stick.setPointerCapture(e.pointerId);steer(e);});
  on(stick,'pointermove',steer);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])on(stick,event,e=>{if(e.pointerId===stickPointer)releaseStick();});
  left.append(pad);
  const side=el('aside','rq-guide'),tabs=el('div','rq-tabs'),content=el('div','rq-content'),live=el('div','rq-sr');live.setAttribute('role','status');live.setAttribute('aria-live','polite');
  let tab='Field guide';const tabBtns=new Map();
  for(const label of ['Field guide','Quests','Search']){const b=btn(label,()=>switchTab(label));b.setAttribute('aria-pressed',String(label===tab));tabs.append(b);tabBtns.set(label,b);}
  side.append(tabs,content);grid.append(left,side);shell.append(grid,live);
  const foot=el('footer','rq-foot'),footnote=el('small','',a.objects.length+' mapped files · '+a.regions.length+' districts');
  const swatch=el('select','rq-select');swatch.setAttribute('aria-label','Atlas palette');
  for(const key of Object.keys(THEMES)){const op=el('option','',key[0].toUpperCase()+key.slice(1));op.value=key;swatch.append(op);}swatch.value=theme;
  const shareBtn=btn('Save share card ↓',downloadCard,'rq-textbtn');foot.append(footnote,swatch);
  function addCopy(container,label,url){
    let manual=null;
    const copy=btn(label,async()=>{
      try{await navigator.clipboard.writeText(url);live.textContent='Link copied.';copy.textContent='Link copied';}
      catch{
        if(!manual){manual=el('input','rq-share-url');manual.readOnly=true;manual.setAttribute('aria-label','Link to copy');container.append(manual);}
        manual.value=url;manual.focus();manual.select();live.textContent='Select and copy this link.';
      }
    },'rq-textbtn');
    container.append(copy);
  }
  if(source)addCopy(foot,'Copy link',source.share);
  foot.append(shareBtn);shell.append(foot);
  const start=a.start||{x:0,y:0};const player={x:start.x,y:start.y+16,dir:'down',walk:false};
  const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const compact=window.matchMedia?.('(pointer: coarse), (max-width: 760px)');
  const s={a,player,c:canvas.getContext('2d'),p:pal(theme),theme,cam:{x:0,y:0},routeOrigin:null,hintObj:null,chests:new Set(),beaten:new Set(),encounter:null,guideBattle:!!compact?.matches,still:!!motion?.matches,tourMessage:null};
  let inspected=null,currentRegion=null,nearObj=null,nearRelic=null,view='welcome',selection=null,last=0,clock=0,raf=0,dead=false,touring=false,savedTour=null,lastPlace='',panelVersion=0,restoreGuideFocus=false;
  if(motion?.addEventListener)on(motion,'change',e=>{s.still=e.matches;paint();});
  if(compact?.addEventListener)on(compact,'change',e=>{s.guideBattle=e.matches;paint();});
  let completed=false,query='';const visited=new Set(),talked=new Set(),read=new Set(),routes=new Set(),extraQuest=new Set();
  const districts=new Set();let walkQueue=[];
  const save=journal(world,a,{visited,talked,read,routes,districts,beaten:s.beaten,chests:s.chests,extra:extraQuest});
  const allSeals=()=>a.guardians.size>0&&s.beaten.size===a.guardians.size;
  const qs=[];
  function quest(id,label,desc,path,done){if(path&&a.lookup.has(path))qs.push({id,label,desc,path,done});}
  if(a.start){
    const f=a.start.f.path,bossPath=(a.guardians.has(a.giant)?a.giant:[...a.guardians][0])?.f.path,hubPath=a.hub.f.path;
    quest('start','Sign the guestbook','Inspect the entry lodge at '+f+'.',f,()=>visited.has(f));
    quest('talk','Meet the keeper','Speak to the file keeper at '+f+'.',f,()=>talked.has(f));
    quest('ledger','Read the ledger','Read the dependency ledger for '+hubPath+'.',hubPath,()=>read.has(hubPath));
    if(challenges.has(bossPath))quest('boss','Break the guardian’s seal','Answer the guardian of '+bossPath+'.',bossPath,()=>s.beaten.has(bossPath));
    const n=Math.min(3,a.objects.length);
    quest('survey','Chart the district','Visit '+n+' distinct file '+(n===1?'lodge.':'lodges.'),f,()=>visited.size>=n);
    const edge=a.objects.find(o=>list(o.f.imports).some(p=>a.lookup.has(p)));
    if(edge)quest('route','Trace a dependency','Follow an import from '+edge.f.path+'.',edge.f.path,()=>routes.has(edge.f.path));
    const chestObj=a.objects.find(o=>o.f.todos>0);if(chestObj)quest('chest','Unlock the field cache','Find the TODO cache at '+chestObj.f.path+'.',chestObj.f.path,()=>s.chests.has(chestObj.f.path));
    const cycle=[...a.cycles.keys()][0];if(cycle)quest('cycle','Close the circle','Use the circular-import portal at '+cycle+'.',cycle,()=>extraQuest.has('cycle:'+cycle));
    for(const [i,q] of list(lore&&lore.quests).slice(0,8).entries())if(q&&typeof q.title==='string'&&q.title.length<=120&&a.lookup.has(q.path))quest('lore'+i,q.title,'Visit '+q.path+'.',q.path,()=>q.title==='Find the chest at '+q.path?s.chests.has(q.path):visited.has(q.path));
  }
  const say=t=>{live.textContent=t;};
  function syncScore(keepView=false){save();const won=qs.filter(q=>q.done()).length;score.textContent=won*25+' XP  ·  '+won+'/'+qs.length+' quests';if(!completed&&won&&won===qs.length){completed=true;if(!keepView)view='complete';tab='Field guide';setTabs();say('Atlas complete. Save your share card.');return true;}return false;}
  function setTabs(){for(const [k,b] of tabBtns)b.setAttribute('aria-pressed',String(k===tab));}
  function switchTab(t){if(touring)endTour();if(s.encounter){s.encounter=null;view='file';paint();}tab=t;setTabs();panel();if(t==='Search'){const input=content.querySelector('input');if(input)input.focus();}}
  function heading(k,h,text){
    if(k)content.append(el('div','rq-kicker',k));
    const heading=el('h3','',h);heading.tabIndex=-1;content.append(heading);
    if(text)content.append(el('p','rq-copy',text));
    if(restoreGuideFocus)heading.focus({preventScroll:true});
  }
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
    panelVersion++;restoreGuideFocus=!!document.activeElement&&content.contains(document.activeElement);replace(content);content.scrollTop=0;
    if(tab==='Search'){searchPanel();return;}
    if(tab==='Quests'){heading('EXPEDITION NOTES','Quest log',qs.length?'Each completed objective earns 25 XP. Select a route to travel.':'No file-based quests in an empty scan.');
      facts([['Districts visited',districts.size+' / '+a.regions.length],['Keepers met',talked.size+' / '+a.objects.length],['Guardians beaten',s.beaten.size+' / '+a.guardians.size]]);
      if(allSeals())action('Save victory card ↓',downloadCard,true);
      qs.forEach(q=>{const b=btn('',()=>fastTravel(q.path),'rq-quest');b.append(el('span','rq-qmark',q.done()?'✓':'◇'));const body=el('span');body.append(el('strong','',q.label),el('small','',q.desc));b.append(body);content.append(b);});return;}
    scanNotes();
    if(!a.start){heading('EMPTY ATLAS','No mapped files','This scan contains no supported text files. Try a source folder or check the scan warnings.');return;}
    if(view==='districts'){
      heading('FAST TRAVEL','District map','Choose a district to travel to its first lodge.');
      for(const r of a.regions)if(r.homes.length)action(title(r.key),()=>fastTravel(r.homes[0].f.path),true);
      return;
    }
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
        if(allSeals()){
          content.append(el('h4','','Atlas victory'),el('p','rq-copy','Every guardian’s seal is open. Your expedition is ready to share.'));
          action('Save victory card ↓',downloadCard,true);
        }
        if(completed)action('Save completion card ↓',downloadCard,true);
        const next=action(completed?'View completed atlas':'Back to file',()=>{if(s.encounter!==b)return;s.encounter=null;view=completed?'complete':'file';panel();paint();canvas.focus();});
        next.dataset.rqAction='boss-continue';next.focus({preventScroll:!s.guideBattle});return;
      }
      const q=b.question,born=panelVersion;
      content.append(el('div','rq-kicker','RUNE '+(b.round+1)+' OF '+b.questions.length),el('p','rq-dialogue',q.prompt));
      if(b.phase==='wrong')content.append(el('p','rq-copy','The shield held. Check the file facts and try again.'));
      if(b.phase==='hit')content.append(el('p','rq-copy','Rune broken. The next seal is ready.'));
      const group=el('div');
      if(q.options.length){group.setAttribute('role','group');group.setAttribute('aria-label',roundPrompt(b));content.append(group);}
      const buttons=q.options.map(answer=>{
        const button=btn(answer,()=>{if(panelVersion===born)answerBoss(b,answer,q);},'rq-rowbtn');
        button.dataset.rqAction='boss-answer';button.dataset.rqAnswer=answer;group.append(button);return button;});
      let target=buttons[Math.max(0,q.options.indexOf(b.selected))];
      action('Read file facts',()=>{if(panelVersion===born)leaveBoss(b);},true);
      target.focus({preventScroll:!s.guideBattle});return;
    }
    if(view==='chest'){heading('FIELD CACHE','TODO chest',path);facts([[f.scanned_bytes!=null?'TODO / FIXME markers in prefix':'TODO / FIXME markers',String(f.todos)]]);content.append(el('p','rq-copy','The scan counts markers. Their comment text is not copied into the chest.'));action('Back to file',back,true);return;}
    heading('FILE LODGE  /  '+biomeName(o.r).toUpperCase(),leaf(path),path);
    facts([['Language',f.language||'Text'],[f.scanned_bytes!=null?'Lines in prefix':'Lines',String(f.lines)],['Imports / used by',list(f.imports).length+' / '+list(f.imported_by).length],[f.scanned_bytes!=null?'TODO markers in prefix':'TODO markers',String(f.todos||0)]]);
    const fileUrl=source&&source.file(path);
    if(fileUrl){
      const link=el('a','rq-rowbtn','Open this file on GitHub');link.href=fileUrl;
      link.target='_blank';link.rel='noopener noreferrer';content.append(link);
      addCopy(content,'Copy building link',source.share+'&file='+encodeURIComponent(path));
    }
    action('Talk to keeper',()=>{talked.add(path);view='npc';syncScore();panel();});
    action('Read dependency ledger →',()=>{read.add(path);view='ledger';syncScore();panel();},true);
    if(a.guardians.has(o)){const challenge=action(s.beaten.has(path)?'Visit the warden':'Challenge the warden',()=>{if(inspected===o&&view==='file'&&tab==='Field guide')openBoss(o);},true);challenge.dataset.rqAction='boss-challenge';}
    if(f.todos)action(s.chests.has(path)?'Inspect opened cache':'Open TODO chest',()=>{s.chests.add(path);view='chest';syncScore();panel();},true);
    if(a.cycles.has(path))action('Enter cycle portal →',()=>{extraQuest.add('cycle:'+path);fastTravel(a.cycles.get(path));syncScore();panel();},true);
    if(a.relics.length)action('Visit archive garden →',()=>{const r=a.relics[0];player.x=r.x;player.y=r.y+4;refreshPosition();view='relic';selection=r;panel();paint();},true);
  }
  function openBoss(o){
    if(touring)endTour();keys.clear();walkQueue=[];player.walk=false;visited.add(o.f.path);
    s.routeOrigin=o;inspected=o;selection=o;view='boss';tab='Field guide';setTabs();syncScore(true);
    const questions=challenges.get(o.f.path),cleared=s.beaten.has(o.f.path);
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
    const accepted=answer;
    audio.hit(q.good.has(accepted));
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
    const r=landAt(a,player.x,player.y);
    if(r&&!touring&&!districts.has(r.key)){districts.add(r.key);save();}
    currentRegion=r||null;nearObj=null;nearRelic=null;let min=34;
    if(r){for(const o of r.homes){const distance=Math.hypot(player.x-o.x,player.y-o.y-6);if(distance<min){nearObj=o;min=distance;}}}
    let relDist=14;for(const o of a.relics){const distance=Math.hypot(player.x-o.x,player.y-o.y);if(distance<relDist){nearRelic=o;relDist=distance;}}
    s.hintObj=nearRelic?null:nearObj;
    const loc=r?title(r.key)+' / '+biomeName(r):a.start?'Bridge crossing':'Uncharted waters';
    if(lastPlace!==loc){regionText.textContent=loc;lastPlace=loc;}
    inspect.disabled=!nearObj&&!nearRelic;
    inspect.textContent=nearRelic?'Inspect archive [E]':nearObj?({npc:'Talk [E]',chest:'Open chest [E]',portal:'Enter portal [E]',boss:'Meet warden [E]',file:'Inspect [E]'}[nearAction(nearObj)]):'Inspect [E]';
    maphint.textContent=nearRelic?(nearRelic.kind==='grave'?'Gravestone nearby':'Statue nearby'):nearObj?'At '+leaf(nearObj.f.path):'Look for a lodge door';
  }
  function chooseDistrict(e){
    if(!a.start||s.encounter)return;
    if(e&&e.detail>0&&typeof e.clientX==='number'){
      const b=mini.getBoundingClientRect(),w=mini.width,h=mini.height;
      const k=Math.min((w-6)/a.width,(h-6)/a.height);
      const x=((e.clientX-b.left)*w/b.width-(w-a.width*k)/2)/k;
      const y=((e.clientY-b.top)*h/b.height-(h-a.height*k)/2)/k;
      const r=landAt(a,x,y);if(r&&r.homes.length){fastTravel(r.homes[0].f.path);return;}
    }
    endTour();walkQueue=[];view='districts';tab='Field guide';setTabs();panel();
    content.querySelector('button')?.focus();
  }
  function fastTravel(path){walkQueue=[];const o=a.lookup.get(path);if(!o)return false;if(touring)endTour();stand(o);refreshPosition();inspectFile(o);say('Travelled to '+path);paint();return true;}
  function nearAction(o){const path=o.f.path,hasBoss=a.guardians.has(o);
    const spots=[['npc',npcPos(o)],['chest',o.f.todos&&{x:o.x+o.half-2,y:o.y+6}],
      ['portal',a.cycles.has(path)&&{x:o.x-o.half+1,y:o.y+9}],['boss',hasBoss&&{x:o.x-o.half-9,y:o.y+4}]];
    let m=8,kind='file';for(const [k,z] of spots)if(z){const d=Math.hypot(z.x-player.x,z.y-player.y);if(d<m){m=d;kind=k;}}return kind;}
  function interact(){if(!a.start||s.encounter)return;if(touring)endTour();refreshPosition();if(nearRelic){view='relic';selection=nearRelic;tab='Field guide';setTabs();panel();return;}if(nearObj){const o=nearObj,path=o.f.path,kind=nearAction(o);
    if(kind==='npc')talked.add(path);if(kind==='chest')s.chests.add(path);
    if(kind==='portal'){extraQuest.add('cycle:'+path);fastTravel(a.cycles.get(path));return;}
    if(kind==='boss'){openBoss(o);return;}inspectFile(o,kind);}}
  const dirs={ArrowUp:'up',w:'up',ArrowLeft:'left',a:'left',ArrowDown:'down',s:'down',ArrowRight:'right',d:'right'};
  on(window,'keydown',e=>{if(!shell.contains(e.target)&&!(e.target===document.body&&document.getElementById('game')===root))return;if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='Escape'&&!s.encounter&&side.contains(e.target)){e.preventDefault();canvas.focus();return;}
    if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;const k=e.key.length===1?e.key.toLowerCase():e.key;
    if(s.encounter){if(k==='Escape'){e.preventDefault();leaveBoss(s.encounter);}
      else if(/^[1-4]$/.test(k)){e.preventDefault();if(!e.repeat)answerBoss(s.encounter,s.encounter.question.options[Number(k)-1]);}
      else if(owns(dirs,k)||k==='e')e.preventDefault();return;}
    if(owns(dirs,k)){e.preventDefault();if(!a.start)return;if(touring)endTour();walkQueue=[];keys.add(dirs[k]);}
    else if(k==='e'){e.preventDefault();interact();}else if(k==='/'){e.preventDefault();switchTab('Search');}});
  on(window,'keyup',e=>{const k=e.key.length===1?e.key.toLowerCase():e.key;if(owns(dirs,k))keys.delete(dirs[k]);});
  on(window,'blur',()=>{keys.clear();walkQueue=[];if(stickPointer!==null)releaseStick();});on(shell,'focusout',e=>{if(!shell.contains(e.relatedTarget))keys.clear();});
  on(canvas,'pointerdown',e=>{canvas.focus({preventScroll:true});const b=canvas.getBoundingClientRect();if(!b.width)return;
    let sx=(e.clientX-b.left)*canvas.width/b.width,sy=(e.clientY-b.top)*canvas.height/b.height;
    // Compact encounters use the large field-guide controls; tapping the
    // world must never select an invisible or undersized answer.
    if(s.encounter&&s.guideBattle)return;
    if(s.encounter){sx-=Math.floor((canvas.width-W)/2);sy-=Math.floor((canvas.height-H)/2);}
    if(s.encounter){const index=Math.floor((sy-97)/19);
      if(sx>=147&&sx<360&&index>=0&&index<4&&sy-(97+19*index)<18)answerBoss(s.encounter,s.encounter.question.options[index]);return;}
    if(touring)endTour();walkQueue=[];
    const x=sx+s.cam.x,y=sy+s.cam.y;
    const rel=a.relics.find(o=>Math.abs(x-o.x)<9&&y>o.y-19&&y<o.y+6);if(rel){player.x=rel.x;player.y=rel.y+4;selection=rel;view='relic';tab='Field guide';refreshPosition();setTabs();panel();paint();return;}
    const r=landAt(a,x,y);if(!r){walkQueue=walkingPath(player,x,y,canWalk);return;}
    const guard=r.homes.find(o=>a.guardians.has(o)&&Math.abs(x-o.x+o.half+9)<13&&y>=o.y-19&&y<=o.y+6);
    if(guard){stand(guard);refreshPosition();openBoss(guard);return;}
    const hit=r.homes.find(o=>Math.abs(x-o.x)<o.half+5&&y>=o.y-o.wall-16&&y<=o.y+8);if(hit){fastTravel(hit.f.path);return;}
    walkQueue=walkingPath(player,x,y,canWalk);
  });
  function setTheme(key){if(!owns(THEMES,key))return false;s.theme=key;s.p=pal(key);shell.dataset.theme=key;swatch.value=key;paint();return true;}
  on(swatch,'change',()=>setTheme(swatch.value));
  let minimapX=null,minimapY=null,minimapTheme=null;
  function paint(){render(s,clock);
    // The chart has no ambient animation. Redraw only when its mark or
    // palette changes, rather than repainting every district on every idle frame.
    if(player.x!==minimapX||player.y!==minimapY||s.theme!==minimapTheme){
      mapPaint(mini.getContext('2d'),a,0,0,mini.width,mini.height,s.p,player);
      minimapX=player.x;minimapY=player.y;minimapTheme=s.theme;
    }
  }
  function tick(ts){if(dead)return;welcomeFrame(ts);const dt=last?clamp((ts-last)/1000,0,.08):0;last=ts;if(!touring){clock+=dt;player.walk=false;
    if(keys.size&&a.start){walkQueue=[];const d=[...keys].pop();move(d,dt*70);refreshPosition();}
    else if(walkQueue.length&&!s.encounter){let distance=dt*72;while(distance>0&&walkQueue.length){
      const dest=walkQueue[0],dx=dest.x-player.x,dy=dest.y-player.y;
      if(Math.abs(dx)+Math.abs(dy)<.01){walkQueue.shift();continue;}
      const horizontal=Math.abs(dx)>=Math.abs(dy),delta=horizontal?dx:dy;
      const amount=Math.min(distance,Math.abs(delta)),px=player.x,py=player.y;
      move(horizontal?(dx<0?'left':'right'):(dy<0?'up':'down'),amount);
      if(Math.abs(px-player.x)+Math.abs(py-player.y)<1e-8){walkQueue=[];break;}
      distance-=amount;
    }refreshPosition();}
    audio.tick(player.walk);
    if(!document.hidden&&(!s.still||player.walk))paint();}raf=requestAnimationFrame(tick);}
  function endTour(){if(!touring)return;touring=false;Object.assign(player,savedTour.player);s.routeOrigin=savedTour.route;clock=savedTour.clock;s.tourMessage=null;s.speaking=tab==='Field guide'&&view==='npc'?inspected:null;refreshPosition();paint();}
  function seekTour(seconds){if(!a.start){paint();return canvas;}if(!touring){walkQueue=[];savedTour={player:{...player},route:s.routeOrigin,clock};keys.clear();touring=true;}
    const pose=tourPose(s,seconds);
    clock=pose.t;refreshPosition();s.hintObj=pose.o;paint();return canvas;
  }
  function captureFrameAt(elapsed=0){
    const out=el('canvas');out.width=W;out.height=H;
    const t=(s.encounter?s.encounter.effectAt:0)+clamp(Number(elapsed)||0,0,60);
    render({...s,c:out.getContext('2d'),guideBattle:false},t);return out;
  }
  function exportCard(){
    const out=el('canvas');out.width=960;out.height=540;const c=out.getContext('2d');c.imageSmoothingEnabled=false;
    rect(c,0,0,960,540,'#1c3134');rect(c,17,17,926,506,'#809991');rect(c,19,19,922,502,'#21393b');rect(c,28,28,904,484,'#21393b');
    c.fillStyle='#dfbf84';c.font='bold 15px monospace';canvasText(c,'R E P O Q U E S T     /     F I E L D   A T L A S',48,62);
    c.fillStyle='#fff0d2';c.font='bold 37px Georgia, serif';canvasText(c,cut(world.repo.name||'Untitled repository',39),48,116,854);
    rect(c,48,143,553,301,'#c8b38d');
    const postcard=el('canvas');postcard.width=W;postcard.height=H;
    const scene={...s,c:postcard.getContext('2d'),tourMessage:null,speaking:null,hintObj:null,encounter:null};
    render(scene,0.8);c.drawImage(postcard,51,146,547,295);
    rect(c,51,409,547,32,'#273e3d');c.font='bold 12px monospace';c.fillStyle='#e4ce9d';
    const region=landAt(a,player.x,player.y);canvasText(c,'PLATE 01   '+cut(region?title(region.key)+'  /  '+biomeName(region):'COASTAL CROSSING',56).toUpperCase(),63,429,518);
    rect(c,622,144,1,298,'#6d8680');c.fillStyle='#e4c285';c.font='bold 13px monospace';canvasText(c,'EXPEDITION REGISTER',646,162);
    const numbers=[[talked.size+' / '+a.objects.length,'KEEPERS MET'],[districts.size+' / '+a.regions.length,'DISTRICTS VISITED'],[s.beaten.size+' / '+a.guardians.size,'GUARDIANS BEATEN'],[qs.filter(q=>q.done()).length+' / '+qs.length,'QUESTS']];
    numbers.forEach(([v,k],i)=>{const xx=646+i%2*141,y=202+Math.floor(i/2)*62;c.fillStyle='#fff0d2';c.font='bold 29px Georgia, serif';canvasText(c,v,xx,y);c.fillStyle='#afc0ac';c.font='12px monospace';canvasText(c,k,xx,y+18);});
    c.fillStyle='#e4c285';c.font='bold 11px monospace';canvasText(c,'CHART INDEX',646,316);rect(c,645,326,253,117,'#95a594');mapPaint(c,a,647,328,249,113,s.p,a.start?player:null);
    c.fillStyle='#d9c396';c.font='13px monospace';canvasText(c,'◆  '+(allSeals()?'ALL SEALS OPEN':completed?'EXPEDITION COMPLETE':'EXPLORER’S EDITION')+'  /  '+s.theme.toUpperCase(),49,482);
    c.textAlign='right';canvasText(c,world.repo.commit?String(world.repo.commit).slice(0,12):'LOCAL CHART',910,482);
    return out;
  }
  function downloadCard(){const c=exportCard(),link=el('a');link.download='repoquest-card.png';link.href=c.toDataURL('image/png');link.click();}
  // Reframe rather than crop a fixed 16:9 image. Keep pixel dimensions
  // bounded, while battle art and exported postcards retain their native grid.
  let observer=null;
  if(typeof ResizeObserver!=='undefined'){
    observer=new ResizeObserver(entries=>{
      const {width,height}=entries[0].contentRect;if(!width||!height)return;
      // A portrait screen shows a closer view of the same world, not tiny
      // scaled-down actors. Point and touch share the resulting camera.
      const targetWidth=s.guideBattle&&width<=600&&width<height*1.4?272:W;
      const unit=Math.min(width/targetWidth,height/H),cw=Math.round(width/unit),ch=Math.round(height/unit);
      if(cw!==canvas.width||ch!==canvas.height){canvas.width=cw;canvas.height=ch;paint();}
    });observer.observe(stage);
  }
  function destroy(){tipObserver?.disconnect();if(observer)observer.disconnect();if(dead)return;dead=true;audio.stop();cancelAnimationFrame(raf);for(const off of listeners)off();keys.clear();shell.remove();}
  const api={canvas,destroy,setTheme,exportCard,captureFrameAt,seekTour,flythrough:seekTour,endTour,fastTravel,
    getState:()=>({theme:s.theme,path:inspected?inspected.f.path:null,region:currentRegion?currentRegion.key:null,position:{x:player.x,y:player.y,direction:player.dir},
      boss:s.encounter?{path:s.encounter.o.f.path,kind:guardian(s.encounter.o).name,phase:s.encounter.phase,attempts:s.encounter.attempts,
        round:s.encounter.round+1,totalRounds:s.encounter.questions.length,answered:s.encounter.answered,
        questionType:s.encounter.question.type,inputMode:'choice',
        hit:s.encounter.phase==='victory'||s.encounter.phase==='hit',cleared:s.beaten.has(s.encounter.o.f.path),xpAwarded:s.encounter.xp}:null,
      districtsVisited:districts.size,keepersMet:talked.size,guardiansBeaten:s.beaten.size,guardiansTotal:a.guardians.size,allSeals:allSeals(),filesVisited:visited.size,quests:qs.length,questsDone:qs.filter(q=>q.done()).length,xp:qs.filter(q=>q.done()).length*25,completed})};
  syncScore();refreshPosition();panel();if(!deferInitialPaint)paint();raf=requestAnimationFrame(tick);return api;
}

export { mount, tourRenderer };

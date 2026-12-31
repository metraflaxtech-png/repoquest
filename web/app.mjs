import {coverageNote,displayTarget,LIMIT_WARNING,parseRepo,randomRepository,sharedTarget} from './repository.mjs';
import {scanPublicWorld} from './scan-client.mjs';
import {readSessionToken,saveSessionToken} from './session-token.mjs';
import featured from './runtime/hero.mjs';
import {afterPaint,previewLoop,workerTour} from './preview.mjs';
const $=id=>document.getElementById(id);
const form=$('scan-form'),input=$('repository'),launch=$('launch'),theme=$('theme'),cancel=$('cancel');
const session=$('play'),game=$('game'),status=$('status'),title=$('playing'),readout=$('readout');
const showcase=$('showcase'),enter=$('enter-preview');
let job=null,controller=null,currentWorld=null,stopPreview=null,retryTarget=null,retryTimer=null,invalidInput=false;
const progressBar=$('scan-progress'),tokenField=$('scan-token'),retryButton=$('retry-scan');
const work=$('scan-work'),heading=$('scan-heading'),detail=$('scan-detail'),steps=$('scan-steps'),randomButton=$('random-repo');
const publicPage=document.querySelector('meta[property="og:url"]');
const homeTitle=document.title,publicHome=publicPage.content,phases=['tree','rank','fetch','build'];
const phaseNames=['Reading tree','Ranking files','Reading source files','Drawing regions'];
function nameWorld(repository){
  // Crawlers on static Pages get the atlas card. Browsers get the validated world name.
  const name=repository?repository+' · RepoQuest':homeTitle;
  document.title=name;
  const url=new URL(publicHome);if(repository)url.searchParams.set('repo',repository);
  publicPage.content=url.href;
  document.querySelector('meta[property="og:title"]').content=name;
  document.querySelector('meta[name="twitter:title"]').content=name;
}
let previewVersion=0;
async function gameRuntime(){
  if(!window.RepoQuest)await import('./runtime/engine.js');
  if(!window.RepoQuest?.mount)throw Error('The game runtime did not load. Reload this page or open a prebuilt world.');
  return window.RepoQuest;
}
let tokenStorage=null;
try{tokenStorage=window.sessionStorage;}catch{}
tokenField.value=readSessionToken(tokenStorage);
if(tokenField.value)tokenField.closest('details').open=true;
$('clear-token').addEventListener('click',()=>{tokenField.value='';saveSessionToken(tokenStorage,'');});
function resetRetry(){if(retryTimer!==null)clearTimeout(retryTimer);retryTimer=null;retryButton.hidden=true;retryTarget=null;}
function reportProgress(message,{phase,done,total}={}){
  const index=phases.indexOf(phase);
  const label=index<0?'Opening world':phaseNames[index];
  if(heading.textContent!==label)heading.textContent=label;
  steps.hidden=index<0;
  [...steps.children].forEach((step,i)=>{
    if(i===index)step.setAttribute('aria-current','step');else step.removeAttribute('aria-current');
  });
  detail.textContent=message;
  progressBar.setAttribute('aria-valuetext',message);
  if(index<1)progressBar.removeAttribute('value');
  else if(phase==='rank')progressBar.value=1;
  else if(phase==='fetch')progressBar.value=2+(total>0?Math.min(1,done/total):0);
  else if(phase==='build')progressBar.value=done===4?4:3;
}
function offerRetry(value,target,retryAt){
  const panel=tokenField.closest('details');
  panel.open=true;retryTarget={value,target};retryButton.hidden=false;
  const tick=()=>{
    const seconds=Number.isFinite(retryAt)?Math.max(0,Math.ceil((retryAt-Date.now())/1000)):0;
    retryButton.disabled=seconds>0;
    retryButton.textContent=seconds?'Retry in '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Retry scan';
    if(seconds)retryTimer=setTimeout(tick,Math.min(1000,Math.max(1,retryAt-Date.now())));
  };tick();
  tokenField.focus({preventScroll:true});
  panel.scrollIntoView({block:'center',behavior:'instant'});
}
retryButton.addEventListener('click',()=>{if(retryTarget&&!retryButton.disabled)openWorld(retryTarget.value,retryTarget.target);});

function mount(world,palette,lore=null,scanNotesInHeader=false,deferInitialPaint=false){
  const host=document.createElement('div');
  // Build first. A failed replacement must not take away the player's world.
  const next=window.RepoQuest.mount({world,theme:palette,root:host,lore,scanNotesInHeader,deferInitialPaint});
  closeWorld();replace(game,host);controller=next;currentWorld=world;
}
function offlineParts(){
  return Promise.all([import('./runtime/pack.mjs'),import('./export.mjs')]);
}
function showSession(){
  // Game chrome is hidden on the landing page. Its stylesheet can download
  // without blocking that first paint, then apply when the visitor enters.
  $('world-style').media='all';
  // Warm the offline export only for players, never on the atlas landing page.
  offlineParts().catch(()=>{});
  showcase.hidden=true;session.hidden=false;
  (controller.canvas||title).focus({preventScroll:true});session.scrollIntoView({block:'start'});
}
function feature(){
  if(!featured){showcase.hidden=true;return;}
  const version=++previewVersion,{world,theme:initialTheme}=featured,motion=$('preview-motion');
  theme.value=initialTheme;
  $('preview-name').textContent=world.repo.name;
  $('preview-meta').textContent=' · '+world.files.length+' mapped files';
  enter.setAttribute('aria-label','Play this world: '+world.repo.name);
  enter.disabled=motion.disabled=true;showcase.setAttribute('aria-busy','true');showcase.hidden=false;
  function start(painter,onFail){
    if(version!==previewVersion){painter.endTour();return;}
    try{stopPreview=previewLoop({controller:painter,canvas:$('preview-scene'),button:motion,viewport:showcase,
      doc:document,win:window,palette:()=>theme.value,paletteInput:theme,onFrame:()=>{
        if(version!==previewVersion)return;
        enter.disabled=motion.disabled=false;showcase.removeAttribute('aria-busy');
      },onFail});
    }catch(error){painter.endTour();throw error;}
  }
  async function fallback(){
    if(version!==previewVersion)return;
    try{
      const runtime=await gameRuntime();if(version!==previewVersion)return;
      // A canvas with a bitmaprenderer context cannot switch to 2D after
      // worker failure. Replace the postcard only, preserving its attributes.
      const postcard=$('preview-scene');postcard.replaceWith(postcard.cloneNode(false));
      const off=document.createElement('canvas');off.width=384;off.height=216;
      const draw=runtime.tourRenderer({world,theme:initialTheme,canvas:off});
      start({seekTour:draw,endTour(){}},()=>{if(version===previewVersion)showcase.hidden=true;});
    }catch{if(version===previewVersion)showcase.hidden=true;}
  }
  stopPreview=afterPaint(window,()=>{
    if(version!==previewVersion)return;
    try{start(workerTour({world,theme:initialTheme,win:window}),fallback);}catch{fallback();}
  });
}
enter.addEventListener('click',async()=>{
  if(!featured||!stopPreview||job)return;
  const version=previewVersion;enter.disabled=true;
  try{
    await gameRuntime();if(version!==previewVersion||job)return;
    const {world,lore}=featured;
    mount(world,theme.value,lore);title.textContent=world.repo.name;
    readout.textContent='Prebuilt world · '+world.repo.commit.slice(0,8)+' · '+world.files.length+' mapped files.';
    nameWorld(world.repo.github?.repository);showSession();
  }catch(error){if(version===previewVersion)status.textContent=error.message;}
  finally{if(version===previewVersion)enter.disabled=false;}
});

$('download').addEventListener('click',async()=>{
  if(!currentWorld)return;
  try{
    const world=currentWorld,palette=controller?.getState().theme||theme.value;
    const [{default:assets},{standalone}]=await offlineParts();
    const html=standalone(world,palette,assets);
    const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.download=world.repo.name+'-quest.html';
    anchor.href=url;document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch{status.textContent='The offline file could not be prepared. Use the local CLI.'}
});
function replace(node,...items){while(node.firstChild)node.removeChild(node.firstChild);node.append(...items)}
function closeWorld(){
  previewVersion++;
  try { if(stopPreview)stopPreview(); } finally {
    stopPreview=null;controller?.destroy();controller=null;currentWorld=null;replace(game);
    showcase.hidden=true;session.hidden=true;
  }
}
function setRoute(repository,revision,scope={},file=null){
  const url=new URL(location.origin+location.pathname);
  if(repository){
    url.searchParams.set('repo',repository);url.searchParams.set('rev',revision);url.searchParams.set('scan','1');
    if(scope.path)url.searchParams.set('path',scope.path);
    if(scope.ref)url.searchParams.set('ref',scope.ref);
    if(file)url.searchParams.set('file',file);
  }
  history.replaceState(null,'',url);
}
$('close').addEventListener('click',()=>{job?.abort();setRoute(null);nameWorld(null);closeWorld();feature();status.textContent='World closed.';input.focus()});
theme.addEventListener('change',()=>controller?.setTheme(theme.value));
cancel.addEventListener('click',()=>job?.abort());
function enterShared(target){
  showSession();
  if(target?.file && !controller.fastTravel(target.file))
    status.textContent='This file is not on the map. The rest of the world is ready to explore.';
}
// Set up only the two fixed origins. A hint carries no repository path,
// token or ref, and performs no metadata or source request. The shelf and
// invalid inputs need neither connection.
const hinted=new Set();
function prepareOrigin(origin){
  if(hinted.has(origin))return;
  const link=document.createElement('link');
  link.rel='preconnect';link.crossOrigin='anonymous';link.href=origin;
  document.head.append(link);hinted.add(origin);
}
async function openWorld(value, target=null, picked=false){
  if(job)return;
  resetRetry();
  let parsed;
  try{parsed=parseRepo(target?.inputValue||target?.repository||value);}
  catch(error){status.textContent=error.message;invalidInput=true;return;}
  let surveyFrame=null,showSurvey=true;
  invalidInput=false;job=new AbortController();launch.disabled=randomButton.disabled=true;
  status.textContent='';work.hidden=false;cancel.hidden=false;progressBar.hidden=false;
  reportProgress(target&&!target.fresh?'Checking the prebuilt shelf…':'Starting the repository scan…');
  work.scrollIntoView({block:'nearest',behavior:'instant'});
  try {
    // Load local rendering code alongside the repository request, not before it.
    const runtimeReady=gameRuntime().then(()=>null,error=>error);
    async function ensureRuntime(){const error=await runtimeReady;if(error)throw error;
      if(job.signal.aborted)throw new DOMException('Cancelled','AbortError');}
    const {owner,repo}=parsed, repository=owner+'/'+repo;
    if(target && !target.fresh){
      const entries=await shelfReady;
      if(job.signal.aborted)throw new DOMException('Cancelled','AbortError');
      const item=entries.find(row=>row.repo.toLowerCase()===repository.toLowerCase() && (!target.revision||row.commit.toLowerCase()===target.revision));
      if(item){
        const res=await fetch('./worlds/'+item.slug+'/world.json',{signal:job.signal,credentials:'omit',redirect:'error'});
        if(!res.ok)throw Error('The saved world could not be loaded. Use Build world below for a fresh scan.');
        const saved=await res.json(), info=saved.world?.repo;
        if(info?.github?.repository!==item.repo || info.github.kind!=='gallery' || info.commit!==item.commit ||
           info.name!==item.title || saved.world.files?.length!==item.files)
          throw Error('The saved world did not match the gallery. Use Build world for a fresh scan.');
        await ensureRuntime();
        mount(saved.world,saved.theme,saved.lore);theme.value=saved.theme;title.textContent=info.name;
        readout.textContent='Prebuilt world · '+info.commit.slice(0,8)+' · '+item.files+' mapped files. Build again below to scan the latest revision.';
        if(picked){
          const url=new URL(location.origin+location.pathname);
          url.searchParams.set('repo',repository);history.replaceState(null,'',url);
        }
        nameWorld(repository);status.textContent='Shared world ready.';enterShared(target);return;
      }
    }
    let scope={repository,ref:null,path:null};
    const token=tokenField.value.trim();saveSessionToken(tokenStorage,token);
    // Let the cold source handshake run alongside metadata. The worker
    // still waits for a public repository and a pinned tree before reading.
    prepareOrigin('https://raw.githubusercontent.com');
    const scanJob=job;
    async function drawSurvey(partial,image){
      // A single still, not another game. Never replace the player's session,
      // write a journal or offer a share/export of a provisional graph.
      const active=()=>showSurvey&&!scanJob.signal.aborted&&job===scanJob;
      try{
        if(!active())return;
        const canvas=document.createElement('canvas');canvas.width=384;canvas.height=216;
        canvas.setAttribute('aria-hidden','true');
        if(image)canvas.getContext('2d').drawImage(image,0,0);
        else{
          if(await runtimeReady||!active())return;
          window.RepoQuest.tourRenderer({world:partial,theme:theme.value,canvas})(0,true);
        }
        const figure=document.createElement('figure'),caption=document.createElement('figcaption');
        caption.textContent='Survey preview · '+partial.files.length+' mapped files at '+partial.repo.commit.slice(0,8)+'. Reading remaining sources…';
        figure.className='survey-preview';figure.append(canvas,caption);
        const bounds=work.getBoundingClientRect(),watching=bounds.top<innerHeight&&bounds.bottom>0;
        surveyFrame=figure;work.append(figure);
        // Keep the frame and Cancel together when the player is watching this
        // panel. Don't scroll somebody back who moved elsewhere during a scan.
        if(watching)work.scrollIntoView({block:'nearest',behavior:'instant'});
      }catch{/* An optional still must never break the verified playable result. */}finally{image?.close();}
    }
    // A first visit can use a verified partial map on a late quota refusal.
    // A failed replacement must leave the playable session and its URL alone.
    const scanned=await scanPublicWorld(target?.inputValue||target?.repository||value,{signal:scanJob.signal,revision:target?.revision||null,
      ref:target?.ref||null,path:target?.path||null,token,allowPartialOnQuota:!currentWorld,progress:reportProgress,resolved:value=>{scope=value},preview:drawSurvey,palette:theme.value});
    showSurvey=false;
    const canonical=scope.repository||repository;
    const github={repository:canonical,kind:'scan',...(scope.ref?{sourceRef:scope.ref}:{}),...(scope.path?{sourcePath:scope.path}:{})};
    const world={...scanned,repo:{...scanned.repo,github}};
    await ensureRuntime();
    // The game is built while detached. Paint once in the visible frame so
    // first render does not rasterize a hidden canvas and then resize it.
    try{mount(world,theme.value,null,true,true)}catch{throw Error('The game could not open this world. Try a prebuilt world or use the local CLI.')}
    title.textContent=world.repo.name;
    readout.textContent=world.repo.commit.slice(0,8)+' · '+world.regions.length+(world.regions.length===1?' region. ':' regions. ')+coverageNote(world.repo)+' No history in browser scans.';
    const warnings=world.warnings.filter(w=>!world.repo.truncated||w!==LIMIT_WARNING);
    if(warnings.length)readout.textContent += ' '+warnings.join(' ');
    setRoute(canonical,world.repo.commit,scope,target?.file);nameWorld(canonical);
    const limited=warnings.find(w=>w.startsWith('GitHub limited '));
    status.textContent=limited?'Partial world. '+limited:'World ready. Use the arrow keys or touch controls to walk.';enterShared(target);
  }catch(err){
    status.textContent=job.signal.aborted?'Scan cancelled.':err.message||'Unable to open this repository.';
    // Collapse the loading panel before positioning the field and countdown.
    work.hidden=true;
    if(!job.signal.aborted&&err.name==='RateLimitError')offerRetry(value,target,err.retryAt);
  }finally{showSurvey=false;surveyFrame?.remove();job=null;launch.disabled=randomButton.disabled=false;work.hidden=true;cancel.hidden=true;progressBar.hidden=true}
}
// A pasted file, issue or pull-request URL cannot describe a repository
// tree. Show the same validation hint immediately without starting a worker.
input.addEventListener('input',()=>{
  if(job)return;
  const value=input.value.trim();
  if(retryTarget&&retryTarget.value!==input.value)resetRetry();
  if(/^https:\/\/github\.com\/[^/]+\/[^/]+\/[^/]+/i.test(value)){
    try{parseRepo(value);}
    catch(error){status.textContent=error.message;invalidInput=true;return;}
  }
  if(!hinted.size&&value.includes('/')){
    try{parseRepo(value);prepareOrigin('https://api.github.com');}catch{/* Wait for a complete address. */}
  }
  if(invalidInput){status.textContent='';invalidInput=false;}
});
form.addEventListener('submit',event=>{event.preventDefault();openWorld(input.value)});
randomButton.addEventListener('click',()=>{
  if(job)return;
  const repository=randomRepository(input.value.trim());
  input.value=repository;openWorld(repository,{repository},true);
});
function el(tag,cls,text){
  const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
}
function loadShelfImages(images){
  // Browser lazy loading may still fetch distant cards while the first
  // playable preview is loading. Start each image about one tile before it
  // reaches the viewport instead; the cards already reserve their size.
  const pending=new Map(images);if(!pending.size)return;
  let observer=null;
  try{
    observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        if(!isIntersecting||!pending.has(target))continue;
        target.src=pending.get(target);pending.delete(target);observer.unobserve(target);
      }
      if(!pending.size)observer.disconnect();
    },{rootMargin:'192px 0px'});
    for(const image of pending.keys())observer.observe(image);
  }catch{
    // Native lazy loading still works when intersection observation is absent.
    observer?.disconnect();for(const [image,src] of pending)image.src=src;
  }
}
async function gallery(){
  const cards=$('cards');
  try {
    const res=await fetch('./gallery.json',{credentials:'omit',redirect:'error'});
    if(!res.ok)throw Error();const entries=await res.json();if(!Array.isArray(entries))throw Error();
    const fragment=document.createDocumentFragment(),images=[];
    for(const [i,item] of entries.entries()){
      if(typeof item.slug!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)||!item.title||typeof item.repo!=='string'||!Number.isSafeInteger(item.files)||!Number.isSafeInteger(item.regions)||!/^[a-f0-9]{40}$/i.test(item.commit))throw Error();
      const a=el('a','card');a.href='./worlds/'+item.slug+'/index.html';
      const img=el('img');img.alt='';img.loading='lazy';img.decoding='async';img.width=600;img.height=338;
      images.push([img,'./worlds/'+item.slug+'/card.png']);
      const info=el('div','card-info');
      info.append(el('p','eyebrow','FIELD '+String(i+1).padStart(2,'0')+' / '+item.commit.slice(0,8)),el('h3','',item.title),el('p','fine',item.repo+' · '+item.files+(item.files===1?' file · ':' files · ')+item.regions+(item.regions===1?' region':' regions')));
      a.append(img,info);fragment.append(a);
    }
    if(!entries.length)fragment.append(el('p','empty fine','No prebuilt worlds are included in this edition yet. Paste a repository above to map it.'));
    replace(cards,fragment);loadShelfImages(images);return entries;
  }catch{replace(cards,el('p','empty fine','The world index could not be loaded. Paste a repository above, or reload this page.'));return []}
}
const shelfReady=gallery();
try{
  const target=sharedTarget(location.search);
  if(target){nameWorld(target.repository);showcase.hidden=true;input.value=target.inputValue||displayTarget(target);openWorld(input.value,target);}
  else feature();
}catch(error){feature();status.textContent=error.message;}

// A page cached for Back navigation retains the playable state and controls.
window.addEventListener('pagehide',event=>{if(!event.persisted){job?.abort();resetRetry();closeWorld()}});

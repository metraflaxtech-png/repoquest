import {coverageNote,displayTarget,LIMIT_WARNING,parseRepo,sharedTarget} from './repository.mjs';
import {scanPublicWorld} from './scan-client.mjs';
import {readSessionToken,saveSessionToken} from './session-token.mjs';
import {standalone} from './export.mjs';
import assets from './runtime/pack.mjs';
import featured from './runtime/hero.mjs';
import {previewLoop} from './preview.mjs';
const $=id=>document.getElementById(id);
const form=$('scan-form'),input=$('repository'),launch=$('launch'),theme=$('theme'),cancel=$('cancel');
const session=$('play'),game=$('game'),status=$('status'),title=$('playing'),readout=$('readout');
const showcase=$('showcase'),enter=$('enter-preview');
let job=null,controller=null,currentWorld=null,stopPreview=null,retryTarget=null,retryTimer=null,invalidInput=false;
const progressBar=$('scan-progress'),tokenField=$('scan-token'),retryButton=$('retry-scan');
let tokenStorage=null;
try{tokenStorage=window.sessionStorage;}catch{}
tokenField.value=readSessionToken(tokenStorage);
if(tokenField.value)tokenField.closest('details').open=true;
$('clear-token').addEventListener('click',()=>{tokenField.value='';saveSessionToken(tokenStorage,'');});
function resetRetry(){if(retryTimer!==null)clearTimeout(retryTimer);retryTimer=null;retryButton.hidden=true;retryTarget=null;}
function reportProgress(message,{phase,done,total}={}){
  status.textContent=message;
  if(phase==='tree')progressBar.removeAttribute('value');
  else if(phase==='rank')progressBar.value=1;
  else if(phase==='fetch')progressBar.value=2+(total>0?Math.min(1,done/total):0);
  else if(phase==='build')progressBar.value=done===4?4:3;
}
function offerRetry(value,target,retryAt){
  tokenField.closest('details').open=true;
  retryTarget={value,target};retryButton.hidden=false;
  const tick=()=>{
    const wait=Number.isFinite(retryAt)?Math.max(0,retryAt-Date.now()):0;
    retryButton.disabled=wait>0;
    retryButton.textContent=wait?'Retry in '+Math.ceil(wait/60000)+' min':'Retry scan';
    if(wait>0)retryTimer=setTimeout(tick,Math.min(wait,15000));
  };tick();
}
retryButton.addEventListener('click',()=>{if(retryTarget&&!retryButton.disabled)openWorld(retryTarget.value,retryTarget.target);});

function mount(world,palette,lore=null,scanNotesInHeader=false){
  const host=document.createElement('div');
  // Build first. A failed replacement must not take away the player's world.
  const next=window.RepoQuest.mount({world,theme:palette,root:host,lore,scanNotesInHeader});
  closeWorld();replace(game,host);controller=next;currentWorld=world;
}
function showSession(){
  // Game chrome is hidden on the landing page. Its stylesheet can download
  // without blocking that first paint, then apply when the visitor enters.
  $('world-style').media='all';
  showcase.hidden=true;session.hidden=false;
  (controller.canvas||title).focus({preventScroll:true});session.scrollIntoView({block:'start'});
}
function feature(){
  if(!featured||!window.RepoQuest?.mount){showcase.hidden=true;return;}
  try{
    const {world,lore,theme:palette}=featured;
    mount(world,palette,lore);theme.value=palette;
    $('preview-name').textContent=world.repo.name;
    $('preview-meta').textContent=' · '+world.files.length+' mapped files';
    enter.setAttribute('aria-label','Play this world: '+world.repo.name);
    enter.disabled=false;$('preview-motion').disabled=false;showcase.removeAttribute('aria-busy');
    showcase.hidden=false;
    stopPreview=previewLoop({controller,canvas:$('preview-scene'),button:$('preview-motion'),viewport:showcase,doc:document,win:window});
  }catch{closeWorld()}
}
enter.addEventListener('click',()=>{
  if(!stopPreview||!controller)return;
  stopPreview();stopPreview=null;title.textContent=currentWorld.repo.name;
  readout.textContent='Prebuilt world · '+currentWorld.repo.commit.slice(0,8)+' · '+currentWorld.files.length+' mapped files.';
  showSession();
});

$('download').addEventListener('click',()=>{
  if(!currentWorld)return;
  try{
    const html=standalone(currentWorld,controller?.getState().theme||theme.value,assets);
    const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.download=currentWorld.repo.name+'-quest.html';
    anchor.href=url;document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch{status.textContent='The offline file could not be prepared. Use the local CLI.'}
});
function replace(node,...items){while(node.firstChild)node.removeChild(node.firstChild);node.append(...items)}
function closeWorld(){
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
$('close').addEventListener('click',()=>{job?.abort();setRoute(null);closeWorld();feature();status.textContent='World closed.';input.focus()});
theme.addEventListener('change',()=>controller?.setTheme(theme.value));
cancel.addEventListener('click',()=>job?.abort());
function enterShared(target){
  showSession();
  if(target?.file && !controller.fastTravel(target.file))
    status.textContent='This file is not on the map. The rest of the world is ready to explore.';
}
async function openWorld(value, target=null){
  if(job)return;
  resetRetry();
  let parsed;
  try{parsed=parseRepo(target?.inputValue||target?.repository||value);}
  catch(error){status.textContent=error.message;invalidInput=true;return;}
  invalidInput=false;job=new AbortController();launch.disabled=true;cancel.hidden=false;progressBar.hidden=false;progressBar.removeAttribute('value');
  try {
    if(!window.RepoQuest?.mount)throw Error('The game runtime did not load. Reload this page or open a prebuilt world.');
    const {owner,repo}=parsed, repository=owner+'/'+repo;
    if(target && !target.fresh){
      status.textContent='Opening shared world…';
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
        if(job.signal.aborted)throw new DOMException('Cancelled','AbortError');
        mount(saved.world,saved.theme,saved.lore);theme.value=saved.theme;title.textContent=info.name;
        readout.textContent='Prebuilt world · '+info.commit.slice(0,8)+' · '+item.files+' mapped files. Build again below to scan the latest revision.';
        status.textContent='Shared world ready.';enterShared(target);return;
      }
    }
    let scope={repository,ref:null,path:null};
    const token=tokenField.value.trim();saveSessionToken(tokenStorage,token);
    const scanned=await scanPublicWorld(target?.inputValue||target?.repository||value,{signal:job.signal,revision:target?.revision||null,
      ref:target?.ref||null,path:target?.path||null,token,progress:reportProgress,resolved:value=>{scope=value}});
    const github={repository,kind:'scan',...(scope.ref?{sourceRef:scope.ref}:{}),...(scope.path?{sourcePath:scope.path}:{})};
    const world={...scanned,repo:{...scanned.repo,github}};
    try{mount(world,theme.value,null,true)}catch{throw Error('The game could not open this world. Try a prebuilt world or use the local CLI.')}
    title.textContent=world.repo.name;
    readout.textContent=world.repo.commit.slice(0,8)+' · '+world.regions.length+(world.regions.length===1?' region. ':' regions. ')+coverageNote(world.repo)+' No history in browser scans.';
    const warnings=world.warnings.filter(w=>!world.repo.truncated||w!==LIMIT_WARNING);
    if(warnings.length)readout.textContent += ' '+warnings.join(' ');
    setRoute(repository,world.repo.commit,scope,target?.file);
    status.textContent='World ready. Use the arrow keys or touch controls to walk.';enterShared(target);
  }catch(err){
    status.textContent=job.signal.aborted?'Scan cancelled.':err.message||'Unable to open this repository.';
    if(!job.signal.aborted&&err.name==='RateLimitError')offerRetry(value,target,err.retryAt);
  }finally{job=null;launch.disabled=false;cancel.hidden=true;progressBar.hidden=true}
}
// A pasted file, issue or pull-request URL cannot describe a repository
// tree. Show the same validation hint immediately without starting a worker.
input.addEventListener('input',()=>{
  if(job)return;
  const value=input.value.trim();
  if(/^https:\/\/github\.com\/[^/]+\/[^/]+\/[^/]+/i.test(value)){
    try{parseRepo(value);}
    catch(error){status.textContent=error.message;invalidInput=true;return;}
  }
  if(invalidInput){status.textContent='';invalidInput=false;}
});
form.addEventListener('submit',event=>{event.preventDefault();openWorld(input.value)});
function el(tag,cls,text){
  const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
}
async function gallery(){
  const cards=$('cards');
  try {
    const res=await fetch('./gallery.json',{credentials:'omit',redirect:'error'});
    if(!res.ok)throw Error();const entries=await res.json();if(!Array.isArray(entries))throw Error();
    const fragment=document.createDocumentFragment();
    for(const [i,item] of entries.entries()){
      if(typeof item.slug!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)||!item.title||typeof item.repo!=='string'||!Number.isSafeInteger(item.files)||!Number.isSafeInteger(item.regions)||!/^[a-f0-9]{40}$/i.test(item.commit))throw Error();
      const a=el('a','card');a.href='./worlds/'+item.slug+'/index.html';
      const img=el('img');img.alt='';img.src='./worlds/'+item.slug+'/card.png';img.loading='lazy';img.decoding='async';img.width=600;img.height=338;
      const info=el('div','card-info');
      info.append(el('p','eyebrow','FIELD '+String(i+1).padStart(2,'0')+' / '+item.commit.slice(0,8)),el('h3','',item.title),el('p','fine',item.repo+' · '+item.files+(item.files===1?' file · ':' files · ')+item.regions+(item.regions===1?' region':' regions')));
      a.append(img,info);fragment.append(a);
    }
    if(!entries.length)fragment.append(el('p','empty fine','No prebuilt worlds are included in this edition yet. Paste a repository above to map it.'));
    replace(cards,fragment);return entries;
  }catch{replace(cards,el('p','empty fine','The world index could not be loaded. Paste a repository above, or reload this page.'));return []}
}
const shelfReady=gallery();
try{
  const target=sharedTarget(location.search);
  if(target){showcase.hidden=true;input.value=target.inputValue||displayTarget(target);openWorld(input.value,target);}
  else feature();
}catch(error){feature();status.textContent=error.message;}

// A page cached for Back navigation retains the playable state and controls.
window.addEventListener('pagehide',event=>{if(!event.persisted){job?.abort();resetRetry();closeWorld()}});

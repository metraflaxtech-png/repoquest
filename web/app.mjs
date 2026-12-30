import {coverageNote,scanGitHub} from './github.mjs';
import * as core from './scan.mjs';
import {standalone} from './export.mjs';
import assets from './runtime/pack.mjs';
import featured from './runtime/hero.mjs';
import {previewLoop} from './preview.mjs';
const $=id=>document.getElementById(id);
const form=$('scan-form'),input=$('repository'),launch=$('launch'),theme=$('theme'),cancel=$('cancel');
const session=$('play'),game=$('game'),status=$('status'),title=$('playing'),readout=$('readout');
const showcase=$('showcase'),enter=$('enter-preview');
let job=null,controller=null,currentWorld=null,stopPreview=null;
function mount(world,palette,lore=null,scanNotesInHeader=false){
  const host=document.createElement('div');
  // Build first. A failed replacement must not take away the player's world.
  const next=window.RepoQuest.mount({world,theme:palette,root:host,lore,scanNotesInHeader});
  closeWorld();replace(game,host);controller=next;currentWorld=world;
}
function showSession(){
  showcase.hidden=true;session.hidden=false;
  (controller.canvas||title).focus({preventScroll:true});session.scrollIntoView({block:'start'});
}
function feature(){
  if(!featured||!window.RepoQuest?.mount)return;
  try{
    const {world,lore,theme:palette}=featured;
    mount(world,palette,lore);theme.value=palette;
    $('preview-name').textContent=world.repo.name;
    $('preview-meta').textContent=' · '+world.files.length+' mapped files';
    enter.setAttribute('aria-label','Play '+world.repo.name);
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
$('close').addEventListener('click',()=>{closeWorld();feature();status.textContent='World closed.';input.focus()});
theme.addEventListener('change',()=>controller?.setTheme(theme.value));
cancel.addEventListener('click',()=>job?.abort());
form.addEventListener('submit',async event=>{
  event.preventDefault();if(job)return;
  job=new AbortController();launch.disabled=true;cancel.hidden=false;
  try {
    if(!window.RepoQuest?.mount)throw Error('The game runtime did not load. Reload this page or open a prebuilt world.');
    const world=await scanGitHub(input.value,{core,signal:job.signal,progress:msg=>{status.textContent=msg}});
    try{mount(world,theme.value,null,true)}catch{throw Error('The game could not open this world. Try a prebuilt world or use the local CLI.')}
    title.textContent=world.repo.name;
    readout.textContent=world.repo.commit.slice(0,8)+' · '+world.regions.length+(world.regions.length===1?' region. ':' regions. ')+coverageNote(world.repo)+' No history in browser scans.';
    const warnings=world.warnings.filter(w=>!world.repo.truncated||w!==core.LIMIT_WARNING);
    if(warnings.length)readout.textContent += ' '+warnings.join(' ');
    status.textContent='World ready. Use the arrow keys or touch controls to walk.';showSession();
  }catch(err){status.textContent=job.signal.aborted?'Scan cancelled.':err.message||'Unable to open this repository.'}
  finally{job=null;launch.disabled=false;cancel.hidden=true}
});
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
    replace(cards,fragment);
  }catch{replace(cards,el('p','empty fine','The world index could not be loaded. Paste a repository above, or reload this page.'))}
}
feature();gallery();
// A page cached for Back navigation retains the playable state and controls.
window.addEventListener('pagehide',event=>{if(!event.persisted){job?.abort();closeWorld()}});

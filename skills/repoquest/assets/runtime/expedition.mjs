// Keep public source links, local discoveries and opt-in sound separate from terrain.
import { SHARE_REPOS } from './picks.mjs';
import { hash, list } from './shared.mjs';

// Public provenance is explicit. Local directory names never become outbound links.
function publicSource(repo){
  const source=repo.github, full=source&&source.repository;
  if(typeof full!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_.-]{1,100}$/i.test(full)
     ||/[\s]/.test(full)||['.','..'].includes(full.split('/')[1])||!['scan','gallery'].includes(source.kind)
     ||typeof repo.commit!=='string'||repo.commit.length!==40||!/^[a-f0-9]{40}$/i.test(repo.commit))return null;
  const safePath=path=>typeof path==='string'&&path.length<=4096&&!/[\\\x00-\x1f\x7f]/.test(path)&&path.split('/').every(p=>p&&p!=='.'&&p!=='..');
  const folder=source.sourcePath;
  const ref=source.sourceRef;
  if(folder!==undefined&&(!safePath(folder)||source.kind!=='scan'))return null;
  if(ref!==undefined&&(typeof ref!=='string'||ref.length>512||/[\x00-\x1f\x7f]/.test(ref)||source.kind!=='scan'))return null;
  const commit=repo.commit.toLowerCase();
  // Pages paths are case-sensitive; repository identifiers are not.
  const pick=SHARE_REPOS.find(name=>name.toLowerCase()===full.toLowerCase());
  const route=pick?'r/'+pick+'/?rev=':'?repo='+full+'&rev=';
  let share;try{share='https://metraflaxtech-png.github.io/repoquest/'+route+commit+(source.kind==='scan'?'&scan=1':'')+
    (folder?'&path='+encodeURIComponent(folder):'')+(ref?'&ref='+encodeURIComponent(ref):'');}catch{return null;}
  return {
    share,
    file(path){
      if(typeof path!=='string'||/[\\\x00-\x1f\x7f]/.test(path))return null;
      const parts=path.split('/');if(parts.some(p=>!p||p==='.'||p==='..')||(folder&&!path.startsWith(folder+'/')))return null;
      try{return 'https://github.com/'+full+'/blob/'+commit+'/'+parts.map(encodeURIComponent).join('/');}catch{return null;}
    }
  };
}
// Keep lasting exploration separate from seals earned on one exact chart.
// Neither store contains raw paths, file contents, commit subjects or tokens.
function journal(world,a,sets){
  const repo=world.repo,source=repo.github,remote=typeof source?.repository==='string';
  const origin=remote?source.repository.toLowerCase():'local:'+repo.name;
  const folder=remote?String(source.sourcePath||''):'';
  const filePaths=a.objects.map(o=>o.f.path),regions=a.regions.map(r=>r.key);
  const key='repoquest:journal:1:'+JSON.stringify([origin,folder,repo.commit||'',hash(filePaths.join('\0'))]);
  const exploration=remote?'repoquest:exploration:1:'+JSON.stringify([origin,folder]):null;
  const spaces={visited:filePaths,talked:filePaths,read:filePaths,routes:filePaths,chests:filePaths,
    beaten:[...a.guardians].map(o=>o.f.path),districts:regions,extra:[...a.cycles.keys()].map(k=>'cycle:'+k)};
  const indices=Object.fromEntries(Object.entries(spaces).map(([k,v])=>[k,new Map(v.map((value,i)=>[value,i]))]));
  const lasting=['visited','talked','districts'];
  const tag=p=>p.length.toString(36)+'-'+hash(p).toString(36)+'-'+hash([...p].reverse().join('')).toString(36);
  const tokens=new Map();
  if(exploration)for(const value of [...filePaths,...regions])tokens.set(value,tag(value));
  function load(key,limit){
    try{const raw=window.localStorage.getItem(key);return raw&&raw.length<=limit?JSON.parse(raw)||{}:{};}catch(_){return {};}
  }
  function write(key,data){try{window.localStorage.setItem(key,data);}catch(_){/* Private or full storage: keep playing. */}}
  const record=load(key,128000);
  for(const [k,set] of Object.entries(sets))for(const i of list(record[k]).slice(0,spaces[k].length))
    if(Number.isInteger(i)&&i>=0&&i<spaces[k].length)set.add(spaces[k][i]);
  if(exploration){
    const memory=load(exploration,600000);
    for(const k of lasting){
      const seen=new Set(list(memory[k]).slice(-4096));
      for(const v of spaces[k])if(seen.has(tokens.get(v)))sets[k].add(v);
    }
  }
  let previous='',oldDiscoveries='';
  return ()=>{
    const data=JSON.stringify(Object.fromEntries(Object.entries(sets).map(([k,v])=>
      [k,[...v].map(value=>indices[k].get(value)).filter(Number.isInteger)])));
    if(data!==previous){write(key,data);previous=data;}
    if(!exploration)return;
    const discoveries=Object.fromEntries(lasting.map(k=>[k,[...sets[k]].map(v=>tokens.get(v))]));
    const current=JSON.stringify(discoveries);
    if(current===oldDiscoveries)return;
    const memory=load(exploration,600000);
    for(const k of lasting){
      const valid=list(memory[k]).filter(x=>typeof x==='string'&&/^[a-z0-9]{1,8}-[a-z0-9]{1,8}-[a-z0-9]{1,8}$/.test(x));
      discoveries[k]=[...new Set([...valid,...discoveries[k]])].slice(-4096);
    }
    write(exploration,JSON.stringify(discoveries));oldDiscoveries=current;
  };
}
// One small on-demand synthesizer. Silent until enabled in a player gesture.
function soundscape(){
  let ctx=null,enabled=false,voice=0,next=0,lastStep=0;
  const gaps=[.26,.34,.22,.5,.3,.42,.26,.62],tones=[0,7,3,12,5,10,2,8];
  function pip(hz,seconds,wave,gain,target=hz){
    if(!enabled||!ctx||ctx.state!=='running'||document.hidden)return;
    const now=ctx.currentTime,osc=ctx.createOscillator(),amp=ctx.createGain();
    osc.type=wave;osc.frequency.setValueAtTime(hz,now);osc.frequency.exponentialRampToValueAtTime(target,now+seconds);
    amp.gain.setValueAtTime(.0001,now);amp.gain.exponentialRampToValueAtTime(gain,now+.008);
    amp.gain.exponentialRampToValueAtTime(.0001,now+seconds);osc.connect(amp);amp.connect(ctx.destination);
    osc.onended=()=>{osc.disconnect();amp.disconnect();};osc.start(now);osc.stop(now+seconds+.01);
  }
  return {async toggle(){
      try{if(enabled){enabled=false;await ctx.suspend();return false;}
        const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return false;
        if(!ctx)ctx=new AC();await ctx.resume();enabled=ctx.state==='running';next=0;return enabled;
      }catch(_){enabled=false;return false;}
    },tick(walk){if(!enabled||ctx.state!=='running'||document.hidden)return;const now=ctx.currentTime;
      if(now>=next){pip(196*Math.pow(2,tones[voice]/12),.12,voice%3?'triangle':'square',.023);
        next=now+gaps[voice];voice=(voice+1)%tones.length;}
      if(walk&&now-lastStep>.24){pip(90,.045,'triangle',.04,50);lastStep=now;}
    },hit(ok){pip(ok?570:142,ok?.16:.11,'triangle',.055,ok?810:80);},
    stop(){enabled=false;if(ctx&&ctx.state!=='closed')ctx.close().catch(()=>{});}
  };
}

export { journal, publicSource, soundscape };

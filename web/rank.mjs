// Prioritize small, evidence-backed core samples within the browser’s file and byte limits.
import { wordset, directory, resolvedImports, lex, eligible, compare } from './scan-facts.mjs';

const sourceRoots=wordset('src source lib app cmd pkg crates packages compiler library internal include');
const sampleFolders=wordset('doc docs documentation example examples sample samples demo demos tutorial tutorials');
const testFolders=wordset('test tests spec specs __tests__ fixtures __fixtures__ benchmarks benches');
const projectFiles=wordset('Markdown Text YAML JSON TOML XML Config Make Docker CMake');
export const canSamplePrefix = path => {const lang=eligible(path);return Boolean(lang&&!projectFiles.has(lang))};
const auxiliaryFolders=wordset('typings vscode-dts generated __generated__ codegen');
const districts=new Set(['base','platform','editor','workbench']);
const entryStems=wordset('main __main__ index __init__ lib mod cli app');
function priority(path, name){
  const parts=path.toLowerCase().split('/'), file=parts.pop(), lang=eligible(path);
  const root=parts[0]||'.', stem=file.replace(/\.[^.]+$/,'');
  const district=parts[0]==='src'&&parts[1]==='vs'&&districts.has(parts[2]);
  const group=district?parts.slice(0,3).join('/'):['crates','packages'].includes(root)&&parts.length>1?root+'/'+parts[1]:root;
  const entry=entryStems.has(stem)||stem===name||file==='go.mod';
  let tier;
  if (/\.d\.(?:ts|mts|cts)$|\.pyi$|[.-](?:gen|generated)\.[^.]+$/.test(file)||parts.some(p=>auxiliaryFolders.has(p))) tier=5;
  else if (parts.some(p=>sampleFolders.has(p)) || lang==='Markdown' || lang==='Text') tier=4;
  else if (parts.some(p=>testFolders.has(p)) || /(?:^test[_-]|(?:[._-](?:spec|test))$)/.test(stem)) tier=2;
  else if (file==='go.mod') tier=0; // local Go import roots
  else if (projectFiles.has(lang)) tier=3;
  else if (sourceRoots.has(root)||root===name||parts.some((v,i)=>v==='src'&&parts[i+1]==='main'&&parts[i+2]==='java')||(!parts.length&&(entry||lang==='Go'))) tier=0;
  else tier=1;
  return {tier,group,entry,depth:parts.length};
}

// Use tree paths for the initial walk. If everything fits, keep the original
// lexical read order. Otherwise seed each source district, follow *observed*
// local imports, and draw remaining paths round-robin within each priority.
export function readPlan(paths,name,sampling){
  const lexical=[...paths].sort(compare), tree=new Set(lexical), live=new Set(lexical), seeds=[], ordered=[], nextTargets=[];
  const eligibleTargets=new Set(), promoted=new Set(), treeDirs=new Map(), modules=new Map(), hints=new Map();
  const key=String(name).trim().toLowerCase();
  if(sampling){
    const groups=Array.from({length:6},()=>new Map());
    for(const p of lexical){
      const a=priority(p,key), g=groups[a.tier];
      if(a.tier<=1)eligibleTargets.add(p);
      if(!g.has(a.group))g.set(a.group,[]);
      g.get(a.group).push({path:p,...a});
      // Maven source layout nominates files to read, never final graph edges.
      const java=/(?:^|\/)src\/main\/java\/(.+)\.java$/.exec(p);
      if(java){const fqn='Java:'+java[1].replace(/\//g,'.');if(!hints.has(fqn))hints.set(fqn,[]);hints.get(fqn).push(p)}
      if(p.endsWith('.go')){const d=directory(p);if(!treeDirs.has(d))treeDirs.set(d,[]);treeDirs.get(d).push(p)}
    }
    for(const [tier,g] of groups.entries()){
      const buckets=[...g.keys()].sort(compare).map(k=>g.get(k));
      for(const b of buckets){
        b.sort((a,z)=>Number(z.entry)-Number(a.entry)||a.depth-z.depth||compare(a.path,z.path));
        if(tier===0)seeds.push([b,0]);
      }
      // Removing exhausted buckets avoids a buckets x largest-bucket scan.
      let active=buckets;
      for(let i=0;active.length;i++){
        const more=[];
        for(const b of active){ordered.push(b[i].path);if(i+1<b.length)more.push(b)}
        active=more;
      }
    }
  }
  let si=0, ti=0, oi=0;
  const regular=sampling?ordered:lexical,pending=new Map();
  return {
    planBatch(count,fill=false){
      if(!Number.isInteger(count)||count<1)throw Error('invalid batch size');
      const batch=[];
      while(live.size&&batch.length<count){
        if(si<seeds.length){
          const [bucket,index]=seeds[si++],p=bucket[index].path;
          if(live.delete(p)){pending.set(p,[bucket,index]);batch.push(p)}
          else if(index+1<bucket.length)seeds.push([bucket,index+1]);
          continue;
        }
        if(pending.size&&!fill)break; // Resolve seed retries before walking other files.
        const p=ti<nextTargets.length?nextTargets[ti++]:regular[oi++];
        if(live.delete(p))batch.push(p);
      }
      return batch;
    },
    finishBatch(){
      for(const [bucket,index] of pending.values())if(index+1<bucket.length)seeds.push([bucket,index+1]);
      pending.clear();
    },
    *[Symbol.iterator](){
      while(live.size){const [p]=this.planBatch(1);if(p!==undefined)yield p;this.finishBatch()}
    },
    observe(p,lang,facts){
      pending.delete(p);
      if(!sampling||!live.size)return;
      if(p.slice(p.lastIndexOf('/')+1)==='go.mod'){
        for(const line of facts.clean){const m=/^\s*module\s+["']?([^\s"']+)/.exec(line);if(m){modules.set(directory(p),m[1]);break}}
      }
      const hits=resolvedImports(p,lang,facts,tree,treeDirs,hints,modules);
      for(const target of [...hits].sort(compare)){
        if(live.has(target)&&eligibleTargets.has(target)&&!promoted.has(target)){
          promoted.add(target);nextTargets.push(target);
        }
      }
    },
    observeText(p,txt){if(sampling&&live.size){const lang=eligible(p);this.observe(p,lang,lex(txt,lang))}}
  };
}

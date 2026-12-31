import {ImportRoots} from './import-roots.mjs';
// Prioritize small, evidence-backed core samples within the browser’s file and byte limits.
import { wordset, directory, resolvedImports, lex, eligible, compare } from './scan-facts.mjs';

const sourceRoots=wordset('src source lib app cmd pkg crates packages compiler library internal include');
const sampleFolders=wordset('doc docs documentation example examples sample samples demo demos tutorial tutorials');
const testFolders=wordset('test tests spec specs __tests__ fixtures __fixtures__ testdata benchmarks benches');
const projectFiles=wordset('Markdown Text YAML JSON TOML XML Config Make Docker CMake');
export const canSamplePrefix = path => {const lang=eligible(path);return Boolean(lang&&!projectFiles.has(lang))};
const auxiliaryFolders=wordset('typings vscode-dts generated __generated__ codegen');
const districts=new Set(['base','platform','editor','workbench']);
const entryStems=wordset('main __main__ index __init__ lib mod cli app');
function priority(parts,file,name,lang){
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
  const eligibleTargets=new Set(), promoted=new Set(), treeDirs=new Map(), roots=new ImportRoots(tree), hints=new Map();
  const key=String(name).trim().toLowerCase();
  if(sampling){
    const groups=Array.from({length:6},()=>new Map());
    for(const p of lexical){
      const parts=p.toLowerCase().split('/'),file=parts.pop();
      const a=priority(parts,file,key,eligible(p)), g=groups[a.tier];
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
      roots.observe(p,facts.clean);
      const hits=resolvedImports(p,lang,facts,tree,treeDirs,hints,roots);
      for(const target of [...hits].sort(compare)){
        if(live.has(target)&&eligibleTargets.has(target)&&!promoted.has(target)){
          promoted.add(target);nextTargets.push(target);
        }
      }
    },
    observeText(p,txt){if(sampling&&live.size){const lang=eligible(p);this.observe(p,lang,lex(txt,lang))}}
  };
}

// Quotas start at the implementation boundary. A package collection, Go
// command tree or layered source envelope is a namespace for its children,
// not a separate implementation. Mirrored modules share ONE staging quota.
// A capped area is an upper bound for *every* descendant, at any depth.
const ancillary=wordset('tools scripts tooling extensions examples docs test tests benchmarks e2e contrib hack build packaging');
const wrappers=wordset('src source lib app');
const systems=wordset('init kernel mm fs net arch drivers block security include compiler library staging');
// Terms for low-level interfaces and shared definitions recur across
// system trees even when the tree has no dependency metadata.
const interfaces=wordset('types errno string syscalls uaccess slab module export sched list file mutex spinlock atomic vmalloc thread');
const helpers=wordset('common util utils shared core');
const sharedNames=wordset('types constants errors exceptions events event lifecycle async logger log path uri strings utils helpers common config configuration context actions');
const projectName=repo=>repo.toLowerCase().replace(/\.(?:js|ts|rs|py|go)$/,'');
function shape(roots){
  const kernel=roots.has('kernel')&&roots.has('mm');
  return {kernel,rust:roots.has('compiler')&&roots.has('library')&&roots.has('cargo.toml'),
    go:roots.has('go.mod')||roots.has('pkg')&&roots.has('cmd'),
    unwrap:[...roots].filter(r=>!ancillary.has(r)&&!r.includes('.')).length<4};
}
// An interrupted listing is not evidence that the project has only one
// source envelope. Ignore housekeeping and asset directories unless the
// inventory confirms that they contain real implementations.
const supportFolders=wordset('assets build ci config contrib data doc docs documentation examples fixtures images media packaging scripts site static styles test tests tools vendor website');
function incompleteTree(layout,found,completed,known){
  if(!layout)return false;
  const expected=new Set(found);
  for(const root of layout){
    if(root.startsWith('.')||supportFolders.has(root)||/(?:^|[-_])(?:tests?|docs?|assets)$/.test(root))continue;
    expected.add(root);
  }
  // Unvisited roots may contain source. A successfully exhausted directory
  // with no eligible implementation is different from a missing one.
  // A listed but unreadable implementation is not proof of an empty root.
  const missing=root=>expected.has(root)&&!found.has(root)&&(!completed?.has(root)||known.has(root));
  if(expected.has('cmd')&&expected.has('pkg')){
    if(['cmd','pkg','staging'].some(missing))return true;
  }
  if(expected.has('packages')&&expected.has('compiler')&&['packages','compiler'].some(missing))return true;
  if(found.size<3&&['src','extensions','cli'].every(root=>expected.has(root))&&['src','extensions','cli'].some(missing))return true;
  return expected.size>=4&&found.size<4&&[...expected].some(missing);
}
function areaOf(parts,name,layout){
  if(!parts.length)return '.';
  const [root,child,grandchild]=parts;
  let depth=1;
  if(layout.physical||root==='staging'||root==='include'||layout.kernel)return root;
  if(root==='src'&&child==='vs')depth=3;
  else if(root==='packages'||root==='crates'){
    depth=2;
    if(child===name&&['src','source'].includes(grandchild))depth=4;
  }else if(layout.rust&&(root==='compiler'||root==='library')||
           layout.go&&(root==='pkg'||root==='cmd')||
           layout.unwrap&&(root===name||wrappers.has(root)))depth=2;
  return parts.slice(0,depth).join('/');
}
// Turn the sampled implementation areas into named districts. Prefer a
// recognizable source directory, not eighty independent file islands. Small
// outliers retain their actual top-level folder, never a fabricated path.
export function browserDistricts(files,repo){
  const name=projectName(repo),layout=shape(new Set(files.map(f=>f.path.split('/',1)[0].toLowerCase())));
  const groups=new Map(),sizes=new Map();
  for(const {path} of files){
    const parts=path.split('/'),area=areaOf(parts.slice(0,-1).map(s=>s.toLowerCase()),name,layout);
    const depth=parts.length>2&&['compiler','library'].includes(parts[0].toLowerCase())&&path.endsWith('.rs')?2:area.split('/').length;
    const key=area==='.'?'.':parts.slice(0,depth).join('/');
    groups.set(path,key);sizes.set(key,(sizes.get(key)||0)+1);
  }
  const keep=new Set([...sizes].filter(([k,n])=>k==='.'||!k.includes('/')||n>=3||k.startsWith('src/vs/')&&districts.has(k.slice(7)))
    .sort(([a,x],[b,y])=>directoryRole(a.toLowerCase(),name)-directoryRole(b.toLowerCase(),name)||y-x||compare(a,b)).slice(0,16).map(([k])=>k));
  // Combining small districts for display must not recreate the very
  // concentration the planner prevented.
  const collapsed=new Map();
  for(const [key,n] of sizes){
    const root=key.split('/',1)[0];
    if(key===root||!keep.has(key))collapsed.set(root,n+(collapsed.get(root)||0));
  }
  for(const key of sizes.keys())if(collapsed.get(key.split('/',1)[0])*4>files.length)keep.add(key);
  const regions=new Map();
  for(const {path} of files){
    const area=groups.get(path),key=keep.has(area)?area:path.includes('/')?path.split('/')[0]:'.';
    if(!regions.has(key))regions.set(key,[]);regions.get(key).push(path);
  }
  return [...regions].sort(([a],[b])=>compare(a,b)).map(([name,paths])=>({name,paths:paths.sort(compare)}));
}
function seedRank(parts,file,area,name){
  const stem=file.replace(/\.[^.]+$/,'');
  const local=area==='.'?'':area.split('/').at(-1), rel=parts.length-(area==='.'?0:area.split('/').length);
  const entry=file==='go.mod'?12:['main','lib','__main__'].includes(stem)?9:entryStems.has(stem)?7:
    /(?:^|[.-])(?:main|all)$/.test(stem)?8:stem===local||stem===name?7:0;
  // A deep plug-in's index isn't an entry point for an entire subsystem.
  return entry-Math.max(0,rel)*3+(parts.at(-1)==='common'?1:0);
}
function directoryRole(area,name){
  const a=area.split('/'),root=a[0],last=a.at(-1);
  if(['packages','crates'].includes(root)){
    if(a.some(part=>/(?:^|[-_])(?:devtools|compiled|benchmark|testdata)(?:$|[-_])/.test(part)))return 3;
    if((a[1]===name&&a.length<=3)||['shared','scheduler','core'].includes(a[1])||
       (a[1]?.startsWith(name+'-')&&/[-_](?:dom|reconciler|client|server|core)$/.test(a[1])))return 0;
  }
  if(root==='cmd'&&/(?:^|[-_])(?:apiserver|scheduler|kubelet|proxy|controller-manager)$/.test(last))return 0;
  if(root==='src'&&a[1]==='vs'&&districts.has(last))return 0;
  if(area==='.'||sourceRoots.has(root)||root===name||systems.has(root))return 1;
  return ancillary.has(root)?3:2;
}
// The tree gives sizes and module boundaries, not edges. Prefer coherent
// starting points within an area while the first responses are in flight.
function sourceRanks(rows,{sizeOf,kernel,roots,tree,name,capacity}){
  const workspace=roots.has('compiler')&&roots.has('library'),packageRoot=tree.has(name+'/__init__.py');
  if(!kernel&&!workspace&&!packageRoot)return;
  const children=new Map(),branches=new Map();
  if(workspace){
    // Both foo.rs and foo/mod.rs are children of the same Rust module.
    for(const {path,lang,tier} of rows){
      if(lang!=='Rust'||tier)continue;
      const dir=directory(path.endsWith('/mod.rs')?directory(path):path);
      children.set(dir,(children.get(dir)||0)+1);
    }
    for(const [dir,n] of children){
      const parent=directory(dir);
      branches.set(parent,Math.max(branches.get(parent)||0,n));
    }
  }
  for(const r of rows){
    const size=sizeOf(r.path),file=r.path.slice(r.path.lastIndexOf('/')+1),depth=r.relative;
    if(packageRoot&&r.lang==='Python'){
      // Empty package markers are poor seeds. A real initializer can still
      // be an excellent entry, even when its parent is a plain namespace.
      const entry=file==='__init__.py'||file==='__main__.py';
      r.seed=size?3*Math.log2(1+Math.min(size,65536)/1024)-3*depth+(entry?8:0)+
        (sharedNames.has(file.slice(0,-3))?8:0):-20;
      if(helpers.has(r.area.split('/').at(-1)))r.share=4;
    }else if(kernel&&r.lang==='C'){
      // Prefer concise subsystem names and complete translation units near
      // 16 KiB. Leave room for the headers shared by several implementations.
      const stem=file.slice(0,-2),cost=Math.abs(Math.log2(Math.max(1024,size)/16384));
      if(file.endsWith('.c'))r.seed=(r.seed>0&&size<=65536?4:0)+10-cost-(size>32768?3:0)-Math.min(stem.length,12)/2-depth;
      else if(r.area==='include'){
        r.share=4;
        r.seed=(roots.has(stem)?24:interfaces.has(stem)?16:0)-cost-depth*20;
      }
      else r.seed=-5;
    }else if(workspace&&r.lang==='Rust'&&depth){
      const dir=directory(r.path),entry=file==='lib.rs',module=entry||file==='mod.rs'?dir:r.path.slice(0,-3);
      const root=r.path.split('/',2).join('/')+'/src';
      const cost=Math.abs(Math.log2(Math.max(1024,size)/16384));
      const hub=/^(?:context|interface|common|base|entry|types?|index|builder|parser|utils?|diagnostics?|prelude|errors?)\.rs$/.test(file);
      // Look for crates with both a broad public surface and a nontrivial
      // implementation branch. A flat list of unrelated leaves is weaker.
      const width=Math.min(children.get(root)||0,Math.ceil(capacity/4));
      const breadth=Math.log2(1+width)+Math.log2(1+(branches.get(root)||0));
      r.seed=6*breadth+2*Math.log2(1+(children.get(module)||0))+(entry&&dir===root?6:0)+
        (hub?5:0)+(size>=1024&&size<=56*1024?3:0)-cost-depth*1.5;
    }
  }
}
// Workspace shells tend to export just one file; start with the actual
// application, rendering and service modules.
function scriptRank(parts,file,area,name,size,layered){
  const stem=file.replace(/\.[^.]+$/,'');
  const leaf=parts.at(-1),local=area.split('/').at(-1);
  if(layered){
    const role=/(?:^|[.-])(?:main|app)$|(?:processmain|services|cli|server)$/.test(stem)?9:
      /(?:actions|controller|workbench|commands|service|extensions|manager)$/.test(stem)?5:0;
    return role + (sharedNames.has(stem)?9:0) + Math.min(5,Math.floor(Math.log2(size/1024+1))) +
      (/^(?:common|node|browser|electron-main)$/.test(leaf)?2:0) - Math.max(0,parts.length-4)*2 -
      (size<1800?4:0) - (size>40*1024?5:0);
  }
  const entryPoint=/(?:^|[.-])(?:main|index|app|client|server|router|render)$/.test(stem)||stem===local||stem===name;
  return (entryPoint?3:0)+Math.min(7,Math.floor(Math.log2(size/512+1)))+(parts.includes('src')?2:0)-
    (size<2500?4:0)-Math.max(0,parts.length-5)-(size>512*1024?4:0);
}

// Drop the lowest-ranked member of an oversized district first. Solving for
// the largest feasible quarter gives exactly that result without mutating
// the original plan (a later snapshot may include more completed requests).
function feasibleQuarter(capacity,counts,capped){
  let free=0,limit=Math.floor(capacity/4);
  const sizes=[];
  for(const [area,n] of counts){
    if(capped(area))sizes.push(n);else free+=n;
  }
  while(limit&&sizes.reduce((sum,n)=>sum+Math.min(n,limit),free)<4*limit)limit--;
  return limit;
}
function trim(rows,records,verified,capped){
  const kept=rows.filter(r=>records.has(r.path)&&verified.has(r.path)),counts=new Map();
  for(const {area} of kept)counts.set(area,1+(counts.get(area)||0));
  const limit=feasibleQuarter(kept.length,counts,capped);
  const sample=new Map();counts.clear();
  for(const {path,area} of kept){
    const n=counts.get(area)||0;
    if(capped(area)&&n>=limit)continue;
    counts.set(area,n+1);sample.set(path,records.get(path));
  }
  return sample;
}

// Only tree metadata can change an area's queue. Optional content-addressed
// scores rank listed entries; they never supply a file, its facts or a link.
export function browserReadPlan(paths,repo,capacity,fits=()=>true,seed=null,sizeOf=()=>0,layout=null,_legacy=false,options=null){
  const tree=new Set(paths),name=projectName(repo),hints=options instanceof Map?options:options?.hints;
  const reserved=new Set(Array.isArray(seed)?seed:seed==null?[]:[seed]);
  const roots=new Set(layout??[]),familiesWithCode=new Set(),knownCode=new Set(),entries=[];
  for(const path of tree){
    const lang=eligible(path);if(!lang)continue;
    const parts=path.toLowerCase().split('/'),file=parts.pop(),hint=hints?.get(path)||0;
    const family=parts[0]||'.',descriptor=priority(parts,file,name,lang);
    const generated=lang==='Go'&&(/^(?:zz_generated[._]|generated[._])|[_.](?:generated|gen|pb)\.go$/.test(file)||file==='doc.go');
    const source=!generated&&!projectFiles.has(lang)&&descriptor.tier<5;
    if(source&&family!=='.')knownCode.add(family);
    if(!reserved.has(path)&&!fits(path))continue;
    if(source&&family!=='.')familiesWithCode.add(family);
    roots.add(parts[0]||file);
    entries.push({path,parts,file,lang,hint,family,descriptor,generated,source});
  }
  // Cap physical top-level directories whenever four source families
  // exist. Only a genuinely narrow layout needs namespace expansion.
  const incomplete=options?.incomplete??(!hints&&layout!=null);
  const blocked=incomplete&&incompleteTree(layout,familiesWithCode,options?.completedRoots,knownCode);
  const structure=shape(roots),{kernel}=structure;
  structure.physical=familiesWithCode.size>=4;
  if(roots.has('compiler')&&roots.has('library')&&!structure.rust){
    structure.rust=['compiler','library'].every(root=>entries.some(r=>
      r.family===root&&r.lang==='Rust'&&r.path.endsWith('/src/lib.rs')));
  }
  structure.unwrap=!structure.physical;
  const layered=roots.has('src')&&[...tree].some(p=>p.startsWith('src/vs/'));
  const scripts=!tree.has('go.mod')&&!tree.has('pyproject.toml')&&!tree.has('setup.py')&&
    (layered||roots.has('packages')&&tree.has('package.json'));
  const rows=[],byPath=new Map(),groups=new Map(),areas=new Set();
  for(const {path,parts,file,lang,hint,family,descriptor,generated,source} of entries){
    const size=sizeOf(path),area=areaOf(parts,name,structure),role=directoryRole(area,name);
    const tooling=/(?:^|\/)(?:(?:gulp|grunt)file\.[cm]?js|[^/]+\.config(?:[.][^/]*)?)$/i.test(path);
    const tier=generated?5:descriptor.tier<=1?(role===3||tooling?1:0):descriptor.tier;
    const relative=parts.length-(area==='.'?0:area.split('/').length);
    const r={path,lang,tier,role,area,hint,relative,family,depth:parts.length,empty:size===0,
      seed:seedRank(parts,file,area,name),source};
    if(r.source&&area!=='.')areas.add(area);
    if(scripts&&(lang==='TypeScript'||lang==='JavaScript')){
      r.seed=scriptRank(parts,file,area,name,size,layered);
    }
    if(lang==='Go'&&tree.has('go.mod')&&roots.has('pkg')){
      const stem=file.slice(0,-3);
      r.seed+=2*Math.floor(Math.log2(1+Math.min(45000,size)/1800));
      if(/^(?:import(?:s|_.*)|install|plugins|registry|register|scheme|server|controller|instance)$/.test(stem))r.seed+=9;
      else if(/^(?:config|options|scheduler|factory|client|runtime|types|interface|features)$/.test(stem))r.seed+=4;
      if(/(?:^fake_|_(?:unsupported|linux|windows|fake)$)/.test(stem))r.seed-=5;
    }
    if(file==='go.mod'&&tree.has('go.mod'))r.seed+=50;
    rows.push(r);byPath.set(path,r);
    if(!groups.has(area))groups.set(area,{rows:[],i:0,n:0});
    groups.get(area).rows.push(r);
  }
  sourceRanks(rows,{sizeOf,kernel,roots,tree,name,capacity});
  const band=r=>r.path==='go.mod'?-3:r.nominated?-2:r.hint||r.anchor?-1:r.tier;
  const compareRows=(a,b)=>band(a)-band(b)||Number(!!b.anchor)-Number(!!a.anchor)||
    b.hint-a.hint||Number(a.empty)-Number(b.empty)||b.seed-a.seed||a.role-b.role||
    a.depth-b.depth||compare(a.path,b.path);
  if(layered){
    // Preserve the implementation layers even when the entire source
    // envelope must fit into just one of four physical shares.
    const minimum=Math.min(4,Math.floor(capacity/(structure.physical?64:16)));
    for(const district of districts){
      const layer=rows.filter(r=>r.source&&r.path.startsWith('src/vs/'+district+'/'));
      layer.sort(compareRows);
      for(const r of layer.slice(0,minimum))r.anchor=true;
    }
  }
  if(!hints?.size&&structure.physical&&groups.has('crates')){
    // If the whole workspace fits only one share, survey entry points
    // alongside their direct modules rather than collecting unrelated
    // single-file stubs from a long list of crates.
    const crates=new Map();
    for(const r of groups.get('crates').rows){
      if(r.lang!=='Rust'||r.tier)continue;
      const key=r.path.split('/',2).join('/');
      if(!crates.has(key))crates.set(key,[]);
      crates.get(key).push(r);
    }
    const clusters=[];
    for(const files of crates.values()){
      const entry=files.filter(r=>/\/(?:main|lib)\.rs$/.test(r.path)).sort(compareRows)[0];if(!entry)continue;
      const root=directory(entry.path),neighbors=files.filter(r=>r!==entry&&
        directory(r.path.endsWith('/mod.rs')?directory(r.path):r.path)===root);
      clusters.push({entry,neighbors:neighbors.sort(compareRows)});
    }
    const active=clusters.sort((a,b)=>compareRows(a.entry,b.entry)).slice(0,4);
    for(const {entry,neighbors} of active){
      entry.seed=100;
      for(const [i,r] of neighbors.entries())r.seed=90-i;
    }
  }
  for(const group of groups.values())group.rows.sort(compareRows);
  // A genuinely narrow source tree cannot provide four shares. Determine
  // that from the original readable inventory, never from slow responses.
  const strict=areas.size>=4;
  const capped=area=>area!=='.'&&(strict||!options?.exhaustive&&areas.size>1&&
    (area==='staging'||area==='include'||area==='compiler'));
  const quarter=feasibleQuarter(capacity,[...groups].map(([k,g])=>[k,g.rows.length]),capped);
  const order=[],selected=new Set();
  if(hints?.size){
    // A survey score can bring a tree entry into contention, but cannot
    // spend another district's slots. Interleave the resulting queues
    // before any requests leave the worker.
    const candidates=[];
    for(const [area,group] of groups){
      candidates.push(...group.rows.slice(0,capped(area)?quarter:capacity).filter(r=>r.anchor||r.hint||r.path==='go.mod'));
    }
    candidates.sort(compareRows);
    for(const r of candidates.slice(0,capacity))r.nominated=true;
  }else if(structure.rust){
    // Crates are independent compilation units. Favor cohesive module
    // trees over a disconnected survey of one entry per crate.
    for(const root of ['compiler','library']){
      const crates=[...groups].filter(([key])=>key.startsWith(root+'/')).map(([,g])=>g)
        .sort((a,b)=>compareRows(a.rows[0],b.rows[0]));
      for(const crate of crates.slice(0,2))for(const r of crate.rows)if(!r.tier)r.nominated=true;
    }
  }
  const families=new Map();
  function count(r,n){
    groups.get(r.area).n+=n;
    families.set(r.family,(families.get(r.family)||0)+n);
  }
  function take(r){
    order.push(r);selected.add(r.path);count(r,1);return r.path;
  }
  for(const p of reserved)if(byPath.has(p))take(byPath.get(p));
  function choose(){
    if(blocked||selected.size>=capacity)return null;
    let best=null,round;
    for(const [area,group] of groups){
      if(capped(area)&&group.n>=quarter)continue;
      while(group.i<group.rows.length){
        const row=group.rows[group.i];
        if(!selected.has(row.path)&&fits(row.path))break;
        group.i++;
      }
      const r=group.rows[group.i];if(!r)continue;
      // Interleave command, library and mirror families before advancing
      // individual packages. A workspace with a hundred singleton commands
      // still gets staged implementations, not just their manifest.
      const turn=structure.go&&!structure.physical&&areas.size>4?(families.get(r.family)||0)+group.n/(capacity+1):
        group.n/(r.hint?1:r.share||1);
      if(!best||band(r)<band(best)||band(r)===band(best)&&
        (turn<round||turn===round&&compareRows(r,best)<0)){best=r;round=turn;}
    }
    if(!best)return null;
    groups.get(best.area).i++;return take(best);
  }
  return {
    blocked,strict,
    areaOf(path){return byPath.get(path)?.area},
    balance(records,verified=records){return blocked?new Map():trim(order,records,verified,capped)},
    missingAreas(verified){
      const missing=new Set(order.filter(r=>r.source&&r.area!=='.').map(r=>r.area));
      for(const r of order)if(r.source&&verified.has(r.path))missing.delete(r.area);
      return [...missing].sort(compare);
    },
    planBatch(n){const out=[];while(out.length<n){const p=choose();if(p===null)break;out.push(p)}return out},
    finishBatch(){},
    reject(path){if(selected.delete(path))count(byPath.get(path),-1)},
    observeText(path,txt,priorFacts=null){return priorFacts??lex(txt,byPath.get(path).lang)},
    *[Symbol.iterator](){for(let p;(p=choose())!==null;)yield p}
  };
}

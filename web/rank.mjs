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

// GitHub has a strict request budget. Unlike a checkout, the only import counts
// available while choosing the next file are those in files already read.
const ancillary=wordset('tools scripts tooling extensions examples docs test tests benchmarks e2e contrib hack build packaging');
const wrappers=wordset('src source lib app cmd pkg packages crates');
const systems=wordset('init kernel mm fs net arch drivers block security include compiler library staging');
function areaOf(parts,name,kernel){
  if(!parts.length)return '.';
  let depth=1;
  if(kernel)depth=1;
  else if(parts[0]==='staging'&&parts[1]==='src'&&parts.length>=4)depth=4;
  else if(parts[0]==='src'&&parts[1]==='vs')depth=3;
  else if(['packages','crates'].includes(parts[0])){
    depth=2;
    if(parts[1]===name&&['src','source'].includes(parts[2]))depth=4;
  }else if(parts[0]===name||wrappers.has(parts[0]))depth=2;
  return parts.slice(0,depth).join('/');
}
// Turn the sampled implementation areas into named districts. Prefer a
// recognizable source directory, not eighty independent file islands. Small
// outliers retain their actual top-level folder, never a fabricated path.
export function browserDistricts(files,repo){
  const name=repo.toLowerCase().replace(/\.(?:js|ts|rs|py|go)$/,'');
  const roots=new Set(files.map(f=>f.path.split('/')[0])),kernel=roots.has('kernel')&&roots.has('mm');
  const groups=new Map(),sizes=new Map();
  for(const {path} of files){
    const parts=path.split('/'),area=areaOf(parts.slice(0,-1).map(s=>s.toLowerCase()),name,kernel);
    const depth=!kernel&&parts.length>2&&['compiler','library'].includes(parts[0].toLowerCase())?2:area.split('/').length;
    const key=area==='.'?'.':parts.slice(0,depth).join('/');
    groups.set(path,key);sizes.set(key,(sizes.get(key)||0)+1);
  }
  const keep=new Set([...sizes].filter(([k,n])=>k==='.'||!k.includes('/')||n>=3)
    .sort(([a,x],[b,y])=>directoryRole(a.toLowerCase(),name)-directoryRole(b.toLowerCase(),name)||y-x||compare(a,b)).slice(0,16).map(([k])=>k));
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
    const size=sizeOf(r.path),file=r.path.slice(r.path.lastIndexOf('/')+1),depth=r.folders.length-1;
    if(packageRoot&&r.lang==='Python'){
      // Empty package markers are poor seeds. A real initializer can still
      // be an excellent entry, and observed imports always get a vote.
      const entry=file==='__init__.py'||file==='__main__.py';
      r.seed=size?3*Math.log2(1+Math.min(size,65536)/1024)-2*depth+(entry?2:0):-20;
    }else if(kernel&&r.lang==='C'){
      // Prefer concise subsystem names and complete translation units near
      // 16 KiB. Leave room for the headers shared by several implementations.
      const stem=file.slice(0,-2),cost=Math.abs(Math.log2(Math.max(1024,size)/16384));
      if(file.endsWith('.c'))r.seed=(r.seed>0&&size<=65536?4:0)+10-cost-Math.min(stem.length,12)/2-depth;
      else if(r.area==='include')r.seed=(depth<=1&&roots.has(stem)&&size<=32768?8:0)-stem.length-cost-depth;
      else {r.seed=-5;r.localHeader=true;}
    }else if(workspace&&r.lang==='Rust'&&depth){
      const dir=directory(r.path),entry=file==='lib.rs',module=entry||file==='mod.rs'?dir:r.path.slice(0,-3);
      const root=r.path.split('/',2).join('/')+'/src';
      const cost=Math.abs(Math.log2(Math.max(1024,size)/16384));
      const hub=/^(?:context|interface|common|base|entry|types?|index|builder|parser|utils?)\.rs$/.test(file);
      // Look for crates with both a broad public surface and a nontrivial
      // implementation branch. A flat list of unrelated leaves is weaker.
      const width=Math.min(children.get(root)||0,Math.ceil(capacity/4));
      const breadth=Math.log2(1+width)+Math.log2(1+(branches.get(root)||0));
      r.seed=6*breadth+Math.log2(1+(children.get(module)||0))+(entry&&dir===root?6:0)+
        (hub?3:0)+(size>=1024&&size<=56*1024?4:0)-cost-depth*1.5;
      r.rust=true;r.expensive=size>64*1024;
    }
  }
}
function surveyPriority(r){
  // Avoid letting the fastest single response spend the rest of the budget
  // on one huge module or private header. Independent votes still accumulate.
  if(r.rust)return r.seed+6*Math.max(0,Math.min(128,r.votes)-(r.expensive?2:0));
  return r.localHeader&&r.votes===1?0:Math.min(r.votes,128);
}

// Workspace shells tend to export just one file; start with the actual
// application, rendering and service modules, then follow verified imports.
function scriptRank(parts,file,area,name,size,layered){
  const stem=file.replace(/\.[^.]+$/,'');
  const leaf=parts.at(-1),local=area.split('/').at(-1);
  if(layered){
    const role=/(?:^|[.-])(?:main|app)$|(?:processmain|services|cli|server)$/.test(stem)?9:
      /(?:actions|controller|workbench|commands|service|extensions|manager)$/.test(stem)?5:0;
    return role + Math.min(5,Math.floor(Math.log2(size/1024+1))) +
      (/^(?:common|node|browser|electron-main)$/.test(leaf)?2:0) - Math.max(0,parts.length-4)*2 -
      (size<6000?4:0) - (size>64*1024?2:0);
  }
  const entryPoint=/(?:^|[.-])(?:main|index|app|client|server|router|render)$/.test(stem)||stem===local||stem===name;
  return (entryPoint?3:0)+Math.min(7,Math.floor(Math.log2(size/512+1)))+(parts.includes('src')?2:0)-
    (size<2500?4:0)-Math.max(0,parts.length-5)-(size>512*1024?4:0);
}

// A staged module belongs to the workspace mirror, not a separate district
// for quota purposes. Other implementation roots can have many independent
// packages or commands.
const surveyArea=area=>area.startsWith('staging/')?'staging':area;
function balancedGoSample(order,records,verified,strict){
  // A family that fit when requests started can exceed its share if another
  // request expired. Recompute the largest feasible quarter from real text,
  // keeping each group's planned order rather than network arrival order.
  const groups=new Map();
  for(const {path,area} of order)if(verified.has(path)){
    const key=surveyArea(area);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(path);
  }
  // Sparse workspaces may have just one command and one library. Their
  // ordinary areas are soft targets, but the mirror is still one quarter.
  const many=strict&&[...groups.keys()].filter(a=>a!=='.').length>=4;
  const lists=many?[...groups.values()]:[groups.get('staging')??[]];
  let limit=Math.floor(verified.size/4);
  if(lists.every(g=>g.length<=limit))return records;
  const free=verified.size-lists.reduce((n,g)=>n+g.length,0);
  while(limit&&lists.reduce((n,g)=>n+Math.min(limit,g.length),free)<limit*4)limit--;
  const sample=new Map(records);
  for(const g of lists)for(const p of g.slice(limit))sample.delete(p);
  return sample;
}
export function browserReadPlan(paths,repo,capacity,fits=()=>true,seed=null,sizeOf=()=>0,layout=null,goPlanHints=false){
  const name=repo.toLowerCase().replace(/\.(?:js|ts|rs|py|go)$/,'');
  const tree=new Set(paths),rows=[],areas=new Map(),counts=new Map(),dirs=new Map(),imports=new ImportRoots(tree),hints=new Map(),byPath=new Map();
  function inc(map,key,delta){map.set(key,(map.get(key)||0)+delta)}
  function append(map,key,path){if(!map.has(key))map.set(key,[]);map.get(key).push(path)}
  const roots=new Set([...tree].map(p=>p.split('/',1)[0])),kernel=roots.has('kernel')&&roots.has('mm');
  const layered=roots.has('src')&&[...tree].some(p=>/^src\/vs\/[^/]+\/.*\.[cm]?[jt]sx?$/.test(p));
  // A web client inside a Go or Python project doesn't own the survey.
  const scripts=!tree.has('go.mod')&&!tree.has('pyproject.toml')&&!tree.has('setup.py')&&
    (layered||roots.has('packages')&&tree.has('package.json')&&
      [...tree].some(p=>/^packages\/.*\.[cm]?[jt]sx?$/.test(p)));
  const stagedGo=tree.has('go.mod')&&(roots.has('pkg')&&roots.has('cmd')&&roots.has('staging')||layout?.has('staging')&&layout.has('cmd')&&layout.has('pkg'));
  const roles=new Map();
  for(const path of tree){
    const parts=path.toLowerCase().split('/'),file=parts.pop(),lang=eligible(path);
    const a=priority(parts,file,name,lang),area=areaOf(parts,name,kernel);
    if(!roles.has(area))roles.set(area,directoryRole(area,name));
    const role=roles.get(area);
    const folders=[area],first=area==='.'?0:area.split('/').length;
    for(let i=first+1;i<=parts.length;i++)folders.push(parts.slice(0,i).join('/'));
    // Strong source roots and ordinary top-level subsystem directories compete
    // in one pool; tests, declarations and documentation are fallback only.
    const generatedGo=lang==='Go'&&(/^(?:zz_generated[._]|generated[._])|[_.](?:generated|gen|pb)\.go$/.test(file)||file==='doc.go');
    const tooling=/(?:^|\/)(?:(?:gulp|grunt)file\.[cm]?js|[^/]+\.config(?:[.][^/]*)?)$/i.test(path);
    const tier=generatedGo?5:a.tier<=1?(role===3||tooling?1:0):a.tier;
    // A substantial implementation is a better starting point than a
    // one-line wrapper. Sizes only guide reads; they never become roads.
    const weight=(roots.has('packages')||tree.has('go.mod')&&roots.has('pkg'))&&
      ['Go','TypeScript','JavaScript'].includes(lang)?Math.floor(Math.log2(1+Math.min(45000,sizeOf(path))/1800)):0;
    const basename=file.slice(0,-3);
    const gather=lang==='Go'&&tree.has('go.mod')&&roots.has('pkg')?
      (/^(?:import(?:s|_.*)|install|plugins|registry|register|scheme)$/.test(basename)?9:
       /^(?:server|controller|config|options|scheduler|factory|client|runtime)$/.test(basename)?4:0):0;
    const defs=lang==='Go'&&/^(?:types|interface|register|constants|features|config)\.go$/.test(file)?2:0;
    const moduleStub=file==='go.mod'&&path!=='go.mod'&&!tree.has('go.mod');
    const r={weight,defs,path,lang,tier:moduleStub?3:tier,area,role,folders,seed:seedRank(parts,file,area,name)+gather,depth:parts.length,votes:0,chosen:false};
    if(scripts){
      const size=sizeOf(path),js=lang==='JavaScript'||lang==='TypeScript';
      const app=parts[1]===name&&parts[2]==='src'&&
        ['server','shared','lib','client','core','app','cli','pages'].includes(parts[3]);
      r.primary=layered?area.startsWith('src/vs/'):parts[0]==='packages'&&
        (role===0||app||/(?:^|[-_])(?:bindings|renderer)$/.test(parts[1]));
      r.seed=js?scriptRank(parts,file,area,name,size,layered):r.seed-12;
      r.hub=r.primary&&r.seed>=(layered?14:12);
      r.large=size>48*1024;
    }
    if(stagedGo&&lang==='Go'){
      // Substantial command implementations usually reveal more local
      // imports than the small main wrappers that call them.
      if(parts[0]!=='staging')r.seed+=2*weight+(/^(?:server|controller|manager|instance|core|validation)$/.test(basename)?5:0);
      r.defs+=Math.min(3,weight)-(sizeOf(path)>64*1024?2:0);
      if(basename===parts.at(-1)||basename+'s'===parts.at(-1))r.defs+=2;
      if(/(?:^fake_|_(?:unsupported|linux|windows|fake)$)/.test(basename))r.defs-=5;
    }
    if(tier===0)inc(areas,area,1);
    rows.push(r);byPath.set(path,r);
    if(lang==='Go')append(dirs,directory(path),path);
    const java=/(?:^|\/)src\/main\/java\/(.+)\.java$/.exec(path);
    if(java)append(hints,'Java:'+java[1].replace(/\//g,'.'),path);
  }
  sourceRanks(rows,{sizeOf,kernel,roots,tree,name,capacity});
  // Count available slots, not directory names. Three large areas plus
  // go.mod or a tiny fourth package cannot support four whole quarters.
  const spread=stagedGo&&roots.has('staging'),order=spread?[]:null;
  const slots=new Map(),quarter=Math.floor(capacity/4);
  if(spread)for(const [area,n] of areas)if(area!=='.')inc(slots,surveyArea(area),n);
  // The root module uses one slot, not a whole additional district.
  let strict=spread&&[...slots.values()].reduce((sum,n)=>sum+Math.min(quarter,n),1)>=capacity;
  const connected=roots.has('packages')||tree.has('go.mod')&&roots.has('pkg');
  const majors=[...areas].sort(([a,x],[b,y])=>directoryRole(a,name)-directoryRole(b,name)||
    Math.min(y,100)-Math.min(x,100)||compare(a,b)).slice(0,Math.max(4,Math.min(16,Math.floor(capacity/4)))).map(([k])=>k);
  const major=new Set(majors);let picked=0,metaRead=0;
  // Some monorepos have parallel implementation families (for example
  // programs, libraries and staged modules), each with dozens of children.
  // Cap the family as well when at least three substantial families compete.
  const familySizes=new Map(),families=new Set(),familyCounts=new Map();
  for(const [area,size] of areas){const family=area.split('/')[0];if(family!=='.')inc(familySizes,family,size)}
  for(const [family,n] of familySizes)if(n>=8)families.add(family);
  const useFamilies=families.size>=3;
  // Index each static queue once; observed incoming references are the only
  // dynamic priority inside it. Equal candidates keep their lexical order.
  rows.sort((a,b)=>a.tier-b.tier||b.seed-a.seed||b.weight-a.weight||a.depth-b.depth||compare(a.path,b.path));
  const buckets=new Map();
  for(const row of rows){
    if(!buckets.has(row.area))buckets.set(row.area,{rows:[],nominated:new Set(),cursor:0});
    const bucket=buckets.get(row.area);row.index=bucket.rows.length;bucket.rows.push(row);
  }
  function better(a,b){if(!b)return true;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i];return false}
  function stagedRank(r,first,n){
    // A Go package import may nominate several files. Prefer likely
    // declarations over platform shims; repeated votes eventually saturate.
    const interest=r.votes?2*Math.min(r.votes,5)+r.defs:0;
    const excess=Math.max(0,n+1-Math.ceil((picked+1)/4));
    return [r.tier,r.path==='go.mod'?0:r.metadata?1:2,first?0:1,
      excess,-interest,-r.votes,n,r.role,-r.seed,-r.weight,r.depth,r.index];
  }
  function choose(){
    let winner=null,wRank=null;
    const quota=Math.max(2,Math.ceil((picked+1)/4));
    for(const [area,bucket] of buckets){
      const n=counts.get(area)||0,m=major.has(area),family=area.split('/')[0];
      const occupied=family==='staging'?(familyCounts.get(family)||0):n;
      if((strict||spread&&family==='staging')&&occupied>=Math.ceil((picked+1)/4))continue;
      const familyPressure=useFamilies&&families.has(family)?Math.max(0,(familyCounts.get(family)||0)-quota+1):0;
      function consider(r){
        if(r.chosen||r.metadata&&metaRead>=8||wRank&&r.tier>wRank[0])return null;
        if(!fits(r.path)){r.chosen=true;return null;}
        if(scripts){
          // Target a fifth rather than a quarter: leave headroom for a late
          // or missing response. Don't let votes bypass the area limit.
          // A few substantial boot modules can nominate many shared targets.
          // Avoid spending a whole wave on large, unreferenced siblings.
          const defer=r.large&&(!r.votes&&n>0||picked>=capacity/2&&r.votes<3||picked>=capacity*3/4);
          const rank=[r.tier,Math.max(0,n-Math.floor(capacity/5)+1),r.metadata?0:1,
            m&&r.primary&&n===0?0:1,r.hub&&n<5?0:1,defer?1:0,m&&!familyCounts.has(family)?0:1,
            -Math.min(r.votes,128),m&&n===0?0:1,r.primary?0:1,-r.seed,n,r.role,r.depth,r.index];
          if(better(rank,wRank)){winner=r;wRank=rank}
          return Number(defer); // a smaller unvoted sibling may still win
        }
        let nested=0;
        for(let i=1;i<r.folders.length;i++)nested+=Math.max(0,(counts.get(r.folders[i])||0)-quota+1);
        let rank;
        if(stagedGo)rank=stagedRank(r,m&&n===0,n);
        else if(!connected)rank=[r.tier,r.path==='go.mod'?0:r.metadata?1:2,familyPressure,Math.max(0,n-quota+1),nested,
          m&&n===0?0:1,m&&n<3?0:1,-surveyPriority(r),m?0:1,n,r.role,-r.seed,r.depth,r.index];
        else rank=[r.tier,r.path==='go.mod'?0:r.metadata?1:2,m&&n===0?0:1,
          connected&&r.votes>=2?(tree.has('go.mod')?0:-Math.min(8,r.votes)):1,familyPressure,Math.max(0,n-quota+1),nested,connected&&r.votes?0:1,m&&n<3?0:1,
          -Math.min(r.votes,128),r.votes?-r.defs:0,connected&&r.votes?-r.weight:0,m?0:1,n,r.role,-r.seed,-r.weight,r.depth,r.index];
        if(better(rank,wRank)){winner=r;wRank=rank}
        return nested;
      }
      // All voted candidates can outrank their static neighbours. Among
      // unvoted candidates, however, the first one in an unsaturated
      // subfolder is already the best in that tier. Avoid rescanning a
      // 10,000-file source tree eighty times just to rediscover that fact.
      for(const r of bucket.nominated){
        if(r.chosen)bucket.nominated.delete(r);else consider(r);
      }
      while(bucket.rows[bucket.cursor]?.chosen)bucket.cursor++;
      for(let i=bucket.cursor;i<bucket.rows.length;i++){
        const r=bucket.rows[i];if(wRank&&r.tier>wRank[0])break;
        if(r.chosen||r.votes)continue;
        if(consider(r)===0)break;
      }
    }
    // A district that looked full in the tree can run out of readable
    // entries under the byte budget. Relax only the ordinary-area quota.
    if(!winner&&strict&&picked<capacity){
      strict=false;
      const fallback=choose();
      // Byte exhaustion alone isn't evidence of a sparse layout.
      if(fallback===null)strict=true;
      return fallback;
    }
    return winner?select(winner):null;
  }
  function select(row){
    order?.push(row);
    if(row.metadata)metaRead++;picked++;inc(familyCounts,row.area.split('/')[0],1);row.chosen=true;for(const f of row.folders)inc(counts,f,1);
    return row.path;
  }
  // The transport can have started several pinned entries during the tree
  // walk. Count them once, and never reserve a path outside the final tree.
  for(const path of Array.isArray(seed)?seed:seed===null?[]:[seed]){
    const row=byPath.get(path);if(row&&!row.chosen)select(row);
  }
  const sources=new Map(),seenHits=new Map(),requests=new Map();
  function vote(path,r,facts){
    const seen=seenHits.get(path);
    const hits=resolvedImports(path,r.lang,facts,tree,dirs,hints,imports,null,p=>{
      const v=byPath.get(p);if(!v||v.chosen||v.metadata||metaRead>=8||v.role===3)return;
      // Don't spend rare file slots on every small tool's compiler config
      // just because one wrapper imports an external dependency.
      if(connected&&/\/(?:tsconfig|jsconfig)\.json$/.test(p)){
        if(!requests.has(p))requests.set(p,new Set());requests.get(p).add(path);
        if(requests.get(p).size<2)return;
      }
      v.metadata=true;v.tier=0;v.votes=1;buckets.get(v.area).nominated.add(v);
    },stagedGo&&goPlanHints);
    for(const p of hits){
      const v=byPath.get(p);if(!v||v===r||v.chosen||seen?.has(p))continue;
      v.votes++;seen?.add(p);buckets.get(v.area).nominated.add(v);
    }
  }
  return {
    balance:spread?(records,verified)=>balancedGoSample(order,records,verified,strict):null,
    planBatch(n){const out=[];while(out.length<n){const p=choose();if(p===null)break;out.push(p)}return out},
    finishBatch(){},
    reject(path){picked--;const r=byPath.get(path);inc(familyCounts,r.area.split('/')[0],-1);for(const f of r.folders)inc(counts,f,-1)},
    observeText(path,txt,priorFacts=null){
      const r=byPath.get(path),facts=priorFacts??lex(txt,r.lang);
      if(imports.observe(path,facts.clean)){
        for(const [q,f] of sources)vote(q,byPath.get(q),f);
      }
      if(['TypeScript','JavaScript','Go'].includes(r.lang)){sources.set(path,facts);seenHits.set(path,new Set())}
      vote(path,r,facts);return facts;
    },
    *[Symbol.iterator](){for(let p;(p=choose())!==null;)yield p}
  };
}

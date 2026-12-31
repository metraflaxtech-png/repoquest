// Produce a broad pool of paths, ordering hints and observed syntax. A survey
// never records the game's selections, graph, regions, facts from other pins,
// or executable source.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { compare, directory, eligible, lex, literalJS } from '../scan-facts.mjs';
import { ImportRoots, builtinRoot, builtinSyntax, local } from '../import-roots.mjs';
import { clusterScores } from './clusters.mjs';
import { isSupportPath, coreAreas } from '../rank.mjs';
import { imports, config } from './rank.mjs';
import { resolutionBlockers } from '../survey.mjs';
import { validPath } from '../repository.mjs';

const byScore=([a,x],[b,y])=>y-x||compare(a,b);

function candidates(rows){
  // Avoid pulling entire nested extension distributions into a core survey.
  const sizes=new Map();
  for(const [path] of rows){
    const [family,child]=path.split('/');
    if(family==='extensions')sizes.set(child,(sizes.get(child)||0)+1);
  }
  return rows.filter(([path])=>{
    const [family,child]=path.split('/');
    if(isSupportPath(path))return false;
    if(/(?:^|\/)(?:third-party|vendored|compiled|providers|[^/]*-simulation)(?:\/|$)/i.test(path))return false;
    return family!=='extensions'||sizes.get(child)<=512;
  });
}

function makeIndex(meta,rows,treePaths){
  const byPath=new Map(rows.map(row=>[row[0],row]));
  if(byPath.size!==rows.length)throw Error('Repeated file in survey');
  const sources=new Map(rows.map(row=>[row[0],row[7]]));
  const hasJS=[...sources.keys()].some(p=>['JavaScript','TypeScript'].includes(eligible(p)));
  if(hasJS&&!Array.isArray(treePaths))throw Error('Missing JavaScript path inventory');
  const tree=new Set((treePaths??[...sources.keys()]).filter(validPath));
  const roots=new ImportRoots(tree);
  for(const [p,syntax] of sources)if(config(p)||syntax.includes(builtinSyntax))roots.observe(p,lex(syntax,eligible(p)).clean);
  const areas=coreAreas(sources.keys(),meta.name);
  delete meta.name;
  const graph=imports(sources,tree);
  const scores=clusterScores(graph,areas);
  // In a mixed-language tree also sample substantial secondary toolchains.
  // Otherwise the densest language can crowd out every public binding.
  const families=new Map();
  for(const [p,w] of scores){
    const language=eligible(p)==='TypeScript'?'JavaScript':eligible(p);
    if(!families.has(language))families.set(language,[]);
    families.get(language).push([p,w]);
  }
  for(const rows of families.values()){
    if(rows.length*10<scores.size||rows.some(([,w])=>w>=145))continue;
    const count=Math.min(16,Math.round(80*rows.length/scores.size));
    for(const [p] of rows.sort(byScore).slice(0,count))scores.set(p,208);
  }
  // Keep the module boundaries that make the selected imports meaningful.
  // A high-degree package without its workspace/aliases loses those roads.
  const boundaries=new Map();
  for(const [path,score] of scores){
    if(score<145)continue;
    for(let dir=directory(path);;dir=directory(dir)){
      const prefix=dir?dir+'/':'';
      for(const name of ['go.mod','go.work','package.json','tsconfig.json','jsconfig.json','pnpm-workspace.yaml']){
        const p=prefix+name;
        if(!sources.has(p))continue;
        boundaries.set(p,1+(boundaries.get(p)||0));
      }
      if(!dir)break;
    }
  }
  for(const [p,n] of boundaries){
    const essential=p.endsWith('go.mod')||p.endsWith('go.work')||roots.workspaces.has(p);
    scores.set(p,Math.max(scores.get(p)||0,essential?255:n>=3?Math.min(248,210+n):100));
    // Carry any relative config chain, including a shared base outside
    // the package. A path mapping without that parent is insufficient.
    let current=p;
    for(let depth=0;depth<12;depth++){
      const parent=roots.js.get(current)?.extends;
      if(typeof parent!=='string'||!/^\.{1,2}\//.test(parent))break;
      current=local(directory(current),parent);
      if(!current)break;
      if(!current.endsWith('.json'))current+='.json';
      if(!sources.has(current))break;
      scores.set(current,Math.max(scores.get(current)||0,211));
    }
  }
  for(const [p,source] of sources){
    if(source.includes(builtinSyntax))scores.set(p,255);
  }
  const ranked=[...scores].sort(byScore);
  // Retain alternative neighborhoods for changed paths and less connected
  // areas. No preselected files or edges are stored in the pack.
  const areasKept=new Map(),seeds=[];
  for(const row of ranked){
    const key=areas.get(row[0]);
    if(!areasKept.has(key)&&areasKept.size>=12)continue;
    const count=areasKept.get(key)||0;
    if(count<24){seeds.push(row);areasKept.set(key,count+1)}
  }
  const pool=[...new Map([...ranked.slice(0,112),...seeds,...ranked])];
  for(let n=Math.min(432,pool.length);n>=160;n-=16){
    const files=[],chosen=new Set(pool.slice(0,n).map(([p])=>p)),dirs=new Set();
    for(const [path,weight] of pool.slice(0,n)){
      const row=byPath.get(path).slice(),lang=eligible(path);
      if(lang==='JavaScript'||lang==='TypeScript'){
        // Keep only observed, resolvable local specifiers. A package name
        // outside this inventory cannot possibly supply a mapped road.
        const facts=lex(row[7],lang);
        row[7]=literalJS(facts).filter(([s,k])=>chosen.has(roots.jsFile(path,s,k)))
          .map(([s,k])=>k==='require'?'require('+JSON.stringify(s)+');':'import '+JSON.stringify(s)+';').join('\n');
        if(builtinRoot(path,facts.clean))row[7]+='\n'+builtinSyntax;
      }
      if(lang==='Go')dirs.add(directory(path));
      files.push([...row,weight]);
    }
    // Unmapped Go neighbors disprove a package's "sole file" shortcut.
    // They are negative evidence only, never read or added to a world.
    const other=[...tree].filter(p=>eligible(p)&&!chosen.has(p)&&
      (p.endsWith('.go')&&dirs.has(directory(p))||/(^|\/)go\.mod$/.test(p))).sort(compare);
    if(other.length>4096)continue;
    files.sort((a,b)=>compare(a[0],b[0]));
    const js=files.some(([p])=>['JavaScript','TypeScript'].includes(eligible(p)));
    const existing=new Set(other),blockers=js?resolutionBlockers(tree,chosen).filter(p=>!existing.has(p)):null;
    if(blockers&&blockers.length>8192)continue;
    const raw=JSON.stringify({version:1,...meta,files,other,...(js?{blockers}:{})})+'\n';
    if(Buffer.byteLength(raw)>1024*1024)continue;
    const packed=gzipSync(raw,{level:9});
    if(packed.length<=120*1024)return packed;
  }
  throw Error('Insufficient coverage within the source index budget');
}

const rows=readFileSync(0,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
const {treePaths,...meta}=rows.pop()??{};
if(!meta?.commit||!meta.tree||!meta.totalFiles)throw Error('Missing source inventory');
process.stdout.write(makeIndex(meta,candidates(rows),treePaths));

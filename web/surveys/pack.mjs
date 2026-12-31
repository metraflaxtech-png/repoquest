// Produce a broad pool of paths, ordering hints and observed syntax. A survey
// never records the game's selections, graph, regions, facts from other pins,
// or executable source.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { compare, directory, eligible, lex, literalJS } from '../scan-facts.mjs';
import { ImportRoots } from '../import-roots.mjs';
import { rankSourceFacts, config } from './rank.mjs';
import { resolutionBlockers } from '../survey.mjs';
import { validPath } from '../repository.mjs';

const root=path=>path.includes('/')?path.split('/')[0]:'.';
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
    if(/(?:^|\/)(?:providers|[^/]*-simulation)(?:\/|$)/i.test(path))return false;
    return family!=='extensions'||sizes.get(child)<=512;
  });
}

function makeIndex(meta,rows,treePaths){
  const byPath=new Map(rows.map(row=>[row[0],row]));
  if(byPath.size!==rows.length)throw Error('Repeated file in survey');
  const sources=new Map(rows.map(row=>[row[0],row[7]]));
  const ranked=[...rankSourceFacts(sources,{physical:true})].sort(byScore);
  const hasJS=[...sources.keys()].some(p=>['JavaScript','TypeScript'].includes(eligible(p)));
  if(hasJS&&!Array.isArray(treePaths))throw Error('Missing JavaScript path inventory');
  const tree=new Set((treePaths??[...sources.keys()]).filter(validPath));
  const roots=new ImportRoots(tree);
  for(const [p,syntax] of sources)if(config(p))roots.observe(p,lex(syntax,eligible(p)).clean);
  const areas=new Map();
  for(const [path,weight] of ranked){
    const key=root(path);
    if(!areas.has(key))areas.set(key,[]);
    areas.get(key).push([path,weight]);
  }
  const queues=[...areas.values()].sort((a,b)=>byScore(a[0],b[0]));
  // Reserve a broad local inventory before filling remaining space with
  // cross-area authorities. Limit compressed wire cost, not just row count.
  const seeds=queues.slice(0,8).flatMap(q=>q.slice(0,32)).sort(byScore);
  const pool=[...new Map([...seeds,...ranked])];
  for(let n=Math.min(432,pool.length);n>=160;n-=16){
    const files=[],chosen=new Set(pool.slice(0,n).map(([p])=>p)),dirs=new Set();
    for(const [path,weight] of pool.slice(0,n)){
      const row=byPath.get(path).slice(),lang=eligible(path);
      if(lang==='JavaScript'||lang==='TypeScript'){
        // Keep only observed, resolvable local specifiers. A package name
        // outside this inventory cannot possibly supply a mapped road.
        row[7]=literalJS(lex(row[7],lang)).filter(([s,k])=>chosen.has(roots.jsFile(path,s,k)))
          .map(([s,k])=>k==='require'?'require('+JSON.stringify(s)+');':'import '+JSON.stringify(s)+';').join('\n');
      }
      if(lang==='Go')dirs.add(directory(path));
      files.push([...row,weight]);
    }
    // Unmapped Go neighbors disprove a package's "sole file" shortcut.
    // They are negative evidence only, never read or added to a world.
    const other=[...sources.keys()].filter(p=>!chosen.has(p)&&
      (p.endsWith('.go')&&dirs.has(directory(p))||/(^|\/)go\.mod$/.test(p))).sort(compare);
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

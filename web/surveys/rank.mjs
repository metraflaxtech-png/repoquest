// Offline only. A broad import survey supplies centrality hints for ranking
// tree paths. The actual graph is resolved again from the chosen files.
import { rankNeighborhoods } from './neighborhoods.mjs';
import { eligible, compare, directory, lex, importResolver } from '../scan-facts.mjs';

export const config=p=>/(^|\/)(?:package\.json|[tj]sconfig(?:[.-][\w.-]+)?\.json|go\.mod|go\.work|pnpm-workspace\.yaml)$/.test(p);
const implementation=p=>!/(?:^|\/)(?:zz_generated\.|generated\.|.*\.pb\.go$|doc\.go$)/.test(p);

export function imports(sources,tree=new Set(sources.keys())) {
  const rows=[],facts=new Map();
  for(const [path,syntax] of sources){
    const language=eligible(path);
    if(!language||!implementation(path))continue;
    rows.push({path,language,symbols:[]});
    facts.set(path,lex(syntax,language));
  }
  const resolve=importResolver(rows,facts,tree);
  const graph=new Map();
  for(const row of rows)graph.set(row.path,[...resolve(row)].filter(p=>p!==row.path));
  return graph;
}

// Combined hubs and authorities: favor both frequently imported definitions
// and implementation files that use them. Retain a local component so a
// smaller subsystem isn't completely eclipsed by one global dependency.
export function rankSourceFacts(sources,{physical=false}={}) {
  const graph=imports(sources);
  const rows=new Map([...graph.keys()].map(path=>[path,{path,neighbors:[],in:0,out:0,value:1}]));
  for(const [path,references] of graph){
    const row=rows.get(path);
    for(const target of references){
      const other=rows.get(target);if(!other)continue;
      row.neighbors.push(other);other.neighbors.push(row);row.out++;other.in++;
    }
  }
  const ranked=[...rows.values()].filter(r=>r.neighbors.length&&!config(r.path));
  for(let i=0;i<5;i++){
    for(const row of ranked)row.next=row.neighbors.reduce((n,q)=>n+q.value,0)**.78;
    const scale=Math.max(1,...ranked.map(r=>r.next));
    for(const row of ranked)row.value=row.next/scale;
  }
  for(const row of ranked){
    row.base=Math.sqrt(row.value)+Math.min(1,(Math.log2(1+row.out)+Math.log2(1+row.in))/12)*.3;
    row.score=row.base;
  }
  // Rank dependency neighborhoods, not a list of independent top degrees.
  // Repeated corroboration from nearby authorities promotes hubs and vice versa.
  const ordered=[];
  for(let n=0;n<Math.min(640,ranked.length);n++){
    let choice=null;
    for(const row of ranked)if(!row.picked&&(!choice||row.score>choice.score||
      row.score===choice.score&&compare(row.path,choice.path)<0))choice=row;
    ordered.push(choice.path);choice.picked=true;
    for(const q of choice.neighbors)q.score+=.115;
  }
  const main=new Map();
  for(const [i,p] of ordered.entries())main.set(p,Math.max(1,Math.round(245/(1+i/130))));
  // Preserve the manifests that make these names resolvable. Prefer the
  // package boundaries that have actual incoming references.
  const importance=new Map();
  for(const [i,p] of ordered.entries()){
    let d=directory(p);
    for(;;){
      const prefix=d?d+'/':'';
      for(const f of ['go.mod','package.json','tsconfig.json','jsconfig.json','pnpm-workspace.yaml']){
        const k=prefix+f;
        if(sources.has(k))importance.set(k,(importance.get(k)||0)+1/(1+i/12)**2);
      }
      if(!d)break;d=directory(d);
    }
  }
  for(const [p,s] of importance)main.set(p,Math.round(95+160*Math.min(1,s*2)));
  return physical?rankNeighborhoods(ranked,main):main;
}

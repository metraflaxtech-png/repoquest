// Score the density of each source area's local neighborhoods. A graph with
// strong dependencies across areas should instead use global hub scores.
import { compare } from '../scan-facts.mjs';

const root=path=>path.includes('/')?path.split('/')[0]:'.';
const localOrder=(a,b)=>b.local.length-a.local.length||compare(a.path,b.path);
function neighborhood(group,width){
  const rows=group.filter(row=>row.local.length).sort(localOrder).slice(0,2048);
  if(rows.length<width)return null;
  const ids=new Map(rows.map((row,i)=>[row,i]));
  const edges=rows.map(r=>r.local.map(q=>ids.get(q)).filter(i=>i!==undefined));
  const degree=new Int32Array(rows.length),seen=new Uint8Array(rows.length);
  let high=0,best=[];
  // Different high-degree start points avoid ranking every file by its
  // distance to one popular but unrelated header.
  for(let start=0;start<Math.min(rows.length,40);start++){
    degree.fill(0);seen.fill(0);
    const pool=[];let score=0;
    function add(i){
      score+=degree[i];pool.push(i);seen[i]=1;
      for(const j of edges[i])degree[j]++;
    }
    function remove(index){
      const i=pool[index];
      score-=degree[i];pool.splice(index,1);seen[i]=0;
      for(const j of edges[i])degree[j]--;
    }
    add(start);
    while(pool.length<width){
      let choice=-1;
      for(let i=0;i<rows.length;i++)if(!seen[i]&&(choice<0||degree[i]>degree[choice]))choice=i;
      add(choice);
    }
    // Replace a weakly connected boundary vertex only when the observed
    // local import count improves, never to reach a target link count.
    for(let pass=0;pass<width;pass++){
      if(score>high){high=score;best=pool.slice()}
      let from=-1,to=-1,gain=0;
      for(let n=0;n<pool.length;n++){
        const i=pool[n];
        for(const j of edges[i])degree[j]--;
        for(let v=0;v<rows.length;v++){
          const delta=degree[v]-degree[i];
          if(!seen[v]&&delta>gain){from=n;to=v;gain=delta}
        }
        for(const j of edges[i])degree[j]++;
      }
      if(gain===0)break;
      remove(from);add(to);
    }
  }
  const core=new Set(best.map(i=>rows[i]));
  const support=r=>r.local.reduce((n,q)=>n+Number(core.has(q)),0);
  return {core,support,density:high/width};
}

export function rankNeighborhoods(rows,weights,width=20){
  const areas=new Map();
  let internal=0,total=0;
  for(const row of rows){
    const key=root(row.path);
    if(key==='.')continue;
    row.local=row.neighbors.filter(q=>key===root(q.path));
    if(!areas.has(key))areas.set(key,[]);
    areas.get(key).push(row);
    internal+=row.local.length;total+=row.neighbors.length;
  }
  // Preserve local breadth even in graphs dominated by shared definitions.
  const enough=[...areas.values()].filter(a=>a.length>=width).length>=4;
  // A module declaration and its replacements are global dependencies.
  // Do not trade those away in favor of a locally dense subpackage.
  const local=enough&&!weights.has('go.mod')&&internal>total*.72;
  const result=local?new Map():new Map(weights);
  for(const group of areas.values()){
    const cluster=local&&neighborhood(group,width);
    for(const row of group){
      const bounded=Math.min(55,row.local.length);
      const hub=weights.get(row.path)||0;
      let value=1+bounded+Math.floor(hub/8);
      if(cluster){
        const count=cluster.support(row);
        if(cluster.core.has(row))value=110+Math.min(144,Math.round(cluster.density*13+count*2));
        else value+=Math.min(18,count);
      }
      result.set(row.path,Math.max(result.get(row.path)||0,value));
    }
  }
  return result;
}

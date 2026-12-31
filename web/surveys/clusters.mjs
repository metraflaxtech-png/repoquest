// Rank a broad candidate inventory using local import neighborhoods. No
// relationships are shipped: the scanner resolves every import again.
import {compare} from '../scan-facts.mjs';

const order=(a,b)=>b.links.length-a.links.length||compare(a.path,b.path);

export function clusterScores(graph, areas, capacity=80){
  const rows=new Map();
  for(const path of graph.keys())rows.set(path,{path,area:areas.get(path),links:[],score:0});
  for(const [path,targets] of graph){
    const row=rows.get(path);
    for(const other of targets){
      const peer=rows.get(other);
      if(peer&&peer!==row){row.links.push(peer);peer.links.push(row)}
    }
  }
  const list=[...rows.values()].filter(x=>x.links.length).sort(order);
  const limit=Math.ceil(capacity/4);
  const candidates=list.slice(0,2400), choices=new Set(list.slice(0,12));
  const regions=new Set();
  for(const r of candidates){
    if(!regions.has(r.area))choices.add(r);
    regions.add(r.area);
    if(choices.size>=32)break;
  }
  let best=[],bestScore=-1;
  // Grow around several seed modules so one heavily imported library can't
  // exclude other mutually-dependent clusters. Degree breaks ties only.
  for(const entry of choices){
    const group=new Map(),picked=new Set();
    for(const row of list)row.score=0;
    function update(row,direction){
      if(direction>0)picked.add(row);else picked.delete(row);
      group.set(row.area,(group.get(row.area)||0)+direction);
      for(const target of row.links)target.score+=direction;
    }
    update(entry,1);
    while(picked.size<capacity){
      let next=null;
      for(const r of candidates)if(!picked.has(r)&&(group.get(r.area)||0)<limit&&(!next||r.score>next.score))next=r;
      if(!next)break;
      update(next,1);
    }
    // Exchange a weak boundary vertex only for a strict improvement. An
    // incoming and an outgoing reference count separately.
    for(let pass=0;pass<capacity;pass++){
      const weakest=new Map();
      for(const r of picked)if(!weakest.has(r.area)||weakest.get(r.area).score>r.score)weakest.set(r.area,r);
      const worst=[...weakest.values()].sort((a,b)=>a.score-b.score);
      let change=0,from,to;
      for(const r of candidates)if(!picked.has(r)){
        const before=(group.get(r.area)||0)>=limit?weakest.get(r.area):worst[0];
        if(!before||r.score<=before.score+change)continue;
        let gain=r.score-before.score;
        for(const t of r.links)if(t===before)gain--;
        if(gain>change){change=gain;from=before;to=r}
      }
      if(!change)break;
      update(from,-1);update(to,1);
    }
    const pool=[...picked],sum=pool.reduce((s,r)=>s+r.score,0);
    if(pool.length>best.length||pool.length===best.length&&sum>bestScore){best=pool;bestScore=sum}
  }
  const inside=new Set(best);
  const ranks=new Map();
  for(const r of list){
    const adjacent=r.links.reduce((n,t)=>n+Number(inside.has(t)),0);
    ranks.set(r.path,(inside.has(r)?145:1)+Math.min(80,adjacent*3)+Math.min(24,Math.ceil(Math.log2(1+r.links.length)*2)));
  }
  return ranks;
}

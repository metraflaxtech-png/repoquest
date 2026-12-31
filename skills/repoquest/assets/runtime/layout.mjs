// Pack files into districts, route their imports, and find walkable paths.
import { clamp, hash, list, noise, owns } from './shared.mjs';
import { habitat, largeLodge, compareSize, LANGUAGE_STYLES, UNKNOWN_STYLE, costume, structure } from './styles.mjs';

import { assignGuardians } from './guardians.mjs';

// The district crest follows the folder's purpose. Named districts take
// precedence over their file extensions (a test in Python is still a test).
function districtKind(key,files,survey){
  const folder=k=>/^(?:[.]github|[.]circleci|[.]buildkite|[.]gitlab|[.]woodpecker|ci|workflows|pipelines)$/.test(k)?5:
    /^(?:tests?|specs?|__tests__|qa|fixtures|benches|benchmarks?)$/.test(k)?1:
    /^(?:doc[s]?|documentation|guides?|manual|wiki)$/.test(k)?2:
    /^(?:assets?|media|public|static|images?|icons?|fonts?|art|textures?)$/.test(k)?4:
    /^(?:[.]?configs?|[.]devcontainer|[.]vscode|[.]husky|settings|scripts?|build|cmake|tools?|infra|devops)$/.test(k)?3:
    /^(?:src|lib|packages?|app|crates|cmd|compiler|internal|include)$/.test(k)?0:-1;
  const wet=k=>/^(?:_?vendor(?:ed|s)?|third[_-]?party|legacy|obsolete|deprecated)$/.test(k);
  const direct=wet(key.toLowerCase())?6:folder(key.toLowerCase());if(direct>=0)return direct;
  // Explicit source subdistricts use their own purpose rather than the src/
  // wrapper that used to give every part of a large repository one biome.
  if(key.includes('/')){const leaf=key.toLowerCase().split('/').at(-1),nested=wet(leaf)?6:folder(leaf);
    if(nested>=0)return nested;
    if(/^(?:api|apis|server|platform|controllers?|scheduler|kernel|controlplane|runtime)$/.test(leaf))return 3;
    if(/^(?:editor|workbench|client|ui|views?|templates?)$/.test(leaf))return 4;
  }
  // On a public scan the folder's role must survive a partial file read.
  if(survey){
    const parts=key.toLowerCase().split('/');
    if(parts.some(wet))return 6;
    return parts.map(folder).find(v=>v>=0)??(key==='.'?3:0);
  }
  const votes=[0,0,0,0,0,0,0];
  for(const f of files){const parts=f.path.toLowerCase().split('/'),base=parts.pop();
    let kind=parts.some(wet)?6:parts.map(folder).find(v=>v>=0);
    if(kind==null)kind=/^(?:test_|.*[.]test[.])/.test(base)?1:
      /^(?:Markdown|Text)$/.test(f.language)?2:/^(?:Config|Make|JSON|TOML|YAML|Docker|CMake)$/.test(f.language)?3:0;
    votes[kind]++;}
  return votes.indexOf(Math.max(...votes));
}
// Give neighbouring facades distinct painted guild signs even when two
// source files happen to hash to exactly the same roof and floor plan.
function assignCrests(objects){
  const bins=new Map(),size=144;
  for(const o of objects){const bx=Math.floor(o.x/size),by=Math.floor(o.y/size),used=new Set();
    for(let y=by-1;y<=by+1;y++)for(let x=bx-1;x<=bx+1;x++)
      for(const q of bins.get(x+','+y)||[])if(Math.abs(q.x-o.x)<size&&Math.abs(q.y-o.y)<size)used.add(q.crest);
    // Plots are at least 60 px apart horizontally and lanes at least 90 px apart.
    // A 288 px square cannot contain 64 lodges.
    let n=o.s%64;while(used.has(n))n=(n+1)%64;o.crest=n;
    const key=bx+','+by;if(!bins.has(key))bins.set(key,[]);bins.get(key).push(o);
  }
}
// Difference arrays count observed imports sharing each street without
// generating a polyline for every edge in a densely connected world.
function countTraffic(regions,objects,lookup,shelves,bridges){
  const vertical=new Int32Array(shelves.length+1),cross=shelves.map(q=>new Int32Array(q.regions.length+1));
  const add=(d,u,v)=>{if(u===v)return;const lo=Math.min(u,v),hi=Math.max(u,v);d[lo]++;d[hi]--;};
  for(const r of regions){
    r.spineLoads=new Int32Array(r.lanes.length+1);
    r.lanes.forEach((lane,i)=>{lane.row=i+1;lane.loads=new Int32Array(lane.length);});
  }
  for(const o of objects){o.traffic=o.traffic||0;
    for(const dst of new Set(list(o.f.imports))){const q=lookup.get(dst);if(!q||q===o)continue;
      o.traffic++;q.traffic=(q.traffic||0)+1;
      if(o.lane===q.lane)add(o.lane.loads,o.join,q.join);
      else{add(o.lane.loads,0,o.join);add(q.lane.loads,0,q.join);
        if(o.r===q.r)add(o.r.spineLoads,o.lane.row,q.lane.row);
        else{add(o.r.spineLoads,0,o.lane.row);add(q.r.spineLoads,0,q.lane.row);}
      }
      if(o.r.d===q.r.d)add(cross[o.r.d],o.r.c,q.r.c);
      else{add(cross[o.r.d],0,o.r.c);add(cross[q.r.d],0,q.r.c);add(vertical,o.r.d,q.r.d);}
    }
  }
  const sum=d=>{for(let i=1;i<d.length;i++)d[i]+=d[i-1];};sum(vertical);cross.forEach(sum);
  for(const r of regions){
    for(const l of r.lanes)sum(l.loads);sum(r.spineLoads);
    r.quayLeft=r.c?cross[r.d][r.c-1]:0;r.quayRight=cross[r.d][r.c]||0;
    r.north=!r.c&&r.d?vertical[r.d-1]:0;r.through=!r.c?vertical[r.d]:0;
  }
  for(const b of bridges)b.traffic=b.horiz?cross[b.row][b.col-1]:vertical[b.row-1];
}
const roadRadius=n=>n>0?Math.min(6,2+Math.floor(Math.log2(n))):1;
// Keep the standalone atlas's support classification aligned with the
// browser planner. The checked world contains source paths even offline.
const supportNames=new Set('test tests testing testkit testutil testutils testcases testenv unittest unittests mocks spec specs e2e fixture fixtures testdata bench benches benchmark benchmarks script scripts tool tools tooling example examples sample samples doc docs documentation demo demos tutorial tutorials automation __tests__ __fixtures__ __mocks__ __snapshots__ .github'.split(' '));
const supportDir=part=>supportNames.has(part)||/(?:^|[-_])(?:tests?|specs?|e2e|fixtures?|benchmarks?|examples?|demos?|docs?|testdata|automation)(?:[-_]|$)/.test(part);
function isSupportPath(path){
  const parts=path.toLowerCase().split('/'),file=parts.pop();
  return parts.some(supportDir)||supportNames.has(file)||/^(?:test|spec|bench|benchmark)[_.-]|[._-](?:tests?|spec|bench|benchmark|e2e)\.[^.]+$/.test(file);
}
// Imported copies and generated artefacts remain on the map, but shouldn't
// stand in for the project being explored. Prefer implementation over docs
// and test suites; an atlas containing only docs or tests can still have seals.
function guardianTier(f){
  const path=f.path.toLowerCase(),parts=path.split('/'),name=parts.pop();
  if(parts.some(p=>/^(?:_?vendors?|vendored|third[_-]?party|node_modules|_?generated|__generated__|fixtures?|__fixtures__|testdata|test_data|dist|build|coverage)$/.test(p))||
    /(?:^|\/)patched\/pip(?:\/|$)/.test(path)||
    /(?:[.](?:generated|gen|min|bundle)[.]|[.]pb[.]go$|_pb2(?:_grpc)?[.]py$)/.test(name)||
    /^(?:get-pip(?:env)?[.]py|package-lock[.]json|pnpm-lock[.]yaml|yarn[.]lock|cargo[.]lock)$/.test(name))return 2;
  if(isSupportPath(path)||parts.some(p=>/^(?:docs?|documentation|guides?|manual|wiki|_?examples?|samples?|demos?|tutorials?|tests?|testing|specs?|__tests__|benchmarks?|benches|typings|ci|tasks?|workflows?)$/.test(p))||
    /[.]d[.]ts$/.test(name)||/(?:^test[_.-]|[_.-]test[_.-]|[.]spec[.])/.test(name)||
    /^(?:Markdown|Text|YAML|JSON|TOML|XML|Config|Make|Docker|CMake)$/.test(f.language))return 1;
  return 0;
}
function makeAtlas(w){
  const seed=hash((w.repo.name||'')+'@'+(w.repo.commit||'')), files=list(w.files).filter(f=>f&&typeof f.path==='string'), grouped=new Map();
  const declared=new Map();
  for(const r of list(w.regions))if(r&&typeof r.name==='string')for(const path of list(r.paths))
    if(typeof path==='string'&&(r.name==='.'?!path.includes('/'):path.startsWith(r.name+'/'))&&!declared.has(path))declared.set(path,r.name);
  const district=path=>declared.get(path)||(path.includes('/')?path.split('/')[0]:'.');
  for(const f of files){const key=district(f.path);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(f);}
  const survey=owns(w.repo,'primary_language')||w.repo.github?.kind==='scan';
  const landscape=habitat(files,w.repo);
  const regions=[],lookup=new Map(),objects=[];
  const keys=[...grouped.keys()].sort(), gap=22, margin=14;
  // Choose the landing inside the main body of implementation, before
  // choosing its individual doorway. A tiny CLI with an index file should
  // not outrank a broad source container simply for having an entry point.
  const paths=new Set(files.map(f=>f.path));
  const counts=new Map(files.map(f=>[f.path,list(f.imports).filter(p=>p!==f.path&&paths.has(p)).length+
    list(f.imported_by).filter(p=>p!==f.path&&paths.has(p)).length]));
  const roads=f=>counts.get(f.path)||0;
  const priority=f=>{
    const path=f.path.toLowerCase(),bits=path.split('/'),name=bits.pop();
    const entry=/^(?:main|index|app|cli|__main__|__init__|lib|mod|server)\.[^.]+$/.test(name);
    const links=roads(f);
    return (guardianTier(f)===0?16:0)+(entry&&links?12:links?8:entry?6:0)+
      (/^(?:src|source|lib|app|cmd|pkg|crates|packages|internal|include)$/.test(bits[0])?1:0);
  };
  const pathOrder=(a,b)=>a<b?-1:a>b?1:0;
  const weight=rows=>rows.reduce((n,f)=>n+priority(f)+Math.min(12,roads(f)),0);
  let choices=files.filter(f=>guardianTier(f)===0),depth=0;
  // A real majority may extend through more than one wrapper. Once it
  // branches, choose the strongest of the actual mapped source districts.
  while(choices.length){
    const branches=new Map();
    for(const f of choices){
      const parts=f.path.split('/'),key=depth<parts.length-1?parts[depth]:'';
      if(!branches.has(key))branches.set(key,[]);
      branches.get(key).push(f);
    }
    const ranked=[...branches].sort(([ka,aa],[kb,bb])=>bb.length-aa.length||weight(bb)-weight(aa)||pathOrder(ka,kb));
    const [key,pool]=ranked[0];
    if(!key||(!(pool.length*2>choices.length)&&depth!==0))break;
    if(pool.length===choices.length&&pool.every(f=>f.path.split('/').length<=depth+2))break;
    choices=pool;depth++;
  }
  // Evenly distributed maps still start in a core district. Prefer a busy
  // substantial one, but preserve stable path ordering when facts tie.
  if(choices.length){
    const main=new Map();
    for(const f of choices){
      const key=district(f.path);if(!main.has(key))main.set(key,[]);main.get(key).push(f);
    }
    choices=[...main.values()].sort((a,b)=>b.length-a.length||weight(b)-weight(a)||
      pathOrder(district(a[0].path),district(b[0].path)))[0];
  }else choices=files;
  let landing=null,best=-1;
  for(const f of choices){const rank=priority(f);if(rank>best||
    rank===best&&landing&&roads(f)>roads(landing)||
    rank===best&&landing&&roads(f)===roads(landing)&&pathOrder(f.path,landing.path)<0){landing=f;best=rank;}}
  const entryKey=landing?district(landing.path):null,hist=w.history||{};
  const archiveCount=Math.min(5,list(hist.contributors).length)+Math.min(5,list(hist.deleted).length);
  const archiveSlots=width=>Math.max(1,Math.min(10,Math.floor((width-56)/18)+1));
  const laneStep=85,laneStart=120;
  for(const [i,k] of keys.entries()){
    const g=grouped.get(k),cols=Math.min(g.length,clamp(Math.ceil(Math.sqrt(g.length*1.25)),1,24)),rows=Math.ceil(g.length/cols);
    const w=Math.max(146,cols*75+48+(cols>=3?58:0)),h=rows*laneStep+82+(k===entryKey&&archiveCount>archiveSlots(w)?26:0);
    regions.push({id:i,key:k,files:g,cols,rows,w,h,lanes:[],squares:[],
      bio:districtKind(k,g,survey),landscape,homes:[],deco:[]});}
  // Pack tall districts first. Each shelf has its own width and a single
  // west spine: unlike a rectangular grid, a large district doesn't impose
  // its dimensions on every district in the same column.
  const limit=Math.max(146,...regions.map(r=>r.w),Math.ceil(Math.sqrt(regions.reduce((v,r)=>v+(r.w+gap)*(r.h+gap),0)*1.45)));
  const shelves=[];
  for(const r of regions.slice().sort((l,r)=>r.h-l.h||r.w-l.w||l.id-r.id)){
    let row=shelves.find(q=>q.w+gap+r.w<=limit);
    if(!row){row={w:0,h:r.h,regions:[]};shelves.push(row);}
    r.c=row.regions.length;row.w+=(r.c?gap:0)+r.w;row.regions.push(r);
  }
  let bottom=margin,width=0;
  const bridges=[];
  for(const [i,row] of shelves.entries()){
    let left=margin;
    for(const r of row.regions){r.d=i;r.x=left;r.y=bottom;r.gate=r.y+43;
      if(r.c)bridges.push({x:left-gap-8,y:r.gate-4,w:gap+16,h:11,horiz:true,row:i,col:r.c});
      left+=r.w+gap;
    }
    if(i)bridges.push({x:margin+19,y:bottom-gap-8,w:12,h:gap+16,horiz:false,row:i});
    width=Math.max(width,row.w);bottom+=row.h+gap;
  }
  for(const r of regions){
    const district=noise(r.id,63,seed),spine=r.x+25;
    for(let row=0;row<r.rows;row++){
      const v=noise(row,44,district),bendAfter=1+v%Math.max(1,r.cols-1),lane=[];
      const count=Math.min(r.cols,r.files.length-row*r.cols),hasSquare=count>=3;
      const first=r.cols===1?Math.floor(r.w/2):61+(r.cols>=3&&row%2?29:0);
      let prevX=spine,prevY=0;
      for(let col=0;col<count;col++){
        const f=r.files[row*r.cols+col],s=hash(f.path),j=k=>noise(k,62,s);
        if(lookup.has(f.path))continue;
        const x=r.x+first+col*75+(hasSquare&&col>=bendAfter?28:0)+v%13-6+j(1)%15-7;
        const middle=r.y+laneStart+row*laneStep;
        const laneY=middle+Math.round(15*Math.sin(v%19+col*.95))+j(2)%7-3;
        const scale=Math.floor(Math.log2(1+(+f.lines||0))),wall=largeLodge(f)?26:clamp(13+scale+j(5)%9-4,12,26);
        // Never place a tall lodge on the previous lane, even at opposite
        // extremes of two bends. The north landing is likewise always clear.
        const y=Math.max(laneY-15-j(3)%16,(row?middle-laneStep+18:r.gate)+wall+5);
        const o={x,y,r,f,s,lane,half:largeLodge(f)?21:clamp(12+Math.floor(scale/2)+j(4)%7-3,12,21),
          wall,design:j(6),prop:j(7)%6,propSide:j(8)%2?1:-1};
        if(!lane.length)lane.push([spine,laneY]);
        else{
          // A stepped curve, halfway between plots where even wide facades
          // leave a clear turning lane. Art and import trails use these same corners.
          const cx=Math.round((x+prevX)/2);
          const span=x-prevX,steps=clamp(Math.ceil(Math.abs(laneY-prevY)/3),1,8);
          for(let k=1;k<=steps;k++){
            const xx=Math.round(prevX+span*(.21+.58*k/(steps+1))),yy=Math.round(prevY+(laneY-prevY)*k/steps);
            lane.push([xx,lane[lane.length-1][1]]);
            if(lane[lane.length-1][1]!==yy)lane.push([xx,yy]);
          }
          const cy=Math.round((prevY+laneY)/2),plant=j(9);
          if(hasSquare&&col===bendAfter){r.squares.push({x:cx,y:cy,n:v});
            r.deco.push({x:cx-5,y:cy-27,n:plant});}
          else if(span>=73&&plant%3===0)r.deco.push({x:cx,y:cy-36,n:plant});
        }
        lane.push([x,laneY]);o.join=lane.length-1;prevX=x;prevY=laneY;
        o.role=structure(f);o.art=owns(LANGUAGE_STYLES,f.language)?LANGUAGE_STYLES[f.language]:UNKNOWN_STYLE;o.keeper=costume(s);
        lookup.set(f.path,o);r.homes.push(o);objects.push(o);
      }
      if(lane.length)r.lanes.push(lane);
    }
    // Border groves and the open, unused end of a short lane. Keep crowns
    // clear of doors, the crossings, the archive and the district landmark.
    for(let j=0;j<r.w/42;j++){const v=noise(j,82,district),x=r.x+44+j*41+v%12,y=r.y+18+v%13;
      if(x<r.x+r.w-18&&Math.abs(x-r.x-110)>26&&v%3!==0)r.deco.push({x,y,n:v});}
    const last=r.lanes[r.lanes.length-1];if(last){const [x,y]=last[last.length-1];
      for(let j=0;x+60+j*32<r.x+r.w-14;j++){const v=noise(j,48,district);
        r.deco.push({x:x+57+j*32+v%6,y:y-3-v%14,n:v});}}
  }
  assignCrests(objects);countTraffic(regions,objects,lookup,shelves,bridges);
  const largest=rows=>rows.reduce((best,o)=>!best||
    (compareSize(o.f,best.f)||pathOrder(o.f.path,best.f.path))<0?o:best,null);
  const busiest=rows=>rows.reduce((best,o)=>!best||
    (list(best.f.imported_by).length-list(o.f.imported_by).length||pathOrder(o.f.path,best.f.path))<0?o:best,null);
  const giant=largest(objects),hub=busiest(objects);
  const eligible=objects.filter(o=>guardianTier(o.f)<2),source=eligible.filter(o=>guardianTier(o.f)===0);
  const candidates=source.length?source:eligible;
  // Keep secondary encounters rare: at most four castle-size project files,
  // plus the largest and busiest eligible lodges. Preserve the actual map
  // giant and hub for size reporting and dependency ledgers.
  const guardians=new Set(candidates.filter(o=>largeLodge(o.f)||o.f.lines>=450).sort((p,q)=>compareSize(p.f,q.f)||
    (p.f.path<q.f.path?-1:p.f.path>q.f.path?1:0)).slice(0,4));
  const guardianGiant=largest(candidates),guardianHub=busiest(candidates);
  if(guardianGiant)guardians.add(guardianGiant);
  if(guardianHub&&list(guardianHub.f.imported_by).length)guardians.add(guardianHub);
  // Large, densely split codebases deserve a full party even if the sampled
  // modules are small. Pick real implementation files, never padding fixtures.
  if(candidates.length>=20&&guardians.size<4){
    for(const o of candidates.slice().sort((a,b)=>compareSize(a.f,b.f)||(a.f.path<b.f.path?-1:a.f.path>b.f.path?1:0))){
      guardians.add(o);if(guardians.size>=4)break;
    }
  }
  assignGuardians(guardians);
  const cycles=new Map();for(const grp of list(w.cycles)){const g=list(grp).filter(p=>lookup.has(p));for(let i=0;i<g.length;i++)cycles.set(g[i],g[(i+1)%g.length]);}
  const start=landing?lookup.get(landing.path):null;
  if(start){start.entry=true;start.r.arrival=true;}
  const home=start?start.r:regions[0],history=w.history||{}, relics=[];
  const people=list(history.contributors).slice(0,5), dead=list(history.deleted).slice(0,5);
  if(home){
    // Ten real archive entries still fit even in a one-file village.
    // Wrap the garden behind the last street rather than dropping records.
    const slots=archiveSlots(home.w);
    [...people.map(a=>({kind:'statue',a})),...dead.map(a=>({kind:'grave',a}))].forEach((v,i)=>
      relics.push({...v,x:home.x+42+(i%slots)*18,y:home.y+home.h-16-Math.floor(i/slots)*26,r:home}));
  }
  return {seed,regions,objects,lookup,bridges,cycles,giant,hub,guardians,start,relics,
    guardianCandidates:candidates,guardianFloor:files.length>=64&&candidates.length>=6?6:candidates.length>=20?4:0,
    spine:margin+25,width:width+margin*2,height:Math.max(2*margin,bottom+margin-gap)};
}
function landAt(a,x,y){return a.regions.find(r=>x>=r.x+4&&x<r.x+r.w-4&&y>=r.y+5&&y<r.y+r.h-5);}
const inBox=(b,x,y)=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h;
// Traverse actual perpendicular streets. Across districts, trails use the same
// footbridges as the player, including ragged rows at the edge of the atlas.
function streets(a,from,to){
  const points=[[from.x,from.y+5]],r=from.r,dest=to.r;
  const add=(x,y)=>{const prev=points[points.length-1];if(x!==prev[0]||y!==prev[1])points.push([x,y]);};
  if(from.lane===to.lane){
    const step=from.join<=to.join?1:-1;
    for(let i=from.join;;i+=step){add(...from.lane[i]);if(i===to.join)break;}
  }else{
    for(let i=from.join;i>=0;i--)add(...from.lane[i]);
    if(r!==dest){
      add(r.x+25,r.gate);
      if(r.d!==dest.d){add(a.spine,r.gate);add(a.spine,dest.gate);}
      add(dest.x+25,dest.gate);
    }
    for(let i=0;i<=to.join;i++)add(...to.lane[i]);
  }
  add(to.x,to.y+5);return points;
}
const npcPos=o=>({x:o.x+o.half+8,y:o.y+8});
// Short, collision-checked routes over the local viewport. A bounded search
// lets a click go around a lodge without sending the player into the sea.
function walkingPath(player,x,y,canWalk){
  const step=4,tx=Math.round((x-player.x)/step),ty=Math.round((y-player.y)/step);
  if(!canWalk(x,y)||Math.abs(tx)>200||Math.abs(ty)>200)return [];
  const cell=(a,b)=>a+','+b,queue=[[0,0]],back=new Map([[cell(0,0),null]]);
  for(let i=0;i<queue.length&&i<10000;i++){
    const [cx,cy]=queue[i];
    if(cx===tx&&cy===ty){const path=[];let node=[cx,cy];
      while(node){path.push({x:player.x+node[0]*step,y:player.y+node[1]*step});node=back.get(cell(...node));}
      return path.reverse().slice(1);
    }
    const offsets=[[1,0],[-1,0],[0,1],[0,-1]].sort(([a,b],[c,d])=>
      Math.abs(tx-cx-a)+Math.abs(ty-cy-b)-Math.abs(tx-cx-c)-Math.abs(ty-cy-d));
    for(const [dx,dy] of offsets){
      const nx=cx+dx,ny=cy+dy,id=cell(nx,ny);
      if(back.has(id)||nx<Math.min(0,tx)-7||nx>Math.max(0,tx)+7||ny<Math.min(0,ty)-7||ny>Math.max(0,ty)+7)continue;
      if(!canWalk(player.x+(cx+dx/2)*step,player.y+(cy+dy/2)*step)||!canWalk(player.x+nx*step,player.y+ny*step))continue;
      back.set(id,[cx,cy]);queue.push([nx,ny]);
    }
  }
  return [];
}

export { inBox, isSupportPath, landAt, makeAtlas, npcPos, roadRadius, streets, walkingPath };

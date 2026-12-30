// Exercise private drawing/layout functions from the same code as the standalone
// artifact. No globals or debugging API are added to a shipped world.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
const get=(p)=>readFileSync(new URL(p,import.meta.url),'utf8');
import {makeAtlas, roadRadius} from '../skills/repoquest/assets/runtime/layout.mjs';
import {building, civic, tourCaption} from '../skills/repoquest/assets/runtime/render.mjs';
import {pal} from '../skills/repoquest/assets/runtime/shared.mjs';
const palette=pal('overworld');
const fixture=(paths,edges={})=>({repo:{name:'region sampler',commit:null},
  files:paths.map(path=>({path,language:'Python',lines:10,todos:0,imports:edges[path]||[],imported_by:[]}))});

// Normalize each lodge's anchor to the same pixel and composite actual fillRects.
// Compare final pixels (not commands, paths, seeds or generated descriptions).
function plate(draw,mask=false) {
  const width=100,height=100,pixels=new Uint32Array(width*height);
  const ctx={globalAlpha:1,fillRect(x,y,w,h){
    const paint=mask?1:((255<<24)|parseInt(this.fillStyle.slice(1),16))>>>0;
    for(let row=Math.max(y,0);row<Math.min(y+h,height);row++){
      const l=Math.max(x,0),r=Math.min(x+w,width);
      if(l<r)pixels.fill(paint,row*width+l,row*width+r);
    }
  }};
  draw(ctx);return Buffer.from(pixels.buffer);
}

test('folder roles have six distinct landmark silhouettes even without color',()=>{
  const a=makeAtlas(fixture(['src/main.py','tests/abc.py','docs/guide.py',
    'config/configure.py','assets/asset.py','.github/workflows/check.py']));
  const expected=new Map([['src',0],['tests',1],['docs',2],['config',3],['assets',4],['.github',5]]);
  const prints=new Set();
  for(const r of a.regions){
    assert.equal(r.bio,expected.get(r.key));
    const mask=plate(c=>civic(c,50,74,r.bio,palette,0),true);
    assert.ok(mask.some(n=>n!==0));prints.add(mask.toString('base64'));
  }
  assert.equal(prints.size,6);
});

test('shared street segments count real edges, not the number of nearby buildings',()=>{
  const paths=Array.from({length:12},(_,i)=>'src/'+String.fromCharCode(97+i)+'.py');
  const world=fixture(paths),src=makeAtlas(world).regions[0], lane=src.lanes[0];
  const same=src.homes.filter(o=>o.lane===lane), other=src.homes.find(o=>o.lane!==lane);
  assert.ok(same.length>=3&&other);
  const from=same[2].f.path, mid=same[1].f.path, near=same[0].f.path;
  const edges={[from]:[near,mid,other.f.path,near,'absent.py'],[mid]:[near]};
  const a=makeAtlas(fixture(paths,edges)),o=a.lookup.get(from),b=a.lookup.get(mid),d=a.lookup.get(near);
  // The long edge, the mid-to-near edge and cross-street edge use this block.
  assert.equal(o.lane.loads[d.join],3);
  assert.equal(o.lane.loads[b.join],3);
  assert.equal(o.lane.loads[0],1);
  assert.equal(o.traffic,3);assert.equal(b.traffic,2);
  assert.equal(o.lane.loads[o.lane.length-1],0);
  assert.ok(roadRadius(8)>roadRadius(2)&&roadRadius(2)>roadRadius(0));
  assert.equal(a.regions[0].spineLoads[1],1);
});

test('district bridge traffic agrees with an independent geometric route count',()=>{
  const paths=Array.from({length:13},(_,i)=>'d'+String(i).padStart(2,'0')+'/main.py');
  const edges={[paths[1]]:[paths[3],paths[4],paths[9]], [paths[9]]:[paths[2]], [paths[12]]:[paths[0],paths[1]]};
  const a=makeAtlas(fixture(paths,edges));
  assert.ok(a.bridges.some(b=>b.horiz)&&a.bridges.some(b=>!b.horiz));
  const between=(x,l,r)=>Math.min(l,r)<x&&x<=Math.max(l,r);
  for(const b of a.bridges){
    let n=0;
    for(const [from,targets] of Object.entries(edges))for(const path of targets){
      const r=a.lookup.get(from).r,q=a.lookup.get(path).r;
      if(!b.horiz)n+=Number(between(b.row,r.d,q.d));
      else if(q.d===r.d)n+=Number(b.row===r.d&&between(b.col,q.c,r.c));
      else n+=Number(b.row===r.d&&between(b.col,r.c,0)||b.row===q.d&&between(b.col,q.c,0));
    }
    assert.equal(b.traffic,n,'bridge at '+b.x+','+b.y);
  }
});

for(const meta of JSON.parse(get('../web/gallery.json'))){
  test(meta.slug+': neighbouring facades have distinct final pixels',t=>{
    const raw=get('../web/worlds/'+meta.slug+'/index.html');
    const {world,theme}=JSON.parse(raw.split('id="repoquest-data">')[1].split('</script>')[0]);
    const a=makeAtlas(world),repeat=makeAtlas(world);
    assert.equal(a.objects.length,world.files.length);
    const pixels=a.objects.map(o=>plate(c=>building(c,{...o,x:50,y:74},0,pal(theme),theme==='night')));
    let pairs=0;
    for(let i=0;i<a.objects.length;i++){
      const o=a.objects[i],again=repeat.lookup.get(o.f.path);
      assert.deepEqual([o.x,o.y,o.crest],[again.x,again.y,again.crest]);
      for(let j=0;j<i;j++){
        const q=a.objects[j];
        if(Math.abs(o.x-q.x)>=144||Math.abs(o.y-q.y)>=144)continue;
        assert.notEqual(o.crest,q.crest);
        assert.ok(!pixels[i].equals(pixels[j]),o.f.path+' and '+q.f.path);pairs++;
      }
    }
    assert.ok(pairs>0);
    t.diagnostic(a.objects.length+' buildings; '+pairs+' neighbouring pairs');
  });
}

test('tour copy wraps inside the frame, including identifiers without spaces',()=>{
  for(const width of [192,384,512]){
    const height=216,text=[];
    const ctx={save(){},restore(){},fillRect(){},measureText(s){return {width:[...s].length*5.45};},
      fillText(s,x,y){text.push([s,x,y,this.measureText(s).width]);}};
    tourCaption(ctx,{head:'03 KEEPER '+'long_name/'.repeat(32),body:'A broad avenue and '+('object'.repeat(20)+' ').repeat(3)},width,height);
    assert.ok(text.length>2);
    for(const [line,x,y,w] of text){
      assert.ok(line&&x>=8&&x+w<width-8&&y>=12&&y<=height-8);
    }
  }
});

test('a large source prefix keeps its full-size landmark and ranks by known blob size',()=>{
  const src=p=>({path:p,lines:2700,bytes:88000,language:'Python',imports:[],imported_by:[]});
  const obs=(p,bytes)=>({...src(p),lines:1,bytes,scanned_bytes:127000});
  const a=makeAtlas({repo:{name:'atlas',commit:null},files:[src('src/full.py'),
    obs('src/medium.py',149000),obs('src/core.py',173671)]});
  const giant=a.lookup.get('src/core.py'),other=a.lookup.get('src/medium.py');
  assert.equal(a.giant.f.path,'src/core.py');
  for(const o of [giant,other]){assert.equal(o.role,'castle');assert.ok(a.guardians.has(o));
    assert.equal(o.half,21);assert.equal(o.wall,26);}
});

test('canvas underscores stay visible in scaled labels and centered captions',async()=>{
  const {canvasText}=await import('../skills/repoquest/assets/runtime/shared.mjs');
  const strokes=[],labels=[];
  const c={textAlign:'center',measureText:s=>({width:s.length*6}),
    fillText(...v){labels.push(v)},fillRect(...v){strokes.push(v)}};
  canvasText(c,'a__b',100,25,12);
  assert.deepEqual(labels,[['a__b',100,25,12]]);
  assert.deepEqual(strokes,[[97,26,2,1],[100,26,2,1]]);
  c.textAlign='right';canvasText(c,'x_y',50,30);
  assert.deepEqual(strokes.at(-1),[38,31,5,1]);
});

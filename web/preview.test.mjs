import test from 'node:test';
import assert from 'node:assert/strict';
import {previewLoop,workerTour} from './preview.mjs';
function setup(reduced=false,frameCost=0){
  const bus=(props={})=>{const events=new Map();return Object.assign(props,{
    addEventListener(type,fn){if(!events.has(type))events.set(type,new Set());events.get(type).add(fn)},
    removeEventListener(type,fn){events.get(type)?.delete(fn)},
    fire(type){for(const fn of events.get(type)||[])fn()},
    listeners(){return [...events.values()].reduce((n,v)=>n+v.size,0)}})};
  const doc=bus({hidden:false}),button=bus({setAttribute(){}}),motion=bus({matches:reduced}),paletteInput=bus({value:"overworld"}),viewport={},frames=[],palettes=[],source={};
  let ended=0,observer,seq=0,time=200,delay=0,firstFrames=0;const pending=new Map();
  const win={matchMedia:()=>motion,performance:{now:()=>time},setTimeout(fn,ms){delay=ms;pending.set(++seq,fn);return seq},
    clearTimeout(i){pending.delete(i)},IntersectionObserver:class{constructor(callback){observer=callback}observe(){}disconnect(){observer=null}}};
  const controller={seekTour(t,still,palette){frames.push(t);palettes.push(palette);time+=frameCost;return source},endTour(){ended++}};
  const ctx={drawImage(src){assert.equal(src,source)}};
  const stop=previewLoop({canvas:{width:384,height:216,getContext:()=>ctx},button,controller,doc,win,viewport,palette:()=>paletteInput.value,paletteInput,onFrame:()=>{firstFrames++}});
  return {doc,button,motion,frames,palettes,paletteInput,stop,delay:()=>delay,counts:()=>[pending.size,ended],firstFrames:()=>firstFrames,advance(ms){time+=ms;const fn=[...pending.values()][0];pending.clear();fn?.()},
    intersect(yes){observer?.([{target:viewport,isIntersecting:yes}])}};
}
test('previews exact engine frames and cleans up one timer and all subscriptions',()=>{
  const p=setup();assert.deepEqual(p.frames,[0]);assert.deepEqual(p.counts(),[1,0]);p.advance(200);
  assert.equal(p.frames[1],.2);p.button.fire('click');assert.deepEqual(p.counts(),[0,0]);
  p.advance(10000);p.button.fire('click');p.advance(200);assert.equal(p.frames[2],.4);assert.equal(p.firstFrames(),1);
  p.stop();p.stop();assert.deepEqual(p.counts(),[0,1]);assert.equal(p.doc.listeners()+p.button.listeners()+p.motion.listeners(),0);
});
test('reduced motion starts still; explicit Resume, visibility and intersection are respected',()=>{
  const p=setup(true);assert.deepEqual(p.frames,[0]);assert.deepEqual(p.counts(),[0,0]);assert.equal(p.button.textContent,'Resume preview');
  p.button.fire('click');assert.deepEqual(p.counts(),[1,0]);p.doc.hidden=true;p.doc.fire('visibilitychange');assert.deepEqual(p.counts(),[0,0]);
  p.intersect(false);p.doc.hidden=false;p.doc.fire('visibilitychange');assert.deepEqual(p.counts(),[0,0]);
  p.intersect(true);p.intersect(true);assert.deepEqual(p.counts(),[1,0]);p.motion.fire('change');assert.deepEqual(p.counts(),[0,0]);p.stop();
});

test('a paused or reduced-motion preview repaints once for a user-selected palette',()=>{
  const p=setup(true);assert.deepEqual(p.frames,[0]);assert.deepEqual(p.counts(),[0,0]);
  p.paletteInput.value='night';p.paletteInput.fire('change');assert.deepEqual(p.frames,[0,0]);
  assert.deepEqual(p.palettes,['overworld','night']);assert.deepEqual(p.counts(),[0,0]);assert.equal(p.firstFrames(),1);
  p.stop();assert.equal(p.paletteInput.listeners(),0);
});

test('slower paints rest longer without stalling tour time',()=>{
  const fast=setup(false,3),slow=setup(false,60);
  assert.equal(fast.delay(),200);assert.equal(slow.delay(),960);
  slow.advance(960);assert.equal(slow.frames[1],.96);fast.stop();slow.stop();
});

test('worker accepts one frame at a time and releases late bitmaps and pending requests',async()=>{
  const sent=[];let instance,timeouts=0,stopped=0,closed=0;
  const win={OffscreenCanvas:class{},ImageBitmap:class{},Worker:class{
    constructor(url,options){assert.equal(options.type,'module');assert.match(url.pathname,/preview-worker\.mjs$/);instance=this;}
    postMessage(message){sent.push(message);}terminate(){stopped++;}
  },setTimeout(){return ++timeouts;},clearTimeout(){}};
  const tour=workerTour({world:{repo:{}},theme:'night',win});
  const first=tour.seekTour(3.25,false,'autumn');
  await assert.rejects(tour.seekTour(4,false,'autumn'),/unavailable/);
  const image={close(){closed++;}};instance.onmessage({data:{image}});
  assert.equal(await first,image);assert.equal(closed,0);
  instance.onmessage({data:{image}});assert.equal(closed,1);
  const next=tour.seekTour(5,true,'night');tour.endTour();
  await assert.rejects(next,/unavailable/);assert.equal(stopped,1);
  await assert.rejects(tour.seekTour(8),/unavailable/);
  assert.deepEqual(sent.map(r=>r.type),['init','frame','frame']);assert.equal(sent[1].time,3.25);
});

test('worker bitmaps are transferred directly and closed; unsupported contexts keep 2D fallback',()=>{
  for(const supported of [true,false]){
    const calls=[],source={close(){calls.push('close')}};
    const hub={addEventListener(){},removeEventListener(){},setAttribute(){}};
    const win={matchMedia:()=>({...hub,matches:true}),performance:{now:()=>0},setTimeout(){throw Error('paused preview must not schedule a frame')},clearTimeout(){}};
    const controller={offthread:true,seekTour:()=>source,endTour(){calls.push('end')}};
    const canvas={width:384,height:216,getContext(kind){calls.push(kind);return kind==='bitmaprenderer'?(supported?{transferFromImageBitmap(value){assert.equal(value,source);calls.push('transfer')}}:null):{drawImage(value){assert.equal(value,source);calls.push('draw')}}}};
    const stop=previewLoop({canvas,controller,button:{...hub},viewport:{},doc:{...hub},win});
    stop();
    assert.deepEqual(calls,supported?['bitmaprenderer','transfer','close','end']:['bitmaprenderer','2d','draw','close','end']);
  }
});

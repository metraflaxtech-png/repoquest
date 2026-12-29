import test from 'node:test';
import assert from 'node:assert/strict';
import {previewLoop} from './preview.mjs';
function setup(reduced=false){
  const bus=(props={})=>{const events=new Map();return Object.assign(props,{
    addEventListener(type,fn){if(!events.has(type))events.set(type,new Set());events.get(type).add(fn)},
    removeEventListener(type,fn){events.get(type)?.delete(fn)},
    fire(type){for(const fn of events.get(type)||[])fn()},
    listeners(){return [...events.values()].reduce((n,v)=>n+v.size,0)}})};
  const doc=bus({hidden:false}),button=bus({setAttribute(){}}),motion=bus({matches:reduced}),viewport={},frames=[],source={};
  let ended=0,observer,seq=0,time=200;const pending=new Map();
  const win={matchMedia:()=>motion,performance:{now:()=>time},setTimeout(fn){pending.set(++seq,fn);return seq},
    clearTimeout(i){pending.delete(i)},IntersectionObserver:class{constructor(callback){observer=callback}observe(){}disconnect(){observer=null}}};
  const controller={seekTour(t){frames.push(t);return source},endTour(){ended++}};
  const ctx={drawImage(src){assert.equal(src,source)}};
  const stop=previewLoop({canvas:{width:384,height:216,getContext:()=>ctx},button,controller,doc,win,viewport});
  return {doc,button,motion,frames,stop,counts:()=>[pending.size,ended],advance(ms){time+=ms;const fn=[...pending.values()][0];pending.clear();fn?.()},
    intersect(yes){observer?.([{target:viewport,isIntersecting:yes}])}};
}
test('previews exact engine frames and cleans up one timer and all subscriptions',()=>{
  const p=setup();assert.deepEqual(p.frames,[0]);assert.deepEqual(p.counts(),[1,0]);p.advance(100);
  assert.equal(p.frames[1],.1);p.button.fire('click');assert.deepEqual(p.counts(),[0,0]);
  p.advance(10000);p.button.fire('click');p.advance(100);assert.equal(p.frames[2],.2);
  p.stop();p.stop();assert.deepEqual(p.counts(),[0,1]);assert.equal(p.doc.listeners()+p.button.listeners()+p.motion.listeners(),0);
});
test('reduced motion starts still; explicit Resume, visibility and intersection are respected',()=>{
  const p=setup(true);assert.deepEqual(p.frames,[0]);assert.deepEqual(p.counts(),[0,0]);assert.equal(p.button.textContent,'Resume preview');
  p.button.fire('click');assert.deepEqual(p.counts(),[1,0]);p.doc.hidden=true;p.doc.fire('visibilitychange');assert.deepEqual(p.counts(),[0,0]);
  p.intersect(false);p.doc.hidden=false;p.doc.fire('visibilitychange');assert.deepEqual(p.counts(),[0,0]);
  p.intersect(true);p.intersect(true);assert.deepEqual(p.counts(),[1,0]);p.motion.fire('change');assert.deepEqual(p.counts(),[0,0]);p.stop();
});

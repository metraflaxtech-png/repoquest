import test from 'node:test';
import assert from 'node:assert/strict';
import {scanPublicWorld} from './scan-client.mjs';
import {readSessionToken,saveSessionToken} from './session-token.mjs';

class WorkerFixture {
  static last;
  constructor(url,options){WorkerFixture.last=this;this.url=url;this.options=options;this.terminated=false;}
  postMessage(data){this.data=data;}
  terminate(){this.terminated=true;}
  emit(data){this.onmessage({data});}
}
test('worker handles scope/progress/result and terminates without forwarding callbacks',async()=>{
  const seen=[],resolved=[],previews=[];
  const task=scanPublicWorld('org/map',{WorkerClass:WorkerFixture,progress:(...a)=>seen.push(a),
    resolved:v=>resolved.push(v),preview:v=>previews.push(v),token:'fake-session-token',ref:'v1',path:'src'});
  const w=WorkerFixture.last;
  assert.equal(w.options.type,'module');assert.ok(w.url.pathname.endsWith('/scan-worker.mjs'));
  assert.deepEqual(w.data.options,{token:'fake-session-token',ref:'v1',path:'src'});
  w.emit({type:'progress',message:'Reading the tree',detail:{phase:'tree'}});
  w.emit({type:'resolved',source:{repository:'org/map',ref:'v1',path:'src'}});
  assert.equal(w.data.preview,true);w.emit({type:'preview',world:{files:['sample']}});
  assert.equal(w.terminated,false);assert.deepEqual(previews,[{files:['sample']}]);
  w.emit({type:'world',world:{files:[]}});
  assert.deepEqual(await task,{files:[]});assert.ok(w.terminated);
  assert.equal(seen.length,1);assert.equal(resolved.length,1);
  w.emit({type:'progress',message:'late'});w.emit({type:'preview',world:{files:['late']}});assert.equal(seen.length,1);assert.equal(previews.length,1);
});
test('abort kills a worker and ignores late worlds; rate-limit time survives its message',async()=>{
  const controller=new AbortController();
  const task=scanPublicWorld('org/map',{WorkerClass:WorkerFixture,signal:controller.signal});
  const w=WorkerFixture.last;controller.abort();await assert.rejects(task,{name:'AbortError'});assert.ok(w.terminated);
  w.emit({type:'world',world:{files:[1]}});
  const retryAt=Date.now()+10000,other=scanPublicWorld('org/map',{WorkerClass:WorkerFixture});
  WorkerFixture.last.emit({type:'error',name:'RateLimitError',message:'Try after 10s',retryAt});
  await assert.rejects(other,error=>error.name==='RateLimitError'&&error.retryAt===retryAt);
});
test('token storage is an explicit, isolated session store; denied storage stays optional',()=>{
  const values=new Map(),store={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  assert.equal(readSessionToken(store),'');
  assert.ok(saveSessionToken(store,'fake-token'));assert.equal(readSessionToken(store),'fake-token');
  assert.ok(saveSessionToken(store,''));assert.equal(values.size,0);
  assert.equal(readSessionToken(null),'');assert.equal(saveSessionToken(null,'fake-token'),false);
});

test('only an ordinary anonymous scan overlaps its one repository lookup with worker startup',async t=>{
  const prior=globalThis.Worker;
  class Relay extends WorkerFixture{
    packets=[];
    postMessage(packet){this.packets.push(packet);}
  }
  globalThis.Worker=Relay;t.after(()=>{if(prior===undefined)delete globalThis.Worker;else globalThis.Worker=prior;});
  const calls=[],answer=Promise.withResolvers();
  t.mock.method(globalThis,'fetch',(url,init)=>{calls.push([url,init]);return answer.promise;});
  const abort=new AbortController(),task=scanPublicWorld('org/map',{signal:abort.signal});
  const worker=WorkerFixture.last;
  assert.equal(worker.packets[0].initial,'https://api.github.com/repos/org/map');
  assert.equal(calls.length,1);assert.equal(calls[0][0],worker.packets[0].initial);
  const init=calls[0][1];assert.equal(init.credentials,'omit');assert.equal(init.redirect,'follow');
  assert.deepEqual(init.headers,{Accept:'application/vnd.github+json'});
  answer.resolve(Response.json({private:false},{headers:{'x-ratelimit-remaining':'0'}}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(worker.packets[1].type,'metadata');assert.ok(worker.packets[1].body instanceof ReadableStream);
  assert.equal(new Headers(worker.packets[1].headers).get('x-ratelimit-remaining'),'0');
  await worker.packets[1].body.cancel();
  abort.abort();await assert.rejects(task,{name:'AbortError'});assert.ok(init.signal.aborted);
  for(const [input,options] of [['org/map',{token:'fake'}],['org/map',{token:0}],['org/map',{revision:'x'}],
    ['org/map',{ref:'main'}],['org/map',{path:'src'}],['org/map',{limits:{files:16}}],
    ['https://github.com/org/map/tree/main/src',{}],['https://elsewhere.test/org/map',{}]]){
    const other=scanPublicWorld(input,options);const w=WorkerFixture.last;
    assert.ok(!Object.hasOwn(w.packets[0],'initial'));w.emit({type:'world',world:{files:[]}});await other;
  }
  assert.equal(calls.length,1);
});

test('a silent worker cannot extend the deadline by its startup cost',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  class SlowStart extends WorkerFixture{
    constructor(...args){super(...args);t.mock.timers.tick(1300);}
  }
  const seen=[],result=scanPublicWorld('org/map',{WorkerClass:SlowStart,progress:message=>seen.push(message)});
  const worker=WorkerFixture.last;
  assert.equal(worker.data.startedAt,10000);
  const stopped=assert.rejects(result,/timed out/);
  t.mock.timers.tick(8049);assert.equal(worker.terminated,false);
  t.mock.timers.tick(1);await stopped;assert.equal(worker.terminated,true);
  worker.emit({type:'progress',message:'late'});assert.deepEqual(seen,[]);
});

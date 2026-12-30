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
  const seen=[],resolved=[];
  const task=scanPublicWorld('org/map',{WorkerClass:WorkerFixture,progress:(...a)=>seen.push(a),
    resolved:v=>resolved.push(v),token:'fake-session-token',ref:'v1',path:'src'});
  const w=WorkerFixture.last;
  assert.equal(w.options.type,'module');assert.ok(w.url.pathname.endsWith('/scan-worker.mjs'));
  assert.deepEqual(w.data.options,{token:'fake-session-token',ref:'v1',path:'src'});
  w.emit({type:'progress',message:'Reading the tree',detail:{phase:'tree'}});
  w.emit({type:'resolved',source:{repository:'org/map',ref:'v1',path:'src'}});
  w.emit({type:'world',world:{files:[]}});
  assert.deepEqual(await task,{files:[]});assert.ok(w.terminated);
  assert.equal(seen.length,1);assert.equal(resolved.length,1);
  w.emit({type:'progress',message:'late'});assert.equal(seen.length,1);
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

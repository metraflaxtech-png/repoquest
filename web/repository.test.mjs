import test from 'node:test';
import assert from 'node:assert/strict';
import {FAMOUS_REPOS,parseRepo,randomRepository} from './repository.mjs';

test('every picker slot is a distinct canonical repository, never the current choice',()=>{
  const selected=Array.from({length:FAMOUS_REPOS.length},(_,i)=>
    randomRepository('',()=>(i+0.5)/FAMOUS_REPOS.length));
  assert.equal(new Set(selected).size,20);
  assert.deepEqual(selected,FAMOUS_REPOS);
  for(const name of selected){
    const {owner,repo}=parseRepo(name);
    assert.equal(owner+'/'+repo,name);
    for(const roll of [0,.2,.5,.8,.999])
      assert.notEqual(randomRepository(name.toUpperCase(),()=>roll),name);
  }
});

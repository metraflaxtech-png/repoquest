import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {publicSource} from '../skills/repoquest/assets/runtime/expedition.mjs';
import {SHARE_REPOS} from '../skills/repoquest/assets/runtime/picks.mjs';
import {FAMOUS_REPOS,LIMIT_WARNING,earlierRevisionWarning,parseRepo,randomRepository,scanReadout} from './repository.mjs';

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
  for(let i=0;i<FAMOUS_REPOS.length-1;i++)
    assert.notEqual(randomRepository('react/react',()=>(i+.5)/(FAMOUS_REPOS.length-1)),'facebook/react');
});

test('every static share destination is built, including the example outside the picker',()=>{
  const src=fileURLToPath(new URL('./share_cards.py',import.meta.url));
  const cards=JSON.parse(execFileSync(process.env.PYTHON || (process.platform==='win32'?'python':'python3'),
    ['-c','import json, runpy, sys; print(json.dumps(list(runpy.run_path(sys.argv[1])["CARDS"])))',src],{encoding:'utf8'}));
  assert.deepEqual(SHARE_REPOS,[...FAMOUS_REPOS,'vercel/next.js','react/react']);
  assert.deepEqual(cards,SHARE_REPOS);
});

test('canonical casing, pinned building and folder scope survive static world links',()=>{
  const sha='f'.repeat(40),home='https://metraflaxtech-png.github.io/repoquest/';
  for(const repo of SHARE_REPOS){
    const info=publicSource({commit:sha,github:{repository:repo.toUpperCase(),kind:'scan',
      sourceRef:'release/v1',sourcePath:'src/café #'}});
    const url=new URL(info.share+'&file='+encodeURIComponent('src/café #/entry.js'));
    assert.equal(url.origin+url.pathname,home+'r/'+repo+'/');
    assert.deepEqual(Object.fromEntries(url.searchParams),{rev:sha,scan:'1',path:'src/café #',
      ref:'release/v1',file:'src/café #/entry.js'});
  }
  assert.equal(publicSource({commit:sha,github:{repository:'personal/one',kind:'gallery'}}).share,
    home+'?repo=personal/one&rev='+sha);
});

test('readout keeps the mapped count and only an actual revision fallback visible',()=>{
  const commit='a'.repeat(40),requested='b'.repeat(40);
  const limit='The browser time budget ended before all live reads finished.';
  const quota='GitHub limited source reads.';
  const world={repo:{commit,scanned_files:1,total_files:4,truncated:true,tree_sampled:true},
    files:[{}],regions:[{}],warnings:[LIMIT_WARNING,limit,quota]};
  const scanned=scanReadout(world);
  assert.equal(scanned.summary,'1 mapped file.');
  assert.deepEqual(scanned.warnings,[limit,quota]);
  assert.equal(scanned.details,'aaaaaaaa · 1 region. Showing 1 of 4 discovered eligible files. This is a sampled tree, not the full repository. Use the local CLI for a larger map. No history in browser scans. '+limit+' '+quota);
  world.warnings.push(earlierRevisionWarning(requested,commit));
  const fallback=scanReadout(world);
  assert.equal(fallback.summary,'1 mapped file. Showing an earlier confirmed revision.');
  assert.ok(fallback.details.endsWith('The default branch moved to bbbbbbbb. Showing the verified source index at aaaaaaaa instead. Shared links use this revision.'));
  assert.equal(scanReadout(world,{prebuilt:true,rebuild:true}).summary,'1 mapped file.');
  assert.equal(scanReadout(world,{prebuilt:true,rebuild:true}).details,
    'Prebuilt world · aaaaaaaa. Build again below to scan the latest revision.');
  assert.equal(scanReadout({...world,files:[]}).summary,'0 mapped files. Showing an earlier confirmed revision.');
});

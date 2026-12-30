// Replay normalized observations from 80-file samples, not simulated popularity
// or live network timings. Every expected road comes from a complete scan of the
// original pinned blobs (and bounded, complete-line prefixes of larger files).
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import {scan} from '../web/scan.mjs';

for(const [name,minimum] of [['next',150],['react',150],['kube',120]]){
  test('pinned workspace and module imports: '+name,t=>{
    const fixture=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/recorded-scans/'+name+'.imports.json.gz',import.meta.url))));
    assert.match(fixture.commit,/^[a-f\d]{40}$/);assert.ok(fixture.license.length>100);
    const original=process.env.REPOQUEST_IMPORT_SOURCES, tree=new Set(fixture.tree);
    const records=new Map(),expected=new Map(),partialFiles=new Set(),fileSizes=new Map();
    for(const [p,oid,size,bytes,source,imports] of fixture.files){
      assert.ok(tree.has(p));assert.match(oid,/^[a-f\d]{40}$/);expected.set(p,imports);
      if(original){
        const raw=execFileSync('git',['-C',path.join(original,name),'cat-file','blob',fixture.commit+':'+p],
          {maxBuffer:16*1024*1024,env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}});
        assert.equal(raw.length,size);
        assert.equal(createHash('sha1').update('blob '+size+'\0').update(raw).digest('hex'),oid);
        records.set(p,raw.subarray(0,Math.min(size,128*1024)));fileSizes.set(p,size);
        if(bytes<size)partialFiles.add(p);
      }else records.set(p,Buffer.from(source));
    }
    const world=scan(records,{knownPaths:tree,maxFiles:80,maxBytes:2*1024*1024,fileSizes,partialFiles});
    assert.equal(world.files.length,80);
    let count=0;for(const row of world.files){
      assert.deepEqual(row.imports,expected.get(row.path),row.path);count+=row.imports.length;
    }
    assert.ok(count>=minimum);t.diagnostic(count+' unique directed file pairs; '+fixture.repository+' at '+fixture.commit);
  });
}

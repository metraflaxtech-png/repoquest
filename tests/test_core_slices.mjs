// These are actual pinned core-package slices, not an inventory of the whole
// repository or a timing benchmark. Replay optional full blobs from a local
// object store with REPOQUEST_CORE_SOURCES=/path/to/bare-repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {scan} from '../web/scan.mjs';

const names=['next.js','vscode','rust','django','cobra','zod','gson'];
// Each pair is visible in the original files at the pinned revision. The Go
// witnesses are qualified uses of an exported declaration, not package fan-out.
const witnesses={
  'next.js':[['action-async-storage-instance.ts','action-async-storage.external.ts']],
  vscode:[['actions.ts','event.ts']],
  rust:[['ast.rs','attr/data_structures.rs']],
  django:[['__init__.py','aggregates.py']],
  zod:[['api.ts','checks.ts']],
  gson:[['FormattingStyle.java','stream/JsonWriter.java']],
  cobra:[
    ...['cmd_test','man_docs','man_docs_test','man_examples_test','md_docs','md_docs_test','rest_docs','rest_docs_test','util','yaml_docs','yaml_docs_test'].map(n=>['doc/'+n+'.go','command.go']),
    ['doc/man_docs.go','cobra.go'],['doc/man_examples_test.go','cobra.go'],['doc/man_examples_test.go','doc/man_docs.go'],
  ],
};
for(const name of names)test('pinned core package: '+name,t=>{
  const f=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/recorded-scans/'+name+'.core.json.gz',import.meta.url))));
  const data=new Map(),original=process.env.REPOQUEST_CORE_SOURCES;
  assert.match(f.commit,/^[0-9a-f]{40}$/);assert.ok(f.license.length>100);
  for(const [p,oid,size,lines] of f.files){
    assert.ok(!f.scope||p.startsWith(f.scope+'/'));
    let bytes;
    if(original){
      bytes=execFileSync('git',['-C',path.join(original,name+'.git'),'cat-file','blob',f.commit+':'+p],{maxBuffer:8*1024*1024,env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}});
      assert.equal(bytes.length,size);
      assert.equal(createHash('sha1').update('blob '+size+'\0').update(bytes).digest('hex'),oid);
    }else{
      // Projections are not upstream bytes. Use the actual byte sizes/caps
      // for budget tests and no copied implementation code.
      assert.ok(size<8*1024*1024);
      bytes=Buffer.alloc(size,32);const projection=Buffer.from(lines.join('\n')+(lines.length?'\n':''));
      assert.ok(projection.length<=size,p);projection.copy(bytes);
    }
    data.set(p,bytes);
  }
  const world=scan(data,{name,commit:f.commit,maxFiles:80,maxBytes:2*1024*1024});
  const indexed=new Map(world.files.map(r=>[r.path,r]));
  const edges=world.files.flatMap(r=>r.imports.map(to=>{assert.ok(indexed.has(to));return r.path+' -> '+to}));
  t.diagnostic(world.files.length+' core-slice files, '+edges.length+' unique mapped links.');
  t.diagnostic(edges.filter(x=>!x.includes('test')).slice(0,3).join('; '));
  for(const [a,b] of witnesses[name]){const root=f.scope?f.scope+'/':'';assert.ok(indexed.get(root+a)?.imports.includes(root+b),a+' -> '+b)}
  assert.ok(edges.length>=10);
});

// Resolve imports from observed source roots, without a repository name.
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {scan} from './scan.mjs';

const encoder=new TextEncoder();
const bytes=files=>new Map(Object.entries(files).map(([p,s])=>[p,encoder.encode(s)]));
function fixture(files){
  const world=scan(bytes(files));
  const python=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
  const script=fileURLToPath(new URL('../skills/repoquest/scripts/scan.py',import.meta.url));
  const check=`import json,runpy,sys
files={p:s.encode() for p,s in json.load(sys.stdin.buffer).items()}
print(json.dumps(runpy.run_path(sys.argv[1])['scan_files'](files)))`;
  const other=JSON.parse(execFileSync(python,['-c',check,script],{input:JSON.stringify(files)}));
  assert.deepEqual(world,other);
  return Object.fromEntries(world.files.map(row=>[row.path,row.imports]));
}

test('a module std source tree resolves bare imports from its own library and command module',()=>{
  const files={
    'src/go.mod':'module std\n',
    'src/cmd/go.mod':'module cmd\n',
    'src/text/parser/parser.go':'package parser\nimport (\n bytes "bytes"\n "net/url"\n)\nfunc Parse(){ bytes.NewReader(); url.Parse() }',
    'src/bytes/reader.go':'package bytes\nfunc NewReader() {}',
    'src/bytes/writer.go':'package bytes\nfunc NewWriter() {}',
    'src/bytes/generate.go':'//go:build ignore\npackage main\nfunc NewReader() {}',
    'src/net/url/types.go':'package url\ntype Field int',
    'src/net/url/parser.go':'package url\nfunc Parse() {}',
    'src/cmd/client/main.go':'package main\nimport "bytes"\nfunc main(){ bytes.NewWriter() }',
    'src/cmd/lib/util.go':'package lib\nimport "cmd/client"',
    'src/app/go.mod':'module example.net/app',
    'src/app/run.go':'package app\nimport "bytes"\nfunc Run(){ bytes.NewReader() }',
  };
  const rows=fixture(files);
  assert.deepEqual(rows['src/text/parser/parser.go'],['src/bytes/reader.go','src/net/url/parser.go']);
  assert.deepEqual(rows['src/cmd/client/main.go'],['src/bytes/writer.go']);
  assert.deepEqual(rows['src/cmd/lib/util.go'],[]);
  assert.deepEqual(rows['src/app/run.go'],[]);
  const records=bytes(files);records.delete('src/go.mod');
  const unverified=scan(records,{knownPaths:Object.keys(files)});
  assert.deepEqual(unverified.files.find(r=>r.path==='src/cmd/client/main.go').imports,[]);
});

test('a source directory alone never establishes a standard library import',()=>{
  const source='package a\nimport "x"\nfunc A(){ x.Call() }';
  for(const mod of ['module demo','module std']){
    const rows=fixture({'go.mod':mod,'a/a.go':source,'x/x.go':'package x\nfunc Call(){}'});
    assert.deepEqual(rows['a/a.go'],[]);
  }
  const rows=fixture({
    'src/go.mod':'module std','src/pkg/a.go':'package pkg\nimport (\n "other/internal/hidden"\n "other/internal"\n "remote.net/mod"\n "nested"\n "std/x"\n)',
    'src/other/internal/hidden/x.go':'package hidden\nfunc init() {}',
    'src/other/internal/helpers.go':'package internal\nfunc init() {}',
    'src/remote.net/mod/y.go':'package mod\nfunc init() {}',
    'src/nested/go.mod':'module example.net/nested','src/nested/x.go':'package nested\nfunc init() {}',
    'src/x/x.go':'package x\nfunc init() {}',
  });
  assert.deepEqual(rows['src/pkg/a.go'],[]);
});

const boot='lib/internal/bootstrap/loader.js';
const loader=`const { builtinIds } = internalBinding('builtins');
class BuiltinModule {}
function requireBuiltin(id) { return BuiltinModule.map.get(id); }`;
const runtime={
  [boot]:loader,
  'lib/stream.js':"require('internal/queue'); require('buffer'); require('missing');\nfunction local(require){ require('shadow'); }",
  'lib/internal/queue.js':"require('buffer');",
  'lib/internal/nested/package.json':'{}','lib/internal/nested/x.js':"require('buffer');",
  'lib/internal/deps/x.js':"require('buffer');",
  'lib/missing/index.js':'','lib/shadow.js':'','lib/buffer.js':'','app.js':"require('buffer');"
};

test('an observed builtin loader maps exact runtime identifiers, not arbitrary npm imports',()=>{
  const rows=fixture(runtime);
  assert.deepEqual(rows['lib/stream.js'],['lib/buffer.js','lib/internal/queue.js']);
  assert.deepEqual(rows['lib/internal/queue.js'],['lib/buffer.js']);
  for(const p of ['app.js','lib/internal/nested/x.js','lib/internal/deps/x.js'])assert.deepEqual(rows[p],[]);
  const other=fixture({...runtime,[boot]:'/* '+loader+' */'});
  assert.deepEqual(other['lib/stream.js'],[]);
  const records=bytes(runtime);records.delete(boot);
  assert.deepEqual(scan(records,{knownPaths:Object.keys(runtime)}).files.find(r=>r.path==='lib/stream.js').imports,[]);
});

test('offline import observations replay the runtime registry without fabricating symbols',()=>{
  const rows=[...bytes(runtime)].map(([p,b])=>JSON.stringify([p,'a'.repeat(40),b.length,'100644',Buffer.from(b).toString('base64')]));
  const project=fileURLToPath(new URL('./surveys/project.mjs',import.meta.url));
  const projected=execFileSync(process.execPath,[project],{input:rows.join('\n')}).toString().trim().split('\n');
  const records=new Map(),fileSizes=new Map(),indexedFacts=new Map();
  for(const row of projected){
    const [p,,size,,scannedBytes,lines,todos,source]=JSON.parse(row);
    records.set(p,null);fileSizes.set(p,size);indexedFacts.set(p,{scannedBytes,lines,todos,source});
  }
  const replay=scan(records,{fileSizes,indexedFacts});
  const imports=world=>world.files.map(f=>[f.path,f.imports]);
  assert.deepEqual(imports(replay),imports(scan(bytes(runtime))));
  assert.deepEqual(replay.files.find(f=>f.path===boot).symbols,[]);
});

test('a local hyphenated tsconfig inherits only declared paths and respects target precedence',()=>{
  const files={
    'modules/tsconfig-build.json':'{ "compilerOptions": { "paths": { "@team/*": ["./*/index"], "@team/ui": ["./ui/src/main"], }, }, }',
    'modules/client/tsconfig.json':'{"extends":"../tsconfig-build"}',
    'modules/client/app.ts':"import '@team/core';\nexport {render} from '@team/ui';\nimport '@team/other';",
    'modules/core/index.ts':'','modules/ui/index.ts':'','modules/ui/src/main.ts':'','other/index.ts':'',
  };
  const rows=fixture(files);
  assert.deepEqual(rows['modules/client/app.ts'],['modules/core/index.ts','modules/ui/src/main.ts']);
  const knownPaths=[...Object.keys(files),'modules/ui/src/main.js'];
  const [app]=scan(bytes(files),{knownPaths}).files.filter(r=>r.path.endsWith('app.ts'));
  assert.deepEqual(app.imports,['modules/core/index.ts']);
});

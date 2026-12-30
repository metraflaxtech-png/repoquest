import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compare,eligible,scan} from './scan.mjs';
import {validPath} from './repository.mjs';
const encoder=new TextEncoder(), commit='0123456789abcdef0123456789abcdef01234567';
const fixture=new Map(Object.entries({
  'main.py':'\ufefffrom py import service\r\nfrom py import leaf\n# TODO: entry point\n',
  'src/proj/hidden.py':'def run(): pass','program.py':'from proj import hidden\nimport proj.hidden',
  'py/service.py':'from . import leaf\nclass Service: pass\n','py/leaf.py':'from . import service\ndef leaf(): pass\n',
  'py/__init__.py':'','x.js':"import { run } from './pkg';\nconst ignore=\"require(\'./ghost\')\"; // TODO\n",
  'pkg/index.ts':"export {X} from '../x.js'\ninterface Runner {}\n",'ghost.js':'// stub\n',
  'go.mod':'module example.org/demo\n','cmd/main.go':'package main\nimport (\n `example.org/demo/core`\n)\nvar _ core.Field\n',
  'core/core.go':'package core\ntype Field struct {}\n','core/core_test.go':'package core\n',
  'src/lib.rs':'pub mod data;\nuse crate::data::Row;','src/data.rs':'pub struct Row;\n',
  'j/Client.java':'package demo;\nimport demo.Model;\nclass Client {}','j/Model.java':'package demo;\nclass Model {}',
  'cs/Use.cs':'using Data;\nnamespace Client;\nclass Runner {}','cs/Data.cs':'namespace Data;\nclass Thing {}',
  'lib/gem.rb':'require_relative "feature"\nclass Gem\nend','lib/feature.rb':'module Feature\nend',
  'app.php':"<?php\nuse Stuff\\Thing;\nrequire_once __DIR__.'/other.php';",
  'thing.php':'<?php\nnamespace Stuff;\nclass Thing {}','other.php':'<?php',
  'main.c':'#include "helper.h"\nint main() {}','include/helper.h':'/* TODO: proof */\n','cx.cpp':'#include "helper.h"',
  'notes.md':'TODO not a code comment. <!-- FIXME: yes -->','examples/夜.txt':'星\rstar','examples/𐀀.txt':'test','examples/.txt':'test',
  'space-bom.txt':'\ufeff\ufeff','strange.py':'s="TODO"\n# FIXME FIXME\n',
  'tricky.py':'\u00a0def not_a_declaration(): pass\n\ufeffdef not_one_either(): pass\nfrom\u00a0py import leaf\n\ufeffimport py.leaf\n',
  'light.js':"const m = require\u00a0('./ghost');\n",
  'pressure.js':'const text = `\nrequire("./ghost")\n`;\n',
  'widgets.val':'unsupported','world.json':'ignored','secrets.py':'ignored','private-key.json':'ignored','.git/config.py':'ignored',
  '.github/check.yml':'# TODO\n','vendor/code.py':'ignored','nested/../x.js':'ignored','link\\p.py':'ignored',
  'bad.txt':new Uint8Array([0xff,0xfe]),'nul.md':new Uint8Array([0,97])
}).map(([p,s])=>[p,typeof s==='string'?encoder.encode(s):s]));
const py=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
const script=fileURLToPath(new URL('../skills/repoquest/scripts/scan.py',import.meta.url));
function pythonWorld(records,options={},env=process.env){
  const code=`import base64,json,runpy,sys
d=json.load(sys.stdin.buffer)
records={p:base64.b64decode(b) for p,b in d['records']}
print(json.dumps(runpy.run_path(sys.argv[1])['scan_files'](records,**d['options']),ensure_ascii=True))
`;
  const run=spawnSync(py,['-c',code,script],{encoding:'utf8',input:JSON.stringify({records:[...records].map(([p,b])=>[p,Buffer.from(b).toString('base64')]),options}),maxBuffer:32*1024*1024,env});
  assert.equal(run.error,undefined);assert.equal(run.status,0,run.stderr);return JSON.parse(run.stdout);
}
test('world matches Python: 10 import families, BOM, lines, Unicode sort, exclusions, binary data, landmarks',()=>{
  const got=scan(fixture,{name:'Atlas',commit});
  assert.deepEqual(got,pythonWorld(fixture,{name:'Atlas',commit}));
  assert.deepEqual(got,scan(new Map([...fixture].reverse()),{name:'Atlas',commit}));
  assert.deepEqual(got.files.find(r=>r.path==='cmd/main.go').imports,['core/core.go']);
  assert.deepEqual(got.files.find(r=>r.path==='x.js').imports,['pkg/index.ts']);
  assert.deepEqual(got.files.find(r=>r.path==='program.py').imports,['src/proj/hidden.py']);
  assert(got.cycles.some(c=>c.join('|')==='py/leaf.py|py/service.py'));
  assert.equal(got.history,null);assert.equal(got.files.some(r=>r.path==='bad.txt'),false);
});
test('paths use code-point order and limits for ASCII, BMP and astral names',()=>{
  const chars=['A','Z','é','夜','\uD7FF','\uE000','\uFFFF','𐀀','🗺','\u{10FFFF}'];
  for(const a of chars)for(const b of chars){
    assert.equal(Math.sign(compare('src/shared/'+a,'src/shared/'+b)),Math.sign(a.codePointAt(0)-b.codePointAt(0)));
  }
  for(const ch of ['x','夜','𐀀']){
    const dir=ch.repeat(255),long=Array(4).fill(dir).join('/');
    assert.ok(validPath(dir+'/x.js'));
    assert.equal(validPath(dir+ch+'/x.js'),false);
    assert.equal(eligible([dir,dir,dir,dir.slice(0,-ch.length)+'.js'].join('/')),null);
    const exact=long.slice(0,-3*ch.length)+'.js';
    assert.equal(eligible(exact),'JavaScript');
    assert.equal(eligible('x/'+exact),null);
  }
});
test('UTF-8 fixture JSON is independent of the Python stdin locale',()=>{
  const data=new Map([['examples/夜.txt',encoder.encode('one')],['examples/𐀀.txt',encoder.encode('two')]]);
  const env={...process.env,PYTHONIOENCODING:'cp1252',PYTHONUTF8:'0'};
  assert.deepEqual(scan(data),pythonWorld(data,{},env));
});
test('caps skip oversize, continue past oversized/invalid files, preserve deterministic total/truncation',()=>{
  const got=scan(fixture,{name:'map',maxFiles:6,perFile:64,maxBytes:127});
  assert.deepEqual(got,pythonWorld(fixture,{name:'map',max_files:6,per_file:64,max_bytes:127}));assert(got.repo.truncated);
});
test('path and cap validation',()=>{
  for(const p of ['x/../../secret.py','c:\\temp\\x.py','api-secret.json','node_modules/a.js','/app.py','.env','../.github/ok.yml','lib/id_rsa.py','a\0.js','a\ud800.ts']) assert.equal(eligible(p),null,p);
  assert.equal(eligible('.github/check.yml'),'YAML');assert.equal(eligible('x/𐀀.ts'),'TypeScript');
  assert.throws(()=>scan(fixture,{maxFiles:1001}));assert.throws(()=>scan(fixture,{commit:'not-a-sha'}));
});

test('dense namespace fan-out stays bounded identically in both scanners',()=>{
  const data=new Map(Array.from({length:70},(_,i)=>['src/Entry'+i+'.cs',encoder.encode('using Example;\nnamespace Example;\nclass Entry'+i+' {}')]));
  const got=scan(data);assert.deepEqual(got,pythonWorld(data));
  assert(got.files.every(r=>r.imports.length===64));assert.equal(got.warnings.length,1);assert(!got.repo.truncated);
});

test('scans this browser frontend itself identically in both runtimes',()=>{
  const records=new Map(['app.mjs','repository.mjs','scan-client.mjs','github.mjs','scan.mjs','index.html','site.css','stage.py','check_page.py'].map(file=>[file,readFileSync(new URL(file,import.meta.url))]));
  const got=scan(records,{name:'frontend',commit});
  assert.deepEqual(got,pythonWorld(records,{name:'frontend',commit}));
  assert.deepEqual(got.files.find(r=>r.path==='app.mjs').imports,['repository.mjs','scan-client.mjs']);
  assert(!JSON.stringify(got).includes('Only public repositories are available here.'));
});

test('rejected binary and invalid UTF-8 reads still count against the byte budget',()=>{
  const data=new Map([['a.txt',new Uint8Array([0,0])],['b.txt',new Uint8Array([255,254])],['c.txt',encoder.encode('hello')],['d.txt',encoder.encode('ok')]]);
  const got=scan(data,{maxBytes:6});assert.deepEqual(got,pythonWorld(data,{max_bytes:6}));
  assert(got.repo.truncated);assert.deepEqual(got.files.map(r=>r.path),['d.txt']);
});

test('bounded large-file facts match disk semantics without inventing a last line or symbol',()=>{
  const text='from .helper import run\r\nclass First: pass\nclass Trunca';
  const prefix=encoder.encode(text+'界'), original=new Uint8Array(prefix.length+1020);
  original.fill(32);original.set(prefix);const cap=prefix.length-1;
  const records=new Map([['src/core.py',original],['src/helper.py',encoder.encode('def run(): pass\n')]]);
  const disk=pythonWorld(records,{per_file:cap}),whole=scan(records,{perFile:cap});
  assert.deepEqual(whole,disk);
  records.set('src/core.py',original.slice(0,cap));
  const fetched=scan(records,{perFile:cap,fileSizes:new Map([['src/core.py',original.length]]),partialFiles:new Set(['src/core.py'])});
  assert.deepEqual(fetched,whole);
  const f=whole.files.find(f=>f.path==='src/core.py');
  assert.equal(f.bytes,original.length);assert.equal(f.scanned_bytes,encoder.encode(text.slice(0,text.lastIndexOf('\n')+1)).length);
  assert.equal(f.lines,2);assert.deepEqual(f.symbols.map(s=>s.name),['First']);assert.deepEqual(f.imports,['src/helper.py']);
  assert.equal(whole.warnings.filter(w=>w.includes('prefix')).length,1);
});

test('reject inconsistent transport length metadata; never treat oversize data or config as source',()=>{
  const r=new Map([['core.js',encoder.encode('x')]]);
  assert.throws(()=>scan(r,{fileSizes:new Map([['core.js',2]])}),/length/);
  assert.throws(()=>scan(r,{partialFiles:new Set(['core.js'])}),/length/);
  for(const path of ['bundle.min.js','secrets.py','big.json','manual.md']){
    assert.equal(scan({[path]:encoder.encode('too big')},{perFile:3}).files.length,0);
  }
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {scan} from './scan.mjs';

const sources={
  'src/route.py':'#!/usr/bin/env python3\n# coding: utf-8\n"""Map paths to handlers.\n\nDetailed implementation notes.\n"""\nfrom . import util\n__all__ = ["route"]\ndef route(): pass\ndef _hidden(): pass\n',
  'src/util.py':'# Read the routing table.\ndef parse(): pass',
  'client.ts':'/**\n * Convert parsed records into events. Extra details.\n */\nexport const send = 1;\nexport { oldName as start };\nexport default class PrivateName {}',
  'spec/router.spec.js':'// Internal password: do-not-copy.\nexports.run = 1;',
  'mutable.py':'__all__ = ["wrong"]\n__all__.clear()\nfrom . import other',
  'scalar.py':'__all__ = ("nope")',
  'public.py':'from .commands import Parse as Parse\nfrom .commands import Private',
  'name.ts':'export const cost$value = 7;\nexport type { Too as Right };',
  'namespace.ts':'namespace Detail {\nexport const Inner = 1\n}\nexport const Real = 2',
  'raw.rs':'const HELP: &str = r#"\npub fn NotAnExport() {}\n"#;\npub fn available() {}',
  'ordinary.rs':'const HELP: &str = "\npub fn Fake() {}\n";\npub fn real() {}',
  'shadow.cjs':'function assembling(exports) {\nexports.caption = "not the module";\n}\nmodule.exports.visible = true;',
  'wrapped.py':'# Maps data to cells for\n# the exported spreadsheet.\ndef routing(): pass',
  'wrapped-unsafe.py':'# This module was authored by an engineer who\n# left a note at person@example.com.',
  'nested.rs':'/* outer /* inner */\npub fn False() {}\n*/\npub fn Good() {}',
  'aws.py':'# Demo identity AKIA'+ 'Z'.repeat(16)+' for sample requests.',
  'passphrase.py':'# Keep the passphrase out of this note.',
  'bad.py':'"""Documentation for token EXAMPLE12345678901."""\n',
  'late.py':'x = 4\n"""This is not the module docstring."""\n',
  'quoted.mjs':'const text = "export function nope() {}";\nconst raw = \`\nexport const NotReal = true\n\`;\n// Do not copy this later comment.\n',
  'license.c':'/* Copyright contributors. */\nvoid readme() {}',
  'docs/usage.md':'# Read the routing table\n\nCall the parser first.\n',
  'unicode.py':'"""Pick a café table."""\n',
  'hidden-note.js':'/* Run a check. The email is person@example.com. */',
  'normal.cjs':'exports.Visible = 1;\nmodule.exports.AlsoVisible = 2;',
  'local-exports.js':'const exports = {};\nexports.Fiction = 1;',
  'local-module.js':'const module = {exports:{}};\nmodule.exports.Fiction = 1;',
  'bare-rebinding.cjs':'exports = {};\nexports.Fiction=1;\nmodule.exports.Actual=2;',
  'module-rebinding.cjs':'module = {exports: {}};\nmodule.exports.Fiction = 1;',
  'destructured-exports.js':'const { exports } = local();\nexports.Fiction = 1;',
  'multiple-bindings.js':'let other = 0, exports = {};\nexports.Fiction = 1;',
  'import-bindings.ts':"import { mock as exports } from './module.js';\nexports.Fiction=1;\nexport const Actual=1;",
  'destructured-module.js':'const { module } = local();\nmodule.exports.Fiction=1;',
  'replaced-metadata.cjs':'exports.Fiction=1;\nmodule.exports={ Actual: 1 };',
  'new-object-alias.cjs':'module.exports={};\nexports.Fiction=1;\nmodule.exports.Actual=2;',
  'alias-chain.cjs':'exports=module.exports={};\nexports.Actual=1;',
  'client-id.py':'# Client identifier ABCD EFGH IJKL MNOP QRST UVWX.',
  'activation.py':'# Activation code AAAA-BBBB-CCCC-DDDD.',
  'access-code.py':'# Access code for local demo is ABCD EFGH IJKL.',
  'overlong.go':'// '+ 'a'.repeat(300)+'\npackage app\nfunc Read() {}',
};
const expected = new Map([
 ['src/route.py',['Map paths to handlers.',['route']]],['src/util.py',['Read the routing table.',[]]],
 ['client.ts',['Convert parsed records into events.',['send','start','default']]],
 ['mutable.py',[undefined,[]]],['scalar.py',[undefined,[]]],['public.py',[undefined,['Parse']]],['name.ts',[undefined,['Right']]],
 ['namespace.ts',[undefined,['Real']]],['raw.rs',[undefined,['available']]],['ordinary.rs',[undefined,['real']]],
 ['wrapped.py',['Maps data to cells for the exported spreadsheet.',[]]],['wrapped-unsafe.py',[undefined,[]]],['nested.rs',[undefined,['Good']]],
 ['shadow.cjs',[undefined,['visible']]],['aws.py',[undefined,[]]],['passphrase.py',[undefined,[]]],
 ['spec/router.spec.js',[undefined,['run']]],['bad.py',[undefined,[]]],['late.py',[undefined,[]]],['quoted.mjs',[undefined,[]]],
 ['license.c',[undefined,[]]],['docs/usage.md',['Read the routing table',[]]],['unicode.py',['Pick a café table.',[]]],
 ['normal.cjs',[undefined,['Visible','AlsoVisible']]],['local-exports.js',[undefined,[]]],['local-module.js',[undefined,[]]],
 ['bare-rebinding.cjs',[undefined,['Actual']]],['module-rebinding.cjs',[undefined,[]]],['destructured-exports.js',[undefined,[]]],
 ['multiple-bindings.js',[undefined,[]]],['import-bindings.ts',[undefined,['Actual']]],['destructured-module.js',[undefined,[]]],
 ['replaced-metadata.cjs',[undefined,[]]],['new-object-alias.cjs',[undefined,[]]],['alias-chain.cjs',[undefined,[]]],
 ['client-id.py',[undefined,[]]],['activation.py',[undefined,[]]],['access-code.py',[undefined,[]]],
 ['hidden-note.js',[undefined,[]]],['overlong.go',[undefined,['Read']]],
]);
test('bounded keeper notes and explicit exports have the same evidence in both scanners',()=>{
 const enc=new TextEncoder(),records=Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,enc.encode(v)]));
 const w=scan(records),scanner=fileURLToPath(new URL('../skills/repoquest/scripts/scan.py',import.meta.url));
 const py=spawnSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-c',
   'import sys,json,runpy; x=json.load(sys.stdin); print(json.dumps(runpy.run_path(sys.argv[1])["scan_files"]({p:s.encode() for p,s in x.items()})))',scanner],
   {input:JSON.stringify(sources),encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 assert.equal(py.status,0,py.stderr);
 assert.deepEqual(w,JSON.parse(py.stdout));
 for(const row of w.files) {
   assert.deepEqual([row.summary,row.exports||[]],expected.get(row.path),row.path);
   if(['raw.rs','ordinary.rs','nested.rs'].includes(row.path))assert.equal(row.symbols.length,1);
 }
});

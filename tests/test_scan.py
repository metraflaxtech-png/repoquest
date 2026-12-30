"""Offline scanner behaviour: resolved paths, limits, determinism, and history."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'skills/repoquest/scripts/scan.py'
SPEC = importlib.util.spec_from_file_location('repoquest_scanner', SCRIPT)
scan = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(scan)


def mapped(sources, **options):
    return scan.scan_files({p:s.encode() if isinstance(s,str) else s for p,s in sources.items()}, **options)


def indexed(world):
    return {f['path']:f for f in world['files']}


class Languages(unittest.TestCase):
    def test_namespaced_project_headers_only(self):
        w=mapped({'src/main.c':'#include <os/memory.h>\n#include <stdio.h>\n#include <../private/key.h>\n#include <other/memory.h>\n',
                  'include/os/memory.h':'typedef int page_t;', 'include/stdio.h':'', 'private/key.h':'', 'lib/memory.h':''})
        self.assertEqual(indexed(w)['src/main.c']['imports'],['include/os/memory.h'])

    def test_python_packages_symbols_and_cycles(self):
        w=mapped({'pkg/a.py':'from . import b\nfrom unrelated import x\nclass Example: pass\nasync def make(): pass\n',
                  'pkg/b.py':'from pkg.a import Example\nfrom .a import make\n',
                  'pkg/unused.py':'import os\n'})
        files=indexed(w)
        self.assertEqual(files['pkg/a.py']['imports'],['pkg/b.py'])
        self.assertEqual(files['pkg/a.py']['imported_by'],['pkg/b.py'])
        self.assertEqual(files['pkg/a.py']['symbols'],[{'name':'Example','kind':'class'},{'name':'make','kind':'function'}])
        self.assertEqual(w['cycles'],[['pkg/a.py','pkg/b.py']])
        self.assertEqual(w['regions'],[{'name':'pkg','paths':list(files)}])

    def test_src_layout_python(self):
        f=indexed(mapped({'src/app/main.py':'import app.util\nfrom app.parts import other',
                          'src/app/util.py':'','src/app/parts/other.py':''}))
        self.assertEqual(f['src/app/main.py']['imports'],['src/app/parts/other.py','src/app/util.py'])

    def test_javascript_typescript_extensions_index_and_quoted_examples(self):
        w=mapped({'main.js':"""import { f } from './lib';
const a = require("./helper");
import('./types.js');
const sample = "require('./unused')";
/* require('./unused') */ require('./lib')
""",'lib/index.ts':'export class Thing {}','helper.cjs':'function f() {}','types.ts':'interface Type {}','unused.js':''})
        self.assertEqual(indexed(w)['main.js']['imports'],['helper.cjs','lib/index.ts','types.ts'])
        self.assertEqual(indexed(w)['lib/index.ts']['symbols'][0]['kind'],'class')

    def test_go_modules_and_package_edges(self):
        f=indexed(mapped({'go.mod':'module example.test/widget\n','cmd/main.go':'''package main
import (
   alias "example.test/widget/lexer"
   "fmt"
)
func main() { alias.Parse() } // alias.Fake()
var s = "alias.NotReal()"
''','lexer/parse.go':'package lexer\nfunc Parse() {}','lexer/token.go':'package lexer\nfunc Fake() {}\nfunc NotReal() {}','lexer/token_test.go':''}))
        self.assertEqual(f['cmd/main.go']['imports'],['lexer/parse.go'])
        self.assertEqual(f['lexer/parse.go']['symbols'],[{'name':'Parse','kind':'function'}])

    def test_maven_path_nominates_target_but_needs_matching_declaration(self):
        root='module/src/main/java/p/'
        for declared,want in [('p',[root+'Zulu.java']),('different',[])]:
            f=indexed(mapped({root+'Main.java':'package p;\nimport p.Zulu;\nclass Main {}',
                              root+'Other.java':'package p;\nclass Other {}',
                              root+'Zulu.java':'package '+declared+';\nclass Zulu {}'},max_files=2))
            self.assertEqual(set(f),{root+'Main.java',root+'Zulu.java'})
            self.assertEqual(f[root+'Main.java']['imports'],want)

    def test_rust_mod_crate_and_nested_super(self):
        f=indexed(mapped({'app/src/main.rs':'mod parser;\nuse crate::parser::read;', 'app/src/parser.rs':'mod token;\nfn read() {}',
                          'app/src/parser/token.rs':'use super::item::Struct;', 'app/src/parser/item/mod.rs':'pub struct Struct;'}))
        self.assertEqual(f['app/src/main.rs']['imports'],['app/src/parser.rs'])
        self.assertEqual(f['app/src/parser.rs']['imports'],['app/src/parser/token.rs'])
        self.assertEqual(f['app/src/parser/token.rs']['imports'],['app/src/parser/item/mod.rs'])

    def test_java_csharp_and_php_namespaces(self):
        f=indexed(mapped({'src/Main.java':'package app;\nimport app.util.Color;\nimport ext.nope.*;\nclass Main {}',
                          'strange/Foo.java':'package app.util;\npublic class Color {}',
                          'main.cs':'using Art.Brush;\nnamespace Demo;\nclass Program {}',
                          'brush/Pen.cs':'namespace Art.Brush;\npublic class Pen {}',
                          'cmd/start.php':"<?php\nuse Paint\\Pen as Draw;\nrequire_once __DIR__ . '/boot.php';",
                          'cmd/boot.php':'<?php','lib/Pen.php':'<?php\nnamespace Paint;\nclass Pen {}'}))
        self.assertEqual(f['src/Main.java']['imports'],['strange/Foo.java'])
        self.assertEqual(f['main.cs']['imports'],['brush/Pen.cs'])
        self.assertEqual(f['cmd/start.php']['imports'],['cmd/boot.php','lib/Pen.php'])

    def test_c_cpp_and_ruby(self):
        f=indexed(mapped({'src/main.c':'#include "box.h"\n#include <stdio.h>\nint main(void) {}',
                          'src/main.cpp':'#include "box.h"','include/box.h':'','bin/main.rb':"""require 'box'
require_relative '../boot'
require 'uninstalled'
""",'boot.rb':'','lib/box.rb':'module Box\nend'}))
        self.assertEqual(f['src/main.c']['imports'],['include/box.h'])
        self.assertEqual(f['src/main.cpp']['imports'],['include/box.h'])
        self.assertEqual(f['src/main.c']['symbols'],[{'name':'main','kind':'function'}])
        self.assertEqual(f['bin/main.rb']['imports'],['boot.rb','lib/box.rb'])

    def test_comment_markers_not_strings_or_larger_words(self):
        f=indexed(mapped({'a.py':'''"""# TODO
from no import nope
"""
print("# NOTTODO FIXME")
# TODO: one; FIXME: two
# TODOS FIXME_TOO
''','no.py':'','b.js':'''const demo = "// TODO";
let path = `require('./no.js')`;
/* FIXME
   TODO */
''','no.js':'','index.html':'<!-- TODO --> <p>FIXME</p>'}))
        self.assertEqual([f[p]['todos'] for p in ('a.py','b.js','index.html')],[2,2,1])
        self.assertEqual(f['a.py']['imports'],[])
        self.assertEqual(f['b.js']['imports'],[])

    def test_file_counts_bom_empty_and_order(self):
        data={'emoji/😀.txt':'a\r\nb\r','alfa.txt':'','é.txt':b'\xef\xbb\xbfx\n','z.txt':'z','😀.txt':'','\ue000.txt':''}
        w=mapped(data); f=indexed(w)
        self.assertEqual([f[p]['lines'] for p in ('alfa.txt','é.txt','emoji/😀.txt','z.txt')],[0,1,2,1])
        self.assertEqual(f['é.txt']['bytes'],5)
        self.assertEqual(list(f),sorted(data))
        self.assertEqual(w,mapped(dict(reversed(list(data.items())))))
        self.assertEqual(w['repo']['total_files'],len(data))
        self.assertIsNone(w['history'])

    def test_secrets_caches_ignored_and_binary_rejected(self):
        unsafe=['.git/config.txt','.env.local','.github/repo-secret.json','keys/private_key.json','../etc/a.py',
                'C:/outside.py','/etc/a.py','bad\\path.py','dep/node_modules/a.js','dist/a.py','repoquest.html',
                'bad\nname.py','foo.min.js','a.py/../b.py']
        data={p:'should not appear' for p in unsafe}; data.update({'okay.py':'GOOD','binary.txt':b'a\0b','encoding.md':b'\xff','logo.png':b'PNG'})
        w=mapped(data)
        self.assertEqual(list(indexed(w)),['okay.py'])
        self.assertEqual(w['repo']['total_files'],3)
        self.assertFalse(w['repo']['truncated'])
        self.assertNotIn('GOOD',json.dumps(w))

    def test_generated_repoquest_outputs_are_excluded_before_budget_and_reads(self):
        data={'skills/repoquest/assets/template.html':'template','examples/sources.json':'[]','web/gallery.json':'[]',
              'web/worlds/tiny/index.html':'x'*100,'web/worlds/tiny/note.html':'authored',
              'media/capture-manifest.json':'{}','media/legend/sources.json':'[]','media/star-history.json':'[]',
              'web/index.html':'home','media/curate.py':'pass'}
        expected=sorted(['examples/sources.json','media/curate.py','skills/repoquest/assets/template.html',
                         'web/index.html','web/worlds/tiny/note.html'])
        world=mapped(data,per_file=10)
        self.assertEqual(list(indexed(world)),expected)
        self.assertEqual(world['repo']['total_files'],5)
        self.assertFalse(world['repo']['truncated'])
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            subprocess.run(['git','init','-q','--template=',str(root)],check=True)
            for path,source in data.items():
                file=root/path; file.parent.mkdir(exist_ok=True,parents=True); file.write_bytes(source.encode())
            with patch.object(scan,'_read_bounded',wraps=scan._read_bounded) as reader:
                on_disk=scan.scan_repo(root,name='repository',per_file=10,history=False)
            self.assertEqual(world,on_disk)
            self.assertEqual([call.args[1] for call in reader.call_args_list],expected)
        del data['examples/sources.json']
        ordinary=mapped(data)
        self.assertEqual(list(indexed(ordinary)),sorted(data))

    def test_caps_on_physical_bytes_and_skips_oversize(self):
        data={'0.txt':'a'*30,'1.txt':'b'*4,'2.txt':'c'*3,'3.txt':'d'}
        w=mapped(data,per_file=10,max_bytes=5,max_files=5)
        self.assertEqual(list(indexed(w)),['1.txt','3.txt'])
        self.assertEqual(w['warnings'],['Scan limits omitted eligible files.'])
        self.assertTrue(w['repo']['truncated'])
        self.assertEqual(w['repo']['total_files'],4)
        self.assertEqual(list(indexed(mapped(data,max_files=1))),['0.txt'])
        for opt in ({'max_files':1001},{'max_bytes':-1},{'per_file':131073}):
            with self.assertRaises(ValueError): mapped(data,**opt)

    def test_all_read_attempts_consume_byte_budget(self):
        data={'a.py':b'\0abcd','b.py':b'\xffabc','c.py':b'valid','z.py':b'0'}
        w=mapped(data,max_bytes=10)
        self.assertEqual(list(indexed(w)),['z.py'])
        self.assertTrue(w['repo']['truncated'])
        self.assertIn('Scan limits omitted eligible files.',w['warnings'])
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            for p,b in data.items(): (root/p).write_bytes(b)
            with patch.object(scan,'_read_bounded',wraps=scan._read_bounded) as reader:
                local=scan.scan_repo(root,max_bytes=10)
            self.assertEqual(local['files'],w['files'])
            self.assertEqual([x.args[1] for x in reader.call_args_list],['a.py','b.py','z.py'])

    def test_dense_dependency_links_bounded_and_explained(self):
        d={f'lib/X{i:03}.cs':f'namespace Lib;\npublic class X{i:03} {{}}' for i in range(100)}
        d['program.cs']='using Lib;\nclass Program {}'
        w=mapped(d); f=indexed(w)
        self.assertEqual(len(f['program.cs']['imports']),64)
        self.assertEqual(f['lib/X063.cs']['imported_by'],['program.cs'])
        self.assertEqual(f['lib/X064.cs']['imported_by'],[])
        self.assertIn('Dependency link limits omitted edges; cycles may be incomplete.',w['warnings'])
        self.assertFalse(w['repo']['truncated'])

    def test_dense_long_unicode_paths_fit_offline_builder(self):
        prefix='/'.join(['界'*60]*12)
        data={f'{prefix}/X{i:03}.cs':f'using Lib;\nnamespace Lib;\npublic class X{i:03} {{}}' for i in range(1000)}
        w=mapped(data); files=indexed(w)
        actual=[(p,q) for p,f in files.items() for q in f['imports']]
        back=[(p,q) for q,f in files.items() for p in f['imported_by']]
        self.assertEqual(sorted(actual),sorted(back))
        self.assertLessEqual(sum(len(p.encode())+len(q.encode())+32 for p,q in actual),2_000_000)
        self.assertLess(len(json.dumps(w,indent=2).encode('ascii')),32*1024*1024)
        self.assertTrue(w['warnings'])

    def test_large_cycle_uses_iterative_traversal(self):
        n=1000
        w=mapped({f'n{i}.py':f'import n{(i+1)%n}\n' for i in range(n)})
        self.assertEqual(len(w['cycles']),1)
        self.assertEqual(len(w['cycles'][0]),n)
        self.assertFalse(w['repo']['truncated'])


class LocalScanner(unittest.TestCase):
    def test_cli_inplace_output_and_extra_exclusions(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp); (root/'main.py').write_text('import helper\n'); (root/'helper.py').touch()
            (root/'ignore').mkdir(); (root/'ignore/file.py').touch()
            output=root/'saved.json'
            cmd=[sys.executable,'-B',str(SCRIPT),str(root),'--name','Sample','--no-history','--exclude','ignore','-o',str(output)]
            subprocess.run(cmd,check=True); first=output.read_bytes()
            subprocess.run(cmd,check=True); self.assertEqual(first,output.read_bytes())
            obj=json.loads(first); self.assertEqual(list(indexed(obj)),['helper.py','main.py'])
            self.assertEqual(obj['repo']['name'],'Sample'); self.assertIsNone(obj['history'])
            failure=subprocess.run(cmd+['--max-files','1001'],capture_output=True)
            self.assertNotEqual(failure.returncode,0)

    def test_direct_scan_cli_will_not_overwrite_existing_or_redirected_output(self):
        with tempfile.TemporaryDirectory() as temp:
            base=Path(temp); root=base/'src'; root.mkdir()
            (root/'source.py').write_text('class Example: pass')
            out=base/'world.json'; out.write_text('unrelated data')
            cmd=[sys.executable,'-B',str(SCRIPT),str(root),'--no-history','-o']
            result=subprocess.run(cmd+[str(out)],capture_output=True)
            self.assertNotEqual(result.returncode,0)
            self.assertEqual(out.read_text(),'unrelated data')
            if hasattr(os,'symlink'):
                link=base/'redirect.json'
                try: link.symlink_to(out)
                except OSError: return
                result=subprocess.run(cmd+[str(link)],capture_output=True)
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(out.read_text(),'unrelated data')
                other=base/'target'; other.mkdir()
                alias=base/'alias'; alias.symlink_to(other,target_is_directory=True)
                result=subprocess.run(cmd+[str(alias/'new.json')],capture_output=True)
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(list(other.iterdir()),[])

    @unittest.skipUnless(hasattr(os,'symlink'),'symlink unavailable')
    def test_symlinks_skipped(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)/'src'; root.mkdir(); elsewhere=Path(temp)/'else'; elsewhere.mkdir()
            (elsewhere/'hidden.py').write_text('def not_read(): pass')
            try:
                (root/'leak.py').symlink_to(elsewhere/'hidden.py')
                (root/'cycle').symlink_to(root,target_is_directory=True)
                (root/'link').symlink_to(elsewhere,target_is_directory=True)
            except OSError: self.skipTest('symlink permission unavailable')
            (root/'real.py').touch()
            self.assertEqual(list(indexed(scan.scan_repo(root))),['real.py'])

    @unittest.skipUnless(shutil.which('git'),'git unavailable')
    def test_history_actual_repository_and_privacy(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            def git(*args):
                return subprocess.run(['git','-c','user.name=Tester','-c','user.email=none@example.test',
                    '-c','commit.gpgsign=false','-c','core.hooksPath='+os.devnull,'-C',temp,*args],
                    capture_output=True,check=True).stdout.decode().strip()
            git('init','-q'); (root/'old.py').touch(); (root/'main.py').touch()
            git('add','--','old.py','main.py'); git('commit','-qm','Initial files')
            (root/'old.py').unlink(); (root/'main.py').write_text('# TODO\n')
            git('add','-u'); git('commit','-qm','Remove old helper')
            w=scan.scan_repo(root); h=w['history']
            self.assertEqual(h['contributors'],[{'name':'Tester','commits':2}])
            self.assertEqual(h['deleted'],[{'path':'old.py','subject':'Remove old helper'}])
            self.assertEqual(h['changed'],[{'path':'main.py','count':2}])
            self.assertEqual(w['repo']['commit'],git('rev-parse','HEAD'))
            self.assertNotIn('none@example',json.dumps(w))
            self.assertIsNone(scan.scan_repo(root,history=False)['history'])
            self.assertEqual(w,scan.scan_repo(root))

    @unittest.skipUnless(shutil.which('git'),'git unavailable')
    def test_latest_recorded_subjects_are_scoped_and_redacted(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            def git(*args):
                subprocess.run(['git','-c','user.name=Tester','-c','user.email=none@example.test',
                    '-c','commit.gpgsign=false','-c','core.hooksPath='+os.devnull,'-C',temp,*args],
                    capture_output=True,check=True)
            git('init','-q')
            sub=root/'pkg'; sub.mkdir()
            for p in (sub/'main.py',sub/'private.py',sub/'other.py',root/'outside.py'):
                p.write_text('# start\n')
            git('add','.'); git('commit','-qm','Record originals')
            (sub/'main.py').write_text('def launch(): pass\n')
            git('add','pkg/main.py'); git('commit','-qm','Add launch')
            (sub/'private.py').write_text('# changed\n')
            (root/'outside.py').write_text('# changed again\n')
            git('add','pkg/private.py','outside.py'); git('commit','-qm','token=example')
            (sub/'untracked.py').write_text('# not in history\n')
            w=scan.scan_repo(sub)
            self.assertEqual(w['history']['last_changed'],[
                {'path':'main.py','subject':'Add launch'},
                {'path':'other.py','subject':'Record originals'},
            ])
            self.assertEqual(scan.scan_repo(sub,max_files=1)['history']['last_changed'],[
                {'path':'main.py','subject':'Add launch'},
            ])
            self.assertNotIn('token=example',json.dumps(w))
            self.assertIsNone(scan.scan_repo(sub,history=False)['history'])

    @unittest.skipUnless(shutil.which('git'),'git unavailable')
    def test_generated_gallery_deletions_do_not_become_graves(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            def git(*args):
                subprocess.run(['git','-c','user.name=Tester','-c','user.email=none@example.test',
                                '-c','commit.gpgsign=false','-c','core.hooksPath='+os.devnull,'-C',temp,*args],
                               check=True,capture_output=True)
            git('init','-q')
            removed=['web/worlds/old/index.html','web/worlds/old/manual.html']
            for path in ['skills/repoquest/assets/template.html','web/gallery.json','examples/sources.json',*removed]:
                dest=root/path; dest.parent.mkdir(parents=True,exist_ok=True); dest.touch()
            git('add','.'); git('commit','-qm','Initial village')
            for path in removed: (root/path).unlink()
            git('add','-u'); git('commit','-qm','Retire a world')
            world=scan.scan_repo(root)
            self.assertEqual([r['path'] for r in world['history']['deleted']],['web/worlds/old/manual.html'])

    @unittest.skipUnless(shutil.which('git'),'git unavailable')
    def test_git_ignore_and_untracked_local_source(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            subprocess.run(['git','-C',temp,'init','-q'],check=True)
            (root/'.gitignore').write_text('private-data/\nsettings.txt\n')
            (root/'private-data').mkdir(); (root/'private-data/private.py').touch()
            (root/'settings.txt').write_text('not part of the checkout map')
            (root/'untracked.py').touch(); (root/'tracked.py').touch()
            subprocess.run(['git','-C',temp,'add','--','tracked.py'],check=True)
            w=scan.scan_repo(root)
            self.assertEqual(list(indexed(w)),['tracked.py','untracked.py'])
            self.assertEqual(w['repo']['total_files'],2)

    @unittest.skipUnless(shutil.which('git'),'git unavailable')
    def test_subfolder_scan_honors_parent_gitignore(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            subprocess.run(['git','-C',temp,'init','-q'],check=True)
            sub=root/'sub'; sub.mkdir()
            (root/'.gitignore').write_text('sub/ignored.py\nsub/hidden/\n')
            (sub/'ignored.py').write_text('class PrivateIgnored: pass')
            (sub/'hidden').mkdir(); (sub/'hidden/private.py').touch()
            (sub/'allowed.py').touch(); (root/'other.py').touch()
            w=scan.scan_repo(sub,history=False)
            self.assertEqual(list(indexed(w)),['allowed.py'])
            self.assertEqual(w['repo']['total_files'],1)
            self.assertNotIn('PrivateIgnored',json.dumps(w))
            self.assertFalse(w['warnings'])
            self.assertEqual(scan.scan_repo(sub/'hidden')['files'],[])
            self.assertEqual(scan.scan_repo(root/'.git')['files'],[])

    @unittest.skipUnless(shutil.which('git'),'git unavailable')
    def test_linked_worktree_and_nested_git_metadata_fail_closed(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)/'root'; root.mkdir()
            def git(*args):
                return subprocess.run(['git','-c','user.name=Tester','-c','user.email=none@example.test',
                    '-c','commit.gpgsign=false','-c','core.hooksPath='+os.devnull,'-C',str(root),*args],
                    capture_output=True,check=True).stdout.decode().strip()
            git('init','-q')
            (root/'.gitignore').write_text('ignored.py\n')
            (root/'public.py').touch()
            git('add','--','.gitignore','public.py'); git('commit','-qm','Initial')
            linked=Path(temp)/'linked'
            git('worktree','add','--detach',str(linked))
            (linked/'ignored.py').write_text('class PrivateIgnored: pass')
            for folder in (linked,linked/'nested'):
                folder.mkdir(exist_ok=True)
                (folder/'other.py').touch()
                w=scan.scan_repo(folder,history=False)
                self.assertEqual(w['files'],[])
                self.assertTrue(w['repo']['truncated'])
                self.assertTrue(w['warnings'])

            # A plain parent with nested Git metadata must never raw-walk that checkout.
            parent=Path(temp)/'plain'; parent.mkdir(); nested=parent/'nested'; nested.mkdir()
            (nested/'.git').write_text('gitdir: /do/not/follow')
            (nested/'ignored.py').touch(); (parent/'normal.py').touch()
            self.assertEqual(list(indexed(scan.scan_repo(parent))),['normal.py'])

    @unittest.skipUnless(hasattr(os,'symlink'),'symlink unavailable')
    def test_git_symlink_fails_closed(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)/'root'; root.mkdir(); other=Path(temp)/'elsewhere'; other.mkdir()
            try: (root/'.git').symlink_to(other,target_is_directory=True)
            except OSError: self.skipTest('symlink permission unavailable')
            (root/'ignored.py').touch()
            w=scan.scan_repo(root)
            self.assertEqual(w['files'],[])
            self.assertTrue(w['repo']['truncated'])

    def test_metadata_redacts_addresses_and_tokenlike_subjects(self):
        for s in (b'author@example.test',b'Fix /Users/name/private/file',b'token=testing',b'subject\x01control'):
            self.assertEqual(scan._history_field(s,'hidden'),'hidden')


if __name__ == '__main__':
    unittest.main()

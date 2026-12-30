"""Capture an import-fact projection from pinned Git blobs, never executable source.

Usage: python record_imports.py CHECKOUT SCAN_JSON TREE_PATHS REPO LICENSE OUTPUT
SCAN_JSON is the result of an 80-file browser-plan replay; TREE_PATHS is its
discovered source inventory, one path per line. Git never fetches or checks out
code. The fixture records enough source facts to independently re-resolve links.
"""
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys

from record import facts

HERE = Path(__file__).resolve().parent
SCAN = runpy.run_path(str(HERE.parents[2] / 'skills/repoquest/scripts/scan.py'))


def projection(path, data, lang):
    cleaned, masks, _ = SCAN['lex'](data, lang)
    if lang in ('JavaScript', 'TypeScript'):
        forms={'require':'require(%s);','import':'import %s;'}
        return '\n'.join(sorted({forms[kind] % json.dumps(name) for name,kind in SCAN['_literal_js'](cleaned,masks)}))
    if path.endswith(('go.mod','go.work')):
        rows=[]
        for line in data.splitlines():
            line=line.partition('//')[0].strip()
            if line.startswith(('module ','require ','replace ','use ')) or re.fullmatch(r'[^\s]+\s+v\S+',line) or ' => ' in line or line==')' or line.startswith('./'):
                rows.append(line)
        return '\n'.join(rows)
    if path.endswith('pnpm-workspace.yaml'):
        out=[];block=False
        for line in cleaned:
            if line=='packages:':block=True;out.append(line)
            elif block and line.lstrip().startswith('-'):out.append(line)
            elif line and not line[0].isspace():break
        return '\n'.join(out)
    if lang=='JSON':
        cfg=json.loads(re.sub(r'"(?:\\.|[^"\\])*"|,(?=\s*[}\]])',lambda m:'' if m[0]==',' else m[0],'\n'.join(cleaned)))
        out={k:cfg[k] for k in ('name','exports','main','workspaces','extends') if k in cfg}
        if 'compilerOptions' in cfg:
            out['compilerOptions']={k:cfg['compilerOptions'][k] for k in ('baseUrl','paths') if k in cfg['compilerOptions']}
        return json.dumps(out,separators=(',',':'))
    if lang=='Go':
        out=set();selectors=set(); group=False; nested=0; imports=False
        if re.search(r'^\s*//(?:go:build|\s*\+build)\s',data,re.M):out.add('//go:build recorded')
        for line,bare in zip(cleaned,masks):
            if re.match(r'^\s*import\s*\(',bare):imports=True
            if imports or re.match(r'^\s*import(?:\s|$)',bare):
                for m in re.finditer(r'["\x60]([^"\x60]+)["\x60]',line):
                    alias=re.sub(r'^import(?:\s*\()?\s*','',line[:m.start()].strip()).strip()
                    out.add('import '+(alias+' ' if alias else '')+json.dumps(m[1]))
            if imports and ')' in bare:imports=False
            if m:=re.match(r'^package\s+(\w+)',bare):out.add('package '+m[1])
            if re.match(r'^func\s+init\s*\(\s*\)',bare):out.add('func init() {}')
            if m:=re.match(r'^(?:type|func|var|const)\s+([A-Z]\w*)\b',bare,re.ASCII):out.add('var '+m[1])
            if re.match(r'^(?:type|var|const)\s*\(\s*$',bare):group=True;continue
            if group:
                if not nested:
                    if re.match(r'^\s*\)',bare):group=False;continue
                    if m:=re.match(r'^\s+([A-Z]\w*)\b',bare,re.ASCII):out.add('var '+m[1])
                nested+=sum(bare.count(c) for c in '([{')-sum(bare.count(c) for c in ')]}')
        code='\n'.join(masks);refs=list(SCAN['_go_selectors'](code))
        shadows=SCAN['_bindings'](code,{m[1] for m in refs},False)
        selectors={'.'.join(m.groups()) for m in refs if not shadows(m[1],m.start())}
        return '\n'.join(sorted(out)+['var _ = '+s for s in sorted(selectors)])
    return '\n'.join(facts(path,data))


def record(checkout,world_file,inventory,repo,lic,out):
    world=json.loads(Path(world_file).read_text());sha=world['repo']['commit']
    assert re.fullmatch('[0-9a-f]{40}',sha)
    def git(*args):
        return subprocess.check_output(['git','-C',checkout,*args],env={**os.environ,'GIT_NO_LAZY_FETCH':'1','GIT_TERMINAL_PROMPT':'0'})
    def blob(p):
        oid=git('rev-parse',sha+':'+p).decode().strip()
        raw=git('cat-file','blob',oid)
        assert hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()==oid
        return oid,raw
    payload={'repository':repo,'commit':sha,'license_path':lic,'license':blob(lic)[1].decode(),
             'tree':Path(inventory).read_text().splitlines(),'files':[]}
    for row in world['files']:
        p=row['path'];oid,raw=blob(p);assert len(raw)==row['bytes']
        count=row.get('scanned_bytes',len(raw));text=raw[:count].decode('utf-8-sig').replace('\r\n','\n').replace('\r','\n')
        payload['files'].append([p,oid,len(raw),count,projection(p,text,row['language']),row['imports']])
    with open(out,'wb') as f, gzip.GzipFile(fileobj=f,mode='wb',filename='',mtime=0) as z:
        z.write(json.dumps(payload,separators=(',',':')).encode())

if __name__=='__main__':record(*sys.argv[1:])

"""Record pinned core-package slices; no dependency on the network or third-party code.

Usage: python record_core.py /path/to/bare-repositories [--prefetch]
Fetch each pin with --depth=1 --filter=blob:none first. --prefetch requests only
the selected Git blobs from that clone's origin. Normal replay is fully offline.
"""
import argparse, ast, gzip, hashlib, json, re, runpy, subprocess, warnings
from pathlib import Path
from record import facts

# Full SHA, core subtree (repo-relative), language, exact original licence.
SLICES = {
    'vercel/next.js': ('0197fe2c843eaedd7e39cfef8f8fb9e86351842c','packages/next/src/server/app-render','ts','license.md'),
    'microsoft/vscode': ('19d8695c7850ce9de247e151530a3effdb22649f','src/vs/base/common','ts','LICENSE.txt'),
    'rust-lang/rust': ('b0e6c1421e0f4ff5f5ea58798c3e3448e2353e16','compiler/rustc_ast/src','rs','LICENSE-MIT'),
    'django/django': ('f0c5318930dc1e3ec43fbba909c98e943210189c','django/db/models','py','LICENSE'),
    'spf13/cobra': ('7e347144575b042e329f09a3d14110197f6d293a','','go','LICENSE.txt'),
    'colinhacks/zod': ('43ef1883df72bf73116cd49c5f9e5be057a6ced1','packages/zod/src/v4/core','ts','LICENSE'),
    'google/gson': ('e44a74aa314719656369f5f6773fe0d358f8a8cd','gson/src/main/java/com/google/gson','java','LICENSE'),
}
HERE=Path(__file__).resolve().parent
CAP=128*1024
lex=runpy.run_path(str(HERE.parents[2]/"skills/repoquest/scripts/scan.py"))["lex"]

def git(d,*args,data=None):
    return subprocess.run(['git','-C',str(d),*args],input=data,stdout=subprocess.PIPE,check=True).stdout

def projection(path,body):
    src=body.decode('utf-8-sig')
    # Never project an import that falls outside the sampled complete lines.
    if len(body)>CAP:
        raw=body[:CAP]; end=1+max(raw.rfind(b'\n'),raw.rfind(b'\r'))
        prefix=raw[:end].decode('utf-8-sig')
    else: prefix=src
    if path.endswith('.py'):
        with warnings.catch_warnings():
            warnings.simplefilter('ignore',SyntaxWarning); nodes=ast.walk(ast.parse(src))
        lines=len(prefix.splitlines()); out=set()
        for n in nodes:
            if isinstance(n,(ast.Import,ast.ImportFrom)) and n.end_lineno<=lines:
                out.add(('from '+'.'*n.level+(n.module or '')+' import ' if isinstance(n,ast.ImportFrom) else 'import ')+','.join(x.name for x in n.names))
        return sorted(out)
    if path=='go.mod':
        return re.findall(r'^module\s+\S+',prefix,re.M)[:1]
    if path.endswith('.go'):
        out=[]; block=False; aliases=set()
        clean,masks,_=lex(prefix,"Go")
        for ln,bare in zip(clean,masks):
            t=ln.strip()
            if t.startswith('import ('): block=True; continue
            if block and t.startswith(')'): block=False; continue
            if block or t.startswith('import '):
                m=re.match(r'(?:import\s+)?(?:(\w+|\.)\s+)?["`]([^"`]+)["`]',t)
                if m:
                    out.append('import '+((m[1]+' ') if m[1] else '')+json.dumps(m[2]))
                    if m[2]=='github.com/spf13/cobra' or m[2].startswith('github.com/spf13/cobra/'):
                        aliases.add(m[1] or m[2].rsplit('/',1)[-1])
            if m:=re.match(r'^package\s+(\w+)',ln):out.append('package '+m[1])
            if m:=re.match(r'^(type|func|var|const)\s+([A-Z]\w*)\b',bare):out.append(m[1]+' '+m[2])
        for bare in masks:
            for m in re.finditer(r'\b([A-Za-z_]\w*)\s*\.\s*([A-Z]\w*)',bare,re.ASCII):
                if m[1] in aliases:out.append('var _ = '+m[1]+'.'+m[2])
        return sorted(set(out))
    if path.endswith('.java'):
        out=[]
        for ln in prefix.splitlines():
            if m:=re.match(r'^\s*(package|import)\s+((?:static\s+)?[\w.*]+)\s*;',ln):out.append(f'{m[1]} {m[2]};')
            if m:=re.match(r'^\s*(?:(?:public|protected|private|static|abstract|final|sealed)\s+)*(class|interface|enum)\s+([A-Za-z_]\w*)',ln):out.append(m[1]+' '+m[2]+' {}')
        return sorted(set(out))
    return facts(path,prefix)

def selected(repo,d,sha,scope,ext,lic):
    listing=git(d,'ls-tree','-rz',sha,'--',scope or '.')
    files={}
    for rec in listing.rstrip(b'\0').split(b'\0'):
        mode,_,v=rec.partition(b' blob ')
        if not v or mode not in (b'100644',b'100755'): continue
        oid,_,p=v.partition(b'\t'); path=p.decode()
        if not path.endswith('.'+ext) and path!='go.mod':continue
        files[path]=oid.decode()
    # Deterministic breadth-limited capture. Keep root files before nested files.
    paths=sorted(files,key=lambda p:(p.count('/'),p))[:112]
    return {p:files[p] for p in sorted(paths)}

def rec(repo,pin,root,prefetch):
    sha,scope,ext,lic=pin;name=repo.split('/')[1];d=root/(name+'.git')
    obj=selected(repo,d,sha,scope,ext,lic)
    license_oid=git(d,'rev-parse',sha+':'+lic).decode().strip()
    if prefetch:
        git(d,'-c','fetch.negotiationAlgorithm=noop','-c','fetch.unpackLimit=1','fetch','--no-tags','--no-write-fetch-head','--recurse-submodules=no','--filter=blob:none','--stdin','origin',data=('\n'.join([license_oid,*obj.values()])+'\n').encode())
    def blob(oid):
        b=git(d,'cat-file','blob',oid)
        assert hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()==oid
        return b
    payload={'repo':repo,'commit':sha,'tree':git(d,'rev-parse',sha+'^{tree}').decode().strip(),'scope':scope,'license_path':lic,'license':blob(license_oid).decode(),'files':[]}
    for path,oid in obj.items():
        b=blob(oid)
        payload['files'].append([path,oid,len(b),projection(path,b)])
    with (HERE/(name+'.core.json.gz')).open('wb') as stream:
        with gzip.GzipFile(filename='',fileobj=stream,mode='wb',mtime=0) as gz:
            gz.write(json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode())
    print(repo,len(obj),flush=True)
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--prefetch',action='store_true');args=ap.parse_args()
    for name,pin in SLICES.items(): rec(name,pin,args.root,args.prefetch)

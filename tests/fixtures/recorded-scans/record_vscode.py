"""Record the VS Code mixed-district supplement. See the fixture README."""
import argparse
import gzip
import hashlib
import json
from record_core import HERE, SLICES, git, projection

ap = argparse.ArgumentParser()
ap.add_argument('checkout')
ap.add_argument('--prefetch', action='store_true')
args = ap.parse_args()
pin = SLICES['microsoft/vscode'][0]
rows = git(args.checkout, 'ls-tree', '-rz', pin, '--', 'src').split(b'\0')
blobs = {}
for row in rows:
    meta, _, path = row.partition(b'\t')
    if meta.startswith(b'100644 blob '):
        blobs[path.decode()] = meta.split()[-1].decode()
paths = ['src/cli.ts', 'src/main.ts', 'src/vs/nls.ts']
for scope in ('src/vs/editor/common/', 'src/vs/workbench/common/', 'src/vs/platform/accessibility/'):
    core = (p for p in blobs if p.startswith(scope) and p.endswith('.ts') and '/test/' not in p)
    paths.extend(sorted(core, key=lambda p: (p.count('/'), p))[:18])
paths.extend(p for p in blobs if p.startswith(('src/vscode-dts/', 'src/typings/')) and p.endswith('.d.ts'))
if args.prefetch:
    git(args.checkout, 'fetch', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no',
        '--filter=blob:none', '--stdin', 'origin', data=('\n'.join(blobs[p] for p in paths)+'\n').encode())
files = []
for p in sorted(paths):
    body = git(args.checkout, 'cat-file', 'blob', blobs[p])
    assert hashlib.sha1(b'blob '+str(len(body)).encode()+b'\0'+body).hexdigest() == blobs[p]
    files.append([p, blobs[p], len(body), [] if p.endswith('.d.ts') else projection(p, body)])
with (HERE/'vscode.mixed.json.gz').open('wb') as stream:
    with gzip.GzipFile(filename='', fileobj=stream, mode='wb', mtime=0) as gz:
        gz.write(json.dumps({'commit': pin, 'files': files}, separators=(',', ':')).encode())

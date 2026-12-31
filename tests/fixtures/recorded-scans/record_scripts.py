"""Record script-workspace inventories and the observed declarations, not source bodies.

Run: python tests/fixtures/recorded-scans/record_scripts.py CHECKOUT_PARENT NAME [PATHS [LABELS]]
NAME is vscode, next or react. Supply the same-named local Git object store at the
pin below. PATHS is a newline-separated union of raw request paths from the
offline scanGitHub replays; omit it to refresh the committed projection in place.
For a new pin, LABELS is a local JSON map of provider identifiers to neutral
same-length aliases. Refreshes reuse the existing recipe, indexed by row and
character in the sorted original inventory. Rename only unrequested paths and
their matching references, never any requested source path, size or Git ID.
Git must have the blobs locally; no network or checkout.
"""
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from record_imports import SCAN, projection

PINS = {
    'vscode': ('microsoft/vscode', '19d8695c7850ce9de247e151530a3effdb22649f', 'LICENSE.txt', {'src'}),
    'next': ('vercel/next.js', '7c7c649f8da6040a8a1585560837f6a7449c6e95', 'license.md', {'packages', 'crates'}),
    'react': ('react/react', '599f5cd016e136d27f191af4312be13d20284397', 'LICENSE', {'packages', 'compiler'}),
}


def record(parent, name, paths=None, labels=None):
    repo, commit, licence, roots = PINS[name]
    output = Path(__file__).with_name(name+'.scripts.json.gz')
    previous = json.loads(gzip.decompress(output.read_bytes())) if output.exists() else {}
    if paths:
        selected = set(Path(paths).read_text(encoding='utf-8').splitlines())
    else:
        selected = {row[0] for row in previous['tree'] if len(row) == 4}

    def git(*args, data=None):
        return subprocess.check_output(['git', '-C', str(Path(parent)/name), *args], input=data,
                                       env={**os.environ, 'GIT_NO_LAZY_FETCH': '1', 'GIT_TERMINAL_PROMPT': '0'})

    inventory = {}
    for entry in git('ls-tree', '-rz', commit).rstrip(b'\0').split(b'\0'):
        fields, path = entry.decode().split('\t', 1)
        mode, _, oid = fields.split()
        if mode not in ('100644', '100755') or '/' in path and path.split('/', 1)[0] not in roots:
            continue
        if SCAN['lang_for'](path):
            inventory[path] = oid
    assert selected <= inventory.keys()
    names = sorted(inventory)
    recipe = previous.get('aliases', [])
    if labels:
        recipe = []
        for word, alias in json.loads(Path(labels).read_text(encoding='utf-8')).items():
            assert len(word) == len(alias) and word
            for i, path in enumerate(names):
                offset = path.lower().find(word.lower())
                if offset >= 0:
                    recipe.append([i, offset, alias])
                    break
    rules = {names[i][j:j+len(a)].lower(): a for i, j, a in recipe}
    pattern = re.compile('|'.join(map(re.escape, rules)), re.IGNORECASE | re.ASCII)

    def neutral(text):
        def replace(match):
            return ''.join(c.upper() if o.isupper() else c.lower()
                           for o, c in zip(match[0], rules[match[0].lower()]))
        return pattern.sub(replace, text) if rules else text

    sizes = git('cat-file', '--batch-check=%(objectsize)', data=('\n'.join(inventory.values())+'\n').encode())
    tree = []
    for (path, oid), value in zip(inventory.items(), sizes.splitlines()):
        size = int(value)
        row = [neutral(path), size]
        if path in selected:
            assert path == row[0], path
            raw = git('cat-file', 'blob', oid)
            assert len(raw) == size
            assert hashlib.sha1(b'blob '+value+b'\0'+raw).hexdigest() == oid
            if size > 128*1024:
                raw = raw[:128*1024]
                raw = raw[:1+max(raw.rfind(b'\n'), raw.rfind(b'\r'))]
            text = raw.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
            source = projection(path, text, SCAN['lang_for'](path))
            assert len(source.encode()) <= len(raw), path
            row.extend([oid, neutral(source)])
        tree.append(row)
    assert len(tree) == len(inventory) == len({r[0] for r in tree})
    payload = dict(repo=repo, commit=commit, license=git('cat-file', 'blob', commit+':'+licence).decode(),
                   aliases=recipe, tree=sorted(tree))
    with output.open('wb') as f, gzip.GzipFile(filename='', mode='wb', fileobj=f, mtime=0) as g:
        g.write(json.dumps(payload, separators=(',', ':')).encode())


if __name__ == '__main__':
    record(*sys.argv[1:])

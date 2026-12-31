"""Stream source prefixes from one pinned archive. Never unpack or execute upstream files."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import runpy
import tarfile

HERE = Path(__file__).resolve().parent
language = runpy.run_path(str(HERE.parents[1] / 'skills/repoquest/scripts/scan.py'))['lang_for']
IGNORE = re.compile(r'(?:^|/)(?:__tests__|__fixtures__|__mocks__|fixtures|mocks|bench(?:es|marks?)?|e2e|tests?|testdata|specs?|samples?|examples?|docs?|documentation|demos?|tutorials?|node_modules|third_party|vendor|generated|dist|out|drivers|arch|agentHost|chat|[^/]+_shim)(?:/|$)|(?:[._-](?:spec|test|generated|gen)|\.d)\.\w+$', re.I)
CONFIG = re.compile(r'(?:^|/)(?:go\.(?:mod|work)|package\.json|[tj]sconfig(?:\.[\w.-]+)?\.json|pnpm-workspace\.yaml)$')
LANGUAGES = {'JavaScript', 'TypeScript', 'C', 'C++', 'Python', 'Rust', 'Go'}
LIMIT = 128 * 1024


def extract(pin, archive):
    with archive.open('rb') as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
        if digest.hexdigest() != pin['archive']:
            raise ValueError('Archive checksum mismatch')
    paths = set()
    leaves = set()
    count = 0
    with tarfile.open(archive, 'r|gz') as tar:
        for member in tar:
            if tar.pax_headers.get('comment') != pin['commit']:
                raise ValueError('Archive is not for the expected commit')
            path = member.name.partition('/')[2]
            # Keep only names for import-shadow evidence, including symlinks
            # and files excluded by the projection filters. Never read them.
            if member.isfile() or member.issym() or member.islnk():
                if not path or path in leaves:
                    raise ValueError('Duplicate archive leaf path')
                leaves.add(path)
            if not member.isfile():
                continue
            lang = language(path)
            if not lang:
                continue
            count += 1
            # Include authored automation and examples' own source modules,
            # not test cases, generated snapshots or arbitrary data fixtures.
            auxiliary = re.match(r'^(?:tests?/automation|fixtures/[^/]+/src)/', path)
            if (IGNORE.search(path) and not auxiliary) or (lang not in LANGUAGES and not CONFIG.search(path)):
                continue
            if member.size > 8 * 1024 * 1024:
                continue
            if path in paths:
                raise ValueError('Duplicate path')
            paths.add(path)
            with tar.extractfile(member) as file:
                data = file.read()
            if len(data) != member.size:
                raise ValueError('Short Git archive member')
            blob = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
            mode = '100755' if member.mode & 0o111 else '100644'
            print(json.dumps([path, blob, len(data), mode, base64.b64encode(data[:LIMIT]).decode()]))
    if not paths:
        raise ValueError('No source files in archive')
    print(json.dumps(dict(totalFiles=count, commit=pin['commit'], tree=pin['tree'], treePaths=sorted(leaves))))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('commit')
    options = parser.parse_args()
    pins = json.loads((HERE / 'pins.json').read_text())
    extract(next(p for p in pins if p['commit'] == options.commit), options.archive)

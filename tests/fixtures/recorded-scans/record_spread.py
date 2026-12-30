"""Record import syntax and blob metadata, not source bodies, from a pinned VS Code Git archive."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import tarfile

from record import facts

PIN = '19d8695c7850ce9de247e151530a3effdb22649f'
HERE = Path(__file__).resolve().parent
# Complete nearby directories, independent of the scanner's chosen paths.
SCOPE = re.compile(
    r'^src/(?:[^/]+|vs/(?:[^/]+|(?:base|editor|platform|workbench)/[^/]+|'
    r'base/common/(?:[^/]+|observableInternal/.+)|'
    r'editor/(?:browser|common)/[^/]+|editor/contrib/[^/]+/browser/[^/]+|'
    r'platform/[^/]+/common/[^/]+|workbench/(?:browser|common)/[^/]+))\.ts$'
)


def record(archive):
    files = []
    licence = None
    with tarfile.open(archive, 'r|gz') as tar:
        for row in tar:
            if tar.pax_headers.get('comment') != PIN:
                raise ValueError('Expected an upstream Git archive annotated with ' + PIN)
            p = row.name.partition('/')[2]
            if not row.isfile():
                continue
            if p == 'LICENSE.txt':
                licence = tar.extractfile(row).read().decode()
            if not SCOPE.fullmatch(p):
                continue
            body = tar.extractfile(row).read()
            oid = hashlib.sha1(b'blob '+str(len(body)).encode()+b'\0'+body).hexdigest()
            # The runtime excludes an incomplete final line in a range response.
            prefix = body[:128*1024]
            if len(prefix) < len(body):
                prefix = prefix[:1+max(prefix.rfind(b'\r'), prefix.rfind(b'\n'))]
            files.append([p, oid, len(body), facts(p, prefix.decode('utf-8-sig'))])
    if not licence:
        raise ValueError('Missing upstream licence')
    snapshot = {'repo':'microsoft/vscode', 'commit':PIN, 'license':licence, 'files':sorted(files)}
    output = HERE/'vscode.spread.json.gz'
    with output.open('wb') as stream, gzip.GzipFile(filename='', fileobj=stream, mode='wb', mtime=0) as gz:
        gz.write(json.dumps(snapshot, separators=(',', ':')).encode())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive')
    record(parser.parse_args().archive)

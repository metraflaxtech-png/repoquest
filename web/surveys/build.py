"""Rebuild static surveys locally from reviewed Git archives. No network or checkout."""
import argparse
from contextlib import redirect_stdout
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

from extract import HERE, extract


def pack(pin, archive):
    with tempfile.TemporaryFile() as projections:
        with subprocess.Popen(['node', str(HERE / 'project.mjs')], stdin=subprocess.PIPE,
                              stdout=projections, text=True, encoding='utf-8') as process:
            with process.stdin, redirect_stdout(process.stdin):
                extract(pin, archive)
        if process.returncode:
            raise ValueError('Could not project source files')
        projections.seek(0)
        return subprocess.check_output(['node', str(HERE / 'pack.mjs')], stdin=projections)


def build(archives, output):
    pins = json.loads((HERE / 'pins.json').read_text())
    output.mkdir(parents=True, exist_ok=True)
    manifest = []
    for pin in sorted(pins, key=lambda p: p['commit']):
        commit = pin['commit']
        archive = archives / (commit + '.tar.gz')
        print('Reading', pin['repository'], commit, flush=True)
        data = pack(pin, archive)
        manifest.append(dict(repository=pin['repository'], commit=commit, tree=pin['tree'], digest=hashlib.sha256(data).hexdigest(),
                             decoded=hashlib.sha256(gzip.decompress(data)).hexdigest()))
        (output / (commit + '.json.gz')).write_bytes(data)
    (output / 'manifest.mjs').write_bytes(
        ('// Source index digests. See README.md for archive provenance.\n'
         'export const surveys=' + json.dumps(manifest, indent=2) + ';\n').encode())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archives', type=Path)
    parser.add_argument('--output', type=Path, default=HERE)
    args = parser.parse_args()
    build(args.archives, args.output)

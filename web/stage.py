#!/usr/bin/env python3
"""Stage the static Pages site without network access or a bundler."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil

ASSETS = (
    'app.mjs', 'export.mjs', 'scan.mjs', 'github.mjs', 'site.css',
    'wayfinder.svg', 'mark.svg', 'runtime/engine.js',
    'runtime/engine.css', 'runtime/pack.mjs',
)


def versioned_assets(output):
    """Keep the entire module graph on one immutable, content-derived path."""
    digest = hashlib.sha256()
    for name in sorted(ASSETS):
        # Separate member names and hash fixed-length byte digests.
        digest.update(name.encode('utf-8') + b'\0')
        digest.update(hashlib.sha256((output / name).read_bytes()).digest())
    folder = 'assets-' + digest.hexdigest()[:24]
    for name in ASSETS:
        dest = output / folder / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(output / name, dest)
    index = output / 'index.html'
    page = index.read_text(encoding='utf-8')
    for name in ASSETS:
        page = page.replace('="./' + name + '"', '="./' + folder + '/' + name + '"')
    index.write_text(page, encoding='utf-8')
    return folder


def stage(output, gallery_dir=None):
    web = Path(__file__).resolve().parent
    runtime = web.parent / 'skills/repoquest/assets/runtime'
    gallery_dir = (gallery_dir or web).resolve()
    if output.is_symlink() or (output.exists() and (not output.is_dir() or any(output.iterdir()))):
        raise ValueError('Choose a new or empty output directory')
    files = {
        **{f: web / f for f in ('index.html', 'site.css', 'app.mjs', 'export.mjs', 'scan.mjs', 'github.mjs', 'wayfinder.svg', 'mark.svg')},
        **{'runtime/' + f: runtime / f for f in ('engine.js', 'engine.css')},
        'gallery.json': gallery_dir / 'gallery.json',
    }
    if files['gallery.json'].is_symlink():
        raise ValueError('The gallery manifest must be a regular file')
    entries = json.loads(files['gallery.json'].read_text(encoding='utf-8'))
    if not isinstance(entries, list):
        raise ValueError('gallery.json must be a list')
    seen = set()
    for item in entries:
        slug = item['slug']
        if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug) or slug in seen:
            raise ValueError('Invalid or repeated gallery slug')
        seen.add(slug)
        if not (isinstance(item['title'], str) and item['title'].strip()
                and re.fullmatch(r'[A-Za-z0-9-]{1,39}/[A-Za-z0-9_.-]{1,100}', item['repo'])
                and re.fullmatch(r'[a-fA-F0-9]{40}', item['commit'])
                and all(type(item[k]) is int and item[k] >= 0 for k in ('files', 'regions'))):
            raise ValueError('Incomplete gallery record: ' + slug)
        for leaf in ('index.html', 'card.png'):
            rel = 'worlds/' + slug + '/' + leaf
            src = gallery_dir / rel
            if src.resolve() != src:
                raise ValueError('Gallery assets must not use symbolic links')
            files[rel] = src
    for name, src in files.items():
        if src.is_symlink() or not src.is_file():
            raise ValueError('Missing staged asset: ' + name)
    output.mkdir(parents=True, exist_ok=True)
    for name, src in files.items():
        dest = output / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
    pack = {key: path.read_text(encoding='utf-8') for key, path in {
        'template': runtime.parent / 'template.html', 'js': runtime / 'engine.js',
        'css': runtime / 'engine.css'}.items()}
    # Local project assets only. A click can export without fetching anything.
    (output / 'runtime/pack.mjs').write_text('export default ' + json.dumps(pack) + ';\n', encoding='utf-8')
    # The root manifest/gallery and original asset URLs remain available.
    # A fresh index uses a whole new JS/CSS namespace when any dependency
    # changes, avoiding cached mixtures of code and renderer template.
    versioned_assets(output)
    (output / '.nojekyll').touch()
    return len(entries)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--gallery-dir', type=Path, help='Directory containing gallery.json and worlds/ (default: web/)')
    args = parser.parse_args()
    try:
        count = stage(args.output, args.gallery_dir)
    except (OSError, ValueError, TypeError, KeyError) as exc:
        parser.exit(2, 'Cannot stage Pages: ' + str(exc) + '\n')
    print('Pages site staged: ' + str(count) + ' gallery entries')

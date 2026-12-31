#!/usr/bin/env python3
"""Stage the static Pages site without network access or a bundler."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import shutil

# Keep the generator and source notes out of the public runtime. A
# revision index and its reader must update atomically with the scanner.
def survey_assets(web):
    directory = web / 'surveys'
    if directory.is_symlink():
        raise ValueError('The source index directory must not be a symbolic link')
    packs = sorted(p.name for p in directory.glob('*.json.gz'))
    if not packs or any(not re.fullmatch(r'[a-f0-9]{40}\.json\.gz', p) for p in packs):
        raise ValueError('Expected source indexes named by full commit ID')
    return ('survey.mjs', 'surveys/manifest.mjs', *('surveys/' + p for p in packs))


SURVEYS = survey_assets(Path(__file__).resolve().parent)
ASSETS = (
    *SURVEYS,
    'app.mjs', 'preview.mjs', 'preview-worker.mjs', 'export.mjs', 'scan.mjs', 'scan-facts.mjs', 'import-roots.mjs', 'rank.mjs', 'github.mjs', 'repository.mjs', 'scan-client.mjs', 'scan-worker.mjs', 'session-token.mjs', 'site.css',
    'mark.svg', 'runtime/engine.js', 'runtime/hero.mjs',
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


def shelf_world(item, files, builder):
    """Read the same pinned, standalone scan that appears on the public shelf."""
    source = files['worlds/' + item['slug'] + '/index.html']
    if source.stat().st_size > 64 * 1024 * 1024:
        raise ValueError('Featured gallery world is too large')
    raw = source.read_text(encoding='utf-8')
    marker = '<script type="application/json" id="repoquest-data">'
    if raw.count(marker) != 1:
        raise ValueError('Expected one featured world payload')
    payload = json.loads(raw.partition(marker)[2].partition('</script>')[0])
    if not isinstance(payload, dict) or set(payload) != {'world', 'theme', 'lore'}:
        raise ValueError('Invalid featured world payload')
    world = payload['world']
    world['repo']['github'] = {'repository': item['repo'], 'kind': 'gallery'}
    index = builder['validate_world'](world)
    builder['validate_lore'](payload['lore'], index)
    if (payload['theme'] not in builder['THEMES'] or not index or
            world['repo']['name'] != item['title'] or world['repo']['commit'] != item['commit'] or
            len(index) != item['files'] or len(world['regions']) != item['regions']):
        raise ValueError('Featured world does not match its gallery entry')
    return payload


def add_monitoring(output):
    """Add lazy error monitoring to the staged demo page only."""
    web = Path(__file__).resolve().parent
    for name in ('monitoring.js', 'vendor/sentry-browser-11.30.0.min.js'):
        dest = output / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(web / name, dest)
    index = output / 'index.html'
    page = index.read_text(encoding='utf-8')
    connect = "connect-src 'self' https://api.github.com https://raw.githubusercontent.com;"
    anchor = '</body>'
    if page.count(connect) != 1 or page.count(anchor) != 1:
        raise ValueError('Unexpected demo page format for error monitoring')
    page = page.replace(connect, connect[:-1] + ' https://o4512694046031872.ingest.us.sentry.io;')
    # End of body: the small monitor parses after the page content and stays off the startup path.
    changelog = (web.parent / 'CHANGELOG.md').read_text(encoding='utf-8')
    release = re.search(r'^## (\d+\.\d+\.\d+)\b', changelog, re.M)
    if not release:
        raise ValueError('No release version in CHANGELOG.md')
    page = page.replace(anchor, '<script src="./monitoring.js" data-release="' + release[1] + '"></script>\n' + anchor)
    index.write_text(page, encoding='utf-8')


def stage(output, gallery_dir=None):
    web = Path(__file__).resolve().parent
    runtime = web.parent / 'skills/repoquest/assets/runtime'
    gallery_dir = (gallery_dir or web).resolve()
    if output.is_symlink() or (output.exists() and (not output.is_dir() or any(output.iterdir()))):
        raise ValueError('Choose a new or empty output directory')
    files = {
        **{f: web / f for f in (*SURVEYS, 'index.html', 'site.css', 'app.mjs', 'preview.mjs', 'preview-worker.mjs', 'export.mjs', 'scan.mjs', 'scan-facts.mjs', 'import-roots.mjs', 'rank.mjs', 'github.mjs', 'repository.mjs', 'scan-client.mjs', 'scan-worker.mjs', 'session-token.mjs', 'wayfinder.svg', 'mark.svg')},
        **{'runtime/' + f: runtime / f for f in ('engine.css',)},
        'gallery.json': gallery_dir / 'gallery.json',
    }
    # The social URL is stable and never enters the startup module graph.
    preview = web / 'social-preview.png'
    files['social-preview.png'] = preview if preview.exists() else web / 'worlds/repoquest/card.png'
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
    builder = runpy.run_path(str(runtime.parents[1] / 'scripts' / 'build.py'))
    shelf = {row['slug']: shelf_world(row, files, builder) for row in entries}
    hero = shelf.get('repoquest', next(iter(shelf.values()), None))
    output.mkdir(parents=True, exist_ok=True)
    for name, src in files.items():
        dest = output / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
    # Inline the tiny picker register in the web scanner: the native modules
    # and standalone runtime use the same source without another startup fetch.
    register = (runtime / 'picks.mjs').read_text(encoding='utf-8')
    repo_module = output / 'repository.mjs'
    text = repo_module.read_text(encoding='utf-8')
    dependency = "import { FAMOUS_REPOS } from '../skills/repoquest/assets/runtime/picks.mjs';"
    if text.count(dependency) != 1 or register.count('\nexport {') != 1:
        raise ValueError('Unexpected picker module format')
    repo_module.write_text(text.replace(dependency, register.partition('\nexport {')[0]), encoding='utf-8')
    cards = runpy.run_path(str(web / 'share_cards.py'))
    cards['write_pages'](output)
    # Keep share links and standalone downloads on the same reviewed snapshot.
    for slug, payload in shelf.items():
        dst = output / 'worlds' / slug
        (dst / 'world.json').write_text(builder['script_json'](payload), encoding='utf-8')
    shutil.copyfile(web / 'badge.svg', output / 'badge.svg')
    js = builder['runtime_source']()
    (output / 'runtime/engine.js').write_bytes(js.encode('utf-8'))
    pack = {key: path.read_text(encoding='utf-8') for key, path in {
        'template': runtime.parent / 'template.html',
        'css': runtime / 'engine.css'}.items()}
    pack['js'] = js
    # Local project assets only. A click can export without fetching anything.
    (output / 'runtime/pack.mjs').write_text('export default ' + json.dumps(pack) + ';\n', encoding='utf-8')
    # Treat repository facts as JSON data, not object-literal syntax in a module.
    (output / 'runtime/hero.mjs').write_text(
        'export default JSON.parse(' + json.dumps(builder['script_json'](hero)) + ');\n',
        encoding='utf-8')
    add_monitoring(output)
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

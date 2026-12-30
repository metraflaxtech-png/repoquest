"""Crawlers read response bytes, not a rendered landing page or JavaScript mutations."""
import hashlib
from html.parser import HTMLParser
from pathlib import Path
import runpy
import struct
import tempfile
import unittest
from unittest.mock import patch
import zlib

ROOT = Path(__file__).resolve().parents[1]
CARDS = runpy.run_path(str(ROOT / 'web/share_cards.py'))
HOME = 'https://metraflaxtech-png.github.io/repoquest/'


class CardParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta, self.canonical, self.link = {}, [], []
        self.in_title, self.title = False, ''

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == 'meta' and ('property' in d or 'name' in d):
            key = d.get('property') or d['name']
            if key in self.meta:
                raise ValueError('duplicate tag: '+key)
            self.meta[key] = d['content']
        elif tag == 'link' and d.get('rel') == 'canonical':
            self.canonical.append(d['href'])
        elif tag == 'a' and d.get('id') == 'world':
            self.link.append(d['href'])
        elif tag == 'title':
            self.in_title = True

    def handle_endtag(self, tag):
        if tag == 'title':
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data


class CardTests(unittest.TestCase):
    def test_register_names_cannot_escape_staging_or_inject_markup(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for bad in ('owner/..', '/escape', '../bad', 'owner/../redirect', 'owner/name"'):
                with patch.dict(CARDS['CARDS'], {bad: ()}, clear=True):
                    with self.assertRaisesRegex(ValueError, 'Invalid repository'):
                        CARDS['write_pages'](root)
                self.assertEqual(list(root.iterdir()), [])

    def test_each_static_response_has_unique_metadata_and_a_complete_large_card(self):
        with tempfile.TemporaryDirectory() as temp:
            site = Path(temp)
            CARDS['write_pages'](site)
            seen = {k: set() for k in ('title','description','image','scene')}
            for number, (repo, row) in enumerate(CARDS['CARDS'].items(), 1):
                with self.subTest(repo=repo):
                    folder = site/'r'/repo
                    parser = CardParser()
                    html = (folder/'index.html').read_text('utf-8')
                    self.assertLess(len(html.encode()), 4096)
                    parser.feed(html)
                    tags = parser.meta
                    url = HOME+'r/'+repo+'/'
                    self.assertEqual(parser.canonical, [url])
                    self.assertEqual(parser.link, ['../../../?repo='+repo])
                    self.assertEqual(tags['og:url'], url)
                    self.assertEqual(tags['og:type'], 'website')
                    self.assertEqual(tags['twitter:card'], 'summary_large_image')
                    self.assertEqual(tags['description'], tags['og:description'])
                    self.assertIn(repo, parser.title)
                    for prefix in ('og','twitter'):
                        self.assertEqual(tags[prefix+':title'], parser.title)
                        self.assertEqual(tags[prefix+':description'], tags['description'])
                        self.assertEqual(tags[prefix+':image'], url+'preview.png')
                        self.assertIn(repo, tags[prefix+':image:alt'])
                    self.assertEqual((tags['og:image:width'], tags['og:image:height']), ('1200','630'))
                    png = (folder/'preview.png').read_bytes()
                    self.assertEqual(png[:8], b'\x89PNG\r\n\x1a\n')
                    self.assertEqual(struct.unpack('>II', png[16:24]), (1200,630))
                    self.assertLess(len(png), 80*1024)
                    off, chunks = 8, {}
                    while off < len(png):
                        n, = struct.unpack_from('>I', png, off)
                        kind, data = png[off+4:off+8], png[off+8:off+8+n]
                        crc, = struct.unpack_from('>I', png, off+8+n)
                        self.assertEqual(crc, zlib.crc32(kind+data))
                        chunks[kind] = data
                        off += n+12
                    self.assertEqual(off, len(png))
                    self.assertEqual(chunks[b'IEND'], b'')
                    scan = zlib.decompress(chunks[b'IDAT'])
                    self.assertEqual(len(scan), 1201*630)
                    for key, value in [('title',parser.title), ('description',tags['description']),
                                       ('image',png), ('scene',scan[1201*231:1201*552])]:
                        digest = hashlib.sha256(value if isinstance(value, bytes) else value.encode()).digest()
                        self.assertNotIn(digest, seen[key], key)
                        seen[key].add(digest)
                    topic, _, scene, palette = row
                    self.assertEqual(png, CARDS['cover'](repo,number,topic,scene,palette))
            self.assertEqual(len(list(site.glob('r/*/*/index.html'))), 22)


if __name__ == '__main__':
    unittest.main()

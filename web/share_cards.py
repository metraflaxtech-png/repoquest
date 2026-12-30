"""Paint and publish the atlas's static repository cards. No network, fonts or image libraries."""
from hashlib import sha256
from html import escape
import random
import re
import struct
import zlib


HOME = 'https://metraflaxtech-png.github.io/repoquest/'
# The numbered entries follow the picker, then the example and canonical React link.
# These are illustrated covers, not screenshots or claims about a sampled tree.
CARDS = {
    'pallets/click': ('Python / command lines', 'Explore Click, the Python toolkit for building command-line applications.', 'citadel', 'meadow'),
    'psf/requests': ('Python / HTTP', 'Walk through Requests and explore how a Python HTTP client is put together.', 'beacon', 'tide'),
    'expressjs/express': ('JavaScript / web servers', 'Trace the JavaScript files behind the Express web framework.', 'bridge', 'amber'),
    'BurntSushi/ripgrep': ('Rust / search', 'Discover the Rust code behind ripgrep, a line-oriented search tool.', 'spire', 'glacier'),
    'spf13/cobra': ('Go / command lines', 'Explore the Go packages used to build command-line apps with Cobra.', 'citadel', 'cedar'),
    'pallets/flask': ('Python / web servers', 'Walk the source of Flask and discover the pieces of a Python web application.', 'mill', 'peach'),
    'jqlang/jq': ('C / JSON processing', 'Explore the C code that makes jq a small, programmable JSON processor.', 'bridge', 'twilight'),
    'vitejs/vite': ('TypeScript / build tools', 'Discover the development server and build tooling inside Vite.', 'island', 'violet'),
    'facebook/react': ('JavaScript / interfaces', 'Walk through React and discover the source behind component-based interfaces.', 'island', 'tide'),
    'vuejs/core': ('TypeScript / reactivity', 'Explore the Vue core repository and the building blocks of its reactive UI system.', 'spire', 'meadow'),
    'sveltejs/svelte': ('JavaScript / compilers', 'Discover the compiler and runtime code in the Svelte repository.', 'mill', 'amber'),
    'django/django': ('Python / web frameworks', 'Explore the source districts of Django, a full-featured Python web framework.', 'citadel', 'twilight'),
    'fastapi/fastapi': ('Python / web APIs', 'Trace the Python modules behind the FastAPI web API framework.', 'beacon', 'cedar'),
    'pytest-dev/pytest': ('Python / testing', 'Discover the Python source that collects and runs tests in pytest.', 'spire', 'violet'),
    'astral-sh/ruff': ('Rust / Python tooling', 'Explore the Rust workspace behind Ruff, a linter and formatter for Python.', 'island', 'glacier'),
    'evanw/esbuild': ('Go / JavaScript bundling', 'Walk through esbuild and its Go implementation of a JavaScript bundler.', 'mill', 'ochre'),
    'gohugoio/hugo': ('Go / static sites', 'Explore the Go packages that turn content into static websites with Hugo.', 'citadel', 'peach'),
    'charmbracelet/bubbletea': ('Go / terminal interfaces', 'Discover Bubble Tea and the Go components behind its terminal interfaces.', 'beacon', 'violet'),
    'lodash/lodash': ('JavaScript / utilities', 'Walk the Lodash repository and explore its collection of JavaScript utilities.', 'bridge', 'tide'),
    'prettier/prettier': ('JavaScript / formatting', 'Explore the parsers and printers in the Prettier code formatter.', 'mill', 'cedar'),
    'vercel/next.js': ('TypeScript / web frameworks', 'Walk the Next.js repository and explore the framework behind full-stack React applications.', 'spire', 'ochre'),
    'react/react': ('JavaScript / interfaces', 'Discover the component, renderer and reconciler code in React’s canonical repository.', 'island', 'tide'),
}

# Sky, high cloud, distant ridge, distant trees, ground, grass, bright stone, roof.
PALETTES = {
    'meadow':   'a2d7c3 f3e8bd 78ad9c 577f77 365a52 8faa65 e9d6a3 b77756',
    'tide':     'a0dae2 f5ead4 78b7c6 51849b 294d67 79bac0 ebdaba d88155',
    'glacier':  'bddae3 fef3d7 91b0ca 7287a5 384961 adcad7 e8ede0 b67774',
    'amber':    'f5c285 fbeac1 d5997a a57268 664b59 a89060 f2d393 c66e4e',
    'cedar':    'b4cca0 f5ecc4 88a589 5d8874 365b50 9bb16c f1ddb0 97684e',
    'peach':    'f1b6a7 fbe4bd c79093 926e85 594960 b59880 f2daa5 b86162',
    'twilight': 'a8a6ce e9d7cb 8889b2 666c95 394562 859cb0 e0d8bb bc8884',
    'violet':   'c5acd5 f2ddcd a38bb6 7a7098 474666 9fa4b8 e9d2b8 a77190',
    'ochre':    'e7ce90 f9e9b9 c3a783 9c8367 685846 b8ad76 efdaa8 bc7846',
}

# Hand-drawn 5 x 7 capitals, encoded as one five-bit integer per row.
FONT = {
    'A': (14,17,17,31,17,17,17), 'B': (30,17,17,30,17,17,30),
    'C': (15,16,16,16,16,16,15), 'D': (30,17,17,17,17,17,30),
    'E': (31,16,16,30,16,16,31), 'F': (31,16,16,30,16,16,16),
    'G': (15,16,16,23,17,17,15), 'H': (17,17,17,31,17,17,17),
    'I': (31,4,4,4,4,4,31), 'J': (7,2,2,2,2,18,12),
    'K': (17,18,20,24,20,18,17), 'L': (16,16,16,16,16,16,31),
    'M': (17,27,21,21,17,17,17), 'N': (17,25,21,21,19,17,17),
    'O': (14,17,17,17,17,17,14), 'P': (30,17,17,30,16,16,16),
    'Q': (14,17,17,17,21,18,13), 'R': (30,17,17,30,20,18,17),
    'S': (15,16,16,14,1,1,30), 'T': (31,4,4,4,4,4,4),
    'U': (17,17,17,17,17,17,14), 'V': (17,17,17,17,17,10,4),
    'W': (17,17,17,21,21,27,17), 'X': (17,17,10,4,10,17,17),
    'Y': (17,17,10,4,4,4,4), 'Z': (31,1,2,4,8,16,31),
    '0': (14,17,19,21,25,17,14), '1': (4,12,4,4,4,4,14),
    '2': (14,17,1,2,4,8,31), '3': (30,1,1,14,1,1,30),
    '4': (2,6,10,18,31,2,2), '5': (31,16,16,30,1,1,30),
    '6': (14,16,16,30,17,17,14), '7': (31,1,2,4,4,8,8),
    '8': (14,17,17,14,17,17,14), '9': (14,17,17,15,1,1,14),
    ' ': (0,)*7, '/': (1,1,2,4,8,16,16), '-': (0,0,0,14,0,0,0),
    '.': (0,0,0,0,0,0,4), '>': (16,8,4,2,4,8,16),
}


class Plate:
    """A limited-palette engraving on a 400 × 210 logical canvas."""
    width, height = 400, 210

    def __init__(self):
        self.rows = [bytearray(self.width) for _ in range(self.height)]

    def rect(self, x, y, w, h, ink):
        x0, x1 = max(x, 0), min(x+w, self.width)
        if x0 >= x1:
            return
        run = bytes([ink]) * (x1-x0)
        for row in self.rows[max(0, y):max(0, min(y+h, self.height))]:
            row[x0:x1] = run

    def poly(self, points, ink):
        edges = list(zip(points, points[1:] + points[:1]))
        for y in range(min(p[1] for p in points), max(p[1] for p in points)):
            hits = sorted(x1+(y-y1)*(x2-x1)//(y2-y1) for (x1,y1),(x2,y2) in edges
                          if min(y1,y2) <= y < max(y1,y2))
            for a, b in zip(hits[::2], hits[1::2]):
                self.rect(a, y, b-a+1, 1, ink)

    def text(self, x, y, text, size, ink):
        for char in text.upper():
            for row, bits in enumerate(FONT[char]):
                for col in range(5):
                    if bits & (16 >> col):
                        self.rect(x+col*size, y+row*size, size, size, ink)
            x += 6*size

    def png(self, palette):
        # Integer nearest-neighbor pixels; include every PNG filter byte and CRC.
        def chunk(kind, data):
            return struct.pack('>I', len(data))+kind+data+struct.pack('>I', zlib.crc32(kind+data))
        raw = bytearray()
        for row in self.rows:
            tripled = bytearray(self.width*3)
            tripled[::3] = tripled[1::3] = tripled[2::3] = row
            raw.extend((b'\0'+tripled)*3)
        header = struct.pack('>IIBBBBB', self.width*3, self.height*3, 8, 3, 0, 0, 0)
        return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'PLTE', bytes.fromhex(palette))
                + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def landmark(canvas, style, x, y):
    """Original silhouettes: beacon, gatehouse, aqueduct, spire, mill or sky islands."""
    def rect(dx, dy, w, h, ink):
        canvas.rect(x+dx, y+dy, w, h, ink)

    def poly(points, ink):
        canvas.poly([(x+a, y+b) for a,b in points], ink)

    if style == 'beacon':
        poly([(-17,0),(-10,-41),(7,-41),(15,0)], 9)
        rect(-8,-57,14,15,3); rect(-10,-57,2,17,6); rect(6,-57,2,17,6)
        rect(-5,-54,3,9,8); rect(-13,-42,24,3,6); poly([(-14,-58),(-1,-69),(12,-58)],10)
        poly([(-13,-25),(10,-28),(12,-17),(-14,-14)],10); rect(-3,-9,6,9,6)
        poly([(11,0),(11,-10),(27,-16),(39,-10),(39,0)],9)
        poly([(7,-10),(27,-20),(42,-10)],10)
    elif style == 'citadel':
        rect(-34,-28,68,28,9)
        for dx, h in [(-36,46),(-8,60),(20,40)]:
            rect(dx,-h,16,h,9)
            poly([(dx-3,-h),(dx+8,-h-10),(dx+19,-h)],10)
            rect(dx+6,-h+7,4,8,6); rect(dx+6,-h+7,2,3,8)
        poly([(-10,0),(-10,-16),(-4,-22),(3,-22),(10,-16),(10,0)],6)
        rect(0,-81,1,13,6); poly([(1,-81),(13,-78),(1,-75)],10)
    elif style == 'bridge':
        for dx in (-48,-24,0,24):
            poly([(dx,-31),(dx+24,-31),(dx+24,0),(dx+20,0),(dx+20,-13),
                  (dx+16,-20),(dx+8,-20),(dx+4,-13),(dx+4,0),(dx,0)],9)
        rect(-51,-35,102,4,10)
        for dx in (-48,40):
            rect(dx,-49,9,49,9); poly([(dx-2,-49),(dx+4,-60),(dx+10,-49)],10)
        for dx in range(-45,40,9):
            rect(dx,-38,4,4,9)
    elif style == 'spire':
        poly([(-51,0),(-31,-21),(-21,-24),(-7,-48),(7,-40),(16,-26),(27,-23),(50,0)],5)
        poly([(-7,-48),(7,-40),(16,-26),(6,-29),(2,-38),(-4,-36)],9)
        rect(-11,-66,13,22,9); poly([(-14,-66),(-4,-83),(6,-66)],10)
        rect(-7,-60,4,8,6); rect(15,-37,9,17,9); poly([(12,-37),(19,-47),(26,-37)],10)
    elif style == 'mill':
        poly([(-18,0),(-13,-34),(-4,-40),(9,-34),(15,0)],9)
        poly([(-18,-34),(-3,-47),(12,-34)],10)
        for points in [[(0,-31),(5,-32),(23,-50),(19,-53)],[(0,-31),(1,-26),(20,-9),(23,-14)],
                       [(0,-31),(-5,-30),(-23,-12),(-19,-9)],[(0,-31),(-1,-36),(-20,-53),(-23,-48)]]:
            poly(points,3)
        rect(-3,-34,6,6,6); rect(-7,-8,5,8,6)
    else:
        for dx, dy, w in [(-38,-7,23),(29,-28,17),(0,-36,32)]:
            poly([(dx-w,dy),(dx+w,dy),(dx+w-6,dy+6),(dx+4,dy+w//2+8),
                  (dx-1,dy+w//2),(dx-9,dy+10),(dx-w+5,dy+7)],5)
            poly([(dx-w,dy),(dx-w+7,dy-4),(dx+w-6,dy-4),(dx+w,dy)],7)
            rect(dx-4,dy-16,9,12,9); poly([(dx-7,dy-16),(dx,dy-25),(dx+8,dy-16)],10)


def cover(repo, number, topic, scene, palette):
    rng = random.Random(int.from_bytes(sha256(repo.encode()).digest()[:8], 'big'))
    c = Plate()
    # 0 paper, 1 ink, 2 sky, 3 high cloud, 4 far ridge, 5 near ridge,
    # 6 shadow, 7 terrain, 8 highlight stone, 9 warm stone, 10 roof.
    colors = PALETTES[palette].split()
    inks = 'faf4e4 253c3b ' + ' '.join(colors[:6]+['fff1d8',colors[6],colors[7]])
    c.rect(0,0,400,73,0); c.rect(12,11,5,5,7); c.rect(14,9,5,5,6)
    c.text(24,10,'RepoQuest / Field atlas',1,1)
    c.text(330,10,'Plate '+str(number).zfill(2),1,1)
    c.rect(12,23,376,1,1)
    owner, name = repo.split('/')
    c.text(12,30,owner+' /',1,1)
    scale = min(4, 375//(6*len(name)))
    c.text(11,41,name,scale,1)
    c.rect(0,77,400,107,2)
    # Each field has its own sun position, skyline, clouds, contour and scenery.
    sun = rng.randint(38,360)
    for dy in range(-12,13):
        half = int((144-dy*dy)**.5)
        c.rect(sun-half,98+dy,half*2+1,1,3)
    for _ in range(16):
        xx, yy = rng.randint(0,399),rng.randint(80,112)
        c.rect(xx,yy,rng.randint(8,32),1,3)
    for color, floor, variance, stride in [(4,131,24,24),(5,148,16,17)]:
        ridge = [(x,floor-rng.randrange(variance)) for x in range(-stride,401+stride,stride)]
        c.poly(ridge+[(ridge[-1][0],184),(ridge[0][0],184)],color)
    if scene in ('beacon','bridge'):
        c.rect(0,155,400,29,7)
        for _ in range(70):
            c.rect(rng.randrange(400),rng.randrange(157,183),rng.randint(2,12),1,3)
    else:
        ridge = [(x,rng.randint(151,159)) for x in range(-20,421,20)]
        c.poly(ridge+[(420,184),(-20,184)],7)
    x = rng.randint(153,250)
    landmark(c,scene,x,163)
    # Inked foreground banks frame the view; the ground never covers the feature.
    for edge, direction in [(0,1),(400,-1)]:
        bank = rng.randint(48,96)
        c.poly([(edge,150),(edge+direction*bank,169),(edge+direction*(bank+43),184),(edge,184)],6)
        for _ in range(11):
            tx=edge+direction*rng.randrange(bank)
            ty=151+abs(tx-edge)*19//bank
            h=rng.randint(5,16)
            c.poly([(tx-4,ty+2),(tx,ty-h),(tx+4,ty+2)],6)
    c.rect(0,76,400,1,1); c.rect(0,184,400,1,1)
    c.text(12,195,topic,1,1); c.text(296,195,'Open the world >',1,1)
    return c.png(inks)


def write_pages(output):
    # Only literal GitHub names can become route directories or markup.
    for repo in CARDS:
        if (not re.fullmatch(r'[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?/[a-zA-Z0-9_.-]{1,100}', repo)
                or repo.split('/')[1] in ('.', '..')):
            raise ValueError('Invalid repository in card register')
    for number, (repo, (topic, blurb, scene, palette)) in enumerate(CARDS.items(), 1):
        dest = output / 'r' / repo
        dest.mkdir(parents=True)
        url = HOME+'r/'+repo+'/'
        title = escape(repo+' · RepoQuest')
        description = escape(blurb+' Open the playable repository map.')
        alt = escape('Illustrated '+topic.split(' / ')[1]+' atlas cover for '+repo+'.')
        (dest/'preview.png').write_bytes(cover(repo,number,topic,scene,palette))
        (dest/'index.html').write_text(f'''<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><meta name="description" content="{description}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="RepoQuest">
<meta property="og:title" content="{title}"><meta property="og:description" content="{description}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{url}preview.png">
<meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630"><meta property="og:image:alt" content="{alt}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{description}"><meta name="twitter:image" content="{url}preview.png">
<meta name="twitter:image:alt" content="{alt}">
</head><body><main><h1>{title}</h1><p>{description}</p>
<p><a id="world" href="../../../?repo={repo}">Open {repo} in RepoQuest</a></p>
<noscript><p>Enable JavaScript to open the playable map.</p></noscript>
</main><script>
const world=new URL(document.getElementById('world').href);
for(const [key,value] of new URLSearchParams(location.search))
  if(['rev','ref','path','scan','file'].includes(key))world.searchParams.append(key,value);
location.replace(world.href);
</script></body></html>
''', encoding='utf-8')
